import { beforeEach, describe, expect, it, vi } from 'vitest';
import { chaveDoAgenteConfere, organizacaoDasPlanilhas, sincronizarPlanilhasDaOrganizacao } from './planilhas.agente';

/*
 * Quem pode enviar e onde grava: a chave do agente confere em tempo constante;
 * os dados só entram na organização configurada, como o ADMIN ativo mais
 * antigo, uma rodada por vez, e gravam só com PLANILHAS_GRAVAR=true.
 */

const { ambiente, admin, redis, contexto, sincronizar } = vi.hoisted(() => ({
  ambiente: {} as { PLANILHAS_TOKEN?: string; PLANILHAS_ORGANIZACAO_ID?: string; ESPELHO_ORGANIZACAO_ID?: string; PLANILHAS_GRAVAR: boolean },
  admin: { valor: { id: 'u-admin', perfil: 'ADMIN' } as { id: string; perfil: string } | null },
  redis: { set: vi.fn(async () => 'OK' as string | null), del: vi.fn(async () => 1) },
  contexto: { organizacao: null as string | null, usuario: null as unknown },
  sincronizar: vi.fn(async (tipo: string, _arquivo: unknown, _opcoes: unknown) => ({ arquivo: tipo })),
}));

vi.mock('../../../env', () => ({ env: ambiente }));
vi.mock('../../../lib/prisma', () => ({ prismaSemIsolamento: { user: { findFirst: vi.fn(async () => admin.valor) } } }));
vi.mock('../../../lib/redis', () => ({ redis }));
vi.mock('../../../lib/tenant', () => ({
  comOrganizacao: (id: string, fn: () => unknown, usuario?: unknown) => {
    contexto.organizacao = id;
    contexto.usuario = usuario;
    return fn();
  },
  semOrganizacao: (_motivo: string, fn: () => unknown) => fn(),
}));
vi.mock('./sincronizacao.service', () => ({ sincronizarPlanilha: sincronizar }));

const CHAVE = 'k'.repeat(40);
const arquivo = { buffer: Buffer.from('x'), nome: 'x.xlsx' };

beforeEach(() => {
  vi.clearAllMocks();
  for (const k of Object.keys(ambiente)) delete (ambiente as Record<string, unknown>)[k];
  Object.assign(ambiente, { PLANILHAS_TOKEN: CHAVE, ESPELHO_ORGANIZACAO_ID: 'org-1', PLANILHAS_GRAVAR: false });
  admin.valor = { id: 'u-admin', perfil: 'ADMIN' };
  redis.set.mockResolvedValue('OK');
});

describe('chave do agente', () => {
  it('confere só a chave configurada; sem chave configurada, nada confere', () => {
    expect(chaveDoAgenteConfere(CHAVE)).toBe(true);
    expect(chaveDoAgenteConfere(`${CHAVE}x`)).toBe(false);
    expect(chaveDoAgenteConfere(undefined)).toBe(false);
    delete ambiente.PLANILHAS_TOKEN;
    expect(chaveDoAgenteConfere(CHAVE)).toBe(false);
  });

  it('organização: a das planilhas, ou a do espelho', () => {
    expect(organizacaoDasPlanilhas()).toBe('org-1');
    ambiente.PLANILHAS_ORGANIZACAO_ID = 'org-2';
    expect(organizacaoDasPlanilhas()).toBe('org-2');
  });
});

describe('sincronizarPlanilhasDaOrganizacao', () => {
  it('roda o consolidado antes da Vivensis, como o ADMIN, simulando enquanto PLANILHAS_GRAVAR=false', async () => {
    const r = await sincronizarPlanilhasDaOrganizacao('org-1', { VIVENSIS: arquivo, CONSOLIDADO: arquivo });
    expect(sincronizar.mock.calls.map((c) => [c[0], c[2]])).toEqual([
      ['CONSOLIDADO', { gravar: false, forcar: false }],
      ['VIVENSIS', { gravar: false, forcar: false }],
    ]);
    expect(r).toEqual([{ arquivo: 'CONSOLIDADO' }, { arquivo: 'VIVENSIS' }]);
    expect(contexto).toMatchObject({ organizacao: 'org-1', usuario: { id: 'u-admin', perfil: 'ADMIN' } });
    expect(redis.del).toHaveBeenCalled();
  });

  it('PLANILHAS_GRAVAR=true grava', async () => {
    ambiente.PLANILHAS_GRAVAR = true;
    await sincronizarPlanilhasDaOrganizacao('org-1', { CONSOLIDADO: arquivo }, true);
    expect(sincronizar).toHaveBeenCalledWith('CONSOLIDADO', arquivo, { gravar: true, forcar: true });
  });

  it('outra organização, sem configuração, sem admin ou já rodando: não roda', async () => {
    await expect(sincronizarPlanilhasDaOrganizacao('org-x', { CONSOLIDADO: arquivo })).rejects.toMatchObject({ codigo: 'PLANILHAS_OUTRA_ORGANIZACAO' });
    redis.set.mockResolvedValueOnce(null);
    await expect(sincronizarPlanilhasDaOrganizacao('org-1', { CONSOLIDADO: arquivo })).rejects.toMatchObject({ codigo: 'PLANILHAS_RODANDO' });
    admin.valor = null;
    await expect(sincronizarPlanilhasDaOrganizacao('org-1', { CONSOLIDADO: arquivo })).rejects.toMatchObject({ codigo: 'PLANILHAS_SEM_ADMIN' });
    delete ambiente.ESPELHO_ORGANIZACAO_ID;
    await expect(sincronizarPlanilhasDaOrganizacao('org-1', { CONSOLIDADO: arquivo })).rejects.toMatchObject({ codigo: 'PLANILHAS_SEM_CONFIG' });
    expect(sincronizar).not.toHaveBeenCalled();
  });
});
