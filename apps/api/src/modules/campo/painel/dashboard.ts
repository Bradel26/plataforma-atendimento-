/**
 * Dashboard do Campo Starlink no formato do site de prospecção (Fase 3 do
 * spec 2026-12-09) — puro, sem banco. Os 14 painéis do site dela saem daqui,
 * com as mesmas fórmulas; o web só desenha.
 *
 * Diferença deliberada: no site, o chip "Status Vivensis" filtra pelo texto
 * exato e o cartão conta por classe (trecho); aqui chip e cartão usam a mesma
 * classe, para o número do cartão sempre bater com a lista do drill.
 */
import { FAIXAS_POTENCIAL } from '../../esteira/starlink';
import {
  classeOrigem,
  classePendencia,
  classeStatusVsm,
  EQUIPE_VENDAS,
  STATUS_SITE,
  UFS_SITE,
  UNIVERSO_VSM,
  type ClasseOrigem,
  type ClassePendencia,
  type ClasseStatusVsm,
} from './classes';

/** Um cartão Starlink no formato que os painéis leem (textos do site dela). */
export type LinhaPainel = {
  id: string;
  nome: string;
  uf: string | null;
  cidade: string | null;
  microrregiao: string | null;
  status: string | null;
  pendenciaVsm: string | null;
  statusVsm: string | null;
  /** origem_contato dela (texto bruto). */
  origem: string | null;
  /** Nome do responsável no site dela. */
  responsavel: string | null;
  /** Rótulos (ex.: "Telecom / Provedor (ISP)", "20+ vendas/mês"). */
  segmento: string | null;
  faixa: string | null;
  vendasVsm: number | null;
  dataLead: Date | null;
  criadoEm: Date;
  dataCred: Date | null;
  idVsm: string | null;
  jaVendeu: boolean | null;
  telefone: string | null;
  canal: string | null;
  situacaoCadastro: string | null;
  trabalhaTelecom: boolean | null;
  jaStarlink: boolean | null;
  /** Cartão espelhado do site dela (decide se a série de leads dela vale para a tela). */
  espelhado?: boolean;
};

export type ChipsDashboard = {
  origem?: ClasseOrigem[];
  pendencia?: ClassePendencia[];
  statusVsm?: ClasseStatusVsm[];
  status?: string[];
  responsavel?: string[];
};

export type MesDaSerie = { mes: string; leads: number; creds: number; pct: number | null };

export type RespostaDashboard = {
  total: number;
  origem: Record<ClasseOrigem, number>;
  pendencia: Record<ClassePendencia, number>;
  statusVsm: Record<ClasseStatusVsm, number>;
  porStatus: Record<string, number>;
  vendasPorUf: Record<string, number>;
  vendasPorConsultor: Record<string, number>;
  porUf: Record<string, number>;
  cobertura: Array<{ uf: string; mapeadas: number; universo: number; pct: number; totalUf: number; outras: number; formulario: number }>;
  mapeadasTotal: number;
  universoTotal: number;
  porFaixa: Array<[string, number]>;
  semFaixa: number;
  porSegmento: Array<[string, number]>;
  serieMensal: MesDaSerie[];
  conversaoGeral: number | null;
};

const contem = <T>(lista: T[] | undefined, v: T) => !lista?.length || lista.includes(v);

/** Chips do Dashboard: OU dentro do grupo, E entre os grupos. */
export function filtrarPorChips(linhas: LinhaPainel[], chips: ChipsDashboard): LinhaPainel[] {
  return linhas.filter(
    (l) =>
      contem(chips.origem, classeOrigem(l.origem)) &&
      contem(chips.pendencia, classePendencia(l.pendenciaVsm)) &&
      contem(chips.statusVsm, classeStatusVsm(l.statusVsm)) &&
      contem(chips.status, (l.status ?? '').trim()) &&
      contem(chips.responsavel, (l.responsavel ?? '').trim()),
  );
}

const zerado = <K extends string>(chaves: readonly K[]) => Object.fromEntries(chaves.map((k) => [k, 0])) as Record<K, number>;
const somar = (o: Record<string, number>, k: string, n = 1) => {
  o[k] = (o[k] ?? 0) + n;
};
const umaCasa = (n: number) => Math.round(n * 10) / 10;

/** 'AAAA-MM' da data (UTC: as datas do site são dias sem hora). */
const mesDe = (d: Date) => d.toISOString().slice(0, 7);

