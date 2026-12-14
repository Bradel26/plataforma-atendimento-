import { describe, expect, it } from 'vitest';
import type { IndicadorFollowUp } from '../../lib/types';
import {
  GRUPOS_FOLLOWUP,
  TIPOS_CONTATO_WEB,
  consolidarFollowUp,
  operacoesDoFollowUp,
  estadoDaAgenda,
  pendenciaStarlink,
  prioridadeStarlink,
  rotuloPrazo,
  validarReagendamento,
  vendasStarlink,
} from './followUpEsteira';

describe('vendasStarlink', () => {
  it('sem nada informado nao mostra etiqueta de venda', () => {
    expect(vendasStarlink({ jaVendeu: null, vendasVsm: null, instalacoesVsm: null })).toEqual([]);
  });
  it('nao vendeu: Sem venda, em cinza', () => {
    expect(vendasStarlink({ jaVendeu: false, vendasVsm: 0, instalacoesVsm: 0 })).toEqual([{ tom: 'cinza', texto: 'Sem venda' }]);
  });
  it('vendeu: ja fez venda e a quantidade, singular e plural', () => {
    expect(vendasStarlink({ jaVendeu: true, vendasVsm: 1, instalacoesVsm: 14 })).toEqual([
      { tom: 'verde', texto: '✓ Já fez venda' },
      { tom: 'verde', texto: '1 venda' },
      { tom: 'roxo', texto: '14 instalações' },
    ]);
    expect(vendasStarlink({ jaVendeu: true, vendasVsm: 3, instalacoesVsm: 1 })).toEqual([
      { tom: 'verde', texto: '✓ Já fez venda' },
      { tom: 'verde', texto: '3 vendas' },
      { tom: 'roxo', texto: '1 instalação' },
    ]);
  });
  it('instalacoes sem venda marcada continuam aparecendo', () => {
    expect(vendasStarlink({ jaVendeu: false, vendasVsm: 0, instalacoesVsm: 2 })).toEqual([
      { tom: 'cinza', texto: 'Sem venda' },
      { tom: 'roxo', texto: '2 instalações' },
    ]);
  });
});

describe('pendenciaStarlink', () => {
  it('fora do VSM nao tem etiqueta de pendencia', () => {
    expect(pendenciaStarlink({ vsm: null, treinamento: true, contrato: true })).toBeNull();
    expect(pendenciaStarlink({ vsm: false, treinamento: null, contrato: null })).toBeNull();
  });
  it('no VSM sem treino nem contrato: falta os dois, em vermelho', () => {
    expect(pendenciaStarlink({ vsm: true, treinamento: null, contrato: false })).toEqual({
      tom: 'vermelho',
      texto: 'Falta treinar e assinar contrato',
    });
  });
  it('treinou e nao assinou: falta assinar contrato', () => {
    expect(pendenciaStarlink({ vsm: true, treinamento: true, contrato: null })).toEqual({ tom: 'ambar', texto: 'Falta assinar contrato' });
  });
  it('assinou e nao treinou: falta treinar', () => {
    expect(pendenciaStarlink({ vsm: true, treinamento: false, contrato: true })).toEqual({ tom: 'ambar', texto: 'Falta treinar' });
  });
  it('treinou e assinou: sem pendencia, em verde', () => {
    expect(pendenciaStarlink({ vsm: true, treinamento: true, contrato: true })).toEqual({ tom: 'verde', texto: 'Sem pendência' });
  });
});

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

