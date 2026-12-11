/** Varredura automática e fila de pendentes da Prospecção (espelho de `campo/prospeccao/varredura.service` na API). */

export type ResumoDaVarredura = {
  data: string;
  termo: string;
  cidades: string[];
  buscas: number;
  novos: number;
  jaNaBase: number;
  jaNaFila: number;
  excluidos: number;
  erros: number;
};

export type EstadoDaVarredura = {
  configurada: boolean;
  fontes: { maps: boolean; receita: boolean };
  cidadesPorDia: number;
  totalCidades: number;
  cobertura: number;
  ultimaEm: string | null;
  ultimoResumo: ResumoDaVarredura | null;
  pendentes: number;
};

export type Pendente = {
  id: string;
  nome: string;
  tipo: string;
  endereco: string;
  cidade: string;
  uf: string;
  telefone: string;
  whatsapp: boolean;
  site: string;
  fonte: string;
  rede: string | null;
  perfil: string;
  cnpj: string | null;
  razaoSocial: string | null;
  email: string | null;
  origem: 'VARREDURA' | 'RECEITA' | 'SITE_ANTIGO' | string;
  termo: string;
  encontradoEm: string;
  jaNaBase: boolean;
  /** Microrregião do município e consultor do território (regra do site dela). */
  microrregiao: string;
  responsavel: string;
};

function semAcento(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

export function filtrarPendentes(lista: Pendente[], f: { uf: string; busca: string; responsavel: string }): Pendente[] {
  const termo = semAcento(f.busca.trim());
  return lista.filter(
    (p) =>
      (!f.uf || p.uf === f.uf) &&
      (!f.responsavel || p.responsavel === f.responsavel) &&
      (!termo || semAcento(`${p.nome} ${p.cidade}`).includes(termo)),
  );
}

/** Consultores dos pendentes (filtro "Consultor"), sem repetir e sem o vazio. */
export function consultoresDosPendentes(lista: Pendente[]): string[] {
  return [...new Set(lista.map((p) => p.responsavel).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
}

function dataHora(iso: string): string {
  const d = new Date(iso);
  const dia = d.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  const hora = d.toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });
  return `${dia} ${hora}`;
}

/** "Varredura automática diária (10 cidades/dia) · última: … · 7 novo(s) · cobertura: 350/745 cidades". */
export function linhaDaVarredura(e: EstadoDaVarredura): string {
  if (!e.configurada) return 'Varredura automática parada: falta importar a base da Receita Federal';
  const fontes = [e.fontes.receita && 'base da Receita', e.fontes.maps && 'Google Maps'].filter(Boolean).join(' + ');
  const partes = [`Varredura automática diária (${e.cidadesPorDia} cidades/dia, ${fontes})`];
  if (e.ultimaEm) {
    partes.push(`última: ${dataHora(e.ultimaEm)}`);
    const r = e.ultimoResumo;
    if (r) partes.push(`${r.novos} novo(s), ${r.jaNaBase} já na base${r.erros ? `, ${r.erros} cidade(s) sem resposta` : ''}`);
  } else {
    partes.push('ainda não rodou');
  }
  partes.push(`cobertura: ${e.cobertura}/${e.totalCidades} cidades`);
  return partes.join(' · ');
}
