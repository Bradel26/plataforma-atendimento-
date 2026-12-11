/**
 * Prospecção do Campo Starlink: busca empresas no Google Maps (Google Places,
 * ou o Serper.dev como reserva) e em redes sociais (Serper.dev), marca quem já
 * está na plataforma, guarda o histórico e cadastra o achado como parceiro
 * Starlink (captação "prospecção ativa").
 *
 * Sem nenhuma chave a busca responde 503 PROSPECCAO_SEM_CHAVE; histórico e
 * cadastro continuam funcionando.
 */
import type { Prisma } from '@prisma/client';
import { env } from '../../../env';
import { AppError, notFound } from '../../../lib/errors';
import { log } from '../../../lib/log';
import { prisma } from '../../../lib/prisma';
import { organizacaoAtual, usuarioAtual } from '../../../lib/tenant';
import { chaveDoTelefone } from '../conciliacao/conciliacao';
import { criarVinculo, editarCampos } from '../../esteira/vinculos.service';
import {
  chaveDaPesquisa,
  chaveNomeCidade,
  marcarJaNaBase,
  montarConsulta,
  nomeBloqueado,
  normalizar,
  normalizarLugar,
  normalizarSocial,
  NOME_DO_ESTADO,
  type Candidato,
  type Escopo,
  type IndiceDaBase,
} from './prospeccao';
import { buscarNaReceita } from './receita.service';
import { localDoMunicipio, municipiosDaMicrorregiao } from '../mapa/mapa';
import { normalizarPlaceGoogle, type PlaceGoogle } from './varredura';

const SERPER = 'https://google.serper.dev';
const PLACES = 'https://places.googleapis.com/v1/places:searchText';
const CAMPOS_DO_PLACES = [
  'places.id', 'places.displayName', 'places.formattedAddress', 'places.nationalPhoneNumber',
  'places.internationalPhoneNumber', 'places.websiteUri', 'places.googleMapsUri', 'places.location',
  'places.addressComponents', 'places.primaryTypeDisplayName',
].join(',');
const TEMPO_LIMITE_MS = 15_000;

export type PedidoDeBusca = { termo: string; uf: string; cidade: string; escopo: Escopo; microrregiao?: string };

/** Microrregião e ponto do município de cada achado (mini-mapa e filtros); não inventa coordenada. */
function comLocal(lista: Candidato[]): Candidato[] {
  return lista.map((c) => {
    const l = localDoMunicipio(c.uf, c.cidade);
    return { ...c, microrregiao: l?.microrregiao ?? '', ponto: l?.ponto ?? null };
  });
}
export type ResultadoDaBusca = {
  pesquisaId: string;
  consulta: string;
  total: number;
  novos: number;
  excluidos: number;
  resultados: Candidato[];
};

/** Maps: Google Places (cota grátis renovada todo mês) ou, sem ele, o Serper. Redes sociais: só o Serper. */
export function fontesDaProspeccao(): { maps: 'PLACES' | 'SERPER' | null; redes: boolean } {
  return { maps: env.PLACES_API_KEY ? 'PLACES' : env.SERPER_API_KEY ? 'SERPER' : null, redes: !!env.SERPER_API_KEY };
}

export function prospeccaoConfigurada(): boolean {
  const f = fontesDaProspeccao();
  return !!f.maps || f.redes;
}

async function chamarPlaces(textQuery: string): Promise<PlaceGoogle[]> {
  let resposta: Response;
  try {
    resposta = await fetch(PLACES, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': env.PLACES_API_KEY!, 'X-Goog-FieldMask': CAMPOS_DO_PLACES },
      body: JSON.stringify({ textQuery, languageCode: 'pt-BR', regionCode: 'BR', maxResultCount: 20 }),
      signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
    });
  } catch (e) {
    log.warn('prospeccao', 'falha ao chamar o Google Places', { motivo: e instanceof Error ? e.name : 'desconhecido' });
    throw new AppError(502, 'PROSPECCAO_FONTE', 'A busca no Google Maps não respondeu. Tente de novo em instantes.');
  }
  const dados = (await resposta.json().catch(() => ({}))) as { places?: PlaceGoogle[] };
  if (!resposta.ok) {
    log.warn('prospeccao', 'Google Places recusou a busca', { status: resposta.status });
    const msg =
      resposta.status === 429 ? 'O limite de buscas do Google Maps foi atingido.' :
      resposta.status === 401 || resposta.status === 403 ? 'A chave do Google Maps foi recusada.' : 'A busca no Google Maps falhou.';
    throw new AppError(502, 'PROSPECCAO_FONTE', `${msg} (código ${resposta.status})`);
  }
  return dados.places ?? [];
}

