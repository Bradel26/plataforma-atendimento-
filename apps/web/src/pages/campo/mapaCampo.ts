/**
 * Regras puras do Mapa do Campo Starlink (geometria e cálculo de calor iguais
 * aos do site de prospecção; a geometria fica em `/geo/*.json`).
 */
import type { VinculoResumo } from '../../lib/esteiraTypes';

export type MarcadorMapa = {
  id: string;
  nome: string;
  uf: string;
  cidade: string;
  microrregiao: string;
  etapa: string;
  responsavel: string | null;
  /** Ponto do município no mapa geral. */
  x: number;
  y: number;
  /** Ponto do município no desenho do estado (`null` sem desenho próprio). */
  ex: number | null;
  ey: number | null;
  /** Posição entre os parceiros da mesma cidade (0 = primeiro). */
  ordem: number;
  /** Origem do lead (`OrigemLeadStarlink`); FORMULARIO alimenta o bloco de formulários. */
  origem: string | null;
  /** Faixa de potencial (`FaixaPotencialStarlink`). */
  potencial: string | null;
  pendencia: PendenciaVsm;
  jaVendeu: boolean;
  /** Segmento (`SegmentoStarlink`) e situação do cadastro (`SituacaoCadastroStarlink`). */
  segmento: string | null;
  situacaoCadastro: string | null;
  trabalhaTelecom: boolean;
};
/** Status Vivensis do site de prospecção (lido de treinamento + contrato na API). */
export type PendenciaVsm = 'SEM_PENDENCIA' | 'FALTA_TREINAR' | 'FALTA_CONTRATO' | 'FALTA_TREINAR_CONTRATO' | 'SEM_CLASSIFICACAO';
export type RegiaoMapa = { uf: string; microrregiao: string; total: number; prontos: number };

/** `GET /api/campo/mapa`: parceiros Starlink por microrregião (PA/TO/MA/GO). */
export type RespostaMapa = {
  regioes: Record<string, RegiaoMapa>;
  marcadores: MarcadorMapa[];
  semLocalizacao: number;
  max: number;
};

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

/** Cores do site de prospecção (o pessoal já conhece): calor e status. */
export const CALOR = ['#f1f3f6', '#ffeda0', '#fed976', '#feb24c', '#fd8d3c', '#f03b20', '#bd0026'] as const;
export const CALOR_ESCURO_ZERO = '#222b38';
const COR = { amarelo: '#e8b800', azul: '#2f6fd0', roxo: '#7c5cc4', verde: '#2e9e5b', laranja: '#e8811f', vermelho: '#cc3a26', cinza: '#9aa0ac' };

/**
 * Grupos de etapa do mapa (cor da bolinha, legenda e filtro): as cores de
 * status do site de prospecção sobre as etapas da esteira Starlink.
 */
export const GRUPOS_DO_MAPA: ReadonlyArray<{ chave: string; rotulo: string; cor: string; etapas: readonly string[] }> = [
  { chave: 'aguardando', rotulo: 'Aguardando contato', cor: COR.amarelo, etapas: ['SL_AGUARDANDO'] },
  { chave: 'atendimento', rotulo: 'Em atendimento', cor: COR.azul, etapas: ['SL_EM_ATENDIMENTO'] },
  {
    chave: 'credenciamento',
    rotulo: 'Credenciamento até contrato',
    cor: COR.roxo,
    etapas: ['SL_CREDENCIAMENTO', 'SL_TREINAMENTO', 'SL_PARCEIRO', 'SL_CONTRATO'],
  },
  { chave: 'pronto', rotulo: 'Pronto p/ venda', cor: COR.verde, etapas: ['SL_PRONTO_VENDA'] },
  { chave: 'pendencia', rotulo: 'Pendência (MEI/CNAE)', cor: COR.laranja, etapas: ['SL_MEI', 'SL_ALT_CNAE'] },
  { chave: 'saida', rotulo: 'Saída (nurture/descartado)', cor: COR.vermelho, etapas: ['SL_NURTURE', 'SL_DESCARTADO'] },
];

const COR_POR_ETAPA = new Map(GRUPOS_DO_MAPA.flatMap((g) => g.etapas.map((e) => [e, g.cor] as const)));

/** Cor da bolinha pela etapa; desconhecida, cinza. */
export const corDaEtapa = (chave: string): string => COR_POR_ETAPA.get(chave) ?? COR.cinza;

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

