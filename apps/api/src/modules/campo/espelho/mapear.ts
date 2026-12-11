/**
 * Ficha do site de prospecção → cartão Starlink (puro, sem banco).
 *
 * Cópia fiel: o que está vazio lá vira `null` aqui (nunca `undefined`), para a
 * gravação sobrescrever. O trilho da Esteira segue as regras da importação de
 * 04/12 (pendência VSM → treinamento/contrato; status → primeiro contato,
 * pronto para venda, perda); o texto original dela fica nas colunas próprias
 * (statusComercial, statusVsm, pendenciaVsm).
 */
import type { FaixaPotencialStarlink, MotivoPerdaStarlink, OrigemLeadStarlink, SegmentoStarlink, SituacaoCadastroStarlink, VivensisStatus } from '@prisma/client';
import { FAIXAS_POTENCIAL, SEGMENTOS, SITUACOES_CADASTRO, type CamposStarlink } from '../../esteira/starlink';
import type { EmpresaSiteAntigo } from './cliente';

export type CartaoEspelhado = {
  parceiro: { nome: string; empresa: string | null; cnpj?: string; telefone?: string; email?: string; cidade?: string; uf?: string };
  campos: Partial<CamposStarlink>;
  vinculo: { observacoes: string | null; proximaAcao: string | null; proximaAcaoEm: Date | null; ultimoContatoEm: Date | null };
  responsavelNome: string | null;
};

const texto = (v: unknown): string | null => {
  if (v == null) return null;
  const t = String(v).trim();
  return t === '' ? null : t;
};
const inteiro = (v: unknown): number | null => {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? Math.trunc(v) : null;
  const m = /-?\d+/.exec(String(v));
  return m ? Number(m[0]) : null;
};
const simNao = (v: unknown): boolean | null => (v == null || v === '' ? null : Number(v) === 1 || v === true);

/** 'YYYY-MM-DD' (ou com hora) → meia-noite UTC desse dia; texto livre ou data impossível → null. */
export function dataDela(v: unknown): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(texto(v) ?? '');
  if (!m) return null;
  const [a, me, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const data = new Date(Date.UTC(a, me - 1, d));
  return data.getUTCFullYear() === a && data.getUTCMonth() === me - 1 && data.getUTCDate() === d ? data : null;
}

const porRotulo = <K extends string>(mapa: Record<K, string>, v: unknown): K | null => {
  const t = texto(v);
  if (!t) return null;
  return (Object.keys(mapa) as K[]).find((k) => mapa[k] === t) ?? null;
};

function origemLead(v: unknown): OrigemLeadStarlink | null {
  const t = texto(v);
  if (!t) return null;
  if (t === 'Indicação') return 'INDICACAO';
  if (t === 'Evento') return 'EVENTO';
  if (t === 'Formulário') return 'FORMULARIO';
  if (t === 'VSM' || t === 'VSM Vivensis') return 'VSM';
  if (t.startsWith('Prospecção') || t.startsWith('Rota')) return 'PROSPECCAO_ATIVA';
  return null;
}

const VIVENSIS: Record<string, VivensisStatus> = { Aprovado: 'APROVADO', Reprovado: 'REPROVADO', Pendente: 'PENDENTE' };

const MOTIVOS: Record<string, MotivoPerdaStarlink> = {
  Preço: 'PRECO',
  'Sem interesse': 'SEM_INTERESSE',
  Concorrência: 'OUTRO_PARCEIRO',
  'Sem perfil': 'SEM_PERFIL',
  'Não respondeu': 'NAO_RESPONDEU',
  Outro: 'OUTRO',
};

/** Trilho pela pendência VSM (mesma regra da importação de 04/12). */
function trilhoDaPendencia(p: string | null): Partial<CamposStarlink> {
  switch (p) {
    case 'Sem pendência':
      return { cnpjApto: true, treinamento: true, parceiro: true, contrato: true };
    case 'Falta assinar contrato':
      return { cnpjApto: true, treinamento: true, parceiro: true, contrato: false };
    case 'Falta treinar':
      return { cnpjApto: true, treinamento: false, parceiro: null, contrato: true };
    case 'Falta treinar e assinar contrato':
      return { cnpjApto: true, treinamento: false, parceiro: null, contrato: false };
    default:
      return { cnpjApto: null, treinamento: null, parceiro: null, contrato: null };
  }
}

function trilhoDoStatus(e: EmpresaSiteAntigo, status: string | null): Partial<CamposStarlink> {
  const contatado = status != null && status !== 'Aguardando contato';
  const primeiroContatoEm = contatado
    ? (dataDela(e.data_primeiro_contato) ?? dataDela(e.data_ultimo_contato) ?? dataDela(e.data_lead) ?? dataDela(e.atualizado_em))
    : null;
  if (status === 'Não interessado') {
    return { primeiroContatoEm, prontoVenda: null, perdido: true, motivoPerda: MOTIVOS[texto(e.motivo_perda) ?? ''] ?? 'SEM_INTERESSE' };
  }
  if (status === 'Sem retorno') {
    return { primeiroContatoEm, prontoVenda: null, perdido: true, motivoPerda: MOTIVOS[texto(e.motivo_perda) ?? ''] ?? 'NAO_RESPONDEU' };
  }
  return { primeiroContatoEm, prontoVenda: status === 'Pronto para venda' ? true : null, perdido: false, motivoPerda: null };
}

