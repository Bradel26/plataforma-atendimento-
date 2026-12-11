/** Tipos e regras puras da aba Prospecção do Campo Starlink (espelho de `campo/prospeccao` na API). */

import type { GeoVisaoGeral } from './mapaCampo';

export type Escopo = 'MAPS' | 'SOCIAL' | 'AMBOS' | 'RECEITA';

export type Candidato = {
  nome: string;
  tipo: string;
  endereco: string;
  cidade: string;
  uf: string;
  telefone: string;
  whatsapp: boolean;
  site: string;
  fonte: string;
  rede: 'Instagram' | 'Facebook' | null;
  handle: string | null;
  lat: number | null;
  lng: number | null;
  origem: 'MAPS' | 'SOCIAL' | 'RECEITA';
  perfil: string;
  jaNaBase: boolean;
  /** Só nos achados da Receita Federal. */
  cnpj?: string;
  razaoSocial?: string;
  email?: string;
  microrregiao?: string;
  /** Ponto do município no mapa geral; `null` fora do mapa. */
  ponto?: [number, number] | null;
};

export type ResultadoDaBusca = {
  pesquisaId: string;
  consulta: string;
  total: number;
  novos: number;
  excluidos: number;
  resultados: Candidato[];
};

export type PesquisaResumo = {
  id: string;
  termo: string;
  uf: string;
  cidade: string;
  microrregiao: string;
  escopo: Escopo;
  total: number;
  novos: number;
  atualizadoEm: string;
};

export const ROTULO_DO_ESCOPO: Record<Escopo, string> = {
  MAPS: 'Google Maps',
  SOCIAL: 'Redes sociais (Instagram/Facebook)',
  AMBOS: 'Google Maps + redes sociais',
  RECEITA: 'Receita Federal (CNPJ)',
};

/** Sugestões de termo do site de prospecção, por grupo. */
export const SUGESTOES: Array<{ grupo: string; termos: Array<{ rotulo: string; termo: string; escopo?: Escopo }> }> = [
  {
    grupo: 'Starlink',
    termos: [
      { rotulo: 'revenda Starlink', termo: 'revenda Starlink' },
      { rotulo: 'instalador Starlink', termo: 'instalador de antena Starlink' },
      { rotulo: 'assistência Starlink', termo: 'assistência técnica Starlink' },
    ],
  },
  {
    grupo: 'Satélite',
    termos: [
      { rotulo: 'antenas VSAT', termo: 'antena VSAT internet via satélite' },
      { rotulo: 'antenas banda KU', termo: 'instalação de antena banda KU satélite' },
      { rotulo: 'internet via satélite', termo: 'internet via satélite' },
    ],
  },
  {
    grupo: 'Segurança eletrônica',
    termos: [
      { rotulo: 'CFTV / câmeras', termo: 'instalação de CFTV e câmeras de segurança' },
      { rotulo: 'monitoramento / alarmes', termo: 'sistemas de monitoramento e alarmes' },
      { rotulo: 'segurança eletrônica', termo: 'empresa de segurança eletrônica' },
    ],
  },
];

/** Os 4 estados do mapa primeiro; depois os demais em ordem alfabética. */
export const UFS_DA_PROSPECCAO = [
  'PA', 'TO', 'MA', 'GO',
  'AC', 'AL', 'AM', 'AP', 'BA', 'CE', 'DF', 'ES', 'MG', 'MS', 'MT', 'PB', 'PE', 'PI', 'PR', 'RJ', 'RN', 'RO', 'RR', 'RS', 'SC', 'SE', 'SP',
] as const;

/** Só http/https vira link na tela (o endereço vem da web). */
export function linkSeguro(url: string | null | undefined): string | null {
  const u = String(url ?? '').trim();
  return /^https?:\/\//i.test(u) ? u : null;
}

/** "antena · Marabá/PA · Google Maps" (o que o histórico mostra de cada busca). */
export function descricaoDaPesquisa(p: Pick<PesquisaResumo, 'termo' | 'cidade' | 'uf' | 'escopo'> & { microrregiao?: string }): string {
  const lugar = p.cidade || (p.microrregiao ? `microrregião ${p.microrregiao}` : '');
  const local = [lugar, p.uf].filter(Boolean).join('/') || 'Brasil';
  return [p.termo || 'termo padrão Starlink', local, ROTULO_DO_ESCOPO[p.escopo]].join(' · ');
}

/** Depois de cadastrar: o achado passa a constar como "já na base" (mesmo nome e telefone). */
export function marcarCadastrado(lista: Candidato[], achado: Candidato): Candidato[] {
  return lista.map((c) => (c.nome === achado.nome && c.telefone === achado.telefone && c.fonte === achado.fonte ? { ...c, jaNaBase: true } : c));
}

/** 12345678000195 → 12.345.678/0001-95 */
export function formatarCnpj(cnpj: string | null | undefined): string {
  const d = String(cnpj ?? '').replace(/\D/g, '');
  return d.length === 14 ? `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}` : '';
}

/** Microrregiões do estado (filtro da busca), da geometria do mapa. */
export function microrregioesDoEstado(geo: GeoVisaoGeral, uf: string): string[] {
  return [...new Set(geo.regioes.filter((r) => r.uf === uf).map((r) => r.n))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
}

/** Histórico pela região (estado) da pesquisa; vazio mostra todas. */
export function filtrarHistorico(lista: PesquisaResumo[], uf: string): PesquisaResumo[] {
  return uf ? lista.filter((p) => p.uf === uf) : lista;
}
