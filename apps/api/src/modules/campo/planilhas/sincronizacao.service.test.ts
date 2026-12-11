import ExcelJS from 'exceljs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '../../../lib/errors';
import { impressaoDe, sincronizarPlanilha } from './sincronizacao.service';

/*
 * Uma sincronização sem banco: o prisma e a gravação do cartão (testada pela
 * Esteira) são simulados; leitura, regras e casamento são os de verdade.
 */

const { db, atualizarDaPlanilha, criarDaPlanilha } = vi.hoisted(() => ({
  db: {
    execucao: { create: vi.fn(), update: vi.fn(), findFirst: vi.fn() },
    cartao: { findMany: vi.fn(), findFirst: vi.fn() },
    dono: { findMany: vi.fn() },
  },
  atualizarDaPlanilha: vi.fn(),
  criarDaPlanilha: vi.fn(),
}));

vi.mock('../../esteira/vinculos.service', () => ({ atualizarDaPlanilha, criarDaPlanilha }));
vi.mock('../../../lib/prisma', () => ({
  prisma: { planilhaSincronizacao: db.execucao, credenciamento: db.cartao, planilhaDono: db.dono },
}));

const CABECALHO_CONSOLIDADO = ['Razão Social', 'Nome Fantasia', 'CNPJ', 'E-mail', 'CIDADE SEDE', 'UF', 'Nº Cad Vivensis', 'Status Vivensis (auto)', 'Pendência Treino/Contrato'];

async function consolidado(linhas: Array<Array<string | number | null>>): Promise<Buffer> {
  const livro = new ExcelJS.Workbook();
  const aba = livro.addWorksheet('Sheet1');
  aba.addRow(CABECALHO_CONSOLIDADO);
  for (const l of linhas) aba.addRow(l);
  livro.addWorksheet('Análise').addRow(['não é lida']);
  return Buffer.from(await livro.xlsx.writeBuffer());
}

async function vivensis(cap: Array<Array<string | number | null>>, ins: Array<Array<string | number | null>> = []): Promise<Buffer> {
  const livro = new ExcelJS.Workbook();
  const i = livro.addWorksheet('Instaladoras-wfm');
  i.addRow(['Base', 'CNPJ', 'Nome/Razão Social', 'Cidade', 'Estado', 'Nome do Contato', 'Celular do Contato']);
  for (const l of ins) i.addRow(l);
  const c = livro.addWorksheet('Capilaridade-vsm');
  c.addRow(['UF', 'ID Parceiro', 'Município', 'Empresa', 'Parceiro', 'Parceiros que Instalaram', 'Parceiros que Venderam', 'Telefone', 'Pendência Treino/Contrato', 'Vendas Concluídas', 'Instalações Executadas']);
  for (const l of cap) c.addRow(l);
  return Buffer.from(await livro.xlsx.writeBuffer());
}

const cartao = (id: string, c: { cnpj?: string | null; nome?: string; cidade?: string; uf?: string; starlink?: Record<string, unknown> } = {}) => ({
  id,
  conta: c.cnpj === null ? null : {
    cnpj: c.cnpj ?? null, nome: c.nome ?? 'Empresa', razaoSocial: c.nome ?? null, nomeFantasia: null, inscricaoEstadual: null, telefone: null, email: null,
    cep: null, logradouro: null, numero: null, complemento: null, cidade: c.cidade ?? null, uf: c.uf ?? null,
  },
  contato: { nome: c.nome ?? 'Empresa', cidade: c.cidade ?? null, uf: c.uf ?? null },
  starlink: { ...(c.starlink ?? {}) },
});

beforeEach(() => {
  vi.clearAllMocks();
  db.execucao.create.mockResolvedValue({ id: 'ex-1' });
  db.execucao.update.mockResolvedValue({});
  db.execucao.findFirst.mockResolvedValue(null);
  db.cartao.findMany.mockResolvedValue([]);
  db.cartao.findFirst.mockResolvedValue(null);
  db.dono.findMany.mockResolvedValue([]);
  atualizarDaPlanilha.mockResolvedValue(undefined);
  criarDaPlanilha.mockResolvedValue('novo-1');
});

const fechamento = () => db.execucao.update.mock.calls.at(-1)![0].data;

