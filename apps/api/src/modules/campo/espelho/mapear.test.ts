import { describe, expect, it } from 'vitest';
import type { EmpresaSiteAntigo } from './cliente';
import { dataDela, mapearEmpresa } from './mapear';

/*
 * Tradução da ficha do site de prospecção para o cartão Starlink (cópia fiel:
 * vazio lá = null aqui, para sobrescrever). Valores reais do vocabulário dela
 * (cloudflare/src/listas.ts).
 */

const empresa = (e: Record<string, unknown> = {}): EmpresaSiteAntigo => ({
  id: 1106,
  atualizado_em: '2026-12-09 13:31:00',
  razao_social: 'Z C TEIXEIRA JUNIOR LTDA',
  nome_fantasia: 'REAL PRINT',
  cnpj: '10.341.487/0001-20',
  telefone_comercial: '(63) 3311-2200',
  whatsapp: '63984561448',
  email_comercial: 'junior@exemplo.com',
  cidade: 'Silvanópolis',
  uf: 'TO',
  status: 'Aguardando contato',
  ...e,
});

describe('mapearEmpresa — parceiro', () => {
  it('nome fantasia, razão social, CNPJ só dígitos, WhatsApp antes do fixo', () => {
    const c = mapearEmpresa(empresa());
    expect(c.parceiro).toEqual({
      nome: 'REAL PRINT',
      empresa: 'Z C TEIXEIRA JUNIOR LTDA',
      cnpj: '10341487000120',
      telefone: '63984561448',
      email: 'junior@exemplo.com',
      cidade: 'Silvanópolis',
      uf: 'TO',
    });
  });

  it('sem fantasia usa a razão social; sem WhatsApp usa o comercial', () => {
    const c = mapearEmpresa(empresa({ nome_fantasia: '', whatsapp: null }));
    expect(c.parceiro.nome).toBe('Z C TEIXEIRA JUNIOR LTDA');
    expect(c.parceiro.telefone).toBe('(63) 3311-2200');
  });

  it('CNPJ com 13 dígitos é omitido', () => {
    expect(mapearEmpresa(empresa({ cnpj: '1034148700012' })).parceiro.cnpj).toBeUndefined();
  });
});

describe('mapearEmpresa — vocabulário', () => {
  it.each([
    ['Indicação', 'INDICACAO'],
    ['Evento', 'EVENTO'],
    ['Formulário', 'FORMULARIO'],
    ['VSM', 'VSM'],
    ['VSM Vivensis', 'VSM'],
    ['Prospecção comercial (consultor)', 'PROSPECCAO_CONSULTOR'],
    ['Prospeccao comercial', 'PROSPECCAO_CONSULTOR'],
    ['Prospecção automática sistema', 'PROSPECCAO_SISTEMA'],
    ['PROSPECÇÃO AUTOMÁTICA', 'PROSPECCAO_SISTEMA'],
    ['Rota/visita presencial', 'ROTA_VISITA'],
    ['Rota/visita', 'ROTA_VISITA'],
    ['Prospecção', 'PROSPECCAO_ATIVA'],
    ['indicação', 'INDICACAO'],
    ['qualquer outra', null],
  ])('origem %s → %s', (dela, nossa) => {
    expect(mapearEmpresa(empresa({ origem_contato: dela })).campos.origemLead).toBe(nossa);
  });

  it('faixa "30+ vendas/mês" → MAIS_30; segmento e situação do cadastro pelos rótulos', () => {
    const c = mapearEmpresa(
      empresa({ faixa_potencial: '30+ vendas/mês', segmento: 'Segurança eletrônica', pendencia_cadastro: 'Outro', pendencia_cadastro_obs: 'aguardando PIX' }),
    );
    expect(c.campos.faixaPotencial).toBe('MAIS_30');
    expect(c.campos.segmento).toBe('SEGURANCA_ELETRONICA');
    expect(c.campos.situacaoCadastro).toBe('OUTRO');
    expect(c.campos.situacaoCadastroObs).toBe('aguardando PIX');
  });

  it.each([
    ['Aprovado', 'APROVADO', true],
    ['Reprovado', 'REPROVADO', null],
    ['Pendente', 'PENDENTE', null],
    ['Impossibilitado de ser cadastrado', null, null],
    ['Não cadastrado ainda', null, null],
  ])('status_vivensis %s → vivensisStatus %s, vsm %s, texto guardado', (dela, status, vsm) => {
    const c = mapearEmpresa(empresa({ status_vivensis: dela }));
    expect(c.campos.vivensisStatus).toBe(status);
    expect(c.campos.vsm).toBe(vsm);
    expect(c.campos.statusVsm).toBe(dela);
  });
});

