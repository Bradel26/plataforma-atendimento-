import { describe, expect, it } from 'vitest';
import {
  agruparTempoPorEtapa,
  concluidosNoPeriodo,
  contarPorPapel,
  datasDeConclusao,
  emFluxo,
  resumoStarlink,
  saidaReativavel,
  serieMensal,
} from './indicadoresEsteira';

const DIA = 86_400;

describe('agruparTempoPorEtapa', () => {
  it('não mistura etapas de operações diferentes com o mesmo nome', () => {
    const r = agruparTempoPorEtapa([
      { operacao: 'TIM', chave: 'TIM_CRED_OK', estagioId: 't4', nome: 'Credenciamento OK', ordem: 4, segundos: 2 * DIA },
      { operacao: 'TIM', chave: 'TIM_CRED_OK', estagioId: 't4', nome: 'Credenciamento OK', ordem: 4, segundos: 4 * DIA },
      // Etapa Starlink renomeada pelo ADMIN para o mesmo nome da TIM.
      { operacao: 'STARLINK', chave: 'SL_CREDENCIAMENTO', estagioId: 's3', nome: 'Credenciamento OK', ordem: 3, segundos: 10 * DIA },
    ]);
    expect(r).toHaveLength(2);
    const tim = r.find((e) => e.operacao === 'TIM')!;
    const sl = r.find((e) => e.operacao === 'STARLINK')!;
    expect(tim).toMatchObject({ chave: 'TIM_CRED_OK', etapa: 'Credenciamento OK', passagens: 2, mediaDias: 3, papel: 'CREDENCIADO' });
    expect(sl).toMatchObject({ chave: 'SL_CREDENCIAMENTO', passagens: 1, mediaDias: 10, papel: 'ANALISE' });
  });

  it('papel vem da chave, não do nome (etapa renomeada não muda o papel)', () => {
    const [e] = agruparTempoPorEtapa([
      { operacao: 'TIM', chave: 'TIM_NEGOCIACAO', estagioId: 't1', nome: 'Apto para venda', ordem: 1, segundos: DIA },
    ]);
    expect(e!.papel).toBe('NOVO');
  });

  it('etapa sem chave agrupa pelo id do estágio, dentro da operação', () => {
    const r = agruparTempoPorEtapa([
      { operacao: 'TIM', chave: null, estagioId: 'a', nome: 'Antiga', ordem: 1, segundos: DIA },
      { operacao: 'TIM', chave: null, estagioId: 'b', nome: 'Antiga', ordem: 2, segundos: DIA },
    ]);
    expect(r).toHaveLength(2);
  });

  it('ordena por operação e depois pela ordem da etapa', () => {
    const r = agruparTempoPorEtapa([
      { operacao: 'STARLINK', chave: 'SL_AGUARDANDO', estagioId: 's1', nome: 'Aguardando contato', ordem: 1, segundos: DIA },
      { operacao: 'TIM', chave: 'TIM_DOCUMENTACAO', estagioId: 't2', nome: 'Doc', ordem: 2, segundos: DIA },
      { operacao: 'TIM', chave: 'TIM_NEGOCIACAO', estagioId: 't1', nome: 'Neg', ordem: 1, segundos: DIA },
    ]);
    expect(r.map((e) => e.chave)).toEqual(['TIM_NEGOCIACAO', 'TIM_DOCUMENTACAO', 'SL_AGUARDANDO']);
  });
});

describe('emFluxo', () => {
  it('com chave, a etapa decide: saída fica fora mesmo sem situação legada', () => {
    expect(emFluxo({ situacaoExcecao: null, estagio: { nome: 'Desistência', chave: 'TIM_DESISTENCIA' } })).toBe(false);
    expect(emFluxo({ situacaoExcecao: null, estagio: { nome: 'Nurture', chave: 'SL_NURTURE' } })).toBe(false);
  });

  it('com chave, situação legada preenchida não tira do fluxo (reativado)', () => {
    expect(emFluxo({ situacaoExcecao: 'CANCELADO', estagio: { nome: 'Em negociação', chave: 'TIM_NEGOCIACAO' } })).toBe(true);
  });

  it('sem chave, vale a situação legada', () => {
    expect(emFluxo({ situacaoExcecao: 'INATIVADO', estagio: { nome: 'Ativo', chave: null } })).toBe(false);
    expect(emFluxo({ situacaoExcecao: null, estagio: { nome: 'Ativo', chave: null } })).toBe(true);
  });
});

