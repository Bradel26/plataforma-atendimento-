import { describe, expect, it } from 'vitest';
import { TIPOS_CONTATO, classificarFollowUp, dataDoDia, diaCivil, diaDaData, diasEntre, maiorData, validarContato, type CartaoFollowUp } from './followup';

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

describe('dataDoDia e diaDaData (coluna @db.Date)', () => {
  it('ida e volta preserva o dia civil, sem deslocar por fuso', () => {
    expect(diaDaData(dataDoDia('2026-12-03'))).toBe('2026-12-03');
    expect(dataDoDia('2026-12-03').toISOString()).toBe('2026-12-03T00:00:00.000Z');
  });
  it('nulo continua nulo', () => {
    expect(diaDaData(null)).toBeNull();
  });
});
