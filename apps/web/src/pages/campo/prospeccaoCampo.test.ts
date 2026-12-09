import { describe, expect, it } from 'vitest';
import { descricaoDaPesquisa, formatarCnpj, linkSeguro, marcarCadastrado, type Candidato } from './prospeccaoCampo';

const c = (n: Partial<Candidato>): Candidato => ({
  nome: 'X', tipo: '', endereco: '', cidade: '', uf: '', telefone: '', whatsapp: false, site: '', fonte: '',
  rede: null, handle: null, lat: null, lng: null, origem: 'MAPS', perfil: '', jaNaBase: false, ...n,
});

describe('descricaoDaPesquisa', () => {
  it('termo, local e fonte; sem termo e sem local usa os padrões', () => {
    expect(descricaoDaPesquisa({ termo: 'antena', cidade: 'Marabá', uf: 'PA', escopo: 'MAPS' })).toBe('antena · Marabá/PA · Google Maps');
    expect(descricaoDaPesquisa({ termo: '', cidade: '', uf: '', escopo: 'SOCIAL' })).toBe(
      'termo padrão Starlink · Brasil · Redes sociais (Instagram/Facebook)',
    );
  });
});

describe('marcarCadastrado', () => {
  it('só o achado cadastrado vira "já na base"', () => {
    const a = c({ nome: 'A', telefone: '1', fonte: 'f1' });
    const b = c({ nome: 'B', telefone: '2', fonte: 'f2' });
    expect(marcarCadastrado([a, b], a).map((x) => x.jaNaBase)).toEqual([true, false]);
  });
});

describe('linkSeguro', () => {
  it('só http/https vira link', () => {
    expect(linkSeguro('https://maps.google.com/?cid=1')).toBe('https://maps.google.com/?cid=1');
    expect(linkSeguro('javascript:alert(1)')).toBeNull();
    expect(linkSeguro(' JavaScript:alert(1)')).toBeNull();
    expect(linkSeguro('data:text/html,x')).toBeNull();
    expect(linkSeguro('')).toBeNull();
  });
});

describe('formatarCnpj', () => {
  it('formata 14 dígitos; o resto vira vazio', () => {
    expect(formatarCnpj('12345678000195')).toBe('12.345.678/0001-95');
    expect(formatarCnpj('123')).toBe('');
    expect(formatarCnpj(null)).toBe('');
  });
});
