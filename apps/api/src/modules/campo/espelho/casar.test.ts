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
    expect(r).toEqual({ ligados: [{ idDela: 1, credenciamentoId: 'a' }], novos: [], separados: [], ambiguos: [] });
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

  it('cartão já ligado por vínculo não recebe outra empresa dela pelo telefone: a outra ganha cartão próprio', () => {
    const r = casarEmpresas([dela(1, { telefone: '(62) 3333-4444' }), dela(2, { telefone: '(62) 3333-4444' })], [cartao('a', { telefones: ['6233334444'] })], new Map([[1, 'a']]));
    expect(r.ligados).toEqual([{ idDela: 1, credenciamentoId: 'a' }]);
    expect(r.separados).toEqual([2]);
    expect(r.ambiguos).toEqual([]);
  });

  it('várias empresas dela no mesmo cartão livre: liga a de mesmo nome e as outras ganham cartão próprio', () => {
    const r = casarEmpresas(
      [
        dela(912, { nome: 'BRADEL ELETROELETRONICOS LTDA.', telefone: '(62) 3333-4444' }),
        dela(172, { nome: 'BRADEL GOIAS DISTRIBUICAO LTDA.', telefone: '(62) 3333-4444' }),
        dela(512, { nome: 'BRADEL MARANHAO ELETRO-ELETRONICOS LTDA.', telefone: '(62) 3333-4444' }),
      ],
      [cartao('a', { telefones: ['6233334444'], nomes: ['BRADEL GOIAS DISTRIBUICAO LTDA'] })],
      new Map(),
    );
    expect(r.ligados).toEqual([{ idDela: 172, credenciamentoId: 'a' }]);
    expect(r.separados).toEqual([912, 512]);
    expect(r.ambiguos).toEqual([]);
  });

  it('filial com cartão próprio já cadastrado aqui (mesmo nome, mesma cidade, sem telefone) liga nele em vez de criar outro', () => {
    const r = casarEmpresas(
      [
        dela(172, { nome: 'BRADEL GOIAS DISTRIBUICAO LTDA.', telefone: '(62) 3333-4444', cidade: 'Goiania', uf: 'GO' }),
        dela(512, { nome: 'BRADEL MARANHAO ELETRO-ELETRONICOS LTDA.', telefone: '(62) 3333-4444', cidade: 'Sao Luis', uf: 'MA' }),
      ],
      [
        cartao('a', { telefones: ['6233334444'], nomes: ['BRADEL GOIAS DISTRIBUICAO LTDA'], cidade: 'Goiania', uf: 'GO' }),
        cartao('b', { nomes: ['BRADEL MARANHAO ELETRO-ELETRONICOS LTDA.'], cidade: 'Sao Luis', uf: 'MA' }),
      ],
      new Map(),
    );
    expect(r.ligados).toEqual([
      { idDela: 172, credenciamentoId: 'a' },
      { idDela: 512, credenciamentoId: 'b' },
    ]);
    expect(r.separados).toEqual([]);
  });

  it('o cartão de mesmo nome que já é de outra empresa dela não serve: a filial ganha cartão próprio', () => {
    const r = casarEmpresas(
      [dela(7, {}), dela(8, {}), dela(1, { nome: 'DIGISAT DISTRIBUIDORA LTDA', telefone: '(98) 3333-4444', cidade: 'Imperatriz', uf: 'MA' })],
      [cartao('a', { telefones: ['9833334444'] }), cartao('b', { nomes: ['DIGISAT DISTRIBUIDORA LTDA'], cidade: 'Imperatriz', uf: 'MA' })],
      new Map([[7, 'a'], [8, 'b']]),
    );
    expect(r.separados).toEqual([1]);
  });

  it('duas empresas dela com o nome do cartão livre continuam ambíguas (não dá para saber qual é)', () => {
    const r = casarEmpresas(
      [dela(1, { nome: 'DIGISAT DISTRIBUIDORA LTDA', telefone: '(98) 3333-4444' }), dela(2, { nome: 'DIGISAT DISTRIBUIDORA LTDA', telefone: '(98) 3333-4444' })],
      [cartao('a', { telefones: ['9833334444'], nomes: ['DIGISAT DISTRIBUIDORA LTDA'] })],
      new Map(),
    );
    expect(r.ligados).toEqual([]);
    expect(r.separados).toEqual([]);
    expect(r.ambiguos.map((a) => a.idDela)).toEqual([1, 2]);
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
    expect(r).toEqual({ ligados: [], novos: [], separados: [], ambiguos: [{ idDela: 1, nome: 'Sat Norte', candidatos: ['a', 'b'] }] });
  });

  it('nome igual na mesma cidade casa; em outra cidade vira novo', () => {
    const cartoes = [cartao('a', { nomes: ['Eletro Wendel'], cidade: 'Itapecuru Mirim', uf: 'MA' })];
    expect(casarEmpresas([dela(1, { nome: 'ELETRO WENDEL', cidade: 'Itapecuru-Mirim', uf: 'MA' })], cartoes, new Map()).ligados).toHaveLength(1);
    expect(casarEmpresas([dela(1, { nome: 'ELETRO WENDEL', cidade: 'Itapecuru Mirim', uf: 'MA' })], cartoes, new Map()).ligados).toEqual([{ idDela: 1, credenciamentoId: 'a' }]);
    expect(casarEmpresas([dela(1, { nome: 'Eletro Wendel', cidade: 'Chapadinha', uf: 'MA' })], cartoes, new Map()).novos).toEqual([1]);
  });

  it('cartão sem cidade casa pelo nome no mesmo estado', () => {
    const r = casarEmpresas([dela(1, { nome: 'B S LACERDA LTDA', cidade: 'Trindade', uf: 'GO' })], [cartao('a', { nomes: ['B S LACERDA LTDA'], uf: 'GO' })], new Map());
    expect(r.ligados).toEqual([{ idDela: 1, credenciamentoId: 'a' }]);
  });

  it('cartão sem cidade e sem UF casa pelo nome', () => {
    const r = casarEmpresas([dela(1, { nome: 'ELETRO RICARDO', cidade: 'Paulo Ramos', uf: 'MA' })], [cartao('a', { nomes: ['ELETRO RICARDO'] })], new Map());
    expect(r.ligados).toEqual([{ idDela: 1, credenciamentoId: 'a' }]);
  });

  it('cartão sem cidade em outro estado não casa', () => {
    const r = casarEmpresas([dela(1, { nome: 'B S LACERDA LTDA', cidade: 'Trindade', uf: 'GO' })], [cartao('a', { nomes: ['B S LACERDA LTDA'], uf: 'PA' })], new Map());
    expect(r.novos).toEqual([1]);
  });

  it('cartão com outra cidade não casa pelo nome', () => {
    const r = casarEmpresas([dela(1, { nome: 'B S LACERDA LTDA', cidade: 'Trindade', uf: 'GO' })], [cartao('a', { nomes: ['B S LACERDA LTDA'], cidade: 'Goiânia', uf: 'GO' })], new Map());
    expect(r.novos).toEqual([1]);
  });

  it('MEI: o CNPJ no começo do nome não atrapalha (aqui veio cortado)', () => {
    const r = casarEmpresas(
      [dela(1, { nome: '15.232.266 FRANCIVALDO NAZARIO CARVALHO', cidade: 'Araioses', uf: 'MA' })],
      [cartao('a', { nomes: ['232.266 FRANCIVALDO NAZARIO CARVALHO'], uf: 'MA' })],
      new Map(),
    );
    expect(r.ligados).toEqual([{ idDela: 1, credenciamentoId: 'a' }]);
  });

  it('nome dela truncado casa com o nome inteiro daqui', () => {
    const r = casarEmpresas(
      [dela(1, { nome: '50.566.911 ARIADNA CAMILA DE SOUZA ARAUJ', cidade: 'Inhumas', uf: 'GO' })],
      [cartao('a', { nomes: ['566.911 ARIADNA CAMILA DE SOUZA ARAUJO'], uf: 'GO' })],
      new Map(),
    );
    expect(r.ligados).toEqual([{ idDela: 1, credenciamentoId: 'a' }]);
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