describe('sincronizarPlanilha: consolidado', () => {
  const linhaRio = ['Luiz Vieira', 'RioSat', '30.343.058/0001-07', 'luiz@x.com', 'RIO VERDE', 'GO', 4280, 'Aprovado', 'Sem pendência'];
  const linhaNova = ['Ponto Gelado LTDA', 'Ponto gelado', '63.374.702/0001-55', 'pg@x.com', 'APARECIDA', 'GO', null, 'Não cadastrado ainda', null];

  it('simulação: conta o que mudaria e o que seria criado, sem gravar nada', async () => {
    db.cartao.findMany.mockResolvedValue([cartao('c-rio', { cnpj: '30343058000107', nome: 'Luiz Vieira' })]);
    const r = await sincronizarPlanilha('CONSOLIDADO', { buffer: await consolidado([linhaRio, linhaNova]), nome: 'consolidado.xlsm' }, { gravar: false });

    expect(atualizarDaPlanilha).not.toHaveBeenCalled();
    expect(criarDaPlanilha).not.toHaveBeenCalled();
    expect(r).toMatchObject({ simulacao: true, repetido: false, linhas: 2, atualizados: 1, criados: 1, pendencias: 0 });
    expect(r.campos).toMatchObject({ 'conta.nomeFantasia': 1, 'starlink.origemLead': 1, 'starlink.idVsm': 1 });
    expect(db.execucao.create).toHaveBeenCalledWith({ data: expect.objectContaining({ arquivo: 'CONSOLIDADO', simulacao: true, impressao: expect.any(String) }) });
    expect(fechamento()).toMatchObject({ erro: null, atualizados: 1, criados: 1 });
    expect(fechamento().exemplos).toEqual(expect.arrayContaining([expect.objectContaining({ cartao: 'c-rio', campo: 'conta.nomeFantasia', de: null, para: 'RioSat' }), expect.objectContaining({ campo: '(novo)', nome: 'Ponto gelado' })]));
  });

  it('gravando: atualiza o cartão achado pelo CNPJ e cria a empresa nova com os dados da linha', async () => {
    db.cartao.findMany.mockResolvedValue([cartao('c-rio', { cnpj: '30343058000107' })]);
    await sincronizarPlanilha('CONSOLIDADO', { buffer: await consolidado([linhaRio, linhaNova]), nome: 'c.xlsm' }, { gravar: true });

    expect(atualizarDaPlanilha).toHaveBeenCalledWith('c-rio', expect.objectContaining({ conta: expect.objectContaining({ nomeFantasia: 'RioSat' }), donos: expect.arrayContaining(['conta.nomeFantasia']) }));
    expect(criarDaPlanilha).toHaveBeenCalledWith(
      { nome: 'Ponto gelado', empresa: 'Ponto Gelado LTDA', cnpj: '63374702000155', email: 'pg@x.com', cidade: 'APARECIDA', uf: 'GO' },
      expect.objectContaining({ starlink: expect.objectContaining({ origemLead: 'FORMULARIO', statusVsm: 'Não cadastrado ainda' }) }),
    );
  });

  it('sem CNPJ no cartão, casa pelo ID VSM; depois por nome + UF + cidade', async () => {
    db.cartao.findMany.mockResolvedValue([
      cartao('c-vsm', { cnpj: null, starlink: { idVsm: '4280' } }),
      cartao('c-nome', { cnpj: null, nome: 'Ponto Gelado LTDA', cidade: 'Aparecida', uf: 'GO' }),
    ]);
    const r = await sincronizarPlanilha('CONSOLIDADO', { buffer: await consolidado([linhaRio, linhaNova]), nome: 'c.xlsm' }, { gravar: true });
    expect(atualizarDaPlanilha.mock.calls.map((c) => c[0]).sort()).toEqual(['c-nome', 'c-vsm']);
    expect(criarDaPlanilha).not.toHaveBeenCalled();
    expect(r.criados).toBe(0);
  });

  it('dois cartões com o mesmo CNPJ: ambíguo, nada gravado, vai para as pendências', async () => {
    db.cartao.findMany.mockResolvedValue([cartao('a', { cnpj: '30343058000107' }), cartao('b', { cnpj: '30343058000107' })]);
    const r = await sincronizarPlanilha('CONSOLIDADO', { buffer: await consolidado([linhaRio]), nome: 'c.xlsm' }, { gravar: true });
    expect(atualizarDaPlanilha).not.toHaveBeenCalled();
    expect(r.pendencias).toBe(1);
    expect(fechamento().pendencias).toEqual([expect.objectContaining({ nome: 'RioSat', candidatos: ['a', 'b'] })]);
  });

  it('duas linhas (CNPJs diferentes) no mesmo cartão: nenhuma grava, as duas vão para as pendências', async () => {
    db.cartao.findMany.mockResolvedValue([cartao('c-dupla', { cnpj: null, starlink: { idVsm: '4280' } })]);
    const outra = ['Outra Razão', 'HOMEVIGIL', '15.402.066/0001-00', 'hv@x.com', 'RIO VERDE', 'GO', 4280, 'Aprovado', null];
    const r = await sincronizarPlanilha('CONSOLIDADO', { buffer: await consolidado([linhaRio, outra]), nome: 'c.xlsm' }, { gravar: true });
    expect(atualizarDaPlanilha).not.toHaveBeenCalled();
    expect(criarDaPlanilha).not.toHaveBeenCalled();
    expect(r.pendencias).toBe(2);
    expect(fechamento().pendencias).toEqual([
      expect.objectContaining({ nome: 'RioSat', candidatos: ['c-dupla'], motivo: expect.stringContaining('linha 3') }),
      expect.objectContaining({ nome: 'HOMEVIGIL', candidatos: ['c-dupla'], motivo: expect.stringContaining('linha 2') }),
    ]);
  });

  it('erro de regra ao criar vira pendência da linha, não erro do envio', async () => {
    criarDaPlanilha.mockRejectedValue(new AppError(409, 'CONFLITO', 'Este parceiro já está nesta esteira'));
    const r = await sincronizarPlanilha('CONSOLIDADO', { buffer: await consolidado([linhaNova]), nome: 'c.xlsm' }, { gravar: true });
    expect(r).toMatchObject({ criados: 0, pendencias: 1 });
    expect(fechamento()).toMatchObject({ erro: null });
  });

  it('o mesmo arquivo já gravado não é reprocessado; depois de uma simulação, gravar processa', async () => {
    const buffer = await consolidado([linhaRio]);
    db.execucao.findFirst.mockResolvedValue({ impressao: impressaoDe(buffer), simulacao: false });
    expect(await sincronizarPlanilha('CONSOLIDADO', { buffer, nome: 'c.xlsm' }, { gravar: true })).toMatchObject({ repetido: true });
    expect(db.execucao.create).not.toHaveBeenCalled();

    db.execucao.findFirst.mockResolvedValue({ impressao: impressaoDe(buffer), simulacao: true });
    expect(await sincronizarPlanilha('CONSOLIDADO', { buffer, nome: 'c.xlsm' }, { gravar: true })).toMatchObject({ repetido: false });
    expect(await sincronizarPlanilha('CONSOLIDADO', { buffer, nome: 'c.xlsm' }, { gravar: true, forcar: true })).toMatchObject({ repetido: false });
  });

  it('nada mudou e os donos já estão gravados: o cartão nem é relido', async () => {
    db.cartao.findMany.mockResolvedValue([cartao('c-rio', { cnpj: '30343058000107' })]);
    await sincronizarPlanilha('CONSOLIDADO', { buffer: await consolidado([linhaRio]), nome: 'c.xlsm' }, { gravar: true });
    const [, a] = atualizarDaPlanilha.mock.calls[0]!;
    const igual = cartao('c-rio', { cnpj: '30343058000107' });
    db.cartao.findMany.mockResolvedValue([{ ...igual, conta: { ...igual.conta!, ...a.conta }, contato: { ...igual.contato, ...a.contato }, starlink: a.starlink }]);
    db.dono.findMany.mockResolvedValue([{ credenciamentoId: 'c-rio', campos: a.donos }]);
    atualizarDaPlanilha.mockClear();

    const r = await sincronizarPlanilha('CONSOLIDADO', { buffer: await consolidado([linhaRio]), nome: 'c.xlsm' }, { gravar: true, forcar: true });
    expect(atualizarDaPlanilha).not.toHaveBeenCalled();
    expect(r).toMatchObject({ semMudanca: 1, atualizados: 0 });
  });

  it('planilha sem a aba de formulários fecha o envio com erro', async () => {
    const livro = new ExcelJS.Workbook();
    livro.addWorksheet('Outra');
    await expect(sincronizarPlanilha('CONSOLIDADO', { buffer: Buffer.from(await livro.xlsx.writeBuffer()), nome: 'c.xlsm' }, { gravar: true })).rejects.toThrow();
    expect(fechamento().erro).toBeTruthy();
  });
});

