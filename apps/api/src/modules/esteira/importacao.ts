/**
 * Importação por planilha (spec 6.4) — o plano de uma linha, puro, sem banco.
 *
 * Posicionar por importação **não passa por gates**, mas usa as mesmas regras
 * puras das outras gravações: efeitos de entrada da TIM, travas e etapa
 * derivada da Starlink. A gravação (transação, auditoria, histórico
 * IMPORTACAO) fica em `vinculos.service.ts`.
 */
import type { ClasseMotivo, Operacao } from '@prisma/client';
import { AppError } from '../../lib/errors';
import { MOTIVOS_PERDA, etapa, type ChaveEtapa, type ChaveStarlink, type ChaveTim } from './catalogo';
import { patchStarlinkParaMovimento, semIndefinidos } from './movimento';
import { CAMPOS_STARLINK_VAZIO, aplicarTravas, derivarEtapaStarlink, perdaSemMotivo, type CamposStarlink } from './starlink';
import { efeitosDeEntradaTim, type CamposTim } from './tim';

/** Uma linha já validada da planilha (ver `validarLinha`), com o responsável resolvido. */
export type EntradaDeImportacao = {
  cadastro?: Record<string, string | number>;
  parceiro: { cnpj?: string; cpf?: string; telefone?: string; nome?: string; cidade?: string; uf?: string; idVsm?: string };
  etapa?: ChaveEtapa;
  /** Omitido: não informado (mantém o atual). */
  responsavelId?: string;
  observacoes?: string;
  campos: Partial<CamposTim> | Partial<CamposStarlink>;
};

/** O mínimo de uma etapa do funil que o plano usa. */
export type EstagioDoPlano = { id: string; chave: string | null; ativa: boolean };

/** Estado do vínculo de que a importação parte (existente, ou o recém-nascido na etapa inicial). */
export type PontoDePartida<E extends EstagioDoPlano> = {
  operacao: Operacao;
  chave: ChaveEtapa | null;
  estagioId: string;
  estagios: E[];
  tim: CamposTim;
  starlink: CamposStarlink;
};

export type PlanoDeImportacao<E extends EstagioDoPlano> = {
  /** Nulo quando a etapa não muda (sem histórico). */
  movimento: { para: E; motivoSituacao: string | null; classeMotivo: ClasseMotivo | null } | null;
  tim?: Partial<CamposTim>;
  starlink?: CamposStarlink;
  vinculo: { responsavelId?: string; observacoes?: string; motivoSituacao?: string | null; classeMotivo?: ClasseMotivo | null };
};

export const MOTIVO_IMPORTACAO = 'Importação por planilha';

const CAMPOS_COMERCIAIS_SO_VAZIOS: ReadonlyArray<keyof CamposStarlink> = [
  'statusComercial', 'canal', 'prioridade', 'interesseParceiro', 'capacidadeVendasMes', 'faixaPotencial',
  'jaVendeu', 'jaStarlink', 'expAntenas', 'equipeTecnica', 'lojaFisica', 'qtdFiliais', 'possuiEstoque', 'produtos',
];

const proibido = (mensagem: string) => new AppError(400, 'TRANSICAO_PROIBIDA', mensagem);

/**
 * O que a linha grava: campos, responsável, observações e — se a etapa muda —
 * o movimento. Lança o erro da linha (AppError). TIM: saída (Desistência,
 * Descredenciado) não entra por planilha — exige motivo, registrado na ficha.
 * Starlink: a coluna "Etapa" vira o patch da coluna; perda exige motivo.
 */
