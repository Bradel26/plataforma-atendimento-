/**
 * Follow-up das esteiras — puro, sem React (testado com vitest em node).
 * Grupos da Agenda, rotulo de prazo de cada cartao e tipos de contato.
 * A classificacao em si e feita no servidor (`/esteiras/:operacao/follow-up`).
 */

import type { IndicadorFollowUp, LinhaResponsavelFollowUp } from '../../lib/types';

export type ChaveGrupoFollowUp = 'vencidas' | 'paraHoje' | 'proximas' | 'futuras' | 'parados';
export type TomFollowUp = 'vermelho' | 'ambar' | 'azul' | 'cinza';

export type GrupoFollowUp = {
  chave: ChaveGrupoFollowUp;
  titulo: string;
  dica: string;
  tom: TomFollowUp;
  /** Classe Tailwind da borda esquerda do cartao do grupo. */
  borda: string;
};

export const GRUPOS_FOLLOWUP: GrupoFollowUp[] = [
  { chave: 'vencidas', titulo: 'Vencidas', dica: 'ação com data no passado', tom: 'vermelho', borda: 'border-l-red-500' },
  { chave: 'paraHoje', titulo: 'Para hoje', dica: 'ação marcada para hoje', tom: 'ambar', borda: 'border-l-amber-400' },
  { chave: 'proximas', titulo: 'Próximos 7 dias', dica: 'ação agendada em breve', tom: 'azul', borda: 'border-l-blue-500' },
  { chave: 'futuras', titulo: 'Agendamentos futuros (+7 dias)', dica: 'ação agendada para depois de 7 dias', tom: 'cinza', borda: 'border-l-slate-400' },
  { chave: 'parados', titulo: 'Parados', dica: 'sem próxima ação agendada — agende o próximo passo', tom: 'cinza', borda: 'border-l-slate-300' },
];

/** Mesmos seis tipos da API (`TIPOS_CONTATO`). */
export const TIPOS_CONTATO_WEB = ['Ligação', 'WhatsApp', 'E-mail', 'Visita', 'Reunião', 'Outro'] as const;

/** Pilula de prazo do cartao: atraso, hoje, em N dias, ou tempo sem contato (parados). */
export function rotuloPrazo(i: { diasAtraso: number | null; diasPara: number | null; diasSemContato: number | null }): {
  tom: TomFollowUp;
  texto: string;
} {
  if (i.diasAtraso !== null) return { tom: 'vermelho', texto: `${i.diasAtraso}d em atraso` };
  if (i.diasPara === 0) return { tom: 'ambar', texto: 'hoje' };
  if (i.diasPara !== null) return { tom: i.diasPara <= 7 ? 'azul' : 'cinza', texto: `em ${i.diasPara}d` };
  return { tom: 'cinza', texto: i.diasSemContato === null ? 'nunca contatado' : `${i.diasSemContato}d sem contato` };
}

/**
 * Pendencia do parceiro no VSM, no vocabulario do site de prospeccao: so para quem
 * esta no VSM. Nao respondido conta como pendente (mesma regra do painel).
 */
export function pendenciaStarlink(v: { vsm?: unknown; treinamento?: unknown; contrato?: unknown }):{ tom: 'vermelho' | 'ambar' | 'verde'; texto: string } | null {
  if (v.vsm !== true) return null;
  const treinou = v.treinamento === true;
  const assinou = v.contrato === true;
  if (treinou && assinou) return { tom: 'verde', texto: 'Sem pendência' };
  if (treinou) return { tom: 'ambar', texto: 'Falta assinar contrato' };
  if (assinou) return { tom: 'ambar', texto: 'Falta treinar' };
  return { tom: 'vermelho', texto: 'Falta treinar e assinar contrato' };
}

/**
 * Etiquetas de venda, como no site de prospeccao: "ja fez venda" vem do consultor;
 * vendas e instalacoes vem do VSM e so aparecem quando > 0. Nada informado, nada mostrado.
 */
export function vendasStarlink(v: {
  jaVendeu?: unknown;
  vendasVsm?: unknown;
  instalacoesVsm?: unknown;
}): Array<{ tom: 'verde' | 'cinza' | 'roxo'; texto: string }> {
  const lista: Array<{ tom: 'verde' | 'cinza' | 'roxo'; texto: string }> = [];
  if (v.jaVendeu === true) lista.push({ tom: 'verde', texto: '✓ Já fez venda' });
  if (v.jaVendeu === false) lista.push({ tom: 'cinza', texto: 'Sem venda' });
  const vendas = Number(v.vendasVsm) || 0;
  const instalacoes = Number(v.instalacoesVsm) || 0;
  if (vendas > 0) lista.push({ tom: 'verde', texto: `${vendas} ${vendas === 1 ? 'venda' : 'vendas'}` });
  if (instalacoes > 0) lista.push({ tom: 'roxo', texto: `${instalacoes} ${instalacoes === 1 ? 'instalação' : 'instalações'}` });
  return lista;
}

/** `YYYY-MM-DD` como `DD/MM/AAAA` (sem passar por Date: nao desloca o dia por fuso). */
/** Prioridade da ficha do site de prospecção (Alta/Média/Baixa), como etiqueta do cartão da Agenda. */
export function prioridadeStarlink(v: { prioridade?: unknown }): { tom: 'vermelho' | 'ambar' | 'cinza'; texto: string } | null {
  const p = String(v.prioridade ?? '').normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase();
  if (p === 'alta') return { tom: 'vermelho', texto: 'Prioridade alta' };
  if (p === 'media') return { tom: 'ambar', texto: 'Prioridade média' };
  if (p === 'baixa') return { tom: 'cinza', texto: 'Prioridade baixa' };
  return null;
}

