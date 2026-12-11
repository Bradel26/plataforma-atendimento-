import { describe, expect, it } from 'vitest';
import {
  SEM_FILTROS,
  conversao,
  csvDaProdutividade,
  filtrar,
  formatarCnpj,
  indicadores,
  opcoesDosFiltros,
  ordenar,
  porEstado,
  antenasInstaladas,
  csvDosInstaladores,
  podio,
  type ParceiroProdutivo,
} from './produtividadeCampo';

const p = (over: Partial<ParceiroProdutivo>): ParceiroProdutivo => ({
  id: over.nome ?? 'x',
  nome: 'Parceiro',
  cnpj: null,
  idVsm: null,
  razaoSocial: null,
  cidade: null,
  uf: null,
  responsavel: null,
  vendas: 0,
  instalacoes: 0,
  ...over,
});

const LISTA = [
  p({ nome: 'Alfa', uf: 'GO', cidade: 'Goiânia', responsavel: 'Ana', vendas: 10, instalacoes: 8, cnpj: '12345678000199' }),
  p({ nome: 'Beta', uf: 'GO', cidade: 'Anápolis', responsavel: 'Bruno', vendas: 3, instalacoes: 3 }),
  p({ nome: 'Gama', uf: 'TO', cidade: 'Palmas', responsavel: 'Ana', vendas: 0, instalacoes: 0 }),
  p({ nome: 'Delta', uf: null, cidade: null, responsavel: null, vendas: 5, instalacoes: 1 }),
];

describe('indicadores', () => {
  it('soma vendas e instalações, média com uma casa e o maior volume', () => {
    expect(indicadores(LISTA)).toEqual({
      parceiros: 4,
      vendas: 18,
      mediaPorParceiro: 4.5,
      instalacoes: 12,
      estados: 2,
      maiorVolume: { nome: 'Alfa', vendas: 10 },
    });
  });

  it('lista vazia não divide por zero', () => {
    expect(indicadores([])).toMatchObject({ parceiros: 0, mediaPorParceiro: 0, maiorVolume: null });
  });
});

describe('porEstado', () => {
  it('agrupa por UF, ignora sem UF e ordena por número de parceiros', () => {
    expect(porEstado(LISTA)).toEqual([
      { uf: 'GO', parceiros: 2, vendas: 13 },
      { uf: 'TO', parceiros: 1, vendas: 0 },
    ]);
  });
});

describe('filtrar', () => {
  it('por estado, cidade e responsável', () => {
    expect(filtrar(LISTA, { ...SEM_FILTROS, uf: 'GO' }).map((x) => x.nome)).toEqual(['Alfa', 'Beta']);
    expect(filtrar(LISTA, { ...SEM_FILTROS, uf: 'GO', cidade: 'Anápolis' }).map((x) => x.nome)).toEqual(['Beta']);
    expect(filtrar(LISTA, { ...SEM_FILTROS, responsavel: 'Ana' }).map((x) => x.nome)).toEqual(['Alfa', 'Gama']);
  });

  it('busca por nome, cidade e CNPJ (com ou sem pontuação)', () => {
    expect(filtrar(LISTA, { ...SEM_FILTROS, busca: 'palm' }).map((x) => x.nome)).toEqual(['Gama']);
    expect(filtrar(LISTA, { ...SEM_FILTROS, busca: '12.345.678' }).map((x) => x.nome)).toEqual(['Alfa']);
    expect(filtrar(LISTA, { ...SEM_FILTROS, busca: 'BETA' }).map((x) => x.nome)).toEqual(['Beta']);
  });
});

describe('opcoesDosFiltros', () => {
  it('cidades seguem o estado escolhido', () => {
    expect(opcoesDosFiltros(LISTA, '').cidades).toEqual(['Anápolis', 'Goiânia', 'Palmas']);
    expect(opcoesDosFiltros(LISTA, 'TO').cidades).toEqual(['Palmas']);
    expect(opcoesDosFiltros(LISTA, '').ufs).toEqual(['GO', 'TO']);
    expect(opcoesDosFiltros(LISTA, '').responsaveis).toEqual(['Ana', 'Bruno']);
  });
});

