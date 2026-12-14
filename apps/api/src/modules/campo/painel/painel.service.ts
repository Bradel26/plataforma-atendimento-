/**
 * Dados do Dashboard do Campo Starlink: como no site, os cartões da base inteira
 * (ou só os de quem pede — `whereDoCampo`) no formato `LinhaPainel`.
 */
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../../lib/prisma';
import { organizacaoAtual, usuarioAtual } from '../../../lib/tenant';
import { cacheDaEsteira } from '../../esteira/cachesDaEsteira';
import { whereDoCampo, type EscopoCampo } from '../../esteira/consultas.service';
import { whereDosFiltros } from '../../esteira/filtros';
import { FAIXAS_POTENCIAL, ORIGENS_LEAD, SEGMENTOS, SITUACOES_CADASTRO } from '../../esteira/starlink';
import type { ClienteSiteAntigo } from '../espelho/cliente';
import { compararDashboard, leadsDoSite, type Conferencia } from './conferencia';
import { STATUS_SITE } from './classes';
import { calcularDashboard, filtrarPorChips, type ChipsDashboard, type LinhaPainel, type RespostaDashboard } from './dashboard';

const SELECAO = {
  id: true,
  criadoEm: true,
  contato: { select: { nome: true, telefone: true, cidade: true, uf: true } },
  conta: { select: { nome: true, cidade: true, uf: true } },
  responsavel: { select: { nome: true } },
  espelhoVinculos: { select: { id: true }, take: 1 },
  starlink: {
    select: {
      statusComercial: true,
      pendenciaVsm: true,
      statusVsm: true,
      origemContato: true,
      origemLead: true,
      responsavelTexto: true,
      segmento: true,
      faixaPotencial: true,
      vendasVsm: true,
      dataLead: true,
      dataCred: true,
      idVsm: true,
      jaVendeu: true,
      canal: true,
      situacaoCadastro: true,
      trabalhaTelecom: true,
      jaStarlink: true,
      microrregiao: true,
    },
  },
} satisfies Prisma.CredenciamentoSelect;

type CartaoDb = Prisma.CredenciamentoGetPayload<{ select: typeof SELECAO }>;

function paraLinha(v: CartaoDb): LinhaPainel {
  const s = v.starlink;
  return {
    id: v.id,
    nome: v.conta?.nome ?? v.contato.nome,
    // Como no card: a do contato, senão a da conta.
    cidade: v.contato.cidade ?? v.conta?.cidade ?? null,
    uf: v.contato.uf ?? v.conta?.uf ?? null,
    microrregiao: s?.microrregiao ?? null,
    status: s?.statusComercial ?? null,
    pendenciaVsm: s?.pendenciaVsm ?? null,
    statusVsm: s?.statusVsm ?? null,
    // O texto do site, senão a origem gravada aqui (cartão da plataforma de origem VSM/Formulário não cai em Outros).
    origem: s?.origemContato ?? (s?.origemLead ? ORIGENS_LEAD[s.origemLead] : null),
    // O nome dela (o espelho grava sempre); sem ele, o responsável da plataforma.
    responsavel: s?.responsavelTexto ?? v.responsavel?.nome ?? null,
    segmento: s?.segmento ? SEGMENTOS[s.segmento] : null,
    faixa: s?.faixaPotencial ? FAIXAS_POTENCIAL[s.faixaPotencial] : null,
    vendasVsm: s?.vendasVsm ?? null,
    dataLead: s?.dataLead ?? null,
    criadoEm: v.criadoEm,
    dataCred: s?.dataCred ?? null,
    idVsm: s?.idVsm ?? null,
    jaVendeu: s?.jaVendeu ?? null,
    telefone: v.contato.telefone ?? null,
    canal: s?.canal ?? null,
    situacaoCadastro: s?.situacaoCadastro ? SITUACOES_CADASTRO[s.situacaoCadastro] : null,
    trabalhaTelecom: s?.trabalhaTelecom ?? null,
    jaStarlink: s?.jaStarlink ?? null,
    espelhado: (v.espelhoVinculos?.length ?? 0) > 0,
  };
}

/** Cartões Starlink da base inteira (como no site) ou só os de quem pede, no formato dos painéis. */
export async function linhasDoPainel(escopo: EscopoCampo = 'BASE'): Promise<LinhaPainel[]> {
  const where = await whereDoCampo('STARLINK', {}, new Date(), escopo);
  const cartoes = await prisma.credenciamento.findMany({ where, select: SELECAO });
  return cartoes.map(paraLinha);
}

/** Todos os cartões Starlink espelhados do site dela (a base que ela vê), sem recorte de carteira. */
export async function linhasEspelhadas(): Promise<LinhaPainel[]> {
  const where = { AND: [whereDosFiltros('STARLINK', {}, new Date()), { espelhoVinculos: { some: {} } }] };
  const cartoes = await prisma.credenciamento.findMany({ where, select: SELECAO });
  return cartoes.map(paraLinha);
}

