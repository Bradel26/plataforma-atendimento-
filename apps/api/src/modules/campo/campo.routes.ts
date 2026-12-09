import { Router, type RequestHandler } from 'express';
import { asyncHandler } from '../../http/async-handler';
import { requireAuth, requireRole } from '../../http/middleware/auth';
import { limitar } from '../../http/middleware/rate-limit';
import { AppError, forbidden } from '../../lib/errors';
import { redis } from '../../lib/redis';
import { organizacaoAtual } from '../../lib/tenant';
import { requireModulo } from '../../lib/modulos';
import { z } from 'zod';
import { acessoDoUsuarioAtual, resolverAcesso } from '../esteira/acesso';
import { limparCachesNasGravacoes } from '../esteira/cachesDaEsteira';
import { parseFiltros } from '../esteira/filtros';
import { fundirCartoes, listarConciliacao, recusarPar } from './conciliacao/conciliacao.service';
import { mapaDaOperacao } from './mapa/mapa.service';
import {
  abrirPesquisa,
  buscar,
  cadastrarAchado,
  excluirPesquisa,
  fontesDaProspeccao,
  listarPesquisas,
  prospeccaoConfigurada,
} from './prospeccao/prospeccao.service';
import {
  aprovarPendente,
  descartarPendentes,
  estadoDaVarredura,
  importarPendentes,
  listarPendentes,
  rodarVarredura,
  travaDaVarredura,
} from './prospeccao/varredura.service';

/**
 * Campo Starlink (`/api/campo`): trabalho de campo da operação Starlink — Mapa,
 * Prospecção (busca manual e varredura diária) e Conciliação. Módulo próprio (`campo`), separado da
 * Esteira, mas sobre os mesmos parceiros: exige acesso à operação Starlink e
 * respeita a carteira (a consulta usa os mesmos filtros da Esteira).
 */
export const campoRoutes = Router();

campoRoutes.use(requireAuth);
campoRoutes.use(requireModulo('campo'));

const exigirStarlink: RequestHandler = asyncHandler(async (_req, _res, next) => {
  const acesso = await acessoDoUsuarioAtual();
  if (!acesso.STARLINK) throw forbidden('Você não tem acesso à operação Starlink');
  next();
});

/** Parceiros Starlink por microrregião (PA, TO, MA, GO), com os filtros da query (`ufs`, `etapas`...). */
campoRoutes.get(
  '/mapa',
  exigirStarlink,
  asyncHandler(async (req, res) => {
    res.json(await mapaDaOperacao('STARLINK', parseFiltros(req.query as Record<string, unknown>)));
  }),
);

/**
 * Conciliação: só gestão (ADMIN, SUPERVISOR, GESTOR) com edição na Starlink.
 * Cada um vê os pares dos cartões da própria carteira/equipe.
 */
const exigirGestaoStarlink: RequestHandler[] = [
  requireRole('ADMIN', 'SUPERVISOR', 'GESTOR'),
  asyncHandler(async (_req, _res, next) => {
    const decisao = resolverAcesso(await acessoDoUsuarioAtual(), 'STARLINK', 'EDICAO');
    if (decisao !== 'OK') throw forbidden('A conciliação exige edição na operação Starlink');
    next();
  }),
];

const obs = z.string().trim().max(500).optional().transform((v) => (v ? v : null));
const fundirSchema = z.object({ principalId: z.string().min(1), absorvidoId: z.string().min(1), observacao: obs });
const recusarSchema = z.object({ a: z.string().min(1), b: z.string().min(1), observacao: obs });

campoRoutes.get(
  '/conciliacao',
  ...exigirGestaoStarlink,
  asyncHandler(async (_req, res) => {
    res.json(await listarConciliacao());
  }),
);

campoRoutes.post(
  '/conciliacao/fundir',
  ...exigirGestaoStarlink,
  limparCachesNasGravacoes,
  asyncHandler(async (req, res) => {
    const d = fundirSchema.parse(req.body);
    res.json(await fundirCartoes(d.principalId, d.absorvidoId, d.observacao));
  }),
);

campoRoutes.post(
  '/conciliacao/recusar',
  ...exigirGestaoStarlink,
  asyncHandler(async (req, res) => {
    const d = recusarSchema.parse(req.body);
    await recusarPar(d.a, d.b, d.observacao);
    res.json({ ok: true });
  }),
);

/**
 * Prospecção: busca na web (Serper.dev), histórico e cadastro do achado. Ler o
 * histórico exige acesso à Starlink; buscar (gasta consulta paga) e cadastrar
 * exigem edição. Excluir: gestão qualquer uma, os demais só as próprias.
 */
const exigirEdicaoStarlink: RequestHandler = asyncHandler(async (_req, _res, next) => {
  const decisao = resolverAcesso(await acessoDoUsuarioAtual(), 'STARLINK', 'EDICAO');
  if (decisao !== 'OK') throw forbidden('Cadastrar parceiro exige edição na operação Starlink');
  next();
});

const buscaSchema = z.object({
  termo: z.string().trim().max(120).default(''),
  uf: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^([A-Z]{2})?$/, 'UF inválida')
    .default(''),
  cidade: z.string().trim().max(120).default(''),
  escopo: z.enum(['MAPS', 'SOCIAL', 'AMBOS']).default('MAPS'),
});
const cadastroSchema = z.object({
  nome: z.string().trim().min(2).max(160),
  telefone: z.string().trim().max(30).optional(),
  cidade: z.string().trim().max(120).optional(),
  uf: z.string().trim().max(2).optional(),
  fonte: z.string().trim().max(500).optional(),
  site: z.string().trim().max(500).optional(),
  tipo: z.string().trim().max(160).optional(),
  perfil: z.string().trim().max(200).optional(),
});

