import { describe, expect, it } from 'vitest';
import { ErroSiteAntigo, criarClienteSiteAntigo } from './cliente';

/*
 * Cliente somente leitura do site de prospecção: login por formulário (cookie
 * psl_auth), reaproveita a sessão, refaz o login uma vez quando ela cai e nunca
 * põe a senha em mensagem de erro. O fetch é simulado.
 */

const CFG = { url: 'https://site.exemplo/', usuario: 'espelho-plataforma', senha: 'S3nh@-Secreta' };

type Chamada = { url: string; init: RequestInit };
const resposta = (status: number, corpo?: unknown, headers: Record<string, string> = {}) =>
  new Response(corpo === undefined ? null : typeof corpo === 'string' ? corpo : JSON.stringify(corpo), {
    status,
    headers: { 'content-type': typeof corpo === 'string' ? 'text/html' : 'application/json', ...headers },
  });
const loginOk = (cookie = 'abc') => resposta(302, undefined, { location: '/', 'set-cookie': `psl_auth=${cookie}; HttpOnly; Secure; Path=/` });

function fetchFalso(respostas: Array<(c: Chamada) => Response>) {
  const chamadas: Chamada[] = [];
  const f = (async (url: string, init: RequestInit = {}) => {
    const c = { url: String(url), init };
    chamadas.push(c);
    const prox = respostas.shift();
    if (!prox) throw new Error(`chamada inesperada: ${c.url}`);
    return prox(c);
  }) as unknown as typeof fetch;
  return { f, chamadas };
}

describe('criarClienteSiteAntigo', () => {
  it('faz login com form user/pass e reaproveita o cookie psl_auth', async () => {
    const { f, chamadas } = fetchFalso([() => loginOk('abc'), () => resposta(200, [{ id: 1, atualizado_em: 'x' }]), () => resposta(200, [])]);
    const cli = criarClienteSiteAntigo(CFG, f);
    expect(await cli.listarEmpresas()).toEqual([{ id: 1, atualizado_em: 'x' }]);
    expect(await cli.listarPendentes()).toEqual([]);

    expect(chamadas[0]!.url).toBe('https://site.exemplo/login');
    expect(chamadas[0]!.init.method).toBe('POST');
    expect(chamadas[0]!.init.redirect).toBe('manual');
    expect(new Headers(chamadas[0]!.init.headers).get('content-type')).toBe('application/x-www-form-urlencoded');
    expect(String(chamadas[0]!.init.body)).toBe('user=espelho-plataforma&pass=S3nh%40-Secreta');
    expect(chamadas[1]!.url).toBe('https://site.exemplo/api/empresas');
    expect(new Headers(chamadas[1]!.init.headers).get('cookie')).toBe('psl_auth=abc');
    expect(chamadas[2]!.url).toBe('https://site.exemplo/api/prospeccao/pendentes');
    expect(new Headers(chamadas[2]!.init.headers).get('cookie')).toBe('psl_auth=abc');
    expect(chamadas).toHaveLength(3);
  });

  it('refaz o login uma vez quando a sessão cai', async () => {
    const { f, chamadas } = fetchFalso([
      () => loginOk('velho'),
      () => resposta(401, { erro: 'sessão expirada' }),
      () => loginOk('novo'),
      () => resposta(200, []),
    ]);
    expect(await criarClienteSiteAntigo(CFG, f).listarEmpresas()).toEqual([]);
    expect(new Headers(chamadas[3]!.init.headers).get('cookie')).toBe('psl_auth=novo');
  });

  it('redirecionamento para /login conta como sessão caída', async () => {
    const { f } = fetchFalso([() => loginOk(), () => resposta(302, undefined, { location: '/login' }), () => loginOk(), () => resposta(200, [])]);
    expect(await criarClienteSiteAntigo(CFG, f).listarEmpresas()).toEqual([]);
  });

  it('segunda queda seguida vira SEM_ACESSO', async () => {
    const { f } = fetchFalso([() => loginOk(), () => resposta(401, {}), () => loginOk(), () => resposta(401, {})]);
    await expect(criarClienteSiteAntigo(CFG, f).listarEmpresas()).rejects.toMatchObject({ codigo: 'SEM_ACESSO' });
  });

  it('login recusado vira LOGIN_RECUSADO sem a senha na mensagem', async () => {
    const { f } = fetchFalso([() => resposta(401, '<html>Usuário ou senha incorretos.</html>')]);
    const erro = await criarClienteSiteAntigo(CFG, f).listarEmpresas().catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(ErroSiteAntigo);
    expect((erro as ErroSiteAntigo).codigo).toBe('LOGIN_RECUSADO');
    expect((erro as Error).message).not.toContain(CFG.senha);
  });

  it('403 na ficha vira SEM_ACESSO (carteira de outro consultor)', async () => {
    const { f } = fetchFalso([() => loginOk(), () => resposta(403, { erro: 'Esta empresa pertence a outra carteira.' })]);
    await expect(criarClienteSiteAntigo(CFG, f).contatosDa(7)).rejects.toMatchObject({ codigo: 'SEM_ACESSO' });
  });

  it('resposta que não é JSON vira RESPOSTA_INVALIDA', async () => {
    const { f } = fetchFalso([() => loginOk(), () => resposta(200, '<html>manutenção</html>')]);
    await expect(criarClienteSiteAntigo(CFG, f).listarEmpresas()).rejects.toMatchObject({ codigo: 'RESPOSTA_INVALIDA' });
  });

  it('5xx e erro de rede viram FORA_DO_AR', async () => {
    const { f: f5 } = fetchFalso([() => loginOk(), () => resposta(503, {})]);
    await expect(criarClienteSiteAntigo(CFG, f5).listarEmpresas()).rejects.toMatchObject({ codigo: 'FORA_DO_AR' });
    const { f: fRede } = fetchFalso([
      () => {
        throw new TypeError('fetch failed');
      },
    ]);
    await expect(criarClienteSiteAntigo(CFG, fRede).listarEmpresas()).rejects.toMatchObject({ codigo: 'FORA_DO_AR' });
  });

  it('contatosDa lê a ficha e devolve [] quando ela não tem contatos', async () => {
    const { f, chamadas } = fetchFalso([
      () => loginOk(),
      () => resposta(200, { id: 7, contatos: [{ id: 1, data: '2026-12-01', resumo: 'ligou' }] }),
      () => resposta(200, { id: 8 }),
    ]);
    const cli = criarClienteSiteAntigo(CFG, f);
    expect(await cli.contatosDa(7)).toEqual([{ id: 1, data: '2026-12-01', resumo: 'ligou' }]);
    expect(await cli.contatosDa(8)).toEqual([]);
    expect(chamadas[1]!.url).toBe('https://site.exemplo/api/empresas/7');
  });
});
