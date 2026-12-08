/**
 * Mapa do Campo Starlink: agrupa os parceiros por `UF|microrregião` (PA, TO,
 * MA e GO — a geometria vem do site de prospecção) e posiciona uma bolinha por
 * parceiro em volta do centroide da microrregião, no SVG da visão geral.
 * Função pura: a consulta e a carteira ficam em `mapa.service.ts`.
 */
import geo from './geo-indice.json';

/** Status Vivensis do site de prospecção (baldes exclusivos), lido de treinamento + contrato. */
export type PendenciaVsm = 'SEM_PENDENCIA' | 'FALTA_TREINAR' | 'FALTA_CONTRATO' | 'FALTA_TREINAR_CONTRATO' | 'SEM_CLASSIFICACAO';

/** Campos Starlink que viram filtro na tela (origem do lead, faixa de potencial, pendência, já vendeu). */
type CamposDeFiltro = {
  origem: string | null;
  potencial: string | null;
  pendencia: PendenciaVsm;
  jaVendeu: boolean;
  segmento: string | null;
  situacaoCadastro: string | null;
  trabalhaTelecom: boolean;
};

export type PontoMapa = {
  id: string;
  nome: string;
  uf: string | null;
  cidade: string | null;
  etapa: string;
  responsavel?: string | null;
} & Partial<CamposDeFiltro>;

export type RegiaoMapa = { uf: string; microrregiao: string; total: number; prontos: number };
export type MarcadorMapa = {
  id: string;
  nome: string;
  uf: string;
  cidade: string;
  microrregiao: string;
  etapa: string;
  responsavel: string | null;
  x: number;
  y: number;
} & CamposDeFiltro;

/**
 * Como a importação gravou a pendência do site dela: falta treinar → treinamento
 * NÃO; falta contrato → contrato NÃO; sem pendência → os dois SIM. Não respondido
 * (NULL) nunca é tratado como NÃO.
 */
export function pendenciaVsm(treinamento: boolean | null, contrato: boolean | null): PendenciaVsm {
  if (treinamento === false && contrato === false) return 'FALTA_TREINAR_CONTRATO';
  if (treinamento === false) return 'FALTA_TREINAR';
  if (contrato === false) return 'FALTA_CONTRATO';
  if (treinamento === true && contrato === true) return 'SEM_PENDENCIA';
  return 'SEM_CLASSIFICACAO';
}
export type RespostaMapa = {
  regioes: Record<string, RegiaoMapa>;
  marcadores: MarcadorMapa[];
  /** Parceiros sem cidade/UF ou com cidade que não está nos 4 estados do mapa. */
  semLocalizacao: number;
  max: number;
};

const INDICE = geo.municipios as Record<string, { municipio: string; regiao: string }>;

/**
 * Nomes atuais do IBGE (os que o CRM sugere) que a geometria do site de
 * prospecção traz com o nome antigo, ou nem traz (municípios mais novos: entram
 * na microrregião do IBGE, sem desenho próprio no detalhe do estado).
 */
const NOMES_ATUAIS: Record<string, { municipio: string; regiao: string }> = {
  'PA|eldorado do carajas': INDICE['PA|eldorado dos carajas']!,
  'PA|santa izabel do para': INDICE['PA|santa isabel do para']!,
  'TO|tabocao': INDICE['TO|fortaleza do tabocao']!,
  'TO|sao valerio': INDICE['TO|sao valerio da natividade']!,
  'PA|mojui dos campos': { municipio: 'Mojuí dos Campos', regiao: 'Santarém' },
  'MA|ribeiraozinho do maranhao': { municipio: 'Ribeirãozinho do Maranhão', regiao: 'Imperatriz' },
};
const MUNICIPIOS = { ...INDICE, ...NOMES_ATUAIS };
const CENTROIDES: Record<string, number[]> = geo.centroides;
const ANGULO_DOURADO = 2.399963;

export function normalizarMunicipio(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

/** Espiral em volta do centroide: o k-ésimo parceiro da microrregião (igual ao site original). */
function espalhar(k: number): [number, number] {
  if (k === 0) return [0, 0];
  const r = 7 * Math.sqrt(k);
  return [r * Math.cos(k * ANGULO_DOURADO), r * Math.sin(k * ANGULO_DOURADO)];
}
const r1 = (x: number) => Math.round(x * 10) / 10;

export function agregarMapa(pontos: PontoMapa[]): RespostaMapa {
  const regioes: Record<string, RegiaoMapa> = {};
  const marcadores: MarcadorMapa[] = [];
  let semLocalizacao = 0;
  for (const p of pontos) {
    const uf = p.uf?.trim().toUpperCase();
    const achado = uf && p.cidade ? MUNICIPIOS[`${uf}|${normalizarMunicipio(p.cidade)}`] : undefined;
    const [cx, cy] = (achado && CENTROIDES[`${uf}|${achado.regiao}`]) || [];
    if (!uf || !achado || cx === undefined || cy === undefined) {
      semLocalizacao += 1;
      continue;
    }
    const chave = `${uf}|${achado.regiao}`;
    const r = (regioes[chave] ??= { uf, microrregiao: achado.regiao, total: 0, prontos: 0 });
    const [dx, dy] = espalhar(r.total);
    r.total += 1;
    if (p.etapa === 'SL_PRONTO_VENDA') r.prontos += 1;
    marcadores.push({
      id: p.id,
      nome: p.nome,
      uf,
      cidade: achado.municipio,
      microrregiao: achado.regiao,
      etapa: p.etapa,
      responsavel: p.responsavel ?? null,
      origem: p.origem ?? null,
      potencial: p.potencial ?? null,
      pendencia: p.pendencia ?? 'SEM_CLASSIFICACAO',
      jaVendeu: p.jaVendeu ?? false,
      segmento: p.segmento ?? null,
      situacaoCadastro: p.situacaoCadastro ?? null,
      trabalhaTelecom: p.trabalhaTelecom ?? false,
      x: r1(cx + dx),
      y: r1(cy + dy),
    });
  }
  const max = Object.values(regioes).reduce((m, r) => Math.max(m, r.total), 0);
  return { regioes, marcadores, semLocalizacao, max };
}
