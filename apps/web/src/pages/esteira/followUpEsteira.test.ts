import { describe, expect, it } from 'vitest';
import { GRUPOS_FOLLOWUP, TIPOS_CONTATO_WEB, rotuloPrazo } from './followUpEsteira';

const dias = (p: Partial<{ diasAtraso: number | null; diasPara: number | null; diasSemContato: number | null }>) => ({
  diasAtraso: null,
  diasPara: null,
  diasSemContato: null,
  ...p,
});

describe('rotuloPrazo', () => {
  it('vencida: dias em atraso, em vermelho', () => {
    expect(rotuloPrazo(dias({ diasAtraso: 5 }))).toEqual({ tom: 'vermelho', texto: '5d em atraso' });
  });
  it('para hoje', () => {
    expect(rotuloPrazo(dias({ diasPara: 0 }))).toEqual({ tom: 'ambar', texto: 'hoje' });
  });
  it('proximos 7 dias em azul e depois disso em cinza', () => {
    expect(rotuloPrazo(dias({ diasPara: 3 }))).toEqual({ tom: 'azul', texto: 'em 3d' });
    expect(rotuloPrazo(dias({ diasPara: 7 })).tom).toBe('azul');
    expect(rotuloPrazo(dias({ diasPara: 12 }))).toEqual({ tom: 'cinza', texto: 'em 12d' });
  });
  it('parado: dias sem contato ou nunca contatado', () => {
    expect(rotuloPrazo(dias({ diasSemContato: 12 }))).toEqual({ tom: 'cinza', texto: '12d sem contato' });
    expect(rotuloPrazo(dias({ diasSemContato: null }))).toEqual({ tom: 'cinza', texto: 'nunca contatado' });
  });
});

describe('GRUPOS_FOLLOWUP', () => {
  it('tem os cinco grupos da spec, na ordem, com os titulos exatos', () => {
    expect(GRUPOS_FOLLOWUP.map((g) => [g.chave, g.titulo])).toEqual([
      ['vencidas', 'Vencidas'],
      ['paraHoje', 'Para hoje'],
      ['proximas', 'Próximos 7 dias'],
      ['futuras', 'Agendamentos futuros (+7 dias)'],
      ['parados', 'Parados'],
    ]);
  });
});

describe('TIPOS_CONTATO_WEB', () => {
  it('tem os seis tipos da spec', () => {
    expect([...TIPOS_CONTATO_WEB]).toEqual(['Ligação', 'WhatsApp', 'E-mail', 'Visita', 'Reunião', 'Outro']);
  });
});
