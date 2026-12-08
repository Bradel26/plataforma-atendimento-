/**
 * Produtividade dos parceiros Starlink (leitura): quem já vendeu, com vendas e
 * instalações do VSM. Veio da aba Produtividade do site de prospecção e lê a MESMA
 * esteira — editar "Já fez venda", vendas ou instalações no card muda o ranking.
 *
 * Escopo igual ao da Lista (`whereDaConsulta`: carteira e operações permitidas).
 * Produtivo = `jaVendeu` SIM, a mesma regra do site ("Já fez venda?"). Entram também
 * os cards encerrados: quem vendeu continua tendo vendido.
 */
import { prisma } from '../../lib/prisma';
import { whereDaConsulta } from './consultas.service';

export type ParceiroProdutivo = {
  id: string;
  nome: string;
  cnpj: string | null;
  cidade: string | null;
  uf: string | null;
  responsavel: string | null;
  vendas: number;
  instalacoes: number;
};

export async function produtividadeStarlink(): Promise<ParceiroProdutivo[]> {
  const escopo = await whereDaConsulta('STARLINK', {}, new Date());
  const vinculos = await prisma.credenciamento.findMany({
    where: { AND: [escopo, { starlink: { jaVendeu: true } }] },
    select: {
      id: true,
      contato: { select: { nome: true, cidade: true, uf: true } },
      conta: { select: { nome: true, cnpj: true, cidade: true, uf: true } },
      responsavel: { select: { nome: true } },
      starlink: { select: { vendasVsm: true, instalacoesVsm: true } },
    },
  });
  // Mesma precedência do card (`montarLinha`): nome da conta, cidade/UF do contato.
  return vinculos.map((v) => ({
    id: v.id,
    nome: v.conta?.nome ?? v.contato.nome,
    cnpj: v.conta?.cnpj ?? null,
    cidade: v.contato.cidade ?? v.conta?.cidade ?? null,
    uf: (v.contato.uf ?? v.conta?.uf ?? null)?.toUpperCase() ?? null,
    responsavel: v.responsavel?.nome ?? null,
    vendas: v.starlink?.vendasVsm ?? 0,
    instalacoes: v.starlink?.instalacoesVsm ?? 0,
  }));
}
