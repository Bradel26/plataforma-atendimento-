/**
 * Produtividade dos parceiros Starlink (puro, sem tela): filtros, indicadores,
 * distribuição por estado, ordenação e CSV. Mesmas contas da aba Produtividade do
 * site de prospecção, sobre os parceiros que a API devolve (`jaVendeu` SIM).
 */

export type ParceiroProdutivo = {
  id: string;
  nome: string;
  cnpj: string | null;
  cidade: string | null;
  uf: string | null;
  responsavel: string | null;
  vendas: number;
  instalacoes: number;
};

export type FiltrosProdutividade = { uf: string; cidade: string; responsavel: string; busca: string };
export const SEM_FILTROS: FiltrosProdutividade = { uf: '', cidade: '', responsavel: '', busca: '' };

export type Ordem = 'vendas' | 'instalacoes' | 'nome';

const comparaNome = (a: string, b: string) => a.localeCompare(b, 'pt-BR');
const soDigitos = (s: string) => s.replace(/\D/g, '');
const unicos = (xs: Array<string | null>) => [...new Set(xs.filter((x): x is string => !!x && x.trim() !== ''))].sort(comparaNome);

export function filtrar(lista: ParceiroProdutivo[], f: FiltrosProdutividade): ParceiroProdutivo[] {
  const busca = f.busca.trim().toLowerCase();
  const buscaDigitos = soDigitos(busca);
  return lista.filter((p) => {
    if (f.uf && p.uf !== f.uf) return false;
    if (f.cidade && (p.cidade ?? '').trim() !== f.cidade) return false;
    if (f.responsavel && p.responsavel !== f.responsavel) return false;
    if (busca) {
      const texto = `${p.nome} ${p.cidade ?? ''}`.toLowerCase();
      const porCnpj = buscaDigitos.length >= 3 && soDigitos(p.cnpj ?? '').includes(buscaDigitos);
      if (!texto.includes(busca) && !porCnpj) return false;
    }
    return true;
  });
}

/** Opções dos filtros; as cidades dependem do estado escolhido. */
export function opcoesDosFiltros(lista: ParceiroProdutivo[], uf: string) {
  return {
    ufs: unicos(lista.map((p) => p.uf)),
    cidades: unicos((uf ? lista.filter((p) => p.uf === uf) : lista).map((p) => p.cidade?.trim() ?? null)),
    responsaveis: unicos(lista.map((p) => p.responsavel)),
  };
}

export type Indicadores = {
  parceiros: number;
  vendas: number;
  /** Uma casa decimal; 0 sem parceiros. */
  mediaPorParceiro: number;
  instalacoes: number;
  estados: number;
  maiorVolume: { nome: string; vendas: number } | null;
};

export function indicadores(lista: ParceiroProdutivo[]): Indicadores {
  const vendas = lista.reduce((s, p) => s + p.vendas, 0);
  const instalacoes = lista.reduce((s, p) => s + p.instalacoes, 0);
  let topo: ParceiroProdutivo | null = null;
  for (const p of lista) if (!topo || p.vendas > topo.vendas) topo = p;
  return {
    parceiros: lista.length,
    vendas,
    mediaPorParceiro: lista.length ? Math.round((vendas / lista.length) * 10) / 10 : 0,
    instalacoes,
    estados: new Set(lista.map((p) => p.uf).filter(Boolean)).size,
    maiorVolume: topo ? { nome: topo.nome, vendas: topo.vendas } : null,
  };
}

/** Parceiros e vendas por estado, do maior número de parceiros para o menor. Sem UF fica de fora. */
export function porEstado(lista: ParceiroProdutivo[]): Array<{ uf: string; parceiros: number; vendas: number }> {
  const mapa = new Map<string, { parceiros: number; vendas: number }>();
  for (const p of lista) {
    if (!p.uf) continue;
    const atual = mapa.get(p.uf) ?? { parceiros: 0, vendas: 0 };
    mapa.set(p.uf, { parceiros: atual.parceiros + 1, vendas: atual.vendas + p.vendas });
  }
  return [...mapa.entries()]
    .map(([uf, v]) => ({ uf, ...v }))
    .sort((a, b) => b.parceiros - a.parceiros || comparaNome(a.uf, b.uf));
}

export function ordenar(lista: ParceiroProdutivo[], ordem: Ordem): ParceiroProdutivo[] {
  return [...lista].sort((a, b) => {
    if (ordem === 'nome') return comparaNome(a.nome, b.nome);
    if (ordem === 'instalacoes') return b.instalacoes - a.instalacoes || b.vendas - a.vendas || comparaNome(a.nome, b.nome);
    return b.vendas - a.vendas || b.instalacoes - a.instalacoes || comparaNome(a.nome, b.nome);
  });
}

/** Instalações ÷ vendas, em %; `null` sem vendas. */
export const conversao = (p: ParceiroProdutivo) => (p.vendas > 0 ? Math.round((p.instalacoes / p.vendas) * 100) : null);

/** `00.000.000/0000-00` com 14 dígitos; senão, como veio. */
export function formatarCnpj(v: string | null): string {
  const d = soDigitos(v ?? '');
  if (d.length !== 14) return v ?? '';
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
}

/** CSV para o Excel: BOM (acentos), `;` e aspas em toda célula. Fórmulas são neutralizadas. */
export function csvDaProdutividade(lista: ParceiroProdutivo[]): string {
  const celula = (v: string | number) => {
    let s = String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };
  const cabecalho = ['Parceiro', 'CNPJ', 'Cidade', 'UF', 'Responsável', 'Vendas (concluídas)', 'Antenas instaladas'];
  const linhas = lista.map((p) =>
    [p.nome, formatarCnpj(p.cnpj), p.cidade ?? '', p.uf ?? '', p.responsavel ?? '', p.vendas, p.instalacoes].map(celula).join(';'),
  );
  return '﻿' + [cabecalho.map(celula).join(';'), ...linhas].join('\r\n');
}
