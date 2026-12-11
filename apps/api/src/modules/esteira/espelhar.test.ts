import { describe, expect, it } from 'vitest';
import { ETAPAS } from './catalogo';
import { CAMPOS_ESPELHADOS, camposEspelhadosNaEdicao, espelhoAtivo, semCamposEspelhados, planejarEspelho, type PontoDePartida } from './importacao';
import { CAMPOS_STARLINK_VAZIO, type CamposStarlink } from './starlink';
import { CAMPOS_TIM_VAZIO } from './tim';
import { mapearEmpresa, type CartaoEspelhado } from '../campo/espelho/mapear';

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

describe('camposEspelhadosNaEdicao — trava de edição em cartão espelhado', () => {
  it('editar statusComercial é campo espelhado', () => {
    expect(camposEspelhadosNaEdicao({ campos: { statusComercial: 'Pronto para venda' } })).toEqual(['statusComercial']);
  });

  it('observações e próxima ação vêm da ficha dela', () => {
    expect(camposEspelhadosNaEdicao({ campos: {}, observacoes: 'x', proximaAcao: 'Ligar', proximaAcaoEm: '2026-12-12' })).toEqual(['observacoes', 'proximaAcao', 'proximaAcaoEm']);
  });

  it('responsável e justificativa seguem livres', () => {
    expect(camposEspelhadosNaEdicao({ campos: {}, responsavelId: 'u-1', justificativa: 'ok' })).toEqual([]);
  });

  it('campo só da plataforma segue livre', () => {
    expect(camposEspelhadosNaEdicao({ campos: { mei: true, altCnae: false, tipoCaptacao: null } })).toEqual([]);
  });

  it('todo campo que o espelho grava está na lista travada', () => {
    const amostras = [
      { status: 'Aguardando contato' },
      { status: 'Não interessado', motivo_perda: 'Preço', pendencia_vsm: 'Sem pendência', status_vivensis: 'Aprovado' },
      { status: 'Pronto para venda', pendencia_vsm: 'Falta treinar', data_primeiro_contato: '2026-12-01' },
    ];
    const gravados = [...new Set(amostras.flatMap((a) => Object.keys(mapearEmpresa({ id: 1, atualizado_em: '', ...a }).campos)))];
    expect(gravados.length).toBeGreaterThan(40);
    expect(gravados.filter((c) => !CAMPOS_ESPELHADOS.includes(c as never))).toEqual([]);
  });
});

describe('espelhoAtivo — quando a trava vale', () => {
  const cfg = { SITE_ANTIGO_URL: 'https://site.exemplo', ESPELHO_GRAVAR: true, ESPELHO_ORGANIZACAO_ID: 'org-1' };
  it('gravando na organização do espelho', () => expect(espelhoAtivo(cfg, 'org-1')).toBe(true));
  it('ESPELHO_GRAVAR=false (espelho parado ou só simulando) libera a edição', () => expect(espelhoAtivo({ ...cfg, ESPELHO_GRAVAR: false }, 'org-1')).toBe(false));
  it('sem o site configurado libera', () => expect(espelhoAtivo({ ...cfg, SITE_ANTIGO_URL: undefined }, 'org-1')).toBe(false));
  it('outra organização libera', () => expect(espelhoAtivo(cfg, 'org-2')).toBe(false));
});

describe('semCamposEspelhados — conciliação num cartão espelhado', () => {
  it('só completa os campos que são só da plataforma', () => {
    expect(semCamposEspelhados({ statusComercial: 'Em atendimento', mei: true, origemLead: 'EVENTO' } as Partial<CamposStarlink>)).toEqual({ mei: true });
  });
});

describe('planejarEspelho — contato registrado na plataforma (manual 4.4)', () => {
  const d = (s: string) => new Date(`${s}T00:00:00Z`);
  const dela = (ultimo: string | null) =>
    cartao({}, { vinculo: { observacoes: null, proximaAcao: 'Ligar (site)', proximaAcaoEm: d('2026-12-20'), ultimoContatoEm: ultimo ? d(ultimo) : null } });
  const daqui = { data: d('2026-12-11'), proximaAcao: 'Visitar a loja', proximaAcaoEm: d('2026-12-15') };

  it('contato daqui mais novo que o último dela: a ficha fica com ele', () => {
    const p = planejarEspelho(ponto({}, 'SL_AGUARDANDO'), dela('2026-12-01'), null, daqui);
    expect(p.vinculo).toMatchObject({ ultimoContatoEm: daqui.data, proximaAcao: 'Visitar a loja', proximaAcaoEm: daqui.proximaAcaoEm });
  });

  it('mesmo dia: o daqui vale (foi registrado depois de ela copiar)', () => {
    const p = planejarEspelho(ponto({}, 'SL_AGUARDANDO'), dela('2026-12-11'), null, daqui);
    expect(p.vinculo.proximaAcao).toBe('Visitar a loja');
  });

  it('ela registrou depois: o site manda', () => {
    const p = planejarEspelho(ponto({}, 'SL_AGUARDANDO'), dela('2026-12-12'), null, daqui);
    expect(p.vinculo).toMatchObject({ ultimoContatoEm: d('2026-12-12'), proximaAcao: 'Ligar (site)' });
  });

  it('sem contato daqui, cópia fiel do site', () => {
    const p = planejarEspelho(ponto({}, 'SL_AGUARDANDO'), dela(null), null);
    expect(p.vinculo).toMatchObject({ ultimoContatoEm: null, proximaAcao: 'Ligar (site)' });
  });
});
