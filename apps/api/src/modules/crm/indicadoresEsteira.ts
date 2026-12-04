/**
 * Regras puras dos indicadores da esteira (Dashboard, Gestão, Desempenho,
 * Acompanhamentos) — sem banco, para serem testadas.
 *
 * Duas regras atravessam todas as telas (spec 4.7 e 6.5):
 * - o papel de um card vem da CHAVE da etapa, nunca do nome (o ADMIN renomeia);
 * - etapas de operações diferentes nunca se agrupam pelo nome.
 */
import type { FaixaPotencialStarlink, Operacao, OrigemLeadStarlink } from '@prisma/client';
import { chaveConhecida, papelDaChave } from '../esteira/catalogo';
import { diaCivil } from '../esteira/followup';
import { FAIXAS_POTENCIAL, ORIGENS_LEAD } from '../esteira/starlink';
import { DIA_MS, media, papelDoEstagio, type PapelDoEstagio } from './esteira';

type EstagioComChave = { nome: string; chave: string | null };
type CardDoFluxo = { situacaoExcecao: string | null; estagio: EstagioComChave };

/**
 * Card ainda na esteira (nem saiu, nem está em exceção).
 *
 * Com chave, só a etapa decide: saída (papel nulo) fica fora. `situacaoExcecao`
 * é legado — a migração o deixa preenchido em quem foi para a saída, e um
 * reativado volta ao trilho com ele ainda gravado. Sem chave (funil antigo),
 * vale a situação legada, como antes.
 */
export function emFluxo(c: CardDoFluxo): boolean {
  if (chaveConhecida(c.estagio.chave)) return papelDaChave(c.estagio.chave) !== null;
  return c.situacaoExcecao === null;
}

/** Papel consolidado do card (pela chave; nome só para funil sem chave). */
export const papelDoCard = (c: { estagio: EstagioComChave }): PapelDoEstagio =>
  papelDoEstagio(c.estagio.nome, c.estagio.chave);

/** Contadores do Dashboard: saídas não contam como pendente nem como ativo. */
export function contarPorPapel(cards: CardDoFluxo[]): { pendentes: number; ativos: number } {
  let pendentes = 0;
  let ativos = 0;
  for (const c of cards) {
    if (!emFluxo(c)) continue;
    const papel = papelDoCard(c);
    if (papel === 'PENDENCIA') pendentes += 1;
    else if (papel === 'ATIVO') ativos += 1;
  }
  return { pendentes, ativos };
}

/**
 * Saídas que pedem tentativa de reativação (CRM > Acompanhamentos): TIM
 * descredenciado e Starlink em Nurture (perda recuperável). Desistência e
 * Descartado encerram o relacionamento.
 */
export const saidaReativavel = (chave: string | null): boolean => chave === 'TIM_DESCREDENCIADO' || chave === 'SL_NURTURE';

const CONCLUI_CREDENCIAMENTO: PapelDoEstagio[] = ['CREDENCIADO', 'ATIVO'];

export type PassagemDeCredenciamento = {
  credenciamentoId: string;
  criadoEm: Date;
  paraEstagio: EstagioComChave;
  credenciamento: { criadoEm: Date; responsavelId: string | null };
};

/**
 * Credenciamentos concluídos no período, com a duração em dias.
 *
 * "Tempo médio de credenciamento" termina ao ENTRAR em CREDENCIADO (spec 4.7) —
 * quem pulou direto para ATIVO também concluiu. Vale a PRIMEIRA entrada do card
 * em toda a história: as passagens devem vir em ordem cronológica e incluir as
 * anteriores ao período, senão um TIM que entrou em Cred OK no mês passado e em
 * Pós-cred este mês seria contado de novo, com um tempo maior.
 */
