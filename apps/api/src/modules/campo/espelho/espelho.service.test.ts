import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClienteSiteAntigo, ContatoSiteAntigo, EmpresaSiteAntigo, PendenteSiteAntigo } from './cliente';
import { ErroSiteAntigo } from './cliente';
import { rodarEspelho } from './espelho.service';

/*
 * Uma rodada do espelho sem banco nem internet: o prisma, a gravação do cartão
 * (espelharVinculo, testada pela Esteira) e a importação de pendentes são
 * simulados; tradução (mapear) e casamento (casar) são os de verdade.
 */

const { db, espelharVinculo, importarPendentes, conferirComOSite } = vi.hoisted(() => ({
  db: {
    execucao: { create: vi.fn(), update: vi.fn(), findFirst: vi.fn() },
    vinculo: { findMany: vi.fn(), upsert: vi.fn(), update: vi.fn() },
    cartao: { findMany: vi.fn(), updateMany: vi.fn(), count: vi.fn() },
    contato: { findMany: vi.fn(), create: vi.fn(), update: vi.fn() },
    usuario: { findMany: vi.fn() },
    pendente: { findMany: vi.fn(), deleteMany: vi.fn() },
    dono: { findMany: vi.fn() },
  },
  espelharVinculo: vi.fn(),
  importarPendentes: vi.fn(),
  conferirComOSite: vi.fn(),
}));

vi.mock('../../../lib/tenant', () => ({ organizacaoAtual: () => 'org-1' }));
vi.mock('./cliente', async (original) => original());
vi.mock('../../esteira/vinculos.service', () => ({ espelharVinculo }));
vi.mock('../prospeccao/varredura.service', () => ({ importarPendentes }));
vi.mock('../painel/painel.service', () => ({ conferirComOSite }));
vi.mock('../../../lib/prisma', () => ({
  prisma: {
    espelhoExecucao: db.execucao,
    espelhoVinculo: db.vinculo,
    credenciamento: db.cartao,
    credenciamentoContato: db.contato,
    user: db.usuario,
    prospeccaoPendente: db.pendente,
    planilhaDono: db.dono,
  },
}));

const empresa = (id: number, e: Record<string, unknown> = {}): EmpresaSiteAntigo => ({
  id,
  atualizado_em: '2026-12-09 10:00:00',
  nome_fantasia: `Loja ${id}`,
  cnpj: `${String(id).padStart(8, '0')}000199`,
  whatsapp: `6398${String(id).padStart(7, '0')}`,
  cidade: 'Palmas',
  uf: 'TO',
  status: 'Em atendimento',
  ...e,
});

const cartaoDb = (id: string, cnpj: string | null, telefone: string | null, nome = 'Outra') => ({
  id,
  conta: cnpj ? { cnpj, nome, nomeFantasia: null } : null,
  contato: { nome, telefone, cidade: 'Palmas', uf: 'TO' },
});

const contato = (id: number, c: Partial<ContatoSiteAntigo> = {}): ContatoSiteAntigo => ({
  id, data: '2026-12-01', tipo: 'Ligação', responsavel: 'Ana', resumo: 'Pediu tabela', proxima_acao: null, proxima_acao_data: null, criado_por: 'Ana', ...c,
});

let empresas: EmpresaSiteAntigo[];
let pendentes: PendenteSiteAntigo[];
let contatosDela: Record<number, ContatoSiteAntigo[]>;
const cliente: ClienteSiteAntigo = {
  listarEmpresas: vi.fn(async () => empresas),
  contatosDa: vi.fn(async (id: number) => contatosDela[id] ?? []),
  listarPendentes: vi.fn(async () => pendentes),
  dashboard: vi.fn(async () => ({})),
};

