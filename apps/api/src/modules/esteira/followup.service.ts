/**
 * Follow-up das esteiras (leitura): a Agenda agrupada por data da proxima acao e o
 * resumo de pendencias do menu. A regra de classificacao e pura (`followup.ts`);
 * aqui so a consulta, sempre pelo mesmo `whereDaConsulta` da Lista (carteira e
 * operacoes permitidas) — quem nao enxerga o vinculo nao o ve aqui.
 *
 * As escritas (registrar/excluir contato, reagendar) ficam em `vinculos.service.ts`.
 */
import type { Operacao, Prisma } from '@prisma/client';
import { cacheDaEsteira } from './cachesDaEsteira';
import { prisma } from '../../lib/prisma';
import { organizacaoAtual, usuarioAtual } from '../../lib/tenant';
import { acessoDoUsuarioAtual, resolverAcesso } from './acesso';
import type { VinculoLinha } from './colunas';
import { whereDaConsulta } from './consultas.service';
import type { FiltrosEsteira } from './filtros';
import { PENDENCIAS_VSM } from './starlink';
import { chaveDoVinculo, encerradoDoVinculo, selecaoDaEtapa } from './etapaDoVinculo';
import {
  classificarFollowUp,
  dataDoDia,
  diaCivil,
  diaDaData,
  maisAtrasadas,
  soValoresDaAgenda,
  VALORES_DA_AGENDA,
  type CartaoFollowUp,
  type GruposFollowUp,
  type ItemFollowUp,
} from './followup';
import { inclusao, montarLinha } from './vinculos.service';

export type LinhaFollowUp = VinculoLinha & { encerrado: boolean };

export type ContagemFollowUp = { vencidas: number; paraHoje: number; proximas: number; futuras: number; parados: number };

export type RespostaFollowUp = {
  hoje: string;
  /** Em acompanhamento no escopo (sem os filtros de tela): `baseTotal - encerrados`. */
  total: number;
  /** Universo no escopo (carteira e operacao), sem os filtros de tela. */
  baseTotal: number;
  encerrados: number;
  vencidas: Array<ItemFollowUp<LinhaFollowUp>>;
  paraHoje: Array<ItemFollowUp<LinhaFollowUp>>;
  proximas: Array<ItemFollowUp<LinhaFollowUp>>;
  futuras: Array<ItemFollowUp<LinhaFollowUp>>;
  parados: Array<ItemFollowUp<LinhaFollowUp>>;
  /** Do escopo inteiro, nao dos filtros: e o que o dashboard e o selo do menu mostram. */
  contagem: ContagemFollowUp;
};

const contagemDe = (g: GruposFollowUp<unknown>): ContagemFollowUp => ({
  vencidas: g.vencidas.length,
  paraHoje: g.paraHoje.length,
  proximas: g.proximas.length,
  futuras: g.futuras.length,
  parados: g.parados.length,
});

/** Encerrado = etapa do tipo SAIDA (desistencia, descredenciado, nurture, descartado). */
export async function linhasDoEscopo(
  operacao: Operacao,
  filtros: FiltrosEsteira,
  agora: Date,
  extra?: Prisma.CredenciamentoWhereInput,
  colunas?: readonly string[],
): Promise<LinhaFollowUp[]> {
  const escopo = await whereDaConsulta(operacao, filtros, agora);
  const vinculos = await prisma.credenciamento.findMany({ where: extra ? { AND: [escopo, extra] } : escopo, include: inclusao });
  return vinculos.map((v) => {
    const linha = montarLinha(v, agora, colunas);
    return { ...linha, encerrado: linha.etapa.tipo === 'SAIDA' };
  });
}

/** O que os contadores (selo, Dashboard) usam de cada card: datas, encerrado e responsavel. */
export type CartaoDoEscopo = CartaoFollowUp & { id: string; responsavel: { id: string; nome: string } | null };

