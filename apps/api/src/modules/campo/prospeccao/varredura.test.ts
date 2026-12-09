import { describe, expect, it } from 'vitest';
import { alvosDaVarredura, chaveDoPendente, horaDaVarredura, loteDaVarredura, normalizarPlaceGoogle, TERMOS_DA_VARREDURA } from './varredura';

describe('alvosDaVarredura', () => {
  it('intercala os estados (uma cidade de cada UF por vez) na ordem PA, TO, MA, GO', () => {
    const municipios = {
      'GO|anapolis': { municipio: 'Anápolis' },
      'PA|abaetetuba': { municipio: 'Abaetetuba' },
      'PA|belem': { municipio: 'Belém' },
      'TO|palmas': { municipio: 'Palmas' },
      'MA|imperatriz': { municipio: 'Imperatriz' },
    };
    expect(alvosDaVarredura(municipios)).toEqual([
      { municipio: 'Abaetetuba', uf: 'PA' },
      { municipio: 'Palmas', uf: 'TO' },
      { municipio: 'Imperatriz', uf: 'MA' },
      { municipio: 'Anápolis', uf: 'GO' },
      { municipio: 'Belém', uf: 'PA' },
    ]);
  });

  it('cobre as 745 cidades do mapa', async () => {
    const geo = (await import('../mapa/geo-indice.json')).default as { municipios: Record<string, { municipio: string }> };
    expect(alvosDaVarredura(geo.municipios)).toHaveLength(745);
  });
});

describe('loteDaVarredura', () => {
  const alvos = Array.from({ length: 25 }, (_, i) => ({ municipio: `C${i}`, uf: 'PA' }));

  it('pega 10 cidades a partir do cursor e avança', () => {
    const r = loteDaVarredura(alvos, 0, 0, 10);
    expect(r.lote.map((a) => a.municipio)).toEqual(['C0', 'C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'C8', 'C9']);
    expect(r.novoCursor).toBe(10);
    expect(r.termo).toBe(TERMOS_DA_VARREDURA[0]);
    expect(r.novoTermoIdx).toBe(1);
  });

  it('dá a volta no fim da lista e no fim dos termos', () => {
    const r = loteDaVarredura(alvos, 20, TERMOS_DA_VARREDURA.length - 1, 10);
    expect(r.lote.map((a) => a.municipio)).toEqual(['C20', 'C21', 'C22', 'C23', 'C24', 'C0', 'C1', 'C2', 'C3', 'C4']);
    expect(r.novoCursor).toBe(5);
    expect(r.novoTermoIdx).toBe(0);
  });

  it('cursor fora da lista (a lista encolheu) recomeça do resto', () => {
    expect(loteDaVarredura(alvos, 30, 0, 2).lote.map((a) => a.municipio)).toEqual(['C5', 'C6']);
  });
});

describe('chaveDoPendente', () => {
  it('telefone vence o nome; sem telefone usa nome + cidade sem acento', () => {
    expect(chaveDoPendente('Loja X', 'Marabá', '(94) 99123-4567')).toBe(chaveDoPendente('Outra', 'Belém', '+55 94 9123-4567'));
    expect(chaveDoPendente('Antena Sul', 'Marabá', '')).toBe(chaveDoPendente('ANTENA SUL ', 'maraba', ''));
    expect(chaveDoPendente('Antena Sul', 'Marabá', '')).not.toBe(chaveDoPendente('Antena Sul', 'Belém', ''));
  });
});

describe('normalizarPlaceGoogle', () => {
  it('lê o resultado do Google Places (Text Search) no formato do candidato', () => {
    const c = normalizarPlaceGoogle({
      id: 'ChIJ123',
      displayName: { text: 'Sat Antenas' },
      formattedAddress: 'R. A, 10 - Centro, Marabá - PA, 68500-000, Brasil',
      nationalPhoneNumber: '(94) 99123-4567',
      websiteUri: 'javascript:alert(1)',
      googleMapsUri: 'https://maps.google.com/?cid=1',
      location: { latitude: -5.3, longitude: -49.1 },
      addressComponents: [
        { longText: 'Marabá', shortText: 'Marabá', types: ['administrative_area_level_2', 'political'] },
        { longText: 'Pará', shortText: 'PA', types: ['administrative_area_level_1', 'political'] },
      ],
      primaryTypeDisplayName: { text: 'Loja de eletrônicos' },
    });
    expect(c).toMatchObject({
      nome: 'Sat Antenas',
      tipo: 'Loja de eletrônicos',
      cidade: 'Marabá',
      uf: 'PA',
      telefone: '(94) 99123-4567',
      whatsapp: true,
      site: '',
      fonte: 'https://maps.google.com/?cid=1',
      lat: -5.3,
      lng: -49.1,
      origem: 'MAPS',
      rede: null,
    });
  });

  it('sem componentes de endereço, tira cidade/UF do endereço por extenso', () => {
    const c = normalizarPlaceGoogle({ displayName: { text: 'X' }, formattedAddress: 'Av. B - Centro, Palmas - TO, 77000-000' });
    expect([c.cidade, c.uf]).toEqual(['Palmas', 'TO']);
  });
});

describe('horaDaVarredura', () => {
  const brt = (iso: string) => new Date(`${iso}-03:00`);
  it('roda a partir das 06:00 de Brasília, uma vez por dia', () => {
    expect(horaDaVarredura(brt('2026-12-09T05:59:00'), null)).toBe(false);
    expect(horaDaVarredura(brt('2026-12-09T06:00:00'), null)).toBe(true);
    expect(horaDaVarredura(brt('2026-12-09T15:00:00'), brt('2026-12-09T06:01:00'))).toBe(false);
    expect(horaDaVarredura(brt('2026-12-10T06:30:00'), brt('2026-12-09T06:01:00'))).toBe(true);
  });

  it('o "Rodar agora" de ontem à noite não pula a de hoje', () => {
    expect(horaDaVarredura(brt('2026-12-10T06:00:00'), brt('2026-12-09T23:30:00'))).toBe(true);
  });
});
