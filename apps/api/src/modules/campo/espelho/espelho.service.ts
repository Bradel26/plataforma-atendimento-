import { prisma } from '../../../lib/prisma';
import { organizacaoAtual } from '../../../lib/tenant';
import { TIPOS_CONTATO } from '../../esteira/followup';
import { espelharVinculo } from '../../esteira/vinculos.service';
import type { Conferencia } from '../painel/conferencia';
import { conferirComOSite } from '../painel/painel.service';
import { chaveDoPendente } from '../prospeccao/varredura';
import { importarPendentes } from '../prospeccao/varredura.service';
import { casarEmpresas, casarResponsavel, type CartaoParaCasar } from './casar';
import type { ClienteSiteAntigo, PendenteSiteAntigo } from './cliente';
import { dataDela, mapearEmpresa } from './mapear';

/*
 * Uma rodada do espelho do site de prospecção: lê as empresas, os contatos e a
 * fila de pendentes de lá e deixa a plataforma igual (spec 2026-12-09, Fase 1).
 * Roda dentro do tenant e do usuário técnico (ver o agendador). Com
 * `gravar=false` lê tudo, conta o que faria e só grava a `EspelhoExecucao`.
 */

export type ResumoEspelho = {
  simulacao: boolean;
  empresasDela: number;
  criados: number;
  atualizados: number;
  arquivados: number;
  contatosNovos: number;
  pendentesNovos: number;
  pendentesRemovidos: number;
  ambiguos: number;
  semResponsavel: string[];
};

export class ErroEspelho extends Error {
  constructor(public readonly codigo: 'LISTA_INCOMPLETA', mensagem: string) {
    super(mensagem);
    this.name = 'ErroEspelho';
  }
}

/** Menos que isso da lista anterior = resposta cortada: nada é gravado nem arquivado. */
const FRACAO_MINIMA = 0.8;
const LOTE_CONTATOS = 60;
const AUTOR_PADRAO = 'site';
/** Prefixo que uma migração põe no `atualizado_em_dela` para regravar o cartão sem refazer os contatos. */
const REGRAVAR = 'REGRAVAR:';

type Pendencia = { idDela: number; nome: string; candidatos: string[]; motivo?: string };

const semAcento = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const texto = (v: unknown): string | null => {
  const s = String(v ?? '').trim();
  return s ? s : null;
};

function tipoDoContato(tipo: string | null): string {
  const t = semAcento(tipo ?? '');
  return TIPOS_CONTATO.find((x) => semAcento(x) === t) ?? 'Outro';
}

