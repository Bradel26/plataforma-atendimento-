/**
 * Varredura automática da Prospecção (regras puras, as mesmas do site de
 * prospecção): uma vez por dia pesquisa um lote de cidades de PA, TO, MA e GO
 * com um termo da lista, avançando um cursor até dar a volta nas 745 cidades.
 * O custo diário fica em CIDADES_POR_DIA consultas (300 por mês), dentro da
 * cota grátis do Google Places para o Text Search com telefone e site
 * (faixa Enterprise, 1.000 por mês).
 */
import { chaveDoTelefone } from '../conciliacao/conciliacao';
import { chaveNomeCidade, extrairLocal, linkSeguro, perfilProvavel, type Candidato } from './prospeccao';

export const CIDADES_POR_DIA = 10;

/** Ordem dos estados no rodízio: cada lote toca os quatro, em vez de esgotar o PA primeiro. */
export const UFS_DA_VARREDURA = ['PA', 'TO', 'MA', 'GO'] as const;

/** Um termo por rodada: o custo do dia não multiplica, e a lista inteira é coberta ao longo dos dias. */
export const TERMOS_DA_VARREDURA = [
  'revenda Starlink',
  'instalação de Starlink antena',
  'antena VSAT internet via satélite',
  'instalação de antena banda KU satélite',
  'instalação de CFTV e câmeras de segurança',
  'segurança eletrônica alarmes e monitoramento',
] as const;

export type Alvo = { municipio: string; uf: string };

/** Cidades do mapa (chave "UF|nome"), intercaladas por estado. */
export function alvosDaVarredura(municipios: Record<string, { municipio: string }>): Alvo[] {
  const porUf = UFS_DA_VARREDURA.map((uf) =>
    Object.keys(municipios)
      .filter((k) => k.startsWith(`${uf}|`))
      .sort()
      .map((k) => ({ municipio: municipios[k]!.municipio, uf })),
  );
  const maior = Math.max(0, ...porUf.map((l) => l.length));
  const alvos: Alvo[] = [];
  for (let i = 0; i < maior; i++) for (const lista of porUf) if (i < lista.length) alvos.push(lista[i]!);
  return alvos;
}

export function loteDaVarredura(alvos: Alvo[], cursor: number, termoIdx: number, tamanho = CIDADES_POR_DIA) {
  const total = alvos.length;
  const inicio = total ? ((cursor % total) + total) % total : 0;
  const lote: Alvo[] = [];
  for (let i = 0; i < Math.min(tamanho, total); i++) lote.push(alvos[(inicio + i) % total]!);
  const t = ((termoIdx % TERMOS_DA_VARREDURA.length) + TERMOS_DA_VARREDURA.length) % TERMOS_DA_VARREDURA.length;
  return {
    lote,
    termo: TERMOS_DA_VARREDURA[t]!,
    novoCursor: total ? (inicio + lote.length) % total : 0,
    novoTermoIdx: (t + 1) % TERMOS_DA_VARREDURA.length,
  };
}

/** A mesma empresa não entra duas vezes na fila: telefone (DDD + 8 dígitos) ou nome + cidade. */
export function chaveDoPendente(nome: string, cidade: string, telefone: string): string {
  const tel = chaveDoTelefone(telefone);
  return tel ? `tel:${tel}` : `nc:${chaveNomeCidade(nome, cidade)}`;
}

function ehCelular(tel: string): boolean {
  const d = tel.replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
  return d.length === 11 && d[2] === '9';
}

export type PlaceGoogle = {
  id?: string;
  displayName?: { text?: string };
  formattedAddress?: string;
  nationalPhoneNumber?: string;
  internationalPhoneNumber?: string;
  websiteUri?: string;
  googleMapsUri?: string;
  location?: { latitude?: number; longitude?: number };
  addressComponents?: Array<{ longText?: string; shortText?: string; types?: string[] }>;
  primaryTypeDisplayName?: { text?: string };
};

/** Resultado do Google Places (Text Search, API nova) → candidato da prospecção. */
export function normalizarPlaceGoogle(p: PlaceGoogle): Candidato {
  let cidade = '';
  let uf = '';
  for (const c of p.addressComponents ?? []) {
    const tipos = c.types ?? [];
    if (tipos.includes('administrative_area_level_1')) uf = (c.shortText ?? '').toUpperCase();
    if (tipos.includes('locality') && !cidade) cidade = c.longText ?? '';
    if (tipos.includes('administrative_area_level_2') && !cidade) cidade = c.longText ?? '';
  }
  if (!cidade || !/^[A-Z]{2}$/.test(uf)) {
    const doEndereco = extrairLocal(p.formattedAddress ?? '');
    cidade ||= doEndereco.cidade;
    if (!/^[A-Z]{2}$/.test(uf)) uf = doEndereco.uf;
  }
  const nome = (p.displayName?.text ?? '').trim();
  const tipo = (p.primaryTypeDisplayName?.text ?? '').trim();
  const telefone = (p.nationalPhoneNumber || p.internationalPhoneNumber || '').trim();
  return {
    nome,
    tipo,
    endereco: (p.formattedAddress ?? '').trim(),
    cidade,
    uf,
    telefone,
    whatsapp: ehCelular(telefone),
    site: linkSeguro(p.websiteUri),
    fonte: linkSeguro(p.googleMapsUri) || linkSeguro(p.websiteUri),
    rede: null,
    handle: null,
    lat: typeof p.location?.latitude === 'number' ? p.location.latitude : null,
    lng: typeof p.location?.longitude === 'number' ? p.location.longitude : null,
    origem: 'MAPS',
    perfil: perfilProvavel(nome, tipo),
    jaNaBase: false,
  };
}

const HORA_DA_VARREDURA = 6;
const BRASILIA_MS = -3 * 60 * 60 * 1000;

function diaEmBrasilia(d: Date): string {
  return new Date(d.getTime() + BRASILIA_MS).toISOString().slice(0, 10);
}

/** A partir das 06:00 de Brasília, se ainda não rodou hoje (o horário do site antigo). */
export function horaDaVarredura(agora: Date, ultimaEm: Date | null): boolean {
  const local = new Date(agora.getTime() + BRASILIA_MS);
  if (local.getUTCHours() < HORA_DA_VARREDURA) return false;
  return !ultimaEm || diaEmBrasilia(ultimaEm) !== diaEmBrasilia(agora);
}
