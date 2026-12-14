/**
 * Campo Starlink → Produtividade (leitura), no formato da aba do site de prospecção.
 * Lê a MESMA esteira: editar "Já fez venda", vendas, instalações ou ID VSM no card
 * muda o ranking.
 *
 * Escopo como no site (`whereDoCampo`): a base inteira, ou só os cartões de quem pede.
 * - `itens`: quem já vendeu (`jaVendeu` SIM, a regra do site "Já fez venda?"). Entram
 *   também os cards encerrados: quem vendeu continua tendo vendido.
 * - `instaladores`: instalou antena (`instalacoesVsm >= 1`) mas não tem venda própria
 *   (`vendasVsm` vazio ou <= 0), a seção "Instaladores sem vendas" do site.
 */
import type { Prisma } from '@prisma/client';
import { prisma } from '../../../lib/prisma';
import { whereDoCampo, type EscopoCampo } from '../../esteira/consultas.service';

export type ParceiroProdutivo = {
  id: string;
  nome: string;
  razaoSocial: string | null;
  cnpj: string | null;
  idVsm: string | null;
  cidade: string | null;
  uf: string | null;
  responsavel: string | null;
  vendas: number;
  instalacoes: number;
};

const SELECAO = {
  id: true,
  contato: { select: { nome: true, cidade: true, uf: true } },
  conta: { select: { nome: true, cnpj: true, cidade: true, uf: true } },
  responsavel: { select: { nome: true } },
  starlink: { select: { vendasVsm: true, instalacoesVsm: true, idVsm: true } },
} satisfies Prisma.CredenciamentoSelect;

type Vinculo = Prisma.CredenciamentoGetPayload<{ select: typeof SELECAO }>;

// Mesma precedência do card (`montarLinha`): nome da conta, cidade/UF do contato.
const paraParceiro = (v: Vinculo): ParceiroProdutivo => ({
  id: v.id,
  nome: v.conta?.nome ?? v.contato.nome,
  razaoSocial: v.conta?.nome ?? null,
  cnpj: v.conta?.cnpj ?? null,
  idVsm: v.starlink?.idVsm ?? null,
  cidade: v.contato.cidade ?? v.conta?.cidade ?? null,
  uf: (v.contato.uf ?? v.conta?.uf ?? null)?.toUpperCase() ?? null,
  responsavel: v.responsavel?.nome ?? null,
  vendas: v.starlink?.vendasVsm ?? 0,
  instalacoes: v.starlink?.instalacoesVsm ?? 0,
});

export async function produtividadeDoCampo(
  quem: EscopoCampo = 'BASE',
): Promise<{ itens: ParceiroProdutivo[]; instaladores: ParceiroProdutivo[] }> {
  const escopo = await whereDoCampo('STARLINK', {}, new Date(), quem);
  const vendedores = await prisma.credenciamento.findMany({
    where: { AND: [escopo, { starlink: { jaVendeu: true } }] },
    select: SELECAO,
  });
  const instaladores = await prisma.credenciamento.findMany({
    where: { AND: [escopo, { starlink: { instalacoesVsm: { gte: 1 }, OR: [{ vendasVsm: null }, { vendasVsm: { lte: 0 } }] } }] },
    select: SELECAO,
  });
  return { itens: vendedores.map(paraParceiro), instaladores: instaladores.map(paraParceiro) };
}
