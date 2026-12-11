import { describe, expect, it } from 'vitest';
import { SUGESTOES, descricaoDaPesquisa, filtrarHistorico, formatarCnpj, linkSeguro, marcarCadastrado, microrregioesDoEstado, type Candidato, type PesquisaResumo } from './prospeccaoCampo';

const c = (n: Partial<Candidato>): Candidato => ({
  nome: 'X', tipo: '', endereco: '', cidade: '', uf: '', telefone: '', whatsapp: false, site: '', fonte: '',
  rede: null, handle: null, lat: null, lng: null, origem: 'MAPS', perfil: '', jaNaBase: false, ...n,
});

describe('descricaoDaPesquisa', () => {
  it('termo, local e fonte; sem termo e sem local usa os padrões', () => {
    expect(descricaoDaPesquisa({ termo: 'antena', cidade: 'Marabá', uf: 'PA', escopo: 'MAPS' })).toBe('antena · Marabá/PA · Google Maps');
    expect(descricaoDaPesquisa({ termo: '', cidade: '', uf: '', escopo: 'SOCIAL' })).toBe(
      'termo padrão Starlink · Brasil · Redes sociais (Instagram/Facebook)',
    );
  });
});

describe('marcarCadastrado', () => {
  it('só o achado cadastrado vira "já na base"', () => {
    const a = c({ nome: 'A', telefone: '1', fonte: 'f1' });
    const b = c({ nome: 'B', telefone: '2', fonte: 'f2' });
    expect(marcarCadastrado([a, b], a).map((x) => x.jaNaBase)).toEqual([true, false]);
  });
});

describe('linkSeguro', () => {
  it('só http/https vira link', () => {
    expect(linkSeguro('https://maps.google.com/?cid=1')).toBe('https://maps.google.com/?cid=1');
    expect(linkSeguro('javascript:alert(1)')).toBeNull();
    expect(linkSeguro(' JavaScript:alert(1)')).toBeNull();
    expect(linkSeguro('data:text/html,x')).toBeNull();
    expect(linkSeguro('')).toBeNull();
  });
});

describe('formatarCnpj', () => {
  it('formata 14 dígitos; o resto vira vazio', () => {
    expect(formatarCnpj('12345678000195')).toBe('12.345.678/0001-95');
    expect(formatarCnpj('123')).toBe('');
    expect(formatarCnpj(null)).toBe('');
  });
});

describe('busca pela base da Receita', () => {
  it('sem atalhos de redes sociais (sem API paga)', () => {
    expect(SUGESTOES.map((g) => g.grupo)).not.toContain('Redes sociais');
  });
  it('a pesquisa por microrregião aparece no histórico', () => {
    expect(descricaoDaPesquisa({ termo: 'antena', cidade: '', uf: 'PA', escopo: 'RECEITA', microrregiao: 'Marabá' })).toBe(
      'antena · microrregião Marabá/PA · Receita Federal (CNPJ)',
    );
  });
});

describe('microrregioesDoEstado', () => {
  it('as microrregiões do estado, em ordem alfabética, sem repetir', () => {
    const geo = { w: 1, h: 1, contornos: {}, regioes: [
      { n: 'Marabá', uf: 'PA', d: '', cx: 0, cy: 0 },
      { n: 'Belém', uf: 'PA', d: '', cx: 0, cy: 0 },
      { n: 'Palmas', uf: 'TO', d: '', cx: 0, cy: 0 },
      { n: 'Belém', uf: 'PA', d: '', cx: 0, cy: 0 },
    ] };
    expect(microrregioesDoEstado(geo, 'PA')).toEqual(['Belém', 'Marabá']);
    expect(microrregioesDoEstado(geo, 'SP')).toEqual([]);
  });
});

describe('filtrarHistorico', () => {
  const h = (id: string, uf: string): PesquisaResumo => ({ id, termo: '', uf, cidade: '', microrregiao: '', escopo: 'RECEITA', total: 0, novos: 0, atualizadoEm: '' });
  it('pela região (estado) da pesquisa; vazio mostra todas', () => {
    const lista = [h('1', 'PA'), h('2', 'TO'), h('3', 'PA')];
    expect(filtrarHistorico(lista, 'PA').map((x) => x.id)).toEqual(['1', '3']);
    expect(filtrarHistorico(lista, '')).toHaveLength(3);
  });
});
