import { Router, type RequestHandler } from 'express';
import { asyncHandler } from '../../http/async-handler';
import { requireAuth, requireRole } from '../../http/middleware/auth';
import { forbidden } from '../../lib/errors';
import { requireModulo } from '../../lib/modulos';
import { z } from 'zod';
import { acessoDoUsuarioAtual, resolverAcesso } from '../esteira/acesso';
import { limparCachesNasGravacoes } from '../esteira/cachesDaEsteira';
import { parseFiltros } from '../esteira/filtros';
import { fundirCartoes, listarConciliacao, recusarPar } from './conciliacao/conciliacao.service';
import { mapaDaOperacao } from './mapa/mapa.service';

/**
 * Campo Starlink (`/api/campo`): trabalho de campo da operação Starlink — Mapa
 * e Conciliação; Prospecção depois. Módulo próprio (`campo`), separado da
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
