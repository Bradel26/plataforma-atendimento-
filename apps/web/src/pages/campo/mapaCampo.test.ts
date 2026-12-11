import { describe, expect, it } from 'vitest';
import {
  agruparPorRegiao,
  apuracao,
  caixaDosPontos,
  centroideDoPath,
  cidadesDaMicrorregiao,
  filtrarMarcadores,
  formulariosPorEstado,
  LEGENDA_STATUS,
  posicaoDaBolinha,
  renumerarPorCidade,
  ZOOM_MAXIMO,
  nivelDeCalor,
  type FiltroMapa,
  type MarcadorMapa,
} from './mapaCampo';

describe('nivelDeCalor', () => {
  it('zero é sem cor; escala até 6', () => {
    expect(nivelDeCalor(0, 10)).toBe(0);
    expect(nivelDeCalor(3, 4)).toBe(3);
    expect(nivelDeCalor(10, 10)).toBe(6);
    expect(nivelDeCalor(1, 100)).toBe(1);
    expect(nivelDeCalor(0, 0)).toBe(0);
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
  it('região em várias partes (ilhas): centro ponderado pela área de cada parte', () => {
    // quadrado 10x10 em (0,0) e quadrado 2x2 em (100,0): o centro fica perto do grande
    const [x, y] = centroideDoPath('M0 0L10 0L10 10L0 10Z M100 0L102 0L102 2L100 2Z');
    expect(x).toBeCloseTo((5 * 100 + 101 * 4) / 104, 5);
    expect(y).toBeCloseTo((5 * 100 + 1 * 4) / 104, 5);
  });
});


describe('cores de status do site', () => {
  it('as 5 cores dela na legenda, na ordem dos status', () => {
    expect(LEGENDA_STATUS.map((l) => l.status)).toEqual(['Aguardando contato', 'Em atendimento', 'Pronto para venda', 'Não interessado', 'Sem retorno']);
    expect(LEGENDA_STATUS[1]!.cor).toBe('#2f6fd0');
  });
});

const m = (p: Partial<MarcadorMapa>): MarcadorMapa => ({
  id: 'x', nome: 'Parceiro', uf: 'PA', cidade: 'Marabá', microrregiao: 'Marabá', etapa: 'SL_AGUARDANDO', responsavel: null, x: 0, y: 0, ex: null, ey: null, ordem: 0,
  origem: null, potencial: null, pendencia: 'SEM_CLASSIFICACAO', jaVendeu: false,
  segmento: null, situacaoCadastro: null, trabalhaTelecom: false,
  status: null, cor: '#9a948a', pendenciaClasse: 'SEM_CLASSIFICACAO', origemClasse: 'OUTROS', canal: null, responsavelSite: null,
  telefone: null, jaStarlink: null, faixa: null, ...p,
});
const BASE: MarcadorMapa[] = [
  m({ id: '1', nome: 'Antenas Sul', status: 'Pronto para venda', responsavelSite: 'Mateus', telefone: '(94) 99123-0000' }),
  m({ id: '2', nome: 'Net Belém', uf: 'PA', cidade: 'Belém', microrregiao: 'Belém', status: 'Em atendimento' }),
  m({ id: '3', nome: 'Goiás Telecom', uf: 'GO', cidade: 'Goiânia', microrregiao: 'Goiânia', status: 'Não interessado', responsavelSite: 'Mateus' }),
  m({ id: '4', nome: 'Rádio Norte', status: 'Aguardando contato' }),
];
const ids = (l: MarcadorMapa[], f: FiltroMapa) => filtrarMarcadores(l, f).map((x) => x.id);

describe('filtrarMarcadores', () => {
  it('sem filtro, todos', () => {
    expect(filtrarMarcadores(BASE, {})).toHaveLength(4);
  });
  it('estado, microrregião, status e responsável (nome do site) combinam com E', () => {
    expect(ids(BASE, { uf: 'PA' })).toEqual(['1', '2', '4']);
    expect(ids(BASE, { uf: 'PA', microrregiao: 'Belém' })).toEqual(['2']);
    expect(ids(BASE, { status: 'Não interessado' })).toEqual(['3']);
    expect(ids(BASE, { responsavel: 'Mateus', uf: 'GO' })).toEqual(['3']);
  });
  it('atalhos: só pronto p/ venda e só potenciais (aguardando ou em atendimento) pelo status', () => {
    expect(ids(BASE, { soProntos: true })).toEqual(['1']);
    expect(ids(BASE, { soPotenciais: true })).toEqual(['2', '4']);
  });
  it('busca por nome, cidade ou telefone, sem acento e sem caixa', () => {
    expect(ids(BASE, { busca: 'belem' })).toEqual(['2']);
    expect(ids(BASE, { busca: 'RADIO' })).toEqual(['4']);
    expect(ids(BASE, { busca: '99123' })).toEqual(['1']);
  });
  it('busca do site: ignora espaços, acha CNPJ, código REV, nome fantasia e responsável na empresa', () => {
    const L = [
      m({ id: 'g', nome: 'G TECH SOLUCOES LTDA', cnpj: '12345678000199', codigoRev: 'REV-452', outrosNomes: ['Loja da Ana', 'Maria Souza'] }),
      m({ id: 'h', nome: 'Outra Empresa' }),
    ];
    expect(ids(L, { busca: 'gtech' })).toEqual(['g']);
    expect(ids(L, { busca: '12.345.678' })).toEqual(['g']);
    expect(ids(L, { busca: 'REV452' })).toEqual(['g']);
    expect(ids(L, { busca: 'rev-452' })).toEqual(['g']);
    expect(ids(L, { busca: '452' })).toEqual(['g']);
    expect(ids(L, { busca: 'loja da ana' })).toEqual(['g']);
    expect(ids(L, { busca: 'maria' })).toEqual(['g']);
  });
});

describe('filtros do site de prospecção', () => {
  const L: MarcadorMapa[] = [
    m({ id: 'f', potencial: 'MAIS_20', pendenciaClasse: 'FALTA_TREINAR', jaVendeu: true, segmento: 'ENERGIA_SOLAR', situacaoCadastro: 'PRONTO', canal: 'Telecom', trabalhaTelecom: true }),
    m({ id: 'v', pendenciaClasse: 'NAO_CADASTRADO_VIVENSIS', jaStarlink: true }),
    m({ id: 'n' }),
  ];
  it('segmento, potencial, situação do cadastro e canal pelo valor exato', () => {
    expect(ids(L, { segmento: 'ENERGIA_SOLAR' })).toEqual(['f']);
    expect(ids(L, { potencial: 'MAIS_20' })).toEqual(['f']);
    expect(ids(L, { situacaoCadastro: 'PRONTO' })).toEqual(['f']);
    expect(ids(L, { canal: 'Telecom' })).toEqual(['f']);
  });
  it('pendência pela classe do site (inclui não cadastrado e sem classificação)', () => {
    expect(ids(L, { pendencia: 'FALTA_TREINAR' })).toEqual(['f']);
    expect(ids(L, { pendencia: 'NAO_CADASTRADO_VIVENSIS' })).toEqual(['v']);
    expect(ids(L, { pendencia: 'SEM_CLASSIFICACAO' })).toEqual(['n']);
  });
  it('já fez venda: sim só os marcados; não inclui os sem resposta', () => {
    expect(ids(L, { vendeu: 'sim' })).toEqual(['f']);
    expect(ids(L, { vendeu: 'nao' })).toEqual(['v', 'n']);
  });
  it('internet / telecom: trabalha com telecom OU já é Starlink', () => {
    expect(ids(L, { soTelecom: true })).toEqual(['f', 'v']);
  });
});

describe('formulariosPorEstado', () => {
  it('só origem Formulário (classe do site), por UF, maior primeiro, com a fatia do total', () => {
    const r = formulariosPorEstado([
      m({ uf: 'GO', origemClasse: 'FORMULARIO' }),
      m({ uf: 'PA', origemClasse: 'FORMULARIO' }),
      m({ uf: 'PA', origemClasse: 'FORMULARIO' }),
      m({ uf: 'PA', origemClasse: 'VSM' }),
    ]);
    expect(r.total).toBe(3);
    expect(r.estados).toEqual([
      { uf: 'PA', n: 2, pct: (2 / 3) * 100 },
      { uf: 'GO', n: 1, pct: (1 / 3) * 100 },
    ]);
    expect(formulariosPorEstado([])).toEqual({ total: 0, estados: [] });
  });
});

describe('apuracao', () => {
  const L: MarcadorMapa[] = [
    m({ uf: 'PA', origemClasse: 'VSM', status: 'Aguardando contato' }),
    m({ uf: 'PA', origemClasse: 'VSM', status: 'Em atendimento', jaVendeu: true }),
    m({ uf: 'PA', origemClasse: 'FORMULARIO', status: 'Pronto para venda' }),
    m({ uf: 'GO', origemClasse: 'OUTROS', status: 'Não interessado' }),
    m({ uf: 'GO', status: null }),
  ];
  const estado = (r: ReturnType<typeof apuracao>, uf: string) => r.estados.find((e) => e.uf === uf)!;

  it('Empresas: todas contam; % do estado = VSM ÷ universo VSM (PA: 2 de 287 = 0,7%)', () => {
    const r = apuracao(L, 'EMPRESAS');
    expect(r.total).toBe(5);
    expect(r.totalVsm).toBe(2);
    expect(r.universoTotal).toBe(797);
    expect(estado(r, 'PA')).toEqual({ uf: 'PA', valor: 3, vsm: 2, universo: 287, pct: 0.7, outras: 1 });
    expect(estado(r, 'GO')).toMatchObject({ valor: 2, vsm: 0, pct: 0, outras: 2 });
    expect(r.estados.map((e) => e.uf)).toEqual(['PA', 'TO', 'MA', 'GO']);
  });
  it('Contatadas: status preenchido e diferente de Aguardando contato; % = fatia do total da métrica', () => {
    const r = apuracao(L, 'CONTATADAS');
    expect(r.total).toBe(3);
    expect(estado(r, 'PA')).toMatchObject({ valor: 2, pct: 66.7 });
    expect(estado(r, 'GO')).toMatchObject({ valor: 1, pct: 33.3 });
    expect(r.pctGeral).toBe(60);
  });
  it('Qualificadas: Em atendimento ou Pronto para venda', () => {
    expect(apuracao(L, 'QUALIFICADAS').total).toBe(2);
  });
  it('Vendas: já fez venda', () => {
    const r = apuracao(L, 'VENDAS');
    expect(r.total).toBe(1);
    expect(estado(r, 'PA').valor).toBe(1);
  });
});

describe('agruparPorRegiao', () => {
  it('total e credenciados (Pronto para venda) por microrregião; máximo', () => {
    const r = agruparPorRegiao(BASE);
    expect(r.regioes['PA|Marabá']).toMatchObject({ uf: 'PA', microrregiao: 'Marabá', total: 2, credenciados: 1 });
    expect(r.max).toBe(2);
    expect(agruparPorRegiao([]).max).toBe(0);
  });
});

describe('posicaoDaBolinha', () => {
  it('a primeira da cidade fica no ponto do município; as outras em espiral, a distância em pixels', () => {
    expect(posicaoDaBolinha(m({ x: 100, y: 200 }), 2, false)).toEqual([100, 200]);
    const [x, y] = posicaoDaBolinha(m({ x: 100, y: 200, ordem: 4 }), 2, false)!;
    // passo de 3,4 px * √4 = 6,8 px → 13,6 unidades com 2 unidades por pixel
    expect(Math.hypot(x - 100, y - 200)).toBeCloseTo(13.6, 5);
  });
  it('no desenho do estado usa o ponto do estado; sem ele, a bolinha não aparece', () => {
    expect(posicaoDaBolinha(m({ x: 1, y: 1, ex: 50, ey: 60 }), 1, true)).toEqual([50, 60]);
    expect(posicaoDaBolinha(m({ x: 1, y: 1 }), 1, true)).toBeNull();
  });
});

describe('renumerarPorCidade', () => {
  it('numera de novo só os visíveis, por cidade, para o cacho não ficar com buracos', () => {
    const r = renumerarPorCidade([
      m({ id: 'a', cidade: 'Marabá', ordem: 3 }),
      m({ id: 'b', cidade: 'Belém', ordem: 7 }),
      m({ id: 'c', cidade: 'Marabá', ordem: 9 }),
    ]);
    expect(r.map((x) => [x.id, x.ordem])).toEqual([['a', 0], ['b', 0], ['c', 1]]);
  });
  it('mesma cidade em UF diferente não divide a contagem', () => {
    const r = renumerarPorCidade([m({ uf: 'GO', cidade: 'Palmeiras' }), m({ uf: 'TO', cidade: 'Palmeiras' })]);
    expect(r.map((x) => x.ordem)).toEqual([0, 0]);
  });
});

describe('caixaDosPontos (⤢)', () => {
  const inicial = { x: 0, y: 0, w: 1000, h: 500 };
  it('sem pontos, quadro inicial', () => {
    expect(caixaDosPontos([], inicial)).toEqual(inicial);
  });
  it('envolve os pontos com margem e mantém a proporção do quadro', () => {
    const c = caixaDosPontos([[100, 100], [300, 200]], inicial);
    expect(c.w / c.h).toBeCloseTo(2);
    expect(c.x).toBeLessThan(100);
    expect(c.x + c.w).toBeGreaterThan(300);
    expect(c.y).toBeLessThan(100);
    expect(c.y + c.h).toBeGreaterThan(200);
  });
  it('um ponto só não aproxima além do zoom máximo', () => {
    expect(caixaDosPontos([[500, 250]], inicial).w).toBeGreaterThanOrEqual(1000 / ZOOM_MAXIMO);
  });
});
