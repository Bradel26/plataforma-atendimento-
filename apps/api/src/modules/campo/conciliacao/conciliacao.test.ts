import { describe, expect, it } from 'vitest';
import { CAMPOS_STARLINK_VAZIO } from '../../esteira/starlink';
import {
  CONCILIACAO_MINIMO,
  camposParaCompletar,
  chaveDoPar,
  chaveDoTelefone,
  encontrarPares,
  escolherPrincipal,
  pontuar,
  similaridadeDeNome,
  type FichaConciliacao,
} from './conciliacao';

const ficha = (f: Partial<FichaConciliacao> & { id: string }): FichaConciliacao => ({
  contatoId: `contato-${f.id}`,
  cpf: null,
  cnpj: null,
  idVsm: null,
  camposPreenchidos: 0,
  nomes: ['Parceiro'],
  fantasia: null,
  telefones: [],
  email: null,
  cidade: null,
  uf: null,
  etapaOrdem: 0,
  etapaSaida: false,
  ultimaInteracaoEm: new Date('2026-12-01T00:00:00Z'),
  ...f,
});

describe('chaveDoTelefone', () => {
  it('ignora máscara e o 55 do país e casa celular com e sem o nono dígito', () => {
    expect(chaveDoTelefone('+55 (94) 99123-4567')).toBe(chaveDoTelefone('94 9123-4567'));
    expect(chaveDoTelefone('(94) 99123-4567')).toBe('9491234567');
  });
  it('descarta número curto demais para identificar alguém', () => {
    expect(chaveDoTelefone('91234567')).toBeNull();
    expect(chaveDoTelefone(null)).toBeNull();
  });
});

describe('similaridadeDeNome', () => {
  it('ignora sufixo societário, acento e palavras de ligação', () => {
    expect(similaridadeDeNome('COMERCIAL SILVA LTDA ME', 'Silva Comércio')).toBe(1);
  });
  it('nomes sem palavra em comum dão zero', () => {
    expect(similaridadeDeNome('Norte Telecom', 'Antenas Paraná')).toBe(0);
  });
});

describe('pontuar', () => {
  it('mesmo contato ou mesmo CPF é certeza', () => {
    expect(pontuar(ficha({ id: 'a', contatoId: 'p1' }), ficha({ id: 'b', contatoId: 'p1' }))).toMatchObject({ decisivo: true, score: 100 });
    expect(pontuar(ficha({ id: 'a', cpf: '123.456.789-00' }), ficha({ id: 'b', cpf: '12345678900' }))).toMatchObject({
      decisivo: true,
      sinais: { cpf: true },
    });
  });

  it('mesmo contato com CNPJs diferentes não é certeza: pode ser duas empresas da mesma pessoa', () => {
    const r = pontuar(
      ficha({ id: 'a', contatoId: 'p1', cnpj: '11.222.333/0001-44' }),
      ficha({ id: 'b', contatoId: 'p1', cnpj: '55666777000188' }),
    );
    expect(r.decisivo).toBe(false);
    expect(r.sinais).toMatchObject({ contato: true, cnpjDiferente: true });
    expect(r.score).toBeGreaterThanOrEqual(CONCILIACAO_MINIMO);
    expect(r.score).toBeLessThan(70);
  });

  it('mesmo contato com CNPJ só de um lado continua certeza', () => {
    expect(pontuar(ficha({ id: 'a', contatoId: 'p1', cnpj: '11222333000144' }), ficha({ id: 'b', contatoId: 'p1' })).decisivo).toBe(true);
  });

  it('CNPJs diferentes afastam o par mesmo com nome e telefone iguais', () => {
    const base = { nomes: ['Norte Telecom'], telefones: ['9491234567'], cidade: 'Marabá', uf: 'PA' };
    const r = pontuar(ficha({ id: 'a', ...base, cnpj: '11222333000144' }), ficha({ id: 'b', ...base, cnpj: '55666777000188' }));
    expect(r.sinais.cnpjDiferente).toBe(true);
    expect(r.score).toBeLessThan(CONCILIACAO_MINIMO);
  });

  it('nome parecido sozinho nunca basta', () => {
    const r = pontuar(ficha({ id: 'a', nomes: ['Norte Telecom'] }), ficha({ id: 'b', nomes: ['NORTE TELECOM LTDA'] }));
    expect(r.decisivo).toBe(false);
    expect(r.score).toBeLessThan(CONCILIACAO_MINIMO);
  });

  it('nome + telefone + cidade/UF passa do mínimo', () => {
    const a = ficha({ id: 'a', nomes: ['Norte Telecom'], telefones: ['9491234567'], cidade: 'Marabá', uf: 'PA' });
    const b = ficha({ id: 'b', nomes: ['NORTE TELECOM LTDA'], telefones: ['9491234567'], cidade: 'MARABA', uf: 'pa' });
    const r = pontuar(a, b);
    expect(r.sinais).toMatchObject({ nome: true, telefone: true, cidade: true, uf: true });
    expect(r.score).toBeGreaterThanOrEqual(80);
  });

  it('UF diferente afasta', () => {
    const base = { nomes: ['Norte Telecom'], telefones: ['9491234567'] };
    const mesma = pontuar(ficha({ id: 'a', ...base, uf: 'PA' }), ficha({ id: 'b', ...base, uf: 'PA' })).score;
    const outra = pontuar(ficha({ id: 'a', ...base, uf: 'PA' }), ficha({ id: 'b', ...base, uf: 'TO' })).score;
    expect(outra).toBeLessThan(mesma - 12);
  });
});

