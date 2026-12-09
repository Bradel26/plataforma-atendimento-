/**
 * Prospecção pela base pública de CNPJs da Receita Federal (grátis, sem chave):
 * empresas ativas de PA, TO, MA e GO cuja atividade principal é de satélite,
 * telecom/internet, segurança eletrônica, comércio de telefonia ou reparo de
 * equipamentos de comunicação (satélite vale também como secundária). Regras puras; o arquivo é filtrado fora do servidor
 * (`scripts/receita/filtrar_cnpj.py`) e importado pela gestão.
 */
import { normalizar, type Candidato } from './prospeccao';

export type GrupoReceita = 'SATELITE' | 'TELECOM' | 'REPARO' | 'SEGURANCA' | 'COMERCIO';

/** CNAE (7 dígitos) → grupo, prioridade (1 = mais perto de Starlink) e descrição curta. */
export const CNAES_DA_PROSPECCAO: Record<string, { grupo: GrupoReceita; prioridade: number; descricao: string }> = {
  '6130200': { grupo: 'SATELITE', prioridade: 1, descricao: 'Telecomunicações por satélite' },
  '6143400': { grupo: 'SATELITE', prioridade: 1, descricao: 'TV por assinatura por satélite' },
  '6110803': { grupo: 'TELECOM', prioridade: 1, descricao: 'Telecomunicações: comunicação multimídia (internet)' },
  '6190601': { grupo: 'TELECOM', prioridade: 1, descricao: 'Telecomunicações: provedor de acesso à internet' },
  '6190602': { grupo: 'TELECOM', prioridade: 1, descricao: 'Telecomunicações: provedor de voz sobre IP' },
  '6190699': { grupo: 'TELECOM', prioridade: 1, descricao: 'Telecomunicações (outras)' },
  '8020001': { grupo: 'SEGURANCA', prioridade: 2, descricao: 'Monitoramento de segurança eletrônica' },
  '8020002': { grupo: 'SEGURANCA', prioridade: 2, descricao: 'Serviços de segurança eletrônica (outros)' },
  '4752100': { grupo: 'COMERCIO', prioridade: 3, descricao: 'Comércio de equipamentos de telefonia e comunicação' },
  '9512600': { grupo: 'REPARO', prioridade: 4, descricao: 'Reparação de equipamentos de comunicação' },
};

export const ROTULO_DO_GRUPO: Record<GrupoReceita, string> = {
  SATELITE: 'Satélite',
  TELECOM: 'Telecom / internet',
  REPARO: 'Reparo de equipamentos de comunicação',
  SEGURANCA: 'Segurança eletrônica',
  COMERCIO: 'Comércio de telefonia',
};

export const UFS_DA_RECEITA = new Set(['PA', 'TO', 'MA', 'GO']);

export type EmpresaReceita = {
  cnpj: string;
  razaoSocial: string;
  nomeFantasia: string;
  cnaePrincipal: string;
  grupo: GrupoReceita;
  prioridade: number;
  uf: string;
  /** Nome do município como a Receita escreve (maiúsculas, sem acento). */
  municipio: string;
  endereco: string;
  cep: string;
  /** Celular primeiro, quando houver. */
  telefone: string;
  telefone2: string;
  email: string;
  /** AAAA-MM-DD */
  inicioAtividade: string;
};

function formatarTelefone(ddd: string, numero: string): string {
  const d = ddd.replace(/\D/g, '').replace(/^0+/, '');
  const n = numero.replace(/\D/g, '');
  if (d.length !== 2 || n.length < 8 || n.length > 9) return '';
  return `(${d}) ${n.slice(0, n.length - 4)}-${n.slice(-4)}`;
}

const ehCelular = (tel: string) => /^\(\d{2}\) 9\d{4}-\d{4}$/.test(tel);

/**
 * Linha do arquivo Estabelecimentos (layout da Receita): nula quando não interessa.
 * A razão social vem de outro arquivo (Empresas) e é juntada depois.
 */
export function lerEstabelecimento(c: string[], municipios: ReadonlyMap<string, string>): Omit<EmpresaReceita, 'razaoSocial'> | null {
  if (c[5] !== '02') return null; // só situação cadastral ATIVA
  const uf = (c[19] ?? '').trim().toUpperCase();
  if (!UFS_DA_RECEITA.has(uf)) return null;
  const principal = (c[11] ?? '').trim();
  // Vale a atividade principal. Secundária só quando é satélite: "comércio de telefonia" ou
  // "segurança" de secundária aparece em supermercado e loja de tudo, e afoga a lista.
  const secundarios = (c[12] ?? '').split(',').map((s) => s.trim()).filter((k) => CNAES_DA_PROSPECCAO[k]?.grupo === 'SATELITE');
  const casados = [principal, ...secundarios].map((k) => CNAES_DA_PROSPECCAO[k]).filter((x): x is NonNullable<typeof x> => !!x);
  if (!casados.length) return null;
  const melhor = casados.reduce((a, b) => (b.prioridade < a.prioridade ? b : a));
  const tel1 = formatarTelefone(c[21] ?? '', c[22] ?? '');
  const tel2 = formatarTelefone(c[23] ?? '', c[24] ?? '');
  const [telefone, telefone2] = !ehCelular(tel1) && ehCelular(tel2) ? [tel2, tel1] : [tel1 || tel2, tel1 ? tel2 : ''];
  const rua = [c[13], c[14]].map((s) => (s ?? '').trim()).filter(Boolean).join(' ');
  const endereco = [[rua, (c[15] ?? '').trim()].filter(Boolean).join(', '), (c[17] ?? '').trim()].filter(Boolean).join(' - ');
  const inicio = (c[10] ?? '').trim();
  return {
    cnpj: `${c[0]}${c[1]}${c[2]}`.replace(/\D/g, ''),
    nomeFantasia: (c[4] ?? '').trim(),
    cnaePrincipal: principal,
    grupo: melhor.grupo,
    prioridade: melhor.prioridade,
    uf,
    municipio: municipios.get((c[20] ?? '').trim()) ?? '',
    endereco,
    cep: (c[18] ?? '').replace(/\D/g, ''),
    telefone,
    telefone2,
    email: (c[27] ?? '').trim().toLowerCase(),
    inicioAtividade: /^\d{8}$/.test(inicio) ? `${inicio.slice(0, 4)}-${inicio.slice(4, 6)}-${inicio.slice(6)}` : '',
  };
}

