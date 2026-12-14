import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buscar, cadastrarAchado, excluirPesquisa } from './prospeccao.service';

/*
 * Busca da prospecção sem internet nem banco: o Serper e o prisma são simulados.
 * Cobre a chave ausente (503 sem chamar ninguém), o filtro de grandes redes e de
 * estado, o "já na base" e a gravação no histórico.
 */

const { ambiente, upsert, deleteMany, usuario, buscarNaReceita, criarVinculo } = vi.hoisted(() => ({
  buscarNaReceita: vi.fn(async () => [
    {
      nome: 'Sat Norte', tipo: 'Telecomunicações (outras)', endereco: '', cidade: 'Marabá', uf: 'PA', telefone: '(94) 3322-1100',
      whatsapp: false, site: '', fonte: '', rede: null, handle: null, lat: null, lng: null, origem: 'RECEITA', perfil: 'Telecom / internet',
      jaNaBase: false, cnpj: '12345678000195', razaoSocial: 'SAT NORTE LTDA', email: '',
    },
  ]),
  criarVinculo: vi.fn(async () => ({ id: 'v-1' })),
  ambiente: {} as { SERPER_API_KEY?: string; PLACES_API_KEY?: string },
  upsert: vi.fn(async () => ({ id: 'pesquisa-1' })),
  deleteMany: vi.fn(async (_a: unknown) => ({ count: 1 })),
  usuario: { id: 'u-1', perfil: 'COMERCIAL' },
}));

vi.mock('../../../env', () => ({ env: ambiente }));
vi.mock('../../../lib/tenant', () => ({ organizacaoAtual: () => 'org-1', usuarioAtual: () => usuario }));
vi.mock('../../esteira/vinculos.service', () => ({ criarVinculo, editarCampos: vi.fn(async () => ({})) }));
vi.mock('./receita.service', () => ({ buscarNaReceita, totalDaReceita: vi.fn(async () => 1) }));
vi.mock('../../../lib/prisma', () => ({
  prisma: {
    contact: { findMany: vi.fn(async () => [{ nome: 'Fulano', telefone: '(94) 99123-4567', cidade: 'Marabá' }]) },
    account: { findMany: vi.fn(async () => [{ nome: 'Antenas Norte', nomeFantasia: null, telefone: null, cidade: 'Marabá', cnpj: null }]) },
    prospeccaoPesquisa: { upsert, deleteMany },
  },
}));


const fetchOriginal = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = fetchOriginal;
});
beforeEach(() => {
  upsert.mockClear();
  delete ambiente.SERPER_API_KEY;
  delete ambiente.PLACES_API_KEY;
});

