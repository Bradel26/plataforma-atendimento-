import { COLUNAS_MODELO_STARLINK } from '../esteira/modeloStarlink';
import { Router, type RequestHandler } from 'express';
import { asyncHandler } from '../../http/async-handler';
import { requireAuth, requireRole } from '../../http/middleware/auth';
import { limitar } from '../../http/middleware/rate-limit';
import { AppError, forbidden } from '../../lib/errors';
import { env } from '../../env';
import { prisma } from '../../lib/prisma';
import { redis } from '../../lib/redis';
import { organizacaoAtual } from '../../lib/tenant';
import { requireModulo } from '../../lib/modulos';
import { z } from 'zod';
import ExcelJS from 'exceljs';
import { acessoDoUsuarioAtual, resolverAcesso } from '../esteira/acesso';
import { limparCachesNasGravacoes } from '../esteira/cachesDaEsteira';
import { parseFiltros } from '../esteira/filtros';
import { escopoDaQuery } from '../esteira/consultas.service';
import { configDoEspelho, EspelhoIndisponivel, rodarEspelhoDaOrganizacao } from './espelho/espelho.agendador';
import { organizacaoDasPlanilhas } from './planilhas/planilhas.agente';
import { arquivosDoPedido, receberPlanilhas, sincronizarDoPedido } from './planilhas/planilhas.routes';
import { fundirCartoes, listarConciliacao, recusarPar } from './conciliacao/conciliacao.service';
import { mapaDaOperacao } from './mapa/mapa.service';
import { produtividadeDoCampo } from './produtividade/produtividade.service';
import { dashboardDoCampo, empresasDoCartao, parseCartao, parseChips } from './painel/painel.service';
import {
  abrirPesquisa,
  buscar,
  cadastrarAchado,
  excluirPesquisa,
  fontesDaProspeccao,
  listarPesquisas,
  prospeccaoConfigurada,
} from './prospeccao/prospeccao.service';
import { importarEmpresasReceita, totalDaReceita } from './prospeccao/receita.service';
import {
  aprovarPendente,
  aprovarPendentes,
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
 * Esteira, mas sobre os mesmos parceiros: exige acesso à operação Starlink. Como no
 * site, Mapa, Dashboard e Produtividade mostram a base inteira (`?meus=1` recorta para
 * quem pede); a ficha e a Conciliação continuam presas à carteira.
 */
export const campoRoutes = Router();

campoRoutes.use(requireAuth);
campoRoutes.use(requireModulo('campo'));


const exigirStarlink: RequestHandler = asyncHandler(async (_req, _res, next) => {
  const acesso = await acessoDoUsuarioAtual();
  if (!acesso.STARLINK) throw forbidden('Você não tem acesso à operação Starlink');
  next();
});

campoRoutes.get('/modelo', exigirStarlink, asyncHandler(async (_req, res) => {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('Modelo Starlink');
  sheet.addRow(COLUNAS_MODELO_STARLINK).font = { bold: true };
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  sheet.columns = COLUNAS_MODELO_STARLINK.map((h) => ({ width: Math.min(34, Math.max(14, h.length + 2)) }));
  const buffer = Buffer.from(await book.xlsx.writeBuffer());
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="modelo-importacao-starlink.xlsx"');
  res.send(buffer);
}));

/** Parceiros Starlink por microrregião (PA, TO, MA, GO), com os filtros da query (`ufs`, `etapas`...). */
campoRoutes.get(
  '/mapa',
  exigirStarlink,
  asyncHandler(async (req, res) => {
    const query = req.query as Record<string, unknown>;
    res.json(await mapaDaOperacao('STARLINK', parseFiltros(query), escopoDaQuery(query)));
  }),
);

/** Dashboard no formato do site dela, com os chips da query (`origem`, `pendencia`, `statusVsm`, `status`, `responsavel`). */
campoRoutes.get(
  '/dashboard',
  exigirStarlink,
  asyncHandler(async (req, res) => {
    const query = req.query as Record<string, unknown>;
    res.json(await dashboardDoCampo(parseChips(query), escopoDaQuery(query)));
  }),
);

/** Produtividade (aba do site): quem já vendeu e os instaladores sem venda própria, da base inteira (`?meus=1`: só os de quem pede). */
campoRoutes.get(
  '/produtividade',
  exigirStarlink,
  asyncHandler(async (req, res) => {
    res.json(await produtividadeDoCampo(escopoDaQuery(req.query as Record<string, unknown>)));
  }),
);

/** Drill: empresas do cartão clicado (`cartao=grupo:valor`) dentro dos chips em vigor. */
campoRoutes.get(
  '/dashboard/empresas',
  exigirStarlink,
  asyncHandler(async (req, res) => {
    const query = req.query as Record<string, unknown>;
    res.json({ empresas: await empresasDoCartao(parseChips(query), parseCartao(query.cartao), escopoDaQuery(query)) });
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
const recusarSchema = z.object({ a: z.string().min(1), b: z.string().min(1), observacao: z.string().trim().min(1, 'Informe o motivo da recusa').max(500) });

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
 * Espelho do site de prospecção: a gestão vê as últimas rodadas (simuladas ou
 * gravadas) e pode adiantar uma. A rodada roda como o usuário técnico (ADMIN
 * mais antigo), não como quem clicou: a cópia é da base inteira.
 */
const ERROS_DO_ESPELHO: Record<EspelhoIndisponivel['codigo'], [number, string]> = {
  ESPELHO_SEM_CONFIG: [503, 'O espelho do site de prospecção não está configurado.'],
  ESPELHO_OUTRA_ORGANIZACAO: [403, 'O espelho do site de prospecção não pertence a esta organização.'],
  ESPELHO_SEM_TRAVA: [503, 'Não foi possível rodar o espelho agora. Tente de novo em instantes.'],
  ESPELHO_RODANDO: [409, 'O espelho já está rodando. Aguarde terminar.'],
  ESPELHO_SEM_ADMIN: [503, 'A organização não tem administrador ativo para rodar o espelho.'],
};

campoRoutes.get(
  '/espelho',
  ...exigirGestaoStarlink,
  asyncHandler(async (_req, res) => {
    const execucoes = await prisma.espelhoExecucao.findMany({ orderBy: { iniciadaEm: 'desc' }, take: 10 });
    res.json({ configurado: configDoEspelho()?.organizacaoId === organizacaoAtual(), gravando: env.ESPELHO_GRAVAR, execucoes });
  }),
);

campoRoutes.post(
  '/espelho/rodar',
  ...exigirGestaoStarlink,
  limparCachesNasGravacoes,
  asyncHandler(async (_req, res) => {
    try {
      res.json(await rodarEspelhoDaOrganizacao(organizacaoAtual()));
    } catch (err) {
      if (!(err instanceof EspelhoIndisponivel)) throw err;
      const [status, mensagem] = ERROS_DO_ESPELHO[err.codigo];
      throw new AppError(status, err.codigo, mensagem);
    }
  }),
);

/**
 * Planilhas da pasta de rede (manual 13): a gestão vê os últimos envios do agente
 * (simulados ou gravados) e pode enviar os arquivos à mão se o agente parar.
 */
campoRoutes.get(
  '/planilhas',
  ...exigirGestaoStarlink,
  asyncHandler(async (_req, res) => {
    const execucoes = await prisma.planilhaSincronizacao.findMany({ orderBy: { iniciadaEm: 'desc' }, take: 16 });
    res.json({
      configurado: organizacaoDasPlanilhas() === organizacaoAtual(),
      agenteConfigurado: !!env.PLANILHAS_TOKEN,
      gravando: env.PLANILHAS_GRAVAR,
      execucoes,
    });
  }),
);

campoRoutes.post(
  '/planilhas/enviar',
  ...exigirGestaoStarlink,
  limitar({ nome: 'planilhas-manual', janelaSegundos: 10 * 60, maximo: 10 }),
  receberPlanilhas,
  asyncHandler(async (req, res) => {
    const forcar = String((req.body as Record<string, unknown> | undefined)?.forcar ?? '') === '1';
    res.json(await sincronizarDoPedido(organizacaoAtual(), arquivosDoPedido(req), forcar));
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
  microrregiao: z.string().trim().max(120).default(''),
  escopo: z.enum(['MAPS', 'SOCIAL', 'AMBOS', 'RECEITA']).default('MAPS'),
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
  cnpj: z.string().trim().regex(/^\d{14}$/).optional(),
  razaoSocial: z.string().trim().max(200).optional(),
  email: z.string().trim().max(160).optional(),
});

campoRoutes.get(
  '/prospeccao/status',
  exigirStarlink,
  asyncHandler(async (_req, res) => {
    const fontes = fontesDaProspeccao();
    const receita = await totalDaReceita();
    res.json({ configurada: prospeccaoConfigurada() || receita > 0, maps: !!fontes.maps, redes: fontes.redes, receita });
  }),
);

/**
 * Cada busca gasta cota do Google. Com telefone e site, o Text Search do Places
 * fica na faixa Enterprise: 1.000 grátis por mês. A varredura usa 10 por dia, e
 * a busca manual fica em até 10 por hora por pessoa e 20 por dia na organização,
 * para o mês não passar da faixa grátis (o teto no Google Cloud é a segunda
 * trava). Sem Redis, recusa.
 */
/** A busca na base da Receita fica na plataforma: não gasta cota, não entra no limite. */
const soNaWeb =
  (limite: RequestHandler): RequestHandler =>
  (req, res, next) =>
    (req.body as { escopo?: unknown } | undefined)?.escopo === 'RECEITA' ? next() : limite(req, res, next);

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
  soNaWeb(limiteDaBuscaPorPessoa),
  soNaWeb(limiteDaBuscaPorOrganizacao),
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

/** "Salvar todos na base": até 100 por chamada (a tela manda em lotes), cada um vira cartão na carteira de quem salvou. */
campoRoutes.post(
  '/prospeccao/pendentes/aprovar',
  exigirStarlink,
  exigirEdicaoStarlink,
  limparCachesNasGravacoes,
  asyncHandler(async (req, res) => {
    const { ids } = z.object({ ids: z.array(z.string().min(1).max(64)).min(1).max(100) }).parse(req.body);
    res.json(await aprovarPendentes(ids));
  }),
);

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

const empresaReceitaSchema = z.object({
  cnpj: z.string().regex(/^\d{14}$/),
  razaoSocial: z.string().max(200),
  nomeFantasia: z.string().max(200),
  cnaePrincipal: z.string().regex(/^\d{7}$/),
  grupo: z.enum(['SATELITE', 'TELECOM', 'SEGURANCA']),
  prioridade: z.number().int().min(1).max(9),
  uf: z.string().regex(/^[A-Z]{2}$/),
  municipio: z.string().max(120),
  endereco: z.string().max(400),
  cep: z.string().max(10),
  telefone: z.string().max(30),
  telefone2: z.string().max(30),
  email: z.string().max(160),
  inicioAtividade: z.string().max(10),
});

/** Base de CNPJs da Receita já filtrada (`cli/receita-filtrar.ts`), em lotes de até 2.000 (só a gestão). */
campoRoutes.post(
  '/prospeccao/receita/importar',
  ...exigirGestaoStarlink,
  asyncHandler(async (req, res) => {
    const { empresas } = z.object({ empresas: z.array(empresaReceitaSchema).min(1).max(2000) }).parse(req.body);
    res.json(await importarEmpresasReceita(empresas));
  }),
);