export function mapearEmpresa(e: EmpresaSiteAntigo): CartaoEspelhado {
  const razao = texto(e.razao_social);
  const nome = texto(e.nome_fantasia) ?? razao ?? `Empresa ${e.id}`;
  const cnpj = String(e.cnpj ?? '').replace(/\D/g, '');
  const telefone = texto(e.whatsapp) ?? texto(e.telefone_comercial);
  const email = texto(e.email_comercial);
  const cidade = texto(e.cidade);
  const uf = texto(e.uf)?.toUpperCase();

  const status = texto(e.status);
  const statusVsm = texto(e.status_vivensis);
  const pendenciaVsm = texto(e.pendencia_vsm);
  const faixa = /^(\d+)\+/.exec(texto(e.faixa_potencial) ?? '')?.[1];
  const faixaPotencial = faixa && `MAIS_${faixa}` in FAIXAS_POTENCIAL ? (`MAIS_${faixa}` as FaixaPotencialStarlink) : null;

  const campos: Partial<CamposStarlink> = {
    origemLead: origemLead(e.origem_contato),
    faixaPotencial,
    segmento: porRotulo<SegmentoStarlink>(SEGMENTOS, e.segmento),
    situacaoCadastro: porRotulo<SituacaoCadastroStarlink>(SITUACOES_CADASTRO, e.pendencia_cadastro),
    situacaoCadastroObs: texto(e.pendencia_cadastro_obs),
    vivensisStatus: VIVENSIS[statusVsm ?? ''] ?? null,
    vsm: statusVsm === 'Aprovado' ? true : null,
    ...trilhoDaPendencia(pendenciaVsm),
    ...trilhoDoStatus(e, status),
    jaVendeu: simNao(e.ja_vendeu),
    vendasVsm: inteiro(e.vendas_vsm),
    instalacoesVsm: inteiro(e.instalacoes_vsm),
    trabalhaTelecom: simNao(e.trabalha_telecom),
    statusComercial: status,
    statusVsm,
    pendenciaVsm,
    canal: texto(e.canal),
    idVsm: texto(e.id_vsm),
    codigoRev: texto(e.codigo),
    prioridade: texto(e.prioridade),
    interesseParceiro: texto(e.interesse_parceiro),
    capacidadeVendasMes: inteiro(e.capacidade_vendas_mes),
    jaStarlink: simNao(e.ja_starlink),
    expAntenas: simNao(e.exp_antenas),
    equipeTecnica: simNao(e.equipe_tecnica),
    lojaFisica: simNao(e.loja_fisica),
    qtdFiliais: inteiro(e.qtd_filiais),
    possuiEstoque: simNao(e.possui_estoque),
    produtos: texto(e.produtos),
    microrregiao: texto(e.microrregiao),
    siteInstagram: texto(e.site_instagram),
    inscricaoEstadual: texto(e.inscricao_estadual),
    respNome: texto(e.resp_nome),
    respCargo: texto(e.resp_cargo),
    respTelefone: texto(e.resp_telefone),
    respWhatsapp: texto(e.resp_whatsapp),
    respEmail: texto(e.resp_email),
    dataLead: dataDela(e.data_lead),
    dataApresentacao: dataDela(e.data_apresentacao),
    dataInteresse: dataDela(e.data_interesse),
    dataCadastro: dataDela(e.data_cadastro),
    dataInicioCred: dataDela(e.data_inicio_cred),
    dataCred: dataDela(e.data_cred),
    dataPrimeiraVenda: dataDela(e.data_primeira_venda),
    dataUltimaVenda: dataDela(e.data_ultima_venda),
    ativacoesMes: inteiro(e.ativacoes_mes),
    ativacoesAcum: inteiro(e.ativacoes_acum),
    origemContato: texto(e.origem_contato),
  };

  return {
    parceiro: {
      nome,
      empresa: razao,
      ...(cnpj.length === 14 ? { cnpj } : {}),
      ...(telefone ? { telefone } : {}),
      ...(email ? { email } : {}),
      ...(cidade ? { cidade } : {}),
      ...(uf ? { uf } : {}),
    },
    campos,
    vinculo: {
      observacoes: texto(e.observacoes),
      proximaAcao: texto(e.proxima_acao),
      proximaAcaoEm: dataDela(e.proxima_acao_data),
      ultimoContatoEm: dataDela(e.data_ultimo_contato),
    },
    responsavelNome: texto(e.responsavel),
  };
}
