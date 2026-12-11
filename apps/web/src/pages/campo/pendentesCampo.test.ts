import { describe, expect, it } from 'vitest';
import { consultoresDosPendentes, filtrarPendentes, linhaDaVarredura, type EstadoDaVarredura, type Pendente } from './pendentesCampo';

const p = (n: Partial<Pendente>): Pendente => ({
  id: 'p', nome: 'X', tipo: '', endereco: '', cidade: '', uf: 'PA', telefone: '', whatsapp: false, site: '', fonte: '',
  rede: null, perfil: '', cnpj: null, razaoSocial: null, email: null, origem: 'VARREDURA', termo: '', encontradoEm: '2026-12-09T09:01:00.000Z', jaNaBase: false, microrregiao: '', responsavel: '', ...n,
});

describe('filtrarPendentes', () => {
  const lista = [
    p({ id: '1', nome: 'Sat Antenas', cidade: 'Marabá', uf: 'PA' }),
    p({ id: '2', nome: 'Câmeras Palmas', cidade: 'Palmas', uf: 'TO' }),
    p({ id: '3', nome: 'Loja Y', cidade: 'Marabá', uf: 'PA', jaNaBase: true }),
  ];
  it('por estado e por nome ou cidade, sem acento', () => {
    expect(filtrarPendentes(lista, { uf: 'TO', busca: '', responsavel: '' }).map((x) => x.id)).toEqual(['2']);
    expect(filtrarPendentes(lista, { uf: '', busca: 'maraba', responsavel: '' }).map((x) => x.id)).toEqual(['1', '3']);
    expect(filtrarPendentes(lista, { uf: '', busca: 'camera', responsavel: '' }).map((x) => x.id)).toEqual(['2']);
  });
});

describe('linhaDaVarredura', () => {
  const base: EstadoDaVarredura = {
    configurada: true, fontes: { maps: false, receita: true }, cidadesPorDia: 10, totalCidades: 745, cobertura: 350, pendentes: 289,
    ultimaEm: '2026-12-09T09:01:00.000Z',
    ultimoResumo: { data: '', termo: 'revenda Starlink', cidades: [], buscas: 10, novos: 7, jaNaBase: 2, jaNaFila: 1, excluidos: 0, erros: 0 },
  };
  it('última rodada em horário de Brasília, novos e cobertura', () => {
    expect(linhaDaVarredura(base)).toBe('Varredura automática diária (10 cidades/dia, base da Receita) · última: 09/12/2026 06:01 · 7 novo(s), 2 já na base · cobertura: 350/745 cidades');
  });
  it('antes da primeira rodada e sem chave', () => {
    expect(linhaDaVarredura({ ...base, ultimaEm: null, ultimoResumo: null, cobertura: 0 })).toBe(
      'Varredura automática diária (10 cidades/dia, base da Receita) · ainda não rodou · cobertura: 0/745 cidades',
    );
    expect(linhaDaVarredura({ ...base, configurada: false })).toBe('Varredura automática parada: falta importar a base da Receita Federal');
  });
});

describe('consultor dos pendentes', () => {
  const lista = [
    p({ id: '1', responsavel: 'Leandro' }),
    p({ id: '2', responsavel: 'Mateus' }),
    p({ id: '3', responsavel: 'Leandro' }),
    p({ id: '4', responsavel: '' }),
  ];
  it('filtra pelo consultor do território', () => {
    expect(filtrarPendentes(lista, { uf: '', busca: '', responsavel: 'Leandro' }).map((x) => x.id)).toEqual(['1', '3']);
  });
  it('lista os consultores sem repetir, em ordem, sem o vazio', () => {
    expect(consultoresDosPendentes(lista)).toEqual(['Leandro', 'Mateus']);
  });
});
