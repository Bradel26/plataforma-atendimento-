import { describe, expect, it } from 'vitest';
import { ETAPAS } from '../../esteira/catalogo';
import { planejarPlanilha, semDonosDaPlanilha, type PontoDePartida } from '../../esteira/importacao';
import { CAMPOS_STARLINK_VAZIO, type CamposStarlink } from '../../esteira/starlink';
import { CAMPOS_TIM_VAZIO } from '../../esteira/tim';
import type { LinhaDaAba } from './leitura';
import {
  alteracoesDaCapilaridade,
  alteracoesDaInstaladora,
  alteracoesDoConsolidado,
  cnpjDe,
  data,
  idVsmDe,
  lerCapilaridade,
  lerConsolidado,
  quantidade,
  semMudanca,
  situacaoDoTexto,
  statusVsmDe,
  type CartaoAtual,
  type LinhaConsolidado,
} from './regras';

/*
 * Regras da sincronização com as planilhas da pasta de rede (manual 13): o
 * cadastral prevalece, o comercial é protegido; a Vivensis não cria ficha e
 * manda em vendas, instalações e (nas fichas VSM) pendência e Status VSM.
 */

/** Linha do consolidado como a leitura entrega (cabeçalhos já normalizados). */
const linhaBruta = (numero: number, v: Record<string, string>): LinhaDaAba => ({
  numero,
  valores: {
    'razao social': 'Luiz Vieira Sobrinho Neto',
    'nome fantasia': 'RioSat',
    cnpj: '30.343.058/0001-07',
    'inscricao estadual (digite "isento" se nao houver)': 'Isento',
    'cargo / funcao': 'Proprietário(a)',
    'e-mail': 'luiz@exemplo.com',
    'telefone (com ddd)': '64992016414',
    'whatsapp (com ddd)': '64 99201-6414',
    'possui loja fisica / ponto de venda?': 'Não',
    'quantidade de lojas / pontos de venda': 'Nenhuma',
    'ja atua com venda de produtos de tecnologia / telecom / internet?': 'Sim',
    'possui equipe tecnica de instalacao?': 'Sim, equipe própria',
    'ja realiza instalacoes em telhados / locais elevados?': 'Sim, com frequência',
    'estado (uf) principal de atuacao': 'GO',
    'qual credenciamento voce deseja? (marque uma)': 'VENDA E INSTALAÇÃO STARLINK',
    cep: '75912-606',
    logradouro: 'Goiás',
    'tipo de logradouro': 'AVENIDA',
    numero: '494',
    complemento: '',
    'nome do proprietario': 'Luiz Vieira',
    'cidade sede': 'RIO VERDE',
    uf: 'GO',
    'cadastro feito em:': '02/09/2026',
    'status vivensis': 'Aprovado',
    'nº cad vivensis': '4280',
    'situacao do cadastro (auto)': 'Pronto',
    'status vivensis (auto)': 'Aprovado',
    obs: 'Leandro',
    'pendencia treino/contrato': 'Sem pendência',
    ...v,
  },
});

const umaLinha = (v: Record<string, string> = {}): LinhaConsolidado => lerConsolidado([linhaBruta(2, v)])[0]!;

const vazio: CartaoAtual = { starlink: {}, conta: null, contato: { cidade: null, uf: null } };
const conta = (c: Partial<NonNullable<CartaoAtual['conta']>> = {}): NonNullable<CartaoAtual['conta']> => ({
  razaoSocial: null, cnpj: null, nomeFantasia: null, inscricaoEstadual: null, telefone: null, email: null,
  cep: null, logradouro: null, numero: null, complemento: null, cidade: null, uf: null, ...c,
});

