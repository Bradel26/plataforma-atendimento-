import { describe, expect, it } from 'vitest';
import { camposDeFichaNovaStarlink } from './fichaNovaStarlink';

describe('camposDeFichaNovaStarlink', () => {
  const agora = new Date('2026-12-11T02:30:00.000Z'); // 23:30 de 10/12 em São Paulo

  it('nasce como a ficha nova do site', () => {
    const c = camposDeFichaNovaStarlink({ cidade: 'Marabá', uf: 'PA' }, agora);
    expect(c.statusComercial).toBe('Aguardando contato');
    expect(c.statusVsm).toBe('Não cadastrado ainda');
    expect(c.pendenciaVsm).toBe('Não cadastrado Vivensis');
    expect(c.microrregiao).toBe('Marabá');
  });

  it('data do lead é o dia de São Paulo', () => {
    expect(camposDeFichaNovaStarlink({}, agora).dataLead?.toISOString().slice(0, 10)).toBe('2026-12-10');
  });

  it('sem município reconhecido, microrregião vazia', () => {
    expect(camposDeFichaNovaStarlink({ cidade: 'Cidade Inventada', uf: 'PA' }, agora).microrregiao).toBeNull();
    expect(camposDeFichaNovaStarlink({ cidade: 'Marabá' }, agora).microrregiao).toBeNull();
  });
});