const selecaoDoCartao = {
  id: true,
  proximaAcaoEm: true,
  ultimoContatoEm: true,
  responsavel: { select: { id: true, nome: true } },
  ...selecaoDaEtapa,
} satisfies Prisma.CredenciamentoSelect;

/**
 * Mesmo escopo e mesma classificacao de `linhasDoEscopo`, sem montar o card: so as
 * colunas que os contadores leem. Montar ~1.000 cards completos (funil, colunas,
 * etiquetas) custava segundos de CPU a cada abertura do Dashboard.
 */
export async function cartoesDoEscopo(operacao: Operacao, agora: Date, extra?: Prisma.CredenciamentoWhereInput): Promise<CartaoDoEscopo[]> {
  const escopo = await whereDaConsulta(operacao, {}, agora);
  const vinculos = await prisma.credenciamento.findMany({ where: extra ? { AND: [escopo, extra] } : escopo, select: selecaoDoCartao });
  return vinculos.map((v) => ({
    id: v.id,
    proximaAcaoEm: diaDaData(v.proximaAcaoEm),
    ultimoContatoEm: diaDaData(v.ultimoContatoEm),
    encerrado: encerradoDoVinculo(v),
    responsavel: v.responsavel,
  }));
}

const semFiltros = (f: FiltrosEsteira) => Object.values(f).every((v) => v === undefined || (Array.isArray(v) && v.length === 0));
const buscaNormalizada = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR').trim();
function correspondeBusca(l: LinhaFollowUp, busca: string): boolean {
  const termo = buscaNormalizada(busca);
  if (!termo) return true;
  const textos = [l.parceiro.nome, l.parceiro.cnpj, l.parceiro.cpf, l.parceiro.telefone, l.parceiro.cidade, l.parceiro.uf, l.responsavel?.nome, l.etapa.nome, ...Object.values(l.valores).map((v) => String(v ?? ''))];
  const compacto = termo.replace(/[\s-]/g, '');
  return textos.some((v) => buscaNormalizada(String(v ?? '')).includes(termo) || buscaNormalizada(String(v ?? '')).replace(/[\s-]/g, '').includes(compacto));
}

/**
 * As linhas do escopo que passam nos filtros da tela. Os filtros so estreitam o escopo
 * (`whereDaConsulta` = escopo E filtros), entao basta pedir os ids ao banco e separar
 * as linhas ja carregadas, em vez de montar a carteira inteira duas vezes.
 */
async function soAsDosFiltros(escopo: LinhaFollowUp[], operacao: Operacao, filtros: FiltrosEsteira, agora: Date): Promise<LinhaFollowUp[]> {
  const ids = await prisma.credenciamento.findMany({ where: await whereDaConsulta(operacao, filtros, agora), select: { id: true } });
  const passam = new Set(ids.map((v) => v.id));
  return escopo.filter((l) => passam.has(l.id));
}

/**
 * Agenda do follow-up de uma operacao. As listas obedecem aos filtros da tela;
 * `baseTotal`, `encerrados` e `contagem` ignoram os filtros (so o escopo), para o
 * dashboard bater com a Agenda sem filtros.
 *
 * Guardada por 1 minuto por usuario, operacao, dia e filtros: a Agenda monta a carteira
 * inteira (~1.000 cards) e e reaberta a cada troca de aba. Qualquer gravacao na esteira
 * limpa o cache (`cachesDaEsteira.ts`), entao quem registra um contato ve a Agenda certa.
 */
export function followUp(operacao: Operacao, filtros: FiltrosEsteira): Promise<RespostaFollowUp> {
  const chave = `${organizacaoAtual()}:${usuarioAtual().id}:${operacao}:${diaCivil(new Date())}:${JSON.stringify(filtros)}`;
  return agendaEmCache.obter(chave, () => calcularAgenda(operacao, filtros));
}

const agendaEmCache = cacheDaEsteira<RespostaFollowUp>();

