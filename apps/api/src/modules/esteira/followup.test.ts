import { describe, expect, it } from 'vitest';
import { TIPOS_CONTATO, VALORES_DA_AGENDA, classificarFollowUp, soValoresDaAgenda, dataDoDia, diaCivil, diaDaData, diaValido, diasEntre, maiorData, maisAtrasadas, validarContato, type CartaoFollowUp } from './followup';

const HOJE = '2026-12-03';

const cartao = (id: string, parcial: Partial<CartaoFollowUp> = {}): CartaoFollowUp & { id: string } => ({
  id,
  proximaAcaoEm: null,
  ultimoContatoEm: null,
  encerrado: false,
  ...parcial,
});

describe('diaCivil', () => {
  it('23:30 em Sao Paulo (02:30 UTC do dia seguinte) ainda e o mesmo dia', () => {
    expect(diaCivil(new Date('2026-12-04T02:30:00Z'))).toBe('2026-12-03');
  });
  it('a partir de 00:00 em Sao Paulo vira o dia', () => {
    expect(diaCivil(new Date('2026-12-04T03:00:00Z'))).toBe('2026-12-04');
  });
});

describe('diasEntre', () => {
  it('conta com sinal, de a ate b', () => {
    expect(diasEntre('2026-12-03', '2026-12-10')).toBe(7);
    expect(diasEntre('2026-12-03', '2026-12-01')).toBe(-2);
    expect(diasEntre('2026-12-03', '2026-12-03')).toBe(0);
  });
});

describe('classificarFollowUp', () => {
  it('coloca cada cartao no grupo pela diferenca de dias (limites 0, 7 e 8)', () => {
    const g = classificarFollowUp(
      [
        cartao('venc', { proximaAcaoEm: '2026-12-02' }),
        cartao('hoje', { proximaAcaoEm: '2026-12-03' }),
        cartao('d1', { proximaAcaoEm: '2026-12-04' }),
        cartao('d7', { proximaAcaoEm: '2026-12-10' }),
        cartao('d8', { proximaAcaoEm: '2026-12-11' }),
        cartao('sem'),
      ],
      HOJE,
    );
    expect(g.vencidas.map((c) => c.id)).toEqual(['venc']);
    expect(g.vencidas[0]?.diasAtraso).toBe(1);
    expect(g.paraHoje.map((c) => c.id)).toEqual(['hoje']);
    expect(g.proximas.map((c) => [c.id, c.diasPara])).toEqual([['d1', 1], ['d7', 7]]);
    expect(g.futuras.map((c) => [c.id, c.diasPara])).toEqual([['d8', 8]]);
    expect(g.parados.map((c) => c.id)).toEqual(['sem']);
  });

  it('encerrado nao entra em grupo nenhum, mesmo com acao vencida, e so conta em encerrados', () => {
    const g = classificarFollowUp([cartao('x', { proximaAcaoEm: '2026-11-01', encerrado: true }), cartao('y')], HOJE);
    expect(g.vencidas).toEqual([]);
    expect(g.parados.map((c) => c.id)).toEqual(['y']);
    expect(g.encerrados).toBe(1);
  });

  it('ordena: vencidas pelo maior atraso, proximas e futuras pelo menor prazo', () => {
    const g = classificarFollowUp(
      [
        cartao('a', { proximaAcaoEm: '2026-12-02' }),
        cartao('b', { proximaAcaoEm: '2026-11-20' }),
        cartao('c', { proximaAcaoEm: '2026-12-09' }),
        cartao('d', { proximaAcaoEm: '2026-12-05' }),
        cartao('e', { proximaAcaoEm: '2026-12-30' }),
        cartao('f', { proximaAcaoEm: '2026-12-15' }),
      ],
      HOJE,
    );
    expect(g.vencidas.map((c) => c.id)).toEqual(['b', 'a']);
    expect(g.proximas.map((c) => c.id)).toEqual(['d', 'c']);
    expect(g.futuras.map((c) => c.id)).toEqual(['f', 'e']);
  });

  it('parados: nunca contatado primeiro, depois o mais tempo sem contato', () => {
    const g = classificarFollowUp(
      [
        cartao('recente', { ultimoContatoEm: '2026-12-01' }),
        cartao('antigo', { ultimoContatoEm: '2026-10-01' }),
        cartao('nunca'),
      ],
      HOJE,
    );
    expect(g.parados.map((c) => c.id)).toEqual(['nunca', 'antigo', 'recente']);
    expect(g.parados[0]?.diasSemContato).toBeNull();
    expect(g.parados[1]?.diasSemContato).toBe(63);
  });

  it('para hoje: contato mais antigo primeiro', () => {
    const g = classificarFollowUp(
      [
        cartao('novo', { proximaAcaoEm: HOJE, ultimoContatoEm: '2026-12-02' }),
        cartao('velho', { proximaAcaoEm: HOJE, ultimoContatoEm: '2026-11-10' }),
      ],
      HOJE,
    );
    expect(g.paraHoje.map((c) => c.id)).toEqual(['velho', 'novo']);
  });

  it('para hoje: prioridade Alta, Média, Baixa e sem prioridade; no empate, contato mais antigo primeiro', () => {
    const g = classificarFollowUp(
      [
        cartao('sem', { proximaAcaoEm: HOJE, ultimoContatoEm: '2026-10-01' }),
        cartao('baixa', { proximaAcaoEm: HOJE, ultimoContatoEm: '2026-10-01', prioridade: 'Baixa' }),
        cartao('alta-nova', { proximaAcaoEm: HOJE, ultimoContatoEm: '2026-12-02', prioridade: 'Alta' }),
        cartao('media', { proximaAcaoEm: HOJE, ultimoContatoEm: '2026-10-01', prioridade: 'média' }),
        cartao('alta-velha', { proximaAcaoEm: HOJE, ultimoContatoEm: '2026-11-10', prioridade: 'ALTA' }),
      ],
      HOJE,
    );
    expect(g.paraHoje.map((c) => c.id)).toEqual(['alta-velha', 'alta-nova', 'media', 'baixa', 'sem']);
  });
});

