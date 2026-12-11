import { describe, expect, it } from 'vitest';
import { LIMITE_IDS_EXPORTACAO, contatoSchema, criarVinculoSchema, editarVinculoSchemas, exportarQuerySchema, vencidasQuerySchema } from './esteiras.schemas';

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

describe('campos do site de prospecção na edição Starlink', () => {
  const editar = (campos: Record<string, unknown>) => editarVinculoSchemas.STARLINK.safeParse({ campos });

  it('aceita só os valores das listas do site (status, Status VSM, pendência, canal, prioridade, interesse)', () => {
    expect(editar({ statusComercial: 'Em atendimento' }).success).toBe(true);
    expect(editar({ statusComercial: 'Em negociação' }).success).toBe(false);
    expect(editar({ statusVsm: 'Aprovado', pendenciaVsm: 'Falta treinar', canal: 'Bradel', prioridade: 'Média', interesseParceiro: 'A avaliar' }).success).toBe(true);
    expect(editar({ canal: 'Varejo' }).success).toBe(false);
  });

  it('vazio limpa o campo', () => {
    const r = editar({ statusComercial: '' });
    expect(r.success && r.data.campos.statusComercial).toBeNull();
  });
});

describe('telefone do Novo parceiro (manual 2.7)', () => {
  const tel = (telefone: string) => criarVinculoSchema.safeParse({ nome: 'Loja', telefone }).success;
  it('fixo com 10 dígitos e celular com 9 após o DDD; o 55 da frente sai', () => {
    expect(tel('(94) 3322-1100')).toBe(true);
    expect(tel('(94) 99123-4567')).toBe(true);
    expect(tel('+55 94 99123-4567')).toBe(true);
    expect(tel('5594991234567')).toBe(true);
    expect(tel('(94) 89123-4567')).toBe(false);
    expect(tel('123456789')).toBe(false);
  });
});
