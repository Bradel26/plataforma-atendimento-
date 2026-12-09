import { describe, expect, it } from 'vitest';
import { ETAPAS } from './catalogo';
import { planejarEspelho, type PontoDePartida } from './importacao';
import { CAMPOS_STARLINK_VAZIO, type CamposStarlink } from './starlink';
import { CAMPOS_TIM_VAZIO } from './tim';
import type { CartaoEspelhado } from '../campo/espelho/mapear';

/*
 * Plano da gravação espelhada (cópia fiel do site de prospecção): os campos
 * dela substituem os da plataforma SEM as travas da Esteira (lá eles podem
 * voltar atrás), a etapa é a derivada e o responsável só muda quando casou.
 */

const estagios = ETAPAS.STARLINK.map((e, i) => ({ id: `e-${e.chave}`, chave: e.chave, ativa: true, ordem: i }));
const ponto = (starlink: Partial<CamposStarlink>, chave: string): PontoDePartida<(typeof estagios)[number]> => ({
  operacao: 'STARLINK',
  chave: chave as PontoDePartida<(typeof estagios)[number]>['chave'],
  estagioId: `e-${chave}`,
  estagios,
  tim: CAMPOS_TIM_VAZIO,
  starlink: { ...CAMPOS_STARLINK_VAZIO, ...starlink },
});
const cartao = (campos: Partial<CamposStarlink>, extra: Partial<CartaoEspelhado> = {}): CartaoEspelhado => ({
  parceiro: { nome: 'Real Print', empresa: null },
  campos,
  vinculo: { observacoes: null, proximaAcao: null, proximaAcaoEm: null, ultimoContatoEm: null },
  responsavelNome: 'Luis Carlos',
  ...extra,
});
const dia = new Date('2026-11-02T00:00:00Z');
const contratoAssinado = { primeiroContatoEm: dia, cnpjApto: true, treinamento: true, parceiro: true, contrato: true };

describe('planejarEspelho', () => {
  it('substitui tri-estado true por false (Sem pendência → Falta treinar) e volta a etapa', () => {
    const p = planejarEspelho(ponto(contratoAssinado, 'SL_CONTRATO'), cartao({ ...contratoAssinado, treinamento: false, parceiro: null }), null);
    expect(p.starlink).toMatchObject({ treinamento: false, parceiro: null, contrato: true });
    expect(p.movimento?.para.chave).not.toBe('SL_CONTRATO');
  });

  it('Não interessado → Em atendimento desfaz a perda e move a etapa', () => {
    const antes = ponto({ primeiroContatoEm: dia, perdido: true, motivoPerda: 'SEM_INTERESSE' }, 'SL_DESCARTADO');
    const p = planejarEspelho(antes, cartao({ primeiroContatoEm: dia, perdido: false, motivoPerda: null }), null);
    expect(p.starlink).toMatchObject({ perdido: false, motivoPerda: null });
    expect(p.movimento).toMatchObject({ para: { chave: 'SL_EM_ATENDIMENTO' }, motivoSituacao: null, classeMotivo: null });
  });

  it('perda com motivo leva o rótulo e a classe para a situação', () => {
    const p = planejarEspelho(ponto({ primeiroContatoEm: dia }, 'SL_EM_ATENDIMENTO'), cartao({ primeiroContatoEm: dia, perdido: true, motivoPerda: 'NAO_RESPONDEU' }), null);
    expect(p.movimento?.motivoSituacao).toBeTruthy();
    expect(p.movimento?.classeMotivo).toBeTruthy();
  });

  it('sem diferença de etapa não há movimento', () => {
    expect(planejarEspelho(ponto(contratoAssinado, 'SL_CONTRATO'), cartao(contratoAssinado), null).movimento).toBeNull();
  });

  it('responsavelId nulo não mexe no responsável; casado entra no vínculo', () => {
    expect(planejarEspelho(ponto({}, 'SL_AGUARDANDO'), cartao({}), null).vinculo).not.toHaveProperty('responsavelId');
    expect(planejarEspelho(ponto({}, 'SL_AGUARDANDO'), cartao({}), 'u-1').vinculo).toMatchObject({ responsavelId: 'u-1' });
  });

  it('grava o nome do responsável dela e as colunas de follow-up', () => {
    const p = planejarEspelho(
      ponto({}, 'SL_AGUARDANDO'),
      cartao({}, { vinculo: { observacoes: 'obs', proximaAcao: 'Ligar', proximaAcaoEm: dia, ultimoContatoEm: dia } }),
      null,
    );
    expect(p.starlink.responsavelTexto).toBe('Luis Carlos');
    expect(p.vinculo).toMatchObject({ observacoes: 'obs', proximaAcao: 'Ligar', proximaAcaoEm: dia, ultimoContatoEm: dia });
  });

  it('cartão novo (Aguardando) vai direto para a etapa derivada dos campos dela', () => {
    expect(planejarEspelho(ponto({}, 'SL_AGUARDANDO'), cartao(contratoAssinado), null).movimento?.para.chave).toBe('SL_CONTRATO');
  });
});