/** Opções dos filtros, com os nomes do site de prospecção. */
export const ORIGENS_DO_MAPA: ReadonlyArray<[string, string]> = [
  ['VSM', 'VSM'],
  ['FORMULARIO', 'Formulário'],
  ['PROSPECCAO_ATIVA', 'Prospecção ativa'],
  ['INDICACAO', 'Indicação'],
  ['EVENTO', 'Evento'],
  ['INBOUND_SITE', 'Site (inbound)'],
];
export const POTENCIAIS_DO_MAPA: ReadonlyArray<[string, string]> = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100].map(
  (n) => [`MAIS_${n}`, `${n}+ vendas/mês`],
);
export const SEGMENTOS_DO_MAPA: ReadonlyArray<[string, string]> = [
  ['TELECOM_ISP', 'Telecom / Provedor (ISP)'],
  ['INFORMATICA_ELETRONICOS', 'Loja de informática / eletrônicos'],
  ['MATERIAL_CONSTRUCAO', 'Material de construção'],
  ['AGROPECUARIA', 'Agropecuária / Rural'],
  ['ENERGIA_SOLAR', 'Energia solar'],
  ['SEGURANCA_ELETRONICA', 'Segurança eletrônica'],
  ['ASSISTENCIA_TECNICA', 'Assistência técnica'],
  ['SUPERMERCADO_VAREJO', 'Supermercado / Varejo'],
  ['MOVEIS_ELETRO', 'Móveis e eletro'],
  ['OUTRO', 'Outro'],
];
export const SITUACOES_CADASTRO_DO_MAPA: ReadonlyArray<[string, string]> = [
  ['CHAVE_PIX', 'Chave PIX'],
  ['INAPTO_CNAE', 'Inapto CNAE'],
  ['CADASTRO_VSM', 'Cadastro VSM'],
  ['PRONTO', 'Pronto'],
  ['NAO_CADASTRADO', 'Não cadastrado ainda'],
  ['OUTRO', 'Outro'],
];
export const PENDENCIAS_DO_MAPA: ReadonlyArray<[PendenciaVsm, string]> = [
  ['SEM_PENDENCIA', 'Sem pendência'],
  ['FALTA_TREINAR', 'Falta treinar'],
  ['FALTA_CONTRATO', 'Falta assinar contrato'],
  ['FALTA_TREINAR_CONTRATO', 'Falta treinar e assinar contrato'],
  ['SEM_CLASSIFICACAO', 'Sem classificação'],
];

/** Municípios de uma microrregião, para filtrar a Lista por cidade. */
export function cidadesDaMicrorregiao(geo: Pick<GeoEstado, 'municipios'>, microrregiao: string): string[] {
  return geo.municipios.filter((m) => m.rg === microrregiao).map((m) => m.n);
}

/**
 * Centroide do path pela área (posição do rótulo quando a geometria não traz uma).
 * Região em várias partes (litoral com ilhas): cada `M…Z` é um anel; o centro é a
 * média dos centros de cada anel ponderada pela área.
 */
