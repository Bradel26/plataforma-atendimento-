import { describe, expect, it } from 'vitest';
import {
  chaveDaPesquisa,
  extrairLocal,
  marcarJaNaBase,
  montarConsulta,
  nomeBloqueado,
  normalizarLugar,
  normalizarSocial,
  perfilProvavel,
  type Candidato,
} from './prospeccao';

describe('montarConsulta', () => {
  it('termo + cidade + UF; sem termo usa o padrão Starlink; sem cidade usa o nome do estado', () => {
    expect(montarConsulta({ termo: 'instalador de antena', cidade: 'Rio Verde', uf: 'GO' })).toBe('instalador de antena Rio Verde GO');
    expect(montarConsulta({ termo: '', cidade: '', uf: 'PA' })).toBe('Starlink internet via satélite revenda Pará PA');
  });
});

describe('extrairLocal', () => {
  it('pega a última "Cidade - UF" do endereço do Google', () => {
    expect(extrairLocal('Av. Brasil, 100 - Centro, Marabá - PA, 68500-000, Brasil')).toEqual({ cidade: 'Marabá', uf: 'PA' });
    expect(extrairLocal('Rua sem cidade')).toEqual({ cidade: '', uf: '' });
  });
});

describe('nomeBloqueado', () => {
  it('tira grandes redes e marketplaces, não lojas locais', () => {
    expect(nomeBloqueado('Magazine Luiza - Marabá')).toBe(true);
    expect(nomeBloqueado('CASAS BAHIA')).toBe(true);
    expect(nomeBloqueado('Antenas do Zé')).toBe(false);
  });
});

describe('perfilProvavel', () => {
  it('só sugere Starlink quando a palavra aparece; internet sozinha é infraestrutura', () => {
    expect(perfilProvavel('Loja Starlink Marabá', '')).toBe('Starlink');
    expect(perfilProvavel('Antenas Norte', 'Instalação de antena via satélite')).toBe('Antenas VSAT/KU (satélite)');
    expect(perfilProvavel('Vigia CFTV', 'Segurança eletrônica')).toBe('Segurança eletrônica');
    expect(perfilProvavel('Net Fibra', 'Provedor de internet')).toBe('Infraestrutura de redes / internet');
    expect(perfilProvavel('Padaria Pão Bom', 'Padaria')).toBe('');
  });
});

describe('normalizarLugar', () => {
  it('converte o resultado do Google Maps (Serper /places)', () => {
    const c = normalizarLugar({
      title: 'Antenas Norte',
      address: 'Rua A, 10, Marabá - PA, 68500-000',
      phoneNumber: '(94) 99123-4567',
      website: 'https://antenasnorte.com.br',
      category: 'Loja de eletrônicos',
      cid: '123',
      latitude: -5.3,
      longitude: -49.1,
    });
    expect(c).toMatchObject({
      nome: 'Antenas Norte',
      cidade: 'Marabá',
      uf: 'PA',
      telefone: '(94) 99123-4567',
      whatsapp: true,
      fonte: 'https://www.google.com/maps?cid=123',
      origem: 'MAPS',
      lat: -5.3,
    });
  });
});

describe('links só http/https', () => {
  it('descarta site com javascript:/data: e monta o link do Maps com o cid escapado', () => {
    const c = normalizarLugar({ title: 'X', website: 'javascript:alert(1)', cid: '1&x=<y>' });
    expect(c.site).toBe('');
    expect(c.fonte).toBe('https://www.google.com/maps?cid=1%26x%3D%3Cy%3E');
    expect(normalizarLugar({ title: 'Y', website: 'data:text/html,oi' }).fonte).toBe('');
    expect(normalizarLugar({ title: 'Z', website: 'HTTPS://ok.com.br' }).site).toBe('HTTPS://ok.com.br');
  });
});

describe('normalizarSocial', () => {
  it('fica só com perfis de empresa do Instagram/Facebook e limpa o título', () => {
    expect(normalizarSocial({ title: 'Antenas Norte (@antenasnorte) • Instagram photos', link: 'https://www.instagram.com/antenasnorte/' }, 'Marabá', 'PA')).toMatchObject({
      nome: 'Antenas Norte',
      rede: 'Instagram',
      handle: '@antenasnorte',
      cidade: 'Marabá',
      origem: 'SOCIAL',
    });
    expect(normalizarSocial({ title: 'Post', link: 'https://www.instagram.com/p/abc/' }, '', '')).toBeNull();
    expect(normalizarSocial({ title: 'Site', link: 'https://antenas.com.br' }, '', '')).toBeNull();
  });
});

describe('marcarJaNaBase', () => {
  const c = (n: Partial<Candidato>): Candidato => ({
    nome: 'X', tipo: '', endereco: '', cidade: '', uf: '', telefone: '', whatsapp: false, site: '', fonte: '',
    rede: null, handle: null, lat: null, lng: null, origem: 'MAPS', perfil: '', jaNaBase: false, ...n,
  });

  it('casa por telefone (com e sem 9 e 55) ou por nome + cidade', () => {
    const base = { telefones: new Set(['9491234567']), nomesNaCidade: new Set(['antenas norte|maraba']) };
    const r = marcarJaNaBase(
      [c({ nome: 'Outra', telefone: '+55 94 99123-4567' }), c({ nome: 'ANTENAS NORTE', cidade: 'Marabá' }), c({ nome: 'Nova', cidade: 'Marabá' })],
      base,
    );
    expect(r.map((x) => x.jaNaBase)).toEqual([true, true, false]);
  });
  it('achado da Receita: o CNPJ também casa', () => {
    const base = { telefones: new Set<string>(), nomesNaCidade: new Set<string>(), cnpjs: new Set(['12345678000195']) };
    const r = marcarJaNaBase([c({ nome: 'A', cnpj: '12345678000195' }), c({ nome: 'B', cnpj: '99999999000199' })], base);
    expect(r.map((x) => x.jaNaBase)).toEqual([true, false]);
  });
});

describe('chaveDaPesquisa', () => {
  it('mesma região + termo + fonte = mesma pesquisa, sem acento nem caixa', () => {
    expect(chaveDaPesquisa({ termo: 'Antena', cidade: 'Marabá', uf: 'pa', escopo: 'MAPS' })).toBe(
      chaveDaPesquisa({ termo: 'antena ', cidade: 'MARABA', uf: 'PA', escopo: 'MAPS' }),
    );
  });
});
