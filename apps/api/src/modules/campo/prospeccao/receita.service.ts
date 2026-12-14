/**
 * Empresas da base pública de CNPJs da Receita Federal guardadas na plataforma:
 * importação (gestão, em lotes), busca por cidade/termo e o lote diário da
 * varredura. Nada aqui chama serviço externo nem tem custo.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../../lib/prisma';
import geo from '../mapa/geo-indice.json';
import type { Candidato } from './prospeccao';
import {
  candidatoDaReceita,
  chaveDaCidade,
  escolherDaCidade,
  gruposDoTermo,
  nomeLegivel,
  type EmpresaReceita,
  type GrupoReceita,
} from './receita';

const MUNICIPIOS = (geo as { municipios: Record<string, { municipio: string }> }).municipios;

/** Nome com acento (do mapa) quando a cidade é uma das 745; senão o da Receita, legível. */
export function nomeDaCidade(chave: string, daReceita: string): string {
  return MUNICIPIOS[chave]?.municipio ?? nomeLegivel(daReceita);
}

type Linha = Prisma.ProspeccaoEmpresaReceitaGetPayload<object>;

function paraEmpresa(l: Linha): EmpresaReceita {
  return {
    cnpj: l.cnpj, razaoSocial: l.razaoSocial, nomeFantasia: l.nomeFantasia, cnaePrincipal: l.cnaePrincipal,
    grupo: l.grupo as GrupoReceita, prioridade: l.prioridade, uf: l.uf, municipio: l.municipio, endereco: l.endereco,
    cep: l.cep, telefone: l.telefone, telefone2: l.telefone2, email: l.email, inicioAtividade: l.inicioAtividade,
  };
}

export async function totalDaReceita(): Promise<number> {
  return prisma.prospeccaoEmpresaReceita.count();
}

/**
 * Grava um lote do arquivo filtrado. Reimportar o mês seguinte atualiza quem já
 * estava (apaga e regrava os CNPJs do lote numa transação).
 */
export async function importarEmpresasReceita(lista: EmpresaReceita[]): Promise<{ recebidas: number; gravadas: number }> {
  const porCnpj = new Map(lista.map((e) => [e.cnpj, e]));
  const dados: Prisma.ProspeccaoEmpresaReceitaCreateManyInput[] = [...porCnpj.values()].map((e) => ({
    ...e,
    cidadeChave: chaveDaCidade(e.uf, e.municipio),
  }));
  const [, criadas] = await prisma.$transaction([
    prisma.prospeccaoEmpresaReceita.deleteMany({ where: { cnpj: { in: [...porCnpj.keys()] } } }),
    prisma.prospeccaoEmpresaReceita.createMany({ data: dados, skipDuplicates: true }),
  ]);
  return { recebidas: lista.length, gravadas: criadas.count };
}

/** Busca na base da Receita: estado, cidade e termo (nome da empresa ou o ramo: "Starlink", "CFTV"...). */
export async function buscarNaReceita(p: { termo: string; uf: string; cidade: string; cidades?: string[] }): Promise<Candidato[]> {
  const termo = p.termo.trim();
  const grupos = gruposDoTermo(termo);
  const filtroDoTermo: Prisma.ProspeccaoEmpresaReceitaWhereInput[] = [];
  if (grupos.length) filtroDoTermo.push({ grupo: { in: grupos } });
  else if (termo) {
    filtroDoTermo.push(
      { nomeFantasia: { contains: termo, mode: 'insensitive' } },
      { razaoSocial: { contains: termo, mode: 'insensitive' } },
    );
  }
  const linhas = await prisma.prospeccaoEmpresaReceita.findMany({
    where: {
      ...(p.uf ? { uf: p.uf.toUpperCase() } : {}),
      ...(p.cidade && p.uf ? { cidadeChave: chaveDaCidade(p.uf, p.cidade) } : {}),
      // Microrregião: os municípios dela (sem cidade escolhida).
      ...(!p.cidade && p.uf && p.cidades ? { cidadeChave: { in: p.cidades.map((c) => chaveDaCidade(p.uf, c)) } } : {}),
      ...(filtroDoTermo.length ? { OR: filtroDoTermo } : {}),
    },
    orderBy: [{ prioridade: 'asc' }, { inicioAtividade: 'asc' }],
    take: 300,
  });
  return escolherDaCidade(linhas.map(paraEmpresa), 100).map((e) => candidatoDaReceita(e, nomeDaCidade(chaveDaCidade(e.uf, e.municipio), e.municipio)));
}

/** Empresas da Receita numa cidade do mapa, já no formato de candidato (para a varredura escolher). */
export async function empresasDaCidade(uf: string, municipio: string): Promise<EmpresaReceita[]> {
  const linhas = await prisma.prospeccaoEmpresaReceita.findMany({ where: { cidadeChave: chaveDaCidade(uf, municipio) } });
  return linhas.map(paraEmpresa);
}
