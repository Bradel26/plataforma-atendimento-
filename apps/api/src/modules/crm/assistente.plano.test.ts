import { describe, expect, it } from 'vitest';
import { conferePlano } from './assistente.confere';
import { PERGUNTAS_DE_REFERENCIA } from './assistente.perguntas';
import { nomeCitado, periodoDaPergunta, planoPorRegras, planoRapido, refinarPlano, type Plano } from './assistente.plano';

const base: Plano = { entidade: 'contatos', metrica: 'lista', situacao: 'TODAS', busca: null, periodoDias: null };

describe('planoRapido (contagens sem modelo)', () => {
  it('resolve "quantos" e ignora "quanto" (que pergunta valor)', () => {
    expect(planoRapido('Quantas oportunidades abertas existem?')).toMatchObject({ entidade: 'oportunidades', metrica: 'contagem', situacao: 'ABERTAS' });
    expect(planoRapido('Quanto tenho em negócios em andamento?')).toBeNull();
  });
  it('entende período em linguagem comum', () => {
    expect(planoRapido('Quantas tarefas concluídas esta semana?')).toMatchObject({ situacao: 'CONCLUIDAS', periodoDias: 7 });
    expect(planoRapido('Quantos chamados de TI estão abertos?')).toMatchObject({ entidade: 'chamados_ti', situacao: 'ABERTAS' });
  });
});

describe('periodoDaPergunta', () => {
  it.each([
    ['nos últimos 15 dias', 15], ['hoje', 1], ['ontem', 1], ['desta semana', 7], ['no último mês', 30], ['do mês', 30],
  ])('%s -> %s', (frase, dias) => {
    expect(periodoDaPergunta(frase.normalize('NFD').replace(/\p{Diacritic}/gu, ''))).toBe(dias);
  });
  it('sem período na frase devolve nulo', () => {
    expect(periodoDaPergunta('resuma a ligacao com o cliente joao')).toBeNull();
  });
});

describe('refinarPlano (corrige o que o modelo pequeno erra)', () => {
  it('descarta período inventado e busca com palavra comum', () => {
    const r = refinarPlano('Resuma a ligação com o cliente João', { ...base, entidade: 'conversas', metrica: 'resumo', busca: 'João', periodoDias: 7 });
    expect(r).toMatchObject({ entidade: 'chamadas', metrica: 'resumo', busca: 'João', periodoDias: null });
    expect(refinarPlano('Quais tarefas estão atrasadas?', { ...base, entidade: 'atividades', busca: 'tarefas atrasadas', situacao: 'ATIVAS' }))
      .toMatchObject({ busca: null, situacao: 'PENDENTES' });
  });
  it('lista x contagem x valor seguem a forma da pergunta', () => {
    expect(refinarPlano('Quais oportunidades foram perdidas?', { ...base, entidade: 'oportunidades', metrica: 'valor_total' }).metrica).toBe('lista');
    expect(refinarPlano('Quanto tenho em negócios em andamento?', { ...base, entidade: 'oportunidades', metrica: 'contagem' }).metrica).toBe('valor_total');
  });
  it('situação que a consulta não sabe filtrar vira TODAS', () => {
    expect(refinarPlano('Liste os contatos', { ...base, situacao: 'ATIVAS' }).situacao).toBe('TODAS');
  });
});

describe('planoPorRegras (reserva quando o modelo falha)', () => {
  it('monta o plano só pelo texto e devolve nulo sem entidade', () => {
    expect(planoPorRegras('Mostre as empresas de Recife')).toMatchObject({ entidade: 'empresas', metrica: 'lista', busca: 'Recife' });
    expect(planoPorRegras('bom dia')).toBeNull();
  });
});

describe('nomeCitado', () => {
  it('pega o nome próprio, não siglas nem a primeira palavra', () => {
    expect(nomeCitado('Resuma a conversa com o cliente Kauã')).toBe('Kauã');
    expect(nomeCitado('Faça um resumo da conversa com o Pedro Souza')).toBe('Pedro Souza');
    expect(nomeCitado('Quais parceiros TIM estão travados na esteira?')).toBeNull();
    expect(nomeCitado('Quanto tenho em negócios?')).toBeNull();
    expect(nomeCitado('Procure o contato "Maria das Dores"')).toBe('Maria das Dores');
  });
});

describe('perguntas de referência resolvidas só por regras', () => {
  // As que dependem do modelo são medidas por scripts/avaliar-assistente.ts; aqui, as que as regras resolvem sozinhas.
  const porRegra = PERGUNTAS_DE_REFERENCIA.filter((c) => planoRapido(c.pergunta));
  it.each(porRegra.map((c) => [c.pergunta, c] as const))('%s', (_p, caso) => {
    expect(conferePlano(planoRapido(caso.pergunta), caso.espera)).toEqual([]);
  });
});