describe('valores da planilha', () => {
  it('CNPJ: só dígitos; célula numérica sem o zero da frente ganha o zero', () => {
    expect(cnpjDe('30.343.058/0001-07')).toBe('30343058000107');
    expect(cnpjDe('6343058000107')).toBe('06343058000107');
    expect(cnpjDe('123')).toBeNull();
  });

  it('quantidade: Nenhuma = 0, faixa pega o começo, "Mais de 5" = 6', () => {
    expect([quantidade('Nenhuma'), quantidade('1'), quantidade('2 a 3'), quantidade('Mais de 5'), quantidade('')]).toEqual([0, 1, 2, 6, null]);
  });

  it('data: dd/mm/aaaa vira meia-noite UTC; texto e data impossível ficam nulos', () => {
    expect(data('02/09/2026')?.toISOString()).toBe('2026-09-02T00:00:00.000Z');
    expect(data('Inapto CNAE')).toBeNull();
    expect(data('31/02/2026')).toBeNull();
  });

  it('ID VSM: número da célula ("4280.0") vira "4280"; texto não é ID', () => {
    expect([idVsmDe('4280'), idVsmDe('4280.0'), idVsmDe('0099'), idVsmDe('abc'), idVsmDe('')]).toEqual(['4280', '4280', '99', null, null]);
  });

  it('situação do cadastro segue a ordem do manual 2.4', () => {
    expect(situacaoDoTexto('Chave pix')?.situacao).toBe('CHAVE_PIX');
    expect(situacaoDoTexto('CNPJ inapto')?.situacao).toBe('INAPTO_CNAE');
    expect(situacaoDoTexto('Cadastrado no VSM')?.situacao).toBe('CADASTRO_VSM');
    expect(situacaoDoTexto('Não cadastrado ainda')?.situacao).toBe('NAO_CADASTRADO');
    expect(situacaoDoTexto('Pronto')?.situacao).toBe('PRONTO');
    expect(situacaoDoTexto('credenciamento de SC')).toEqual({ situacao: 'OUTRO', obs: 'credenciamento de SC' });
    expect(situacaoDoTexto(null)).toBeNull();
  });

  it('Status VSM na grafia dela', () => {
    expect(statusVsmDe('APROVADO')).toBe('Aprovado');
    expect(statusVsmDe('Impossibilitado de ser cadastrado')).toBe('Impossibilitado de ser cadastrado');
    expect(statusVsmDe('nao cadastrado ainda')).toBe('Não cadastrado ainda');
  });
});

describe('lerConsolidado', () => {
  it('lê a linha pelos cabeçalhos e junta o endereço com o tipo do logradouro', () => {
    expect(umaLinha()).toMatchObject({
      cnpj: '30343058000107', nomeFantasia: 'RioSat', cidade: 'RIO VERDE', uf: 'GO', idVsm: '4280', logradouro: 'AVENIDA Goiás',
      lojaFisica: false, qtdLojas: 0, equipeTecnica: true, statusVsm: 'Aprovado', pendenciaVsm: 'Sem pendência', consultor: 'Leandro',
    });
  });

  it('linha de fórmula sem formulário (fim da aba) é ignorada', () => {
    expect(lerConsolidado([{ numero: 400, valores: { 'ok/nok': 'ok', cnpj: '', 'razao social': '', 'nome fantasia': '' } }])).toEqual([]);
  });

  it('o erro da fórmula do ViaCEP não é cidade; a UF cai para a de atuação', () => {
    expect(umaLinha({ 'cidade sede': 'CEP NÃO ENCONTRADO', uf: '' })).toMatchObject({ cidade: null, uf: 'GO' });
  });

  it('o mesmo CNPJ duas vezes vira uma linha; a de baixo completa a de cima sem apagar', () => {
    const linhas = lerConsolidado([linhaBruta(2, { 'e-mail': 'antigo@x.com' }), linhaBruta(9, { 'e-mail': 'novo@x.com', 'nome fantasia': '' })]);
    expect(linhas).toHaveLength(1);
    expect(linhas[0]).toMatchObject({ email: 'novo@x.com', nomeFantasia: 'RioSat', numero: 9 });
  });
});