describe('contarPorPapel', () => {
  const card = (chave: string, nome = 'Qualquer') => ({ situacaoExcecao: null, estagio: { nome, chave } });

  it('pendentes e ativos pelos papéis da spec 4.7; saídas fora das duas contagens', () => {
    const r = contarPorPapel([
      card('TIM_DOCUMENTACAO'),
      card('SL_MEI'),
      card('SL_ALT_CNAE'),
      card('TIM_VENDA_LIBERADA'),
      card('TIM_ACOMPANHAMENTO'),
      card('SL_PRONTO_VENDA'),
      card('TIM_CRED_OK'),
      card('TIM_DESISTENCIA', 'Ativo'),
      card('SL_DESCARTADO', 'Pendência'),
    ]);
    expect(r).toEqual({ pendentes: 3, ativos: 3 });
  });

  it('nome renomeado não engana a contagem', () => {
    expect(contarPorPapel([card('TIM_NEGOCIACAO', 'Apto para venda')])).toEqual({ pendentes: 0, ativos: 0 });
  });
});

describe('concluidosNoPeriodo', () => {
  const periodo = { desde: new Date('2026-10-01T00:00:00Z'), ate: new Date('2026-10-31T23:59:59Z') };
  const criado = new Date('2026-08-01T00:00:00Z');
  const passagem = (id: string, quando: string, chave: string, nome = 'X') => ({
    credenciamentoId: id,
    criadoEm: new Date(quando),
    paraEstagio: { nome, chave },
    credenciamento: { criadoEm: criado, responsavelId: 'u1' },
  });

  it('termina ao entrar em CREDENCIADO; avançar depois não conta de novo', () => {
    const r = concluidosNoPeriodo(
      [
        passagem('a', '2026-09-10T00:00:00Z', 'TIM_CRED_OK'),
        passagem('a', '2026-10-05T00:00:00Z', 'TIM_POS_CRED'),
        passagem('a', '2026-10-06T00:00:00Z', 'TIM_VENDA_LIBERADA'),
      ],
      periodo,
    );
    expect(r).toEqual([]);
  });

  it('conta quem entrou em CREDENCIADO dentro do período, com a duração desde a criação', () => {
    const r = concluidosNoPeriodo(
      [passagem('b', '2026-10-01T00:00:00Z', 'TIM_DOCUMENTACAO'), passagem('b', '2026-10-01T00:00:00Z', 'SL_TREINAMENTO')],
      periodo,
    );
    expect(r).toEqual([{ dias: 61, responsavelId: 'u1' }]);
  });

  it('pulo direto para ATIVO também conclui; nome não decide', () => {
    const r = concluidosNoPeriodo([passagem('c', '2026-10-02T00:00:00Z', 'TIM_VENDA_LIBERADA', 'Em negociação')], periodo);
    expect(r).toHaveLength(1);
    expect(concluidosNoPeriodo([passagem('d', '2026-10-02T00:00:00Z', 'TIM_NEGOCIACAO', 'Credenciado')], periodo)).toEqual([]);
  });

  it('entrada depois do fim do período não conta', () => {
    expect(concluidosNoPeriodo([passagem('e', '2026-11-02T00:00:00Z', 'TIM_CRED_OK')], periodo)).toEqual([]);
  });
});

describe('saidaReativavel', () => {
  it('descredenciado e nurture podem voltar; desistência e descartado não entram na lista', () => {
    expect(saidaReativavel('TIM_DESCREDENCIADO')).toBe(true);
    expect(saidaReativavel('SL_NURTURE')).toBe(true);
    expect(saidaReativavel('TIM_DESISTENCIA')).toBe(false);
    expect(saidaReativavel('SL_DESCARTADO')).toBe(false);
    expect(saidaReativavel('TIM_NEGOCIACAO')).toBe(false);
    expect(saidaReativavel(null)).toBe(false);
  });
});

describe('datasDeConclusao', () => {
  const p = (id: string, quando: string, chave: string) => ({
    credenciamentoId: id,
    criadoEm: new Date(quando),
    paraEstagio: { nome: chave, chave },
    credenciamento: { criadoEm: new Date('2026-01-01T12:00:00Z'), responsavelId: null },
  });

  it('vale só a PRIMEIRA entrada do card em credenciado ou ativo', () => {
    const r = datasDeConclusao([
      p('a', '2026-03-10T12:00:00Z', 'TIM_NEGOCIACAO'),
      p('a', '2026-04-10T12:00:00Z', 'TIM_CRED_OK'),
      p('a', '2026-05-10T12:00:00Z', 'TIM_POS_CRED'),
      p('b', '2026-05-02T12:00:00Z', 'SL_PRONTO_VENDA'),
    ]);
    expect(r.map((d) => d.toISOString())).toEqual(['2026-04-10T12:00:00.000Z', '2026-05-02T12:00:00.000Z']);
  });
});

