import { Router, type RequestHandler } from 'express';
import { asyncHandler } from '../../http/async-handler';
import { requireAuth } from '../../http/middleware/auth';
import { forbidden } from '../../lib/errors';
import { requireModulo } from '../../lib/modulos';
import { acessoDoUsuarioAtual } from '../esteira/acesso';
import { parseFiltros } from '../esteira/filtros';
import { mapaDaOperacao } from './mapa/mapa.service';

/**
 * Campo Starlink (`/api/campo`): trabalho de campo da operação Starlink — Mapa
 * agora; Rota e Prospecção depois. Módulo próprio (`campo`), separado da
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
