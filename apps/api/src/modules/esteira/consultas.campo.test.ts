import { beforeEach, describe, expect, it, vi } from 'vitest';

const { permitidas } = vi.hoisted(() => ({ permitidas: vi.fn() }));
vi.mock('../../lib/prisma', () => ({ prisma: {} }));
vi.mock('../../lib/tenant', () => ({ usuarioAtual: () => ({ id: 'eu' }), organizacaoAtual: () => 'org' }));
vi.mock('./acesso', () => ({ filtroOperacoesPermitidas: permitidas, podeForcar: () => false }));
vi.mock('../../lib/politicas', () => ({ politicaCredenciamentos: {}, filtroDe: async () => ({ responsavelId: { in: ['eu'] } }) }));

import { escopoDaQuery, whereDaLista, whereDoCampo } from './consultas.service';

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

describe('whereDaLista', () => {
  it('Starlink: base inteira, como a lista de empresas do site (a ficha segue presa à carteira)', async () => {
    const w = await whereDaLista('STARLINK', {}, new Date());
    expect(JSON.stringify(w)).not.toContain('responsavelId');
    expect((w as { AND: unknown[] }).AND[0]).toEqual({ operacao: { in: ['STARLINK'] } });
  });

  it('TIM: continua pela carteira', async () => {
    const w = (await whereDaLista('TIM', {}, new Date())) as { AND: unknown[] };
    expect(w.AND[0]).toEqual({ responsavelId: { in: ['eu'] } });
  });

  it('Starlink com filtro de responsável: o filtro da tela continua valendo', async () => {
    const w = await whereDaLista('STARLINK', { responsavelIds: ['outro'] }, new Date());
    expect(JSON.stringify(w)).toContain('outro');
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
