/**
 * Mapa do Campo Starlink: os vínculos do escopo (filtros da tela + carteira +
 * operações permitidas, como Kanban e Lista) agrupados por microrregião.
 * Lê só id, nome, etapa, UF/cidade e os campos Starlink dos filtros; 1 minuto em cache por usuário e filtros
 * (limpo a cada gravação na esteira).
 */
import type { Operacao } from '@prisma/client';
import { prisma } from '../../../lib/prisma';
import { organizacaoAtual, usuarioAtual } from '../../../lib/tenant';
import { cacheDaEsteira } from '../../esteira/cachesDaEsteira';
import { whereDaConsulta } from '../../esteira/consultas.service';
import type { FiltrosEsteira } from '../../esteira/filtros';
import { FAIXAS_POTENCIAL } from '../../esteira/starlink';
import { agregarMapa, pendenciaVsm, type RespostaMapa } from './mapa';

const mapaEmCache = cacheDaEsteira<RespostaMapa>();

export function mapaDaOperacao(operacao: Operacao, filtros: FiltrosEsteira): Promise<RespostaMapa> {
  const chave = `${organizacaoAtual()}:${usuarioAtual().id}:${operacao}:${JSON.stringify(filtros)}`;
  return mapaEmCache.obter(chave, () => calcularMapa(operacao, filtros));
}

async function calcularMapa(operacao: Operacao, filtros: FiltrosEsteira): Promise<RespostaMapa> {
  const where = await whereDaConsulta(operacao, filtros, new Date());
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
      origemSite: v.starlink?.origemContato ?? null,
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
