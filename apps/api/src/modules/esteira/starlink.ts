/**
 * Regras da esteira Starlink — puras, sem banco (spec 5.2).
 *
 * A etapa é DERIVADA dos campos ("furthest wins"); `estagioId` é só cache.
 * Tri-estado: NULL = não respondido, true = SIM, false = NÃO. NULL nunca é NÃO,
 * por isso toda comparação é `=== true`, `=== false` ou `== null`.
 */
import type {
  CredenciamentoStarlink,
  FaixaPotencialStarlink,
  MotivoPerdaStarlink,
  OrigemLeadStarlink,
  SegmentoStarlink,
  SituacaoCadastroStarlink,
  VivensisStatus,
} from '@prisma/client';
import { MOTIVOS_PERDA, etapa, type ChaveStarlink } from './catalogo';
import type { Avaliacao } from './tipos';

/** Campos exclusivos da Starlink (espelho de CredenciamentoStarlink, sem o id do vínculo). */
export type CamposStarlink = Omit<CredenciamentoStarlink, 'credenciamentoId'>;

/**
 * Origem do contato, nas 7 opções do site de prospecção (manual 2.2), na ordem dele.
 * As duas últimas são valores antigos da plataforma: só aparecem em cartões que já as têm.
 */
export const ORIGENS_LEAD: Record<OrigemLeadStarlink, string> = {
  INDICACAO: 'Indicação',
  EVENTO: 'Evento',
  PROSPECCAO_CONSULTOR: 'Prospecção comercial (consultor)',
  PROSPECCAO_SISTEMA: 'Prospecção automática sistema',
  FORMULARIO: 'Formulário',
  VSM: 'VSM',
  ROTA_VISITA: 'Rota/visita presencial',
  PROSPECCAO_ATIVA: 'Prospecção (sem detalhe)',
  INBOUND_SITE: 'Inbound (site)',
};

/** Como no site (manual 2.2): só o admin troca a origem de uma ficha que já existe. */
export function trocaDeOrigemRecusada(perfil: string, antes: OrigemLeadStarlink | null, pedida: OrigemLeadStarlink | null | undefined): boolean {
  return pedida !== undefined && pedida !== antes && perfil !== 'ADMIN';
}

/** As que a tela oferece: as 7 do site. */
export const ORIGENS_LEAD_DO_SITE: OrigemLeadStarlink[] = [
  'INDICACAO',
  'EVENTO',
  'PROSPECCAO_CONSULTOR',
  'PROSPECCAO_SISTEMA',
  'FORMULARIO',
  'VSM',
  'ROTA_VISITA',
];

/**
 * Texto de origem do site dela → código. Tolera variação de grafia e acento (os dados dela
 * nem sempre seguem a lista); prospecção sem tipo reconhecível fica "sem detalhe".
 */
