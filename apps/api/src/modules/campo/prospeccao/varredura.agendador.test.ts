import { beforeEach, describe, expect, it, vi } from 'vitest';
import { rodarVarredurasDoDia } from './varredura.agendador';

/*
 * Quem entra na rodada diária. A tabela usuarios_operacoes guarda só exceções
 * de acesso (sem linha = EDIÇÃO), então uma organização em que ninguém tem
 * exceção na Starlink também precisa ser varrida. O banco simulado aplica o
 * filtro de verdade: se a consulta exigir linha em usuarios_operacoes, a
 * organização some.
 */

const { org, varredura, fontes } = vi.hoisted(() => ({
  org: { id: 'org-1', ativa: true, excecoesStarlink: 0 },
  fontes: { maps: false, receita: true },
  varredura: { rodar: vi.fn(async () => ({ novos: 3, buscas: 10, termo: 'starlink' })) },
}));

vi.mock('../../../lib/prisma', () => ({
  prismaSemIsolamento: {
    organizacao: {
      findMany: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
        if (where.ativa === true && !org.ativa) return [];
        if ('usuarios' in where && org.excecoesStarlink === 0) return [];
        return [{ id: org.id }];
      }),
    },
    prospeccaoVarredura: { findUnique: vi.fn(async () => null), update: vi.fn(async () => ({})) },
  },
}));
vi.mock('../../../lib/redis', () => ({ redis: { set: vi.fn(async () => 'OK'), del: vi.fn(async () => 1) } }));
vi.mock('../../../lib/tenant', () => ({
  comOrganizacao: (_id: string, fn: () => unknown) => fn(),
  semOrganizacao: (_motivo: string, fn: () => unknown) => fn(),
}));
vi.mock('../../../lib/redacao', () => ({ registrarErro: vi.fn() }));
vi.mock('./varredura.service', () => ({
  fontesDaVarredura: vi.fn(async () => fontes),
  rodarVarredura: varredura.rodar,
  travaDaVarredura: (id: string) => `trava:${id}`,
}));

const MEIO_DIA_EM_BRASILIA = new Date('2026-12-09T15:00:00Z');

beforeEach(() => {
  vi.clearAllMocks();
  org.ativa = true;
  org.excecoesStarlink = 0;
  fontes.receita = true;
});

describe('rodarVarredurasDoDia', () => {
  it('varre a organização mesmo sem exceção de acesso na Starlink (sem linha = EDIÇÃO)', async () => {
    await rodarVarredurasDoDia(MEIO_DIA_EM_BRASILIA);
    expect(varredura.rodar).toHaveBeenCalledTimes(1);
  });

  it('não varre organização desativada', async () => {
    org.ativa = false;
    await rodarVarredurasDoDia(MEIO_DIA_EM_BRASILIA);
    expect(varredura.rodar).not.toHaveBeenCalled();
  });

  it('não varre sem fonte (base da Receita não importada e sem chave do Maps)', async () => {
    fontes.receita = false;
    await rodarVarredurasDoDia(MEIO_DIA_EM_BRASILIA);
    expect(varredura.rodar).not.toHaveBeenCalled();
  });
});
