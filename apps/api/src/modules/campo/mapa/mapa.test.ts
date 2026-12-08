import { describe, expect, it } from 'vitest';
import { agregarMapa, normalizarMunicipio, pendenciaVsm, type PontoMapa } from './mapa';

const ponto = (p: Partial<PontoMapa>): PontoMapa => ({ id: 'x', nome: 'Parceiro', uf: 'PA', cidade: 'Marabá', etapa: 'SL_AGUARDANDO', ...p });

describe('normalizarMunicipio', () => {
  it('tira acento, caixa e espaços sobrando', () => {
    expect(normalizarMunicipio(' Marabá ')).toBe('maraba');
    expect(normalizarMunicipio('SÃO  FÉLIX do Xingu')).toBe('sao felix do xingu');
  });
});

describe('agregarMapa', () => {
  it('soma por UF|microrregião, conta os prontos e espalha as bolinhas', () => {
    const r = agregarMapa([
      ponto({ id: 'a', etapa: 'SL_PRONTO_VENDA', responsavel: 'Ana' }),
      ponto({ id: 'b', uf: 'pa', cidade: 'MARABA', etapa: 'SL_AGUARDANDO' }),
    ]);
    expect(r.regioes['PA|Marabá']).toEqual({ uf: 'PA', microrregiao: 'Marabá', total: 2, prontos: 1 });
    expect(r.max).toBe(2);
    expect(r.semLocalizacao).toBe(0);
    expect(r.marcadores).toHaveLength(2);
    const [m1, m2] = r.marcadores;
    expect([m1!.x, m1!.y]).not.toEqual([m2!.x, m2!.y]);
    expect(m1).toMatchObject({ id: 'a', uf: 'PA', cidade: 'Marabá', microrregiao: 'Marabá', etapa: 'SL_PRONTO_VENDA', responsavel: 'Ana' });
    expect(m2!.responsavel).toBeNull();
  });

  it('usa a UF do parceiro para achar o município', () => {
    const r = agregarMapa([ponto({ uf: 'GO', cidade: 'Palmeiras de Goiás' }), ponto({ uf: 'TO', cidade: 'Palmeiras de Goiás' })]);
    expect(Object.keys(r.regioes)).toHaveLength(1);
    expect(Object.keys(r.regioes)[0]!.startsWith('GO|')).toBe(true);
    expect(r.semLocalizacao).toBe(1);
  });

  it('sem cidade, fora dos 4 estados ou cidade desconhecida conta como sem localização', () => {
    const r = agregarMapa([ponto({ cidade: null }), ponto({ uf: 'SP', cidade: 'Campinas' }), ponto({ cidade: 'Atlantida' }), ponto({ uf: null })]);
    expect(r.semLocalizacao).toBe(4);
    expect(r.marcadores).toEqual([]);
  });

  it('leva origem, potencial, pendência e "já vendeu" para a bolinha (filtros da tela)', () => {
    const r = agregarMapa([
      ponto({ id: 'a', origem: 'FORMULARIO', potencial: 'MAIS_20', pendencia: 'FALTA_TREINAR', jaVendeu: true }),
      ponto({ id: 'b' }),
    ]);
    expect(r.marcadores[0]).toMatchObject({ origem: 'FORMULARIO', potencial: 'MAIS_20', pendencia: 'FALTA_TREINAR', jaVendeu: true });
    expect(r.marcadores[1]).toMatchObject({ origem: null, potencial: null, pendencia: 'SEM_CLASSIFICACAO', jaVendeu: false });
  });

  it('leva segmento, situação do cadastro e telecom para a bolinha', () => {
    const r = agregarMapa([
      ponto({ id: 'a', segmento: 'ENERGIA_SOLAR', situacaoCadastro: 'INAPTO_CNAE', trabalhaTelecom: true }),
      ponto({ id: 'b' }),
    ]);
    expect(r.marcadores[0]).toMatchObject({ segmento: 'ENERGIA_SOLAR', situacaoCadastro: 'INAPTO_CNAE', trabalhaTelecom: true });
    expect(r.marcadores[1]).toMatchObject({ segmento: null, situacaoCadastro: null, trabalhaTelecom: false });
  });

  it('vazio', () => {
    expect(agregarMapa([])).toEqual({ regioes: {}, marcadores: [], semLocalizacao: 0, max: 0 });
  });
});

describe('pendenciaVsm (Status Vivensis do site de prospecção)', () => {
  it('lê treinamento e contrato como os baldes dela', () => {
    expect(pendenciaVsm(true, true)).toBe('SEM_PENDENCIA');
    expect(pendenciaVsm(false, true)).toBe('FALTA_TREINAR');
    expect(pendenciaVsm(true, false)).toBe('FALTA_CONTRATO');
    expect(pendenciaVsm(null, false)).toBe('FALTA_CONTRATO');
    expect(pendenciaVsm(false, false)).toBe('FALTA_TREINAR_CONTRATO');
  });
  it('sem resposta não é pendência: fica sem classificação', () => {
    expect(pendenciaVsm(null, null)).toBe('SEM_CLASSIFICACAO');
    expect(pendenciaVsm(true, null)).toBe('SEM_CLASSIFICACAO');
  });
});

describe('nomes atuais do IBGE', () => {
  it('todo município de PA, TO, MA e GO (lista do IBGE) aparece no mapa', async () => {
    const ibge = (await import('./ibge-municipios.fixture.json')).default as Record<string, string[]>;
    const fora = Object.entries(ibge).flatMap(([uf, nomes]) =>
      nomes.filter((cidade) => agregarMapa([ponto({ uf, cidade })]).semLocalizacao > 0).map((c) => `${uf}|${c}`),
    );
    expect(fora).toEqual([]);
  });
});