export function origemLeadDoTexto(v: string | null | undefined): OrigemLeadStarlink | null {
  const t = String(v ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .trim()
    .toLowerCase();
  if (!t) return null;
  if (t === 'indicacao') return 'INDICACAO';
  if (t === 'evento') return 'EVENTO';
  if (t.startsWith('formul')) return 'FORMULARIO';
  if (t.startsWith('vsm')) return 'VSM';
  if (t.startsWith('rota')) return 'ROTA_VISITA';
  if (t.startsWith('prospec')) {
    if (t.includes('autom') || t.includes('sistema')) return 'PROSPECCAO_SISTEMA';
    if (t.includes('consultor') || t.includes('comercial')) return 'PROSPECCAO_CONSULTOR';
    return 'PROSPECCAO_ATIVA';
  }
  return null;
}

/** Faixa de potencial: capacidade estimada de vendas por mes. */
export const FAIXAS_POTENCIAL: Record<FaixaPotencialStarlink, string> = {
  MAIS_10: '10+ vendas/mês',
  MAIS_20: '20+ vendas/mês',
  MAIS_30: '30+ vendas/mês',
  MAIS_40: '40+ vendas/mês',
  MAIS_50: '50+ vendas/mês',
  MAIS_60: '60+ vendas/mês',
  MAIS_70: '70+ vendas/mês',
  MAIS_80: '80+ vendas/mês',
  MAIS_90: '90+ vendas/mês',
  MAIS_100: '100+ vendas/mês',
};

/** Segmento da empresa (lista do site de prospeccao). */
export const SEGMENTOS: Record<SegmentoStarlink, string> = {
  TELECOM_ISP: 'Telecom / Provedor (ISP)',
  INFORMATICA_ELETRONICOS: 'Loja de informática / eletrônicos',
  MATERIAL_CONSTRUCAO: 'Material de construção',
  AGROPECUARIA: 'Agropecuária / Rural',
  ENERGIA_SOLAR: 'Energia solar',
  SEGURANCA_ELETRONICA: 'Segurança eletrônica',
  ASSISTENCIA_TECNICA: 'Assistência técnica',
  SUPERMERCADO_VAREJO: 'Supermercado / Varejo',
  MOVEIS_ELETRO: 'Móveis e eletro',
  OUTRO: 'Outro',
};

/** Situacao do cadastro no Vivensis (pendencia cadastral do site de prospeccao). */
export const SITUACOES_CADASTRO: Record<SituacaoCadastroStarlink, string> = {
  CHAVE_PIX: 'Chave PIX',
  INAPTO_CNAE: 'Inapto CNAE',
  CADASTRO_VSM: 'Cadastro VSM',
  PRONTO: 'Pronto',
  NAO_CADASTRADO: 'Não cadastrado ainda',
  OUTRO: 'Outro',
};

// Vocabulários do site de prospecção (`listas.ts` dela). O banco guarda o
// texto dela; filtros usam o código (o texto pode ter vírgula, e a lista na
// query é CSV).

/** Status comercial (campo `status` dela). */
export const STATUS_COMERCIAL = {
  AGUARDANDO: 'Aguardando contato',
  EM_ATENDIMENTO: 'Em atendimento',
  PRONTO_VENDA: 'Pronto para venda',
  NAO_INTERESSADO: 'Não interessado',
  SEM_RETORNO: 'Sem retorno',
} as const satisfies Record<string, string>;

/** Status VSM (campo `status_vivensis` dela). */
export const STATUS_VSM_SITE = {
  APROVADO: 'Aprovado',
  REPROVADO: 'Reprovado',
  IMPOSSIBILITADO: 'Impossibilitado de ser cadastrado',
  PENDENTE: 'Pendente',
  NAO_CADASTRADO: 'Não cadastrado ainda',
} as const satisfies Record<string, string>;

/** Pendência VSM (campo `pendencia_vsm` dela). "Sem classificação" é o vazio dela. */
export const PENDENCIAS_VSM = {
  SEM_PENDENCIA: 'Sem pendência',
  FALTA_CONTRATO: 'Falta assinar contrato',
  FALTA_TREINAR: 'Falta treinar',
  FALTA_TREINAR_CONTRATO: 'Falta treinar e assinar contrato',
  NAO_CADASTRADO_VIVENSIS: 'Não cadastrado Vivensis',
  SEM_CLASSIFICACAO: 'Sem classificação',
} as const satisfies Record<string, string>;

/**
 * Canal (campo `canal` dela). Telecom e Varejo (mercantil) são os valores
 * antigos que as fichas dela preservam (o site não renomeia em massa) — em
 * 10/12, 964 dos 1011 cartões eram Telecom.
 */
export const CANAIS_SITE = {
  TELECOM: 'Telecom',
  VAREJO_MERCANTIL: 'Varejo (mercantil)',
  VAREJO: 'Varejo (ex.: Fujioka, Gazin...)',
  ALAIDE: 'Alaide',
  BRADEL: 'Bradel',
  OUTRO_MEIO: 'Outro meio',
} as const satisfies Record<string, string>;

export const CAMPOS_STARLINK_VAZIO: CamposStarlink = {
  tipoCaptacao: null,
  origemLead: null,
  faixaPotencial: null,
  primeiroContatoEm: null,
  cnpjApto: null,
  mei: null,
  altCnae: null,
  vsm: null,
  treinamento: null,
  parceiro: null,
  contrato: null,
  prontoVenda: null,
  perdido: null,
  vivensisStatus: null,
  motivoPerda: null,
  jaVendeu: null,
  vendasVsm: null,
  instalacoesVsm: null,
  segmento: null,
  situacaoCadastro: null,
  situacaoCadastroObs: null,
  trabalhaTelecom: null,
  ...camposDoSiteVazios(),
};

/** Campos que vêm do site de prospecção (espelho): todos vazios num cartão novo. */
function camposDoSiteVazios() {
  return {
    statusComercial: null,
    statusVsm: null,
    pendenciaVsm: null,
    canal: null,
    idVsm: null,
    codigoRev: null,
    prioridade: null,
    interesseParceiro: null,
    capacidadeVendasMes: null,
    jaStarlink: null,
    expAntenas: null,
    equipeTecnica: null,
    lojaFisica: null,
    qtdFiliais: null,
    possuiEstoque: null,
    produtos: null,
    microrregiao: null,
    siteInstagram: null,
    inscricaoEstadual: null,
    respNome: null,
    respCargo: null,
    respTelefone: null,
    respWhatsapp: null,
    respEmail: null,
    responsavelTexto: null,
    origemContato: null,
    dataLead: null,
    dataApresentacao: null,
    dataInteresse: null,
    dataCadastro: null,
    dataInicioCred: null,
    dataCred: null,
    dataPrimeiraVenda: null,
    dataUltimaVenda: null,
    ativacoesMes: null,
    ativacoesAcum: null,
  } satisfies Partial<CamposStarlink>;
}

type CampoTriEstado = 'cnpjApto' | 'mei' | 'altCnae' | 'vsm' | 'treinamento' | 'parceiro' | 'contrato' | 'prontoVenda';
type CampoTrilho = 'primeiroContatoEm' | 'cnpjApto' | 'treinamento' | 'parceiro' | 'contrato' | 'prontoVenda';

/** Campo do trilho que coloca o card em cada posição 2..7 (posição 1 = Aguardando, sem campo). */
const CAMPO_DA_POSICAO: Record<number, CampoTrilho> = {
  2: 'primeiroContatoEm',
  3: 'cnpjApto',
  4: 'treinamento',
  5: 'parceiro',
  6: 'contrato',
  7: 'prontoVenda',
};
const POSICOES = [2, 3, 4, 5, 6, 7] as const;

/** Tri-estados que, uma vez respondidos, só voltam com correção (`perdido` tem regra própria). */
const TRI_ESTADOS: CampoTriEstado[] = ['cnpjApto', 'mei', 'altCnae', 'vsm', 'treinamento', 'parceiro', 'contrato', 'prontoVenda'];

/** Pré-requisitos da tabela "Para marcar / Exige" (spec 5.2), por campo do trilho. */
const PRE_REQUISITOS: Record<CampoTrilho, Array<{ campo: keyof CamposStarlink; ok: (c: CamposStarlink) => boolean; trilho: boolean }>> = {
  primeiroContatoEm: [],
  cnpjApto: [{ campo: 'primeiroContatoEm', ok: (c) => c.primeiroContatoEm != null, trilho: true }],
  treinamento: [
    { campo: 'cnpjApto', ok: (c) => c.cnpjApto === true, trilho: true },
    { campo: 'vsm', ok: (c) => c.vsm === true, trilho: false },
    { campo: 'vivensisStatus', ok: (c) => c.vivensisStatus === 'APROVADO', trilho: false },
  ],
  parceiro: [{ campo: 'treinamento', ok: (c) => c.treinamento === true, trilho: true }],
  contrato: [{ campo: 'parceiro', ok: (c) => c.parceiro === true, trilho: true }],
  prontoVenda: [{ campo: 'contrato', ok: (c) => c.contrato === true, trilho: true }],
};

/** O campo do trilho está marcado (SIM; para o primeiro contato, data preenchida). */
const marcado = (c: CamposStarlink, campo: CampoTrilho): boolean =>
  campo === 'primeiroContatoEm' ? c.primeiroContatoEm != null : c[campo] === true;

/** Classe da perda; `perdido` sem motivo conta como DEFINITIVO. */
function classeDaPerda(motivo: MotivoPerdaStarlink | null): 'RECUPERAVEL' | 'DEFINITIVO' {
  return motivo == null ? 'DEFINITIVO' : MOTIVOS_PERDA[motivo].classe;
}

/** Posição no trilho (1..7) pelos campos, ignorando perda e desvios. */
function posicaoNoTrilho(c: CamposStarlink): number {
  for (let p = 7; p >= 2; p -= 1) if (marcado(c, CAMPO_DA_POSICAO[p]!)) return p;
  return 1;
}

/** Etapa derivada dos campos — a lista ordenada da spec 5.2 (o primeiro que casa vence). */
export function derivarEtapaStarlink(c: CamposStarlink): ChaveStarlink {
  if (c.perdido === true) return classeDaPerda(c.motivoPerda) === 'RECUPERAVEL' ? 'SL_NURTURE' : 'SL_DESCARTADO';
  if (c.prontoVenda === true) return 'SL_PRONTO_VENDA';
  if (c.contrato === true) return 'SL_CONTRATO';
  if (c.parceiro === true) return 'SL_PARCEIRO';
  if (c.treinamento === true) return 'SL_TREINAMENTO';
  if (c.cnpjApto === true) return 'SL_CREDENCIAMENTO';
  if (c.altCnae === true) return 'SL_ALT_CNAE';
  if (c.mei === true && c.cnpjApto === false) return 'SL_MEI';
  if (c.primeiroContatoEm != null) return 'SL_EM_ATENDIMENTO';
  return 'SL_AGUARDANDO';
}

/**
 * Aplica o patch e depois as travas do PDF, nesta ordem. As travas de gatilho
 * (Vivensis reprovada, parceiro SIM, altCnae SIM) disparam quando o patch LEVA o
 * campo ao valor — não pelo estado. Pelo estado, um card com altCnae = SIM nunca
 * poderia ser perdido, e "perdido SIM → parceiro NÃO" seria desfeito por
 * "parceiro SIM → perdido NÃO". As duas últimas são invariantes do estado.
 */
export function aplicarTravas(antes: CamposStarlink, patch: Partial<CamposStarlink>): CamposStarlink {
  const r: CamposStarlink = { ...antes, ...patch };
  const levou = <K extends keyof CamposStarlink>(campo: K, valor: CamposStarlink[K]) =>
    r[campo] === valor && antes[campo] !== valor;

  if (levou('vivensisStatus', 'REPROVADO')) {
    r.perdido = true;
    r.motivoPerda = 'REPROVADO_VIVENSIS';
  }
  if (levou('parceiro', true)) r.perdido = false;
  if (levou('altCnae', true)) r.perdido = false;
  if (r.perdido === true && r.parceiro !== false) r.parceiro = false;
  if (r.perdido !== true) r.motivoPerda = null;
  return r;
}

/** Vivensis "voltou": APROVADO → PENDENTE, respondido → NULL, ou desfazer a reprovação. */
function vivensisRecuou(de: VivensisStatus | null, para: VivensisStatus | null): boolean {
  if (de == null || de === para) return false;
  if (para == null) return true;
  if (de === 'APROVADO' && para === 'PENDENTE') return true;
  return de === 'REPROVADO';
}

/**
 * Avalia a mudança de campos (já com as travas aplicadas em `depois`).
 * Precedência: pré-requisito faltando (EXCECAO) > correção > saída/reativação > movimento.
 */
export function avaliarMudancaStarlink(antes: CamposStarlink, depois: CamposStarlink): Avaliacao {
  // (a) Campo do trilho indo para SIM sem o pré-requisito. O pré-requisito de
  // trilho tem de estar marcado ANTES (marcar dois passos juntos é pulo); VSM e
  // Vivensis, sub-passos do credenciamento, podem vir na mesma gravação.
  const pendencias: string[] = [];
  for (const p of POSICOES) {
    const campo = CAMPO_DA_POSICAO[p]!;
    if (marcado(antes, campo) || !marcado(depois, campo)) continue;
    for (const req of PRE_REQUISITOS[campo]) {
      const atendido = req.ok(depois) && (!req.trilho || req.ok(antes));
      if (!atendido && !pendencias.includes(req.campo)) pendencias.push(req.campo);
    }
  }
  if (pendencias.length > 0) return { resultado: 'EXCECAO', pendencias };

  const perdeu = antes.perdido !== true && depois.perdido === true;

  // (b) Campo respondido voltando: NULL, ou SIM → NÃO.
  const recuou = TRI_ESTADOS.some((campo) => {
    const de = antes[campo];
    const para = depois[campo];
    // Perder zera `parceiro` pela trava; isso é a saída, não correção.
    if (campo === 'parceiro' && perdeu) return false;
    return (de != null && para == null) || (de === true && para === false);
  });
  const limpouContato = antes.primeiroContatoEm != null && depois.primeiroContatoEm == null;
  if (recuou || limpouContato || vivensisRecuou(antes.vivensisStatus, depois.vivensisStatus)) {
    return { resultado: 'JUSTIFICATIVA', tipo: 'CORRECAO' };
  }

  // (c) Saindo da perda: Descartado reabre com correção; Nurture reengaja livre.
  if (antes.perdido === true) {
    const classeAntes = classeDaPerda(antes.motivoPerda);
    if (depois.perdido !== true) {
      return classeAntes === 'DEFINITIVO'
        ? { resultado: 'JUSTIFICATIVA', tipo: 'CORRECAO' }
        : { resultado: 'LIVRE', tipo: 'REATIVACAO' };
    }
    // Continua perdido, mas o motivo troca Descartado por Nurture: também é reabrir.
    if (classeAntes === 'DEFINITIVO' && classeDaPerda(depois.motivoPerda) === 'RECUPERAVEL') {
      return { resultado: 'JUSTIFICATIVA', tipo: 'CORRECAO' };
    }
  }

  // (d) Entrando na perda (inclusive pela Vivensis reprovada).
  if (perdeu) return { resultado: 'LIVRE', tipo: 'SAIDA', exigeMotivo: true };

  // (e) O resto.
  return { resultado: 'LIVRE', tipo: 'MOVIMENTO' };
}

/**
 * O que gravar quando o card é solto na coluna `destino` do Kanban. Lança se o
 * card já está lá, se faltar/não bater o motivo da perda, ou se o resultado não
 * cairia na coluna (desvio depois do credenciamento — o trilho à frente vence).
 */
export function patchParaColuna(
  destino: ChaveStarlink,
  atual: CamposStarlink,
  agora: Date,
  motivo?: MotivoPerdaStarlink,
): Partial<CamposStarlink> {
  if (derivarEtapaStarlink(atual) === destino) throw new Error('O parceiro já está nesta etapa');

  const patch: Partial<CamposStarlink> = {};

  if (destino === 'SL_NURTURE' || destino === 'SL_DESCARTADO') {
    if (motivo == null) throw new Error('Informe o motivo da perda');
    const esperada = destino === 'SL_NURTURE' ? 'RECUPERAVEL' : 'DEFINITIVO';
    if (MOTIVOS_PERDA[motivo].classe !== esperada) {
      throw new Error(`O motivo "${MOTIVOS_PERDA[motivo].rotulo}" não leva a ${etapa(destino).nome}`);
    }
    patch.perdido = true;
    patch.motivoPerda = motivo;
    return conferirDestino(destino, atual, patch);
  }

  // Qualquer coluna fora das saídas reabre um card perdido.
  if (atual.perdido === true) patch.perdido = null;

  if (destino === 'SL_MEI') {
    patch.mei = true;
    patch.cnpjApto = false;
    if (atual.altCnae === true) patch.altCnae = null; // alteração de CNAE vence MEI na derivação
    return conferirDestino(destino, atual, patch);
  }
  if (destino === 'SL_ALT_CNAE') {
    patch.altCnae = true;
    return conferirDestino(destino, atual, patch);
  }

  // Destino no trilho principal.
  const posDestino = etapa(destino).trilho!;
  if (posDestino === 1) {
    for (const p of POSICOES) patch[CAMPO_DA_POSICAO[p]!] = null;
  } else {
    const campo = CAMPO_DA_POSICAO[posDestino]!;
    if (campo === 'primeiroContatoEm') {
      if (atual.primeiroContatoEm == null) patch.primeiroContatoEm = agora;
    } else {
      patch[campo] = true;
    }
    // Voltando: limpa os campos das etapas acima do destino.
    if (posDestino < posicaoNoTrilho(atual)) {
      for (const p of POSICOES) if (p > posDestino) patch[CAMPO_DA_POSICAO[p]!] = null;
    }
  }
  // Abaixo do credenciamento os desvios venceriam o destino: saem do caminho.
  if (posDestino <= 2) {
    const cnpjApto = 'cnpjApto' in patch ? patch.cnpjApto : atual.cnpjApto;
    if (atual.altCnae === true) patch.altCnae = null;
    if (atual.mei === true && cnpjApto === false) patch.mei = null;
  }
  return conferirDestino(destino, atual, patch);
}

/** Garante que o patch (com as travas) leva o card para a coluna pedida. */
function conferirDestino(destino: ChaveStarlink, atual: CamposStarlink, patch: Partial<CamposStarlink>) {
  if (derivarEtapaStarlink(aplicarTravas(atual, patch)) !== destino) {
    throw new Error(
      `O parceiro não pode ir para ${etapa(destino).nome}: o trilho já passou do credenciamento. Volte a etapa antes.`,
    );
  }
  return patch;
}

/**
 * Perdido sem motivo: a derivação o mandaria para Descartado sem situação.
 * Toda gravação (mover ou editar) exige o motivo.
 */
export function perdaSemMotivo(c: CamposStarlink): boolean {
  return c.perdido === true && c.motivoPerda == null;
}

/** `cnpjApto = NÃO` sem MEI e sem alteração de CNAE: sugerir descarte (o operador confirma). */
export function sugereDescarte(c: CamposStarlink): boolean {
  return c.cnpjApto === false && c.mei !== true && c.altCnae !== true;
}

/**
 * Pré-requisitos das etapas até a atual que estão vazios — registros migrados
 * em etapa avançada sem os campos do gate (spec 7). Vazio fora do trilho.
 */
export function pendenciasDeDadosStarlink(atual: ChaveStarlink, c: CamposStarlink): string[] {
  const posicao = etapa(atual).trilho;
  if (posicao == null) return [];
  const pendencias: string[] = [];
  for (const p of POSICOES) {
    if (p > posicao) break;
    for (const req of PRE_REQUISITOS[CAMPO_DA_POSICAO[p]!]) {
      if (!req.ok(c) && !pendencias.includes(req.campo)) pendencias.push(req.campo);
    }
  }
  return pendencias;
}
