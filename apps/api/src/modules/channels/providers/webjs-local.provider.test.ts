import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebJsLocalProvider } from './webjs-local.provider';

const config = { ponteSessao: 'linha-teste' } as Parameters<WebJsLocalProvider['fetchAvatar']>[0];

/** Conector que nunca responde: so termina quando o sinal aborta. */
function conectorMudo() {
  return vi.fn((_url: string, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(init.signal!.reason));
    }),
  );
}

describe('WebJsLocalProvider.fetchAvatar', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubEnv('WEBJS_LOCAL_TOKEN', 'token-teste');
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('desiste em 8 s quando o conector nao responde (o limite de 60 s e do envio)', async () => {
    vi.stubGlobal('fetch', conectorMudo());
    let resultado: unknown = 'pendente';
    void new WebJsLocalProvider().fetchAvatar(config, '5511999998888').then((r) => (resultado = r));

    await vi.advanceTimersByTimeAsync(7_900);
    expect(resultado).toBe('pendente');
    await vi.advanceTimersByTimeAsync(200);
    expect(resultado).toBeNull();
  });
});
