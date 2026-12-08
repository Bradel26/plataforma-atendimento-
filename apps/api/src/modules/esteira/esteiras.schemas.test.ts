import { describe, expect, it } from 'vitest';
import { LIMITE_IDS_EXPORTACAO, contatoSchema, editarVinculoSchemas, exportarQuerySchema, vencidasQuerySchema } from './esteiras.schemas';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

describe('exportarQuerySchema — ids da seleção', () => {
  it('sem ids: exporta pelos filtros (ids indefinido)', () => {
    expect(exportarQuerySchema.parse({}).ids).toBeUndefined();
    expect(exportarQuerySchema.parse({ ids: '' }).ids).toBeUndefined();
  });

  it('aceita CSV e parâmetro repetido, sem repetir id', () => {
    expect(exportarQuerySchema.parse({ ids: `${uuid(1)}, ${uuid(2)},${uuid(1)}` }).ids).toEqual([uuid(1), uuid(2)]);
    expect(exportarQuerySchema.parse({ ids: [uuid(3), uuid(4)] }).ids).toEqual([uuid(3), uuid(4)]);
  });

  it('id que não é uuid → erro (400)', () => {
    expect(exportarQuerySchema.safeParse({ ids: `${uuid(1)},abc` }).success).toBe(false);
  });

  it(`no máximo ${LIMITE_IDS_EXPORTACAO} ids`, () => {
    const ate = Array.from({ length: LIMITE_IDS_EXPORTACAO }, (_, i) => uuid(i)).join(',');
    expect(exportarQuerySchema.parse({ ids: ate }).ids).toHaveLength(LIMITE_IDS_EXPORTACAO);
    const demais = Array.from({ length: LIMITE_IDS_EXPORTACAO + 1 }, (_, i) => uuid(i)).join(',');
    expect(exportarQuerySchema.safeParse({ ids: demais }).success).toBe(false);
  });
});

describe('vencidasQuerySchema', () => {
  it('aceita a operacao como na URL ou o codigo, e limita a lista', () => {
    expect(vencidasQuerySchema.parse({ operacao: 'starlink' })).toEqual({ operacao: 'STARLINK', limite: 20 });
    expect(vencidasQuerySchema.parse({ operacao: 'TIM', limite: '5' })).toEqual({ operacao: 'TIM', limite: 5 });
    expect(vencidasQuerySchema.parse({})).toEqual({ limite: 20 });
  });
  it('recusa operacao desconhecida e limite fora da faixa', () => {
    expect(vencidasQuerySchema.safeParse({ operacao: 'vivo' }).success).toBe(false);
    expect(vencidasQuerySchema.safeParse({ limite: '0' }).success).toBe(false);
    expect(vencidasQuerySchema.safeParse({ limite: '500' }).success).toBe(false);
  });
});

describe('contatoSchema', () => {
  const completo = { tipo: 'WhatsApp', data: '2026-12-03', resumo: 'Falou com o dono', proximaAcao: 'Enviar proposta', proximaAcaoEm: '2026-12-08' };

  it('aceita o corpo completo', () => {
    expect(contatoSchema.parse(completo)).toEqual(completo);
  });

  it('recusa tipo fora da lista, resumo vazio e data fora do formato', () => {
    expect(contatoSchema.safeParse({ ...completo, tipo: 'Fax' }).success).toBe(false);
    expect(contatoSchema.safeParse({ ...completo, resumo: '   ' }).success).toBe(false);
    expect(contatoSchema.safeParse({ ...completo, data: '03/12/2026' }).success).toBe(false);
    expect(contatoSchema.safeParse({ ...completo, proximaAcaoEm: '' }).success).toBe(false);
    // Dia que nao existe: 400 na validacao, nao 500 nem 02/03 gravado.
    expect(contatoSchema.safeParse({ ...completo, data: '2026-02-30' }).success).toBe(false);
    expect(contatoSchema.safeParse({ ...completo, proximaAcaoEm: '2026-02-30' }).success).toBe(false);
    expect(editarVinculoSchemas.TIM.safeParse({ proximaAcao: 'Ligar', proximaAcaoEm: '2026-02-30' }).success).toBe(false);
  });
});

describe('editarVinculoSchemas — proxima acao', () => {
  for (const operacao of ['TIM', 'STARLINK'] as const) {
    const schema = editarVinculoSchemas[operacao];

    it(`${operacao}: texto e data andam juntos`, () => {
      expect(schema.safeParse({ proximaAcao: 'Ligar', proximaAcaoEm: '2026-12-08' }).success).toBe(true);
      expect(schema.safeParse({ proximaAcao: 'Ligar' }).success).toBe(false);
      expect(schema.safeParse({ proximaAcaoEm: '2026-12-08' }).success).toBe(false);
      expect(schema.safeParse({ proximaAcao: 'Ligar', proximaAcaoEm: null }).success).toBe(false);
    });

    it(`${operacao}: limpar os dois e permitido, e nao mexer nos dois tambem`, () => {
      expect(schema.safeParse({ proximaAcao: null, proximaAcaoEm: null }).success).toBe(true);
      expect(schema.safeParse({}).success).toBe(true);
    });
  }
});

describe('editarVinculoSchemas.STARLINK — perfil da empresa', () => {
  it('aceita segmento, situação do cadastro (com o texto original) e telecom, como a importação manda', () => {
    const campos = { segmento: 'ENERGIA_SOLAR', situacaoCadastro: 'OUTRO', situacaoCadastroObs: 'cpf errado', trabalhaTelecom: true };
    expect(editarVinculoSchemas.STARLINK.parse({ campos }).campos).toEqual(campos);
  });
  it('recusa segmento fora da lista', () => {
    expect(editarVinculoSchemas.STARLINK.safeParse({ campos: { segmento: 'Telecom' } }).success).toBe(false);
  });
});
