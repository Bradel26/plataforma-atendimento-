import { beforeEach, describe, expect, it, vi } from 'vitest';

const { envMock, contar } = vi.hoisted(() => ({
  envMock: { SITE_ANTIGO_URL: 'https://site', ESPELHO_GRAVAR: true, ESPELHO_ORGANIZACAO_ID: 'org-1' } as Record<string, unknown>,
  contar: vi.fn(),
}));

vi.mock('../../env', () => ({ env: envMock }));
vi.mock('../../lib/tenant', () => ({ organizacaoAtual: () => 'org-1', usuarioAtual: vi.fn(), usuarioAtualOuNulo: vi.fn() }));
vi.mock('../../lib/prisma', () => ({ prisma: { espelhoVinculo: { count: contar } } }));

import { vinculoEspelhado } from './vinculos.service';
import { camposTravadosNoEspelho } from './importacao';

beforeEach(() => {
  contar.mockReset();
  envMock.ESPELHO_GRAVAR = true;
});

describe('vinculoEspelhado — o detalhe sabe se o cartão vem do site', () => {
  it('Starlink ligado ao site, com o espelho gravando: verdadeiro', async () => {
    contar.mockResolvedValue(1);
    await expect(vinculoEspelhado('STARLINK', 'c-1')).resolves.toBe(true);
    expect(contar).toHaveBeenCalledWith({ where: { credenciamentoId: 'c-1' } });
  });

  it('Starlink criado na plataforma (sem vínculo com o site): falso', async () => {
    contar.mockResolvedValue(0);
    await expect(vinculoEspelhado('STARLINK', 'c-1')).resolves.toBe(false);
  });

  it('espelho parado (ESPELHO_GRAVAR=false): falso, tudo editável', async () => {
    envMock.ESPELHO_GRAVAR = false;
    contar.mockResolvedValue(1);
    await expect(vinculoEspelhado('STARLINK', 'c-1')).resolves.toBe(false);
  });

  it('TIM: falso sem consultar o banco', async () => {
    await expect(vinculoEspelhado('TIM', 'c-1')).resolves.toBe(false);
    expect(contar).not.toHaveBeenCalled();
  });
});

describe('camposTravadosNoEspelho — o que a ficha trava num cartão espelhado', () => {
  it('Starlink: campos do site, observações e próxima ação; não os só da plataforma', () => {
    const c = camposTravadosNoEspelho('STARLINK');
    for (const k of ['statusComercial', 'pendenciaVsm', 'vsm', 'observacoes', 'proximaAcao', 'proximaAcaoEm']) expect(c).toContain(k);
    for (const k of ['tipoCaptacao', 'mei', 'altCnae', 'responsavelId']) expect(c).not.toContain(k);
  });

  it('TIM: nada', () => expect(camposTravadosNoEspelho('TIM')).toEqual([]));
});
