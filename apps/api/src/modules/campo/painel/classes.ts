/**
 * Classes e constantes do site de prospecção (Fase 3 do spec 2026-12-09) —
 * puro, sem banco. As regras são as do site dela (Mapa, Apuração e
 * Dashboard), reescritas aqui: a origem, a pendência VSM e o status VSM vêm em
 * texto livre e o site agrupa por prefixo/trecho, nesta ordem.
 */

export type ClasseOrigem = 'VSM' | 'FORMULARIO' | 'OUTROS';
export type ClassePendencia =
  | 'SEM_CLASSIFICACAO'
  | 'NAO_CADASTRADO_VIVENSIS'
  | 'FALTA_TREINAR_CONTRATO'
  | 'FALTA_TREINAR'
  | 'FALTA_CONTRATO'
  | 'SEM_PENDENCIA';
export type ClasseStatusVsm = 'APROVADO' | 'REPROVADO' | 'IMPOSSIBILITADO' | 'PENDENTE' | 'NAO_CADASTRADO';

export const ROTULOS_ORIGEM: Record<ClasseOrigem, string> = { VSM: 'VSM', FORMULARIO: 'Formulário', OUTROS: 'Outros' };
export const ROTULOS_PENDENCIA: Record<ClassePendencia, string> = {
  SEM_PENDENCIA: 'Sem pendência',
  FALTA_CONTRATO: 'Falta assinar contrato',
  FALTA_TREINAR: 'Falta treinar',
  FALTA_TREINAR_CONTRATO: 'Falta treinar e assinar contrato',
  NAO_CADASTRADO_VIVENSIS: 'Não cadastrado Vivensis',
  SEM_CLASSIFICACAO: 'Sem classificação',
};
export const ROTULOS_STATUS_VSM: Record<ClasseStatusVsm, string> = {
  APROVADO: 'Aprovado',
  REPROVADO: 'Reprovado',
  IMPOSSIBILITADO: 'Impossibilitado de ser cadastrado',
  PENDENTE: 'Pendente',
  NAO_CADASTRADO: 'Não cadastrado ainda',
};

/** Status comercial dela, na ordem do site. */
export const STATUS_SITE = ['Aguardando contato', 'Em atendimento', 'Pronto para venda', 'Não interessado', 'Sem retorno'] as const;

/** Empresas mapeáveis no VSM por estado (universo da cobertura). */
export const UNIVERSO_VSM: Record<string, number> = { GO: 220, MA: 170, PA: 287, TO: 120 };
export const UFS_SITE = ['PA', 'TO', 'MA', 'GO'] as const;
/** Consultores dos quadros "Venda por consultor". */
export const EQUIPE_VENDAS = ['Leandro', 'Ronaldo', 'Luis Carlos', 'Mateus', 'Sunamita'] as const;
/** Equipe de prospecção (opções do filtro Responsável/Consultor). */
export const RESPONSAVEIS_SITE = ['Leandro', 'Ronaldo', 'Luis Carlos', 'Mateus', 'Sunamita', 'Elionay', 'Alessandra', 'Marcio Daniel'] as const;

const CINZA = '#9a948a';
const COR_DO_STATUS: Record<string, string> = {
  'Aguardando contato': '#e8b800',
  'Em atendimento': '#2f6fd0',
  'Pronto para venda': '#2e9e5b',
  'Não interessado': '#cc3a26',
  'Sem retorno': '#e8811f',
};

/** Cor da bolinha pelo status comercial; cinza para vazio ou desconhecido. */
export function corDoStatus(status: string | null | undefined): string {
  return COR_DO_STATUS[(status ?? '').trim()] ?? CINZA;
}

const minusculas = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();

export function classeOrigem(origem: string | null | undefined): ClasseOrigem {
  const t = minusculas(origem);
  if (t.startsWith('vsm')) return 'VSM';
  if (t.startsWith('formul')) return 'FORMULARIO';
  return 'OUTROS';
}

export function classePendencia(pendencia: string | null | undefined): ClassePendencia {
  const t = minusculas(pendencia);
  if (!t || t === 'sem classificação' || t === 'sem classificacao') return 'SEM_CLASSIFICACAO';
  if (t.startsWith('nao cadastr') || t.startsWith('não cadastr')) return 'NAO_CADASTRADO_VIVENSIS';
  const treinar = t.includes('treinar');
  const contrato = t.includes('contrato') || t.includes('assinar');
  if (treinar && contrato) return 'FALTA_TREINAR_CONTRATO';
  if (treinar) return 'FALTA_TREINAR';
  if (contrato) return 'FALTA_CONTRATO';
  if (t.startsWith('sem pend')) return 'SEM_PENDENCIA';
  return 'SEM_CLASSIFICACAO';
}

export function classeStatusVsm(status: string | null | undefined): ClasseStatusVsm {
  const t = (status ?? '').trim().toUpperCase();
  if (t.startsWith('APROV') || t === 'CREDENCIADA') return 'APROVADO';
  if (t.startsWith('REPROV')) return 'REPROVADO';
  if (t.includes('IMPOSSIBILITADO')) return 'IMPOSSIBILITADO';
  if (t.includes('PENDENTE')) return 'PENDENTE';
  return 'NAO_CADASTRADO';
}

/** Nível de calor da região (0 = vazio; 1..6): com até 6 por região, o próprio número. */
export function nivelDeCalor(contagem: number, maximo: number): number {
  if (contagem <= 0) return 0;
  if (maximo <= 6) return Math.min(contagem, 6);
  return Math.min(6, Math.max(1, Math.round((contagem / maximo) * 6)));
}