describe('alteracoesDoConsolidado (manual 13.2)', () => {
  it('cadastral: a planilha substitui o que difere e vira dona do campo', () => {
    const atual: CartaoAtual = { starlink: { respEmail: 'velho@x.com', produtos: 'VENDA E INSTALAÇÃO STARLINK' }, conta: conta({ nomeFantasia: 'Rio Sat Velho' }), contato: { cidade: 'Jataí', uf: 'GO' } };
    const a = alteracoesDoConsolidado(umaLinha(), atual);
    expect(a.conta.nomeFantasia).toBe('RioSat');
    expect(a.starlink.respEmail).toBe('luiz@exemplo.com');
    expect(a.starlink).not.toHaveProperty('produtos'); // igual: não muda, mas é dela
    expect(a.donos).toEqual(expect.arrayContaining(['conta.nomeFantasia', 'starlink.produtos', 'contato.cidade']));
    expect(a.contato).toEqual({ cidade: 'RIO VERDE' });
  });

  it('célula vazia nunca apaga', () => {
    const atual: CartaoAtual = { starlink: { respCargo: 'Sócio' }, conta: conta({ email: 'fica@x.com' }), contato: { cidade: null, uf: null } };
    const a = alteracoesDoConsolidado(umaLinha({ 'cargo / funcao': '', 'e-mail': '' }), atual);
    expect(a.starlink).not.toHaveProperty('respCargo');
    expect(a.conta).not.toHaveProperty('email');
    expect(a.donos).not.toContain('starlink.respCargo');
  });

  it('trava cadastral: CNPJ, razão social e ID VSM só preenchem o vazio', () => {
    const atual: CartaoAtual = { starlink: { idVsm: '1111' }, conta: conta({ cnpj: '30343058000107', razaoSocial: 'Razão de antes' }), contato: { cidade: null, uf: null } };
    const a = alteracoesDoConsolidado(umaLinha(), atual);
    expect(a.starlink).not.toHaveProperty('idVsm');
    expect(a.conta).not.toHaveProperty('razaoSocial');
    expect(a.donos).not.toContain('starlink.idVsm');
    expect(alteracoesDoConsolidado(umaLinha(), vazio).starlink.idVsm).toBe('4280');
  });

  it('comercial é protegido: status, prioridade, responsável e observações nunca vêm da planilha', () => {
    const a = alteracoesDoConsolidado(umaLinha(), { starlink: { statusComercial: 'Em atendimento', prioridade: 'Alta' }, conta: null, contato: { cidade: null, uf: null } });
    for (const campo of ['statusComercial', 'prioridade', 'faixaPotencial', 'motivoPerda', 'perdido', 'responsavelTexto']) expect(a.starlink).not.toHaveProperty(campo);
  });

  it('ficha sem origem fica com Formulário; Status VSM e pendência trazem os campos que saem deles', () => {
    const a = alteracoesDoConsolidado(umaLinha({ 'pendencia treino/contrato': 'Falta assinar contrato' }), { starlink: {}, conta: null, contato: { cidade: null, uf: null } });
    expect(a.starlink).toMatchObject({
      origemLead: 'FORMULARIO', origemContato: 'Formulário', statusVsm: 'Aprovado', vivensisStatus: 'APROVADO', vsm: true,
      pendenciaVsm: 'Falta assinar contrato', cnpjApto: true, treinamento: true, parceiro: true, contrato: false,
    });
  });

  it('a origem que a ficha já tem (comercial) não é trocada nem passa a ser da planilha', () => {
    const a = alteracoesDoConsolidado(umaLinha(), { starlink: { origemLead: 'PROSPECCAO_CONSULTOR', origemContato: 'Prospecção comercial (consultor)' }, conta: null, contato: { cidade: null, uf: null } });
    expect(a.starlink).not.toHaveProperty('origemLead');
    expect(a.starlink).not.toHaveProperty('origemContato');
    expect(a.donos).not.toContain('starlink.origemLead');
  });

  it('diferença só de maiúscula ou espaço não é mudança (mas o campo é dela)', () => {
    const a = alteracoesDoConsolidado(umaLinha(), { starlink: {}, conta: null, contato: { cidade: 'Rio Verde ', uf: 'go' } });
    expect(a.contato).toEqual({});
    expect(a.donos).toEqual(expect.arrayContaining(['contato.cidade', 'contato.uf']));
  });

  it('situação "Outro" guarda o texto original', () => {
    expect(alteracoesDoConsolidado(umaLinha({ 'situacao do cadastro (auto)': 'credenciamento de SC' }), vazio).starlink).toMatchObject({ situacaoCadastro: 'OUTRO', situacaoCadastroObs: 'credenciamento de SC' });
  });

  it('cartão já igual à planilha: nada muda', () => {
    const a = alteracoesDoConsolidado(umaLinha(), vazio);
    const atual: CartaoAtual = { starlink: { ...a.starlink }, conta: conta(a.conta), contato: { cidade: 'RIO VERDE', uf: 'GO' } };
    expect(semMudanca(alteracoesDoConsolidado(umaLinha(), atual))).toBe(true);
  });
});

