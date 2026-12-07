/**
 * Indicadores de follow-up para o Dashboard: quantos parceiros estao em cada grupo,
 * contatos registrados no periodo e tempo sem contato, por operacao e por responsavel.
 *
 * `indicadoresDeFollowUp` e pura (testada). `followUpDoPainel` so le o banco, pelo
 * mesmo escopo da Agenda (`whereDaConsulta`: carteira e operacoes permitidas), entao
 * os totais batem com a Agenda sem filtros.
 */
import type { Operacao, Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { organizacaoAtual } from '../../lib/tenant';
import { arred1 } from '../crm/indicadoresEsteira';
import { acessoDoUsuarioAtual, resolverAcesso } from './acesso';
import { whereDaConsulta } from './consultas.service';
import { classificarFollowUp, dataDoDia, diaCivil, type CartaoFollowUp } from './followup';
import { cartoesDoEscopoEmCache } from './followup.service';

export type CartaoDoIndicador = CartaoFollowUp & { responsavelId: string | null; responsavelNome: string | null };
export type ContatoDoIndicador = { tipo: string; autorId: string | null; autorNome: string | null };

export type LinhaDeResponsavel = {
  id: string | null;
  nome: string;
  vencidas: number;
  paraHoje: number;
  /** Atraso medio, em dias, das vencidas desta pessoa (`null` se nao tem nenhuma). */
  atrasoMedio: number | null;
  /** Contatos registrados por esta pessoa no periodo (quem registrou, nao o dono do card). */
  contatos: number;
  semAcao: number;
};

export type IndicadorFollowUp = {
  operacao: Operacao;
  vencidas: number;
  paraHoje: number;
  proximas: number;
  futuras: number;
  parados: number;
  encerrados: number;
  contatosPorTipo: Record<string, number>;
  /** Media dos que ja tiveram contato, entre os em acompanhamento. Nunca contatado fica de fora. */
  diasMedioSemContato: number | null;
  diasMedioSemContatoParados: number | null;
  responsaveis: LinhaDeResponsavel[];
};

const SEM_RESPONSAVEL = 'Sem responsável';

const mediaDe = (valores: Array<number | null>): number | null => {
  const v = valores.filter((x): x is number => x !== null);
  return v.length ? arred1(v.reduce((s, x) => s + x, 0) / v.length) : null;
};

export function indicadoresDeFollowUp(
  entrada: { cartoes: CartaoDoIndicador[]; contatos: ContatoDoIndicador[] },
  hoje: string,
): Omit<IndicadorFollowUp, 'operacao'> {
  const g = classificarFollowUp(entrada.cartoes, hoje);

  type Acumulo = LinhaDeResponsavel & { atrasos: number[] };
  const linhas = new Map<string, Acumulo>();
  const linha = (id: string | null, nome: string | null): Acumulo => {
    const chave = id ?? '';
    let l = linhas.get(chave);
    if (!l) {
      l = { id, nome: nome || SEM_RESPONSAVEL, vencidas: 0, paraHoje: 0, atrasoMedio: null, contatos: 0, semAcao: 0, atrasos: [] };
      linhas.set(chave, l);
    }
    return l;
  };

  for (const c of g.vencidas) {
    const l = linha(c.responsavelId, c.responsavelNome);
    l.vencidas += 1;
    l.atrasos.push(c.diasAtraso ?? 0);
  }
  for (const c of g.paraHoje) linha(c.responsavelId, c.responsavelNome).paraHoje += 1;
  for (const c of g.parados) linha(c.responsavelId, c.responsavelNome).semAcao += 1;

  const contatosPorTipo: Record<string, number> = {};
  for (const c of entrada.contatos) {
    contatosPorTipo[c.tipo] = (contatosPorTipo[c.tipo] ?? 0) + 1;
    linha(c.autorId, c.autorNome).contatos += 1;
  }

  const responsaveis = [...linhas.values()]
    .map(({ atrasos, ...l }) => ({ ...l, atrasoMedio: mediaDe(atrasos) }))
    .sort((a, b) => b.vencidas - a.vencidas || a.nome.localeCompare(b.nome, 'pt-BR'));

  const acompanhamento = [...g.vencidas, ...g.paraHoje, ...g.proximas, ...g.futuras, ...g.parados];
  return {
    vencidas: g.vencidas.length,
    paraHoje: g.paraHoje.length,
    proximas: g.proximas.length,
    futuras: g.futuras.length,
    parados: g.parados.length,
    encerrados: g.encerrados,
    contatosPorTipo,
    diasMedioSemContato: mediaDe(acompanhamento.map((c) => c.diasSemContato)),
    diasMedioSemContatoParados: mediaDe(g.parados.map((c) => c.diasSemContato)),
    responsaveis,
  };
}

/**
 * Contatos do periodo dentro do escopo. `CredenciamentoContato` nao tem `organizacaoId` e a
 * extensao de isolamento so filtra o modelo raiz: sem a organizacao na relacao, um ADMIN
 * (carteira `{}`) contaria contatos de outras organizacoes.
 */
export function filtroDosContatosDoPainel(
  periodo: { de: Date; ate: Date },
  escopo: Prisma.CredenciamentoWhereInput,
  organizacaoId: string,
): Prisma.CredenciamentoContatoWhereInput {
  return { data: { gte: periodo.de, lte: periodo.ate }, credenciamento: { AND: [escopo, { organizacaoId }] } };
}

/** Uma entrada por operacao que o usuario enxerga; os contatos sao os registrados dentro do periodo. */
export async function followUpDoPainel(periodo: { desde: Date; ate: Date }): Promise<IndicadorFollowUp[]> {
  const acesso = await acessoDoUsuarioAtual();
  const agora = new Date();
  const hoje = diaCivil(agora);
  const de = dataDoDia(diaCivil(periodo.desde));
  const ate = dataDoDia(diaCivil(periodo.ate));
  const resultado: IndicadorFollowUp[] = [];

  for (const operacao of ['TIM', 'STARLINK'] as const) {
    if (resolverAcesso(acesso, operacao, 'LEITURA') !== 'OK') continue;
    const [linhas, contatos] = await Promise.all([
      cartoesDoEscopoEmCache(operacao, agora),
      (async () =>
        prisma.credenciamentoContato.findMany({
          where: filtroDosContatosDoPainel({ de, ate }, await whereDaConsulta(operacao, {}, agora), organizacaoAtual()),
          select: { tipo: true, autorId: true },
        }))(),
    ]);
    const ids = [...new Set(contatos.map((c) => c.autorId).filter((x): x is string => !!x))];
    const autores = ids.length ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, nome: true } }) : [];
    const nomeDe = new Map(autores.map((a) => [a.id, a.nome]));
    resultado.push({
      operacao,
      ...indicadoresDeFollowUp(
        {
          cartoes: linhas.map((l) => ({
            proximaAcaoEm: l.proximaAcaoEm,
            ultimoContatoEm: l.ultimoContatoEm,
            encerrado: l.encerrado,
            responsavelId: l.responsavel?.id ?? null,
            responsavelNome: l.responsavel?.nome ?? null,
          })),
          contatos: contatos.map((c) => ({ tipo: c.tipo, autorId: c.autorId, autorNome: c.autorId ? (nomeDe.get(c.autorId) ?? null) : null })),
        },
        hoje,
      ),
    });
  }
  return resultado;
}
