import { describe, expect, it, vi } from 'vitest';
import { cacheDaEsteira, invalidarCachesDaEsteira } from './cachesDaEsteira';

describe('cacheDaEsteira', () => {
  it('reaproveita dentro da validade e invalidarCachesDaEsteira limpa todos os caches registrados', async () => {
    const a = cacheDaEsteira<number>();
    const b = cacheDaEsteira<string>();
    const produzA = vi.fn(async () => 1);
    const produzB = vi.fn(async () => 'x');

    await a.obter('k', produzA);
    await a.obter('k', produzA);
    await b.obter('k', produzB);
    expect(produzA).toHaveBeenCalledTimes(1);

    invalidarCachesDaEsteira();
    await a.obter('k', produzA);
    await b.obter('k', produzB);
    expect(produzA).toHaveBeenCalledTimes(2);
    expect(produzB).toHaveBeenCalledTimes(2);
  });
});