export function planejarImportacao<E extends EstagioDoPlano>(
  p: PontoDePartida<E>,
  entrada: EntradaDeImportacao,
  agora: Date,
): PlanoDeImportacao<E> {
  const vinculo = semIndefinidos({ responsavelId: entrada.responsavelId, observacoes: entrada.observacoes });

  if (p.operacao === 'TIM') {
    const patch = semIndefinidos(entrada.campos as Partial<CamposTim>);
    if (!entrada.etapa || entrada.etapa === p.chave) return { movimento: null, tim: patch, vinculo };
    const pedida = etapa(entrada.etapa);
    if (pedida.tipo === 'SAIDA') {
      throw new AppError(400, 'EXIGE_MOTIVO', `Etapa "${pedida.nome}": registre a saída pela ficha do parceiro, com motivo`);
    }
    const para = p.estagios.find((e) => e.chave === entrada.etapa);
    if (!para?.ativa) throw proibido(`A etapa ${pedida.nome} não está ativa nesta esteira`);
    return {
      movimento: { para, motivoSituacao: null, classeMotivo: null },
      // Efeitos calculados sobre os campos já com a planilha: o que veio nela prevalece.
      tim: { ...patch, ...efeitosDeEntradaTim(entrada.etapa as ChaveTim, { ...p.tim, ...patch }, agora) },
      vinculo,
    };
  }

  const antes = p.starlink;
  const patch = semIndefinidos(entrada.campos as Partial<CamposStarlink>);
  for (const campo of CAMPOS_COMERCIAIS_SO_VAZIOS) if (antes[campo] != null) delete patch[campo];
  let depois = aplicarTravas(antes, patch);
  if (entrada.etapa && derivarEtapaStarlink(depois) !== entrada.etapa) {
    const pedida = entrada.etapa as ChaveStarlink;
    try {
      depois = aplicarTravas(depois, patchStarlinkParaMovimento(pedida, depois, agora, depois.motivoPerda ?? undefined));
    } catch (erro) {
      throw proibido(erro instanceof Error ? erro.message : 'Etapa impossível com estes campos');
    }
    if (derivarEtapaStarlink(depois) !== pedida) throw proibido(`O parceiro não pode ir para ${etapa(pedida).nome}`);
  }
  if (perdaSemMotivo(depois)) throw new AppError(400, 'EXIGE_MOTIVO', 'Informe o motivo da perda');
  const destino = derivarEtapaStarlink(depois);
  const para = p.estagios.find((e) => e.chave === destino);
  if (!para) throw proibido(`A etapa ${etapa(destino).nome} não está configurada nesta esteira`);
  const perdido = depois.perdido === true && depois.motivoPerda != null;
  const motivoSituacao = perdido ? MOTIVOS_PERDA[depois.motivoPerda!].rotulo : null;
  const classeMotivo = perdido ? MOTIVOS_PERDA[depois.motivoPerda!].classe : null;
  const muda = para.id !== p.estagioId;
  // Perdido continua na mesma coluna com outro motivo: a situação acompanha (como na edição).
  const trocouMotivo = !muda && motivoSituacao != null && depois.motivoPerda !== antes.motivoPerda;
  return {
    movimento: muda ? { para, motivoSituacao, classeMotivo } : null,
    starlink: depois,
    vinculo: trocouMotivo ? { ...vinculo, motivoSituacao, classeMotivo } : vinculo,
  };
}

// ---------------------------------------------------------------------------
// Espelho do site de prospecção (spec 2026-12-09)
// ---------------------------------------------------------------------------

export const MOTIVO_ESPELHO = 'Espelho do site de prospecção';
/** Histórico da sincronização com as planilhas da pasta de rede (manual 13). */
export const MOTIVO_PLANILHA_DEP = 'Planilhas da pasta de rede';

/** Campos Starlink que só a plataforma tem: seguem editáveis num cartão espelhado. */
const SO_DA_PLATAFORMA: ReadonlyArray<keyof CamposStarlink> = ['tipoCaptacao', 'mei', 'altCnae'];

/** Campos Starlink que o espelho sobrescreve a cada mudança da ficha dela. */
export const CAMPOS_ESPELHADOS = (Object.keys(CAMPOS_STARLINK_VAZIO) as Array<keyof CamposStarlink>).filter((c) => !SO_DA_PLATAFORMA.includes(c));

/**
 * Espelho gravando nesta organização: só então os campos espelhados ficam
 * travados. Parado (ESPELHO_GRAVAR=false), simulando ou desligado na virada,
 * tudo volta a ser editável.
 */
export function espelhoAtivo(
  cfg: { SITE_ANTIGO_URL?: string | undefined; ESPELHO_GRAVAR: boolean; ESPELHO_ORGANIZACAO_ID?: string | undefined },
  organizacaoId: string,
): boolean {
  return !!cfg.SITE_ANTIGO_URL && cfg.ESPELHO_GRAVAR && cfg.ESPELHO_ORGANIZACAO_ID === organizacaoId;
}

/** Só os campos que o espelho não grava (a conciliação completa um cartão espelhado só com eles). */
export function semCamposEspelhados(campos: Partial<CamposStarlink>): Partial<CamposStarlink> {
  return Object.fromEntries(Object.entries(campos).filter(([c]) => !(CAMPOS_ESPELHADOS as string[]).includes(c))) as Partial<CamposStarlink>;
}

