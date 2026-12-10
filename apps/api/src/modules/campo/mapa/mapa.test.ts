import { describe, expect, it } from 'vitest';
import geo from './geo-indice.json';
import { agregarMapa, normalizarMunicipio, pendenciaVsm, type PontoMapa } from './mapa';

const ponto = (p: Partial<PontoMapa>): PontoMapa => ({ id: 'x', nome: 'Parceiro', uf: 'PA', cidade: 'Marabá', etapa: 'SL_AGUARDANDO', ...p });

describe('normalizarMunicipio', () => {
  it('tira acento, caixa e espaços sobrando', () => {
    expect(normalizarMunicipio(' Marabá ')).toBe('maraba');
    expect(normalizarMunicipio('SÃO  FÉLIX do Xingu')).toBe('sao felix do xingu');
  });
});

describe('agregarMapa', () => {
  it('marcador ganha status, cor e as classes do site; região conta os credenciados (Pronto para venda)', () => {
    const r = agregarMapa([
      ponto({ id: 'a', status: 'Em atendimento', pendenciaSite: 'Falta treinar', origemSite: 'Formulário', canal: 'Telecom', responsavelSite: 'Mateus', telefone: '63999990000', jaStarlink: true, faixa: '20+ vendas/mês' }),
      ponto({ id: 'b', status: 'Pronto para venda' }),
      ponto({ id: 'c' }),
    ]);
    const [a, b, c] = r.marcadores;
    expect(a).toMatchObject({ status: 'Em atendimento', cor: '#2f6fd0', pendenciaClasse: 'FALTA_TREINAR', origemClasse: 'FORMULARIO', canal: 'Telecom', responsavelSite: 'Mateus', telefone: '63999990000', jaStarlink: true, faixa: '20+ vendas/mês' });
    expect(b!.status).toBe('Pronto para venda');
    expect(c).toMatchObject({ status: null, cor: '#9a948a', pendenciaClasse: 'SEM_CLASSIFICACAO', origemClasse: 'OUTROS', canal: null, responsavelSite: null, telefone: null, jaStarlink: null, faixa: null });
    expect(r.regioes['PA|Marabá']).toMatchObject({ total: 3, credenciados: 1 });
  });

  it('soma por UF|microrregião, conta os prontos e espalha as bolinhas', () => {
    const r = agregarMapa([
      ponto({ id: 'a', etapa: 'SL_PRONTO_VENDA', responsavel: 'Ana' }),
      ponto({ id: 'b', uf: 'pa', cidade: 'MARABA', etapa: 'SL_AGUARDANDO' }),
    ]);
    expect(r.regioes['PA|Marabá']).toEqual({ uf: 'PA', microrregiao: 'Marabá', total: 2, prontos: 1, credenciados: 0 });
    expect(r.max).toBe(2);
    expect(r.semLocalizacao).toBe(0);
    expect(r.marcadores).toHaveLength(2);
    const [m1, m2] = r.marcadores;
    // Mesma cidade: mesmo ponto, ordem diferente (a tela espalha em volta do ponto).
    expect([m1!.x, m1!.y]).toEqual([m2!.x, m2!.y]);
    expect([m1!.ordem, m2!.ordem]).toEqual([0, 1]);
    expect(m1).toMatchObject({ id: 'a', uf: 'PA', cidade: 'Marabá', microrregiao: 'Marabá', etapa: 'SL_PRONTO_VENDA', responsavel: 'Ana' });
    expect(m2!.responsavel).toBeNull();
  });

  it('põe a bolinha no ponto do município do cadastro (mapa geral e desenho do estado)', () => {
    const r = agregarMapa([ponto({ cidade: 'Marabá' }), ponto({ cidade: 'Parauapebas' })]);
    const [maraba, parauapebas] = r.marcadores;
    expect([maraba!.x, maraba!.y]).toEqual(geo.municipios['PA|maraba']!.geral);
    expect([maraba!.ex, maraba!.ey]).toEqual(geo.municipios['PA|maraba']!.estado);
    // Mesma microrregião, cidades diferentes: pontos diferentes, cada um começa a própria contagem.
    expect([parauapebas!.x, parauapebas!.y]).not.toEqual([maraba!.x, maraba!.y]);
    expect(parauapebas!.ordem).toBe(0);
  });

  it('município sem desenho próprio (criado depois da geometria) fica no centro da microrregião', () => {
    const r = agregarMapa([ponto({ cidade: 'Mojuí dos Campos' })]);
    expect([r.marcadores[0]!.x, r.marcadores[0]!.y]).toEqual(geo.centroides['PA|Santarém']);
    expect(r.marcadores[0]!.ex).toBeNull();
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

describe('geometria: cada município cai no lugar certo', () => {
  // Desenhos servidos pela tela (apps/web/public/geo), gerados por scripts/geo/dividir-geo.mjs.
  const lerGeo = async (arquivo: string) => {
    const { readFile } = await import('node:fs/promises');
    const { join } = await import('node:path');
    return JSON.parse(await readFile(join(__dirname, '../../../../../web/public/geo', arquivo), 'utf8'));
  };
  const aneis = (d: string) =>
    d
      .split(/[Mm]/)
      .map((t) => (t.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number))
      .filter((n) => n.length >= 6)
      .map((n) => Array.from({ length: n.length / 2 }, (_, i) => [n[2 * i]!, n[2 * i + 1]!] as const));
  const dentro = (d: string, x: number, y: number) => {
    let r = false;
    for (const pts of aneis(d))
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [xi, yi] = pts[i]!;
        const [xj, yj] = pts[j]!;
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) r = !r;
      }
    return r;
  };

  it('no mapa geral: dentro da própria microrregião e do próprio estado; no desenho do estado: dentro do próprio município', async () => {
    const geral = await lerGeo('visao-geral.json');
    const regiao = Object.fromEntries(geral.regioes.map((r: { uf: string; n: string; d: string }) => [`${r.uf}|${r.n}`, r.d]));
    const estados: Record<string, { municipios: Array<{ n: string; d: string }> }> = {};
    for (const uf of ['pa', 'to', 'ma', 'go']) estados[uf.toUpperCase()] = await lerGeo(`${uf}.json`);
    const errados: string[] = [];
    for (const [chave, m] of Object.entries(geo.municipios)) {
      const uf = chave.split('|')[0]!;
      const desenho = estados[uf]!.municipios.find((x) => x.n === m.municipio);
      if (!dentro(regiao[`${uf}|${m.regiao}`], m.geral[0]!, m.geral[1]!)) errados.push(`${chave}: fora da microrregião`);
      if (!dentro(geral.contornos[uf], m.geral[0]!, m.geral[1]!)) errados.push(`${chave}: fora do estado`);
      if (!desenho || !dentro(desenho.d, m.estado[0]!, m.estado[1]!)) errados.push(`${chave}: fora do município`);
    }
    expect(errados).toEqual([]);
  });
});