describe('consolidarFollowUp', () => {
  const op = (p: Partial<IndicadorFollowUp>): IndicadorFollowUp => ({
    operacao: 'TIM',
    vencidas: 0,
    paraHoje: 0,
    proximas: 0,
    futuras: 0,
    parados: 0,
    encerrados: 0,
    contatosPorTipo: {},
    diasMedioSemContato: null,
    diasMedioSemContatoParados: null,
    responsaveis: [],
    ...p,
  });
  const resp = (p: Partial<IndicadorFollowUp['responsaveis'][number]>) => ({
    id: 'A',
    nome: 'Ana',
    vencidas: 0,
    paraHoje: 0,
    atrasoMedio: null,
    contatos: 0,
    semAcao: 0,
    ...p,
  });

  it('soma contagens e contatos por tipo das duas operacoes', () => {
    const r = consolidarFollowUp([
      op({ vencidas: 4, parados: 17, encerrados: 6, contatosPorTipo: { WhatsApp: 3, Ligação: 1 } }),
      op({ operacao: 'STARLINK', vencidas: 5, parados: 24, encerrados: 7, contatosPorTipo: { WhatsApp: 2, Visita: 4 } }),
    ]);
    expect(r).toMatchObject({ vencidas: 9, parados: 41, encerrados: 13 });
    expect(r.contatosPorTipo).toEqual({ WhatsApp: 5, Ligação: 1, Visita: 4 });
  });

  it('une o responsavel presente nas duas operacoes e pondera o atraso medio pelas vencidas', () => {
    const r = consolidarFollowUp([
      op({ responsaveis: [resp({ vencidas: 3, atrasoMedio: 3, contatos: 2, semAcao: 1 })] }),
      op({ operacao: 'STARLINK', responsaveis: [resp({ vencidas: 1, atrasoMedio: 7, contatos: 5, paraHoje: 2 })] }),
    ]);
    expect(r.responsaveis).toEqual([{ id: 'A', nome: 'Ana', vencidas: 4, paraHoje: 2, atrasoMedio: 4, contatos: 7, semAcao: 1 }]);
  });

  it('atraso medio nulo numa operacao nao puxa a media da outra', () => {
    const r = consolidarFollowUp([
      op({ responsaveis: [resp({ vencidas: 0, atrasoMedio: null })] }),
      op({ operacao: 'STARLINK', responsaveis: [resp({ vencidas: 2, atrasoMedio: 6 })] }),
    ]);
    expect(r.responsaveis[0]?.atrasoMedio).toBe(6);
  });

  it('sem vencidas em nenhuma operacao, o atraso medio continua nulo', () => {
    const r = consolidarFollowUp([op({ responsaveis: [resp({})] }), op({ responsaveis: [resp({})] })]);
    expect(r.responsaveis[0]?.atrasoMedio).toBeNull();
  });

  it('dias sem contato: media ponderada pelos em acompanhamento; nula so se as duas forem nulas', () => {
    const r = consolidarFollowUp([
      op({ vencidas: 1, parados: 1, diasMedioSemContato: 10, diasMedioSemContatoParados: 20 }),
      op({ operacao: 'STARLINK', vencidas: 1, parados: 3, diasMedioSemContato: 20, diasMedioSemContatoParados: 40 }),
    ]);
    expect(r.diasMedioSemContato).toBe(16.7); // (10*2 + 20*4) / 6 em acompanhamento
    expect(r.diasMedioSemContatoParados).toBe(35); // (20*1 + 40*3) / 4
    expect(consolidarFollowUp([op({}), op({})]).diasMedioSemContato).toBeNull();
  });

  it('responsavel sem id (Sem responsavel) tambem se une entre operacoes', () => {
    const r = consolidarFollowUp([
      op({ responsaveis: [resp({ id: null, nome: 'Sem responsável', semAcao: 1 })] }),
      op({ responsaveis: [resp({ id: null, nome: 'Sem responsável', semAcao: 2 })] }),
    ]);
    expect(r.responsaveis).toHaveLength(1);
    expect(r.responsaveis[0]?.semAcao).toBe(3);
  });

  it('ordena por vencidas (mais primeiro) e depois por nome', () => {
    const r = consolidarFollowUp([
      op({ responsaveis: [resp({ id: 'B', nome: 'Beto', vencidas: 1, atrasoMedio: 2 }), resp({ id: 'A', nome: 'Ana', vencidas: 3, atrasoMedio: 2 })] }),
    ]);
    expect(r.responsaveis.map((x) => x.id)).toEqual(['A', 'B']);
  });

  it('lista vazia: zeros e medias nulas', () => {
    expect(consolidarFollowUp([])).toEqual({
      vencidas: 0, paraHoje: 0, proximas: 0, futuras: 0, parados: 0, encerrados: 0,
      contatosPorTipo: {}, diasMedioSemContato: null, diasMedioSemContatoParados: null, responsaveis: [],
    });
  });
});

