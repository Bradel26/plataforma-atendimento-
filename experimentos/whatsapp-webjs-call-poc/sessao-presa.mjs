// Linha "presa": o conector a marca como conectada, mas o WhatsApp Web perdeu o
// socket e nao voltou. Em 11/12/2026 uma linha ficou 4 dias em OPENING com o
// status "conectado": nenhuma mensagem chegou, toda busca de foto falhou com
// "sendIq called before startComms" e o painel seguia mostrando CONECTADO.
// Uma oscilacao de rede volta a CONNECTED em segundos; alguns minutos fora e
// travamento, e so reabrir a sessao (o login fica salvo, sem QR) resolve.

export const LIMITE_SEM_CONEXAO_MS = Number(process.env.WEBJS_LIMITE_SEM_CONEXAO_MS) || 5 * 60_000;

/** A sessao diz "conectado", mas o WhatsApp Web esta fora de CONNECTED ha `limite` ms ou mais. */
export function sessaoPresa({ status, estadoWeb, estadoWebDesde }, agora = Date.now(), limite = LIMITE_SEM_CONEXAO_MS) {
  if (status !== 'conectado') return false;
  if (!estadoWeb || estadoWeb === 'CONNECTED') return false;
  if (!Number.isFinite(estadoWebDesde)) return false;
  return agora - estadoWebDesde >= limite;
}

/** Pedir algo ao WhatsApp agora so daria erro: a linha nao esta pronta ou perdeu a conexao. */
export function semConexaoComWhatsapp({ client, status, estadoWeb }) {
  if (!client || status !== 'conectado') return true;
  return Boolean(estadoWeb) && estadoWeb !== 'CONNECTED';
}
