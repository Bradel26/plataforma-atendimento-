import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LIMITE_SEM_CONEXAO_MS, semConexaoComWhatsapp, sessaoPresa } from './sessao-presa.mjs';

const agora = 1_000_000_000;

test('linha conectada sem mudança de estado não está presa', () => {
  assert.equal(sessaoPresa({ status: 'conectado', estadoWeb: null, estadoWebDesde: null }, agora), false);
  assert.equal(sessaoPresa({ status: 'conectado', estadoWeb: 'CONNECTED', estadoWebDesde: agora - 60 * 60_000 }, agora), false);
});

test('OPENING passageiro (rede oscilou) não reabre a sessão', () => {
  assert.equal(sessaoPresa({ status: 'conectado', estadoWeb: 'OPENING', estadoWebDesde: agora - 30_000 }, agora), false);
});

test('OPENING além do limite com status "conectado" é sessão presa (caso de 11/12, 4 dias sem mensagens)', () => {
  assert.equal(sessaoPresa({ status: 'conectado', estadoWeb: 'OPENING', estadoWebDesde: agora - LIMITE_SEM_CONEXAO_MS }, agora), true);
  assert.equal(sessaoPresa({ status: 'conectado', estadoWeb: 'TIMEOUT', estadoWebDesde: agora - 4 * 24 * 60 * 60_000 }, agora), true);
});

test('linha que já não está "conectado" fica com o fluxo normal (QR, erro, reconexão)', () => {
  for (const status of ['desconectado', 'conectando', 'autenticado', 'aguardando QR', 'erro']) {
    assert.equal(sessaoPresa({ status, estadoWeb: 'OPENING', estadoWebDesde: agora - 60 * 60_000 }, agora), false, status);
  }
});

test('limite configurável', () => {
  const sessao = { status: 'conectado', estadoWeb: 'OPENING', estadoWebDesde: agora - 61_000 };
  assert.equal(sessaoPresa(sessao, agora, 60_000), true);
  assert.equal(sessaoPresa(sessao, agora, 120_000), false);
});

test('busca no WhatsApp só com a linha conectada de fato', () => {
  assert.equal(semConexaoComWhatsapp({ client: {}, status: 'conectado', estadoWeb: null }), false);
  assert.equal(semConexaoComWhatsapp({ client: {}, status: 'conectado', estadoWeb: 'CONNECTED' }), false);
  assert.equal(semConexaoComWhatsapp({ client: {}, status: 'conectado', estadoWeb: 'OPENING' }), true);
  assert.equal(semConexaoComWhatsapp({ client: null, status: 'conectado', estadoWeb: null }), true);
  assert.equal(semConexaoComWhatsapp({ client: {}, status: 'autenticado', estadoWeb: null }), true);
});