describe('validarContato', () => {
  const completo = { tipo: 'WhatsApp', data: '2026-12-03', resumo: 'Falou com o dono', proximaAcao: 'Enviar proposta', proximaAcaoEm: '2026-12-08' };

  it('aceita o contato completo', () => {
    expect(validarContato(completo, HOJE)).toEqual({ ok: true, valor: completo });
  });

  it('lista, por rotulo, os campos que faltam', () => {
    const r = validarContato({}, HOJE);
    expect(r).toEqual({ ok: false, faltando: ['Tipo', 'Data', 'Resumo', 'Próxima ação', 'Data da próxima ação'] });
  });

  it('recusa data de contato futura e nao grava nada', () => {
    const r = validarContato({ ...completo, data: '2026-12-04' }, HOJE);
    expect(r).toEqual({ ok: false, faltando: ['Data do contato não pode ser futura'] });
  });

  it('recusa tipo fora da lista', () => {
    const r = validarContato({ ...completo, tipo: 'Fax' }, HOJE);
    expect(r.ok).toBe(false);
  });

  it('aceita proxima acao no passado (vira vencida na hora)', () => {
    expect(validarContato({ ...completo, proximaAcaoEm: '2026-11-01' }, HOJE).ok).toBe(true);
  });

  it('tem os seis tipos da spec', () => {
    expect([...TIPOS_CONTATO]).toEqual(['Ligação', 'WhatsApp', 'E-mail', 'Visita', 'Reunião', 'Outro']);
  });
});

describe('maiorData', () => {
  it('o ultimo contato nunca regride', () => {
    expect(maiorData('2026-12-05', '2026-12-01')).toBe('2026-12-05');
    expect(maiorData('2026-12-01', '2026-12-05')).toBe('2026-12-05');
  });
  it('sem data anterior, vale a nova', () => {
    expect(maiorData(null, '2026-12-01')).toBe('2026-12-01');
  });
});

