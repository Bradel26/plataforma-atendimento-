/**
 * Regras puras do Mapa do Campo Starlink (geometria e cálculo de calor iguais
 * aos do site de prospecção; a geometria fica em `/geo/*.json`).
 */
import type { VinculoResumo } from '../../lib/esteiraTypes';

/** `GET /api/campo/mapa`: parceiros Starlink por microrregião (PA/TO/MA/GO). */
export type RespostaMapa = {
  regioes: Record<string, { uf: string; microrregiao: string; total: number; prontos: number }>;
  marcadores: Array<{ id: string; nome: string; uf: string; cidade: string; microrregiao: string; etapa: string; x: number; y: number }>;
  semLocalizacao: number;
  max: number;
};
import { ESTADO, SERIES } from '../../lib/viz';

export type GeoVisaoGeral = {
  w: number;
  h: number;
  regioes: Array<{ n: string; uf: string; d: string; cx: number; cy: number }>;
  contornos: Record<string, string>;
};
export type GeoEstado = {
  uf: string;
  nome: string;
  w: number;
  h: number;
  municipios: Array<{ n: string; rg?: string; d: string }>;
  regioes: Array<{ n: string; d: string; lx?: number; ly?: number }>;
};

/** Estados com geometria no mapa. */
export const UFS_DO_MAPA = ['PA', 'TO', 'MA', 'GO'] as const;

/** Nível de calor 0..6 da microrregião (0 = sem parceiro). */
export function nivelDeCalor(total: number, max: number): number {
  if (!total) return 0;
  if (max <= 6) return Math.min(6, total);
  return Math.min(6, Math.max(1, Math.round((total / max) * 6)));
}

/**
 * Grupos de etapa do mapa (cor da bolinha, legenda e filtro). Mesma ideia das 5
 * cores do site de prospecção, sobre as etapas da esteira Starlink.
 */
export const GRUPOS_DO_MAPA: ReadonlyArray<{ chave: string; rotulo: string; cor: string; etapas: readonly string[] }> = [
  { chave: 'aguardando', rotulo: 'Aguardando contato', cor: SERIES[3], etapas: ['SL_AGUARDANDO'] },
  { chave: 'atendimento', rotulo: 'Em atendimento', cor: SERIES[0], etapas: ['SL_EM_ATENDIMENTO'] },
  {
    chave: 'credenciamento',
    rotulo: 'Credenciamento até contrato',
    cor: SERIES[4],
    etapas: ['SL_CREDENCIAMENTO', 'SL_TREINAMENTO', 'SL_PARCEIRO', 'SL_CONTRATO'],
  },
  { chave: 'pronto', rotulo: 'Pronto p/ venda', cor: ESTADO.bom, etapas: ['SL_PRONTO_VENDA'] },
  { chave: 'pendencia', rotulo: 'Pendência (MEI/CNAE)', cor: SERIES[1], etapas: ['SL_MEI', 'SL_ALT_CNAE'] },
  { chave: 'saida', rotulo: 'Saída', cor: ESTADO.neutro, etapas: ['SL_NURTURE', 'SL_DESCARTADO'] },
];

const COR_POR_ETAPA = new Map(GRUPOS_DO_MAPA.flatMap((g) => g.etapas.map((e) => [e, g.cor] as const)));

/** Cor da bolinha pela etapa; desconhecida, neutra. */
export const corDaEtapa = (chave: string): string => COR_POR_ETAPA.get(chave) ?? ESTADO.neutro;

/** Etapas dos grupos marcados no filtro (vazio = todas). */
export const etapasDosGrupos = (grupos: readonly string[]): string[] =>
  GRUPOS_DO_MAPA.filter((g) => grupos.includes(g.chave)).flatMap((g) => [...g.etapas]);

/** Nome da etapa para a lista (o catálogo da esteira, sem renomeação da organização). */
export const ROTULO_DA_ETAPA: Record<string, string> = {
  SL_AGUARDANDO: 'Aguardando contato',
  SL_EM_ATENDIMENTO: 'Em atendimento',
  SL_CREDENCIAMENTO: 'Em credenciamento',
  SL_TREINAMENTO: 'Em treinamento',
  SL_PARCEIRO: 'Parceiro',
  SL_CONTRATO: 'Contrato assinado',
  SL_PRONTO_VENDA: 'Pronto p/ venda',
  SL_MEI: 'Quer abrir MEI',
  SL_ALT_CNAE: 'Alteração de CNAE',
  SL_NURTURE: 'Nurture',
  SL_DESCARTADO: 'Descartado',
};

/** Municípios de uma microrregião, para filtrar a Lista por cidade. */
export function cidadesDaMicrorregiao(geo: Pick<GeoEstado, 'municipios'>, microrregiao: string): string[] {
  return geo.municipios.filter((m) => m.rg === microrregiao).map((m) => m.n);
}

/** Centroide poligonal dos pontos do path (posição do rótulo quando a geometria não traz uma). */
export function centroideDoPath(d: string): [number, number] {
  const nums = (d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
  const pts: Array<[number, number]> = [];
  for (let i = 0; i + 1 < nums.length; i += 2) pts.push([nums[i]!, nums[i + 1]!]);
  const n = pts.length;
  if (!n) return [0, 0];
  let a = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < n; i++) {
    const [x0, y0] = pts[i]!;
    const [x1, y1] = pts[(i + 1) % n]!;
    const cr = x0 * y1 - x1 * y0;
    a += cr;
    cx += (x0 + x1) * cr;
    cy += (y0 + y1) * cr;
  }
  if (Math.abs(a) < 1e-9) return [pts.reduce((s, p) => s + p[0], 0) / n, pts.reduce((s, p) => s + p[1], 0) / n];
  a *= 0.5;
  return [cx / (6 * a), cy / (6 * a)];
}

/**
 * O suficiente para abrir a gaveta do parceiro: ela usa só o id e o nome
 * até carregar o detalhe completo.
 */
export const resumoParaAbrir = (id: string, nome: string): VinculoResumo => ({ id, parceiro: { nome } }) as unknown as VinculoResumo;
