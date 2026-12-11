import { beforeEach, describe, expect, it, vi } from 'vitest';

const { buscar, whereDaConsulta } = vi.hoisted(() => ({ buscar: vi.fn(), whereDaConsulta: vi.fn() }));

vi.mock('../../../lib/prisma', () => ({ prisma: { credenciamento: { findMany: buscar } } }));
vi.mock('../../esteira/consultas.service', () => ({ whereDaConsulta }));

import { produtividadeDoCampo } from './produtividade.service';

const vinculo = (id: string, starlink: Record<string, unknown>, conta: Record<string, unknown> | null = null) => ({
  id,
  contato: { nome: `Contato ${id}`, cidade: 'Palmas', uf: 'to' },
  conta,
  responsavel: { nome: 'Mateus' },
  starlink,
});

beforeEach(() => {
  buscar.mockReset();
  whereDaConsulta.mockReset();
  whereDaConsulta.mockResolvedValue({ CARTEIRA: true });
});

describe('produtividadeDoCampo', () => {
  it('lê pela carteira: quem já vendeu e os instaladores sem venda própria', async () => {
    buscar
      .mockResolvedValueOnce([vinculo('a', { vendasVsm: 5, instalacoesVsm: 3, idVsm: 'V1' }, { nome: 'Loja A Ltda', cnpj: '1', cidade: null, uf: null })])
      .mockResolvedValueOnce([vinculo('b', { vendasVsm: null, instalacoesVsm: 2, idVsm: null })]);
    const r = await produtividadeDoCampo();
    expect(whereDaConsulta).toHaveBeenCalledWith('STARLINK', {}, expect.any(Date));
    expect(buscar.mock.calls[0]![0].where).toEqual({ AND: [{ CARTEIRA: true }, { starlink: { jaVendeu: true } }] });
    expect(buscar.mock.calls[1]![0].where).toEqual({
      AND: [{ CARTEIRA: true }, { starlink: { instalacoesVsm: { gte: 1 }, OR: [{ vendasVsm: null }, { vendasVsm: { lte: 0 } }] } }],
    });
    expect(r.itens).toEqual([
      { id: 'a', nome: 'Loja A Ltda', razaoSocial: 'Loja A Ltda', cnpj: '1', idVsm: 'V1', cidade: 'Palmas', uf: 'TO', responsavel: 'Mateus', vendas: 5, instalacoes: 3 },
    ]);
    expect(r.instaladores).toEqual([
      { id: 'b', nome: 'Contato b', razaoSocial: null, cnpj: null, idVsm: null, cidade: 'Palmas', uf: 'TO', responsavel: 'Mateus', vendas: 0, instalacoes: 2 },
    ]);
  });
});
