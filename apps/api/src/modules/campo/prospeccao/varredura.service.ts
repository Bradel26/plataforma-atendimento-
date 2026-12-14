/**
 * Varredura automática da Prospecção: uma vez por dia pesquisa 10 cidades de
 * PA/TO/MA/GO no Google Maps e deixa o que for novo numa fila de pendentes,
 * para alguém aprovar (vira parceiro Starlink) ou descartar. Regras puras em
 * `varredura.ts`; o agendamento em `varredura.agendador.ts`.
 */
import { env } from '../../../env';
import type { Prisma } from '@prisma/client';
import { AppError } from '../../../lib/errors';
import { log } from '../../../lib/log';
import { prisma } from '../../../lib/prisma';
import { organizacaoAtual, usuarioAtual } from '../../../lib/tenant';
import geo from '../mapa/geo-indice.json';
import { localDoMunicipio } from '../mapa/mapa';
import { responsavelDoTerritorio } from './territorio';
import { linkSeguro, marcarJaNaBase, montarConsulta, nomeBloqueado, perfilProvavel, type Candidato } from './prospeccao';
import { buscarNoMaps, cadastrarAchado, fontesDaProspeccao, indiceDaBase } from './prospeccao.service';
import { candidatoDaReceita, escolherDaCidade, type EmpresaReceita } from './receita';
import { empresasDaCidade, totalDaReceita } from './receita.service';
import { alvosDaVarredura, CIDADES_POR_DIA, chaveDoPendente, loteDaVarredura } from './varredura';

/** Da base da Receita, quantas empresas de cada cidade entram na fila por dia. */
export const DA_RECEITA_POR_CIDADE = 3;

/**
 * Google Maps (se houver chave) e a base da Receita (se tiver sido importada).
 * Com o espelho do site de prospecção ligado, o Maps fica com a varredura de lá
 * (os achados chegam pela fila dela): rodar as duas gastaria a cota em dobro.
 */
export async function fontesDaVarredura(): Promise<{ maps: boolean; receita: boolean }> {
  return { maps: !!fontesDaProspeccao().maps && !(env.SITE_ANTIGO_URL && env.ESPELHO_ORGANIZACAO_ID === organizacaoAtual()), receita: (await totalDaReceita()) > 0 };
}

/** Uma trava por organização para a rodada automática e o "Rodar agora". */
export function travaDaVarredura(organizacaoId: string): string {
  return `org:${organizacaoId}:prospeccao-varredura:rodando`;
}

const ALVOS = alvosDaVarredura((geo as { municipios: Record<string, { municipio: string }> }).municipios);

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

