import { describe, expect, it } from 'vitest';
import {
  agruparPorRegiao,
  centroideDoPath,
  cidadesDaMicrorregiao,
  corDaEtapa,
  etapasDosGrupos,
  filtrarMarcadores,
  formulariosPorEstado,
  posicaoDaBolinha,
  renumerarPorCidade,
  nivelDeCalor,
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

describe('corDaEtapa', () => {
  it('cores do site de prospecção: pronto verde, saída vermelha, desconhecida cinza', () => {
    expect(corDaEtapa('SL_PRONTO_VENDA')).toBe('#2e9e5b');
    expect(corDaEtapa('SL_DESCARTADO')).toBe('#cc3a26');
    expect(corDaEtapa('???')).toBe('#9aa0ac');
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
  it('região em várias partes (ilhas): centro ponderado pela área de cada parte', () => {
    // quadrado 10x10 em (0,0) e quadrado 2x2 em (100,0): o centro fica perto do grande
    const [x, y] = centroideDoPath('M0 0L10 0L10 10L0 10Z M100 0L102 0L102 2L100 2Z');
    expect(x).toBeCloseTo((5 * 100 + 101 * 4) / 104, 5);
    expect(y).toBeCloseTo((5 * 100 + 1 * 4) / 104, 5);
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

const m = (p: Partial<MarcadorMapa>): MarcadorMapa => ({
  id: 'x', nome: 'Parceiro', uf: 'PA', cidade: 'Marabá', microrregiao: 'Marabá', etapa: 'SL_AGUARDANDO', responsavel: null, x: 0, y: 0, ex: null, ey: null, ordem: 0,
  origem: null, potencial: null, pendencia: 'SEM_CLASSIFICACAO', jaVendeu: false,
  segmento: null, situacaoCadastro: null, trabalhaTelecom: false, ...p,
});
const BASE: MarcadorMapa[] = [
  m({ id: '1', nome: 'Antenas Sul', etapa: 'SL_PRONTO_VENDA', responsavel: 'Ana' }),
  m({ id: '2', nome: 'Net Belém', uf: 'PA', cidade: 'Belém', microrregiao: 'Belém', etapa: 'SL_EM_ATENDIMENTO' }),
  m({ id: '3', nome: 'Goiás Telecom', uf: 'GO', cidade: 'Goiânia', microrregiao: 'Goiânia', etapa: 'SL_MEI', responsavel: 'Ana' }),
];

describe('filtrarMarcadores', () => {
  it('sem filtro, todos', () => {
    expect(filtrarMarcadores(BASE, {})).toHaveLength(3);
  });
  it('estado, microrregião, grupo e responsável combinam com E', () => {
    expect(filtrarMarcadores(BASE, { uf: 'PA' }).map((x) => x.id)).toEqual(['1', '2']);
    expect(filtrarMarcadores(BASE, { uf: 'PA', microrregiao: 'Belém' }).map((x) => x.id)).toEqual(['2']);
    expect(filtrarMarcadores(BASE, { grupo: 'pendencia' }).map((x) => x.id)).toEqual(['3']);
    expect(filtrarMarcadores(BASE, { responsavel: 'Ana', uf: 'GO' }).map((x) => x.id)).toEqual(['3']);
  });
  it('só pronto p/ venda e só potenciais (aguardando ou em atendimento)', () => {
    expect(filtrarMarcadores(BASE, { soProntos: true }).map((x) => x.id)).toEqual(['1']);
    expect(filtrarMarcadores(BASE, { soPotenciais: true }).map((x) => x.id)).toEqual(['2']);
  });
  it('busca por nome, cidade ou responsável, sem acento e sem caixa', () => {
    expect(filtrarMarcadores(BASE, { busca: 'belem' }).map((x) => x.id)).toEqual(['2']);
    expect(filtrarMarcadores(BASE, { busca: 'ANA' }).map((x) => x.id)).toEqual(['1', '3']);
  });
});

describe('filtros do site de prospecção', () => {
  const L: MarcadorMapa[] = [
    m({ id: 'f', origem: 'FORMULARIO', potencial: 'MAIS_20', pendencia: 'FALTA_TREINAR', jaVendeu: true }),
    m({ id: 'v', origem: 'VSM', pendencia: 'SEM_PENDENCIA' }),
    m({ id: 'n' }),
  ];
  const ids = (f: Parameters<typeof filtrarMarcadores>[1]) => filtrarMarcadores(L, f).map((x) => x.id);
  it('origem, potencial e pendência pelo valor exato', () => {
    expect(ids({ origem: 'FORMULARIO' })).toEqual(['f']);
    expect(ids({ potencial: 'MAIS_20' })).toEqual(['f']);
    expect(ids({ pendencia: 'SEM_PENDENCIA' })).toEqual(['v']);
    expect(ids({ pendencia: 'SEM_CLASSIFICACAO' })).toEqual(['n']);
  });
  it('já fez venda: sim só os marcados; não inclui os sem resposta', () => {
    expect(ids({ vendeu: 'sim' })).toEqual(['f']);
    expect(ids({ vendeu: 'nao' })).toEqual(['v', 'n']);
  });
});

describe('segmento, situação do cadastro e internet/telecom', () => {
  const L: MarcadorMapa[] = [
    m({ id: 's', segmento: 'ENERGIA_SOLAR', situacaoCadastro: 'PRONTO', trabalhaTelecom: true }),
    m({ id: 'n' }),
  ];
  const ids = (f: Parameters<typeof filtrarMarcadores>[1]) => filtrarMarcadores(L, f).map((x) => x.id);
  it('filtram pelo valor exato; telecom só os marcados', () => {
    expect(ids({ segmento: 'ENERGIA_SOLAR' })).toEqual(['s']);
    expect(ids({ situacaoCadastro: 'PRONTO' })).toEqual(['s']);
    expect(ids({ soTelecom: true })).toEqual(['s']);
    expect(ids({})).toEqual(['s', 'n']);
  });
});

describe('formulariosPorEstado', () => {
  it('só origem Formulário, por UF, maior primeiro, com a fatia do total', () => {
    const r = formulariosPorEstado([
      m({ uf: 'GO', origem: 'FORMULARIO' }),
      m({ uf: 'PA', origem: 'FORMULARIO' }),
      m({ uf: 'PA', origem: 'FORMULARIO' }),
      m({ uf: 'PA', origem: 'VSM' }),
    ]);
    expect(r.total).toBe(3);
    expect(r.estados).toEqual([
      { uf: 'PA', n: 2, pct: (2 / 3) * 100 },
      { uf: 'GO', n: 1, pct: (1 / 3) * 100 },
    ]);
    expect(formulariosPorEstado([])).toEqual({ total: 0, estados: [] });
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

describe('agruparPorRegiao', () => {
  it('total e prontos por microrregião; máximo', () => {
    const r = agruparPorRegiao(BASE);
    expect(r.regioes['PA|Marabá']).toEqual({ uf: 'PA', microrregiao: 'Marabá', total: 1, prontos: 1 });
    expect(r.max).toBe(1);
    expect(agruparPorRegiao([]).max).toBe(0);
  });
});