export function centroideDoPath(d: string): [number, number] {
  let area = 0;
  let sx = 0;
  let sy = 0;
  const todos: Array<[number, number]> = [];
  for (const trecho of d.split(/[Mm]/)) {
    const nums = (trecho.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
    const pts: Array<[number, number]> = [];
    for (let i = 0; i + 1 < nums.length; i += 2) pts.push([nums[i]!, nums[i + 1]!]);
    todos.push(...pts);
    let a = 0;
    let cx = 0;
    let cy = 0;
    for (let i = 0; i < pts.length; i++) {
      const [x0, y0] = pts[i]!;
      const [x1, y1] = pts[(i + 1) % pts.length]!;
      const cr = x0 * y1 - x1 * y0;
      a += cr;
      cx += (x0 + x1) * cr;
      cy += (y0 + y1) * cr;
    }
    // Soma com sinal: anel de sentido contrário (buraco) desconta.
    area += a / 2;
    sx += cx / 6;
    sy += cy / 6;
  }
  const n = todos.length;
  if (!n) return [0, 0];
  if (Math.abs(area) < 1e-9) return [todos.reduce((s, p) => s + p[0], 0) / n, todos.reduce((s, p) => s + p[1], 0) / n];
  return [sx / area, sy / area];
}

/**
 * O suficiente para abrir a gaveta do parceiro: ela usa só o id e o nome
 * até carregar o detalhe completo.
 */
export const resumoParaAbrir = (id: string, nome: string): VinculoResumo => ({ id, parceiro: { nome } }) as unknown as VinculoResumo;

// ---------------------------------------------------------------------------
// Filtros (no navegador: a consulta traz a carteira inteira uma vez)
// ---------------------------------------------------------------------------

export type FiltroMapa = {
  uf?: string;
  microrregiao?: string;
  grupo?: string;
  responsavel?: string;
  soProntos?: boolean;
  /** Início do funil: aguardando contato ou em atendimento. */
  soPotenciais?: boolean;
  busca?: string;
  origem?: string;
  potencial?: string;
  pendencia?: PendenciaVsm;
  /** Já fez venda: 'nao' inclui quem não respondeu (como no site dela). */
  vendeu?: 'sim' | 'nao';
  segmento?: string;
  situacaoCadastro?: string;
  /** Só quem trabalha com internet/telecom. */
  soTelecom?: boolean;
};

const semAcento = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
const POTENCIAIS = new Set(['SL_AGUARDANDO', 'SL_EM_ATENDIMENTO']);

export function filtrarMarcadores(marcadores: readonly MarcadorMapa[], f: FiltroMapa): MarcadorMapa[] {
  const etapasDoGrupo = f.grupo ? new Set(etapasDosGrupos([f.grupo])) : null;
  const busca = f.busca ? semAcento(f.busca) : '';
  return marcadores.filter(
    (m) =>
      (!f.uf || m.uf === f.uf) &&
      (!f.microrregiao || m.microrregiao === f.microrregiao) &&
      (!etapasDoGrupo || etapasDoGrupo.has(m.etapa)) &&
      (!f.responsavel || m.responsavel === f.responsavel) &&
      (!f.soProntos || m.etapa === 'SL_PRONTO_VENDA') &&
      (!f.soPotenciais || POTENCIAIS.has(m.etapa)) &&
      (!f.origem || m.origem === f.origem) &&
      (!f.potencial || m.potencial === f.potencial) &&
      (!f.pendencia || m.pendencia === f.pendencia) &&
      (!f.vendeu || m.jaVendeu === (f.vendeu === 'sim')) &&
      (!f.segmento || m.segmento === f.segmento) &&
      (!f.situacaoCadastro || m.situacaoCadastro === f.situacaoCadastro) &&
      (!f.soTelecom || m.trabalhaTelecom) &&
      (!busca || [m.nome, m.cidade, m.responsavel ?? ''].some((t) => semAcento(t).includes(busca))),
  );
}

/** Total e prontos por `UF|microrregião` dos marcadores (já filtrados). */
export function agruparPorRegiao(marcadores: readonly MarcadorMapa[]): { regioes: Record<string, RegiaoMapa>; max: number } {
  const regioes: Record<string, RegiaoMapa> = {};
  for (const m of marcadores) {
    const r = (regioes[`${m.uf}|${m.microrregiao}`] ??= { uf: m.uf, microrregiao: m.microrregiao, total: 0, prontos: 0 });
    r.total += 1;
    if (m.etapa === 'SL_PRONTO_VENDA') r.prontos += 1;
  }
  return { regioes, max: Object.values(regioes).reduce((x, r) => Math.max(x, r.total), 0) };
}

/** Bloco "Formulários": parceiros de origem Formulário por UF, maior primeiro, com a fatia do total. */
export function formulariosPorEstado(marcadores: readonly MarcadorMapa[]): {
  total: number;
  estados: Array<{ uf: string; n: number; pct: number }>;
} {
  const porUf = new Map<string, number>();
  for (const m of marcadores) if (m.origem === 'FORMULARIO') porUf.set(m.uf, (porUf.get(m.uf) ?? 0) + 1);
  const total = [...porUf.values()].reduce((a, b) => a + b, 0);
  const estados = [...porUf]
    .map(([uf, n]) => ({ uf, n, pct: (n / total) * 100 }))
    .sort((a, b) => b.n - a.n || a.uf.localeCompare(b.uf));
  return { total, estados };
}

/** Distância entre bolinhas vizinhas da mesma cidade, em pixels de tela (espiral de girassol). */
const PASSO_DA_ESPIRAL = 3.4;
const ANGULO_DOURADO = 2.399963;

/**
 * Onde desenhar a bolinha: no ponto do município do cadastro; parceiros da mesma
 * cidade em espiral em volta dele, com distância fixa em PIXELS (`px` = unidades
 * do desenho por pixel), para o cacho continuar justo na cidade em qualquer zoom.
 * No desenho do estado usa o ponto do estado; sem ele, `null` (não desenha).
 */
export function posicaoDaBolinha(m: MarcadorMapa, px: number, noEstado: boolean): [number, number] | null {
  const base = noEstado ? (m.ex !== null && m.ey !== null ? [m.ex, m.ey] : null) : [m.x, m.y];
  if (!base) return null;
  if (m.ordem === 0) return [base[0]!, base[1]!];
  const r = PASSO_DA_ESPIRAL * px * Math.sqrt(m.ordem);
  const a = m.ordem * ANGULO_DOURADO;
  return [base[0]! + r * Math.cos(a), base[1]! + r * Math.sin(a)];
}

/** Ordem de novo, por `UF|cidade`, só entre os marcadores visíveis (depois dos filtros). */
export function renumerarPorCidade(marcadores: readonly MarcadorMapa[]): MarcadorMapa[] {
  const contagem = new Map<string, number>();
  return marcadores.map((m) => {
    const chave = `${m.uf}|${m.cidade}`;
    const ordem = contagem.get(chave) ?? 0;
    contagem.set(chave, ordem + 1);
    return ordem === m.ordem ? m : { ...m, ordem };
  });
}
