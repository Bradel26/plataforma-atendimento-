/**
 * Conferência do Dashboard: os números do `/api/dashboard` do site dela contra
 * os nossos, calculados dos cartões espelhados. Roda a cada rodada do espelho
 * (só gravando) e fica na `EspelhoExecucao` — a gestão vê se os painéis batem.
 */
import { SEGMENTOS } from '../../esteira/starlink';
import { STATUS_SITE } from './classes';
import type { RespostaDashboard } from './dashboard';

/** Só o que a conferência lê do `/api/dashboard` dela (o resto é ignorado). */
export type DashboardDela = {
  total?: number;
  origem_vsm?: number;
  origem_formulario?: number;
  origem_outros?: number;
  pend_treinar?: number;
  pend_contrato?: number;
  pend_treinar_contrato?: number;
  sem_pendencia?: number;
  pend_nao_cadastrado?: number;
  pend_sem_classificacao?: number;
  vsm_aprovado?: number;
  vsm_reprovado?: number;
  vsm_impossibilitado?: number;
  vsm_pendente?: number;
  vsm_nao_cadastrado?: number;
  por_status?: Record<string, number>;
  por_uf?: Record<string, number>;
  vendas_por_uf?: Record<string, number>;
  vendas_por_consultor?: Record<string, number>;
  por_faixa?: Record<string, number>;
  sem_faixa?: number;
  por_segmento?: Record<string, number>;
  cobertura_vsm?: Array<{ uf: string; mapeadas?: number; formulario?: number }>;
  serie_mensal?: Array<{ mes: string; leads?: number; creds?: number }>;
};

export type Diferenca = { painel: string; chave: string; dela: number; nossa: number };

export type Conferencia = {
  em: string;
  /** Total de empresas dos dois lados (nulo quando a conferência falhou). */
  total: { dela: number; nossa: number } | null;
  diferencas: Diferenca[];
  /** Série de leads dela (mês → leads): o site troca a contagem por um volume digitado à mão. */
  leadsPorMes: Record<string, number> | null;
  erro?: string;
};

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** Pares (dela, nossa) por chave; chave só de um lado vale zero do outro. Só os diferentes. */
function porChave(painel: string, dela: Record<string, unknown> | undefined, nossa: Record<string, number>): Diferenca[] {
  const d = dela ?? {};
  const chaves = [...new Set([...Object.keys(d), ...Object.keys(nossa)])];
  return chaves.flatMap((chave) => {
    const a = num(d[chave]);
    const b = num(nossa[chave]);
    return a === b ? [] : [{ painel, chave, dela: a, nossa: b }];
  });
}

const ROTULOS_DE_SEGMENTO = new Set<string>(Object.values(SEGMENTOS));

/** Só os 5 status do site (vazio e status antigos dela não têm par aqui). */
const soStatusDoSite = (o: Record<string, number> | undefined) => Object.fromEntries(STATUS_SITE.map((st) => [st, o?.[st] ?? 0]));

/** Segmento de texto livre dela vira "—", como fica no cartão (o espelho só reconhece os rótulos da lista). */
function segmentosDela(o: Record<string, unknown> | undefined): Record<string, number> {
  const r: Record<string, number> = {};
  for (const [k, v] of Object.entries(o ?? {})) {
    const chave = ROTULOS_DE_SEGMENTO.has(k.trim()) ? k.trim() : '—';
    r[chave] = (r[chave] ?? 0) + num(v);
  }
  return r;
}

const um = (painel: string, chave: string, dela: unknown, nossa: number): Diferenca[] =>
  num(dela) === nossa ? [] : [{ painel, chave, dela: num(dela), nossa }];

export function compararDashboard(dela: DashboardDela, nossa: RespostaDashboard): Diferenca[] {
  const cobertura = (campo: 'mapeadas' | 'formulario') => [
    Object.fromEntries((dela.cobertura_vsm ?? []).map((c) => [c.uf, c[campo]])),
    Object.fromEntries(nossa.cobertura.map((c) => [c.uf, c[campo]])),
  ] as const;
  const [mapDela, mapNossa] = cobertura('mapeadas');
  const [formDela, formNossa] = cobertura('formulario');
  return [
    ...um('Total', 'total', dela.total, nossa.total),
    ...porChave('Origem', { VSM: dela.origem_vsm, FORMULARIO: dela.origem_formulario, OUTROS: dela.origem_outros }, nossa.origem),
    ...porChave(
      'Pendência Vivensis',
      {
        FALTA_TREINAR: dela.pend_treinar,
        FALTA_CONTRATO: dela.pend_contrato,
        FALTA_TREINAR_CONTRATO: dela.pend_treinar_contrato,
        SEM_PENDENCIA: dela.sem_pendencia,
        NAO_CADASTRADO_VIVENSIS: dela.pend_nao_cadastrado,
        SEM_CLASSIFICACAO: dela.pend_sem_classificacao,
      },
      nossa.pendencia,
    ),
    ...porChave(
      'Status VSM',
      {
        APROVADO: dela.vsm_aprovado,
        REPROVADO: dela.vsm_reprovado,
        IMPOSSIBILITADO: dela.vsm_impossibilitado,
        PENDENTE: dela.vsm_pendente,
        NAO_CADASTRADO: dela.vsm_nao_cadastrado,
      },
      nossa.statusVsm,
    ),
    ...porChave('Por status', soStatusDoSite(dela.por_status), soStatusDoSite(nossa.porStatus)),
    ...porChave('Por UF', dela.por_uf, nossa.porUf),
    ...porChave('Venda por UF', dela.vendas_por_uf, nossa.vendasPorUf),
    ...porChave('Venda por consultor', dela.vendas_por_consultor, nossa.vendasPorConsultor),
    ...porChave('Por faixa', dela.por_faixa, Object.fromEntries(nossa.porFaixa)),
    ...um('Por faixa', 'Sem faixa', dela.sem_faixa, nossa.semFaixa),
    ...porChave('Por segmento', segmentosDela(dela.por_segmento), Object.fromEntries(nossa.porSegmento)),
    ...porChave('Cobertura VSM', mapDela, mapNossa),
    ...porChave('Cobertura VSM (formulário)', formDela, formNossa),
    ...porChave(
      'Credenciamentos por mês',
      Object.fromEntries((dela.serie_mensal ?? []).map((m) => [m.mes, m.creds])),
      Object.fromEntries(nossa.serieMensal.map((m) => [m.mes, m.creds])),
    ),
  ];
}

/** Mês → leads da série dela; nada → nulo (o Dashboard conta os leads dos cartões). */
export function leadsDoSite(dela: DashboardDela): Record<string, number> | null {
  const serie = dela.serie_mensal ?? [];
  return serie.length ? Object.fromEntries(serie.map((m) => [m.mes, num(m.leads)])) : null;
}