function mesSeguinte(mes: string): string {
  const [a, m] = mes.split('-').map(Number) as [number, number];
  return m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, '0')}`;
}

/**
 * Série dos últimos 12 meses: leads pelo mês do lead (senão da criação),
 * credenciamentos pelo mês do credenciamento com ID VSM. `leadsPorMes` (o
 * volume manual do site dela) substitui os leads quando vem.
 */
function serieMensal(linhas: LinhaPainel[], hoje: Date, leadsPorMes?: Record<string, number> | null): MesDaSerie[] {
  const leads: Record<string, number> = {};
  const creds: Record<string, number> = {};
  for (const l of linhas) {
    somar(leads, mesDe(l.dataLead ?? l.criadoEm));
    if (l.dataCred && l.idVsm?.trim()) somar(creds, mesDe(l.dataCred));
  }
  const fonteLeads = leadsPorMes && Object.keys(leadsPorMes).length ? leadsPorMes : leads;
  const meses = [...Object.keys(fonteLeads), ...Object.keys(creds)].sort();
  if (!meses.length) return [];
  const ultimo = [meses.at(-1)!, mesDe(hoje)].sort().at(-1)!;
  const serie: MesDaSerie[] = [];
  for (let mes = meses[0]!; mes <= ultimo; mes = mesSeguinte(mes)) {
    const nLeads = fonteLeads[mes] ?? 0;
    const nCreds = creds[mes] ?? 0;
    serie.push({ mes, leads: nLeads, creds: nCreds, pct: nLeads ? Math.round((nCreds / nLeads) * 100) : null });
  }
  return serie.slice(-12);
}

export function calcularDashboard(linhas: LinhaPainel[], hoje: Date, leadsPorMes?: Record<string, number> | null): RespostaDashboard {
  const origem = zerado<ClasseOrigem>(['VSM', 'FORMULARIO', 'OUTROS']);
  const pendencia = zerado<ClassePendencia>([
    'SEM_PENDENCIA',
    'FALTA_CONTRATO',
    'FALTA_TREINAR',
    'FALTA_TREINAR_CONTRATO',
    'NAO_CADASTRADO_VIVENSIS',
    'SEM_CLASSIFICACAO',
  ]);
  const statusVsm = zerado<ClasseStatusVsm>(['APROVADO', 'REPROVADO', 'IMPOSSIBILITADO', 'PENDENTE', 'NAO_CADASTRADO']);
  const porStatus = zerado<string>(STATUS_SITE);
  const vendasPorUf: Record<string, number> = {};
  const vendasPorConsultor = zerado<string>(EQUIPE_VENDAS);
  const porUf: Record<string, number> = {};
  const faixas = Object.values(FAIXAS_POTENCIAL);
  const porFaixa = zerado<string>(faixas);
  let semFaixa = 0;
  const porSegmento: Record<string, number> = {};
  const cobertura = Object.fromEntries(UFS_SITE.map((uf) => [uf, { mapeadas: 0, totalUf: 0, formulario: 0 }]));

  for (const l of linhas) {
    const o = classeOrigem(l.origem);
    origem[o] += 1;
    pendencia[classePendencia(l.pendenciaVsm)] += 1;
    statusVsm[classeStatusVsm(l.statusVsm)] += 1;
    const status = (l.status ?? '').trim();
    if (status in porStatus) porStatus[status]! += 1;
    const uf = (l.uf ?? '').trim().toUpperCase();
    if (uf) somar(porUf, uf);
    const vendas = l.vendasVsm ?? 0;
    if (vendas > 0) {
      if (uf) somar(vendasPorUf, uf, vendas);
      const consultor = (l.responsavel ?? '').trim();
      if (consultor in vendasPorConsultor) vendasPorConsultor[consultor]! += vendas;
    }
    const faixa = (l.faixa ?? '').trim();
    if (faixa in porFaixa) porFaixa[faixa]! += 1;
    else semFaixa += 1;
    somar(porSegmento, l.segmento?.trim() || '—');
    const c = cobertura[uf];
    if (c) {
      c.totalUf += 1;
      if (o === 'VSM') c.mapeadas += 1;
      if (o === 'FORMULARIO') c.formulario += 1;
    }
  }

  const serie = serieMensal(linhas, hoje, leadsPorMes);
  const somaLeads = serie.reduce((a, m) => a + m.leads, 0);
  const somaCreds = serie.reduce((a, m) => a + m.creds, 0);

  return {
    total: linhas.length,
    origem,
    pendencia,
    statusVsm,
    porStatus,
    vendasPorUf,
    vendasPorConsultor,
    porUf,
    cobertura: UFS_SITE.map((uf) => {
      const c = cobertura[uf]!;
      const universo = UNIVERSO_VSM[uf] ?? 0;
      return {
        uf,
        mapeadas: c.mapeadas,
        universo,
        pct: universo ? umaCasa((c.mapeadas / universo) * 100) : 0,
        totalUf: c.totalUf,
        outras: c.totalUf - c.mapeadas,
        formulario: c.formulario,
      };
    }),
    mapeadasTotal: UFS_SITE.reduce((a, uf) => a + cobertura[uf]!.mapeadas, 0),
    universoTotal: Object.values(UNIVERSO_VSM).reduce((a, b) => a + b, 0),
    porFaixa: faixas.map((f) => [f, porFaixa[f]!]),
    semFaixa,
    porSegmento: Object.entries(porSegmento).sort((a, b) => b[1] - a[1]),
    serieMensal: serie,
    conversaoGeral: somaLeads ? Math.round((somaCreds / somaLeads) * 100) : null,
  };
}