describe('encontrarPares', () => {
  const a = ficha({ id: 'a', nomes: ['Norte Telecom'], telefones: ['9491234567'], cidade: 'Marabá', uf: 'PA' });
  const b = ficha({ id: 'b', nomes: ['Norte Telecom Ltda'], telefones: ['9491234567'], cidade: 'Marabá', uf: 'PA' });
  const c = ficha({ id: 'c', nomes: ['Antenas Paraná'], telefones: ['9433334444'], cidade: 'Marabá', uf: 'PA' });

  it('acha o par provável e deixa de fora quem não tem nada em comum', () => {
    const pares = encontrarPares([a, b, c], new Set());
    expect(pares).toHaveLength(1);
    expect(pares[0]).toMatchObject({ chave: chaveDoPar('a', 'b'), confianca: 'PROVAVEL' });
  });

  it('par já recusado não volta', () => {
    expect(encontrarPares([a, b, c], new Set([chaveDoPar('b', 'a')]))).toHaveLength(0);
  });

  it('ordena por certeza e depois pela pontuação', () => {
    const d = ficha({ id: 'd', contatoId: 'mesmo' });
    const e = ficha({ id: 'e', contatoId: 'mesmo' });
    const pares = encontrarPares([a, b, d, e], new Set());
    expect(pares.map((p) => p.confianca)).toEqual(['CERTEZA', 'PROVAVEL']);
  });
});

describe('escolherPrincipal', () => {
  it('fica o cartão mais avançado na esteira', () => {
    expect(escolherPrincipal(ficha({ id: 'a', etapaOrdem: 2 }), ficha({ id: 'b', etapaOrdem: 5 }))).toBe('b');
  });
  it('cartão em etapa de saída (perdido) perde para um vivo', () => {
    expect(escolherPrincipal(ficha({ id: 'a', etapaOrdem: 9, etapaSaida: true }), ficha({ id: 'b', etapaOrdem: 1 }))).toBe('b');
  });
  it('o cartão com CNPJ fica, mesmo numa etapa anterior', () => {
    expect(escolherPrincipal(ficha({ id: 'a', etapaOrdem: 5 }), ficha({ id: 'b', etapaOrdem: 2, cnpj: '11222333000144' }))).toBe('b');
  });
  it('mesma etapa: fica o mais completo', () => {
    expect(escolherPrincipal(ficha({ id: 'a', etapaOrdem: 4, camposPreenchidos: 13 }), ficha({ id: 'b', etapaOrdem: 4, camposPreenchidos: 9 }))).toBe('a');
  });
  it('empate: o que teve interação mais recente', () => {
    const velho = ficha({ id: 'a', ultimaInteracaoEm: new Date('2026-10-01') });
    const novo = ficha({ id: 'b', ultimaInteracaoEm: new Date('2026-12-01') });
    expect(escolherPrincipal(velho, novo)).toBe('b');
  });
});

describe('camposParaCompletar', () => {
  it('só preenche o que o principal tem vazio; não sobrescreve nada', () => {
    const principal = { ...CAMPOS_STARLINK_VAZIO, contrato: true, segmento: null, vendasVsm: null };
    const absorvido = { ...CAMPOS_STARLINK_VAZIO, contrato: false, segmento: 'TELECOM_ISP' as const, vendasVsm: 3, treinamento: true };
    expect(camposParaCompletar(principal, absorvido)).toEqual({ segmento: 'TELECOM_ISP', vendasVsm: 3, treinamento: true });
  });
  it('NÃO (false) conta como preenchido', () => {
    const principal = { ...CAMPOS_STARLINK_VAZIO, treinamento: false };
    const absorvido = { ...CAMPOS_STARLINK_VAZIO, treinamento: true };
    expect(camposParaCompletar(principal, absorvido)).toEqual({});
  });
});

describe('ID VSM (regra do site dela)', () => {
  it('mesmo ID VSM é certeza, ignorando o que vem depois dos dígitos', () => {
    const p = pontuar(ficha({ id: 'a', nomes: ['Loja A'], idVsm: '4711' }), ficha({ id: 'b', nomes: ['Outro nome'], idVsm: '4711 - filial' }));
    expect(p).toMatchObject({ score: 100, decisivo: true, sinais: { idVsm: true } });
  });

  it('ID VSM diferente dos dois lados são cadastros distintos, mesmo com o mesmo contato', () => {
    const p = pontuar(ficha({ id: 'a', contatoId: 'c1', idVsm: '1' }), ficha({ id: 'b', contatoId: 'c1', idVsm: '2' }));
    expect(p).toMatchObject({ score: 0, decisivo: false, sinais: { idVsmDiferente: true } });
  });

  it('encontrarPares acha o par só pelo ID VSM e não lista ID VSM divergente', () => {
    const pares = encontrarPares(
      [
        ficha({ id: 'a', nomes: ['Alfa Telecom'], idVsm: '900' }),
        ficha({ id: 'b', nomes: ['Beta Antenas'], idVsm: '900' }),
        ficha({ id: 'c', contatoId: 'x', idVsm: '1' }),
        ficha({ id: 'd', contatoId: 'x', idVsm: '2' }),
      ],
      new Set(),
    );
    expect(pares.map((p) => [p.chave, p.confianca])).toEqual([['a|b', 'CERTEZA']]);
  });
});