describe('mapearEmpresa — trilho pela pendência VSM', () => {
  it.each([
    ['Sem pendência', { cnpjApto: true, treinamento: true, parceiro: true, contrato: true }],
    ['Falta assinar contrato', { cnpjApto: true, treinamento: true, parceiro: true, contrato: false }],
    ['Falta treinar', { cnpjApto: true, treinamento: false, contrato: true }],
    ['Falta treinar e assinar contrato', { cnpjApto: true, treinamento: false, contrato: false }],
    ['Não cadastrado Vivensis', { treinamento: null, parceiro: null, contrato: null }],
    ['Sem classificação', { treinamento: null, parceiro: null, contrato: null }],
  ])('%s', (pendencia, esperado) => {
    const c = mapearEmpresa(empresa({ pendencia_vsm: pendencia }));
    expect(c.campos).toMatchObject(esperado);
    expect(c.campos.pendenciaVsm).toBe(pendencia);
  });
});

describe('mapearEmpresa — status comercial', () => {
  it('Pronto para venda marca prontoVenda', () => {
    expect(mapearEmpresa(empresa({ status: 'Pronto para venda' })).campos).toMatchObject({ prontoVenda: true, perdido: false, statusComercial: 'Pronto para venda' });
  });

  it('Em atendimento usa a data do primeiro contato, senão a do último, senão a do lead', () => {
    expect(mapearEmpresa(empresa({ status: 'Em atendimento', data_primeiro_contato: '2026-11-02' })).campos.primeiroContatoEm).toEqual(new Date('2026-11-02T00:00:00Z'));
    expect(mapearEmpresa(empresa({ status: 'Em atendimento', data_ultimo_contato: '2026-11-20' })).campos.primeiroContatoEm).toEqual(new Date('2026-11-20T00:00:00Z'));
    expect(mapearEmpresa(empresa({ status: 'Em atendimento', data_lead: '2026-10-01' })).campos.primeiroContatoEm).toEqual(new Date('2026-10-01T00:00:00Z'));
  });

  it.each([
    ['Preço', 'PRECO'],
    ['Sem interesse', 'SEM_INTERESSE'],
    ['Concorrência', 'OUTRO_PARCEIRO'],
    ['Sem perfil', 'SEM_PERFIL'],
    ['Não respondeu', 'NAO_RESPONDEU'],
    ['Outro', 'OUTRO'],
    [null, 'SEM_INTERESSE'],
  ])('Não interessado com motivo %s → perdido, %s', (motivo, nosso) => {
    expect(mapearEmpresa(empresa({ status: 'Não interessado', motivo_perda: motivo })).campos).toMatchObject({ perdido: true, motivoPerda: nosso });
  });

  it('Sem retorno → perdido por NAO_RESPONDEU', () => {
    expect(mapearEmpresa(empresa({ status: 'Sem retorno' })).campos).toMatchObject({ perdido: true, motivoPerda: 'NAO_RESPONDEU' });
  });

  it('status volta de Não interessado para Em atendimento: limpa perdido e motivo', () => {
    const c = mapearEmpresa(empresa({ status: 'Em atendimento', motivo_perda: 'Preço', data_ultimo_contato: '2026-12-01' }));
    expect(c.campos).toMatchObject({ perdido: false, motivoPerda: null, prontoVenda: null });
  });
});

