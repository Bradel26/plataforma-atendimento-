import { describe, expect, it } from 'vitest';
import { avisoDasPlanilhas, camposDoEnvio, nomeDoCampo, resumoDoEnvio, valorDoExemplo, type EstadoPlanilhas, type ExecucaoPlanilha } from './planilhasCampo';

const envio = (e: Partial<ExecucaoPlanilha> = {}): ExecucaoPlanilha => ({
  id: 'e1', iniciadaEm: '2026-12-11T20:58:00.000Z', terminadaEm: '2026-12-11T20:58:30.000Z', simulacao: true, arquivo: 'CONSOLIDADO', nomeArquivo: 'c.xlsm',
  linhas: 324, criados: 0, atualizados: 12, semMudanca: 312, naoEncontrados: 0, pendencias: [], campos: {}, exemplos: [], erro: null, ...e,
});
const estado = (e: Partial<EstadoPlanilhas> = {}): EstadoPlanilhas => ({ configurado: true, agenteConfigurado: true, gravando: false, execucoes: [envio()], ...e });

describe('planilhas da pasta de rede na tela', () => {
  it('resumo do envio', () => {
    expect(resumoDoEnvio(envio())).toBe('324 linhas · 12 atualizadas');
    expect(resumoDoEnvio(envio({ criados: 1, naoEncontrados: 3, pendencias: [{ linha: 2, nome: null, motivo: 'x' }] }))).toBe('324 linhas · 1 nova · 12 atualizadas · 3 sem ficha · 1 pendência');
    expect(resumoDoEnvio(envio({ erro: 'PLANILHA_VAZIA' }))).toBe('Erro: PLANILHA_VAZIA');
    expect(resumoDoEnvio(envio({ terminadaEm: null }))).toBe('Em andamento');
  });

  it('campos alterados do mais frequente ao menos, com nome legível', () => {
    expect(camposDoEnvio(envio({ campos: { 'starlink.vendasVsm': 2, 'conta.nomeFantasia': 5, 'x.novo': 2 } }))).toEqual([
      { campo: 'conta.nomeFantasia', nome: 'Nome fantasia', vezes: 5 },
      { campo: 'starlink.vendasVsm', nome: 'Vendas VSM', vezes: 2 },
      { campo: 'x.novo', nome: 'x.novo', vezes: 2 },
    ]);
    expect(nomeDoCampo('starlink.pendenciaVsm')).toBe('Pendência VSM');
  });

  it('valor de exemplo: data, booleano e vazio', () => {
    expect(valorDoExemplo('2026-09-02T00:00:00.000Z')).toBe('02/09/2026');
    expect(valorDoExemplo(true)).toBe('Sim');
    expect(valorDoExemplo(null)).toBe('—');
    expect(valorDoExemplo(3)).toBe('3');
  });

  it('aviso: sem configuração, sem envio, último com erro ou silêncio longo', () => {
    const agora = new Date('2026-12-11T21:00:00.000Z');
    expect(avisoDasPlanilhas(estado(), agora)).toBeNull();
    expect(avisoDasPlanilhas(estado({ agenteConfigurado: false }), agora)).toMatch(/não está configurado/);
    expect(avisoDasPlanilhas(estado({ execucoes: [] }), agora)).toMatch(/Nenhuma planilha recebida/);
    expect(avisoDasPlanilhas(estado({ execucoes: [envio({ erro: 'falhou' })] }), agora)).toMatch(/falhou/);
    expect(avisoDasPlanilhas(estado(), new Date('2026-12-13T09:00:00.000Z'))).toMatch(/há 36 horas/);
  });
});
