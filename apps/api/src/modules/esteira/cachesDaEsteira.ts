/**
 * Caches de leitura da esteira (selo do menu, Dashboard): 1 minuto por chave.
 * Toda gravacao na esteira chama `invalidarCachesDaEsteira` (middleware em
 * `esteiras.routes.ts`), entao quem acabou de registrar algo ve o numero certo.
 */
import type { RequestHandler } from 'express';
import { criarCacheComValidade } from '../../lib/cacheComValidade';

export const VALIDADE_DOS_CACHES_DA_ESTEIRA_MS = 60_000;

const registrados: Array<{ limpar(): void }> = [];

export function cacheDaEsteira<T>() {
  const cache = criarCacheComValidade<T>(VALIDADE_DOS_CACHES_DA_ESTEIRA_MS);
  registrados.push(cache);
  return cache;
}

export function invalidarCachesDaEsteira(): void {
  for (const cache of registrados) cache.limpar();
}

/**
 * Para os routers que gravam na esteira: limpa ao comecar e de novo ao terminar com
 * sucesso, para a leitura que o front faz logo depois nao pegar o valor antigo.
 */
export const limparCachesNasGravacoes: RequestHandler = (req, res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  invalidarCachesDaEsteira();
  res.on('finish', () => {
    if (res.statusCode < 400) invalidarCachesDaEsteira();
  });
  next();
};