describe('buscar', () => {
  it('sem chave: 503 PROSPECCAO_SEM_CHAVE e não chama a web', async () => {
    const chamada = vi.fn();
    globalThis.fetch = chamada as never;
    await expect(buscar({ termo: 'antena', uf: 'PA', cidade: 'Marabá', escopo: 'MAPS' })).rejects.toMatchObject({
      status: 503,
      code: 'PROSPECCAO_SEM_CHAVE',
    });
    expect(chamada).not.toHaveBeenCalled();
  });

  it('tira grandes redes e outros estados, marca quem já está na base e grava o histórico', async () => {
    ambiente.SERPER_API_KEY = 'chave-de-teste-123';
    const chamada = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        places: [
          { title: 'Magazine Luiza', address: 'Rua X, Marabá - PA' },
          { title: 'Antena em Palmas', address: 'Rua Y, Palmas - TO' },
          { title: 'Antenas Norte', address: 'Rua Z, Marabá - PA' },
          { title: 'Zé Instalador', address: 'Rua W, Marabá - PA', phoneNumber: '94 99123-4567' },
          { title: 'Satélite Novo', address: 'Rua K, Marabá - PA', phoneNumber: '94 3322-1100' },
        ],
      }),
    }));
    globalThis.fetch = chamada as never;

    const r = await buscar({ termo: 'antena', uf: 'PA', cidade: 'Marabá', escopo: 'MAPS' });

    expect(chamada).toHaveBeenCalledTimes(1);
    const [url, init] = chamada.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://google.serper.dev/places');
    expect((init.headers as Record<string, string>)['X-API-KEY']).toBe('chave-de-teste-123');
    expect(JSON.parse(String(init.body))).toMatchObject({ q: 'antena Marabá PA', gl: 'br' });

    expect(r.excluidos).toBe(1);
    expect(r.resultados.map((c) => [c.nome, c.jaNaBase])).toEqual([
      ['Antenas Norte', true],
      ['Zé Instalador', true],
      ['Satélite Novo', false],
    ]);
    expect(r).toMatchObject({ total: 3, novos: 1, pesquisaId: 'pesquisa-1' });
    expect(upsert).toHaveBeenCalledTimes(1);
    // Repetir a busca de outra pessoa atualiza os resultados, mas não troca o autor
    // (o autor decide quem pode excluir a pesquisa).
    const args = (upsert.mock.calls[0] as unknown as [{ create: Record<string, unknown>; update: Record<string, unknown> }])[0];
    expect(args.create.usuarioId).toBe('u-1');
    expect(args.update).not.toHaveProperty('usuarioId');
  });

  it('a web recusando a chave vira 502 sem vazar a chave', async () => {
    ambiente.SERPER_API_KEY = 'chave-de-teste-123';
    globalThis.fetch = vi.fn(async () => ({ ok: false, status: 403, json: async () => ({ message: 'Unauthorized' }) })) as never;
    const erro = await buscar({ termo: '', uf: 'PA', cidade: '', escopo: 'MAPS' }).catch((e: unknown) => e);
    expect(erro).toMatchObject({ status: 502, code: 'PROSPECCAO_FONTE' });
    expect(String((erro as Error).message)).not.toContain('chave-de-teste');
    expect(upsert).not.toHaveBeenCalled();
  });
});

describe('buscar com o Google Places', () => {
  it('só com a chave do Google: o Maps vem do Places (cota grátis), com a chave no cabeçalho', async () => {
    ambiente.PLACES_API_KEY = 'chave-google-123';
    const chamada = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        places: [
          {
            displayName: { text: 'Satélite Novo' },
            formattedAddress: 'Rua K, Marabá - PA, 68500-000, Brasil',
            nationalPhoneNumber: '(94) 3322-1100',
          },
        ],
      }),
    }));
    globalThis.fetch = chamada as never;

    const r = await buscar({ termo: 'antena', uf: 'PA', cidade: 'Marabá', escopo: 'MAPS' });

    const [url, init] = chamada.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://places.googleapis.com/v1/places:searchText');
    const cab = init.headers as Record<string, string>;
    expect(cab['X-Goog-Api-Key']).toBe('chave-google-123');
    expect(cab['X-Goog-FieldMask']).toContain('places.nationalPhoneNumber');
    expect(JSON.parse(String(init.body))).toMatchObject({ textQuery: 'antena Marabá PA', regionCode: 'BR' });
    expect(r.resultados.map((c) => [c.nome, c.cidade, c.uf])).toEqual([['Satélite Novo', 'Marabá', 'PA']]);
  });

  it('com as duas chaves, o Maps usa o Places e as redes sociais o Serper', async () => {
    ambiente.PLACES_API_KEY = 'chave-google-123';
    ambiente.SERPER_API_KEY = 'chave-serper-123';
    const chamada = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ places: [], organic: [] }) }));
    globalThis.fetch = chamada as never;
    await buscar({ termo: '', uf: 'PA', cidade: 'Marabá', escopo: 'AMBOS' });
    expect(chamada.mock.calls.map((c) => (c as unknown as [string])[0])).toEqual([
      'https://places.googleapis.com/v1/places:searchText',
      'https://google.serper.dev/search',
    ]);
  });

  it('redes sociais sem o Serper: 503 dizendo que só o Maps está disponível', async () => {
    ambiente.PLACES_API_KEY = 'chave-google-123';
    const chamada = vi.fn();
    globalThis.fetch = chamada as never;
    await expect(buscar({ termo: '', uf: 'PA', cidade: '', escopo: 'SOCIAL' })).rejects.toMatchObject({
      status: 503,
      code: 'PROSPECCAO_SEM_REDES',
    });
    expect(chamada).not.toHaveBeenCalled();
  });

  it('"Ambos" sem o Serper busca só o Maps', async () => {
    ambiente.PLACES_API_KEY = 'chave-google-123';
    const chamada = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ places: [] }) }));
    globalThis.fetch = chamada as never;
    await buscar({ termo: '', uf: 'PA', cidade: 'Marabá', escopo: 'AMBOS' });
    expect(chamada).toHaveBeenCalledTimes(1);
  });
});