/** Roda um lote agora (o agendador chama uma vez por dia; a gestão pode adiantar). */
export async function rodarVarredura(): Promise<ResumoDaVarredura> {
  const fontes = await fontesDaVarredura();
  if (!fontes.maps && !fontes.receita) {
    throw new AppError(503, 'PROSPECCAO_SEM_CHAVE', 'A varredura ainda não tem fonte: importe a base da Receita Federal ou configure o Google Maps.');
  }
  const organizacaoId = organizacaoAtual();
  const estado = await prisma.prospeccaoVarredura.upsert({
    where: { organizacaoId },
    create: {},
    update: {},
    select: { cursor: true, termoIdx: true },
  });
  const { lote, termo, novoCursor, novoTermoIdx } = loteDaVarredura(ALVOS, estado.cursor, estado.termoIdx);

  const indice = await indiceDaBase();
  const achados = new Map<string, Candidato>();
  let jaNaBase = 0;
  let excluidos = 0;
  let erros = 0;
  let buscas = 0;
  const daReceita: Array<{ municipio: string; empresas: Array<{ e: EmpresaReceita; c: Candidato }> }> = [];
  for (const alvo of lote) {
    if (fontes.receita) {
      const empresas: Array<{ e: EmpresaReceita; c: Candidato }> = [];
      for (const e of await empresasDaCidade(alvo.uf, alvo.municipio)) {
        const c = candidatoDaReceita(e, alvo.municipio);
        // Grandes redes (Fujioka, Gazin, Havan…) ficam de fora como na busca do Maps (manual 7.1).
        if (nomeBloqueado(c.nome) || (c.razaoSocial && nomeBloqueado(c.razaoSocial))) excluidos += 1;
        else if (marcarJaNaBase([c], indice)[0]!.jaNaBase) jaNaBase += 1;
        else empresas.push({ e, c });
      }
      daReceita.push({ municipio: alvo.municipio, empresas });
    }
    if (!fontes.maps) continue;
    buscas += 1;
    let candidatos: Candidato[];
    try {
      candidatos = await buscarNoMaps(montarConsulta({ termo, cidade: alvo.municipio, uf: alvo.uf }));
    } catch {
      erros += 1;
      continue;
    }
    for (const bruto of candidatos) {
      if (!bruto.nome) continue;
      if (nomeBloqueado(bruto.nome)) {
        excluidos += 1;
        continue;
      }
      if (bruto.uf && bruto.uf !== alvo.uf) continue;
      const c = { ...bruto, cidade: bruto.cidade || alvo.municipio, uf: bruto.uf || alvo.uf };
      if (marcarJaNaBase([c], indice)[0]!.jaNaBase) {
        jaNaBase += 1;
        continue;
      }
      const chave = chaveDoPendente(c.nome, c.cidade, c.telefone);
      if (!achados.has(chave)) achados.set(chave, c);
    }
  }

  // Da Receita: as melhores de cada cidade que ainda não passaram pela fila (nem descartadas, nem aprovadas).
  const chavesDaReceita = daReceita.flatMap((d) => d.empresas.map(({ c }) => chaveDoPendente(c.nome, c.cidade, c.telefone)));
  const jaVistas = new Set(
    chavesDaReceita.length
      ? (await prisma.prospeccaoPendente.findMany({ where: { chave: { in: chavesDaReceita } }, select: { chave: true } })).map((p) => p.chave)
      : [],
  );
  for (const d of daReceita) {
    const novas = d.empresas.filter(({ c }) => {
      const chave = chaveDoPendente(c.nome, c.cidade, c.telefone);
      return !jaVistas.has(chave) && !achados.has(chave);
    });
    const porCnpj = new Map(novas.map((x) => [x.e.cnpj, x.c]));
    for (const e of escolherDaCidade(novas.map((x) => x.e), DA_RECEITA_POR_CIDADE)) {
      const c = porCnpj.get(e.cnpj)!;
      achados.set(chaveDoPendente(c.nome, c.cidade, c.telefone), c);
    }
  }

  const linhas: Prisma.ProspeccaoPendenteCreateManyInput[] = [...achados].map(([chave, c]) => ({
    chave,
    nome: c.nome,
    tipo: c.tipo,
    endereco: c.endereco,
    cidade: c.cidade,
    uf: c.uf,
    telefone: c.telefone,
    whatsapp: c.whatsapp,
    site: c.site,
    fonte: c.fonte,
    rede: c.rede,
    lat: c.lat,
    lng: c.lng,
    perfil: c.perfil,
    cnpj: c.cnpj ?? null,
    razaoSocial: c.razaoSocial ?? null,
    email: c.email || null,
    origem: c.origem === 'RECEITA' ? 'RECEITA' : 'VARREDURA',
    termo: c.origem === 'RECEITA' ? '' : termo,
  }));
  // Já na fila (ou descartado antes): o índice único por chave ignora.
  const { count: novos } = linhas.length ? await prisma.prospeccaoPendente.createMany({ data: linhas, skipDuplicates: true }) : { count: 0 };

  const resumo: ResumoDaVarredura = {
    data: new Date().toISOString(),
    termo,
    cidades: lote.map((a) => `${a.municipio}/${a.uf}`),
    buscas,
    novos,
    jaNaBase,
    jaNaFila: linhas.length - novos,
    excluidos,
    erros,
  };
  await prisma.prospeccaoVarredura.update({
    where: { organizacaoId },
    data: { cursor: novoCursor, termoIdx: novoTermoIdx, ultimaEm: new Date(), ultimoResumo: resumo as unknown as Prisma.InputJsonValue },
  });
  if (erros) log.warn('prospeccao', 'varredura com cidades sem resposta', { erros, buscas });
  return resumo;
}

export type EstadoDaVarredura = {
  configurada: boolean;
  fontes: { maps: boolean; receita: boolean };
  cidadesPorDia: number;
  totalCidades: number;
  /** Cidades já pesquisadas na volta atual (o cursor). */
  cobertura: number;
  ultimaEm: string | null;
  ultimoResumo: ResumoDaVarredura | null;
  pendentes: number;
};

