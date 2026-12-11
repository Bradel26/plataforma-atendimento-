/**
 * Mapa do Campo Starlink: os vínculos do escopo (filtros da tela + base inteira
 * ou "só os meus" + operações permitidas) agrupados por microrregião.
 * Lê só id, nome, etapa, UF/cidade e os campos Starlink dos filtros; 1 minuto em cache por usuário e filtros
 * (limpo a cada gravação na esteira).
 */
import type { Operacao } from '@prisma/client';
import { prisma } from '../../../lib/prisma';
import { organizacaoAtual, usuarioAtual } from '../../../lib/tenant';
import { cacheDaEsteira } from '../../esteira/cachesDaEsteira';
import { whereDoCampo, type EscopoCampo } from '../../esteira/consultas.service';
import type { FiltrosEsteira } from '../../esteira/filtros';
import { FAIXAS_POTENCIAL, ORIGENS_LEAD } from '../../esteira/starlink';
import { agregarMapa, pendenciaVsm, type RespostaMapa } from './mapa';

const mapaEmCache = cacheDaEsteira<RespostaMapa>();

/** Como no site: a base inteira para todos (`BASE`) ou só os cartões de quem pede (`MEUS`). */
export function mapaDaOperacao(operacao: Operacao, filtros: FiltrosEsteira, escopo: EscopoCampo = 'BASE'): Promise<RespostaMapa> {
  const chave = `${organizacaoAtual()}:${usuarioAtual().id}:${operacao}:${escopo}:${JSON.stringify(filtros)}`;
  return mapaEmCache.obter(chave, () => calcularMapa(operacao, filtros, escopo));
}

async function calcularMapa(operacao: Operacao, filtros: FiltrosEsteira, escopo: EscopoCampo): Promise<RespostaMapa> {
  const where = await whereDoCampo(operacao, filtros, new Date(), escopo);
  const vinculos = await prisma.credenciamento.findMany({
    where,
    select: {
      id: true,
      contato: { select: { nome: true, telefone: true, cidade: true, uf: true } },
      conta: { select: { nome: true, cidade: true, uf: true, cnpj: true } },
      estagio: { select: { chave: true } },
      responsavel: { select: { nome: true } },
      starlink: {
        select: {
          origemLead: true,
          faixaPotencial: true,
          treinamento: true,
          contrato: true,
          jaVendeu: true,
          segmento: true,
          situacaoCadastro: true,
          trabalhaTelecom: true,
          statusComercial: true,
          pendenciaVsm: true,
          origemContato: true,
          canal: true,
          responsavelTexto: true,
          jaStarlink: true,
          codigoRev: true,
          respNome: true,
        },
      },
    },
  });
  return agregarMapa(
    vinculos.map((v) => ({
      id: v.id,
      nome: v.conta?.nome ?? v.contato.nome,
      // Como no card: a do contato, senão a da conta.
      cidade: v.contato.cidade ?? v.conta?.cidade ?? null,
      uf: v.contato.uf ?? v.conta?.uf ?? null,
      etapa: v.estagio.chave ?? '',
      responsavel: v.responsavel?.nome ?? null,
      origem: v.starlink?.origemLead ?? null,
      potencial: v.starlink?.faixaPotencial ?? null,
      pendencia: pendenciaVsm(v.starlink?.treinamento ?? null, v.starlink?.contrato ?? null),
      jaVendeu: v.starlink?.jaVendeu === true,
      segmento: v.starlink?.segmento ?? null,
      situacaoCadastro: v.starlink?.situacaoCadastro ?? null,
      trabalhaTelecom: v.starlink?.trabalhaTelecom === true,
      status: v.starlink?.statusComercial ?? null,
      pendenciaSite: v.starlink?.pendenciaVsm ?? null,
      // O texto do site, senão a origem gravada aqui (como no Dashboard).
      origemSite: v.starlink?.origemContato ?? (v.starlink?.origemLead ? ORIGENS_LEAD[v.starlink.origemLead] : null),
      canal: v.starlink?.canal ?? null,
      responsavelSite: v.starlink?.responsavelTexto ?? null,
      telefone: v.contato.telefone ?? null,
      jaStarlink: v.starlink?.jaStarlink ?? null,
      faixa: v.starlink?.faixaPotencial ? FAIXAS_POTENCIAL[v.starlink.faixaPotencial] : null,
      cnpj: v.conta?.cnpj ?? null,
      codigoRev: v.starlink?.codigoRev ?? null,
      outrosNomes: [v.contato.nome, v.starlink?.respNome].filter((n): n is string => !!n && n !== (v.conta?.nome ?? v.contato.nome)),
    })),
  );
}