/**
 * O que uma edição na plataforma mudaria de dado que vem do site de prospecção
 * (campos Starlink espelhados, observações, próxima ação). Responsável e
 * justificativa seguem livres. Vazio = edição permitida num cartão espelhado.
 */
export function camposEspelhadosNaEdicao(input: {
  campos?: object;
  observacoes?: unknown;
  proximaAcao?: unknown;
  proximaAcaoEm?: unknown;
  responsavelId?: unknown;
  justificativa?: unknown;
}): string[] {
  const campos = Object.entries(input.campos ?? {})
    .filter(([c, v]) => v !== undefined && (CAMPOS_ESPELHADOS as string[]).includes(c))
    .map(([c]) => c);
  const doVinculo = DO_VINCULO_ESPELHADOS.filter((c) => input[c] !== undefined);
  return [...campos, ...doVinculo];
}

/** Dados do vínculo (fora da tabela 1:1) que também vêm do site de prospecção. */
const DO_VINCULO_ESPELHADOS = ['observacoes', 'proximaAcao', 'proximaAcaoEm'] as const;

/**
 * O que a ficha trava num cartão espelhado (a mesma regra de
 * `camposEspelhadosNaEdicao`): na Starlink, os campos espelhados mais
 * observações e próxima ação; na TIM, nada.
 */
/**
 * Endereço do parceiro segundo a ficha do site dela: o que ela tem e difere do
 * nosso (a UF do contato costuma ser chutada pelo DDD do telefone). Campo vazio
 * na ficha dela não apaga o nosso.
 */
export function enderecoDoEspelho(
  atual: { cidade: string | null; uf: string | null },
  dela: { cidade?: string | null; uf?: string | null },
): { cidade?: string; uf?: string } {
  const cidade = dela.cidade?.trim();
  const uf = dela.uf?.trim().toUpperCase();
  return {
    ...(cidade && cidade !== atual.cidade ? { cidade } : {}),
    ...(uf && uf !== atual.uf ? { uf } : {}),
  };
}

export function camposTravadosNoEspelho(operacao: Operacao): string[] {
  return operacao === 'STARLINK' ? [...CAMPOS_ESPELHADOS, ...DO_VINCULO_ESPELHADOS] : [];
}

/** O que o espelho entrega de um cartão (ver `modules/campo/espelho/mapear.ts`). */
export type EntradaDoEspelho = {
  campos: Partial<CamposStarlink>;
  vinculo: { observacoes: string | null; proximaAcao: string | null; proximaAcaoEm: Date | null; ultimoContatoEm: Date | null };
  responsavelNome: string | null;
};

/** Último contato registrado na plataforma num cartão espelhado (ainda sem id do site). */
export type ContatoDaPlataforma = { data: Date; proximaAcao: string | null; proximaAcaoEm: Date | null };

/** O contato daqui manda quando é do mesmo dia do último contato dela ou mais novo. */
export function contatoPrevalece(daqui: ContatoDaPlataforma | null, ultimoDela: Date | null): boolean {
  return !!daqui && (!ultimoDela || daqui.data.getTime() >= ultimoDela.getTime());
}

export type PlanoDeEspelho<E extends EstagioDoPlano> = {
  movimento: { para: E; motivoSituacao: string | null; classeMotivo: ClasseMotivo | null } | null;
  starlink: CamposStarlink;
  vinculo: {
    responsavelId?: string;
    observacoes: string | null;
    proximaAcao: string | null;
    proximaAcaoEm: Date | null;
    ultimoContatoEm: Date | null;
    motivoSituacao?: string | null;
    classeMotivo?: ClasseMotivo | null;
  };
};

/**
 * Cópia fiel: os campos do site substituem os da plataforma SEM `aplicarTravas`
 * (lá o parceiro pode voltar atrás — perdido que volta a negociar, contrato que
 * deixa de estar assinado). A etapa é a derivada dos campos; o responsável só
 * muda quando o nome dela casou com um usuário (`responsavelId`).
 *
 * Contato registrado aqui (`contatoDaqui`, o último sem id do site) do mesmo dia do último
 * contato dela ou mais novo: a ficha fica com a data, a próxima ação e a data da próxima
 * ação dele, como no site (manual 4.4). Sem isso a rodada seguinte desfaria o registro.
 */
