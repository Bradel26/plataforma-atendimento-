/**
 * Regras puras da aba Dashboard do Campo Starlink (os 14 painéis do site de
 * prospecção). Os números vêm prontos de `GET /campo/dashboard`; aqui só
 * chips → query, barras, acumulados e cores.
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

export type ChipsDashboard = {
  origem?: string[];
  pendencia?: string[];
  statusVsm?: string[];
  status?: string[];
  responsavel?: string[];
};
export type GrupoDeChips = keyof ChipsDashboard;

export type MesDaSerie = { mes: string; leads: number; creds: number; pct: number | null };

/** `GET /campo/dashboard`. */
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

export type EmpresaDoCartao = {
  id: string;
  nome: string;
  cidade: string | null;
  uf: string | null;
  status: string | null;
  responsavel: string | null;
  telefone: string | null;
};

/** Conferência da última rodada do espelho (`GET /campo/espelho`, só gestão). */
export type Conferencia = {
  em: string;
  total: { dela: number; nossa: number } | null;
  diferencas: Array<{ painel: string; chave: string; dela: number; nossa: number }>;
  leadsPorMes: Record<string, number> | null;
  erro?: string;
};

// ---------------------------------------------------------------------------
// Cores e rótulos do site
// ---------------------------------------------------------------------------

export const COR = {
  azul: '#2f6fd0',
  amarelo: '#e8b800',
  laranja: '#e8811f',
  verde: '#2e9e5b',
  vermelho: '#cc3a26',
  cinza: '#9a948a',
  roxo: '#7c5cc4',
} as const;

export const COR_DO_STATUS: Record<string, string> = {
  'Aguardando contato': COR.amarelo,
  'Em atendimento': COR.azul,
  'Pronto para venda': COR.verde,
  'Não interessado': COR.vermelho,
  'Sem retorno': COR.laranja,
};

/** Cor por faixa de potencial (escala quente, do menor para o maior), como no site. */
export const COR_DA_FAIXA: Record<string, string> = {
  '10+ vendas/mês': '#a9c7e8',
  '20+ vendas/mês': '#8fb4e0',
  '30+ vendas/mês': '#6f9ad8',
  '40+ vendas/mês': '#5b8fd0',
  '50+ vendas/mês': '#e8c84a',
  '60+ vendas/mês': '#e8b800',
  '70+ vendas/mês': '#e89a1f',
  '80+ vendas/mês': '#e8811f',
  '90+ vendas/mês': '#db5a24',
  '100+ vendas/mês': '#cc3a26',
};

/** Os chips de cada grupo, na ordem e com as cores do site. */
export const CHIPS: ReadonlyArray<{ grupo: GrupoDeChips; titulo: string; opcoes: ReadonlyArray<{ valor: string; rotulo: string; cor?: string }> }> = [
  {
    grupo: 'origem',
    titulo: 'Origem',
    opcoes: [
      { valor: 'VSM', rotulo: 'VSM', cor: COR.azul },
      { valor: 'FORMULARIO', rotulo: 'Formulário', cor: COR.roxo },
      { valor: 'OUTROS', rotulo: 'Outros', cor: COR.cinza },
    ],
  },
  {
    grupo: 'pendencia',
    titulo: 'Status Vivensis',
    opcoes: [
      { valor: 'FALTA_TREINAR', rotulo: 'Falta treinar', cor: COR.azul },
      { valor: 'FALTA_CONTRATO', rotulo: 'Falta assinar contrato', cor: COR.laranja },
      { valor: 'FALTA_TREINAR_CONTRATO', rotulo: 'Falta treinar e assinar contrato', cor: COR.vermelho },
      { valor: 'SEM_PENDENCIA', rotulo: 'Sem pendência', cor: COR.verde },
      { valor: 'NAO_CADASTRADO_VIVENSIS', rotulo: 'Não cadastrado Vivensis', cor: COR.cinza },
      { valor: 'SEM_CLASSIFICACAO', rotulo: 'Sem classificação', cor: COR.amarelo },
    ],
  },
  {
    grupo: 'statusVsm',
    titulo: 'Status VSM',
    opcoes: [
      { valor: 'APROVADO', rotulo: 'Aprovado', cor: COR.verde },
      { valor: 'REPROVADO', rotulo: 'Reprovado', cor: COR.vermelho },
      { valor: 'IMPOSSIBILITADO', rotulo: 'Impossibilitado', cor: COR.laranja },
      { valor: 'PENDENTE', rotulo: 'Pendente', cor: COR.amarelo },
      { valor: 'NAO_CADASTRADO', rotulo: 'Não cadastrado ainda', cor: COR.cinza },
    ],
  },
  {
    grupo: 'status',
    titulo: 'Status comercial',
    opcoes: Object.entries(COR_DO_STATUS).map(([valor, cor]) => ({ valor, rotulo: valor, cor })),
  },
  {
    grupo: 'responsavel',
    titulo: 'Consultor',
    opcoes: ['Leandro', 'Ronaldo', 'Luis Carlos', 'Mateus', 'Sunamita', 'Elionay', 'Alessandra', 'Marcio Daniel'].map((n) => ({ valor: n, rotulo: n })),
  },
];

