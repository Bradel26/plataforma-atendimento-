/**
 * Mapa do Campo Starlink: agrupa os parceiros por `UF|microrregião` (PA, TO,
 * MA e GO — a geometria vem do site de prospecção) para o calor, e põe uma
 * bolinha por parceiro no ponto do MUNICÍPIO do cadastro (no mapa geral e no
 * desenho do estado). Parceiros da mesma cidade ganham `ordem` 0, 1, 2…: a tela
 * os espalha em volta do ponto, em pixels, para não ficarem um em cima do outro.
 * Função pura: a consulta e a carteira ficam em `mapa.service.ts`.
 */
import { classeOrigem, classePendencia, corDoStatus, type ClasseOrigem, type ClassePendencia } from '../painel/classes';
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

/** O que a tela no formato do site dela usa (textos dela, como o espelho grava). */
type CamposDoSite = {
  /** Status comercial dela. */
  status: string | null;
  canal: string | null;
  responsavelSite: string | null;
  telefone: string | null;
  jaStarlink: boolean | null;
  /** Rótulo da faixa de potencial. */
  faixa: string | null;
  /** Busca da lista (manual 3.4): CNPJ, código REV e os outros nomes (fantasia, responsável na empresa). */
  cnpj: string | null;
  codigoRev: string | null;
  outrosNomes: string[];
};

export type PontoMapa = {
  id: string;
  nome: string;
  uf: string | null;
  cidade: string | null;
  etapa: string;
  responsavel?: string | null;
} & Partial<CamposDeFiltro> &
  Partial<CamposDoSite> & { pendenciaSite?: string | null; origemSite?: string | null };

/** `credenciados` = status "Pronto para venda" (o calor do site); `prontos` = etapa da Esteira. */
export type RegiaoMapa = { uf: string; microrregiao: string; total: number; prontos: number; credenciados: number };
export type MarcadorMapa = {
  id: string;
  nome: string;
  uf: string;
  cidade: string;
  microrregiao: string;
  etapa: string;
  responsavel: string | null;
  /** Ponto do município no mapa geral (centro da microrregião se o município não tem desenho). */
  x: number;
  y: number;
  /** Ponto do município no desenho do estado; `null` sem desenho próprio. */
  ex: number | null;
  ey: number | null;
  /** Posição do parceiro entre os da mesma cidade (0 = primeiro). */
  ordem: number;
  /** Cor do status no site (cinza sem status). */
  cor: string;
  pendenciaClasse: ClassePendencia;
  origemClasse: ClasseOrigem;
} & CamposDeFiltro &
  CamposDoSite;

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

type Municipio = { municipio: string; regiao: string; geral?: number[]; estado?: number[] };
const INDICE = geo.municipios as Record<string, Municipio>;

/**
 * Nomes atuais do IBGE (os que o CRM sugere) que a geometria do site de
 * prospecção traz com o nome antigo, ou nem traz (municípios mais novos: entram
 * na microrregião do IBGE, sem desenho próprio no detalhe do estado).
 */
const NOMES_ATUAIS: Record<string, Municipio> = {
  'PA|eldorado do carajas': INDICE['PA|eldorado dos carajas']!,
  'PA|santa izabel do para': INDICE['PA|santa isabel do para']!,
  'TO|tabocao': INDICE['TO|fortaleza do tabocao']!,
  'TO|sao valerio': INDICE['TO|sao valerio da natividade']!,
  'PA|mojui dos campos': { municipio: 'Mojuí dos Campos', regiao: 'Santarém' },
  'MA|ribeiraozinho do maranhao': { municipio: 'Ribeirãozinho do Maranhão', regiao: 'Imperatriz' },
};
const MUNICIPIOS = { ...INDICE, ...NOMES_ATUAIS };
const CENTROIDES: Record<string, number[]> = geo.centroides;

export function normalizarMunicipio(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

/**
 * Município do mapa (nome oficial, microrregião e ponto na visão geral). `null` quando
 * a cidade não está nos 4 estados do mapa: quem chama não inventa coordenada.
 */
export function localDoMunicipio(
  uf: string | null | undefined,
  cidade: string | null | undefined,
): { municipio: string; microrregiao: string; ponto: [number, number] | null } | null {
  const u = (uf ?? '').trim().toUpperCase();
  const c = normalizarMunicipio(cidade ?? '');
  if (!u || !c) return null;
  const achado = MUNICIPIOS[`${u}|${c}`];
  if (!achado) return null;
  const [x, y] = achado.geral ?? CENTROIDES[`${u}|${achado.regiao}`] ?? [];
  return { municipio: achado.municipio, microrregiao: achado.regiao, ponto: x !== undefined && y !== undefined ? [x, y] : null };
}

/** Municípios de uma microrregião do estado (nomes oficiais), para buscar por microrregião. */
export function municipiosDaMicrorregiao(uf: string, microrregiao: string): string[] {
  const u = uf.trim().toUpperCase();
  const alvo = normalizarMunicipio(microrregiao);
  const nomes = new Set<string>();
  for (const [k, m] of Object.entries(MUNICIPIOS)) {
    if (k.startsWith(`${u}|`) && normalizarMunicipio(m.regiao) === alvo) nomes.add(m.municipio);
  }
  return [...nomes].sort((p, q) => p.localeCompare(q, 'pt-BR'));
}

export function agregarMapa(pontos: PontoMapa[]): RespostaMapa {
  const regioes: Record<string, RegiaoMapa> = {};
  const marcadores: MarcadorMapa[] = [];
  let semLocalizacao = 0;
  const porCidade = new Map<string, number>();
  for (const p of pontos) {
    const uf = p.uf?.trim().toUpperCase();
    const achado = uf && p.cidade ? MUNICIPIOS[`${uf}|${normalizarMunicipio(p.cidade)}`] : undefined;
    const [cx, cy] = (achado && CENTROIDES[`${uf}|${achado.regiao}`]) || [];
    if (!uf || !achado || cx === undefined || cy === undefined) {
      semLocalizacao += 1;
      continue;
    }
    const chave = `${uf}|${achado.regiao}`;
    const r = (regioes[chave] ??= { uf, microrregiao: achado.regiao, total: 0, prontos: 0, credenciados: 0 });
    r.total += 1;
    if (p.etapa === 'SL_PRONTO_VENDA') r.prontos += 1;
    const status = p.status?.trim() || null;
    if (status === 'Pronto para venda') r.credenciados += 1;
    const chaveCidade = `${uf}|${achado.municipio}`;
    const ordem = porCidade.get(chaveCidade) ?? 0;
    porCidade.set(chaveCidade, ordem + 1);
    const [x, y] = achado.geral ?? [cx, cy];
    const [ex, ey] = achado.estado ?? [];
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
      status,
      cor: corDoStatus(status),
      pendenciaClasse: classePendencia(p.pendenciaSite),
      origemClasse: classeOrigem(p.origemSite),
      canal: p.canal ?? null,
      responsavelSite: p.responsavelSite ?? null,
      telefone: p.telefone ?? null,
      jaStarlink: p.jaStarlink ?? null,
      faixa: p.faixa ?? null,
      cnpj: p.cnpj ?? null,
      codigoRev: p.codigoRev ?? null,
      outrosNomes: p.outrosNomes ?? [],
      // Já vêm arredondados da geometria (2 casas).
      x: x!,
      y: y!,
      ex: ex ?? null,
      ey: ey ?? null,
      ordem,
    });
  }
  const max = Object.values(regioes).reduce((m, r) => Math.max(m, r.total), 0);
  return { regioes, marcadores, semLocalizacao, max };
}
