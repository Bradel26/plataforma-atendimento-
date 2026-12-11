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
  /** Status comercial dela (texto do site) e a cor dele. */
  status: string | null;
  cor: string;
  /** Classes do site (pendência Vivensis e origem do contato). */
  pendenciaClasse: PendenciaSite;
  origemClasse: OrigemSite;
  canal: string | null;
  /** Responsável com o nome do site dela. */
  responsavelSite: string | null;
  telefone: string | null;
  jaStarlink: boolean | null;
  /** Rótulo da faixa de potencial. */
  faixa: string | null;
  /** Para a busca da lista: CNPJ, código REV e outros nomes (fantasia, responsável na empresa). */
  cnpj?: string | null;
  codigoRev?: string | null;
  outrosNomes?: string[];
};
/** Status Vivensis do site de prospecção (lido de treinamento + contrato na API). */
export type PendenciaVsm = 'SEM_PENDENCIA' | 'FALTA_TREINAR' | 'FALTA_CONTRATO' | 'FALTA_TREINAR_CONTRATO' | 'SEM_CLASSIFICACAO';
/** Pendência Vivensis do site (classes do Dashboard dela). */
export type PendenciaSite = PendenciaVsm | 'NAO_CADASTRADO_VIVENSIS';
export type OrigemSite = 'VSM' | 'FORMULARIO' | 'OUTROS';
/** `credenciados` = status "Pronto para venda". */
export type RegiaoMapa = { uf: string; microrregiao: string; total: number; prontos: number; credenciados: number };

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

/** Status comercial dela, na ordem do site, com a cor da bolinha e da legenda. */
export const STATUS_SITE = ['Aguardando contato', 'Em atendimento', 'Pronto para venda', 'Não interessado', 'Sem retorno'] as const;
export const LEGENDA_STATUS: ReadonlyArray<{ status: string; cor: string }> = [
  { status: 'Aguardando contato', cor: '#e8b800' },
  { status: 'Em atendimento', cor: '#2f6fd0' },
  { status: 'Pronto para venda', cor: '#2e9e5b' },
  { status: 'Não interessado', cor: '#cc3a26' },
  { status: 'Sem retorno', cor: '#e8811f' },
];
/** Sem status (cinza do site). */
export const COR_SEM_STATUS = '#9a948a';

/** Revendas mapeáveis no VSM por estado (universo da cobertura, como no site). */
export const UNIVERSO_VSM: Record<string, number> = { PA: 287, TO: 120, MA: 170, GO: 220 };
/** Equipe de prospecção do site (opções do filtro Responsável). */
export const RESPONSAVEIS_DO_MAPA = ['Leandro', 'Ronaldo', 'Luis Carlos', 'Mateus', 'Sunamita', 'Elionay', 'Alessandra', 'Marcio Daniel'] as const;
/** Canais (texto do site; Telecom e Varejo (mercantil) são valores antigos que ela manteve). */
export const CANAIS_DO_MAPA = ['Telecom', 'Varejo (mercantil)', 'Varejo (ex.: Fujioka, Gazin...)', 'Alaide', 'Bradel', 'Outro meio'] as const;