/** As N melhores de uma cidade: mais perto de Starlink, com celular, há mais tempo aberta. */
export function escolherDaCidade(empresas: EmpresaReceita[], n: number): EmpresaReceita[] {
  const peso = (e: EmpresaReceita) => (ehCelular(e.telefone) ? 0 : e.telefone ? 1 : 2);
  return [...empresas]
    .sort((a, b) => a.prioridade - b.prioridade || peso(a) - peso(b) || (a.inicioAtividade || '9').localeCompare(b.inicioAtividade || '9'))
    .slice(0, n);
}

const MINUSCULAS = new Set(['da', 'de', 'do', 'das', 'dos', 'e', 'em']);
const SIGLAS = new Set(['ltda', 'me', 'epp', 'mei', 'eireli', 'sa', 's/a', 'tv']);

/** "SAT NORTE LTDA" → "Sat Norte LTDA"; tira o CPF que o MEI carrega no fim da razão social. */
export function nomeLegivel(nome: string): string {
  return nome
    .replace(/\s+\d{6,}\s*$/, '')
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .map((p, i) => (SIGLAS.has(p) ? p.toUpperCase() : i > 0 && MINUSCULAS.has(p) ? p : p.charAt(0).toUpperCase() + p.slice(1)))
    .join(' ');
}

/** Empresa da Receita no formato de candidato da prospecção; `cidade` é o nome com acento (do mapa). */
export function candidatoDaReceita(e: EmpresaReceita, cidade: string): Candidato {
  const info = CNAES_DA_PROSPECCAO[e.cnaePrincipal];
  const tipo = info ? info.descricao : ROTULO_DO_GRUPO[e.grupo];
  return {
    nome: nomeLegivel(e.nomeFantasia || e.razaoSocial),
    tipo,
    endereco: [e.endereco, `${cidade} - ${e.uf}`].filter(Boolean).join(', '),
    cidade,
    uf: e.uf,
    telefone: e.telefone,
    whatsapp: ehCelular(e.telefone),
    site: '',
    fonte: '',
    rede: null,
    handle: null,
    lat: null,
    lng: null,
    origem: 'RECEITA',
    perfil: ROTULO_DO_GRUPO[e.grupo],
    jaNaBase: false,
    cnpj: e.cnpj,
    razaoSocial: e.razaoSocial,
    email: e.email,
  };
}

/** Grupos de CNAE que o termo da busca sugere ("revenda Starlink" → satélite e telecom). */
export function gruposDoTermo(termo: string): GrupoReceita[] {
  const t = normalizar(termo);
  const grupos = new Set<GrupoReceita>();
  if (/starlink|satelit|antena|vsat|\bku\b|parabolica/.test(t)) {
    grupos.add('SATELITE');
    grupos.add('TELECOM');
  }
  if (/internet|provedor|telecom|fibra|\bwifi\b|\brede/.test(t)) grupos.add('TELECOM');
  if (/cftv|camera|seguranca|alarme|monitorament|vigilancia|cerca eletrica/.test(t)) grupos.add('SEGURANCA');
  if (/celular|telefon|smartphone|assistencia/.test(t)) {
    grupos.add('REPARO');
    grupos.add('COMERCIO');
  }
  const ordem: GrupoReceita[] = ['SATELITE', 'TELECOM', 'REPARO', 'SEGURANCA', 'COMERCIO'];
  return ordem.filter((g) => grupos.has(g));
}

/** Nomes que a Receita escreve diferente do mapa (conferido no arquivo de 2026-11). */
const NOME_NO_MAPA: Record<string, string> = {
  'TO|couto de magalhaes': 'TO|couto magalhaes',
  'MA|pindare mirim': 'MA|pindare-mirim',
};

/** "PA|maraba": mesma chave das cidades do mapa (`geo-indice.json`). */
export function chaveDaCidade(uf: string, municipio: string): string {
  const chave = `${uf.trim().toUpperCase()}|${normalizar(municipio)}`;
  return NOME_NO_MAPA[chave] ?? chave;
}
