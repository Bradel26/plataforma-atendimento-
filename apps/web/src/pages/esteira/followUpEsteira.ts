/**
 * Follow-up das esteiras — puro, sem React (testado com vitest em node).
 * Grupos da Agenda, rotulo de prazo de cada cartao e tipos de contato.
 * A classificacao em si e feita no servidor (`/esteiras/:operacao/follow-up`).
 */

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

/** `YYYY-MM-DD` como `DD/MM/AAAA` (sem passar por Date: nao desloca o dia por fuso). */
export const dataBr = (iso: string | null): string => (iso ? iso.split('-').reverse().join('/') : '—');
