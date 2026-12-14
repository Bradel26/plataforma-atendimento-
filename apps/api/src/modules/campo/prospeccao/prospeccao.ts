/**
 * Prospecção do Campo Starlink: regras puras da busca de empresas na web
 * (mesmas do site de prospecção). A busca usa o Serper.dev: `/places` traz o
 * Google Maps e `/search` os perfis de Instagram/Facebook.
 */
import { chaveDoTelefone } from '../conciliacao/conciliacao';

export type Escopo = 'MAPS' | 'SOCIAL' | 'AMBOS' | 'RECEITA';

export type Candidato = {
  nome: string;
  tipo: string;
  endereco: string;
  cidade: string;
  uf: string;
  telefone: string;
  /** Telefone é celular (provável WhatsApp). */
  whatsapp: boolean;
  site: string;
  /** Link para conferir (Google Maps ou o perfil). */
  fonte: string;
  rede: 'Instagram' | 'Facebook' | null;
  handle: string | null;
  lat: number | null;
  lng: number | null;
  origem: 'MAPS' | 'SOCIAL' | 'RECEITA';
  /** Perfil provável pelo nome/categoria ("a confirmar"); vazio sem evidência. */
  perfil: string;
  jaNaBase: boolean;
  /** Só nos achados da Receita Federal. */
  cnpj?: string;
  razaoSocial?: string;
  email?: string;
  /** Microrregião do município (vazio fora do mapa). Preenchido na resposta, não gravado. */
  microrregiao?: string;
  /** Ponto do município no mapa geral (mini-mapa dos resultados); `null` fora do mapa. */
  ponto?: [number, number] | null;
};

export const NOME_DO_ESTADO: Record<string, string> = {
  AC: 'Acre', AL: 'Alagoas', AP: 'Amapá', AM: 'Amazonas', BA: 'Bahia', CE: 'Ceará', DF: 'Distrito Federal',
  ES: 'Espírito Santo', GO: 'Goiás', MA: 'Maranhão', MT: 'Mato Grosso', MS: 'Mato Grosso do Sul', MG: 'Minas Gerais',
  PA: 'Pará', PB: 'Paraíba', PR: 'Paraná', PE: 'Pernambuco', PI: 'Piauí', RJ: 'Rio de Janeiro', RN: 'Rio Grande do Norte',
  RS: 'Rio Grande do Sul', RO: 'Rondônia', RR: 'Roraima', SC: 'Santa Catarina', SP: 'São Paulo', SE: 'Sergipe', TO: 'Tocantins',
};

const TERMO_PADRAO = 'Starlink internet via satélite revenda';

export function normalizar(s: string | null | undefined): string {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

/** "instalador de antena Rio Verde GO"; sem cidade usa o nome do estado. */
export function montarConsulta(p: { termo: string; cidade: string; uf: string; microrregiao?: string }): string {
  const uf = p.uf.trim().toUpperCase();
  const mr = p.microrregiao?.trim();
  const local = p.cidade.trim() || (mr ? `microrregião ${mr}` : '') || NOME_DO_ESTADO[uf] || '';
  return [p.termo.trim() || TERMO_PADRAO, local, uf].filter(Boolean).join(' ');
}

/** Última "Cidade - UF" do endereço do Google ("..., Marabá - PA, 68500-000, Brasil"). */
export function extrairLocal(endereco: string): { cidade: string; uf: string } {
  const re = /(?:^|,)\s*([^,]+?)\s*-\s*([A-Z]{2})\b/g;
  let ultimo: RegExpExecArray | null = null;
  let m: RegExpExecArray | null;
  while ((m = re.exec(endereco ?? '')) !== null) ultimo = m;
  return ultimo ? { cidade: ultimo[1]!.trim(), uf: ultimo[2]!.toUpperCase() } : { cidade: '', uf: '' };
}

/** Grandes redes e marketplaces: fora da prospecção (comparação por "contém"). */
const REDES_BLOQUEADAS = [
  'fujioka', 'gazin', 'havan', 'magazine luiza', 'magazineluiza', 'magalu', 'casas bahia', 'casa bahia',
  'ponto frio', 'pontofrio', 'americanas', 'fast shop', 'fastshop', 'lojas cem', 'ricardo eletro',
  'mercado livre', 'amazon', 'shopee', 'aliexpress',
];

export function nomeBloqueado(nome: string): boolean {
  const n = normalizar(nome);
  return !!n && REDES_BLOQUEADAS.some((r) => n.includes(r));
}

/** Dica para o consultor; só diz "Starlink" quando a palavra aparece. */
export function perfilProvavel(nome: string, tipo: string): string {
  const t = normalizar(`${nome} ${tipo}`);
  const perfis: string[] = [];
  if (/starlink/.test(t)) perfis.push('Starlink');
  if (/\bvsat\b|banda ku|\bku\b|via satelite|satelite/.test(t)) perfis.push('Antenas VSAT/KU (satélite)');
  if (/cftv|camera|monitorament|alarme|seguranca eletronica|vigilancia/.test(t)) perfis.push('Segurança eletrônica');
  if (!perfis.length && /provedor|internet|telecom|fibra|\brede/.test(t)) perfis.push('Infraestrutura de redes / internet');
  return perfis.join(' · ');
}

/** Só http/https: o link vem da web e vira `href` na tela (nada de javascript:/data:). */
export function linkSeguro(url: string | null | undefined): string {
  const u = String(url ?? '').trim();
  return /^https?:\/\//i.test(u) ? u : '';
}

function ehCelular(tel: string): boolean {
  const d = tel.replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
  return d.length === 11 && d[2] === '9';
}

type LugarSerper = {
  title?: string;
  address?: string;
  phoneNumber?: string;
  website?: string;
  category?: string;
  type?: string;
  cid?: string | number;
  latitude?: number;
  longitude?: number;
};

export function normalizarLugar(p: LugarSerper): Candidato {
  const nome = (p.title ?? '').trim();
  const tipo = (p.category ?? p.type ?? '').trim();
  const telefone = (p.phoneNumber ?? '').trim();
  const { cidade, uf } = extrairLocal(p.address ?? '');
  return {
    nome,
    tipo,
    endereco: (p.address ?? '').trim(),
    cidade,
    uf,
    telefone,
    whatsapp: ehCelular(telefone),
    site: linkSeguro(p.website),
    fonte: p.cid ? `https://www.google.com/maps?cid=${encodeURIComponent(String(p.cid))}` : linkSeguro(p.website),
    rede: null,
    handle: null,
    lat: typeof p.latitude === 'number' ? p.latitude : null,
    lng: typeof p.longitude === 'number' ? p.longitude : null,
    origem: 'MAPS',
    perfil: perfilProvavel(nome, tipo),
    jaNaBase: false,
  };
}

function hostDe(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return '';
  }
}