describe('serieMensal', () => {
  const agora = new Date('2026-12-04T15:00:00Z');

  it('conta leads e credenciamentos por mês, no fuso de São Paulo', () => {
    const r = serieMensal(
      // 01/11 02:30 UTC ainda é 31/10 23:30 em São Paulo: conta em outubro.
      [new Date('2026-11-01T02:30:00Z'), new Date('2026-11-20T12:00:00Z'), new Date('2026-12-01T12:00:00Z')],
      [new Date('2026-12-02T12:00:00Z')],
      agora,
    );
    expect(r).toEqual([
      { mes: '2026-10', leads: 1, credenciamentos: 0 },
      { mes: '2026-11', leads: 1, credenciamentos: 0 },
      { mes: '2026-12', leads: 1, credenciamentos: 1 },
    ]);
  });

  it('preenche os meses vazios no meio e corta os vazios do começo', () => {
    const r = serieMensal([new Date('2026-08-15T12:00:00Z')], [new Date('2026-11-15T12:00:00Z')], agora);
    expect(r.map((x) => x.mes)).toEqual(['2026-08', '2026-09', '2026-10', '2026-11', '2026-12']);
    expect(r[1]).toEqual({ mes: '2026-09', leads: 0, credenciamentos: 0 });
  });

  it('mostra no máximo os últimos 12 meses (ignora o que é mais antigo)', () => {
    const r = serieMensal([new Date('2024-05-15T12:00:00Z'), new Date('2026-01-15T12:00:00Z')], [], agora);
    expect(r).toHaveLength(12);
    expect(r[0]).toEqual({ mes: '2026-01', leads: 1, credenciamentos: 0 });
    expect(r[11]!.mes).toBe('2026-12');
  });

  it('sem dado nenhum, devolve só o mês atual zerado', () => {
    expect(serieMensal([], [], agora)).toEqual([{ mes: '2026-12', leads: 0, credenciamentos: 0 }]);
  });
});

describe('resumoStarlink', () => {
  type Card = Parameters<typeof resumoStarlink>[0][number];
  type Campos = NonNullable<Card['starlink']>;
  const card = (c: Partial<Campos> & { emFluxo?: boolean; uf?: string | null } = {}): Card => ({
    emFluxo: c.emFluxo ?? true,
    uf: c.uf === undefined ? 'SP' : c.uf,
    starlink: {
      vsm: c.vsm ?? null,
      treinamento: c.treinamento ?? null,
      contrato: c.contrato ?? null,
      origemLead: c.origemLead ?? null,
      faixaPotencial: c.faixaPotencial ?? null,
    },
  });

  it('pendências contam só quem está no VSM e ainda na esteira', () => {
    const r = resumoStarlink([
      card({ vsm: true }), // falta treinar e contrato
      card({ vsm: true, treinamento: true }), // falta contrato
      card({ vsm: true, treinamento: true, contrato: true }), // sem pendência
      card({ vsm: false }), // fora do VSM: não conta
      card({ vsm: null }), // não respondido: não conta
      card({ vsm: true, emFluxo: false }), // saiu da esteira: não conta
    ]);
    expect(r.pendencias).toEqual({ base: 3, faltaTreinar: 1, faltaContrato: 2, semPendencia: 1 });
  });

  it('potencial: todas as faixas na ordem, mais quem está sem classificação', () => {
    const r = resumoStarlink([
      card({ faixaPotencial: 'MAIS_20' }),
      card({ faixaPotencial: 'MAIS_20' }),
      card({ faixaPotencial: 'MAIS_100' }),
      card(),
    ]);
    expect(r.porPotencial[0]).toEqual({ chave: 'MAIS_10', rotulo: '10+ vendas/mês', total: 0 });
    expect(r.porPotencial.find((f) => f.chave === 'MAIS_20')!.total).toBe(2);
    expect(r.porPotencial.at(-1)).toEqual({ chave: 'MAIS_100', rotulo: '100+ vendas/mês', total: 1 });
    expect(r.semPotencial).toBe(1);
  });

  it('origem: só as que têm parceiro, da maior para a menor, e o total sem origem', () => {
    const r = resumoStarlink([
      card({ origemLead: 'VSM' }),
      card({ origemLead: 'FORMULARIO' }),
      card({ origemLead: 'FORMULARIO' }),
      card(),
    ]);
    expect(r.porOrigem).toEqual([
      { chave: 'FORMULARIO', rotulo: 'Formulário', total: 2 },
      { chave: 'VSM', rotulo: 'VSM', total: 1 },
    ]);
    expect(r.semOrigem).toBe(1);
  });

  it('formulário por estado: contagem e participação no total captado por formulário', () => {
    const r = resumoStarlink([
      card({ origemLead: 'FORMULARIO', uf: 'MA' }),
      card({ origemLead: 'FORMULARIO', uf: 'MA' }),
      card({ origemLead: 'FORMULARIO', uf: null }),
      card({ origemLead: 'VSM', uf: 'PI' }),
    ]);
    expect(r.formularioPorUf).toEqual([
      { uf: 'MA', total: 2, percentual: 66.7 },
      { uf: 'Sem UF', total: 1, percentual: 33.3 },
    ]);
  });

  it('card sem a ficha Starlink só entra como sem classificação e sem origem', () => {
    const r = resumoStarlink([{ emFluxo: true, uf: 'SP', starlink: null }]);
    expect(r.pendencias.base).toBe(0);
    expect(r.semPotencial).toBe(1);
    expect(r.semOrigem).toBe(1);
  });
});
