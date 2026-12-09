import { describe, expect, it } from 'vitest';
import { casarEmpresas, casarResponsavel, type CartaoParaCasar } from './casar';
import type { CartaoEspelhado } from './mapear';

/*
 * Qual cartão da plataforma é cada empresa do site de prospecção. Ordem:
 * vínculo já gravado, CNPJ, telefone, nome parecido na mesma cidade. Mais de um
 * candidato no critério que decidiu = ambíguo (não liga nem cria).
 */

const dela = (idDela: number, p: Partial<CartaoEspelhado['parceiro']>) => ({
  idDela,
  cartao: { parceiro: { nome: 'X', empresa: null, ...p }, campos: {}, vinculo: { observacoes: null, proximaAcao: null, proximaAcaoEm: null, ultimoContatoEm: null }, responsavelNome: null } as CartaoEspelhado,
});
const cartao = (id: string, c: Partial<CartaoParaCasar> = {}): CartaoParaCasar => ({ id, cnpj: null, telefones: [], nomes: [], cidade: null, uf: null, ...c });

describe('casarEmpresas', () => {
  it('vínculo gravado vence o CNPJ', () => {
    const r = casarEmpresas([dela(1, { cnpj: '11222333000181' })], [cartao('a'), cartao('b', { cnpj: '11222333000181' })], new Map([[1, 'a']]));
    expect(r).toEqual({ ligados: [{ idDela: 1, credenciamentoId: 'a' }], novos: [], ambiguos: [] });
  });

  it('dois ids dela com o mesmo CNPJ (duplicata dela) ligam no mesmo cartão', () => {
    const r = casarEmpresas([dela(1, { cnpj: '11222333000181' }), dela(2, { cnpj: '11222333000181' })], [cartao('a', { cnpj: '11222333000181' })], new Map());
    expect(r.ligados).toEqual([
      { idDela: 1, credenciamentoId: 'a' },
      { idDela: 2, credenciamentoId: 'a' },
    ]);
  });

  it('dois ids dela no mesmo cartão por vínculo gravado (fundido aqui) ligam os dois', () => {
    const r = casarEmpresas([dela(1, {}), dela(2, {})], [cartao('a')], new Map([[1, 'a'], [2, 'a']]));
    expect(r.ligados).toHaveLength(2);
  });

  it('empresas dela que dividem o telefone não caem no mesmo cartão: as que casaram por telefone ficam ambíguas', () => {
    const r = casarEmpresas(
      [dela(1, { nome: 'Bradel Goiânia', telefone: '(62) 3333-4444' }), dela(2, { nome: 'Bradel Anápolis', telefone: '(62) 3333-4444' })],
      [cartao('a', { telefones: ['6233334444'] })],
      new Map(),
    );
    expect(r.ligados).toEqual([]);
    expect(r.ambiguos).toEqual([
      { idDela: 1, nome: 'Bradel Goiânia', candidatos: ['a'] },
      { idDela: 2, nome: 'Bradel Anápolis', candidatos: ['a'] },
    ]);
  });

  it('cartão já ligado por vínculo não recebe outra empresa dela pelo telefone', () => {
    const r = casarEmpresas([dela(1, { telefone: '(62) 3333-4444' }), dela(2, { telefone: '(62) 3333-4444' })], [cartao('a', { telefones: ['6233334444'] })], new Map([[1, 'a']]));
    expect(r.ligados).toEqual([{ idDela: 1, credenciamentoId: 'a' }]);
    expect(r.ambiguos.map((a) => a.idDela)).toEqual([2]);
  });

  it('CNPJ casa', () => {
    expect(casarEmpresas([dela(1, { cnpj: '11222333000181' })], [cartao('a', { cnpj: '11222333000181' })], new Map()).ligados).toEqual([{ idDela: 1, credenciamentoId: 'a' }]);
  });

  it('telefone casa quando não há CNPJ (com e sem nono dígito)', () => {
    const r = casarEmpresas([dela(1, { telefone: '5594991234567' })], [cartao('a', { telefones: ['(94) 9123-4567'] })], new Map());
    expect(r.ligados).toEqual([{ idDela: 1, credenciamentoId: 'a' }]);
  });

  it('dois cartões com o mesmo telefone → ambíguo', () => {
    const r = casarEmpresas([dela(1, { nome: 'Sat Norte', telefone: '94991234567' })], [cartao('a', { telefones: ['94991234567'] }), cartao('b', { telefones: ['94991234567'] })], new Map());
    expect(r).toEqual({ ligados: [], novos: [], ambiguos: [{ idDela: 1, nome: 'Sat Norte', candidatos: ['a', 'b'] }] });
  });

  it('nome igual na mesma cidade casa; em outra cidade vira novo', () => {
    const cartoes = [cartao('a', { nomes: ['Eletro Wendel'], cidade: 'Itapecuru Mirim', uf: 'MA' })];
    expect(casarEmpresas([dela(1, { nome: 'ELETRO WENDEL', cidade: 'Itapecuru-Mirim', uf: 'MA' })], cartoes, new Map()).ligados).toHaveLength(1);
    expect(casarEmpresas([dela(1, { nome: 'ELETRO WENDEL', cidade: 'Itapecuru Mirim', uf: 'MA' })], cartoes, new Map()).ligados).toEqual([{ idDela: 1, credenciamentoId: 'a' }]);
    expect(casarEmpresas([dela(1, { nome: 'Eletro Wendel', cidade: 'Chapadinha', uf: 'MA' })], cartoes, new Map()).novos).toEqual([1]);
  });

  it('CNPJ diferente não casa por telefone (pessoa com duas empresas)', () => {
    const r = casarEmpresas([dela(1, { cnpj: '11222333000181', telefone: '94991234567' })], [cartao('a', { cnpj: '99888777000166', telefones: ['94991234567'] })], new Map());
    expect(r.novos).toEqual([1]);
  });
});

describe('casarResponsavel', () => {
  const usuarios = [
    { id: 'u1', nome: 'Luís Carlos Silva' },
    { id: 'u2', nome: 'Mateus Souza' },
    { id: 'u3', nome: 'Mateus Lima' },
    { id: 'u4', nome: 'Ronaldo' },
  ];
  it.each([
    ['Luis Carlos', 'u1'],
    ['ronaldo', 'u4'],
    ['  Ronaldo ', 'u4'],
    ['Mateus', null],
    ['Sunamita', null],
    [null, null],
  ])('%s → %s', (nome, id) => {
    expect(casarResponsavel(nome, usuarios)).toBe(id);
  });
});
