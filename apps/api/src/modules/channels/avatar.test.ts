import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buscarFotoComValidade, VALIDADE_DA_FOTO, type FotoPerfil } from './avatar';

const foto: FotoPerfil = { buffer: Buffer.from([1]), contentType: 'image/jpeg' };

describe('buscarFotoComValidade', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
  });
  afterEach(() => vi.useRealTimers());

  it('com foto: guarda por 6 h', async () => {
    let expiraEm = 0;
    await expect(buscarFotoComValidade(Promise.resolve(foto), (v) => (expiraEm = v))).resolves.toBe(foto);
    expect(expiraEm).toBe(1_000_000 + VALIDADE_DA_FOTO.encontrada);
  });

  it('sem foto: guarda por 10 min', async () => {
    let expiraEm = 0;
    await expect(buscarFotoComValidade(Promise.resolve(null), (v) => (expiraEm = v))).resolves.toBeNull();
    expect(expiraEm).toBe(1_000_000 + VALIDADE_DA_FOTO.semFoto);
  });

  it('falha (conector lento ou fora): vira null e tenta de novo em 1 min', async () => {
    let expiraEm = 0;
    await expect(buscarFotoComValidade(Promise.reject(new Error('sem resposta')), (v) => (expiraEm = v))).resolves.toBeNull();
    expect(expiraEm).toBe(1_000_000 + 60_000);
  });
});
