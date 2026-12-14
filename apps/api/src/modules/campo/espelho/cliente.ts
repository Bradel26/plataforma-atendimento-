/**
 * Cliente SOMENTE LEITURA do site de prospecção da Luisa (Cloudflare Worker).
 *
 * Só faz `POST /login` (formulário user/pass, devolve o cookie `psl_auth`) e
 * `GET` nas rotas de leitura. Reaproveita a sessão entre chamadas; se ela cair
 * (401 ou redirecionamento para /login) refaz o login uma vez. A senha nunca
 * entra em mensagem de erro nem em log.
 */

import type { DashboardDela } from "../painel/conferencia";

export type EmpresaSiteAntigo = { id: number; atualizado_em: string; [campo: string]: unknown };

export type ContatoSiteAntigo = {
  id: number;
  data: string | null;
  tipo: string | null;
  responsavel: string | null;
  resumo: string | null;
  proxima_acao: string | null;
  proxima_acao_data: string | null;
  criado_por?: string | null;
};

export type PendenteSiteAntigo = {
  id: number;
  nome: string;
  tipo: string | null;
  endereco: string | null;
  cidade: string;
  uf: string;
  telefone: string | null;
  whatsapp: string | null;
  site: string | null;
  fonte: string | null;
  lat: number | null;
  lng: number | null;
  chave: string | null;
  encontrado_em: string;
  microrregiao: string | null;
  responsavel: string | null;
};

export type ClienteSiteAntigo = {
  listarEmpresas(): Promise<EmpresaSiteAntigo[]>;
  /** Histórico de contatos de uma empresa (vem na ficha: GET /api/empresas/:id). */
  contatosDa(id: number): Promise<ContatoSiteAntigo[]>;
  listarPendentes(): Promise<PendenteSiteAntigo[]>;
  /** Números do Dashboard dela (GET /api/dashboard), para a conferência. */
  dashboard(): Promise<DashboardDela>;
};

export type CodigoErroSiteAntigo = 'LOGIN_RECUSADO' | 'SEM_ACESSO' | 'FORA_DO_AR' | 'RESPOSTA_INVALIDA';

export class ErroSiteAntigo extends Error {
  constructor(
    readonly codigo: CodigoErroSiteAntigo,
    mensagem: string,
  ) {
    super(mensagem);
    this.name = 'ErroSiteAntigo';
  }
}

const TEMPO_LIMITE_MS = 30_000;
const COOKIE = 'psl_auth';

/** Sessão caída: 401, ou o site mandando de volta para a tela de login. */
const sessaoCaiu = (r: Response) =>
  r.status === 401 || ((r.status === 301 || r.status === 302 || r.status === 303) && (r.headers.get('location') ?? '').includes('/login'));

export function criarClienteSiteAntigo(
  cfg: { url: string; usuario: string; senha: string },
  f: typeof fetch = fetch,
): ClienteSiteAntigo {
  const base = cfg.url.replace(/\/+$/, '');
  let cookie: string | null = null;

  async function chamar(caminho: string, init: RequestInit): Promise<Response> {
    try {
      return await f(`${base}${caminho}`, { ...init, redirect: 'manual', signal: AbortSignal.timeout(TEMPO_LIMITE_MS) });
    } catch {
      throw new ErroSiteAntigo('FORA_DO_AR', `Site de prospecção fora do ar (${caminho})`);
    }
  }

  async function entrar(): Promise<void> {
    const r = await chamar('/login', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ user: cfg.usuario, pass: cfg.senha }).toString(),
    });
    const valor = /(?:^|[,;]\s*)psl_auth=([^;,\s]+)/.exec(r.headers.get('set-cookie') ?? '')?.[1];
    if (r.status >= 500) throw new ErroSiteAntigo('FORA_DO_AR', `Site de prospecção respondeu ${r.status} no login`);
    if (!valor) throw new ErroSiteAntigo('LOGIN_RECUSADO', `Login no site de prospecção recusado para "${cfg.usuario}" (${r.status})`);
    cookie = `${COOKIE}=${valor}`;
  }

  async function ler<T>(caminho: string): Promise<T> {
    for (let tentativa = 0; tentativa < 2; tentativa += 1) {
      if (!cookie) await entrar();
      const r = await chamar(caminho, { method: 'GET', headers: { cookie: cookie!, accept: 'application/json' } });
      if (sessaoCaiu(r)) {
        cookie = null;
        continue;
      }
      if (r.status === 403) throw new ErroSiteAntigo('SEM_ACESSO', `Sem acesso a ${caminho} no site de prospecção (403)`);
      if (r.status >= 500) throw new ErroSiteAntigo('FORA_DO_AR', `Site de prospecção respondeu ${r.status} em ${caminho}`);
      if (!r.ok) throw new ErroSiteAntigo('RESPOSTA_INVALIDA', `Site de prospecção respondeu ${r.status} em ${caminho}`);
      try {
        return (await r.json()) as T;
      } catch {
        throw new ErroSiteAntigo('RESPOSTA_INVALIDA', `Resposta de ${caminho} não é JSON`);
      }
    }
    throw new ErroSiteAntigo('SEM_ACESSO', `Sessão no site de prospecção recusada duas vezes em ${caminho}`);
  }

  return {
    listarEmpresas: () => ler<EmpresaSiteAntigo[]>('/api/empresas'),
    contatosDa: async (id) => (await ler<{ contatos?: ContatoSiteAntigo[] }>(`/api/empresas/${id}`)).contatos ?? [],
    listarPendentes: () => ler<PendenteSiteAntigo[]>('/api/prospeccao/pendentes'),
    dashboard: () => ler<DashboardDela>('/api/dashboard'),
  };
}
