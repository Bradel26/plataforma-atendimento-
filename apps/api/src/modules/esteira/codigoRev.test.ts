import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../lib/prisma', () => ({ prisma: {} }));
vi.mock('../../lib/tenant', () => ({ organizacaoAtual: () => 'org-1' }));

import { codigoRevSeguinte, liberarCodigoRevDoSite, numeroDoRev, proximoCodigoRev } from './codigoRev';

/** Junta o SQL de um tagged template (as partes fixas) para conferir o que foi pedido. */
const sql = (chamada: unknown[]) => (chamada[0] as TemplateStringsArray).join('?');

function txFalso(respostas: unknown[][]) {
  const fila = [...respostas];
  return {
    $queryRaw: vi.fn(async () => fila.shift() ?? []),
    credenciamentoStarlink: { update: vi.fn(async () => ({})) },
  };
}

describe('numeroDoRev', () => {
  it.each([
    ['REV-452', 452],
    ['rev452', 452],
    ['REV-0452', 452],
    [' REV-7 ', 7],
    ['REV-', null],
    ['ABC-12', null],
    ['REV-99999999999999999999', null],
    [null, null],
  ])('%s → %s', (codigo, n) => {
    expect(numeroDoRev(codigo)).toBe(n);
  });
});

describe('codigoRevSeguinte', () => {
  it('maior + 1, como no site; base vazia começa em REV-1', () => {
    expect(codigoRevSeguinte(1100)).toBe('REV-1101');
    expect(codigoRevSeguinte(null)).toBe('REV-1');
  });
});

describe('proximoCodigoRev', () => {
  let tx: ReturnType<typeof txFalso>;
  beforeEach(() => {
    tx = txFalso([[{ trava: '' }], [{ maior: 1100n }]]);
  });

  it('trava a numeração da organização e devolve o maior + 1', async () => {
    expect(await proximoCodigoRev(tx as never)).toBe('REV-1101');
    expect(sql(tx.$queryRaw.mock.calls[0]!)).toContain('pg_advisory_xact_lock');
    expect(tx.$queryRaw.mock.calls[0]).toContain('org-1');
    expect(sql(tx.$queryRaw.mock.calls[1]!)).toContain('MAX(');
    expect(tx.$queryRaw.mock.calls[1]).toContain('org-1');
  });

  it('sem nenhum REV na base, REV-1', async () => {
    tx = txFalso([[{ trava: '' }], [{ maior: null }]]);
    expect(await proximoCodigoRev(tx as never)).toBe('REV-1');
  });
});

describe('liberarCodigoRevDoSite', () => {
  it('renumera o cartão daqui que usa o REV que chegou do site', async () => {
    const tx = txFalso([[{ id: 'nosso' }], [{ trava: '' }], [{ maior: 1101n }]]);
    expect(await liberarCodigoRevDoSite(tx as never, 'REV-1101', 'dela')).toBe(1);
    // Só cartões sem vínculo com o site, de outro id, com o mesmo número.
    const consulta = sql(tx.$queryRaw.mock.calls[0]!);
    expect(consulta).toContain('espelho_vinculos');
    expect(tx.$queryRaw.mock.calls[0]).toEqual(expect.arrayContaining(['org-1', 'dela', 1101]));
    expect(tx.credenciamentoStarlink.update).toHaveBeenCalledWith({ where: { credenciamentoId: 'nosso' }, data: { codigoRev: 'REV-1102' } });
  });

  it('nenhum ocupante: não mexe em nada', async () => {
    const tx = txFalso([[]]);
    expect(await liberarCodigoRevDoSite(tx as never, 'REV-9', 'dela')).toBe(0);
    expect(tx.credenciamentoStarlink.update).not.toHaveBeenCalled();
  });

  it('REV vazio ou fora do formato: nem consulta', async () => {
    const tx = txFalso([]);
    expect(await liberarCodigoRevDoSite(tx as never, null, 'dela')).toBe(0);
    expect(await liberarCodigoRevDoSite(tx as never, 'sem número', 'dela')).toBe(0);
    expect(tx.$queryRaw).not.toHaveBeenCalled();
  });
});