describe('buscar na Receita Federal', () => {
  it('não precisa de chave nem chama a web, e grava no histórico', async () => {
    const chamada = vi.fn();
    globalThis.fetch = chamada as never;
    const r = await buscar({ termo: 'Starlink', uf: 'PA', cidade: 'Marabá', escopo: 'RECEITA' });
    expect(chamada).not.toHaveBeenCalled();
    expect(buscarNaReceita).toHaveBeenCalledWith({ termo: 'Starlink', uf: 'PA', cidade: 'Marabá' });
    expect(r.resultados.map((c) => [c.nome, c.cnpj])).toEqual([['Sat Norte', '12345678000195']]);
    expect(upsert).toHaveBeenCalled();
  });
});

describe('cadastrarAchado com CNPJ', () => {
  it('leva o CNPJ e a razão social: o cartão já nasce com a empresa', async () => {
    await cadastrarAchado({ nome: 'Sat Norte', cnpj: '12345678000195', razaoSocial: 'SAT NORTE LTDA', email: 'a@b.com', cidade: 'Marabá', uf: 'PA' });
    expect(criarVinculo).toHaveBeenCalledWith(
      'STARLINK',
      expect.objectContaining({ nome: 'Sat Norte', cnpj: '12345678000195', empresa: 'SAT NORTE LTDA', email: 'a@b.com' }),
    );
  });
});

describe('excluirPesquisa', () => {
  beforeEach(() => deleteMany.mockClear());

  it('consultor só exclui a pesquisa que ele mesmo fez', async () => {
    usuario.perfil = 'COMERCIAL';
    await excluirPesquisa('p-1');
    expect(deleteMany).toHaveBeenCalledWith({ where: { id: 'p-1', usuarioId: 'u-1' } });
  });

  it('gestão exclui qualquer pesquisa', async () => {
    usuario.perfil = 'GESTOR';
    await excluirPesquisa('p-1');
    expect(deleteMany).toHaveBeenCalledWith({ where: { id: 'p-1' } });
  });

  it('pesquisa de outra pessoa: 404, sem dizer que existe', async () => {
    usuario.perfil = 'COMERCIAL';
    deleteMany.mockResolvedValueOnce({ count: 0 });
    await expect(excluirPesquisa('p-2')).rejects.toMatchObject({ status: 404 });
  });
});

describe('buscar por microrregião', () => {
  it('sem cidade, busca nos municípios da microrregião, guarda a microrregião e devolve o ponto do mapa', async () => {
    const r = await buscar({ termo: 'Starlink', uf: 'PA', cidade: '', microrregiao: 'Marabá', escopo: 'RECEITA' });
    const pedido = (buscarNaReceita.mock.calls.at(-1) as unknown as [{ cidades?: string[] }])[0];
    expect(pedido.cidades).toEqual(expect.arrayContaining(['Marabá', 'Abel Figueiredo']));
    const gravado = (upsert.mock.calls.at(-1) as unknown as [{ create: Record<string, unknown> }])[0].create;
    expect(gravado).toMatchObject({ microrregiao: 'Marabá' });
    expect(r.resultados[0]).toMatchObject({ microrregiao: 'Marabá' });
    expect(r.resultados[0]!.ponto).toHaveLength(2);
  });
});
