import { beforeEach, describe, expect, it, vi } from 'vitest';

const { permitidas } = vi.hoisted(() => ({ permitidas: vi.fn() }));
vi.mock('../../lib/prisma', () => ({ prisma: {} }));
vi.mock('../../lib/tenant', () => ({ usuarioAtual: () => ({ id: 'eu' }), organizacaoAtual: () => 'org' }));
vi.mock('./acesso', () => ({ filtroOperacoesPermitidas: permitidas, podeForcar: () => false }));

import { escopoDaQuery, whereDoCampo } from './consultas.service';

beforeEach(() => {
  permitidas.mockReset();
  permitidas.mockResolvedValue({ operacao: { in: ['STARLINK'] } });
});

describe('whereDoCampo', () => {
  it('base inteira: só operações permitidas e filtros, sem a carteira', async () => {
    const w = (await whereDoCampo('STARLINK', {}, new Date(), 'BASE')) as { AND: unknown[] };
    expect(w.AND[0]).toEqual({ operacao: { in: ['STARLINK'] } });
    expect(w.AND[1]).toEqual({});
    expect(JSON.stringify(w)).not.toContain('responsavelId');
  });

  it('só os meus: recorta pelo responsável = quem pede', async () => {
    const w = (await whereDoCampo('STARLINK', {}, new Date(), 'MEUS')) as { AND: unknown[] };
    expect(w.AND[1]).toEqual({ responsavelId: 'eu' });
  });

  it('sem nenhuma operação permitida continua vazio', async () => {
    permitidas.mockResolvedValue({ id: { in: [] } });
    const w = (await whereDoCampo('STARLINK', {}, new Date(), 'BASE')) as { AND: unknown[] };
    expect(w.AND[0]).toEqual({ id: { in: [] } });
  });
});

describe('escopoDaQuery', () => {
  it.each([
    [{}, 'BASE'],
    [{ meus: '0' }, 'BASE'],
    [{ meus: '1' }, 'MEUS'],
    [{ meus: 'true' }, 'MEUS'],
  ])('%j → %s', (q, esperado) => {
    expect(escopoDaQuery(q)).toBe(esperado);
  });
});
