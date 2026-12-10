import { describe, expect, it } from 'vitest';
import { classeOrigem, classePendencia, classeStatusVsm, corDoStatus, nivelDeCalor, UNIVERSO_VSM, EQUIPE_VENDAS } from './classes';

describe('classeOrigem', () => {
  it('VSM pelo começo (maiúsculas), Formulário por "formul", o resto Outros', () => {
    expect(classeOrigem('VSM Vivensis')).toBe('VSM');
    expect(classeOrigem('vsm')).toBe('VSM');
    expect(classeOrigem('Formulário site')).toBe('FORMULARIO');
    expect(classeOrigem('Prospecção ativa')).toBe('OUTROS');
    expect(classeOrigem(null)).toBe('OUTROS');
  });
});

describe('classePendencia — ordem do else-if dela', () => {
  it.each([
    [null, 'SEM_CLASSIFICACAO'],
    ['', 'SEM_CLASSIFICACAO'],
    ['Sem classificação', 'SEM_CLASSIFICACAO'],
    ['Não cadastrado Vivensis', 'NAO_CADASTRADO_VIVENSIS'],
    ['nao cadastrado', 'NAO_CADASTRADO_VIVENSIS'],
    ['Falta treinar e assinar contrato', 'FALTA_TREINAR_CONTRATO'],
    ['Falta treinar e contrato', 'FALTA_TREINAR_CONTRATO'],
    ['Falta treinar', 'FALTA_TREINAR'],
    ['Falta assinar contrato', 'FALTA_CONTRATO'],
    ['Sem pendência', 'SEM_PENDENCIA'],
    ['xyz', 'SEM_CLASSIFICACAO'],
  ])('%s → %s', (p, classe) => expect(classePendencia(p)).toBe(classe));
});

describe('classeStatusVsm', () => {
  it.each([
    ['Aprovado', 'APROVADO'],
    ['Credenciada', 'APROVADO'],
    ['Reprovado', 'REPROVADO'],
    ['Impossibilitado de ser cadastrado', 'IMPOSSIBILITADO'],
    ['Pendente', 'PENDENTE'],
    ['Não cadastrado ainda', 'NAO_CADASTRADO'],
    [null, 'NAO_CADASTRADO'],
  ])('%s → %s', (s, classe) => expect(classeStatusVsm(s)).toBe(classe));
});

describe('constantes e cores do site', () => {
  it('universo VSM soma 797; equipe de vendas tem 5', () => {
    expect(Object.values(UNIVERSO_VSM).reduce((a, b) => a + b, 0)).toBe(797);
    expect(EQUIPE_VENDAS).toEqual(['Leandro', 'Ronaldo', 'Luis Carlos', 'Mateus', 'Sunamita']);
  });
  it('cor do status com cinza por padrão', () => {
    expect(corDoStatus('Em atendimento')).toBe('#2f6fd0');
    expect(corDoStatus('Pronto para venda')).toBe('#2e9e5b');
    expect(corDoStatus(null)).toBe('#9a948a');
    expect(corDoStatus('outra coisa')).toBe('#9a948a');
  });
  it('nível de calor 0..6', () => {
    expect(nivelDeCalor(0, 9)).toBe(0);
    expect(nivelDeCalor(3, 5)).toBe(3);
    expect(nivelDeCalor(10, 100)).toBe(1);
    expect(nivelDeCalor(100, 100)).toBe(6);
    expect(nivelDeCalor(1, 1000)).toBe(1);
  });
});
