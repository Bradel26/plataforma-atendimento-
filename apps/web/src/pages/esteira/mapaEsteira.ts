/**
 * Regras puras do Mapa da esteira Starlink (geometria e cálculo de calor iguais
 * aos do site de prospecção; a geometria fica em `/geo/*.json`).
 */
import type { VinculoResumo } from '../../lib/esteiraTypes';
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

const COR_POR_ETAPA: Record<string, string> = {
  SL_AGUARDANDO: SERIES[3],
  SL_EM_ATENDIMENTO: SERIES[0],
  SL_CREDENCIAMENTO: SERIES[4],
  SL_TREINAMENTO: SERIES[4],
  SL_PARCEIRO: SERIES[4],
  SL_CONTRATO: SERIES[4],
  SL_PRONTO_VENDA: ESTADO.bom,
  SL_MEI: ESTADO.atencao,
  SL_ALT_CNAE: ESTADO.atencao,
};

/** Cor da bolinha pela etapa; saídas e desconhecidas, neutra. */
export const corDaEtapa = (chave: string): string => COR_POR_ETAPA[chave] ?? ESTADO.neutro;

/** Grupos da legenda (mesma cor = mesmo grupo). */
export const LEGENDA_DO_MAPA: ReadonlyArray<{ rotulo: string; cor: string }> = [
  { rotulo: 'Aguardando contato', cor: SERIES[3] },
  { rotulo: 'Em atendimento', cor: SERIES[0] },
  { rotulo: 'Credenciamento até contrato', cor: SERIES[4] },
  { rotulo: 'Pronto p/ venda', cor: ESTADO.bom },
  { rotulo: 'Pendência (MEI/CNAE)', cor: ESTADO.atencao },
  { rotulo: 'Saída', cor: ESTADO.neutro },
];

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
