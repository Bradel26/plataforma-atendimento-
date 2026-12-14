import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ehRegravacaoDiaria, rodarEspelhoDaOrganizacao, rodarEspelhoDasOrganizacoes } from './espelho.agendador';

/*
 * Quem entra na rodada do espelho: só com as três variáveis do site, só a
 * organização ativa que já tem cartões Starlink (há uma única configuração de
 * site), uma rodada por vez (trava no Redis) e no contexto do ADMIN ativo mais
 * antigo (as políticas de visibilidade exigem usuário).
 */

const { ambiente, org, rodar, redis, contexto } = vi.hoisted(() => ({
  ambiente: {} as { SITE_ANTIGO_URL?: string; SITE_ANTIGO_USUARIO?: string; SITE_ANTIGO_SENHA?: string; ESPELHO_ORGANIZACAO_ID?: string; ESPELHO_GRAVAR: boolean },
  org: { id: 'org-1', ativa: true, temStarlink: true, admin: { id: 'u-admin', perfil: 'ADMIN' } as { id: string; perfil: string } | null },
  rodar: vi.fn(async () => ({ simulacao: true, empresasDela: 3, criados: 1, atualizados: 1, arquivados: 0, contatosNovos: 0, pendentesNovos: 0, pendentesRemovidos: 0, ambiguos: 0, semResponsavel: [] })),
  redis: { set: vi.fn(async () => 'OK' as string | null), del: vi.fn(async () => 1) },
  contexto: { usuario: null as unknown },
}));

vi.mock('../../../env', () => ({ env: ambiente }));
vi.mock('../../../lib/prisma', () => ({
  prismaSemIsolamento: {
    organizacao: {
      findMany: vi.fn(async ({ where }: { where: { id?: string; ativa?: boolean; credenciamentos?: { some: { operacao: string } } } }) => {
        if (where.ativa !== true || !org.ativa) return [];
        if (where.id !== undefined && where.id !== org.id) return [];
        if (where.credenciamentos?.some.operacao === 'STARLINK' && !org.temStarlink) return [];
        return [{ id: org.id }];
      }),
    },
    user: { findFirst: vi.fn(async () => org.admin) },
  },
}));
vi.mock('../../../lib/redis', () => ({ redis }));
vi.mock('../../../lib/tenant', () => ({
  comOrganizacao: (_id: string, fn: () => unknown, usuario?: unknown) => {
    contexto.usuario = usuario;
    return fn();
  },
  semOrganizacao: (_motivo: string, fn: () => unknown) => fn(),
}));
vi.mock('../../../lib/redacao', () => ({ registrarErro: vi.fn() }));
vi.mock('./cliente', () => ({ criarClienteSiteAntigo: vi.fn(() => ({})) }));
vi.mock('./espelho.service', () => ({ rodarEspelho: rodar }));

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(ambiente, { SITE_ANTIGO_URL: 'https://site.exemplo', SITE_ANTIGO_USUARIO: 'espelho', SITE_ANTIGO_SENHA: 'x', ESPELHO_ORGANIZACAO_ID: 'org-1', ESPELHO_GRAVAR: false });
  org.ativa = true;
  org.temStarlink = true;
  org.admin = { id: 'u-admin', perfil: 'ADMIN' };
  redis.set.mockResolvedValue('OK');
  contexto.usuario = null;
});

describe('rodarEspelhoDasOrganizacoes', () => {
  it('roda a organização com cartões Starlink, como o ADMIN, simulando enquanto ESPELHO_GRAVAR=false', async () => {
    await rodarEspelhoDasOrganizacoes();
    expect(rodar).toHaveBeenCalledWith(expect.anything(), { gravar: false });
    expect(contexto.usuario).toEqual({ id: 'u-admin', perfil: 'ADMIN' });
    expect(redis.del).toHaveBeenCalled();
  });

  it('sem as três variáveis não roda', async () => {
    delete ambiente.SITE_ANTIGO_SENHA;
    await rodarEspelhoDasOrganizacoes();
    expect(rodar).not.toHaveBeenCalled();
  });

  it('sem ESPELHO_ORGANIZACAO_ID não roda', async () => {
    delete ambiente.ESPELHO_ORGANIZACAO_ID;
    await rodarEspelhoDasOrganizacoes();
    expect(rodar).not.toHaveBeenCalled();
  });

  it('só a organização configurada roda (outra com Starlink fica de fora)', async () => {
    ambiente.ESPELHO_ORGANIZACAO_ID = 'org-dona-do-site';
    await rodarEspelhoDasOrganizacoes();
    expect(rodar).not.toHaveBeenCalled();
  });

  it('"Rodar agora" de outra organização é recusado', async () => {
    await expect(rodarEspelhoDaOrganizacao('org-intrusa')).rejects.toMatchObject({ codigo: 'ESPELHO_OUTRA_ORGANIZACAO' });
    expect(rodar).not.toHaveBeenCalled();
    expect(redis.set).not.toHaveBeenCalled();
  });

  it('trava ocupada não roda', async () => {
    redis.set.mockResolvedValue(null);
    await rodarEspelhoDasOrganizacoes();
    expect(rodar).not.toHaveBeenCalled();
  });

  it('organização sem cartões Starlink não roda', async () => {
    org.temStarlink = false;
    await rodarEspelhoDasOrganizacoes();
    expect(rodar).not.toHaveBeenCalled();
  });

  it('organização sem ADMIN ativo não roda', async () => {
    org.admin = null;
    await rodarEspelhoDasOrganizacoes();
    expect(rodar).not.toHaveBeenCalled();
  });

  it('ESPELHO_GRAVAR=true grava', async () => {
    ambiente.ESPELHO_GRAVAR = true;
    await rodarEspelhoDasOrganizacoes();
    expect(rodar).toHaveBeenCalledWith(expect.anything(), { gravar: true });
  });

  it('falha da rodada não escapa e solta a trava', async () => {
    rodar.mockRejectedValueOnce(new Error('FORA_DO_AR'));
    await expect(rodarEspelhoDasOrganizacoes()).resolves.toBeUndefined();
    expect(redis.del).toHaveBeenCalled();
  });
});

describe('ehRegravacaoDiaria — uma rodada por dia regrava tudo (fichas que ela muda sem mudar a data)', () => {
  it('03:10 em São Paulo (06:10 UTC): sim', () => expect(ehRegravacaoDiaria(new Date('2026-12-11T06:10:00Z'))).toBe(true));
  it('03:00 em ponto: sim', () => expect(ehRegravacaoDiaria(new Date('2026-12-11T06:00:00Z'))).toBe(true));
  it('03:30: não (a rodada seguinte já é outra meia hora)', () => expect(ehRegravacaoDiaria(new Date('2026-12-11T06:30:00Z'))).toBe(false));
  it('02:59: não', () => expect(ehRegravacaoDiaria(new Date('2026-12-11T05:59:00Z'))).toBe(false));
  it('15:10 (meio da tarde): não', () => expect(ehRegravacaoDiaria(new Date('2026-12-11T18:10:00Z'))).toBe(false));
});
