import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { aprovarPendente, descartarPendentes, importarPendentes, rodarVarredura } from './varredura.service';

/*
 * Varredura diária sem internet nem banco: o Google Places e o prisma são
 * simulados. Cobre a chave ausente, o lote de 10 cidades com o termo do dia, os
 * filtros (grandes redes, outro estado, já na base), a fila sem repetidos, o
 * avanço do cursor e a aprovação/descarte com trava contra clique duplo.
 */

const { ambiente, estado, pendente, criarVinculo } = vi.hoisted(() => ({
  ambiente: {} as { SERPER_API_KEY?: string; PLACES_API_KEY?: string },
  estado: {
    upsert: vi.fn(async () => ({ cursor: 0, termoIdx: 0 })),
    update: vi.fn(async () => ({})),
  },
  pendente: {
    createMany: vi.fn(async (_a: { data: unknown[] }) => ({ count: 1 })),
    updateMany: vi.fn(async (_a: unknown) => ({ count: 1 })),
    update: vi.fn(async () => ({})),
    findFirst: vi.fn(async () => ({
      id: 'p-1', nome: 'Sat Norte', telefone: '(94) 3322-1100', cidade: 'Marabá', uf: 'PA', site: '', fonte: 'https://maps.google.com/?cid=1',
      tipo: 'Loja', perfil: '', encontradoEm: new Date('2026-12-09T09:01:00Z'), origem: 'VARREDURA',
    })),
  },
  criarVinculo: vi.fn(async () => ({ id: 'v-1' })),
}));

vi.mock('../../../env', () => ({ env: ambiente }));
vi.mock('../../../lib/tenant', () => ({ organizacaoAtual: () => 'org-1', usuarioAtual: () => ({ id: 'u-1', perfil: 'COMERCIAL' }) }));
vi.mock('../../esteira/vinculos.service', () => ({ criarVinculo, editarCampos: vi.fn(async () => ({})) }));
vi.mock('../../../lib/prisma', () => ({
  prisma: {
    contact: { findMany: vi.fn(async () => [{ nome: 'Fulano', telefone: '(94) 99123-4567', cidade: 'Marabá' }]) },
    account: { findMany: vi.fn(async () => []) },
    prospeccaoVarredura: estado,
    prospeccaoPendente: pendente,
  },
}));

const fetchOriginal = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = fetchOriginal;
});
beforeEach(() => {
  vi.clearAllMocks();
  delete ambiente.SERPER_API_KEY;
  delete ambiente.PLACES_API_KEY;
});

const lugar = (nome: string, endereco: string, tel = '') => ({ displayName: { text: nome }, formattedAddress: endereco, nationalPhoneNumber: tel });

describe('rodarVarredura', () => {
  it('sem chave: 503 e não chama a web', async () => {
    const chamada = vi.fn();
    globalThis.fetch = chamada as never;
    await expect(rodarVarredura()).rejects.toMatchObject({ status: 503, code: 'PROSPECCAO_SEM_CHAVE' });
    expect(chamada).not.toHaveBeenCalled();
  });

  it('pesquisa 10 cidades com o termo do dia, filtra, enfileira sem repetidos e avança o cursor', async () => {
    ambiente.PLACES_API_KEY = 'chave-google-123';
    const chamada = vi.fn(async (_url: string, init: RequestInit) => {
      const q = JSON.parse(String(init.body)).textQuery as string;
      const places = q.includes('Abaetetuba')
        ? [
            lugar('Magazine Luiza', 'Rua X, Abaetetuba - PA'),
            lugar('Antena em Palmas', 'Rua Y, Palmas - TO'),
            lugar('Fulano Antenas', 'Rua Z, Marabá - PA', '(94) 99123-4567'),
            lugar('Sat Norte', 'Rua W, Abaetetuba - PA', '(91) 3322-1100'),
          ]
        : [];
      return { ok: true, status: 200, json: async () => ({ places }) };
    });
    globalThis.fetch = chamada as never;

    const r = await rodarVarredura();

    expect(chamada).toHaveBeenCalledTimes(10);
    const primeira = JSON.parse(String((chamada.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(primeira.textQuery).toBe('revenda Starlink Abaetetuba PA');

    const dados = pendente.createMany.mock.calls[0]![0] as { data: Array<Record<string, unknown>>; skipDuplicates: boolean };
    expect(dados.skipDuplicates).toBe(true);
    expect(dados.data.map((d) => d.nome)).toEqual(['Sat Norte']);
    expect(dados.data[0]).toMatchObject({ chave: 'tel:9133221100', cidade: 'Abaetetuba', uf: 'PA', origem: 'VARREDURA', termo: 'revenda Starlink' });

    expect(estado.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ cursor: 10, termoIdx: 1, ultimaEm: expect.any(Date) }) }),
    );
    expect(r).toMatchObject({ buscas: 10, novos: 1, jaNaBase: 1, excluidos: 1, erros: 0, termo: 'revenda Starlink' });
  });

  it('uma cidade com erro não derruba as outras', async () => {
    ambiente.PLACES_API_KEY = 'chave-google-123';
    let n = 0;
    globalThis.fetch = vi.fn(async () => {
      n += 1;
      if (n === 1) return { ok: false, status: 500, json: async () => ({}) };
      return { ok: true, status: 200, json: async () => ({ places: [] }) };
    }) as never;
    const r = await rodarVarredura();
    expect(r).toMatchObject({ buscas: 10, erros: 1 });
    expect(estado.update).toHaveBeenCalled();
  });
});