describe('sincronizarPlanilha: Vivensis', () => {
  it('Capilaridade casa pelo ID VSM e nunca cria; Instaladoras só completa o responsável', async () => {
    db.cartao.findMany.mockResolvedValue([
      cartao('c-vsm', { cnpj: '24144946000190', starlink: { idVsm: '99', origemLead: 'VSM' } }),
    ]);
    const buffer = await vivensis(
      [
        ['GO', 99, 'APARECIDA', 'JOELMA', '99-GO', null, 1, '62', 'Falta treinar', 2, 4],
        ['TO', 5514, 'PIUM', 'SEM CARTAO', '5514-TO', null, null, null, 'Sem pendência', null, null],
      ],
      [['TO', '24.144.946/0001-90', 'A MEDRADO', 'PEDRO AFONSO', 'TO', 'ALINE', '63999990000']],
    );
    const r = await sincronizarPlanilha('VIVENSIS', { buffer, nome: 'Vivensis.xlsx' }, { gravar: true });

    expect(criarDaPlanilha).not.toHaveBeenCalled();
    expect(atualizarDaPlanilha).toHaveBeenNthCalledWith(1, 'c-vsm', expect.objectContaining({ starlink: expect.objectContaining({ vendasVsm: 2, instalacoesVsm: 4, jaVendeu: true, pendenciaVsm: 'Falta treinar', statusVsm: 'Aprovado' }) }));
    expect(atualizarDaPlanilha).toHaveBeenNthCalledWith(2, 'c-vsm', expect.objectContaining({ starlink: { respNome: 'ALINE', respTelefone: '63999990000' }, donos: [] }));
    expect(r).toMatchObject({ arquivo: 'VIVENSIS', naoEncontrados: 1, atualizados: 2, criados: 0 });
  });
});