export function concluidosNoPeriodo(
  passagens: PassagemDeCredenciamento[],
  periodo: { desde: Date; ate: Date },
): Array<{ dias: number; responsavelId: string | null }> {
  const vistos = new Set<string>();
  const concluidos: Array<{ dias: number; responsavelId: string | null }> = [];
  for (const p of passagens) {
    if (vistos.has(p.credenciamentoId)) continue;
    if (!CONCLUI_CREDENCIAMENTO.includes(papelDoEstagio(p.paraEstagio.nome, p.paraEstagio.chave))) continue;
    vistos.add(p.credenciamentoId);
    if (p.criadoEm < periodo.desde || p.criadoEm > periodo.ate) continue;
    concluidos.push({
      dias: (p.criadoEm.getTime() - p.credenciamento.criadoEm.getTime()) / DIA_MS,
      responsavelId: p.credenciamento.responsavelId,
    });
  }
  return concluidos;
}

/**
 * Quando cada card concluiu o credenciamento: a PRIMEIRA entrada em CREDENCIADO
 * ou ATIVO (mesma regra de `concluidosNoPeriodo`). Passagens em ordem cronológica.
 */
export function datasDeConclusao(passagens: PassagemDeCredenciamento[]): Date[] {
  const vistos = new Set<string>();
  const datas: Date[] = [];
  for (const p of passagens) {
    if (vistos.has(p.credenciamentoId)) continue;
    if (!CONCLUI_CREDENCIAMENTO.includes(papelDoEstagio(p.paraEstagio.nome, p.paraEstagio.chave))) continue;
    vistos.add(p.credenciamentoId);
    datas.push(p.criadoEm);
  }
  return datas;
}

export type PontoMensal = { mes: string; leads: number; credenciamentos: number };

const MESES_DA_SERIE = 12;

