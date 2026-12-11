/**
 * Código REV dos parceiros Starlink, como no site de prospecção (manual 2.8):
 * "REV-" + (maior número existente + 1), contando os cartões do site e os daqui.
 *
 * O site dela não vê os cartões da plataforma e numera pela própria base: uma ficha
 * nova lá pode receber o mesmo número de uma criada aqui. Enquanto o espelho estiver
 * ligado, o do site manda: `liberarCodigoRevDoSite` renumera o cartão daqui.
 */
import type { ClienteDeEscrita } from '../../lib/prisma';
import { organizacaoAtual } from '../../lib/tenant';

/** "REV-452", "rev452", "REV-0452" → 452; outro formato → null. */
export function numeroDoRev(codigo: string | null | undefined): number | null {
  const m = /^rev-?(\d{1,9})$/i.exec(String(codigo ?? '').trim());
  return m ? Number(m[1]) : null;
}

export const codigoRevSeguinte = (maior: number | null | undefined): string => `REV-${(maior ?? 0) + 1}`;

/**
 * Próximo REV da organização. A trava (até o fim da transação) impede dois cadastros
 * simultâneos de pegarem o mesmo número; chamar dentro da transação que grava o cartão.
 */
export async function proximoCodigoRev(tx: ClienteDeEscrita): Promise<string> {
  const org = organizacaoAtual();
  // `::text`: o Prisma não lê coluna do tipo void.
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('starlink_codigo_rev:' || ${org}::text))::text AS trava`;
  const [linha] = await tx.$queryRaw<Array<{ maior: bigint | number | null }>>`
    SELECT MAX(substring(s."codigo_rev" from '^[Rr][Ee][Vv]-?([0-9]{1,9})$')::BIGINT) AS maior
    FROM "credenciamentos_starlink" s
    JOIN "credenciamentos" c ON c."id" = s."credenciamento_id"
    WHERE c."organizacao_id" = ${org}::text`;
  return codigoRevSeguinte(linha?.maior == null ? null : Number(linha.maior));
}

/**
 * O espelho vai gravar `codigoRev` (vindo do site) no cartão `donoId`: se um cartão criado
 * aqui (sem vínculo com o site) já usa esse número, ele passa para o próximo livre.
 * Devolve quantos foram renumerados.
 */
export async function liberarCodigoRevDoSite(tx: ClienteDeEscrita, codigoRev: string | null | undefined, donoId: string): Promise<number> {
  const n = numeroDoRev(codigoRev);
  if (n == null) return 0;
  const org = organizacaoAtual();
  const ocupantes = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT s."credenciamento_id" AS id
    FROM "credenciamentos_starlink" s
    JOIN "credenciamentos" c ON c."id" = s."credenciamento_id"
    WHERE c."organizacao_id" = ${org}::text
      AND s."credenciamento_id" <> ${donoId}::text
      AND substring(s."codigo_rev" from '^[Rr][Ee][Vv]-?([0-9]{1,9})$')::BIGINT = ${n}::bigint
      AND NOT EXISTS (SELECT 1 FROM "espelho_vinculos" e WHERE e."credenciamento_id" = s."credenciamento_id")`;
  for (const { id } of ocupantes) {
    const novo = await proximoCodigoRev(tx);
    await tx.credenciamentoStarlink.update({ where: { credenciamentoId: id }, data: { codigoRev: novo } });
  }
  return ocupantes.length;
}