async function calcularAgenda(operacao: Operacao, filtros: FiltrosEsteira): Promise<RespostaFollowUp> {
  const agora = new Date();
  const hoje = diaCivil(agora);
  // So as colunas que o cartao da Agenda usa: calcular as ~40 da Lista e descartar custava CPU.
  const escopo = (await linhasDoEscopo(operacao, {}, agora, undefined, VALORES_DA_AGENDA))
    .map(soValoresDaAgenda)
    .map((l) => ({ ...l, prioridade: typeof l.valores.prioridade === 'string' ? l.valores.prioridade : null }));
  const { busca, starlink, ...resto } = filtros;
  const { pendenciaVsm, ...outrosStarlink } = starlink ?? {};
  const outrosFiltros: FiltrosEsteira = { ...resto, ...(Object.keys(outrosStarlink).length ? { starlink: outrosStarlink } : {}) };
  const buscaPendencias = (pendenciaVsm ?? []).map((v) => (PENDENCIAS_VSM as Record<string, string>)[v] ?? v).map(buscaNormalizada);
  const filtradas = (semFiltros(outrosFiltros) ? escopo : await soAsDosFiltros(escopo, operacao, outrosFiltros, agora))
    .filter((l) => !busca || correspondeBusca(l, busca))
    .filter((l) => !buscaPendencias.length || buscaPendencias.some((p) => buscaNormalizada(String(l.valores.pendenciaVsm ?? '')).includes(p)));
  const doEscopo = classificarFollowUp(escopo, hoje);
  const g = classificarFollowUp(filtradas, hoje);
  return {
    hoje,
    total: escopo.length - doEscopo.encerrados,
    baseTotal: escopo.length,
    encerrados: doEscopo.encerrados,
    vencidas: g.vencidas,
    paraHoje: g.paraHoje,
    proximas: g.proximas,
    futuras: g.futuras,
    parados: g.parados,
    contagem: contagemDe(doEscopo),
  };
}

/** Acao vencida, como a Gestao lista (sem o resto da linha do card). */
export type VencidaDaEquipe = {
  id: string;
  operacao: Operacao;
  nome: string;
  contatoId: string | null;
  responsavel: { id: string; nome: string } | null;
  etapa: string;
  proximaAcao: string | null;
  proximaAcaoEm: string | null;
  diasAtraso: number | null;
};

/**
 * Gestao: as acoes vencidas ha mais tempo, nas operacoes que o usuario enxerga (ou so
 * na pedida). Carrega so quem tem proxima acao antes de hoje e classifica pela regra
 * da Agenda, entao a lista bate com o grupo Vencidas.
 */