export const dataBr =(iso: string | null): string => (iso ? iso.split('-').reverse().join('/') : '—');

/** Media ponderada que ignora lados sem dado (`null`); `null` so se nenhum lado tem. */
function mediaPonderada(pares: Array<{ valor: number | null; peso: number }>): number | null {
  const com = pares.filter((p): p is { valor: number; peso: number } => p.valor !== null && p.peso > 0);
  const peso = com.reduce((s, p) => s + p.peso, 0);
  if (!peso) return null;
  return Math.round((com.reduce((s, p) => s + p.valor * p.peso, 0) / peso) * 10) / 10;
}

/**
 * Operacoes que o painel de follow-up mostra. Sem `so`, todas (com o seletor TIM + Starlink);
 * o dashboard principal pede so a TIM e a aba Dashboard do Campo Starlink, so a Starlink.
 */
export function operacoesDoFollowUp(ops: IndicadorFollowUp[], so?: IndicadorFollowUp['operacao']): IndicadorFollowUp[] {
  return so ? ops.filter((o) => o.operacao === so) : ops;
}

/**
 * "TIM + Starlink" do painel: soma as contagens e os contatos por tipo, pondera as medias
 * (dias sem contato pelos em acompanhamento, dos parados pelos parados, atraso do
 * responsavel pelas vencidas) e une os responsaveis pelo `id` (sem id = "Sem responsavel").
 */
export function consolidarFollowUp(ops: IndicadorFollowUp[]): Omit<IndicadorFollowUp, 'operacao'> {
  const soma = (f: (o: IndicadorFollowUp) => number) => ops.reduce((s, o) => s + f(o), 0);
  const acompanhamento = (o: IndicadorFollowUp) => o.vencidas + o.paraHoje + o.proximas + o.futuras + o.parados;

  const contatosPorTipo: Record<string, number> = {};
  for (const o of ops) for (const [tipo, n] of Object.entries(o.contatosPorTipo)) contatosPorTipo[tipo] = (contatosPorTipo[tipo] ?? 0) + n;

  type Acumulo = { linha: LinhaResponsavelFollowUp; atrasos: Array<{ valor: number | null; peso: number }> };
  const porId = new Map<string, Acumulo>();
  for (const o of ops) {
    for (const r of o.responsaveis) {
      const chave = r.id ?? '';
      const a = porId.get(chave) ?? { linha: { ...r, vencidas: 0, paraHoje: 0, contatos: 0, semAcao: 0, atrasoMedio: null }, atrasos: [] };
      a.linha.vencidas += r.vencidas;
      a.linha.paraHoje += r.paraHoje;
      a.linha.contatos += r.contatos;
      a.linha.semAcao += r.semAcao;
      a.atrasos.push({ valor: r.atrasoMedio, peso: r.vencidas });
      porId.set(chave, a);
    }
  }
  const responsaveis = [...porId.values()]
    .map(({ linha, atrasos }) => ({ ...linha, atrasoMedio: mediaPonderada(atrasos) }))
    .sort((a, b) => b.vencidas - a.vencidas || a.nome.localeCompare(b.nome, 'pt-BR'));

  return {
    vencidas: soma((o) => o.vencidas),
    paraHoje: soma((o) => o.paraHoje),
    proximas: soma((o) => o.proximas),
    futuras: soma((o) => o.futuras),
    parados: soma((o) => o.parados),
    encerrados: soma((o) => o.encerrados),
    contatosPorTipo,
    diasMedioSemContato: mediaPonderada(ops.map((o) => ({ valor: o.diasMedioSemContato, peso: acompanhamento(o) }))),
    diasMedioSemContatoParados: mediaPonderada(ops.map((o) => ({ valor: o.diasMedioSemContatoParados, peso: o.parados }))),
    responsaveis,
  };
}

/** Reagendar sem registrar contato: texto e data da proxima acao andam juntos (como na API). */
export function validarReagendamento(
  acao: string,
  em: string,
): { ok: true; corpo: { proximaAcao: string; proximaAcaoEm: string } } | { ok: false; faltando: string[] } {
  const texto = acao.trim();
  const faltando = [...(texto ? [] : ['Próxima ação']), ...(em ? [] : ['Data da próxima ação'])];
  return faltando.length ? { ok: false, faltando } : { ok: true, corpo: { proximaAcao: texto, proximaAcaoEm: em } };
}

export type EstadoDaAgenda =
  | { tipo: 'vazia' }
  | { tipo: 'todosEncerrados' }
  | { tipo: 'semResultadoNosFiltros' }
  /** `mostrando`: quantos os filtros deixam na tela, quando sao menos que os em acompanhamento. */
  | { tipo: 'grupos'; mostrando: number | null };

/**
 * O que a Agenda mostra. A linha de conciliacao conta a carteira inteira (sem filtros),
 * entao com filtro ativo dizemos quantos estao sendo mostrados.
 */
export function estadoDaAgenda(
  r: { baseTotal: number; total: number; encerrados: number },
  nosGrupos: number,
  comFiltros: boolean,
): EstadoDaAgenda {
  if (r.baseTotal === 0) return { tipo: 'vazia' };
  if (r.total === 0) return { tipo: 'todosEncerrados' };
  if (nosGrupos === 0) return { tipo: 'semResultadoNosFiltros' };
  return { tipo: 'grupos', mostrando: comFiltros && nosGrupos < r.total ? nosGrupos : null };
}