// ---------------------------------------------------------------------------
// Regras
// ---------------------------------------------------------------------------

/** Chips → query de `/campo/dashboard` (um parâmetro por grupo, valores em CSV). */
export function queryDosChips(chips: ChipsDashboard): string {
  const q = new URLSearchParams();
  for (const [grupo, valores] of Object.entries(chips) as Array<[GrupoDeChips, string[] | undefined]>) {
    if (valores?.length) q.set(grupo, valores.join(','));
  }
  return q.toString();
}

/**
 * Barras horizontais: largura (0–100) relativa ao maior valor. Os rótulos de
 * `foraDaEscala` (ex.: "Sem classificação", gigante) não entram no máximo e
 * saturam em 100%.
 */
export function barras(pares: ReadonlyArray<[string, number]>, foraDaEscala: readonly string[] = []): Array<{ rotulo: string; n: number; largura: number }> {
  const base = pares.filter(([r]) => !foraDaEscala.includes(r));
  const max = Math.max(1, ...(base.length ? base : pares).map(([, n]) => n));
  return pares.map(([rotulo, n]) => ({ rotulo, n, largura: n > 0 ? Math.min(100, Math.round((n / max) * 100)) : 0 }));
}

export type PontoAcumulado = { mes: string; leads: number; creds: number; leadsMes: number; credsMes: number; pct: number | null };

/** Acumulados de leads e credenciamentos + conversão do mês (inteira; nula sem leads no mês). */
export function acumulado(serie: readonly MesDaSerie[]): PontoAcumulado[] {
  let leads = 0;
  let creds = 0;
  return serie.map((m) => {
    leads += m.leads;
    creds += m.creds;
    return { mes: m.mes, leads, creds, leadsMes: m.leads, credsMes: m.creds, pct: m.leads > 0 ? Math.round((m.creds / m.leads) * 100) : null };
  });
}

/** Índices contínuos com valor (um nulo quebra a linha). */
export function trechos(valores: ReadonlyArray<number | null>): number[][] {
  const r: number[][] = [];
  let atual: number[] = [];
  valores.forEach((v, i) => {
    if (v === null) {
      if (atual.length) r.push(atual);
      atual = [];
    } else atual.push(i);
  });
  if (atual.length) r.push(atual);
  return r;
}

/** Cor da cobertura VSM: ≥80% verde, ≥40% amarelo, senão laranja. */
export function corDaCobertura(pct: number): string {
  return pct >= 80 ? COR.verde : pct >= 40 ? COR.amarelo : COR.laranja;
}

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

/** "2026-04" → "abr/26". */
export function rotuloDoMes(ym: string): string {
  const [a, m] = ym.split('-');
  return `${MESES[(Number(m) || 1) - 1]}/${(a ?? '').slice(2)}`;
}