export async function vencidasDaEquipe(operacao: Operacao | null, limite: number): Promise<VencidaDaEquipe[]> {
  const acesso = await acessoDoUsuarioAtual();
  const agora = new Date();
  const hoje = diaCivil(agora);
  const listas: VencidaDaEquipe[][] = [];
  for (const op of ['TIM', 'STARLINK'] as const) {
    if (operacao && op !== operacao) continue;
    if (resolverAcesso(acesso, op, 'LEITURA') !== 'OK') continue;
    const escopo = await whereDaConsulta(op, {}, agora);
    const vinculos = await prisma.credenciamento.findMany({
      where: { AND: [escopo, { proximaAcaoEm: { lt: dataDoDia(hoje) } }] },
      select: {
        ...selecaoDoCartao,
        funilId: true,
        contatoId: true,
        proximaAcao: true,
        estagio: { select: { chave: true, tipoEtapa: true, nome: true } },
        contato: { select: { nome: true } },
        conta: { select: { nome: true } },
      },
    });
    // Nome da etapa como no card: o do estagio do funil com a chave atual (na Starlink, derivada dos campos).
    const estagios = await prisma.funnelStage.findMany({
      where: { funilId: { in: [...new Set(vinculos.map((v) => v.funilId))] }, chave: { not: null } },
      select: { funilId: true, chave: true, nome: true },
    });
    const nomeDaEtapa = new Map(estagios.map((e) => [`${e.funilId}:${e.chave}`, e.nome]));
    const cartoes = vinculos.map((v) => {
      const chave = chaveDoVinculo(v);
      return {
        id: v.id,
        nome: v.conta?.nome ?? v.contato.nome,
        contatoId: v.contatoId,
        responsavel: v.responsavel,
        etapa: (chave && nomeDaEtapa.get(`${v.funilId}:${chave}`)) || v.estagio.nome,
        proximaAcao: v.proximaAcao,
        proximaAcaoEm: diaDaData(v.proximaAcaoEm),
        ultimoContatoEm: diaDaData(v.ultimoContatoEm),
        encerrado: encerradoDoVinculo(v),
      };
    });
    listas.push(
      classificarFollowUp(cartoes, hoje).vencidas.map((l) => ({
        id: l.id,
        operacao: op,
        nome: l.nome,
        contatoId: l.contatoId ?? null,
        responsavel: l.responsavel,
        etapa: l.etapa,
        proximaAcao: l.proximaAcao,
        proximaAcaoEm: l.proximaAcaoEm,
        diasAtraso: l.diasAtraso,
      })),
    );
  }
  return maisAtrasadas(listas, limite);
}

/**
 * So pode ser vencida ou "para hoje" quem tem proxima acao ate hoje: o selo carrega
 * so esses (e nao a carteira inteira) e classifica pela mesma regra da Agenda.
 */
export const whereDoSelo = (hoje: string): Prisma.CredenciamentoWhereInput => ({ proximaAcaoEm: { lte: dataDoDia(hoje) } });

/**
 * O selo e pedido em toda navegacao, por todo mundo. Guarda por 1 minuto por usuario
 * (e dia); qualquer gravacao na esteira limpa (`cachesDaEsteira.ts`), entao quem
 * registra um contato ve o selo certo na hora.
 */
const seloEmCache = cacheDaEsteira<{ vencidas: number; hoje: number }>();

/**
 * Os cards do escopo para o Dashboard e a Gestao (mesmo calculo, sem o periodo): 1 minuto
 * por usuario e dia. O periodo so entra nos contatos, que seguem sempre frescos.
 */
const cartoesEmCache = cacheDaEsteira<CartaoDoEscopo[]>();

export function cartoesDoEscopoEmCache(operacao: Operacao, agora: Date): Promise<CartaoDoEscopo[]> {
  const chave = `${organizacaoAtual()}:${usuarioAtual().id}:${operacao}:${diaCivil(agora)}`;
  return cartoesEmCache.obter(chave, () => cartoesDoEscopo(operacao, agora));
}

/** Selo do menu: vencidas + para hoje, somando as operacoes em que o usuario tem ao menos LEITURA. */
export function resumoDoFollowUp(): Promise<{ vencidas: number; hoje: number }> {
  const chave = `${organizacaoAtual()}:${usuarioAtual().id}:${diaCivil(new Date())}`;
  return seloEmCache.obter(chave, calcularSelo);
}

async function calcularSelo(): Promise<{ vencidas: number; hoje: number }> {
  const acesso = await acessoDoUsuarioAtual();
  const agora = new Date();
  const hoje = diaCivil(agora);
  let vencidas = 0;
  let paraHoje = 0;
  for (const operacao of ['TIM', 'STARLINK'] as const) {
    if (resolverAcesso(acesso, operacao, 'LEITURA') !== 'OK') continue;
    const g = classificarFollowUp(await cartoesDoEscopo(operacao, agora, whereDoSelo(hoje)), hoje);
    vencidas += g.vencidas.length;
    paraHoje += g.paraHoje.length;
  }
  return { vencidas, hoje: paraHoje };
}