export function planejarEspelho<E extends EstagioDoPlano>(
  p: PontoDePartida<E>,
  entrada: EntradaDoEspelho,
  responsavelId: string | null,
  contatoDaqui: ContatoDaPlataforma | null = null,
): PlanoDeEspelho<E> {
  const depois: CamposStarlink = { ...p.starlink, ...semIndefinidos(entrada.campos), responsavelTexto: entrada.responsavelNome };
  const destino = derivarEtapaStarlink(depois);
  const para = p.estagios.find((e) => e.chave === destino);
  if (!para) throw proibido(`A etapa ${etapa(destino).nome} não está configurada nesta esteira`);
  const perdido = depois.perdido === true && depois.motivoPerda != null;
  const motivoSituacao = perdido ? MOTIVOS_PERDA[depois.motivoPerda!].rotulo : null;
  const classeMotivo = perdido ? MOTIVOS_PERDA[depois.motivoPerda!].classe : null;
  const muda = para.id !== p.estagioId;
  const trocouMotivo = !muda && motivoSituacao != null && depois.motivoPerda !== p.starlink.motivoPerda;
  return {
    movimento: muda ? { para, motivoSituacao, classeMotivo } : null,
    starlink: depois,
    vinculo: {
      ...entrada.vinculo,
      ...(contatoPrevalece(contatoDaqui, entrada.vinculo.ultimoContatoEm)
        ? { ultimoContatoEm: contatoDaqui!.data, proximaAcao: contatoDaqui!.proximaAcao, proximaAcaoEm: contatoDaqui!.proximaAcaoEm }
        : {}),
      ...(responsavelId ? { responsavelId } : {}),
      ...(trocouMotivo ? { motivoSituacao, classeMotivo } : {}),
    },
  };
}

export type PlanoDePlanilha<E extends EstagioDoPlano> = {
  movimento: { para: E; motivoSituacao: string | null; classeMotivo: ClasseMotivo | null } | null;
  starlink: CamposStarlink;
};

/**
 * Sincronização com as planilhas da pasta de rede (manual 13): os campos que a
 * planilha mudou (`mudancas`, já com as regras de "substitui"/"só preenche"
 * aplicadas em `campo/planilhas/regras.ts`) sobre os do cartão, e a etapa
 * derivada deles, como no espelho. Sem `aplicarTravas`: a pendência que volta
 * (contrato não assinado de novo) também volta a etapa. Status comercial,
 * perda e responsável nunca vêm da planilha, então a perda não muda aqui.
 */
export function planejarPlanilha<E extends EstagioDoPlano>(p: PontoDePartida<E>, mudancas: Partial<CamposStarlink>): PlanoDePlanilha<E> {
  const depois: CamposStarlink = { ...p.starlink, ...semIndefinidos(mudancas) };
  const destino = derivarEtapaStarlink(depois);
  const para = p.estagios.find((e) => e.chave === destino);
  if (!para) throw proibido(`A etapa ${etapa(destino).nome} não está configurada nesta esteira`);
  if (para.id === p.estagioId) return { movimento: null, starlink: depois };
  const perdido = depois.perdido === true && depois.motivoPerda != null;
  return {
    movimento: {
      para,
      motivoSituacao: perdido ? MOTIVOS_PERDA[depois.motivoPerda!].rotulo : null,
      classeMotivo: perdido ? MOTIVOS_PERDA[depois.motivoPerda!].classe : null,
    },
    starlink: depois,
  };
}

/**
 * O cartão do site sem os campos que vêm das planilhas da pasta de rede (`donos`,
 * "starlink.x", "conta.x", "contato.x"): para eles a plataforma é a fonte, e o
 * espelho mantém o valor daqui. O resto (status comercial, contatos, próxima
 * ação, o que ela muda à mão) continua vindo do site.
 */
export function semDonosDaPlanilha<C extends { campos: Partial<CamposStarlink>; parceiro: { cidade?: string; uf?: string } }>(cartao: C, donos: ReadonlySet<string>): C {
  if (!donos.size) return cartao;
  const campos = Object.fromEntries(Object.entries(cartao.campos).filter(([c]) => !donos.has(`starlink.${c}`))) as Partial<CamposStarlink>;
  const parceiro = { ...cartao.parceiro };
  if (donos.has('contato.cidade') || donos.has('conta.cidade')) delete parceiro.cidade;
  if (donos.has('contato.uf') || donos.has('conta.uf')) delete parceiro.uf;
  return { ...cartao, campos, parceiro };
}