campoRoutes.get('/prospeccao/status', exigirStarlink, (_req, res) => {
  const fontes = fontesDaProspeccao();
  res.json({ configurada: prospeccaoConfigurada(), maps: !!fontes.maps, redes: fontes.redes });
});

/**
 * Cada busca gasta cota do Google. Com telefone e site, o Text Search do Places
 * fica na faixa Enterprise: 1.000 grátis por mês. A varredura usa 10 por dia, e
 * a busca manual fica em até 10 por hora por pessoa e 20 por dia na organização,
 * para o mês não passar da faixa grátis (o teto no Google Cloud é a segunda
 * trava). Sem Redis, recusa.
 */
const limiteDaBuscaPorPessoa = limitar({
  nome: 'prospeccao-buscar-pessoa',
  janelaSegundos: 3600,
  maximo: 10,
  falhaFechada: true,
  chave: (req) => `${req.user?.org ?? '?'}:${req.user?.sub ?? '?'}`,
});
const limiteDaBuscaPorOrganizacao = limitar({
  nome: 'prospeccao-buscar-org',
  janelaSegundos: 24 * 3600,
  maximo: 20,
  falhaFechada: true,
  chave: (req) => req.user?.org ?? '?',
});

campoRoutes.post(
  '/prospeccao/buscar',
  exigirStarlink,
  exigirEdicaoStarlink,
  limiteDaBuscaPorPessoa,
  limiteDaBuscaPorOrganizacao,
  asyncHandler(async (req, res) => {
    res.json(await buscar(buscaSchema.parse(req.body)));
  }),
);

campoRoutes.get(
  '/prospeccao/pesquisas',
  exigirStarlink,
  asyncHandler(async (_req, res) => {
    res.json({ pesquisas: await listarPesquisas() });
  }),
);

campoRoutes.get(
  '/prospeccao/pesquisas/:id',
  exigirStarlink,
  asyncHandler(async (req, res) => {
    res.json(await abrirPesquisa(String(req.params.id)));
  }),
);

campoRoutes.delete(
  '/prospeccao/pesquisas/:id',
  exigirStarlink,
  asyncHandler(async (req, res) => {
    await excluirPesquisa(String(req.params.id));
    res.json({ ok: true });
  }),
);

campoRoutes.post(
  '/prospeccao/cadastrar',
  exigirStarlink,
  exigirEdicaoStarlink,
  limparCachesNasGravacoes,
  asyncHandler(async (req, res) => {
    res.json(await cadastrarAchado(cadastroSchema.parse(req.body)));
  }),
);

campoRoutes.get(
  '/prospeccao/varredura',
  exigirStarlink,
  asyncHandler(async (_req, res) => {
    res.json(await estadoDaVarredura());
  }),
);

/**
 * "Rodar agora": gasta consultas do Google, por isso só a gestão adianta a
 * varredura do dia. A trava impede duas rodadas juntas (clique duplo), que
 * gastariam a cota em dobro e disputariam o cursor.
 */
campoRoutes.post(
  '/prospeccao/varredura',
  ...exigirGestaoStarlink,
  asyncHandler(async (_req, res) => {
    const trava = travaDaVarredura(organizacaoAtual());
    const dono = await redis.set(trava, String(process.pid), 'EX', 600, 'NX').catch(() => {
      throw new AppError(503, 'VARREDURA_SEM_TRAVA', 'Não foi possível rodar a varredura agora. Tente de novo em instantes.');
    });
    if (!dono) throw new AppError(409, 'VARREDURA_RODANDO', 'A varredura já está rodando. Aguarde terminar.');
    try {
      res.json(await rodarVarredura());
    } finally {
      await redis.del(trava).catch(() => undefined);
    }
  }),
);

campoRoutes.get(
  '/prospeccao/pendentes',
  exigirStarlink,
  asyncHandler(async (_req, res) => {
    res.json({ pendentes: await listarPendentes() });
  }),
);

campoRoutes.post(
  '/prospeccao/pendentes/:id/aprovar',
  exigirStarlink,
  exigirEdicaoStarlink,
  limparCachesNasGravacoes,
  asyncHandler(async (req, res) => {
    res.json(await aprovarPendente(String(req.params.id)));
  }),
);

const descarteSchema = z.object({ ids: z.array(z.string().min(1).max(64)).min(1).max(500) });

campoRoutes.post(
  '/prospeccao/pendentes/descartar',
  exigirStarlink,
  exigirEdicaoStarlink,
  asyncHandler(async (req, res) => {
    res.json(await descartarPendentes(descarteSchema.parse(req.body).ids));
  }),
);

const texto = (max: number) => z.string().trim().max(max).optional();
const importacaoSchema = z.object({
  pendentes: z
    .array(
      z.object({
        nome: z.string().trim().min(1).max(200),
        tipo: texto(160),
        endereco: texto(400),
        cidade: texto(120),
        uf: texto(2),
        telefone: texto(40),
        whatsapp: z.union([z.string().max(40), z.boolean()]).optional(),
        site: texto(500),
        fonte: texto(500),
        lat: z.number().min(-90).max(90).nullable().optional(),
        lng: z.number().min(-180).max(180).nullable().optional(),
        encontradoEm: texto(40),
      }),
    )
    .min(1)
    .max(2000),
});

/** Traz de uma vez a fila de pendentes do site de prospecção antigo (só a gestão). */
campoRoutes.post(
  '/prospeccao/pendentes/importar',
  ...exigirGestaoStarlink,
  asyncHandler(async (req, res) => {
    res.json(await importarPendentes(importacaoSchema.parse(req.body).pendentes));
  }),
);
