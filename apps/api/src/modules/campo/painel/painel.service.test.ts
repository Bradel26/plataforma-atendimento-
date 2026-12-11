import { beforeEach, describe, expect, it, vi } from 'vitest';

const { buscar, whereDoCampo, execucoes } = vi.hoisted(() => ({ buscar: vi.fn(), whereDoCampo: vi.fn(), execucoes: vi.fn() }));

vi.mock('../../../lib/prisma', () => ({ prisma: { credenciamento: { findMany: buscar }, espelhoExecucao: { findMany: execucoes } } }));
vi.mock('../../../lib/tenant', () => ({ organizacaoAtual: () => 'org-1', usuarioAtual: () => ({ id: 'u-1' }) }));
vi.mock('../../esteira/consultas.service', () => ({ whereDoCampo }));

import { invalidarCachesDaEsteira } from '../../esteira/cachesDaEsteira';
import { conferirComOSite, dashboardDoCampo, empresasDoCartao, linhasDoPainel, parseChips, parseCartao } from './painel.service';

const cartao = (id: string, starlink: Record<string, unknown> | null, extra: Record<string, unknown> = {}) => ({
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
  whereDoCampo.mockReset();
  whereDoCampo.mockResolvedValue({ CARTEIRA: true });
  execucoes.mockReset();
  execucoes.mockResolvedValue([]);
  invalidarCachesDaEsteira();
});

describe('linhasDoPainel', () => {
  it('lê a base inteira (whereDoCampo, como no site) e monta a linha com os textos do site', async () => {
    buscar.mockResolvedValue([
      cartao('a', { responsavelTexto: 'Mateus', segmento: 'TELECOM_ISP', faixaPotencial: 'MAIS_20', statusComercial: 'Em atendimento', origemContato: 'VSM' }),
      cartao('b', { responsavelTexto: null }),
      cartao('c', null),
    ]);
    const linhas = await linhasDoPainel();
    expect(whereDoCampo).toHaveBeenCalledWith('STARLINK', {}, expect.any(Date), 'BASE');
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

  it('"Só os meus" recorta também o drill', async () => {
    buscar.mockResolvedValue([]);
    await empresasDoCartao({}, { pendencia: ['FALTA_TREINAR'] }, 'MEUS');
    expect(whereDoCampo).toHaveBeenCalledWith('STARLINK', {}, expect.any(Date), 'MEUS');
  });
});

describe('conferirComOSite', () => {
  it('conta só os cartões Starlink espelhados (sem carteira) e compara com o dashboard dela', async () => {
    buscar.mockResolvedValue([cartao('a', { statusComercial: 'Em atendimento', origemContato: 'VSM' })]);
    const dashboard = vi.fn(async () => ({ total: 2, serie_mensal: [{ mes: '2026-12', leads: 30, creds: 0 }] }));

    const c = await conferirComOSite({ dashboard });

    expect(whereDoCampo).not.toHaveBeenCalled();
    expect(buscar.mock.calls[0]![0].where).toEqual({ AND: [{ operacao: 'STARLINK', arquivadoEm: null }, { espelhoVinculos: { some: {} } }] });
    expect(c.total).toEqual({ dela: 2, nossa: 1 });
    expect(c.diferencas).toContainEqual({ painel: 'Total', chave: 'total', dela: 2, nossa: 1 });
    expect(c.leadsPorMes).toEqual({ '2026-12': 30 });
    expect(c.erro).toBeUndefined();
  });
});

describe('dashboardDoCampo — leads do site', () => {
  const mes = new Date().toISOString().slice(0, 7);
  const espelhado = (id: string) => cartao(id, { statusComercial: 'Em atendimento' }, { espelhoVinculos: [{ id: 'v-' + id }] });
  const leadsDoMes = (d: Awaited<ReturnType<typeof dashboardDoCampo>>) => d.serieMensal.find((m) => m.mes === mes)?.leads;
  const boa = { conferencia: { em: 'x', total: { dela: 2, nossa: 2 }, diferencas: [], leadsPorMes: { [mes]: 500 } } };

  it('quem vê a base espelhada inteira, sem chips, usa a série de leads da última conferência que trouxe dados (pula a que falhou)', async () => {
    buscar.mockResolvedValue([espelhado('a'), espelhado('b')]);
    execucoes.mockResolvedValue([{ conferencia: { em: 'y', total: null, diferencas: [], leadsPorMes: null, erro: 'FORA_DO_AR' } }, boa]);
    expect(leadsDoMes(await dashboardDoCampo({}))).toBe(500);
  });

  it('carteira menor que a base espelhada conta os leads dos próprios cartões', async () => {
    buscar.mockResolvedValue([espelhado('a')]);
    execucoes.mockResolvedValue([boa]);
    expect(leadsDoMes(await dashboardDoCampo({}))).not.toBe(500);
  });

  it('com chips ativos conta os leads dos cartões filtrados', async () => {
    buscar.mockResolvedValue([espelhado('a'), espelhado('b')]);
    execucoes.mockResolvedValue([boa]);
    expect(leadsDoMes(await dashboardDoCampo({ status: ['Em atendimento'] }))).not.toBe(500);
  });
});
