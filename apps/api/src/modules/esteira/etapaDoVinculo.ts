/**
 * Etapa atual do vinculo a partir do minimo de colunas: operacao, chave/tipo do
 * estagio gravado e, na Starlink, os campos (de onde a etapa e derivada; o
 * `estagioId` dela e so cache). Os indicadores e o selo usam isto para saber
 * quem esta encerrado sem montar o card inteiro de cada parceiro.
 */
import type { CredenciamentoStarlink, Operacao, TipoEtapa } from '@prisma/client';
import { chaveConhecida, etapa, type ChaveEtapa } from './catalogo';
import { CAMPOS_STARLINK_VAZIO, derivarEtapaStarlink, type CamposStarlink } from './starlink';

export type VinculoDaEtapa = {
  operacao: Operacao;
  estagio: { chave: string | null; tipoEtapa: TipoEtapa };
  starlink: CredenciamentoStarlink | null;
};

export function camposStarlinkDe(starlink: CredenciamentoStarlink | null): CamposStarlink {
  if (!starlink) return CAMPOS_STARLINK_VAZIO;
  const { credenciamentoId: _id, ...campos } = starlink;
  return campos;
}

/** Starlink: derivada dos campos. TIM: a do estagio gravado; nula se o estagio nao tem chave conhecida. */
export function chaveDoVinculo(v: VinculoDaEtapa): ChaveEtapa | null {
  if (v.operacao === 'STARLINK') return derivarEtapaStarlink(camposStarlinkDe(v.starlink));
  return chaveConhecida(v.estagio.chave) ? (v.estagio.chave as ChaveEtapa) : null;
}

/** Encerrado = etapa de SAIDA (desistencia, descredenciado, nurture, descartado). */
export function encerradoDoVinculo(v: VinculoDaEtapa): boolean {
  const chave = chaveDoVinculo(v);
  return (chave ? etapa(chave).tipo : v.estagio.tipoEtapa) === 'SAIDA';
}

/** O que buscar no banco para `encerradoDoVinculo`. */
export const selecaoDaEtapa = {
  operacao: true,
  estagio: { select: { chave: true, tipoEtapa: true } },
  starlink: true,
} as const;