function hojeUtc(): Date {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

/**
 * Contatos dela no cartão: mesmo id dela = já espelhado; sem id, mesma data e
 * resumo contendo o dela = o importado em 04/12, que só ganha o id. Devolve
 * quantos seriam/foram criados.
 */
async function copiarContatos(cliente: ClienteSiteAntigo, idDela: number, credenciamentoId: string | null, simular: boolean): Promise<number> {
  const deles = await cliente.contatosDa(idDela);
  if (!deles.length) return 0;
  const existentes = credenciamentoId
    ? await prisma.credenciamentoContato.findMany({ where: { credenciamentoId }, select: { id: true, idSiteAntigo: true, data: true, resumo: true } })
    : [];
  let novos = 0;
  for (const c of deles) {
    if (existentes.some((x) => x.idSiteAntigo === c.id)) continue;
    const data = dataDela(c.data) ?? hojeUtc();
    const resumoDela = (c.resumo ?? '').trim();
    const igual = existentes.find((x) => x.idSiteAntigo == null && x.data.getTime() === data.getTime() && resumoDela !== '' && x.resumo.includes(resumoDela));
    if (igual) {
      igual.idSiteAntigo = c.id;
      if (!simular) await prisma.credenciamentoContato.update({ where: { id: igual.id }, data: { idSiteAntigo: c.id } });
      continue;
    }
    novos += 1;
    if (simular || !credenciamentoId) continue;
    const autor = texto(c.criado_por) ?? texto(c.responsavel) ?? AUTOR_PADRAO;
    await prisma.credenciamentoContato.create({
      data: {
        credenciamentoId,
        idSiteAntigo: c.id,
        tipo: tipoDoContato(c.tipo),
        data,
        resumo: `[Site de prospecção · ${autor}] ${resumoDela}`.trim(),
        proximaAcao: texto(c.proxima_acao),
        proximaAcaoEm: dataDela(c.proxima_acao_data),
      },
    });
  }
  return novos;
}

const chaveDe = (p: PendenteSiteAntigo) => chaveDoPendente(p.nome.trim(), (p.cidade ?? '').trim(), (p.telefone ?? '').trim());

/** Conferência do Dashboard; falha nela vira `conferencia.erro`, nunca erro da rodada. */
async function conferir(cliente: ClienteSiteAntigo): Promise<Conferencia> {
  try {
    return await conferirComOSite(cliente);
  } catch (erro) {
    const codigo = (erro as { codigo?: string }).codigo;
    return { em: new Date().toISOString(), total: null, diferencas: [], leadsPorMes: null, erro: codigo ?? 'FALHA_NA_CONTA' };
  }
}

export async function rodarEspelho(
  cliente: ClienteSiteAntigo,
  /** regravarTudo: regrava o cartão até das fichas com a mesma data (ela às vezes corrige sem mudar a data). */
  opcoes: { gravar: boolean; loteContatos?: number; regravarTudo?: boolean },
): Promise<ResumoEspelho> {
  const simular = !opcoes.gravar;
  const r: ResumoEspelho = {
    simulacao: simular, empresasDela: 0, criados: 0, atualizados: 0, arquivados: 0,
    contatosNovos: 0, pendentesNovos: 0, pendentesRemovidos: 0, ambiguos: 0, semResponsavel: [],
  };
  const pendencias: Pendencia[] = [];
  const semResponsavel = new Set<string>();
  const execucao = await prisma.espelhoExecucao.create({ data: { simulacao: simular } });
  const fechar = (erro: string | null, conferencia?: Conferencia) =>
    prisma.espelhoExecucao.update({
      where: { id: execucao.id },
      data: {
        terminadaEm: new Date(),
        empresasDela: r.empresasDela, criados: r.criados, atualizados: r.atualizados, arquivados: r.arquivados,
        contatosNovos: r.contatosNovos, pendentesNovos: r.pendentesNovos, pendentesRemovidos: r.pendentesRemovidos,
        ambiguos: pendencias, semResponsavel: [...semResponsavel], erro,
        ...(conferencia ? { conferencia } : {}),
      },
    });

  try {
    const empresas = await cliente.listarEmpresas();
    r.empresasDela = empresas.length;
    const anterior = await prisma.espelhoExecucao.findFirst({
      where: { id: { not: execucao.id }, erro: null, terminadaEm: { not: null } },
      orderBy: { iniciadaEm: 'desc' },
      select: { empresasDela: true },
    });
    if (anterior && empresas.length < anterior.empresasDela * FRACAO_MINIMA) {
      throw new ErroEspelho('LISTA_INCOMPLETA', `LISTA_INCOMPLETA: o site devolveu ${empresas.length} empresas, a rodada anterior teve ${anterior.empresasDela}`);
    }

    const [vinculos, cartoesDb, usuarios, donosDb] = await Promise.all([
      prisma.espelhoVinculo.findMany({ select: { idSiteAntigo: true, credenciamentoId: true, atualizadoEmDela: true, credenciamento: { select: { arquivadoEm: true } } } }),
      prisma.credenciamento.findMany({
        where: { operacao: 'STARLINK', arquivadoEm: null },
        select: { id: true, conta: { select: { cnpj: true, nome: true, nomeFantasia: true } }, contato: { select: { nome: true, telefone: true, cidade: true, uf: true } } },
      }),
      prisma.user.findMany({ where: { ativo: true }, select: { id: true, nome: true } }),
      // Campos que vêm das planilhas da pasta de rede: a plataforma é a fonte deles.
      prisma.planilhaDono.findMany({ select: { credenciamentoId: true, campos: true } }),
    ]);
    const donosDe = new Map(donosDb.map((d) => [d.credenciamentoId, d.campos]));
    const cartoes: CartaoParaCasar[] = cartoesDb.map((c) => ({
      id: c.id,
      cnpj: c.conta?.cnpj ?? null,
      telefones: c.contato?.telefone ? [c.contato.telefone] : [],
      nomes: [c.contato?.nome, c.conta?.nome, c.conta?.nomeFantasia].filter((n): n is string => !!n),
      cidade: c.contato?.cidade ?? null,
      uf: c.contato?.uf ?? null,
    }));
    const vinculoDe = new Map(vinculos.map((v) => [v.idSiteAntigo, v]));
    const mapeadas = empresas.map((e) => ({ e, idDela: e.id, cartao: mapearEmpresa(e) }));
    const casamento = casarEmpresas(mapeadas, cartoes, new Map(vinculos.map((v) => [v.idSiteAntigo, v.credenciamentoId])));
    pendencias.push(...casamento.ambiguos);
    const alvoDe = new Map(casamento.ligados.map((l) => [l.idDela, l.credenciamentoId]));
    const novos = new Set(casamento.novos);
    // Dividem o telefone com um cartão que é de outra empresa: cartão novo com contato próprio.
    const separados = new Set(casamento.separados);
    const tocados = new Set(casamento.ligados.map((l) => l.credenciamentoId));

    let lote = opcoes.loteContatos ?? LOTE_CONTATOS;
    const organizacaoId = organizacaoAtual();
    for (const { e, idDela, cartao } of mapeadas) {
      const alvo = alvoDe.get(idDela) ?? null;
      const separado = !alvo && separados.has(idDela);
      if (!alvo && !novos.has(idDela) && !separado) continue; // ambíguo
      const ja = vinculoDe.get(idDela);
      // Sem mudança na ficha dela, salvo cartão arquivado (lista cortada numa rodada anterior): esse volta.
      const mesmaData = !!ja && ja.atualizadoEmDela === e.atualizado_em;
      if (mesmaData && !ja.credenciamento?.arquivadoEm && !opcoes.regravarTudo) continue;
      // Marcado por migração ("REGRAVAR:<atualizado_em>"): só o cartão é regravado; os contatos dessa versão já vieram.
      // Regravação diária: mesma data, então os contatos dessa versão também já vieram.
      const soRegravar = !!ja && (ja.atualizadoEmDela === `${REGRAVAR}${e.atualizado_em}` || (mesmaData && !!opcoes.regravarTudo));
      const responsavelId = casarResponsavel(cartao.responsavelNome, usuarios);
      if (cartao.responsavelNome && !responsavelId) semResponsavel.add(cartao.responsavelNome);
      const comContatos = !soRegravar && lote > 0;
      if (comContatos) lote -= 1;

      if (simular) {
        if (alvo) r.atualizados += 1;
        else r.criados += 1;
        if (comContatos) r.contatosNovos += await copiarContatos(cliente, idDela, alvo, true);
        continue;
      }

      let feito: Awaited<ReturnType<typeof espelharVinculo>>;
      try {
        feito = separado
          ? await espelharVinculo(null, cartao, responsavelId, { contatoProprio: true })
          : await espelharVinculo(alvo ? { credenciamentoId: alvo } : null, cartao, responsavelId, { donosDaPlanilha: alvo ? donosDe.get(alvo) : undefined });
      } catch (erro) {
        pendencias.push({ idDela, nome: cartao.parceiro.nome, candidatos: alvo ? [alvo] : [], motivo: erro instanceof Error ? erro.message : String(erro) });
        continue;
      }
      if (feito.resultado === 'CRIADO') r.criados += 1;
      else if (feito.resultado === 'ATUALIZADO') r.atualizados += 1;
      tocados.add(feito.id);
      // O vínculo vai logo, antes dos contatos: cartão criado nunca fica sem dono (senão a próxima
      // rodada criaria outro). O atualizado_em dela só depois dos contatos: sem eles a empresa volta.
      const chave = { organizacaoId_idSiteAntigo: { organizacaoId, idSiteAntigo: idDela } };
      await prisma.espelhoVinculo.upsert({
        where: chave,
        create: { idSiteAntigo: idDela, credenciamentoId: feito.id, atualizadoEmDela: null },
        update: { credenciamentoId: feito.id, atualizadoEmDela: null },
      });
      if (soRegravar) {
        await prisma.espelhoVinculo.update({ where: chave, data: { atualizadoEmDela: e.atualizado_em } });
        continue;
      }
      if (!comContatos) continue;
      // Erro do site (sem acesso, fora do ar, login) para a rodada: não é problema desta empresa.
      r.contatosNovos += await copiarContatos(cliente, idDela, feito.id, false);
      await prisma.espelhoVinculo.update({ where: chave, data: { atualizadoEmDela: e.atualizado_em } });
    }

    // Cartões cujas fichas dela sumiram todas (a guarda acima já passou).
    const idsDela = new Set(empresas.map((e) => e.id));
    const fichasDoCartao = new Map<string, number[]>();
    for (const v of vinculos) fichasDoCartao.set(v.credenciamentoId, [...(fichasDoCartao.get(v.credenciamentoId) ?? []), v.idSiteAntigo]);
    const sumidos = [...fichasDoCartao].filter(([id, ids]) => !tocados.has(id) && ids.every((i) => !idsDela.has(i))).map(([id]) => id);
    if (sumidos.length) {
      const where = { id: { in: sumidos }, operacao: 'STARLINK' as const, arquivadoEm: null };
      r.arquivados = simular ? await prisma.credenciamento.count({ where }) : (await prisma.credenciamento.updateMany({ where, data: { arquivadoEm: new Date() } })).count;
    }

    // Fila de pendentes: mesma chave da importação de 04/12 (telefone ou nome+cidade).
    const pendentes = await cliente.listarPendentes();
    const chaves = new Set(pendentes.map(chaveDe));
    const daFila = await prisma.prospeccaoPendente.findMany({ where: { origem: 'SITE_ANTIGO', descartadoEm: null, aprovadoEm: null }, select: { id: true, chave: true } });
    // Lista vazia com fila cheia = resposta suspeita: não esvazia a fila.
    const sair = pendentes.length ? daFila.filter((p) => !chaves.has(p.chave)).map((p) => p.id) : [];
    if (simular) {
      const naFila = new Set(daFila.map((p) => p.chave));
      r.pendentesNovos = [...chaves].filter((c) => !naFila.has(c)).length;
      r.pendentesRemovidos = sair.length;
    } else {
      const importados = await importarPendentes(
        pendentes.map((p) => ({
          nome: p.nome,
          tipo: p.tipo ?? undefined,
          endereco: p.endereco ?? undefined,
          cidade: p.cidade,
          uf: p.uf,
          telefone: p.telefone ?? undefined,
          whatsapp: p.whatsapp ?? undefined,
          site: p.site ?? undefined,
          fonte: p.fonte ?? undefined,
          lat: p.lat,
          lng: p.lng,
          encontradoEm: p.encontrado_em,
        })),
      );
      r.pendentesNovos = importados.importados;
      if (sair.length) r.pendentesRemovidos = (await prisma.prospeccaoPendente.deleteMany({ where: { id: { in: sair } } })).count;
    }

    r.ambiguos = pendencias.length;
    r.semResponsavel = [...semResponsavel];
    await fechar(null, simular ? undefined : await conferir(cliente));
    return r;
  } catch (erro) {
    const codigo = (erro as { codigo?: string }).codigo;
    const mensagem = erro instanceof Error ? erro.message : String(erro);
    r.ambiguos = pendencias.length;
    await fechar(codigo && !mensagem.startsWith(codigo) ? `${codigo}: ${mensagem}` : mensagem).catch(() => undefined);
    throw erro;
  }
}