describe('mapearEmpresa — demais campos', () => {
  it('0/1 viram boolean, números viram inteiros, textos e datas', () => {
    const c = mapearEmpresa(
      empresa({
        ja_vendeu: 1,
        vendas_vsm: 12,
        instalacoes_vsm: 30,
        trabalha_telecom: 0,
        ja_starlink: 1,
        exp_antenas: 0,
        equipe_tecnica: 1,
        loja_fisica: 1,
        possui_estoque: 0,
        qtd_filiais: 2,
        capacidade_vendas_mes: '20 a 30',
        ativacoes_mes: 3,
        ativacoes_acum: 40,
        canal: 'Bradel',
        id_vsm: '65.527.389',
        codigo: 'REV-1023',
        prioridade: 'Alta',
        interesse_parceiro: 'Talvez',
        produtos: 'antenas',
        microrregiao: 'Porto Nacional',
        site_instagram: '@realprint',
        inscricao_estadual: '29.123.456-7',
        resp_nome: 'Junior',
        resp_cargo: 'Dono',
        resp_telefone: '63 3311-2200',
        resp_whatsapp: '63984561448',
        resp_email: 'j@exemplo.com',
        data_cred: '2026-11-10',
        data_primeira_venda: '2026-11-15',
      }),
    );
    expect(c.campos).toMatchObject({
      jaVendeu: true,
      vendasVsm: 12,
      instalacoesVsm: 30,
      trabalhaTelecom: false,
      jaStarlink: true,
      expAntenas: false,
      equipeTecnica: true,
      lojaFisica: true,
      possuiEstoque: false,
      qtdFiliais: 2,
      capacidadeVendasMes: 20,
      ativacoesMes: 3,
      ativacoesAcum: 40,
      canal: 'Bradel',
      idVsm: '65.527.389',
      codigoRev: 'REV-1023',
      prioridade: 'Alta',
      interesseParceiro: 'Talvez',
      produtos: 'antenas',
      microrregiao: 'Porto Nacional',
      siteInstagram: '@realprint',
      inscricaoEstadual: '29.123.456-7',
      respNome: 'Junior',
      respCargo: 'Dono',
      respTelefone: '63 3311-2200',
      respWhatsapp: '63984561448',
      respEmail: 'j@exemplo.com',
      dataCred: new Date('2026-11-10T00:00:00Z'),
      dataPrimeiraVenda: new Date('2026-11-15T00:00:00Z'),
    });
  });

  it('observações, próxima ação e responsável', () => {
    const c = mapearEmpresa(
      empresa({ observacoes: 'ligar de manhã', proxima_acao: 'Aguardar retorno', proxima_acao_data: '2026-12-12', data_ultimo_contato: '2026-12-08', responsavel: ' Luis Carlos ' }),
    );
    expect(c.vinculo).toEqual({
      observacoes: 'ligar de manhã',
      proximaAcao: 'Aguardar retorno',
      proximaAcaoEm: new Date('2026-12-12T00:00:00Z'),
      ultimoContatoEm: new Date('2026-12-08T00:00:00Z'),
    });
    expect(c.responsavelNome).toBe('Luis Carlos');
  });

  it('campos vazios viram null, nunca undefined (a cópia fiel sobrescreve)', () => {
    const c = mapearEmpresa(empresa());
    for (const chave of ['segmento', 'faixaPotencial', 'canal', 'idVsm', 'dataCred', 'vendasVsm', 'jaStarlink', 'statusVsm', 'pendenciaVsm']) {
      expect(c.campos).toHaveProperty(chave, null);
    }
    expect(c.vinculo).toEqual({ observacoes: null, proximaAcao: null, proximaAcaoEm: null, ultimoContatoEm: null });
    expect(c.responsavelNome).toBeNull();
  });
});

describe('dataDela', () => {
  it.each([
    ['2026-12-12', new Date('2026-12-12T00:00:00Z')],
    ['2026-12-12T15:30:00Z', new Date('2026-12-12T00:00:00Z')],
    ['2026-12-12 06:01:17', new Date('2026-12-12T00:00:00Z')],
    ['semana que vem', null],
    ['2026-13-40', null],
    ['', null],
    [null, null],
  ])('%s', (v, esperado) => {
    expect(dataDela(v)).toEqual(esperado);
  });
});

describe('mapearEmpresa — origem bruta', () => {
  it('grava a origem bruta do site (para as classes do Dashboard)', () => {
    expect(mapearEmpresa(empresa({ origem_contato: ' VSM Vivensis ' })).campos.origemContato).toBe('VSM Vivensis');
    expect(mapearEmpresa(empresa({ origem_contato: '' })).campos.origemContato).toBeNull();
  });
});