/** Conferência da rodada: o `/api/dashboard` dela contra a nossa conta dos cartões espelhados. */
export async function conferirComOSite(cliente: Pick<ClienteSiteAntigo, 'dashboard'>): Promise<Conferencia> {
  const [dela, linhas] = await Promise.all([cliente.dashboard(), linhasEspelhadas()]);
  const nossa = calcularDashboard(linhas, new Date());
  return {
    em: new Date().toISOString(),
    total: { dela: typeof dela.total === 'number' ? dela.total : 0, nossa: nossa.total },
    diferencas: compararDashboard(dela, nossa),
    leadsPorMes: leadsDoSite(dela),
  };
}

// ---------------------------------------------------------------------------
// Query
// ---------------------------------------------------------------------------

const lista = <T extends z.ZodTypeAny>(item: T) =>
  z.preprocess((v) => {
    const itens = String(v ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return itens.length ? itens : undefined;
  }, z.array(item).max(20).optional());

const chipsSchema = z.object({
  origem: lista(z.enum(['VSM', 'FORMULARIO', 'OUTROS'])),
  pendencia: lista(
    z.enum(['SEM_PENDENCIA', 'FALTA_CONTRATO', 'FALTA_TREINAR', 'FALTA_TREINAR_CONTRATO', 'NAO_CADASTRADO_VIVENSIS', 'SEM_CLASSIFICACAO']),
  ),
  statusVsm: lista(z.enum(['APROVADO', 'REPROVADO', 'IMPOSSIBILITADO', 'PENDENTE', 'NAO_CADASTRADO'])),
  status: lista(z.enum(STATUS_SITE)),
  responsavel: lista(z.string().max(60)),
});

const definidos = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

/** Chips da query (CSV por grupo); código desconhecido → `ZodError` (400). */
export function parseChips(query: Record<string, unknown>): ChipsDashboard {
  const { origem, pendencia, statusVsm, status, responsavel } = query;
  return definidos(chipsSchema.parse({ origem, pendencia, statusVsm, status, responsavel }) as ChipsDashboard);
}

/** Cartão clicado nos painéis 1–4 (`grupo:valor`, ex. `pendencia:FALTA_TREINAR`). */
export function parseCartao(cartao: unknown): ChipsDashboard {
  const texto = String(cartao ?? '');
  const i = texto.indexOf(':');
  const grupo = texto.slice(0, i);
  if (i < 1 || !['origem', 'pendencia', 'statusVsm', 'status'].includes(grupo)) {
    throw new z.ZodError([{ code: 'custom', path: ['cartao'], message: 'Cartão inválido' }]);
  }
  return parseChips({ [grupo]: texto.slice(i + 1) });
}

// ---------------------------------------------------------------------------
// Respostas
// ---------------------------------------------------------------------------

const dashboardEmCache = cacheDaEsteira<RespostaDashboard>();

/**
 * Leads por mês do site dela, guardados pela última conferência: o site
 * substitui a série de leads por um volume digitado à mão, que só aparece no
 * `/api/dashboard` dela.
 */
async function leadsManuaisDoSite(): Promise<{ leads: Record<string, number>; espelhados: number } | null> {
  // A última conferência QUE TROUXE DADOS: uma que falhou (site fora do ar) não apaga a série.
  const recentes = await prisma.espelhoExecucao.findMany({
    where: { conferencia: { not: Prisma.DbNull } },
    orderBy: { iniciadaEm: 'desc' },
    take: 10,
    select: { conferencia: true },
  });
  for (const { conferencia } of recentes) {
    const c = conferencia as Partial<Conferencia> | null;
    if (c?.leadsPorMes && Object.keys(c.leadsPorMes).length && c.total) return { leads: c.leadsPorMes, espelhados: c.total.nossa };
  }
  return null;
}

const semChips = (chips: ChipsDashboard) => Object.values(chips).every((v) => !v?.length);

/** Dashboard da base inteira (ou só dos meus) com os chips; 1 minuto em cache (limpo nas gravações da Esteira). */
export function dashboardDoCampo(chips: ChipsDashboard, escopo: EscopoCampo = 'BASE'): Promise<RespostaDashboard> {
  const chave = `${organizacaoAtual()}:${usuarioAtual().id}:${escopo}:${JSON.stringify(chips)}`;
  return dashboardEmCache.obter(chave, async () => {
    const [linhas, doSite] = await Promise.all([linhasDoPainel(escopo), leadsManuaisDoSite()]);
    // A série dela é da base inteira, sem filtro: só vale para quem vê toda a base espelhada e sem chips.
    const baseInteira = !!doSite && semChips(chips) && linhas.filter((l) => l.espelhado).length >= doSite.espelhados;
    return calcularDashboard(filtrarPorChips(linhas, chips), new Date(), baseInteira ? doSite.leads : null);
  });
}

export type EmpresaDoCartao = Pick<LinhaPainel, 'id' | 'nome' | 'cidade' | 'uf' | 'status' | 'responsavel' | 'telefone'>;

/** Lista do drill: as empresas do cartão clicado, dentro dos chips em vigor. */
export async function empresasDoCartao(chips: ChipsDashboard, cartao: ChipsDashboard, escopo: EscopoCampo = 'BASE'): Promise<EmpresaDoCartao[]> {
  const linhas = filtrarPorChips(filtrarPorChips(await linhasDoPainel(escopo), chips), cartao);
  return linhas
    .map(({ id, nome, cidade, uf, status, responsavel, telefone }) => ({ id, nome, cidade, uf, status, responsavel, telefone }))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}
