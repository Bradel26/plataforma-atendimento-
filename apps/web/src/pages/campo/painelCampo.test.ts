import { describe, expect, it } from 'vitest';
import { acumulado, barras, corDaCobertura, queryDosChips, rotuloDoMes, trechos } from './painelCampo';

describe('queryDosChips', () => {
  it('um parâmetro por grupo, valores em CSV; grupos vazios ficam de fora', () => {
    expect(queryDosChips({ origem: ['VSM', 'FORMULARIO'], status: ['Em atendimento'], pendencia: [] })).toBe(
      'origem=VSM%2CFORMULARIO&status=Em+atendimento',
    );
    expect(queryDosChips({})).toBe('');
  });
});

describe('barras', () => {
  it('largura relativa ao maior; zero sem barra', () => {
    expect(barras([['PA', 10], ['TO', 5], ['GO', 0]])).toEqual([
      { rotulo: 'PA', n: 10, largura: 100 },
      { rotulo: 'TO', n: 5, largura: 50 },
      { rotulo: 'GO', n: 0, largura: 0 },
    ]);
  });
  it('rótulo fora da escala não entra no máximo e satura em 100%', () => {
    const r = barras([['10+ vendas/mês', 4], ['20+ vendas/mês', 2], ['Sem classificação', 400]], ['Sem classificação']);
    expect(r.map((b) => b.largura)).toEqual([100, 50, 100]);
  });
});

describe('acumulado', () => {
  it('soma leads e credenciamentos mês a mês; conversão mensal arredondada, nula sem leads', () => {
    expect(
      acumulado([
        { mes: '2026-10', leads: 10, creds: 1, pct: 10 },
        { mes: '2026-11', leads: 0, creds: 2, pct: null },
        { mes: '2026-12', leads: 3, creds: 4, pct: 133.3 },
      ]),
    ).toEqual([
      { mes: '2026-10', leads: 10, creds: 1, leadsMes: 10, credsMes: 1, pct: 10 },
      { mes: '2026-11', leads: 10, creds: 3, leadsMes: 0, credsMes: 2, pct: null },
      { mes: '2026-12', leads: 13, creds: 7, leadsMes: 3, credsMes: 4, pct: 133 },
    ]);
  });
});

describe('trechos', () => {
  it('pct nulo interrompe a linha', () => {
    expect(trechos([10, null, 133, 50, null])).toEqual([[0], [2, 3]]);
    expect(trechos([null])).toEqual([]);
  });
});

describe('corDaCobertura', () => {
  it('≥80 verde, ≥40 amarelo, senão laranja', () => {
    expect(corDaCobertura(80)).toBe('#2e9e5b');
    expect(corDaCobertura(79.9)).toBe('#e8b800');
    expect(corDaCobertura(40)).toBe('#e8b800');
    expect(corDaCobertura(39.9)).toBe('#e8811f');
  });
});

describe('rotuloDoMes', () => {
  it('"2026-04" → "abr/26"', () => {
    expect(rotuloDoMes('2026-04')).toBe('abr/26');
  });
});