describe('aprovarPendente', () => {
  it('reserva o pendente antes de cadastrar e grava o cartão criado', async () => {
    const r = await aprovarPendente('p-1');
    expect(pendente.updateMany).toHaveBeenCalledWith({
      where: { id: 'p-1', aprovadoEm: null, descartadoEm: null },
      data: { aprovadoEm: expect.any(Date) },
    });
    expect(criarVinculo).toHaveBeenCalledWith('STARLINK', expect.objectContaining({ nome: 'Sat Norte', responsavelId: 'u-1', tipoCaptacao: 'PROSPECCAO_ATIVA' }));
    expect(pendente.update).toHaveBeenCalledWith({ where: { id: 'p-1' }, data: { vinculoId: 'v-1' } });
    expect(r).toEqual({ vinculoId: 'v-1' });
  });

  it('já aprovado ou descartado (clique duplo, outra pessoa): 409 sem criar cartão', async () => {
    pendente.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(aprovarPendente('p-1')).rejects.toMatchObject({ status: 409, code: 'PENDENTE_JA_REVISADO' });
    expect(criarVinculo).not.toHaveBeenCalled();
  });

  it('se o cadastro falhar, o pendente volta para a fila', async () => {
    criarVinculo.mockRejectedValueOnce(new Error('falhou'));
    await expect(aprovarPendente('p-1')).rejects.toThrow('falhou');
    expect(pendente.update).toHaveBeenCalledWith({ where: { id: 'p-1' }, data: { aprovadoEm: null } });
  });
});

describe('descartarPendentes', () => {
  it('descarta só o que ainda está na fila e guarda quem descartou', async () => {
    pendente.updateMany.mockResolvedValueOnce({ count: 2 });
    const r = await descartarPendentes(['p-1', 'p-2']);
    expect(pendente.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['p-1', 'p-2'] }, aprovadoEm: null, descartadoEm: null },
      data: { descartadoEm: expect.any(Date), descartadoPor: 'u-1' },
    });
    expect(r).toEqual({ descartados: 2 });
  });
});

describe('importarPendentes', () => {
  it('traz a fila do site antigo com a data original, sem quem já está na base nem repetidos', async () => {
    pendente.createMany.mockResolvedValueOnce({ count: 1 });
    const r = await importarPendentes([
      { nome: 'Sat Norte', cidade: 'Abaetetuba', uf: 'pa', telefone: '(91) 3322-1100', encontradoEm: '2026-12-01T09:01:00Z', fonte: 'javascript:x' },
      { nome: 'Sat Norte filial', cidade: 'Abaetetuba', uf: 'PA', telefone: '91 3322-1100' },
      { nome: 'Fulano', cidade: 'Marabá', uf: 'PA', telefone: '(94) 99123-4567' },
    ]);
    const dados = pendente.createMany.mock.calls[0]![0] as { data: Array<Record<string, unknown>>; skipDuplicates: boolean };
    expect(dados.skipDuplicates).toBe(true);
    expect(dados.data).toHaveLength(1);
    expect(dados.data[0]).toMatchObject({ nome: 'Sat Norte', uf: 'PA', origem: 'SITE_ANTIGO', fonte: '', encontradoEm: new Date('2026-12-01T09:01:00Z') });
    expect(r).toEqual({ recebidos: 3, importados: 1, jaNaBase: 1, repetidos: 1 });
  });
});

describe('aprovarPendente depois de criar o cartão', () => {
  it('se só a anotação do cartão falhar, o achado não volta para a fila (evita cartão em dobro)', async () => {
    pendente.update.mockRejectedValueOnce(new Error('banco caiu'));
    await expect(aprovarPendente('p-1')).resolves.toEqual({ vinculoId: 'v-1' });
    expect(pendente.update).not.toHaveBeenCalledWith({ where: { id: 'p-1' }, data: { aprovadoEm: null } });
  });
});