beforeEach(() => {
  vi.clearAllMocks();
  empresas = [];
  pendentes = [];
  contatosDela = {};
  db.execucao.create.mockResolvedValue({ id: 'ex-1' });
  db.execucao.update.mockResolvedValue({});
  db.execucao.findFirst.mockResolvedValue(null);
  db.vinculo.findMany.mockResolvedValue([]);
  db.vinculo.upsert.mockResolvedValue({});
  db.vinculo.update.mockResolvedValue({});
  db.cartao.findMany.mockResolvedValue([]);
  db.cartao.updateMany.mockResolvedValue({ count: 0 });
  db.cartao.count.mockResolvedValue(0);
  db.contato.findMany.mockResolvedValue([]);
  db.contato.create.mockResolvedValue({});
  db.contato.update.mockResolvedValue({});
  db.usuario.findMany.mockResolvedValue([{ id: 'u-ana', nome: 'Ana Souza' }]);
  db.pendente.findMany.mockResolvedValue([]);
  db.pendente.deleteMany.mockResolvedValue({ count: 0 });
  db.dono.findMany.mockResolvedValue([]);
  espelharVinculo.mockImplementation(async (alvo: { credenciamentoId: string } | null) =>
    alvo ? { id: alvo.credenciamentoId, resultado: 'ATUALIZADO' } : { id: 'novo-1', resultado: 'CRIADO' });
  importarPendentes.mockResolvedValue({ recebidos: 0, importados: 0, jaNaBase: 0, repetidos: 0 });
  conferirComOSite.mockResolvedValue({ em: 'x', total: { dela: 0, nossa: 0 }, diferencas: [], leadsPorMes: null });
});

