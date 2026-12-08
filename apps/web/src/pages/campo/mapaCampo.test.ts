import { describe, expect, it } from 'vitest';
import { centroideDoPath, cidadesDaMicrorregiao, corDaEtapa, etapasDosGrupos, nivelDeCalor } from './mapaCampo';

describe('nivelDeCalor', () => {
  it('zero é sem cor; escala até 6', () => {
    expect(nivelDeCalor(0, 10)).toBe(0);
    expect(nivelDeCalor(3, 4)).toBe(3);
    expect(nivelDeCalor(10, 10)).toBe(6);
    expect(nivelDeCalor(1, 100)).toBe(1);
    expect(nivelDeCalor(0, 0)).toBe(0);
  });
});

describe('corDaEtapa', () => {
  it('pronto para venda é a cor de bom; etapa desconhecida é neutra', () => {
    expect(corDaEtapa('SL_PRONTO_VENDA')).toBe('var(--estado-bom)');
    expect(corDaEtapa('SL_DESCARTADO')).toBe('var(--estado-neutro)');
    expect(corDaEtapa('???')).toBe('var(--estado-neutro)');
    expect(corDaEtapa('SL_AGUARDANDO')).not.toBe(corDaEtapa('SL_EM_ATENDIMENTO'));
  });
});

describe('cidadesDaMicrorregiao', () => {
  it('nomes dos municípios da microrregião', () => {
    const geo = { municipios: [{ n: 'Marabá', rg: 'Marabá', d: '' }, { n: 'Belém', rg: 'Belém', d: '' }, { n: 'Abel Figueiredo', rg: 'Marabá', d: '' }] };
    expect(cidadesDaMicrorregiao(geo, 'Marabá')).toEqual(['Marabá', 'Abel Figueiredo']);
  });
});

describe('centroideDoPath', () => {
  it('centro de um quadrado', () => {
    expect(centroideDoPath('M0 0L10 0L10 10L0 10Z')).toEqual([5, 5]);
  });
});

describe('etapasDosGrupos', () => {
  it('junta as etapas dos grupos marcados; nenhum grupo = nenhuma etapa (sem filtro)', () => {
    expect(etapasDosGrupos(['pronto', 'pendencia'])).toEqual(['SL_PRONTO_VENDA', 'SL_MEI', 'SL_ALT_CNAE']);
    expect(etapasDosGrupos([])).toEqual([]);
  });
  it('pendência e aguardando têm cores diferentes', () => {
    expect(corDaEtapa('SL_MEI')).not.toBe(corDaEtapa('SL_AGUARDANDO'));
  });
});
