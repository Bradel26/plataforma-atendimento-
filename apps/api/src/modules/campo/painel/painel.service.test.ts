import { beforeEach, describe, expect, it, vi } from 'vitest';

const { buscar, whereDaConsulta } = vi.hoisted(() => ({ buscar: vi.fn(), whereDaConsulta: vi.fn() }));

vi.mock('../../../lib/prisma', () => ({ prisma: { credenciamento: { findMany: buscar } } }));
vi.mock('../../../lib/tenant', () => ({ organizacaoAtual: () => 'org-1', usuarioAtual: () => ({ id: 'u-1' }) }));
vi.mock('../../esteira/consultas.service', () => ({ whereDaConsulta }));

import { empresasDoCartao, linhasDoPainel, parseChips, parseCartao } from './painel.service';

const cartao = (id: string, starlink: Record<string, unknown> | null,extra: Record<string, unknown> = {}) => ({
  id,
  criadoEm: new Date('2026-12-01T00:00:00Z'),
  contato: { nome: `Contato ${id}`, telefone: '63999990000', cidade: 'Palmas', uf: 'TO' },
  conta: null,
  responsavel: { nome: 'Mateus da Silva' },
  starlink,
  ...extra,
});

beforeEach(() => {
  buscar.mockReset();
  whereDaConsulta.mockReset();
  whereDaConsulta.mockResolvedValue({ CARTEIRA: true });
});

describe('linhasDoPainel', () => {
  it('lê pela carteira da Esteira (whereDaConsulta) e monta a linha com os textos do site', async () => {
    buscar.mockResolvedValue([
      cartao('a', { responsavelTexto: 'Mateus', segmento: 'TELECOM_ISP', faixaPotencial: 'MAIS_20', statusComercial: 'Em atendimento', origemContato: 'VSM' }),
      cartao('b', { responsavelTexto: null }),
      cartao('c', null),
    ]);
    const linhas = await linhasDoPainel();
    expect(whereDaConsulta).toHaveBeenCalledWith('STARLINK', {}, expect.any(Date));
    expect(buscar.mock.calls[0]![0].where).toEqual({ CARTEIRA: true });
    expect(linhas[0]).toMatchObject({ id: 'a', nome: 'Contato a', uf: 'TO', responsavel: 'Mateus', faixa: '20+ vendas/mês', status: 'Em atendimento', origem: 'VSM' });
    expect(linhas[0]!.segmento).not.toBeNull();
    expect(linhas[1]!.responsavel).toBe('Mateus da Silva');
    expect(linhas[2]).toMatchObject({ id: 'c', status: null, origem: null, responsavel: 'Mateus da Silva' });
  });
});

describe('parseChips e parseCartao', () => {
  it('CSV de códigos; código desconhecido é recusado', () => {
    expect(parseChips({ origem: 'VSM,FORMULARIO', status: 'Em atendimento' })).toEqual({ origem: ['VSM', 'FORMULARIO'], status: ['Em atendimento'] });
    expect(() => parseChips({ origem: 'VSM,XYZ' })).toThrow();
    expect(() => parseChips({ status: 'Outro status' })).toThrow();
  });
  it('cartão do drill: grupo:valor', () => {
    expect(parseCartao('pendencia:FALTA_TREINAR')).toEqual({ pendencia: ['FALTA_TREINAR'] });
    expect(parseCartao('status:Em atendimento')).toEqual({ status: ['Em atendimento'] });
    expect(() => parseCartao('etapa:X')).toThrow();
  });
});

describe('empresasDoCartao', () => {
  it('devolve só as do cartão, dentro dos chips', async () => {
    buscar.mockResolvedValue([
      cartao('a', { pendenciaVsm: 'Falta treinar', origemContato: 'VSM' }),
      cartao('b', { pendenciaVsm: 'Sem pendência', origemContato: 'VSM' }),
      cartao('c', { pendenciaVsm: 'Falta treinar', origemContato: 'Formulário' }),
    ]);
    const r = await empresasDoCartao({ origem: ['VSM'] }, { pendencia: ['FALTA_TREINAR'] });
    expect(r.map((e) => e.id)).toEqual(['a']);
    expect(r[0]).toEqual({ id: 'a', nome: 'Contato a', cidade: 'Palmas', uf: 'TO', status: null, responsavel: 'Mateus da Silva', telefone: '63999990000' });
  });
});