describe('ordenar', () => {
  it('por vendas (padrão), instalações e nome', () => {
    expect(ordenar(LISTA, 'vendas').map((x) => x.nome)).toEqual(['Alfa', 'Delta', 'Beta', 'Gama']);
    expect(ordenar(LISTA, 'instalacoes').map((x) => x.nome)).toEqual(['Alfa', 'Beta', 'Delta', 'Gama']);
    expect(ordenar(LISTA, 'nome').map((x) => x.nome)).toEqual(['Alfa', 'Beta', 'Delta', 'Gama']);
  });

  it('não altera a lista original', () => {
    const copia = [...LISTA];
    ordenar(LISTA, 'nome');
    expect(LISTA).toEqual(copia);
  });
});

describe('conversao e formatarCnpj', () => {
  it('instalações sobre vendas, nulo sem vendas', () => {
    expect(conversao(LISTA[0]!)).toBe(80);
    expect(conversao(LISTA[2]!)).toBeNull();
  });

  it('formata só com 14 dígitos', () => {
    expect(formatarCnpj('12345678000199')).toBe('12.345.678/0001-99');
    expect(formatarCnpj('123')).toBe('123');
    expect(formatarCnpj(null)).toBe('');
  });
});

describe('csvDaProdutividade', () => {
  it('BOM, separador ; e aspas escapadas', () => {
    const csv = csvDaProdutividade([p({ nome: 'Loja "A"', uf: 'GO', vendas: 2, instalacoes: 1 })]);
    expect(csv.startsWith('﻿')).toBe(true);
    const [cab, linha] = csv.slice(1).split('\r\n');
    expect(cab!.split(';')).toHaveLength(8);
    expect(cab).toContain('"ID VSM"');
    expect(linha).toBe('"Loja ""A""";"";"";"";"GO";"";"2";"1"');
  });

  it('neutraliza fórmula no começo da célula', () => {
    const csv = csvDaProdutividade([p({ nome: '=HYPERLINK("x")' })]);
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
  });
});

describe('busca por ID VSM e razão social', () => {
  it('acha pelo ID VSM (sem diferenciar caixa) e pela razão social', () => {
    const lista = [p({ nome: 'Loja X', idVsm: 'VSM-889', razaoSocial: 'X Comércio Ltda' }), p({ nome: 'Outra' })];
    expect(filtrar(lista, { ...SEM_FILTROS, busca: 'vsm-889' }).map((x) => x.nome)).toEqual(['Loja X']);
    expect(filtrar(lista, { ...SEM_FILTROS, busca: 'comércio' }).map((x) => x.nome)).toEqual(['Loja X']);
  });
});

describe('podio', () => {
  it('os 3 que mais venderam, na ordem', () => {
    const lista = [p({ nome: 'A', vendas: 5 }), p({ nome: 'B', vendas: 9 }), p({ nome: 'C', vendas: 1 }), p({ nome: 'D', vendas: 7 })];
    expect(podio(lista).map((x) => x.nome)).toEqual(['B', 'D', 'A']);
  });

  it('some quando o primeiro não tem venda', () => {
    expect(podio([p({ nome: 'A', vendas: 0 })])).toEqual([]);
    expect(podio([])).toEqual([]);
  });
});

describe('antenasInstaladas', () => {
  it('soma as dos parceiros com venda e as dos instaladores sem venda, sem contar o mesmo duas vezes', () => {
    const vendedores = [p({ id: 'a', instalacoes: 4 }), p({ id: 'b', instalacoes: 2 })];
    const instaladores = [p({ id: 'c', instalacoes: 3 }), p({ id: 'b', instalacoes: 2 })];
    expect(antenasInstaladas(vendedores, instaladores)).toEqual({ total: 9, deInstaladores: 3 });
  });
});

describe('csvDosInstaladores', () => {
  it('colunas do site: parceiro, razão social, ID VSM, cidade, UF, consultor, antenas e vendas', () => {
    const csv = csvDosInstaladores([p({ nome: 'Loja', razaoSocial: 'Loja Ltda', idVsm: '77', uf: 'PA', instalacoes: 3, vendas: 0 })]);
    const [cab, linha] = csv.slice(1).split('\r\n');
    expect(cab).toBe('"Parceiro";"Razão social";"ID VSM";"Cidade";"UF";"Responsável";"Antenas instaladas";"Vendas concluídas"');
    expect(linha).toBe('"Loja";"Loja Ltda";"77";"";"PA";"";"3";"0"');
  });
});
