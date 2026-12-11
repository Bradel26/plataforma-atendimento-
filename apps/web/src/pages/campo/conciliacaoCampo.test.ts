import { describe, expect, it } from 'vitest';
import { filtrarPares, semOsCartoes, type CartaoConciliacao, type ParConciliacao } from './conciliacaoCampo';

const cartao = (id: string, c: Partial<CartaoConciliacao> = {}): CartaoConciliacao => ({
  id,
  nome: `Parceiro ${id}`,
  contato: 'Fulano',
  cnpj: null,
  telefone: null,
  email: null,
  cidade: 'Marabá',
  uf: 'PA',
  etapa: 'Em atendimento',
  responsavel: null,
  origem: null,
  criadoEm: '2026-12-01T00:00:00.000Z',
  ultimaInteracaoEm: '2026-12-01T00:00:00.000Z',
  camposPreenchidos: 0,
  idVsm: null,
  origemContato: null,
  statusComercial: null,
  ...c,
});

const par = (a: CartaoConciliacao, b: CartaoConciliacao, p: Partial<ParConciliacao> = {}): ParConciliacao => ({
  chave: `${a.id}|${b.id}`,
  a,
  b,
  score: 80,
  sinais: { telefone: true },
  decisivo: false,
  confianca: 'PROVAVEL',
  principal: a.id,
  ...p,
});

describe('filtrarPares', () => {
  const p1 = par(cartao('1', { nome: 'Norte Telecom' }), cartao('2', { telefone: '(94) 99123-4567' }));
  const p2 = par(cartao('3', { cidade: 'Palmas', uf: 'TO' }), cartao('4'), { confianca: 'CERTEZA' });

  it('filtra pela confiança', () => {
    expect(filtrarPares([p1, p2], { confianca: 'CERTEZA', busca: '' })).toEqual([p2]);
  });

  it('busca no nome, cidade ou telefone de qualquer um dos dois, sem acento nem máscara', () => {
    expect(filtrarPares([p1, p2], { confianca: '', busca: 'norte' })).toEqual([p1]);
    expect(filtrarPares([p1, p2], { confianca: '', busca: 'palmas' })).toEqual([p2]);
    expect(filtrarPares([p1, p2], { confianca: '', busca: '991234567' })).toEqual([p1]);
    expect(filtrarPares([p1, p2], { confianca: '', busca: 'maraba' })).toHaveLength(2);
  });
});

describe('semOsCartoes', () => {
  it('tira todo par que tenha o cartão arquivado', () => {
    const p1 = par(cartao('1'), cartao('2'));
    const p2 = par(cartao('2'), cartao('3'));
    const p3 = par(cartao('4'), cartao('5'));
    expect(semOsCartoes([p1, p2, p3], ['2'])).toEqual([p3]);
  });
});