/** `YYYY-MM` do mês anterior. */
function mesAnterior(mes: string): string {
  const [a, m] = mes.split('-').map(Number) as [number, number];
  return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, '0')}`;
}

/**
 * Evolução mensal (site de prospecção, aba Dashboard): parceiros que entraram
 * (leads) e credenciamentos concluídos por mês, no fuso de São Paulo. Janela dos
 * últimos 12 meses até o atual, sem buracos; os meses vazios do começo saem
 * (uma base nova não abre com dez colunas zeradas).
 */
export function serieMensal(criacoes: Date[], conclusoes: Date[], agora: Date): PontoMensal[] {
  const meses: string[] = [diaCivil(agora).slice(0, 7)];
  while (meses.length < MESES_DA_SERIE) meses.unshift(mesAnterior(meses[0]!));
  const pontos = new Map(meses.map((mes) => [mes, { mes, leads: 0, credenciamentos: 0 }]));
  for (const d of criacoes) {
    const p = pontos.get(diaCivil(d).slice(0, 7));
    if (p) p.leads += 1;
  }
  for (const d of conclusoes) {
    const p = pontos.get(diaCivil(d).slice(0, 7));
    if (p) p.credenciamentos += 1;
  }
  const serie = [...pontos.values()];
  const primeiro = serie.findIndex((p) => p.leads > 0 || p.credenciamentos > 0);
  return primeiro === -1 ? serie.slice(-1) : serie.slice(primeiro);
}

export type CardStarlinkResumo = {
  emFluxo: boolean;
  uf: string | null;
  starlink: {
    vsm: boolean | null;
    treinamento: boolean | null;
    contrato: boolean | null;
    origemLead: OrigemLeadStarlink | null;
    faixaPotencial: FaixaPotencialStarlink | null;
  } | null;
};

/**
 * Blocos da Starlink no Dashboard, no vocabulário do site de prospecção.
 *
 * - Pendências: entre os parceiros cadastrados no VSM que ainda estão na esteira
 *   (a "capilaridade" dela), quem falta treinar, falta assinar contrato ou está
 *   sem pendência. Falta treinar e contrato ao mesmo tempo conta nos dois.
 * - Potencial e origem: a base inteira, como o total do card.
 */
export function resumoStarlink(cards: CardStarlinkResumo[]) {
  const pendencias = { base: 0, faltaTreinar: 0, faltaContrato: 0, semPendencia: 0 };
  const porFaixa = new Map<FaixaPotencialStarlink, number>();
  const porOrigem = new Map<OrigemLeadStarlink, number>();
  const formulario = new Map<string, number>();
  let semPotencial = 0;
  let semOrigem = 0;

  for (const c of cards) {
    const s = c.starlink;
    if (s?.vsm === true && c.emFluxo) {
      pendencias.base += 1;
      const treinou = s.treinamento === true;
      const assinou = s.contrato === true;
      if (!treinou) pendencias.faltaTreinar += 1;
      if (!assinou) pendencias.faltaContrato += 1;
      if (treinou && assinou) pendencias.semPendencia += 1;
    }
    if (s?.faixaPotencial) porFaixa.set(s.faixaPotencial, (porFaixa.get(s.faixaPotencial) ?? 0) + 1);
    else semPotencial += 1;
    if (s?.origemLead) {
      porOrigem.set(s.origemLead, (porOrigem.get(s.origemLead) ?? 0) + 1);
      if (s.origemLead === 'FORMULARIO') {
        const uf = c.uf ?? 'Sem UF';
        formulario.set(uf, (formulario.get(uf) ?? 0) + 1);
      }
    } else semOrigem += 1;
  }

  const totalFormulario = [...formulario.values()].reduce((n, v) => n + v, 0);
  return {
    pendencias,
    porPotencial: (Object.keys(FAIXAS_POTENCIAL) as FaixaPotencialStarlink[]).map((chave) => ({
      chave,
      rotulo: FAIXAS_POTENCIAL[chave],
      total: porFaixa.get(chave) ?? 0,
    })),
    semPotencial,
    porOrigem: [...porOrigem.entries()]
      .map(([chave, total]) => ({ chave, rotulo: ORIGENS_LEAD[chave], total }))
      .sort((a, b) => b.total - a.total || a.rotulo.localeCompare(b.rotulo, 'pt-BR')),
    semOrigem,
    formularioPorUf: [...formulario.entries()]
      .map(([uf, total]) => ({ uf, total, percentual: Math.round((1000 * total) / totalFormulario) / 10 }))
      .sort((a, b) => b.total - a.total || a.uf.localeCompare(b.uf)),
  };
}

export type RegistroDeTempo = {
  operacao: Operacao;
  chave: string | null;
  /** Agrupa etapas sem chave (funil antigo), que não têm outra identidade estável. */
  estagioId: string;
  nome: string;
  ordem: number;
  segundos: number;
};

export const arred1 = (n: number | null) => (n === null ? null : Math.round(n * 10) / 10);

/** Ordem de exibição das operações (a mesma das telas: TIM, depois Starlink). */
export const ORDEM_OPERACAO: Record<Operacao, number> = { TIM: 0, STARLINK: 1 };

/**
 * Tempo médio por etapa, agrupado por (operação, chave). Corrige o agrupamento
 * antigo pelo nome, que somava a etapa da TIM com a da Starlink de mesmo nome.
 */
export function agruparTempoPorEtapa(registros: RegistroDeTempo[]) {
  const grupos = new Map<string, { r: RegistroDeTempo; segundos: number[] }>();
  for (const r of registros) {
    const chave = `${r.operacao}|${r.chave ?? `id:${r.estagioId}`}`;
    const atual = grupos.get(chave) ?? { r, segundos: [] };
    atual.segundos.push(r.segundos);
    grupos.set(chave, atual);
  }
  return [...grupos.values()]
    .sort((a, b) => ORDEM_OPERACAO[a.r.operacao] - ORDEM_OPERACAO[b.r.operacao] || a.r.ordem - b.r.ordem)
    .map(({ r, segundos }) => ({
      operacao: r.operacao,
      chave: r.chave,
      etapa: r.nome,
      papel: papelDoEstagio(r.nome, r.chave),
      passagens: segundos.length,
      mediaDias: arred1(media(segundos)! / 86_400),
    }));
}