describe('maisAtrasadas', () => {
  const item = (id: string, diasAtraso: number, nome = id) => ({ id, nome, diasAtraso });
  it('junta as operacoes, mais atrasada primeiro, ate o limite', () => {
    const tim = [item('t1', 2), item('t2', 9)];
    const starlink = [item('s1', 5)];
    expect(maisAtrasadas([tim, starlink], 2).map((i) => i.id)).toEqual(['t2', 's1']);
  });
  it('empate no atraso: ordem alfabetica do nome, para a lista nao pular entre recargas', () => {
    expect(maisAtrasadas([[item('b', 3, 'Beta'), item('a', 3, 'Alfa')]], 10).map((i) => i.id)).toEqual(['a', 'b']);
  });
  it('sem vencidas, lista vazia', () => {
    expect(maisAtrasadas([[], []], 5)).toEqual([]);
  });
});

describe('diaValido', () => {
  it('aceita dias que existem no calendario, inclusive 29/02 em ano bissexto', () => {
    expect(diaValido('2026-12-04')).toBe(true);
    expect(diaValido('2028-02-29')).toBe(true);
  });
  it('recusa dias que nao existem (o banco gravaria outro dia)', () => {
    expect(diaValido('2026-02-30')).toBe(false);
    expect(diaValido('2027-02-29')).toBe(false);
    expect(diaValido('2026-13-01')).toBe(false);
    expect(diaValido('2026-04-31')).toBe(false);
    expect(diaValido('2026-00-10')).toBe(false);
  });
  it('recusa formato errado', () => {
    expect(diaValido('04/12/2026')).toBe(false);
    expect(diaValido('2026-12-4')).toBe(false);
    expect(diaValido('')).toBe(false);
  });
});

describe('validarContato com dia inexistente', () => {
  const completo = { tipo: 'WhatsApp', data: '2026-12-03', resumo: 'r', proximaAcao: 'a', proximaAcaoEm: '2026-12-08' };
  it('recusa data do contato e da proxima acao que nao existem', () => {
    expect(validarContato({ ...completo, data: '2026-02-30' }, HOJE)).toEqual({ ok: false, faltando: ['Data'] });
    expect(validarContato({ ...completo, proximaAcaoEm: '2026-02-30' }, HOJE)).toEqual({ ok: false, faltando: ['Data da próxima ação'] });
  });
});

describe('dataDoDia e diaDaData (coluna @db.Date)', () => {
  it('ida e volta preserva o dia civil, sem deslocar por fuso', () => {
    expect(diaDaData(dataDoDia('2026-12-03'))).toBe('2026-12-03');
    expect(dataDoDia('2026-12-03').toISOString()).toBe('2026-12-03T00:00:00.000Z');
  });
  it('nulo continua nulo', () => {
    expect(diaDaData(null)).toBeNull();
  });
});

describe('soValoresDaAgenda', () => {
  it('mantem so as colunas que o cartao da Agenda mostra, sem mexer no resto da linha', () => {
    const linha = {
      id: 'v1',
      proximaAcao: 'Ligar',
      valores: { vsm: true, treinamento: false, jaVendeu: true, dep: 'TIM', parceiro: 'Loja X', observacoes: 'texto longo', cnpj: '123' },
    };
    const enxuta = soValoresDaAgenda(linha);
    expect(enxuta).toEqual({ id: 'v1', proximaAcao: 'Ligar', valores: { vsm: true, treinamento: false, jaVendeu: true, dep: 'TIM' } });
    expect(linha.valores).toHaveProperty('observacoes');
  });

  it('nao inventa coluna que a linha nao tem', () => {
    expect(soValoresDaAgenda({ valores: { vsm: null } }).valores).toEqual({ vsm: null });
  });

  it('cobre as colunas das etiquetas da Agenda (TIM e Starlink)', () => {
    expect([...VALORES_DA_AGENDA].sort()).toEqual(
      ['codigoRev', 'idVsm', 'situacaoCadastro', 'pendenciaVsm', 'contrato', 'dep', 'faixaPotencial', 'instalacoesVsm', 'jaVendeu', 'origemLead', 'prioridade', 'prontoVenda', 'statusComercial', 'tipoCaptacao', 'treinamento', 'vendaLiberada', 'vendasVsm', 'vsm'].sort(),
    );
  });
});