export async function estadoDaVarredura(): Promise<EstadoDaVarredura> {
  const [estado, pendentes, fontes] = await Promise.all([
    prisma.prospeccaoVarredura.findFirst({ select: { cursor: true, ultimaEm: true, ultimoResumo: true } }),
    prisma.prospeccaoPendente.count({ where: { aprovadoEm: null, descartadoEm: null } }),
    fontesDaVarredura(),
  ]);
  return {
    configurada: fontes.maps || fontes.receita,
    fontes,
    cidadesPorDia: CIDADES_POR_DIA,
    totalCidades: ALVOS.length,
    cobertura: estado?.cursor ?? 0,
    ultimaEm: estado?.ultimaEm?.toISOString() ?? null,
    ultimoResumo: (estado?.ultimoResumo as ResumoDaVarredura | null | undefined) ?? null,
    pendentes,
  };
}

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
  origem: string;
  termo: string;
  encontradoEm: string;
  /** Entrou na base por outro caminho depois de achado. */
  jaNaBase: boolean;
  /** Microrregião do município (vazio fora do mapa) e o consultor do território, como no site dela. */
  microrregiao: string;
  responsavel: string;
};

export async function listarPendentes(): Promise<Pendente[]> {
  const linhas = await prisma.prospeccaoPendente.findMany({
    where: { aprovadoEm: null, descartadoEm: null },
    orderBy: [{ encontradoEm: 'desc' }, { nome: 'asc' }],
    take: 1000,
  });
  const indice = await indiceDaBase();
  return linhas.map((l) => {
    const [marcado] = marcarJaNaBase([{ nome: l.nome, cidade: l.cidade, telefone: l.telefone, cnpj: l.cnpj ?? undefined } as Candidato], indice);
    const microrregiao = localDoMunicipio(l.uf, l.cidade)?.microrregiao ?? '';
    return {
      id: l.id, nome: l.nome, tipo: l.tipo, endereco: l.endereco, cidade: l.cidade, uf: l.uf, telefone: l.telefone,
      whatsapp: l.whatsapp, site: l.site, fonte: l.fonte, rede: l.rede, perfil: l.perfil, cnpj: l.cnpj, razaoSocial: l.razaoSocial,
      email: l.email, origem: l.origem, termo: l.termo,
      encontradoEm: l.encontradoEm.toISOString(), jaNaBase: marcado!.jaNaBase,
      microrregiao, responsavel: responsavelDoTerritorio(l.uf, microrregiao),
    };
  });
}

/** Vira parceiro na carteira de quem aprovou. A reserva evita dois cartões num clique duplo. */
export async function aprovarPendente(id: string): Promise<{ vinculoId: string }> {
  const reserva = await prisma.prospeccaoPendente.updateMany({
    where: { id, aprovadoEm: null, descartadoEm: null },
    data: { aprovadoEm: new Date() },
  });
  if (reserva.count === 0) throw new AppError(409, 'PENDENTE_JA_REVISADO', 'Este achado já foi aprovado ou descartado.');
  const p = await prisma.prospeccaoPendente.findFirst({ where: { id } });
  try {
    if (!p) throw new AppError(404, 'NOT_FOUND', 'Achado não encontrado');
    const quando = p.encontradoEm.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
    const r = await cadastrarAchado({
      nome: p.nome,
      telefone: p.telefone || undefined,
      cidade: p.cidade || undefined,
      uf: p.uf || undefined,
      fonte: p.fonte || undefined,
      site: p.site || undefined,
      tipo: p.tipo || undefined,
      perfil: p.perfil || undefined,
      cnpj: p.cnpj || undefined,
      razaoSocial: p.razaoSocial || undefined,
      email: p.email || undefined,
      detalhe:
        p.origem === 'SITE_ANTIGO' ? `Achado pela varredura do site de prospecção em ${quando}.` :
        p.origem === 'RECEITA' ? `Achado na base de CNPJs da Receita Federal pela varredura automática em ${quando}.` :
        `Achado pela varredura automática em ${quando}.`,
    });
    // O cartão já existe: daqui em diante o achado não volta para a fila (seria cartão em dobro).
    await prisma.prospeccaoPendente.update({ where: { id }, data: { vinculoId: r.vinculoId } }).catch((e: unknown) =>
      log.warn('prospeccao', 'achado aprovado sem o vínculo anotado', { id, vinculoId: r.vinculoId, motivo: e instanceof Error ? e.message : 'desconhecido' }),
    );
    return r;
  } catch (e) {
    await prisma.prospeccaoPendente.update({ where: { id }, data: { aprovadoEm: null } }).catch(() => undefined);
    throw e;
  }
}