describe('rodarEspelho', () => {
  it('simulação não grava cartão, contato nem pendente', async () => {
    empresas = [empresa(1), empresa(2)];
    db.cartao.findMany.mockResolvedValue([cartaoDb('c-1', '00000001000199', null)]);
    contatosDela = { 1: [contato(10)], 2: [contato(20)] };
    pendentes = [{ id: 5, nome: 'Sat Norte', tipo: null, endereco: null, cidade: 'Marabá', uf: 'PA', telefone: '(94) 3322-1100', whatsapp: null, site: null, fonte: null, lat: null, lng: null, chave: null, encontrado_em: '2026-12-08', microrregiao: null, responsavel: null }];
    db.pendente.findMany.mockResolvedValue([{ id: 'p-velho', chave: 'nc:outro|lugar' }]);

    const r = await rodarEspelho(cliente, { gravar: false });

    expect(espelharVinculo).not.toHaveBeenCalled();
    expect(db.vinculo.upsert).not.toHaveBeenCalled();
    expect(db.contato.create).not.toHaveBeenCalled();
    expect(db.contato.update).not.toHaveBeenCalled();
    expect(db.cartao.updateMany).not.toHaveBeenCalled();
    expect(importarPendentes).not.toHaveBeenCalled();
    expect(db.pendente.deleteMany).not.toHaveBeenCalled();
    expect(db.execucao.create).toHaveBeenCalledWith({ data: { simulacao: true } });
    expect(r).toMatchObject({ simulacao: true, empresasDela: 2, criados: 1, atualizados: 1, contatosNovos: 2, pendentesNovos: 1, pendentesRemovidos: 1 });
    expect(db.execucao.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'ex-1' }, data: expect.objectContaining({ criados: 1, atualizados: 1, erro: null }) }));
  });

  it('lista com 50% da anterior aborta com LISTA_INCOMPLETA e não arquiva', async () => {
    db.execucao.findFirst.mockResolvedValue({ empresasDela: 10 });
    empresas = [1, 2, 3, 4, 5].map((i) => empresa(i));
    db.vinculo.findMany.mockResolvedValue([{ idSiteAntigo: 9, credenciamentoId: 'c-9', atualizadoEmDela: 'x' }]);

    await expect(rodarEspelho(cliente, { gravar: true })).rejects.toMatchObject({ codigo: 'LISTA_INCOMPLETA' });

    expect(db.cartao.updateMany).not.toHaveBeenCalled();
    expect(espelharVinculo).not.toHaveBeenCalled();
    expect(db.execucao.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ erro: expect.stringContaining('LISTA_INCOMPLETA') }) }));
  });

  it('filiais dela no telefone de um cartão: a de mesmo nome liga e a outra ganha cartão com contato próprio', async () => {
    empresas = [
      empresa(1, { nome_fantasia: 'BRADEL GOIAS DISTRIBUICAO', cnpj: null, whatsapp: '6233334444', uf: 'GO', cidade: 'Goiania' }),
      empresa(2, { nome_fantasia: 'BRADEL MARANHAO ELETRO', cnpj: null, whatsapp: '6233334444', uf: 'MA', cidade: 'Sao Luis' }),
    ];
    db.cartao.findMany.mockResolvedValue([cartaoDb('c-1', null, '6233334444', 'BRADEL GOIAS DISTRIBUICAO')]);

    const r = await rodarEspelho(cliente, { gravar: true });

    expect(espelharVinculo).toHaveBeenCalledTimes(2);
    expect(espelharVinculo).toHaveBeenCalledWith({ credenciamentoId: 'c-1' }, expect.objectContaining({ parceiro: expect.objectContaining({ uf: 'GO' }) }), null, { donosDaPlanilha: undefined });
    expect(espelharVinculo).toHaveBeenCalledWith(null, expect.objectContaining({ parceiro: expect.objectContaining({ uf: 'MA' }) }), null, { contatoProprio: true });
    expect(r).toMatchObject({ criados: 1, atualizados: 1, ambiguos: 0 });
  });

  it('empresa sem mudança não é regravada', async () => {
    empresas = [empresa(1)];
    db.vinculo.findMany.mockResolvedValue([{ idSiteAntigo: 1, credenciamentoId: 'c-1', atualizadoEmDela: '2026-12-09 10:00:00' }]);
    db.cartao.findMany.mockResolvedValue([cartaoDb('c-1', '00000001000199', null)]);

    const r = await rodarEspelho(cliente, { gravar: true });

    expect(espelharVinculo).not.toHaveBeenCalled();
    expect(cliente.contatosDa).not.toHaveBeenCalled();
    expect(r).toMatchObject({ criados: 0, atualizados: 0 });
  });

  it('empresa alterada é regravada no cartão ligado e o vínculo guarda o atualizado_em dela', async () => {
    empresas = [empresa(1, { responsavel: 'Ana' })];
    db.vinculo.findMany.mockResolvedValue([{ idSiteAntigo: 1, credenciamentoId: 'c-1', atualizadoEmDela: '2026-12-01 08:00:00' }]);

    const r = await rodarEspelho(cliente, { gravar: true });

    expect(espelharVinculo).toHaveBeenCalledWith({ credenciamentoId: 'c-1' }, expect.objectContaining({ responsavelNome: 'Ana' }), 'u-ana', { donosDaPlanilha: undefined });
    const chave = { organizacaoId_idSiteAntigo: { organizacaoId: 'org-1', idSiteAntigo: 1 } };
    expect(db.vinculo.upsert).toHaveBeenCalledWith({
      where: chave,
      create: { idSiteAntigo: 1, credenciamentoId: 'c-1', atualizadoEmDela: null },
      update: { credenciamentoId: 'c-1', atualizadoEmDela: null },
    });
    expect(db.vinculo.update).toHaveBeenCalledWith({ where: chave, data: { atualizadoEmDela: '2026-12-09 10:00:00' } });
    expect(r).toMatchObject({ atualizados: 1, semResponsavel: [] });
  });

  it('campos que vêm das planilhas da pasta de rede vão para a gravação do cartão (o espelho não os regrava)', async () => {
    empresas = [empresa(1)];
    db.vinculo.findMany.mockResolvedValue([{ idSiteAntigo: 1, credenciamentoId: 'c-1', atualizadoEmDela: '2026-12-01 08:00:00' }]);
    db.dono.findMany.mockResolvedValue([{ credenciamentoId: 'c-1', campos: ['starlink.vendasVsm', 'contato.cidade'] }]);

    await rodarEspelho(cliente, { gravar: true });

    expect(espelharVinculo).toHaveBeenCalledWith({ credenciamentoId: 'c-1' }, expect.anything(), null, { donosDaPlanilha: ['starlink.vendasVsm', 'contato.cidade'] });
  });

  it('contato importado em 04/12 é ligado, não duplicado', async () => {
    empresas = [empresa(1)];
    db.vinculo.findMany.mockResolvedValue([{ idSiteAntigo: 1, credenciamentoId: 'c-1', atualizadoEmDela: null }]);
    contatosDela = { 1: [contato(10, { resumo: 'Pediu tabela' }), contato(11, { data: '2026-12-05', resumo: 'Enviou documentos', tipo: 'WhatsApp', proxima_acao: 'Cobrar contrato', proxima_acao_data: '2026-12-12' })] };
    db.contato.findMany.mockResolvedValue([
      { id: 'k-velho', idSiteAntigo: null, data: new Date('2026-12-01T00:00:00Z'), resumo: '[Site de prospecção · Ana] Pediu tabela' },
    ]);

    const r = await rodarEspelho(cliente, { gravar: true });

    expect(db.contato.update).toHaveBeenCalledWith({ where: { id: 'k-velho' }, data: { idSiteAntigo: 10 } });
    expect(db.contato.create).toHaveBeenCalledTimes(1);
    expect(db.contato.create).toHaveBeenCalledWith({
      data: {
        credenciamentoId: 'c-1', idSiteAntigo: 11, tipo: 'WhatsApp', data: new Date('2026-12-05T00:00:00Z'),
        resumo: '[Site de prospecção · Ana] Enviou documentos', proximaAcao: 'Cobrar contrato', proximaAcaoEm: new Date('2026-12-12T00:00:00Z'),
      },
    });
    expect(r.contatosNovos).toBe(1);
  });

  it('contato já espelhado (mesmo id dela) não é gravado de novo', async () => {
    empresas = [empresa(1)];
    db.vinculo.findMany.mockResolvedValue([{ idSiteAntigo: 1, credenciamentoId: 'c-1', atualizadoEmDela: null }]);
    contatosDela = { 1: [contato(10)] };
    db.contato.findMany.mockResolvedValue([{ id: 'k-1', idSiteAntigo: 10, data: new Date('2026-12-01T00:00:00Z'), resumo: 'x' }]);

    await rodarEspelho(cliente, { gravar: true });

    expect(db.contato.create).not.toHaveBeenCalled();
    expect(db.contato.update).not.toHaveBeenCalled();
  });

  it('empresa sumida arquiva o cartão', async () => {
    empresas = [empresa(1)];
    db.vinculo.findMany.mockResolvedValue([
      { idSiteAntigo: 1, credenciamentoId: 'c-1', atualizadoEmDela: '2026-12-09 10:00:00' },
      { idSiteAntigo: 2, credenciamentoId: 'c-2', atualizadoEmDela: 'x' },
    ]);
    db.cartao.updateMany.mockResolvedValue({ count: 1 });

    const r = await rodarEspelho(cliente, { gravar: true });

    expect(db.cartao.updateMany).toHaveBeenCalledWith({ where: { id: { in: ['c-2'] }, operacao: 'STARLINK', arquivadoEm: null }, data: { arquivadoEm: expect.any(Date) } });
    expect(r.arquivados).toBe(1);
  });

  it('cartão com outra ficha dela ainda viva não é arquivado', async () => {
    empresas = [empresa(1)];
    db.vinculo.findMany.mockResolvedValue([
      { idSiteAntigo: 1, credenciamentoId: 'c-1', atualizadoEmDela: '2026-12-09 10:00:00' },
      { idSiteAntigo: 2, credenciamentoId: 'c-1', atualizadoEmDela: 'x' },
    ]);

    await rodarEspelho(cliente, { gravar: true });

    expect(db.cartao.updateMany).not.toHaveBeenCalled();
  });

  it('ambíguo vai para a execução e não cria cartão', async () => {
    empresas = [empresa(1, { cnpj: '' })];
    db.cartao.findMany.mockResolvedValue([cartaoDb('c-a', null, '63980000001'), cartaoDb('c-b', null, '(63) 98000-0001')]);

    const r = await rodarEspelho(cliente, { gravar: true });

    expect(espelharVinculo).not.toHaveBeenCalled();
    expect(r.ambiguos).toBe(1);
    expect(db.execucao.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ ambiguos: [{ idDela: 1, nome: 'Loja 1', candidatos: ['c-a', 'c-b'] }] }),
    }));
  });

  it('falha ao gravar uma empresa vai para a execução e não para a rodada', async () => {
    empresas = [empresa(1), empresa(2)];
    espelharVinculo.mockRejectedValueOnce(Object.assign(new Error('Parceiro já está na esteira'), { code: 'JA_NA_ESTEIRA' }));

    const r = await rodarEspelho(cliente, { gravar: true });

    expect(r.criados).toBe(1);
    expect(r.ambiguos).toBe(1);
    expect(db.vinculo.upsert).toHaveBeenCalledTimes(1);
  });

  it('primeira rodada busca contatos de no máximo 60 empresas', async () => {
    empresas = Array.from({ length: 70 }, (_, i) => empresa(i + 1));

    await rodarEspelho(cliente, { gravar: true });

    expect(espelharVinculo).toHaveBeenCalledTimes(70);
    expect(cliente.contatosDa).toHaveBeenCalledTimes(60);
    // Todas ganham o vínculo; só as 60 com contatos ganham o atualizado_em dela (as 10 voltam na próxima rodada).
    expect(db.vinculo.upsert).toHaveBeenCalledTimes(70);
    expect(db.vinculo.update).toHaveBeenCalledTimes(60);
  });

  it('responsável dela sem usuário vai para semResponsavel', async () => {
    empresas = [empresa(1, { responsavel: 'Beto' }), empresa(2, { responsavel: 'Beto' })];

    const r = await rodarEspelho(cliente, { gravar: true });

    expect(r.semResponsavel).toEqual(['Beto']);
    expect(espelharVinculo).toHaveBeenCalledWith(null, expect.anything(), null, { donosDaPlanilha: undefined });
  });

  it('pendentes: importa os dela e tira da fila os do site que não vieram mais', async () => {
    pendentes = [{ id: 5, nome: 'Sat Norte', tipo: 'Loja', endereco: 'Rua 1', cidade: 'Marabá', uf: 'PA', telefone: '(94) 3322-1100', whatsapp: null, site: null, fonte: null, lat: -5.3, lng: -49.1, chave: null, encontrado_em: '2026-12-08 09:00:00', microrregiao: null, responsavel: null }];
    db.pendente.findMany.mockResolvedValue([{ id: 'p-fica', chave: 'tel:9433221100' }, { id: 'p-sai', chave: 'nc:outro|lugar' }]);
    importarPendentes.mockResolvedValue({ recebidos: 1, importados: 0, jaNaBase: 0, repetidos: 1 });
    db.pendente.deleteMany.mockResolvedValue({ count: 1 });

    const r = await rodarEspelho(cliente, { gravar: true });

    expect(importarPendentes).toHaveBeenCalledWith([expect.objectContaining({ nome: 'Sat Norte', cidade: 'Marabá', telefone: '(94) 3322-1100', encontradoEm: '2026-12-08 09:00:00' })]);
    expect(db.pendente.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ['p-sai'] } } });
    expect(r).toMatchObject({ pendentesNovos: 0, pendentesRemovidos: 1 });
  });

  it('site fora do ar fecha a execução com o erro', async () => {
    (cliente.listarEmpresas as ReturnType<typeof vi.fn>).mockRejectedValueOnce(Object.assign(new Error('Site de prospecção fora do ar'), { codigo: 'FORA_DO_AR' }));

    await expect(rodarEspelho(cliente, { gravar: true })).rejects.toThrow('fora do ar');

    expect(db.execucao.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ erro: expect.stringContaining('FORA_DO_AR') }) }));
  });

  it('cartão arquivado volta mesmo sem mudança na ficha dela', async () => {
    empresas = [empresa(1)];
    db.vinculo.findMany.mockResolvedValue([{ idSiteAntigo: 1, credenciamentoId: 'c-1', atualizadoEmDela: '2026-12-09 10:00:00', credenciamento: { arquivadoEm: new Date('2026-12-08T00:00:00Z') } }]);

    await rodarEspelho(cliente, { gravar: true });

    expect(espelharVinculo).toHaveBeenCalledWith({ credenciamentoId: 'c-1' }, expect.anything(), null, { donosDaPlanilha: undefined });
  });

  it('ficha com 403 (SEM_ACESSO) aborta a rodada, mas o vínculo do cartão criado já ficou gravado', async () => {
    empresas = [empresa(1), empresa(2)];
    (cliente.contatosDa as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new ErroSiteAntigo('SEM_ACESSO', 'Sem acesso à ficha'));

    await expect(rodarEspelho(cliente, { gravar: true })).rejects.toMatchObject({ codigo: 'SEM_ACESSO' });

    expect(db.vinculo.upsert).toHaveBeenCalledTimes(1);
    expect(db.vinculo.upsert).toHaveBeenCalledWith(expect.objectContaining({ create: { idSiteAntigo: 1, credenciamentoId: 'novo-1', atualizadoEmDela: null } }));
    expect(espelharVinculo).toHaveBeenCalledTimes(1);
    expect(db.execucao.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ erro: expect.stringContaining('SEM_ACESSO') }) }));
  });

  it('lista de pendentes vazia não esvazia a fila', async () => {
    pendentes = [];
    db.pendente.findMany.mockResolvedValue([{ id: 'p-1', chave: 'tel:1' }, { id: 'p-2', chave: 'tel:2' }]);

    const r = await rodarEspelho(cliente, { gravar: true });

    expect(db.pendente.deleteMany).not.toHaveBeenCalled();
    expect(r.pendentesRemovidos).toBe(0);
  });

  it('gravando, confere o dashboard com o site e guarda na execução', async () => {
    const conferencia = { em: 'x', total: { dela: 2, nossa: 1 }, diferencas: [{ painel: 'Total', chave: 'total', dela: 2, nossa: 1 }], leadsPorMes: null };
    conferirComOSite.mockResolvedValue(conferencia);

    await rodarEspelho(cliente, { gravar: true });

    expect(conferirComOSite).toHaveBeenCalledWith(cliente);
    expect(db.execucao.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ erro: null, conferencia }) }));
  });

  it('conferência que falha não marca a rodada com erro', async () => {
    conferirComOSite.mockRejectedValue(new ErroSiteAntigo('FORA_DO_AR', 'Site de prospecção fora do ar (/api/dashboard)'));

    await expect(rodarEspelho(cliente, { gravar: true })).resolves.toBeDefined();

    expect(db.execucao.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ erro: null, conferencia: expect.objectContaining({ erro: 'FORA_DO_AR', diferencas: [] }) }) }),
    );
  });

  it('simulação não confere', async () => {
    await rodarEspelho(cliente, { gravar: false });

    expect(conferirComOSite).not.toHaveBeenCalled();
  });

  it('vínculo marcado para regravar (migração) regrava o cartão sem buscar contatos nem gastar o lote', async () => {
    empresas = [empresa(1)];
    db.cartao.findMany.mockResolvedValue([cartaoDb('c-1', '00000001000199', null)]);
    db.vinculo.findMany.mockResolvedValue([{ idSiteAntigo: 1, credenciamentoId: 'c-1', atualizadoEmDela: 'REGRAVAR:2026-12-09 10:00:00', credenciamento: { arquivadoEm: null } }]);

    await rodarEspelho(cliente, { gravar: true, loteContatos: 0 });

    expect(espelharVinculo.mock.calls[0]![0]).toEqual({ credenciamentoId: 'c-1' });
    expect(cliente.contatosDa).not.toHaveBeenCalled();
    expect(db.vinculo.update).toHaveBeenCalledWith(expect.objectContaining({ data: { atualizadoEmDela: '2026-12-09 10:00:00' } }));
  });

  it('regravação diária: empresa sem mudança tem o cartão regravado, sem buscar contatos, e o vínculo fica com a mesma data', async () => {
    empresas = [empresa(1)];
    db.cartao.findMany.mockResolvedValue([cartaoDb('c-1', '00000001000199', null)]);
    db.vinculo.findMany.mockResolvedValue([{ idSiteAntigo: 1, credenciamentoId: 'c-1', atualizadoEmDela: '2026-12-09 10:00:00', credenciamento: { arquivadoEm: null } }]);

    await rodarEspelho(cliente, { gravar: true, regravarTudo: true });

    expect(espelharVinculo.mock.calls[0]![0]).toEqual({ credenciamentoId: 'c-1' });
    expect(cliente.contatosDa).not.toHaveBeenCalled();
    expect(db.vinculo.update).toHaveBeenCalledWith(expect.objectContaining({ data: { atualizadoEmDela: '2026-12-09 10:00:00' } }));
  });

  it('regravação diária: empresa que mudou de verdade segue o caminho normal (com contatos)', async () => {
    empresas = [empresa(1)];
    contatosDela = { 1: [contato(10)] };
    db.cartao.findMany.mockResolvedValue([cartaoDb('c-1', '00000001000199', null)]);
    db.vinculo.findMany.mockResolvedValue([{ idSiteAntigo: 1, credenciamentoId: 'c-1', atualizadoEmDela: '2026-12-01 08:00:00', credenciamento: { arquivadoEm: null } }]);

    await rodarEspelho(cliente, { gravar: true, regravarTudo: true });

    expect(cliente.contatosDa).toHaveBeenCalledWith(1);
  });
});