/** Opções dos filtros, com os nomes do site de prospecção. */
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
export const PENDENCIAS_DO_MAPA: ReadonlyArray<[PendenciaSite, string]> = [
  ['SEM_PENDENCIA', 'Sem pendência'],
  ['FALTA_TREINAR', 'Falta treinar'],
  ['FALTA_CONTRATO', 'Falta assinar contrato'],
  ['FALTA_TREINAR_CONTRATO', 'Falta treinar e assinar contrato'],
  ['NAO_CADASTRADO_VIVENSIS', 'Não cadastrado Vivensis'],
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

/** Os filtros do Mapa dela, na ordem da tela. */
export type FiltroMapa = {
  uf?: string;
  microrregiao?: string;
  segmento?: string;
  /** Status comercial (texto do site). */
  status?: string;
  potencial?: string;
  pendencia?: PendenciaSite;
  situacaoCadastro?: string;
  /** Já fez venda: 'nao' inclui quem não respondeu (como no site dela). */
  vendeu?: 'sim' | 'nao';
  /** Nome do site dela. */
  responsavel?: string;
  canal?: string;
  /** Atalhos (caixas): só "Pronto para venda"; só aguardando contato ou em atendimento; internet/telecom. */
  soProntos?: boolean;
  soPotenciais?: boolean;
  soTelecom?: boolean;
  /** Como a busca do site (manual 3.4): nomes ignorando espaços, cidade, CNPJ, código REV, telefone. */
  busca?: string;
};

const semAcento = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
const POTENCIAIS = new Set(['Aguardando contato', 'Em atendimento']);
const soDigitos = (s: string) => s.replace(/\D/g, '');
/** Sem acento, espaço nem pontuação: "gtech" acha "G TECH" e "rev452" acha "REV-452". */
const compacto = (s: string) => semAcento(s).replace(/[^a-z0-9]/g, '');

function casaBusca(m: MarcadorMapa, busca: string): boolean {
  const texto = semAcento(busca);
  const junto = compacto(busca);
  const digitos = soDigitos(busca);
  const textos = [m.nome, m.cidade, m.codigoRev ?? '', ...(m.outrosNomes ?? [])];
  if (textos.some((t) => semAcento(t).includes(texto) || (junto.length > 0 && compacto(t).includes(junto)))) return true;
  if (digitos.length < 3) return false;
  return [m.telefone, m.cnpj, m.codigoRev].some((t) => !!t && soDigitos(t).includes(digitos));
}

export function filtrarMarcadores(marcadores: readonly MarcadorMapa[], f: FiltroMapa): MarcadorMapa[] {
  const busca = f.busca?.trim() ?? '';
  return marcadores.filter(
    (m) =>
      (!f.uf || m.uf === f.uf) &&
      (!f.microrregiao || m.microrregiao === f.microrregiao) &&
      (!f.segmento || m.segmento === f.segmento) &&
      (!f.status || m.status === f.status) &&
      (!f.potencial || m.potencial === f.potencial) &&
      (!f.pendencia || m.pendenciaClasse === f.pendencia) &&
      (!f.situacaoCadastro || m.situacaoCadastro === f.situacaoCadastro) &&
      (!f.vendeu || m.jaVendeu === (f.vendeu === 'sim')) &&
      (!f.responsavel || m.responsavelSite === f.responsavel) &&
      (!f.canal || m.canal === f.canal) &&
      (!f.soProntos || m.status === 'Pronto para venda') &&
      (!f.soPotenciais || POTENCIAIS.has(m.status ?? '')) &&
      (!f.soTelecom || m.trabalhaTelecom || m.jaStarlink === true) &&
      (!busca || casaBusca(m, busca)),
  );
}

/** Total e credenciados por `UF|microrregião` dos marcadores (já filtrados). */
export function agruparPorRegiao(marcadores: readonly MarcadorMapa[]): { regioes: Record<string, RegiaoMapa>; max: number } {
  const regioes: Record<string, RegiaoMapa> = {};
  for (const m of marcadores) {
    const r = (regioes[`${m.uf}|${m.microrregiao}`] ??= { uf: m.uf, microrregiao: m.microrregiao, total: 0, prontos: 0, credenciados: 0 });
    r.total += 1;
    if (m.etapa === 'SL_PRONTO_VENDA') r.prontos += 1;
    if (m.status === 'Pronto para venda') r.credenciados += 1;
  }
  return { regioes, max: Object.values(regioes).reduce((x, r) => Math.max(x, r.total), 0) };
}

/** Bloco "Formulários": parceiros de origem Formulário por UF, maior primeiro, com a fatia do total. */
export function formulariosPorEstado(marcadores: readonly MarcadorMapa[]): {
  total: number;
  estados: Array<{ uf: string; n: number; pct: number }>;
} {
  const porUf = new Map<string, number>();
  for (const m of marcadores) if (m.origemClasse === 'FORMULARIO') porUf.set(m.uf, (porUf.get(m.uf) ?? 0) + 1);
  const total = [...porUf.values()].reduce((a, b) => a + b, 0);
  const estados = [...porUf]
    .map(([uf, n]) => ({ uf, n, pct: (n / total) * 100 }))
    .sort((a, b) => b.n - a.n || a.uf.localeCompare(b.uf));
  return { total, estados };
}

// ---------------------------------------------------------------------------
// Apuração (painel ao lado do mapa, como no site)
// ---------------------------------------------------------------------------

export type MetricaApuracao = 'EMPRESAS' | 'CONTATADAS' | 'QUALIFICADAS' | 'VENDAS';
export const METRICAS_APURACAO: ReadonlyArray<{ chave: MetricaApuracao; rotulo: string; titulo: string; cor: string }> = [
  { chave: 'EMPRESAS', rotulo: 'Empresas', titulo: 'TOTAL DE EMPRESAS PROSPECTADAS', cor: '#2f6fd0' },
  { chave: 'CONTATADAS', rotulo: 'Contatadas', titulo: 'EMPRESAS CONTATADAS', cor: '#e8b800' },
  { chave: 'QUALIFICADAS', rotulo: 'Qualificadas', titulo: 'OPORTUNIDADES QUALIFICADAS', cor: '#e8811f' },
  { chave: 'VENDAS', rotulo: 'Vendas', titulo: 'VENDAS REALIZADAS', cor: '#2e9e5b' },
];

export type EstadoApuracao = { uf: string; valor: number; vsm: number; universo: number; pct: number; outras: number };
export type Apuracao = {
  total: number;
  totalVsm: number;
  universoTotal: number;
  /** Empresas: % do universo VSM; demais: % das empresas da seleção. */
  pctGeral: number;
  /** Empresas da seleção (base das outras métricas). */
  base: number;
  estados: EstadoApuracao[];
};

const umaCasa = (n: number) => Math.round(n * 10) / 10;

/** Vale para a métrica? Pelo NOME do status, como no site (a cor é só visual). */
function vale(m: MarcadorMapa, metrica: MetricaApuracao): boolean {
  const st = (m.status ?? '').trim();
  if (metrica === 'CONTATADAS') return st !== '' && st !== 'Aguardando contato';
  if (metrica === 'QUALIFICADAS') return st === 'Em atendimento' || st === 'Pronto para venda';
  if (metrica === 'VENDAS') return m.jaVendeu;
  return true;
}

/**
 * Apuração dos marcadores já filtrados, por estado (PA, TO, MA, GO). Empresas:
 * o % do estado é a cobertura do universo VSM (só origem VSM); nas outras
 * métricas, a fatia do estado no total da métrica.
 */
export function apuracao(marcadores: readonly MarcadorMapa[], metrica: MetricaApuracao): Apuracao {
  const valor: Record<string, number> = {};
  const vsm: Record<string, number> = {};
  let total = 0;
  let totalVsm = 0;
  for (const m of marcadores) {
    if (!vale(m, metrica)) continue;
    total += 1;
    valor[m.uf] = (valor[m.uf] ?? 0) + 1;
    if (m.origemClasse === 'VSM') {
      totalVsm += 1;
      vsm[m.uf] = (vsm[m.uf] ?? 0) + 1;
    }
  }
  const universoTotal = UFS_DO_MAPA.reduce((s, uf) => s + (UNIVERSO_VSM[uf] ?? 0), 0);
  const estados = UFS_DO_MAPA.map((uf) => {
    const v = valor[uf] ?? 0;
    const nVsm = vsm[uf] ?? 0;
    const universo = UNIVERSO_VSM[uf] ?? 0;
    const pct = metrica === 'EMPRESAS' ? (universo ? umaCasa((nVsm / universo) * 100) : 0) : total ? umaCasa((v / total) * 100) : 0;
    return { uf, valor: v, vsm: nVsm, universo, pct, outras: v - nVsm };
  });
  const base = marcadores.length;
  const pctGeral =
    metrica === 'EMPRESAS' ? (universoTotal ? umaCasa((totalVsm / universoTotal) * 100) : 0) : base ? umaCasa((total / base) * 100) : 0;
  return { total, totalVsm, universoTotal, pctGeral, base, estados };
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

/** Aproximação máxima da roda do mouse (o site vai até 16×). */
export const ZOOM_MAXIMO = 16;

type Quadro = { x: number; y: number; w: number; h: number };

/**
 * Caixa do ⤢: envolve os pontos com 8% de margem, na proporção do quadro inicial
 * e sem passar do zoom máximo. Sem pontos, volta ao quadro inicial.
 */
export function caixaDosPontos(pontos: ReadonlyArray<readonly [number, number]>, inicial: Quadro): Quadro {
  if (!pontos.length) return inicial;
  const xs = pontos.map((p) => p[0]);
  const ys = pontos.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const proporcao = inicial.w / inicial.h;
  let w = Math.max(x1 - x0, inicial.w / ZOOM_MAXIMO) * 1.16;
  let h = Math.max(y1 - y0, inicial.h / ZOOM_MAXIMO) * 1.16;
  if (w / h > proporcao) h = w / proporcao;
  else w = h * proporcao;
  if (w > inicial.w) return inicial;
  return { x: (x0 + x1) / 2 - w / 2, y: (y0 + y1) / 2 - h / 2, w, h };
}
