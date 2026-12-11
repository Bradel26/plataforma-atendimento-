import { describe, expect, it } from 'vitest';
import { localDoMunicipio, municipiosDaMicrorregiao } from '../mapa/mapa';
import { responsavelDoTerritorio } from './territorio';

describe('responsavelDoTerritorio (regra do site dela)', () => {
  it('padrão por estado', () => {
    expect(responsavelDoTerritorio('PA', 'Belém')).toBe('Luis Carlos');
    expect(responsavelDoTerritorio('ma', '')).toBe('Ronaldo');
    expect(responsavelDoTerritorio('TO', 'Porto Nacional')).toBe('Mateus');
    expect(responsavelDoTerritorio('GO', null)).toBe('Leandro');
  });

  it('exceções por microrregião, sem acento nem pontuação', () => {
    expect(responsavelDoTerritorio('PA', 'Marabá')).toBe('Leandro');
    expect(responsavelDoTerritorio('PA', 'Tucumã–São Félix do Xingu')).toBe('Mateus');
    expect(responsavelDoTerritorio('TO', 'Araguaína')).toBe('Ronaldo');
  });

  it('fora dos 4 estados não tem consultor', () => {
    expect(responsavelDoTerritorio('SP', 'São Paulo')).toBe('');
  });
});

describe('localDoMunicipio', () => {
  it('acha município, microrregião e o ponto do mapa geral, sem diferenciar acento', () => {
    const l = localDoMunicipio('pa', 'maraba');
    expect(l).toMatchObject({ municipio: 'Marabá', microrregiao: 'Marabá' });
    expect(l!.ponto).toHaveLength(2);
  });

  it('cidade desconhecida ou fora do mapa: null (não inventa coordenada)', () => {
    expect(localDoMunicipio('PA', 'Cidade Inexistente')).toBeNull();
    expect(localDoMunicipio('SP', 'Campinas')).toBeNull();
    expect(localDoMunicipio('PA', '')).toBeNull();
  });
});

describe('municipiosDaMicrorregiao', () => {
  it('lista os municípios da microrregião no estado', () => {
    const cidades = municipiosDaMicrorregiao('PA', 'Marabá');
    expect(cidades).toContain('Marabá');
    expect(cidades).toContain('Abel Figueiredo');
    expect(municipiosDaMicrorregiao('PA', 'Não existe')).toEqual([]);
  });
});