/**
 * "Salvar todos na base": aprova um por um (cada um vira cartão na carteira de quem
 * salvou). Quem já foi revisado por outra pessoa conta como falha e não para o lote.
 */
export async function aprovarPendentes(ids: string[]): Promise<{ aprovados: number; falhas: number }> {
  let aprovados = 0;
  let falhas = 0;
  for (const id of ids) {
    try {
      await aprovarPendente(id);
      aprovados += 1;
    } catch (e) {
      falhas += 1;
      if (!(e instanceof AppError)) log.warn('prospeccao', 'achado não aprovado no lote', { id, motivo: e instanceof Error ? e.message : 'desconhecido' });
    }
  }
  return { aprovados, falhas };
}

/** Fica gravado como descartado: a varredura não traz a mesma empresa de novo. */
export async function descartarPendentes(ids: string[]): Promise<{ descartados: number }> {
  const r = await prisma.prospeccaoPendente.updateMany({
    where: { id: { in: ids }, aprovadoEm: null, descartadoEm: null },
    data: { descartadoEm: new Date(), descartadoPor: usuarioAtual().id },
  });
  return { descartados: r.count };
}

export type PendenteImportado = {
  nome: string;
  tipo?: string | undefined;
  endereco?: string | undefined;
  cidade?: string | undefined;
  uf?: string | undefined;
  telefone?: string | undefined;
  whatsapp?: string | boolean | undefined;
  site?: string | undefined;
  fonte?: string | undefined;
  lat?: number | null | undefined;
  lng?: number | null | undefined;
  encontradoEm?: string | undefined;
};

/** Fila de pendentes do site de prospecção, trazida uma vez (origem SITE_ANTIGO, data original). */
export async function importarPendentes(lista: PendenteImportado[]) {
  const indice = await indiceDaBase();
  const linhas = new Map<string, Prisma.ProspeccaoPendenteCreateManyInput>();
  let jaNaBase = 0;
  for (const p of lista) {
    const nome = p.nome.trim();
    const cidade = (p.cidade ?? '').trim();
    const uf = (p.uf ?? '').trim().toUpperCase().slice(0, 2);
    const telefone = (p.telefone ?? '').trim();
    if (marcarJaNaBase([{ nome, cidade, telefone } as Candidato], indice)[0]!.jaNaBase) {
      jaNaBase += 1;
      continue;
    }
    const chave = chaveDoPendente(nome, cidade, telefone);
    if (linhas.has(chave)) continue;
    const quando = p.encontradoEm ? new Date(p.encontradoEm) : null;
    const tipo = (p.tipo ?? '').trim();
    const rede = tipo === 'Instagram' || tipo === 'Facebook' ? tipo : null;
    linhas.set(chave, {
      chave, nome, tipo, cidade, uf, telefone, rede,
      endereco: (p.endereco ?? '').trim(),
      whatsapp: typeof p.whatsapp === 'boolean' ? p.whatsapp : !!String(p.whatsapp ?? '').trim(),
      site: linkSeguro(p.site),
      fonte: linkSeguro(p.fonte),
      lat: typeof p.lat === 'number' ? p.lat : null,
      lng: typeof p.lng === 'number' ? p.lng : null,
      perfil: perfilProvavel(nome, tipo),
      origem: 'SITE_ANTIGO',
      ...(quando && !Number.isNaN(quando.getTime()) ? { encontradoEm: quando } : {}),
    });
  }
  const dados = [...linhas.values()];
  const { count } = dados.length ? await prisma.prospeccaoPendente.createMany({ data: dados, skipDuplicates: true }) : { count: 0 };
  return { recebidos: lista.length, importados: count, jaNaBase, repetidos: lista.length - jaNaBase - count };
}