/** Empresas do Google Maps para uma consulta ("revenda Starlink Marabá PA"). */
export async function buscarNoMaps(consulta: string): Promise<Candidato[]> {
  if (fontesDaProspeccao().maps === 'PLACES') return (await chamarPlaces(consulta)).map(normalizarPlaceGoogle);
  const dados = await chamarSerper('/places', { q: consulta });
  return ((dados.places as unknown[] | undefined) ?? []).map((l) => normalizarLugar(l as never));
}

async function chamarSerper(caminho: '/places' | '/search', corpo: Record<string, unknown>): Promise<Record<string, unknown>> {
  let resposta: Response;
  try {
    resposta = await fetch(`${SERPER}${caminho}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-API-KEY': env.SERPER_API_KEY! },
      body: JSON.stringify({ gl: 'br', hl: 'pt-br', ...corpo }),
      signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
    });
  } catch (e) {
    log.warn('prospeccao', 'falha ao chamar o Serper', { caminho, motivo: e instanceof Error ? e.name : 'desconhecido' });
    throw new AppError(502, 'PROSPECCAO_FONTE', 'A busca na web não respondeu. Tente de novo em instantes.');
  }
  const dados = (await resposta.json().catch(() => ({}))) as Record<string, unknown>;
  if (!resposta.ok) {
    log.warn('prospeccao', 'Serper recusou a busca', { caminho, status: resposta.status });
    const msg = resposta.status === 401 || resposta.status === 403 ? 'A chave de busca foi recusada.' : 'A busca na web falhou.';
    throw new AppError(502, 'PROSPECCAO_FONTE', `${msg} (código ${resposta.status})`);
  }
  return dados;
}

async function buscarNaWeb(p: PedidoDeBusca, consulta: string): Promise<Candidato[]> {
  if (p.escopo === 'RECEITA') {
    const mr = p.microrregiao?.trim();
    if (mr && !p.cidade.trim() && p.uf) {
      return buscarNaReceita({ termo: p.termo, uf: p.uf, cidade: '', cidades: municipiosDaMicrorregiao(p.uf, mr) });
    }
    return buscarNaReceita({ termo: p.termo, uf: p.uf, cidade: p.cidade });
  }
  const fontes = fontesDaProspeccao();
  const candidatos: Candidato[] = [];
  if (p.escopo !== 'SOCIAL' && fontes.maps) candidatos.push(...(await buscarNoMaps(consulta)));
  if (p.escopo !== 'MAPS' && fontes.redes) {
    const local = [p.cidade, NOME_DO_ESTADO[p.uf] ?? p.uf].filter(Boolean).join(' ');
    const q = `${p.termo || 'Starlink revenda loja internet via satélite'} ${local} instagram facebook`.trim();
    const dados = await chamarSerper('/search', { q, num: 20 });
    const vistos = new Set<string>();
    for (const o of (dados.organic as Array<{ title?: string; link?: string }> | undefined) ?? []) {
      const c = normalizarSocial(o, p.cidade, p.uf);
      if (!c) continue;
      const k = `${normalizar(c.nome)}|${c.rede}`;
      if (vistos.has(k)) continue;
      vistos.add(k);
      candidatos.push(c);
    }
  }
  return candidatos;
}

/** Telefones e nome+cidade de contatos e empresas da organização (só para marcar "já na base"). */
export async function indiceDaBase(): Promise<IndiceDaBase> {
  const [contatos, contas] = await Promise.all([
    prisma.contact.findMany({ where: { excluidoEm: null }, select: { nome: true, telefone: true, cidade: true } }),
    prisma.account.findMany({ select: { nome: true, nomeFantasia: true, telefone: true, cidade: true, cnpj: true } }),
  ]);
  const telefones = new Set<string>();
  const cnpjs = new Set<string>();
  const nomesNaCidade = new Set<string>();
  for (const c of contatos) {
    const t = chaveDoTelefone(c.telefone);
    if (t) telefones.add(t);
    if (c.cidade) nomesNaCidade.add(chaveNomeCidade(c.nome, c.cidade));
  }
  for (const c of contas) {
    const doc = (c.cnpj ?? '').replace(/\D/g, '');
    if (doc.length === 14) cnpjs.add(doc);
    const t = chaveDoTelefone(c.telefone);
    if (t) telefones.add(t);
    if (c.cidade) {
      nomesNaCidade.add(chaveNomeCidade(c.nome, c.cidade));
      if (c.nomeFantasia) nomesNaCidade.add(chaveNomeCidade(c.nomeFantasia, c.cidade));
    }
  }
  return { telefones, nomesNaCidade, cnpjs };
}

export async function buscar(p: PedidoDeBusca): Promise<ResultadoDaBusca> {
  const fontes = fontesDaProspeccao();
  if (p.escopo === 'RECEITA') {
    // Base da Receita guardada na plataforma: sem chave, sem custo.
  } else if (!fontes.maps && !fontes.redes) {
    throw new AppError(503, 'PROSPECCAO_SEM_CHAVE', 'A busca ainda não está configurada: falta a chave do Google Maps no servidor.');
  }
  if (p.escopo === 'SOCIAL' && !fontes.redes) {
    throw new AppError(503, 'PROSPECCAO_SEM_REDES', 'A busca em redes sociais não está disponível; use o Google Maps.');
  }
  if (p.escopo === 'MAPS' && !fontes.maps) {
    throw new AppError(503, 'PROSPECCAO_SEM_CHAVE', 'A busca no Google Maps ainda não está configurada.');
  }
  const consulta = montarConsulta(p);
  const brutos = await buscarNaWeb(p, consulta);
  let excluidos = 0;
  const filtrados: Candidato[] = [];
  for (const c of brutos) {
    if (!c.nome) continue;
    if (nomeBloqueado(c.nome)) {
      excluidos += 1;
      continue;
    }
    // Pediu um estado: fica só o que é dele (quando o endereço diz).
    if (p.uf && c.uf && c.uf !== p.uf) continue;
    filtrados.push({ ...c, cidade: c.cidade || p.cidade, uf: c.uf || p.uf });
  }
  const resultados = comLocal(marcarJaNaBase(filtrados, await indiceDaBase()));
  const novos = resultados.filter((r) => !r.jaNaBase).length;
  const chave = chaveDaPesquisa(p);
  const dados = {
    termo: p.termo,
    uf: p.uf,
    cidade: p.cidade,
    microrregiao: p.microrregiao?.trim() ?? '',
    escopo: p.escopo,
    consulta,
    total: resultados.length,
    novos,
    excluidos,
    resultados: resultados as unknown as Prisma.InputJsonValue,
  };
  // O autor é quem fez a busca primeiro: repetir a de outra pessoa atualiza os
  // resultados sem tomar a autoria (que decide quem pode excluir).
  const salva = await prisma.prospeccaoPesquisa.upsert({
    where: { organizacaoId_chave: { organizacaoId: organizacaoAtual(), chave } },
    create: { chave, ...dados, usuarioId: usuarioAtual().id },
    update: dados,
    select: { id: true },
  });
  return { pesquisaId: salva.id, consulta, total: resultados.length, novos, excluidos, resultados };
}

export type PesquisaResumo = {
  id: string;
  termo: string;
  uf: string;
  cidade: string;
  microrregiao: string;
  escopo: string;
  total: number;
  novos: number;
  atualizadoEm: string;
};

export async function listarPesquisas(): Promise<PesquisaResumo[]> {
  const linhas = await prisma.prospeccaoPesquisa.findMany({
    orderBy: { atualizadoEm: 'desc' },
    take: 200,
    select: { id: true, termo: true, uf: true, cidade: true, microrregiao: true, escopo: true, total: true, novos: true, atualizadoEm: true },
  });
  return linhas.map((l) => ({ ...l, atualizadoEm: l.atualizadoEm.toISOString() }));
}

/** Reabre uma pesquisa sem gastar consulta, remarcando quem já entrou na base desde então. */
export async function abrirPesquisa(id: string): Promise<ResultadoDaBusca> {
  const p = await prisma.prospeccaoPesquisa.findFirst({ where: { id } });
  if (!p) throw notFound('Pesquisa não encontrada');
  const resultados = comLocal(marcarJaNaBase(p.resultados as unknown as Candidato[], await indiceDaBase()));
  return {
    pesquisaId: p.id,
    consulta: p.consulta,
    total: resultados.length,
    novos: resultados.filter((r) => !r.jaNaBase).length,
    excluidos: p.excluidos,
    resultados,
  };
}

const PERFIS_DE_GESTAO = new Set(['ADMIN', 'SUPERVISOR', 'GESTOR']);

/** Gestão exclui qualquer pesquisa; os demais, só as que fizeram (a de outro responde 404). */
export async function excluirPesquisa(id: string): Promise<void> {
  const usuario = usuarioAtual();
  const where = PERFIS_DE_GESTAO.has(usuario.perfil) ? { id } : { id, usuarioId: usuario.id };
  const r = await prisma.prospeccaoPesquisa.deleteMany({ where });
  if (r.count === 0) throw notFound('Pesquisa não encontrada');
}

export type PedidoDeCadastro = {
  nome: string;
  telefone?: string | undefined;
  cidade?: string | undefined;
  uf?: string | undefined;
  fonte?: string | undefined;
  site?: string | undefined;
  tipo?: string | undefined;
  perfil?: string | undefined;
  /** Como foi achado, quando não foi pela busca manual (ex.: varredura automática). */
  detalhe?: string | undefined;
  /** Achados da Receita Federal: o cartão já nasce com a empresa. */
  cnpj?: string | undefined;
  razaoSocial?: string | undefined;
  email?: string | undefined;
};

/** Vira cartão Starlink na carteira de quem cadastrou, com a captação "prospecção ativa". */
export async function cadastrarAchado(c: PedidoDeCadastro): Promise<{ vinculoId: string }> {
  const obs = [
    c.detalhe ?? 'Encontrado pela Prospecção do Campo Starlink.',
    c.tipo ? `Categoria: ${c.tipo}` : null,
    c.perfil ? `Perfil provável (a confirmar): ${c.perfil}` : null,
    c.site ? `Site/perfil: ${c.site}` : null,
    c.fonte && c.fonte !== c.site ? `Fonte: ${c.fonte}` : null,
  ]
    .filter(Boolean)
    .join('\n');
  const uf = c.uf && /^[A-Za-z]{2}$/.test(c.uf) ? c.uf.toUpperCase() : undefined;
  const telefone = c.telefone && c.telefone.replace(/\D/g, '').length >= 8 ? c.telefone : undefined;
  const cnpj = c.cnpj && /^\d{14}$/.test(c.cnpj) ? c.cnpj : undefined;
  const email = c.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email) ? c.email : undefined;
  const detalhe = await criarVinculo('STARLINK', {
    nome: c.nome,
    ...(cnpj ? { cnpj, empresa: (c.razaoSocial || c.nome).slice(0, 160) } : {}),
    ...(email ? { email } : {}),
    ...(telefone ? { telefone } : {}),
    ...(c.cidade ? { cidade: c.cidade } : {}),
    ...(uf ? { uf } : {}),
    responsavelId: usuarioAtual().id,
    observacoes: obs,
    tipoCaptacao: 'PROSPECCAO_ATIVA',
  });
  // A origem do lead é fora do trilho; se a edição falhar, o cartão já existe e só falta a etiqueta.
  await editarCampos('STARLINK', detalhe.id, { campos: { origemLead: 'PROSPECCAO_ATIVA' } }).catch((e: unknown) =>
    log.warn('prospeccao', 'cartão criado sem a origem do lead', { vinculoId: detalhe.id, motivo: e instanceof Error ? e.message : 'desconhecido' }),
  );
  return { vinculoId: detalhe.id };
}