describe('validarReagendamento', () => {
  it('texto e data preenchidos viram o corpo do PATCH (texto aparado)', () => {
    expect(validarReagendamento('  Ligar de novo ', '2026-12-10')).toEqual({ ok: true, corpo: { proximaAcao: 'Ligar de novo', proximaAcaoEm: '2026-12-10' } });
  });
  it('lista o que falta, com os rotulos do formulario', () => {
    expect(validarReagendamento('   ', '')).toEqual({ ok: false, faltando: ['Próxima ação', 'Data da próxima ação'] });
    expect(validarReagendamento('Ligar', '')).toEqual({ ok: false, faltando: ['Data da próxima ação'] });
  });
});

describe('estadoDaAgenda', () => {
  const base = { baseTotal: 10, total: 8, encerrados: 2 };
  it('carteira vazia', () => {
    expect(estadoDaAgenda({ baseTotal: 0, total: 0, encerrados: 0 }, 0, false)).toEqual({ tipo: 'vazia' });
  });
  it('todos encerrados: diz isso, em vez de "nenhum parceiro por aqui"', () => {
    expect(estadoDaAgenda({ baseTotal: 3, total: 0, encerrados: 3 }, 0, false)).toEqual({ tipo: 'todosEncerrados' });
  });
  it('filtros que nao acham ninguem', () => {
    expect(estadoDaAgenda(base, 0, true)).toEqual({ tipo: 'semResultadoNosFiltros' });
  });
  it('com filtros, avisa quantos estao sendo mostrados', () => {
    expect(estadoDaAgenda(base, 3, true)).toEqual({ tipo: 'grupos', mostrando: 3 });
  });
  it('sem filtros (ou filtros que mostram todos), sem aviso', () => {
    expect(estadoDaAgenda(base, 8, false)).toEqual({ tipo: 'grupos', mostrando: null });
    expect(estadoDaAgenda(base, 8, true)).toEqual({ tipo: 'grupos', mostrando: null });
  });
});

describe('operacoesDoFollowUp', () => {
  const op = (operacao: IndicadorFollowUp['operacao'], vencidas: number): IndicadorFollowUp => ({
    operacao,
    vencidas,
    paraHoje: 0,
    proximas: 0,
    futuras: 0,
    parados: 0,
    encerrados: 0,
    contatosPorTipo: {},
    diasMedioSemContato: null,
    diasMedioSemContatoParados: null,
    responsaveis: [],
  });
  const ambas = [op('TIM', 3), op('STARLINK', 7)];

  it('sem operação escolhida devolve todas (painel com o seletor TIM + Starlink)', () => {
    expect(operacoesDoFollowUp(ambas).map((o) => o.operacao)).toEqual(['TIM', 'STARLINK']);
  });

  it('dashboard principal só com a TIM: a Starlink fica no Campo Starlink', () => {
    expect(operacoesDoFollowUp(ambas, 'TIM')).toEqual([op('TIM', 3)]);
  });

  it('Campo Starlink só com a Starlink', () => {
    expect(operacoesDoFollowUp(ambas, 'STARLINK')).toEqual([op('STARLINK', 7)]);
  });

  it('quem não enxerga a operação pedida fica sem seção', () => {
    expect(operacoesDoFollowUp([op('TIM', 3)], 'STARLINK')).toEqual([]);
  });
});

describe('prioridadeStarlink', () => {
  it('Alta em vermelho, Média em âmbar, Baixa em cinza (sem diferenciar caixa e acento)', () => {
    expect(prioridadeStarlink({ prioridade: 'ALTA' })).toEqual({ tom: 'vermelho', texto: 'Prioridade alta' });
    expect(prioridadeStarlink({ prioridade: 'media' })).toEqual({ tom: 'ambar', texto: 'Prioridade média' });
    expect(prioridadeStarlink({ prioridade: 'Baixa' })).toEqual({ tom: 'cinza', texto: 'Prioridade baixa' });
  });

  it('vazia ou desconhecida: sem etiqueta', () => {
    expect(prioridadeStarlink({ prioridade: null })).toBeNull();
    expect(prioridadeStarlink({})).toBeNull();
    expect(prioridadeStarlink({ prioridade: 'Urgente' })).toBeNull();
  });
});
