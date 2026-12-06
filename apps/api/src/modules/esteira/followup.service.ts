/**
 * Follow-up das esteiras (leitura): a Agenda agrupada por data da proxima acao e o
 * resumo de pendencias do menu. A regra de classificacao e pura (`followup.ts`);
 * aqui so a consulta, sempre pelo mesmo `whereDaConsulta` da Lista (carteira e
 * operacoes permitidas) — quem nao enxerga o vinculo nao o ve aqui.
 *
 * As escritas (registrar/excluir contato, reagendar) ficam em `vinculos.service.ts`.
 */
import type { Operacao, Prisma } from '@prisma/client';
import { criarCacheComValidade } from '../../lib/cacheComValidade';
import { prisma } from '../../lib/prisma';
import { organizacaoAtual, usuarioAtual } from '../../lib/tenant';
import { acessoDoUsuarioAtual, resolverAcesso } from './acesso';
import type { VinculoLinha } from './colunas';
import { whereDaConsulta } from './consultas.service';
import type { FiltrosEsteira } from './filtros';
import { classificarFollowUp, dataDoDia, diaCivil, maisAtrasadas, soValoresDaAgenda, type GruposFollowUp, type ItemFollowUp } from './followup';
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
): Promise<LinhaFollowUp[]> {
  const escopo = await whereDaConsulta(operacao, filtros, agora);
  const vinculos = await prisma.credenciamento.findMany({ where: extra ? { AND: [escopo, extra] } : escopo, include: inclusao });
  return vinculos.map((v) => {
    const linha = montarLinha(v, agora);
    return { ...linha, encerrado: linha.etapa.tipo === 'SAIDA' };
  });
}

const semFiltros = (f: FiltrosEsteira) => Object.values(f).every((v) => v === undefined || (Array.isArray(v) && v.length === 0));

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
 */
export async function followUp(operacao: Operacao, filtros: FiltrosEsteira): Promise<RespostaFollowUp> {
  const agora = new Date();
  const hoje = diaCivil(agora);
  const escopo = (await linhasDoEscopo(operacao, {}, agora)).map(soValoresDaAgenda);
  const filtradas = semFiltros(filtros) ? escopo : await soAsDosFiltros(escopo, operacao, filtros, agora);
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
    const linhas = await linhasDoEscopo(op, {}, agora, { proximaAcaoEm: { lt: dataDoDia(hoje) } });
    listas.push(
      classificarFollowUp(linhas, hoje).vencidas.map((l) => ({
        id: l.id,
        operacao: op,
        nome: l.parceiro.nome,
        contatoId: l.parceiro.contatoId ?? null,
        responsavel: l.responsavel ? { id: l.responsavel.id, nome: l.responsavel.nome } : null,
        etapa: l.etapa.nome,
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
 * (e dia); qualquer gravacao na esteira limpa (`invalidarSeloDoFollowUp`), entao quem
 * registra um contato ve o selo certo na hora.
 */
const VALIDADE_DO_SELO_MS = 60_000;
const seloEmCache = criarCacheComValidade<{ vencidas: number; hoje: number }>(VALIDADE_DO_SELO_MS);

export function invalidarSeloDoFollowUp(): void {
  seloEmCache.limpar();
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
    const g = classificarFollowUp(await linhasDoEscopo(operacao, {}, agora, whereDoSelo(hoje)), hoje);
    vencidas += g.vencidas.length;
    paraHoje += g.paraHoje.length;
  }
  return { vencidas, hoje: paraHoje };
}
