import { describe, expect, it } from 'vitest';
import { filtroDosContatosDoPainel, indicadoresDeFollowUp } from './followup.indicadores';

const HOJE = '2026-12-03';

const cartao = (p: { responsavelId: string | null; responsavelNome: string | null; proximaAcaoEm?: string | null; ultimoContatoEm?: string | null; encerrado?: boolean }) => ({
  proximaAcaoEm: null,
  ultimoContatoEm: null,
  encerrado: false,
  ...p,
});

const cartoes = [
  // dono A: vencida ha 4 dias, ultimo contato ha 10 dias
  cartao({ responsavelId: 'A', responsavelNome: 'Ana', proximaAcaoEm: '2026-11-29', ultimoContatoEm: '2026-11-23' }),
  // dono A: para hoje, ultimo contato ha 4 dias
  cartao({ responsavelId: 'A', responsavelNome: 'Ana', proximaAcaoEm: HOJE, ultimoContatoEm: '2026-11-29' }),
  // dono B: parado (sem acao), ultimo contato ha 20 dias
  cartao({ responsavelId: 'B', responsavelNome: 'Beto', ultimoContatoEm: '2026-11-13' }),
  // encerrado: nao conta em nada alem de `encerrados`
  cartao({ responsavelId: 'A', responsavelNome: 'Ana', proximaAcaoEm: '2026-11-01', encerrado: true }),
];

const contatos = [
  { tipo: 'WhatsApp', autorId: 'A', autorNome: 'Ana' },
  { tipo: 'Ligação', autorId: 'B', autorNome: 'Beto' },
  { tipo: 'WhatsApp', autorId: 'B', autorNome: 'Beto' },
];

describe('indicadoresDeFollowUp', () => {
  const r = indicadoresDeFollowUp({ cartoes, contatos }, HOJE);

  it('conta os grupos e deixa o encerrado so em encerrados', () => {
    expect(r).toMatchObject({ vencidas: 1, paraHoje: 1, proximas: 0, futuras: 0, parados: 1, encerrados: 1 });
  });

  it('tempo medio sem contato: so os em acompanhamento, e a media dos parados separada', () => {
    expect(r.diasMedioSemContato).toBe(11.3); // (10 + 4 + 20) / 3
    expect(r.diasMedioSemContatoParados).toBe(20);
  });

  it('agrupa os contatos por tipo', () => {
    expect(r.contatosPorTipo).toEqual({ WhatsApp: 2, Ligação: 1 });
  });

  it('linha do responsavel: cartoes pelo dono, contatos por quem registrou', () => {
    const ana = r.responsaveis.find((x) => x.id === 'A');
    const beto = r.responsaveis.find((x) => x.id === 'B');
    expect(ana).toEqual({ id: 'A', nome: 'Ana', vencidas: 1, paraHoje: 1, atrasoMedio: 4, contatos: 1, semAcao: 0 });
    // Beto registrou 2 contatos (inclusive num cartao que nao e dele) e tem 1 parado
    expect(beto).toEqual({ id: 'B', nome: 'Beto', vencidas: 0, paraHoje: 0, atrasoMedio: null, contatos: 2, semAcao: 1 });
  });

  it('ordena os responsaveis por vencidas (mais primeiro)', () => {
    expect(r.responsaveis.map((x) => x.id)).toEqual(['A', 'B']);
  });

  it('quem so registrou contatos, sem cartao, aparece na tabela', () => {
    const x = indicadoresDeFollowUp({ cartoes: [], contatos: [{ tipo: 'Visita', autorId: 'C', autorNome: 'Carla' }] }, HOJE);
    expect(x.responsaveis).toEqual([{ id: 'C', nome: 'Carla', vencidas: 0, paraHoje: 0, atrasoMedio: null, contatos: 1, semAcao: 0 }]);
  });

  it('cartao sem responsavel vira a linha "Sem responsável"', () => {
    const x = indicadoresDeFollowUp({ cartoes: [cartao({ responsavelId: null, responsavelNome: null })], contatos: [] }, HOJE);
    expect(x.responsaveis).toEqual([{ id: null, nome: 'Sem responsável', vencidas: 0, paraHoje: 0, atrasoMedio: null, contatos: 0, semAcao: 1 }]);
  });

  it('lista vazia: zeros e medias nulas, sem dividir por zero', () => {
    expect(indicadoresDeFollowUp({ cartoes: [], contatos: [] }, HOJE)).toEqual({
      vencidas: 0, paraHoje: 0, proximas: 0, futuras: 0, parados: 0, encerrados: 0,
      contatosPorTipo: {}, diasMedioSemContato: null, diasMedioSemContatoParados: null, responsaveis: [],
    });
  });

  it('parceiro nunca contatado nao entra na media de dias sem contato', () => {
    const x = indicadoresDeFollowUp({ cartoes: [cartao({ responsavelId: 'A', responsavelNome: 'Ana' })], contatos: [] }, HOJE);
    expect(x.parados).toBe(1);
    expect(x.diasMedioSemContato).toBeNull();
    expect(x.diasMedioSemContatoParados).toBeNull();
  });
});

describe('filtroDosContatosDoPainel', () => {
  const de = new Date('2026-11-03T00:00:00Z');
  const ate = new Date('2026-12-03T00:00:00Z');

  it('prende o credenciamento a organizacao atual mesmo quando a carteira nao filtra nada (ADMIN ve tudo)', () => {
    // CredenciamentoContato nao tem organizacaoId: o isolamento tem de vir pela relacao.
    expect(filtroDosContatosDoPainel({ de, ate }, {}, 'org-A')).toEqual({
      data: { gte: de, lte: ate },
      credenciamento: { AND: [{}, { organizacaoId: 'org-A' }] },
    });
  });

  it('mantem o escopo da carteira junto com a organizacao', () => {
    const escopo = { operacao: { in: ['TIM' as const] }, responsavelId: 'u1' };
    expect(filtroDosContatosDoPainel({ de, ate }, escopo, 'org-A').credenciamento).toEqual({ AND: [escopo, { organizacaoId: 'org-A' }] });
  });
});
