import { describe, expect, it } from 'vitest';
import { compararDashboard, leadsDoSite, type DashboardDela } from './conferencia';
import { calcularDashboard, type LinhaPainel } from './dashboard';

const linha = (id: string, l: Partial<LinhaPainel> = {}): LinhaPainel => ({
  id, nome: `Loja ${id}`, uf: 'TO', cidade: 'Palmas', microrregiao: null, status: 'Em atendimento', pendenciaVsm: 'Sem pendência',
  statusVsm: 'Aprovado', origem: 'VSM', responsavel: 'Mateus', segmento: null, faixa: null, vendasVsm: 3, dataLead: null,
  criadoEm: new Date('2026-11-02T00:00:00Z'), dataCred: new Date('2026-11-05T00:00:00Z'), idVsm: null, jaVendeu: null,
  telefone: null, canal: null, situacaoCadastro: null, trabalhaTelecom: null, jaStarlink: null, ...l,
});

const hoje = new Date('2026-12-10T12:00:00Z');

/** O `/api/dashboard` dela com os mesmos números da nossa conta. */
function delaIgual(linhas: LinhaPainel[]): DashboardDela {
  const n = calcularDashboard(linhas, hoje);
  return {
    total: n.total,
    origem_vsm: n.origem.VSM, origem_formulario: n.origem.FORMULARIO, origem_outros: n.origem.OUTROS,
    pend_treinar: n.pendencia.FALTA_TREINAR, pend_contrato: n.pendencia.FALTA_CONTRATO, pend_treinar_contrato: n.pendencia.FALTA_TREINAR_CONTRATO,
    sem_pendencia: n.pendencia.SEM_PENDENCIA, pend_nao_cadastrado: n.pendencia.NAO_CADASTRADO_VIVENSIS, pend_sem_classificacao: n.pendencia.SEM_CLASSIFICACAO,
    vsm_aprovado: n.statusVsm.APROVADO, vsm_reprovado: n.statusVsm.REPROVADO, vsm_impossibilitado: n.statusVsm.IMPOSSIBILITADO,
    vsm_pendente: n.statusVsm.PENDENTE, vsm_nao_cadastrado: n.statusVsm.NAO_CADASTRADO,
    por_status: n.porStatus, por_uf: n.porUf, vendas_por_uf: n.vendasPorUf, vendas_por_consultor: { ...n.vendasPorConsultor },
    por_faixa: Object.fromEntries(n.porFaixa), sem_faixa: n.semFaixa, por_segmento: Object.fromEntries(n.porSegmento),
    cobertura_vsm: n.cobertura.map((c) => ({ uf: c.uf, mapeadas: c.mapeadas, formulario: c.formulario })),
    serie_mensal: n.serieMensal.map((m) => ({ mes: m.mes, leads: m.leads, creds: m.creds })),
  };
}

describe('compararDashboard', () => {
  const linhas = [linha('a'), linha('b', { origem: 'Formulário', uf: 'PA', vendasVsm: null })];

  it('números iguais → nenhuma diferença', () => {
    expect(compararDashboard(delaIgual(linhas), calcularDashboard(linhas, hoje))).toEqual([]);
  });

  it('vendas por consultor diferentes → uma diferença com painel, chave e os dois números', () => {
    const dela = delaIgual(linhas);
    dela.vendas_por_consultor = { ...dela.vendas_por_consultor, Mateus: 4 };
    expect(compararDashboard(dela, calcularDashboard(linhas, hoje))).toEqual([{ painel: 'Venda por consultor', chave: 'Mateus', dela: 4, nossa: 3 }]);
  });

  it('chave só dela (ou só nossa) conta como zero do outro lado', () => {
    const dela = delaIgual(linhas);
    dela.por_uf = { ...dela.por_uf, GO: 2 };
    expect(compararDashboard(dela, calcularDashboard(linhas, hoje))).toEqual([{ painel: 'Por UF', chave: 'GO', dela: 2, nossa: 0 }]);
  });

  it('total e cobertura entram na conferência', () => {
    const dela = { ...delaIgual(linhas), total: 5 };
    dela.cobertura_vsm = dela.cobertura_vsm!.map((c) => (c.uf === 'TO' ? { ...c, mapeadas: 9 } : c));
    expect(compararDashboard(dela, calcularDashboard(linhas, hoje))).toEqual([
      { painel: 'Total', chave: 'total', dela: 5, nossa: 2 },
      { painel: 'Cobertura VSM', chave: 'TO', dela: 9, nossa: 1 },
    ]);
  });
});

describe('compararDashboard — chaves que só o site tem', () => {
  it('status vazio ou antigo do site fica fora; segmento de texto livre conta como "—" dos dois lados', () => {
    const linhas = [linha('a', { segmento: 'Energia solar' }), linha('b')];
    const dela = delaIgual(linhas);
    dela.por_status = { ...dela.por_status, '': 3, Contatado: 2 };
    dela.por_segmento = { 'Energia solar': 1, 'Loja de bike': 1 };
    expect(compararDashboard(dela, calcularDashboard(linhas, hoje))).toEqual([]);
  });
});

describe('leadsDoSite', () => {
  it('mês → leads da série dela; série vazia → null', () => {
    expect(leadsDoSite({ serie_mensal: [{ mes: '2026-11', leads: 40, creds: 2 }, { mes: '2026-12', leads: 0, creds: 0 }] })).toEqual({ '2026-11': 40, '2026-12': 0 });
    expect(leadsDoSite({ serie_mensal: [] })).toBeNull();
    expect(leadsDoSite({})).toBeNull();
  });
});