describe('planilha Vivensis (manual 13.3)', () => {
  const cap = (v: Record<string, string>) =>
    lerCapilaridade([{ numero: 2, valores: { uf: 'GO', 'id parceiro': '4280', municipio: 'RIO VERDE', empresa: 'RIOSAT', 'pendencia treino/contrato': 'Falta treinar', 'vendas concluidas': '3', 'instalacoes executadas': '5', ...v } }])[0]!;

  it('Capilaridade: substitui vendas e instalações e marca "já vendeu"', () => {
    const a = alteracoesDaCapilaridade(cap({}), { starlink: { vendasVsm: 1, origemLead: 'FORMULARIO' }, conta: null, contato: { cidade: null, uf: null } });
    expect(a.starlink).toEqual({ vendasVsm: 3, instalacoesVsm: 5, jaVendeu: true });
    expect(a.donos).toEqual(['starlink.vendasVsm', 'starlink.instalacoesVsm', 'starlink.jaVendeu']);
  });

  it('Capilaridade: vendas vazias não apagam e não marcam "já vendeu"', () => {
    const a = alteracoesDaCapilaridade(cap({ 'vendas concluidas': '', 'instalacoes executadas': '' }), { starlink: { vendasVsm: 2 }, conta: null, contato: { cidade: null, uf: null } });
    expect(a.starlink).toEqual({});
  });

  it('Capilaridade: só nas fichas VSM grava a pendência e o Status VSM "Aprovado"', () => {
    const vsm = alteracoesDaCapilaridade(cap({}), { starlink: { origemLead: 'VSM' }, conta: null, contato: { cidade: null, uf: null } });
    expect(vsm.starlink).toMatchObject({ pendenciaVsm: 'Falta treinar', statusVsm: 'Aprovado', vivensisStatus: 'APROVADO', treinamento: false });
    const formulario = alteracoesDaCapilaridade(cap({}), { starlink: { origemLead: 'FORMULARIO' }, conta: null, contato: { cidade: null, uf: null } });
    expect(formulario.starlink).not.toHaveProperty('pendenciaVsm');
    expect(formulario.starlink).not.toHaveProperty('statusVsm');
  });

  it('Instaladoras: só preenche o responsável vazio e não vira dona', () => {
    const linha = { numero: 2, cnpj: '30343058000107', contato: 'Aline', celular: '63999990000' };
    expect(alteracoesDaInstaladora(linha, { starlink: { respNome: 'Já tem' }, conta: null, contato: { cidade: null, uf: null } })).toEqual({ starlink: { respTelefone: '63999990000' }, conta: {}, contato: {}, donos: [] });
  });
});

describe('planejarPlanilha e o espelho', () => {
  const estagios = ETAPAS.STARLINK.map((e, i) => ({ id: `e-${e.chave}`, chave: e.chave, ativa: true, ordem: i }));
  const ponto = (starlink: Partial<CamposStarlink>, chave: string): PontoDePartida<(typeof estagios)[number]> => ({
    operacao: 'STARLINK',
    chave: chave as PontoDePartida<(typeof estagios)[number]>['chave'],
    estagioId: `e-${chave}`,
    estagios,
    tim: CAMPOS_TIM_VAZIO,
    starlink: { ...CAMPOS_STARLINK_VAZIO, ...starlink },
  });
  const dia = new Date('2026-11-02T00:00:00Z');
  const assinado = { primeiroContatoEm: dia, cnpjApto: true, treinamento: true, parceiro: true, contrato: true };

  it('pendência que volta (contrato a assinar) volta a etapa; sem diferença, sem movimento', () => {
    const p = planejarPlanilha(ponto(assinado, 'SL_CONTRATO'), { contrato: false, pendenciaVsm: 'Falta assinar contrato' });
    expect(p.starlink).toMatchObject({ contrato: false, pendenciaVsm: 'Falta assinar contrato', treinamento: true });
    expect(p.movimento?.para.chave).not.toBe('SL_CONTRATO');
    expect(planejarPlanilha(ponto(assinado, 'SL_CONTRATO'), { vendasVsm: 3 }).movimento).toBeNull();
  });

  it('o espelho não regrava os campos que vêm da planilha (cidade/UF incluídas)', () => {
    const cartao = { campos: { vendasVsm: 1, statusComercial: 'Em atendimento' } as Partial<CamposStarlink>, parceiro: { cidade: 'Palmas', uf: 'TO' }, outro: 1 };
    const r = semDonosDaPlanilha(cartao, new Set(['starlink.vendasVsm', 'contato.cidade']));
    expect(r).toEqual({ campos: { statusComercial: 'Em atendimento' }, parceiro: { uf: 'TO' }, outro: 1 });
    expect(semDonosDaPlanilha(cartao, new Set())).toBe(cartao);
  });
});
