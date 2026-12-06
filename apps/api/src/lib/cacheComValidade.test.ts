import { describe, expect, it } from 'vitest';
import { criarCacheComValidade } from './cacheComValidade';

const relogio = (inicio = 0) => {
  let t = inicio;
  return { agora: () => t, andar: (ms: number) => (t += ms) };
};

describe('criarCacheComValidade', () => {
  it('reaproveita o valor da mesma chave dentro da validade', async () => {
    const r = relogio();
    const cache = criarCacheComValidade<number>(60_000, r.agora);
    let chamadas = 0;
    const produzir = async () => ++chamadas;
    expect(await cache.obter('a', produzir)).toBe(1);
    r.andar(59_999);
    expect(await cache.obter('a', produzir)).toBe(1);
    expect(chamadas).toBe(1);
  });

  it('produz de novo depois de vencer', async () => {
    const r = relogio();
    const cache = criarCacheComValidade<number>(60_000, r.agora);
    let chamadas = 0;
    const produzir = async () => ++chamadas;
    await cache.obter('a', produzir);
    r.andar(60_000);
    expect(await cache.obter('a', produzir)).toBe(2);
  });

  it('chaves diferentes nao se misturam', async () => {
    const cache = criarCacheComValidade<string>(60_000, () => 0);
    expect(await cache.obter('a', async () => 'A')).toBe('A');
    expect(await cache.obter('b', async () => 'B')).toBe('B');
  });

  it('pedidos simultaneos da mesma chave fazem uma producao so', async () => {
    const cache = criarCacheComValidade<number>(60_000, () => 0);
    let chamadas = 0;
    const produzir = async () => {
      chamadas++;
      await new Promise((ok) => setTimeout(ok, 5));
      return 7;
    };
    const [x, y] = await Promise.all([cache.obter('a', produzir), cache.obter('a', produzir)]);
    expect([x, y, chamadas]).toEqual([7, 7, 1]);
  });

  it('falha nao fica guardada: o proximo pedido tenta de novo', async () => {
    const cache = criarCacheComValidade<number>(60_000, () => 0);
    await expect(cache.obter('a', async () => Promise.reject(new Error('banco caiu')))).rejects.toThrow('banco caiu');
    expect(await cache.obter('a', async () => 3)).toBe(3);
  });

  it('limpar descarta tudo', async () => {
    const cache = criarCacheComValidade<number>(60_000, () => 0);
    let chamadas = 0;
    const produzir = async () => ++chamadas;
    await cache.obter('a', produzir);
    cache.limpar();
    expect(await cache.obter('a', produzir)).toBe(2);
  });
});