/** Posts, fotos, páginas de sistema: não são o perfil de uma empresa. */
function linkGenerico(url: string): boolean {
  const u = url.toLowerCase();
  return (
    /instagram\.com\/(explore|p\/|reel|reels|stories|tv\/|tags|accounts|about|directory)/.test(u) ||
    /facebook\.com\/(pages\/category|events|groups|watch|marketplace|help|login|sharer|policies|business|photo|photos|media|reel|story|stories|permalink|story\.php|sharer\.php)/.test(u) ||
    /\/(posts|videos|photos)\//.test(u)
  );
}

function limparTitulo(titulo: string): string {
  return titulo
    .split('•')[0]!
    .split('|')[0]!
    .replace(/\(@[^)]+\)/g, '')
    .replace(/\s*[-–—]\s*(Instagram|Facebook).*$/i, '')
    .replace(/\s+(on|no|em)\s+(Instagram|Facebook).*$/i, '')
    .trim();
}

/** Resultado da busca web (Serper /search) → perfil de empresa, ou nulo se não for. */
export function normalizarSocial(o: { title?: string; link?: string }, cidade: string, uf: string): Candidato | null {
  const link = linkSeguro(o.link);
  const host = hostDe(link);
  const rede = host.includes('instagram.com') ? 'Instagram' : host.includes('facebook.com') || host.includes('fb.com') ? 'Facebook' : null;
  if (!rede || linkGenerico(link)) return null;
  const nome = limparTitulo(o.title ?? '');
  if (!nome) return null;
  let handle: string | null = null;
  try {
    const seg = new URL(link).pathname.split('/').filter(Boolean)[0] ?? '';
    handle = seg ? `@${seg}` : null;
  } catch {
    handle = null;
  }
  return {
    nome, tipo: rede, endereco: '', cidade, uf, telefone: '', whatsapp: false, site: link, fonte: link,
    rede, handle, lat: null, lng: null, origem: 'SOCIAL', perfil: perfilProvavel(nome, ''), jaNaBase: false,
  };
}

export type IndiceDaBase = { telefones: ReadonlySet<string>; nomesNaCidade: ReadonlySet<string>; cnpjs?: ReadonlySet<string> };

export function chaveNomeCidade(nome: string, cidade: string): string {
  return `${normalizar(nome)}|${normalizar(cidade)}`;
}

/** Já cadastrado na plataforma: mesmo CNPJ, mesmo telefone ou mesmo nome na mesma cidade. */
export function marcarJaNaBase(candidatos: Candidato[], base: IndiceDaBase): Candidato[] {
  return candidatos.map((c) => {
    const tel = chaveDoTelefone(c.telefone);
    const jaNaBase =
      (!!c.cnpj && !!base.cnpjs?.has(c.cnpj)) ||
      (tel !== null && base.telefones.has(tel)) ||
      (!!c.cidade && base.nomesNaCidade.has(chaveNomeCidade(c.nome, c.cidade)));
    return { ...c, jaNaBase };
  });
}

export function chaveDaPesquisa(p: { termo: string; cidade: string; uf: string; escopo: Escopo; microrregiao?: string }): string {
  const partes = [normalizar(p.uf), normalizar(p.cidade), normalizar(p.termo), p.escopo];
  // Só entra quando há microrregião: as pesquisas antigas mantêm a mesma chave.
  if (p.microrregiao?.trim()) partes.push(`mr:${normalizar(p.microrregiao)}`);
  return partes.join('|');
}
