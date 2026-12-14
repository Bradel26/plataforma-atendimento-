import { describe, expect, it } from 'vitest';
import { CAMPOS_STARLINK_VAZIO } from './starlink';
import { chaveDoVinculo, encerradoDoVinculo, type VinculoDaEtapa } from './etapaDoVinculo';

const starlink = (campos: Partial<typeof CAMPOS_STARLINK_VAZIO>, estagio: VinculoDaEtapa['estagio'] = { chave: 'SL_EM_ATENDIMENTO', tipoEtapa: 'NORMAL' }): VinculoDaEtapa => ({
  operacao: 'STARLINK',
  estagio,
  starlink: { credenciamentoId: 'x', ...CAMPOS_STARLINK_VAZIO, ...campos },
});

describe('chaveDoVinculo', () => {
  it('Starlink: a etapa vem dos campos, nao do estagio gravado', () => {
    expect(chaveDoVinculo(starlink({ prontoVenda: true }))).toBe('SL_PRONTO_VENDA');
  });
  it('Starlink sem a linha de campos: Aguardando', () => {
    expect(chaveDoVinculo({ operacao: 'STARLINK', estagio: { chave: 'SL_CONTRATO', tipoEtapa: 'NORMAL' }, starlink: null })).toBe('SL_AGUARDANDO');
  });
  it('TIM: a chave do estagio gravado; desconhecida vira nula', () => {
    expect(chaveDoVinculo({ operacao: 'TIM', estagio: { chave: 'TIM_DESISTENCIA', tipoEtapa: 'NORMAL' }, starlink: null })).toBe('TIM_DESISTENCIA');
    expect(chaveDoVinculo({ operacao: 'TIM', estagio: { chave: 'XPTO', tipoEtapa: 'SAIDA' }, starlink: null })).toBeNull();
  });
});

describe('encerradoDoVinculo', () => {
  it('Starlink perdido e encerrado mesmo com o estagio gravado ativo', () => {
    expect(encerradoDoVinculo(starlink({ perdido: true }))).toBe(true);
  });
  it('Starlink em andamento nao e encerrado mesmo com o estagio gravado de saida', () => {
    expect(encerradoDoVinculo(starlink({ cnpjApto: true }, { chave: 'SL_DESCARTADO', tipoEtapa: 'SAIDA' }))).toBe(false);
  });
  it('TIM: saida do catalogo e encerrado', () => {
    expect(encerradoDoVinculo({ operacao: 'TIM', estagio: { chave: 'TIM_DESCREDENCIADO', tipoEtapa: 'NORMAL' }, starlink: null })).toBe(true);
  });
  it('TIM com chave desconhecida: vale o tipo do estagio gravado', () => {
    expect(encerradoDoVinculo({ operacao: 'TIM', estagio: { chave: null, tipoEtapa: 'SAIDA' }, starlink: null })).toBe(true);
    expect(encerradoDoVinculo({ operacao: 'TIM', estagio: { chave: null, tipoEtapa: 'NORMAL' }, starlink: null })).toBe(false);
  });
});
