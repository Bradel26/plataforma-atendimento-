import { describe, expect, it } from 'vitest';
import { calcularDashboard, filtrarPorChips, type LinhaPainel } from './dashboard';

const hoje = new Date('2026-12-10T12:00:00Z');
const d = (s: string) => new Date(`${s}T00:00:00Z`);

const linha = (p: Partial<LinhaPainel> = {}): LinhaPainel => ({
  id: 'x',
  nome: 'Loja',
  uf: null,
  cidade: null,
  microrregiao: null,
  status: null,
  pendenciaVsm: null,
  statusVsm: null,
  origem: null,
  responsavel: null,
  segmento: null,
  faixa: null,
  vendasVsm: null,
  dataLead: null,
  criadoEm: d('2026-12-01'),
  dataCred: null,
  idVsm: null,
  jaVendeu: null,
  telefone: null,
  canal: null,
  situacaoCadastro: null,
  trabalhaTelecom: null,
  jaStarlink: null,
  ...p,
});

describe('calcularDashboard', () => {
  it('origem, pendência e status VSM por classe; cartão sem dado do site cai nos baldes vazios', () => {
    const r = calcularDashboard(
      [
        linha({ origem: 'VSM Vivensis', pendenciaVsm: 'Falta treinar', statusVsm: 'Aprovado' }),
        linha({ origem: 'Formulário site', pendenciaVsm: 'Sem pendência', statusVsm: 'Reprovado' }),
        linha(),
      ],
      hoje,
    );
    expect(r.total).toBe(3);
    expect(r.origem).toEqual({ VSM: 1, FORMULARIO: 1, OUTROS: 1 });
    expect(r.pendencia.FALTA_TREINAR).toBe(1);
    expect(r.pendencia.SEM_PENDENCIA).toBe(1);
    expect(r.pendencia.SEM_CLASSIFICACAO).toBe(1);
    expect(r.statusVsm).toMatchObject({ APROVADO: 1, REPROVADO: 1, NAO_CADASTRADO: 1 });
    expect(r.semFaixa).toBe(3);
    expect(r.porSegmento).toEqual([['—', 3]]);
  });

  it('status comercial: os 5 dela, zerados inclusive; vazio fica de fora', () => {
    const r = calcularDashboard([linha({ status: 'Em atendimento' }), linha()], hoje);
    expect(r.porStatus).toEqual({ 'Aguardando contato': 0, 'Em atendimento': 1, 'Pronto para venda': 0, 'Não interessado': 0, 'Sem retorno': 0 });
  });

  it('vendas por estado e por consultor (só a equipe de vendas, zeros mantidos)', () => {
    const r = calcularDashboard(
      [
        linha({ uf: 'PA', responsavel: 'Mateus', vendasVsm: 3 }),
        linha({ uf: 'PA', responsavel: 'Elionay', vendasVsm: 2 }),
        linha({ uf: 'GO', responsavel: 'Mateus', vendasVsm: 0 }),
      ],
      hoje,
    );
    expect(r.vendasPorUf).toEqual({ PA: 5 });
    expect(r.vendasPorConsultor).toEqual({ Leandro: 0, Ronaldo: 0, 'Luis Carlos': 0, Mateus: 3, Sunamita: 0 });
  });

  it('cobertura VSM: mapeadas ÷ universo com 1 casa; outras e formulário', () => {
    const r = calcularDashboard(
      [linha({ uf: 'PA', origem: 'VSM' }), linha({ uf: 'PA', origem: 'VSM' }), linha({ uf: 'PA', origem: 'Formulário' }), linha({ uf: 'PA' })],
      hoje,
    );
    const pa = r.cobertura.find((c) => c.uf === 'PA')!;
    expect(pa).toEqual({ uf: 'PA', mapeadas: 2, universo: 287, pct: 0.7, totalUf: 4, outras: 2, formulario: 1 });
    expect(r.mapeadasTotal).toBe(2);
    expect(r.universoTotal).toBe(797);
  });

  it('faixa de potencial nas 10 faixas em ordem, mais "sem faixa"', () => {
    const r = calcularDashboard([linha({ faixa: '20+ vendas/mês' }), linha({ faixa: 'outra' })], hoje);
    expect(r.porFaixa[0]).toEqual(['10+ vendas/mês', 0]);
    expect(r.porFaixa[1]).toEqual(['20+ vendas/mês', 1]);
    expect(r.porFaixa).toHaveLength(10);
    expect(r.semFaixa).toBe(1);
  });

  it('série mensal: leads por data do lead (senão criação), creds só com ID VSM, % nulo sem lead', () => {
    const r = calcularDashboard(
      [
        linha({ dataLead: d('2026-11-05') }),
        linha({ dataLead: null, criadoEm: d('2026-11-20') }),
        linha({ dataCred: d('2026-11-30'), idVsm: '123', dataLead: d('2026-10-01') }),
        linha({ dataCred: d('2026-12-02'), idVsm: null }),
        linha({ dataCred: d('2026-12-03'), idVsm: '9', dataLead: d('2026-10-02') }),
      ],
      hoje,
    );
    expect(r.serieMensal).toEqual([
      { mes: '2026-10', leads: 2, creds: 0, pct: 0 },
      { mes: '2026-11', leads: 2, creds: 1, pct: 50 },
      { mes: '2026-12', leads: 1, creds: 1, pct: 100 },
    ]);
    expect(r.conversaoGeral).toBe(40);
  });

  it('série: mês sem lead → % nulo; corta nos últimos 12; volume manual dela substitui os leads', () => {
    const semLead = calcularDashboard([linha({ dataLead: d('2026-10-01') }), linha({ dataCred: d('2026-11-10'), idVsm: '1', dataLead: d('2026-10-01') })], hoje);
    expect(semLead.serieMensal.find((m) => m.mes === '2026-11')).toEqual({ mes: '2026-11', leads: 0, creds: 1, pct: null });

    const longa = calcularDashboard([linha({ dataLead: d('2025-01-15') })], hoje);
    expect(longa.serieMensal).toHaveLength(12);
    expect(longa.serieMensal[0]!.mes).toBe('2026-01');

    const manual = calcularDashboard([linha({ dataLead: d('2026-12-01') })], hoje, { '2026-12': 40 });
    expect(manual.serieMensal.at(-1)).toMatchObject({ mes: '2026-12', leads: 40 });
  });

  it('sem nenhuma linha: zeros e conversão nula', () => {
    const r = calcularDashboard([], hoje);
    expect(r.total).toBe(0);
    expect(r.conversaoGeral).toBeNull();
  });
});

describe('filtrarPorChips', () => {
  const linhas = [
    linha({ id: 'a', origem: 'VSM', status: 'Em atendimento' }),
    linha({ id: 'b', origem: 'VSM', status: 'Sem retorno' }),
    linha({ id: 'c', origem: 'Formulário', status: 'Em atendimento' }),
  ];
  it('E entre grupos, OU dentro do grupo', () => {
    expect(filtrarPorChips(linhas, { origem: ['VSM'], status: ['Em atendimento'] }).map((l) => l.id)).toEqual(['a']);
    expect(filtrarPorChips(linhas, { origem: ['VSM', 'FORMULARIO'] }).map((l) => l.id)).toEqual(['a', 'b', 'c']);
  });
  it('pendência e status VSM por classe; consultor pelo nome dela', () => {
    const l = [linha({ id: 'p', pendenciaVsm: null, statusVsm: 'Credenciada', responsavel: 'Mateus' })];
    expect(filtrarPorChips(l, { pendencia: ['SEM_CLASSIFICACAO'], statusVsm: ['APROVADO'], responsavel: ['Mateus'] })).toHaveLength(1);
    expect(filtrarPorChips(l, { responsavel: ['Leandro'] })).toHaveLength(0);
  });
});
