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

  it('desiste em 8 s quando o conector nao responde (o limite de 60 s e do envio) e avisa que falhou', async () => {
    vi.stubGlobal('fetch', conectorMudo());
    let resultado: unknown = 'pendente';
    void new WebJsLocalProvider().fetchAvatar(config, '5511999998888').then(
      (r) => (resultado = r),
      (erro: { code?: string }) => (resultado = `falhou:${erro.code}`),
    );

    await vi.advanceTimersByTimeAsync(7_900);
    expect(resultado).toBe('pendente');
    await vi.advanceTimersByTimeAsync(200);
    expect(resultado).toBe('falhou:WEBJS_LOCAL_INDISPONIVEL');
  });

  it('404 do conector = contato sem foto (null, nao falha)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('Not Found', { status: 404 })));
    await expect(new WebJsLocalProvider().fetchAvatar(config, '5511999998888')).resolves.toBeNull();
  });

  it('erro do conector (502) ou linha desconectada (409) sobe como falha', async () => {
    for (const status of [502, 409]) {
      vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: 'x' }, { status })));
      await expect(new WebJsLocalProvider().fetchAvatar(config, '5511999998888')).rejects.toMatchObject({ code: 'WEBJS_LOCAL_RECUSOU' });
    }
  });
});
