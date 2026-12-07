import type { AttachmentType, EventoConversa, Prisma, Role } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import {
  PERFIS_ACOMPANHADOS_PELO_SUPERVISOR,
  filtroDe,
  podeAcompanhar,
  politicaContatos,
  politicaConversas,
} from '../../lib/politicas';
import { apenasVisivel, contextoVisibilidade } from '../../lib/visibilidade';
import { salvar } from '../../lib/storage';
import { apos, codificarCursor, decodificarCursor, fatiar } from '../../lib/paginacao';
import { normalizarTags } from '../../lib/tags';
import { colidiuNoIdExterno } from '../../lib/erros-prisma';
import { AppError, badRequest, conflict, forbidden, notFound } from '../../lib/errors';
import { notificarConversaAtualizada, notificarConversaNova, notificarMensagem, notificarSaiuDaFila } from '../../realtime/hub';
import { enviarArquivoParaCanal, enviarParaCanal, exigeEnvioExterno } from '../channels/outbound.service';
import { obterConfig, obterConfigPorId } from '../channels/channels.service';
import { decidirDestino, filaPadraoDoCanal } from '../channels/inbound.service';
import { impedimentoDeEnvio, modoEfetivo, numeroNormalizado } from '../channels/whatsapp.modo';
import { getWhatsAppProvider } from '../channels/whatsapp-provider.factory';
import type { FotoPerfil } from '../channels/avatar';
import { promoverPrevia } from '../channels/chat-previews.service';
import { entregarParaIa } from '../bots/ia.service';
import { TIPO_CONVITE_PESQUISA, criarPesquisa, entregarPesquisa } from '../surveys/surveys.service';
import { enfileirar } from '../../lib/fila';
import {
  inclusaoDetalhe,
  inclusaoResumo,
  autorDaMensagem,
  semNotasInternas,
  toConversaDetalhe,
  toConversaResumo,
  toMensagem,
} from './conversations.serializer';
import type { ListarConversasQuery, TransferirInput } from './conversations.schemas';
import { filtroDaVisao } from './conversations.visao';
import { reservarProtocolo } from './protocolo';
import { resumoDasUltimasHoras, resumosDaConversa } from './conversations.resumos';
import { aoFalarComCliente } from './conversations.estados';
import { registrarAceiteFluxo } from '../fluxos/fluxos.service';

export type Solicitante = { sub: string; perfil: Role; nome: string };

/**
 * O escopo de visibilidade saiu daqui.
 *
 * Era uma funcao privada deste modulo, o que bastava enquanto conversa era o
 * unico dominio com escopo. Com contato, conta, lead, oportunidade, atividade e
 * protocolo entrando na mesma conversa, a regra virou infraestrutura
 * compartilhada em `lib/politicas.ts` — e, mais importante, **listagem e acesso
 * por id passaram a usar o mesmo filtro**. Antes eram duas implementacoes da
 * mesma regra (`escopoVisivel` e `garantirAcesso`), que e exatamente a forma de
 * uma delas ficar para tras numa mudanca futura.
 */
const escopoVisivel = () => filtroDe(politicaConversas);

const cacheFotosPerfil = new Map<string, { expiraEm: number; busca: Promise<FotoPerfil | null> }>();

/** Foto opcional do contato, consultada apenas depois da mesma checagem de acesso da conversa. */
export async function buscarFotoDaConversa(id: string): Promise<FotoPerfil | null> {
  const conversa = await prisma.conversation.findFirst({
    where: apenasVisivel(id, await escopoVisivel()),
    select: {
      id: true,
      canal: true,
      canalConfigId: true,
      enderecoExterno: true,
      contato: { select: { telefone: true } },
    },
  });
  if (!conversa) throw notFound('Conversa não encontrada');
  if (conversa.canal !== 'WHATSAPP') return null;

  const telefone = numeroNormalizado(conversa.contato.telefone) ?? (conversa.contato.telefone ?? '').replace(/\D/g, '');
  const destino = telefone.length >= 10 && telefone.length <= 15
    ? telefone
    : conversa.enderecoExterno?.toLowerCase().endsWith('@lid')
      ? conversa.enderecoExterno
      : conversa.enderecoExterno?.toLowerCase().endsWith('@c.us')
        ? conversa.enderecoExterno.slice(0, -'@c.us'.length).replace(/\D/g, '')
        : null;
  if (!destino) return null;

  const config = conversa.canalConfigId
    ? await obterConfigPorId(conversa.canalConfigId)
    : await obterConfig('WHATSAPP');
  if (!config) return null;

  const provider = getWhatsAppProvider();
  if (!provider.fetchAvatar) return null;
  const chave = `${provider.constructor.name}:${config.id ?? config.ponteSessao ?? 'linha'}:${destino.toLowerCase().endsWith('@lid') ? destino : telefone}`;
  const agora = Date.now();
  const existente = cacheFotosPerfil.get(chave);
  if (existente && existente.expiraEm > agora) return existente.busca;
  if (existente) cacheFotosPerfil.delete(chave);

  const entrada = { expiraEm: agora + 15_000, busca: Promise.resolve(null) as Promise<FotoPerfil | null> };
  entrada.busca = provider.fetchAvatar(config, destino).catch(() => null).then((foto) => {
    // Sem foto (ou conector sem resposta): 10 min antes de tentar de novo.
    entrada.expiraEm = Date.now() + (foto ? 6 * 60 * 60_000 : 10 * 60_000);
    return foto;
  });
  cacheFotosPerfil.set(chave, entrada);
  if (cacheFotosPerfil.size > 1000) {
    const primeira = cacheFotosPerfil.keys().next().value;
    if (primeira) cacheFotosPerfil.delete(primeira);
  }
  return entrada.busca;
}

export async function listarConversas(solicitante: Solicitante, query: ListarConversasQuery) {
  const filtros: Prisma.ConversationWhereInput[] = [await escopoVisivel(), { contato: { excluidoEm: null } }];

  if (query.status) filtros.push({ status: query.status });
  const ctx = await contextoVisibilidade();
  if (query.visao === 'ACOMPANHAR' && !podeAcompanhar(ctx.perfil)) {
    throw forbidden('Só administrador e supervisor acompanham outros números');
  }
  if ((query.donoId || query.canalConfigId) && query.visao !== 'ACOMPANHAR') {
    throw badRequest('donoId e canalConfigId só valem na aba Acompanhar');
  }
  filtros.push(filtroDaVisao(query, ctx));
  // Padrao: so as nao arquivadas — arquivar so faz sentido se a conversa sai
  // da experiencia do dia a dia. `arquivadas=true` inverte para a lista de
  // arquivadas; nunca as duas junto (Fase 11.9-A, item 5).
  filtros.push({ arquivada: query.arquivadas === 'true' });
  if (query.busca) {
    filtros.push({
      OR: [
        { contato: { nome: { contains: query.busca, mode: 'insensitive' } } },
        { contato: { email: { contains: query.busca, mode: 'insensitive' } } },
        { contato: { telefone: { contains: query.busca } } },
        { assunto: { contains: query.busca, mode: 'insensitive' } },
      ],
    });
  }

  // `hasEvery` com lista vazia nao restringe nada, entao dispensa condicional —
  // mesma forma usada no filtro de contato e conta.
  filtros.push({ tags: { hasEvery: query.tags } });

  const cursor = decodificarCursor(query.cursor);
  const limiteCursor = apos('ultimaMensagemEm', cursor);
  if (limiteCursor) filtros.push(limiteCursor);

  const registros = await prisma.conversation.findMany({
    where: { AND: filtros },
    include: inclusaoResumo,
    // O id entra na ordenacao junto com a data: sem o desempate, duas conversas
    // no mesmo milissegundo fariam a paginacao pular uma delas.
    orderBy: [{ ultimaMensagemEm: 'desc' }, { id: 'desc' }],
    take: query.limite + 1,
  });

  const { itens, proximoCursor } = fatiar(registros, query.limite, (c) => c.ultimaMensagemEm);
  return { conversas: itens.map(toConversaResumo), proximoCursor };
}

/**
 * Mensagens de uma conversa, da mais recente para a mais antiga.
 *
 * O detalhe da conversa devolve apenas as ultimas; um atendimento de WhatsApp
 * com dois anos de historico nao pode chegar inteiro em cada abertura do painel.
 */
export async function listarMensagens(
  solicitante: Solicitante,
  id: string,
  query: { limite: number; cursor?: string },
) {
  const conversa = await carregarOuFalhar(id);

  const cursor = decodificarCursor(query.cursor);
  const registros = await prisma.message.findMany({
    where: { conversaId: id, ...(apos('criadoEm', cursor) ?? {}) },
    orderBy: [{ criadoEm: 'desc' }, { id: 'desc' }],
    take: query.limite + 1,
    include: { autorUsuario: { select: { nome: true } } },
  });

  const { itens, proximoCursor } = fatiar(registros, query.limite, (m) => m.criadoEm);
  // Devolve em ordem cronologica: quem consome so precisa colar no inicio da lista.
  return { mensagens: itens.reverse().map(toMensagem), proximoCursor };
}

/**
 * Atendimento anterior do mesmo contato na mesma linha. Uma chamada devolve
 * um atendimento, do mais recente para o mais antigo, sempre dentro do escopo.
 */
export async function listarAtendimentosAnteriores(
  solicitante: Solicitante,
  id: string,
  query: { cursor?: string },
) {
  const atual = await carregarOuFalhar(id);
  const cursor = decodificarCursor(query.cursor);
  const anterior = await prisma.conversation.findFirst({
    where: {
      AND: [
        await escopoVisivel(),
        {
          contatoId: atual.contatoId,
          canal: atual.canal,
          canalConfigId: atual.canalConfigId,
          id: { not: atual.id },
          criadoEm: { lt: atual.criadoEm },
        },
        apos('criadoEm', cursor) ?? {},
      ],
    },
    orderBy: [{ criadoEm: 'desc' }, { id: 'desc' }],
    include: {
      mensagens: {
        orderBy: [{ criadoEm: 'asc' }, { id: 'asc' }],
        take: 300,
        include: autorDaMensagem,
      },
    },
  });

  if (!anterior) return { atendimento: null, proximoCursor: null };

  return {
    atendimento: {
      id: anterior.id,
      protocolo: anterior.protocolo,
      criadoEm: anterior.criadoEm,
      finalizadoEm: anterior.finalizadoEm,
      mensagens: anterior.mensagens.map(toMensagem),
    },
    proximoCursor: codificarCursor({ valor: anterior.criadoEm, id: anterior.id }),
  };
}

/**
 * Contadores por aba: quantas conversas daquela aba (mesmo filtro da lista)
 * ainda tem mensagem nao lida. Arquivadas nunca contam (Fase 11.9-A, item 8).
 *
 * Devolve tambem as filas do solicitante: a tela precisa delas para decidir se
 * uma conversa que chegou pelo socket entra na aba Fila.
 */
export async function contarPorVisao() {
  const ctx = await contextoVisibilidade();
  const base: Prisma.ConversationWhereInput[] = [
    await escopoVisivel(),
    { arquivada: false },
    { contato: { excluidoEm: null } },
  ];
  // O numero da aba e um AVISO: so conta conversa com mensagem nao lida. Abrir
  // a conversa zera `naoLidas` (POST /:id/ler) e o numero cai junto. A lista da
  // aba continua mostrando todas; so o aviso acompanha o que ainda pede leitura.
  const contar = (extra: Prisma.ConversationWhereInput) =>
    prisma.conversation.count({ where: { AND: [...base, { naoLidas: { gt: 0 } }, extra] } });

  const [MINHAS, ATRIBUIDAS, ACOMPANHAR] = await Promise.all([
    contar(filtroDaVisao({ visao: 'MINHAS' }, ctx)),
    contar(filtroDaVisao({ visao: 'ATRIBUIDAS' }, ctx)),
    podeAcompanhar(ctx.perfil) ? contar(filtroDaVisao({ visao: 'ACOMPANHAR' }, ctx)) : Promise.resolve(null),
  ]);
  return { contadores: { MINHAS, ATRIBUIDAS, ACOMPANHAR }, minhasFilaIds: ctx.filaIds };
}

/**
 * Coluna "Caixa de entrada" (PCM 00:22): a espera das filas em que eu atuo,
 * agrupada por equipe, a mais antiga primeiro. Quem pega primeiro leva
 * (`assumirConversa`). ADMIN e SUPERVISOR veem tambem a espera sem equipe —
 * a conversa que, sem eles, ninguem enxergaria.
 */
export async function listarCaixaEntrada() {
  const ctx = await contextoVisibilidade();
  const verSemEquipe = podeAcompanhar(ctx.perfil);

  const [filas, conversas] = await Promise.all([
    prisma.queue.findMany({
      where: { id: { in: ctx.filaIds }, ativa: true },
      select: { id: true, nome: true },
      orderBy: { nome: 'asc' },
    }),
    prisma.conversation.findMany({
      where: {
        AND: [
          await escopoVisivel(),
          { arquivada: false, status: 'EM_ESPERA', agenteId: null },
          { OR: [{ filaId: { in: ctx.filaIds } }, ...(verSemEquipe ? [{ filaId: null }] : [])] },
          { contato: { excluidoEm: null } },
        ],
      },
      include: inclusaoResumo,
      orderBy: [{ ultimaMensagemEm: 'asc' }, { id: 'asc' }],
      take: 200,
    }),
  ]);

  type Grupo = { fila: { id: string; nome: string } | null; conversas: ReturnType<typeof toConversaResumo>[] };
  const doGrupo = (filaId: string | null) => conversas.filter((c) => c.filaId === filaId).map(toConversaResumo);

  const grupos: Grupo[] = [
    ...(verSemEquipe ? [{ fila: null, conversas: doGrupo(null) }] : []),
    ...filas.map((fila) => ({ fila, conversas: doGrupo(fila.id) })),
  ];
  return { grupos };
}

type LinhaComDono = {
  id: string;
  nome: string | null;
  ponteSessao: string | null;
  dono: { id: string; nome: string; perfil: Role } | null;
};

type Acompanhavel = { id: string; nome: string; perfil: Role; numeros: Array<{ id: string; nome: string }> };

/** Agrupa as linhas por dono, para o seletor de Acompanhar. Pura. */
export function agruparPorDono(linhas: LinhaComDono[]): Acompanhavel[] {
  const porDono = new Map<string, Acompanhavel>();
  for (const l of linhas) {
    if (!l.dono) continue;
    const item = porDono.get(l.dono.id) ?? { ...l.dono, numeros: [] };
    item.numeros.push({ id: l.id, nome: l.nome ?? l.ponteSessao ?? 'Número sem nome' });
    porDono.set(l.dono.id, item);
  }
  return [...porDono.values()];
}

/**
 * Quem o solicitante pode acompanhar, com os numeros de cada um — mesma regra
 * de `politicaConversas`. So lista quem tem numero: escolher alguem sem numero
 * daria sempre uma lista vazia. O proprio solicitante fica de fora (o numero
 * dele esta em Minhas).
 */
export async function listarAcompanhaveis() {
  const ctx = await contextoVisibilidade();
  if (!podeAcompanhar(ctx.perfil)) throw forbidden('Só administrador e supervisor acompanham outros números');

  const linhas = await prisma.channelConfig.findMany({
    where: {
      canal: 'WHATSAPP',
      AND: [{ donoId: { not: null } }, { donoId: { not: ctx.usuarioId } }],
      ...(ctx.perfil === 'SUPERVISOR' ? { dono: { perfil: { in: PERFIS_ACOMPANHADOS_PELO_SUPERVISOR } } } : {}),
    },
    select: { id: true, nome: true, ponteSessao: true, dono: { select: { id: true, nome: true, perfil: true } } },
    orderBy: [{ dono: { nome: 'asc' } }, { id: 'asc' }],
  });

  return { usuarios: agruparPorDono(linhas), empresa: true as const };
}

/**
 * Previas de chat da linha PESSOAL do proprio solicitante -- nunca lista
 * previa de outro vendedor, e nao passa pela politica de visibilidade de
 * `Conversation` (previa e o celular do dono, nao um recurso compartilhado).
 */
export async function listarPrevias(solicitante: Solicitante) {
  const config = await prisma.channelConfig.findFirst({
    where: { canal: 'WHATSAPP', donoId: solicitante.sub },
    select: { id: true },
  });
  if (!config) return { previas: [] };

  const previas = await prisma.chatPreview.findMany({
    where: { canalConfigId: config.id },
    orderBy: { ultimaMensagemEm: 'desc' },
  });

  return {
    previas: previas.map((p) => ({
      id: p.id,
      numero: p.numero,
      nome: p.nome,
      ultimaMensagem: p.ultimaMensagem,
      ultimaMensagemEm: p.ultimaMensagemEm,
      naoLidas: p.naoLidas,
    })),
  };
}

/** Motivo pelo qual um contato sem telefone nao pode receber conversa de WhatsApp, ou nulo se pode. Pura, sem banco. */
export function motivoSemTelefone(contato: { telefone: string | null }): string | null {
  if (!contato.telefone) return 'Contato sem telefone cadastrado — não é possível iniciar conversa por WhatsApp';
  return null;
}

/**
 * Config de WhatsApp que atenderia uma conversa iniciada por este usuario: a
 * linha PESSOAL dele, se tiver uma conectada; senao a config compartilhada do
 * canal (mesma regra de `obterConfig`).
 *
 * E a linha de QUEM CLICOU em "Iniciar conversa", nao a do responsavel
 * cadastrado no contato — o mesmo comportamento do WhatsApp Web: conectando o
 * proprio numero, a pessoa fala com qualquer contato por ele, nao so com os
 * que ja tinha vinculo previo. Um contato importado do celular do vendedor,
 * por exemplo, nao tem "responsavel" formal nenhum ate alguem definir um na
 * ficha — mas o vendedor que importou continua podendo falar com ele.
 *
 * Diferente de `configDoDestino` (channels.service): aquela resolve pelo
 * identificador que a MENSAGEM trouxe (phoneNumberId, sessao da ponte); aqui
 * nao existe mensagem nenhuma ainda.
 */
async function configWhatsappDoSolicitante(solicitante: Solicitante) {
  const pessoal = await prisma.channelConfig.findFirst({ where: { canal: 'WHATSAPP', donoId: solicitante.sub } });
  if (pessoal) return pessoal;
  return obterConfig('WHATSAPP');
}

/**
 * Abre uma conversa de WhatsApp com um Contato do CRM que ainda nao escreveu
 * — botao "Iniciar conversa" na ficha do contato.
 *
 * Idempotente: se ja existe uma conversa ABERTA (nao finalizada) com este
 * contato no WhatsApp, devolve ela em vez de criar outra — reabrir a ficha e
 * clicar de novo nao pode duplicar o atendimento.
 */
const ondeSaem = (solicitante: Solicitante) => ({
  canal: 'WHATSAPP' as const,
  ativo: true,
  OR: [{ donoId: solicitante.sub }, { donoId: null }],
});

export async function listarLinhasDeSaida(solicitante: Solicitante) {
  const linhas = await prisma.channelConfig.findMany({
    where: ondeSaem(solicitante),
    select: { id: true, nome: true, modo: true, donoId: true, ponteSessao: true, phoneNumberId: true },
    orderBy: [{ donoId: 'asc' }, { id: 'asc' }],
  });
  return {
    linhas: linhas.map((linha) => ({
      id: linha.id,
      nome: linha.nome ?? linha.phoneNumberId ?? linha.ponteSessao ?? 'Número da empresa',
      modo: linha.modo,
      minha: linha.donoId === solicitante.sub,
    })),
  };
}

export async function iniciarConversa(
  solicitante: Solicitante,
  contatoId: string,
  canalConfigId?: string,
): Promise<{ id: string }> {
  const contato = await prisma.contact.findFirst({
    where: apenasVisivel(contatoId, await filtroDe(politicaContatos)),
  });
  if (!contato) throw notFound('Contato não encontrado');

  const motivo = motivoSemTelefone(contato);
  if (motivo) throw badRequest(motivo);

  /*
   * A linha do SOLICITANTE (quem clicou) tem de ser resolvida ANTES de
   * procurar conversa aberta, e entrar no filtro da busca. Sem isso, um
   * contato com conversa aberta na linha pessoal de OUTRO vendedor faria
   * este vendedor "reabrir" o id dessa conversa — que a politica de
   * visibilidade nem deixa ele ver (404), ou, pior, o levaria a responder
   * pelo numero de outra pessoa (mesmo defeito corrigido em
   * `registrarMensagemEntrante`, inbound.service.ts; auditoria de
   * 23/09/2026, achado critico #1). Duas linhas diferentes falando com o
   * mesmo contato SAO duas conversas diferentes, uma por numero.
   */
  const config = canalConfigId
    ? await prisma.channelConfig.findFirst({ where: { id: canalConfigId, ...ondeSaem(solicitante) } })
    : await configWhatsappDoSolicitante(solicitante);
  if (canalConfigId && !config) throw notFound('Linha não encontrada');
  const resolvedCanalConfigId = config?.id ?? null;

  const existente = await prisma.conversation.findFirst({
    where: { contatoId, canal: 'WHATSAPP', canalConfigId: resolvedCanalConfigId, status: { not: 'FINALIZADO' } },
    orderBy: { criadoEm: 'desc' },
  });
  if (existente) {
    // Reabrir pela ficha uma conversa que estava arquivada tem que tira-la do
    // arquivo — senao "Iniciar conversa" devolveria um id que a lista de
    // ninguem mostra (Fase 11.9-A, item 6).
    if (existente.arquivada) {
      await prisma.conversation.update({ where: { id: existente.id }, data: { arquivada: false } });
      await publicar(existente.id, { filaAnteriorId: existente.filaId });
    }
    return { id: existente.id };
  }

  const impedimento = config
    ? impedimentoDeEnvio(
        config.modo,
        {
          ativo: config.ativo,
          accessToken: config.accessToken,
          phoneNumberId: config.phoneNumberId,
          ponteUrl: config.ponteUrl,
          ponteToken: config.ponteToken,
          ponteSessao: config.ponteSessao,
        },
        { credenciaisPorLinha: getWhatsAppProvider().credenciaisPorLinha },
      )
    : 'Canal WhatsApp não configurado';
  if (impedimento) throw new AppError(503, 'CANAL_INDISPONIVEL', impedimento);

  const decidido = decidirDestino(config);
  const destino = decidido.filaId || decidido.agenteId
    ? decidido
    : { ...decidido, filaId: await filaPadraoDoCanal('WHATSAPP') };
  // Mesma normalizacao que o webhook de entrada usa (ponte.routes.ts) — sem
  // isto, uma conversa iniciada pela plataforma com o telefone do Contato
  // formatado ("+55 62 9812-5316") nunca bate com a resposta que chega pelo
  // WhatsApp de verdade (que sempre vem so em digitos), e vira contato duplicado.
  const enderecoExterno = numeroNormalizado(contato.telefone) ?? contato.telefone;

  // "Encerrar" so tira da fila de espera: se o contato ja teve conversa nesta linha, reabre a
  // mais recente (mesmo protocolo) em vez de abrir outra.
  const encerrada = await prisma.conversation.findFirst({
    where: { contatoId, canal: 'WHATSAPP', canalConfigId: resolvedCanalConfigId, status: 'FINALIZADO' },
    orderBy: { ultimaMensagemEm: 'desc' },
  });
  if (encerrada) {
    const agenteId = encerrada.agenteId ?? destino.agenteId;
    await prisma.conversation.update({
      where: { id: encerrada.id },
      data: {
        status: agenteId ? 'ATRIBUIDO' : 'EM_ESPERA',
        agenteId,
        atribuidoEm: agenteId ? new Date() : null,
        finalizadoEm: null,
        arquivada: false,
      },
    });
    await publicar(encerrada.id, { filaAnteriorId: encerrada.filaId });
    return { id: encerrada.id };
  }

  const conversa = await prisma.conversation.create({
    data: {
      canal: 'WHATSAPP',
      status: destino.agenteId ? 'ATRIBUIDO' : 'EM_ESPERA',
      contatoId: contato.id,
      filaId: destino.filaId,
      agenteId: destino.agenteId,
      atribuidoEm: destino.agenteId ? new Date() : null,
      canalConfigId: destino.canalConfigId,
      enderecoExterno,
      origem: 'ATIVO',
      protocolo: await reservarProtocolo(),
      atendenteInicialId: destino.agenteId,
    },
  });

  if (destino.canalConfigId) {
    await promoverPrevia(conversa.id, destino.canalConfigId, enderecoExterno!);
  }

  await publicarNova(conversa.id);

  return { id: conversa.id };
}

/**
 * Carrega a conversa **dentro do escopo de quem pediu**.
 *
 * O id entra no mesmo `where` da politica, e nao numa checagem depois da carga.
 * Consequencia deliberada: conversa fora do escopo responde **404**, nao 403.
 * "Proibido" contaria que a conversa existe e a quem ela pertence — e a regra da
 * casa, desde a fundacao de organizacao, e nao confirmar existencia do que nao e
 * seu. 403 continua sendo a resposta certa para o outro caso: **acao** que o
 * perfil nao pode executar, que e assunto de `requireRole`.
 */
async function carregarOuFalhar(id: string) {
  const conversa = await prisma.conversation.findFirst({
    where: apenasVisivel(id, await filtroDe(politicaConversas)),
    include: inclusaoDetalhe,
  });
  if (!conversa) throw notFound('Conversa não encontrada');
  return conversa;
}

/** Resumos de 2 em 2 horas; a conversa so e lida se estiver no escopo de visibilidade de quem pede. */
export async function listarResumos(solicitante: Solicitante, id: string) {
  await carregarOuFalhar(id);
  return resumosDaConversa(id);
}

/** Resumo das ultimas 2 horas, sob demanda (botao da ficha). Mesmo escopo de visibilidade da conversa. */
export async function resumirUltimasHoras(solicitante: Solicitante, id: string) {
  await carregarOuFalhar(id);
  return resumoDasUltimasHoras(id, 2);
}

export async function obterConversa(solicitante: Solicitante, id: string) {
  const conversa = await carregarOuFalhar(id);
  return toConversaDetalhe(conversa);
}

async function estadoJanelaWhatsApp(conversa: Awaited<ReturnType<typeof carregarOuFalhar>>) {
  if (conversa.canal !== 'WHATSAPP' || modoEfetivo(conversa.canalConfig?.modo) !== 'OFICIAL') {
    return { aplica: false as const, aberta: true as const, ultimaMensagemClienteEm: null, expiraEm: null };
  }
  const ultima = await prisma.message.findFirst({
    where: { conversaId: conversa.id, autor: 'CLIENTE', interno: false },
    orderBy: { criadoEm: 'desc' },
    select: { criadoEm: true },
  });
  const expiraEm = ultima ? new Date(ultima.criadoEm.getTime() + 24 * 60 * 60 * 1000) : null;
  const aberta = expiraEm !== null && expiraEm.getTime() > Date.now();
  return {
    aplica: true as const,
    aberta,
    ultimaMensagemClienteEm: ultima?.criadoEm.toISOString() ?? null,
    expiraEm: expiraEm?.toISOString() ?? null,
  };
}

async function exigirJanelaWhatsAppAberta(conversa: Awaited<ReturnType<typeof carregarOuFalhar>>) {
  const estado = await estadoJanelaWhatsApp(conversa);
  if (estado.aplica && !estado.aberta) {
    throw new AppError(409, 'JANELA_FECHADA', 'A janela de 24 horas do WhatsApp está fechada. Envie um template aprovado pela Meta para o cliente e aguarde a resposta antes de enviar texto livre.');
  }
}

export async function obterJanelaWhatsApp(solicitante: Solicitante, id: string) {
  const conversa = await carregarOuFalhar(id);
  return estadoJanelaWhatsApp(conversa);
}

/**
 * Substitui as etiquetas da conversa.
 *
 * Tres decisoes que valem registro:
 *
 * **Conversa finalizada aceita etiqueta.** `enviarMensagem` recusa finalizada, e
 * esta funcao nao — classificar acontece justamente ao encerrar, e um relatorio
 * por assunto que nao pudesse ser corrigido depois seria um relatorio que erra
 * para sempre. Etiqueta descreve o atendimento; nao fala com o cliente.
 *
 * **Nao exige ser o dono.** Qualquer perfil que veja a conversa pode
 * classifica-la, pela politica de visibilidade e nada mais. Supervisor
 * reclassificando atendimento que nao atendeu e o caso normal de quem cuida do
 * relatorio, nao uma excecao.
 *
 * **Nao grava evento no historico.** As outras acoes gravam (`assumiu`,
 * `transferiu`, `finalizou`) porque mudam **de quem e** o atendimento, e isso
 * pertence a leitura da conversa. Etiqueta nao muda responsavel, e um evento por
 * ajuste de chip encheria de ruido justamente a transcricao que o atendente le
 * para entender o cliente.
 */
export async function definirTags(solicitante: Solicitante, id: string, tags: readonly string[]) {
  const conversa = await carregarOuFalhar(id);
  const novas = normalizarTags(tags);

  // Sem mudanca, sem escrita e sem notificacao. Salvar a mesma lista faria o
  // painel de todo mundo repintar a conversa por nada — e a tela salva ao
  // fechar o editor, inclusive quando ninguem mexeu em nada.
  const iguais =
    novas.length === conversa.tags.length && novas.every((t, i) => t === conversa.tags[i]);
  if (iguais) return toConversaDetalhe(conversa);

  await prisma.conversation.update({ where: { id }, data: { tags: novas } });
  return publicar(id, { filaAnteriorId: conversa.filaId });
}

/**
 * Arquiva/desarquiva — sai (ou volta) das listas padrao (Minhas/Nao
 * atribuidas/Todas) e dos contadores, sem tocar status, agente, fila ou
 * historico (Fase 11.9-B).
 *
 * Mesmas duas decisoes de `definirTags`, e pelo mesmo motivo: arquivar e
 * organizacao de tela, nao mudanca de responsavel — **nao exige ser o dono**
 * (qualquer perfil que ve a conversa pode arquivar/desarquivar) e **nao grava
 * evento no historico** (nao e algo que aconteceu NO atendimento, e algo que
 * aconteceu na lista de quem administra).
 *
 * Funciona em qualquer status, inclusive `FINALIZADO` — arquivamento e
 * ortogonal ao ciclo de vida do atendimento, nunca um status a mais.
 */
async function definirArquivada(id: string, arquivada: boolean) {
  const conversa = await carregarOuFalhar(id);
  if (conversa.arquivada === arquivada) return toConversaDetalhe(conversa);

  await prisma.conversation.update({ where: { id }, data: { arquivada } });
  return publicar(id, { filaAnteriorId: conversa.filaId });
}

export const arquivarConversa = (solicitante: Solicitante, id: string) => definirArquivada(id, true);
export const desarquivarConversa = (solicitante: Solicitante, id: string) => definirArquivada(id, false);

/** Registra evento do sistema no historico (atribuicao, transferencia, encerramento). */
async function registrarEventoSistema(conversaId: string, texto: string, evento?: EventoConversa) {
  return prisma.message.create({
    data: { conversaId, autor: 'SISTEMA', conteudo: texto, ...(evento ? { evento } : {}) },
  });
}

/** Grava o primeiro atendente uma vez so; transferencias depois nao mudam. */
async function marcarAtendenteInicial(conversaId: string, usuarioId: string) {
  await prisma.conversation.updateMany({
    where: { id: conversaId, atendenteInicialId: null },
    data: { atendenteInicialId: usuarioId },
  });
}

/**
 * Aceite da caixa de entrada: o primeiro que pega leva (PCM, 31:10).
 *
 * A condicao vai NO update (`agenteId` nulo ou eu), nao numa leitura antes: com
 * dois cliques simultaneos as duas leituras viam a conversa livre e o segundo
 * update sobrescrevia o primeiro.
 */
export async function assumirConversa(solicitante: Solicitante, id: string) {
  const conversa = await carregarOuFalhar(id);
  if (conversa.status === 'FINALIZADO') throw badRequest('Conversa já finalizada');
  if (conversa.agenteId === solicitante.sub) return toConversaDetalhe(conversa);

  const { count } = await prisma.conversation.updateMany({
    where: { id, status: { not: 'FINALIZADO' }, OR: [{ agenteId: null }, { agenteId: solicitante.sub }] },
    data: { agenteId: solicitante.sub, status: 'ATRIBUIDO', atribuidoEm: new Date() },
  });
  if (count === 0) throw conflict('Outro atendente já assumiu esta conversa');

  await registrarAceiteFluxo(id);
  await marcarAtendenteInicial(id, solicitante.sub);
  await registrarEventoSistema(id, `Aceito por: ${solicitante.nome}`, 'ACEITE');

  return publicar(id, { agenteAnteriorId: conversa.agenteId, filaAnteriorId: conversa.filaId });
}

/**
 * Grava a mensagem do agente. O eco da ponte pode chegar antes do retorno do
 * envio e vir com ID serializado (`true_<chat>_<id>`), enquanto o provedor
 * devolve o ID curto (`<id>`). Reconcilia os dois formatos na mesma conversa,
 * promovendo o eco para a mensagem do agente e evitando duas bolhas.
 */
async function criarMensagemDoAgente(
  solicitante: Solicitante,
  idExterno: string | null,
  interno: boolean,
  data: Prisma.MessageUncheckedCreateInput,
) {
  // Os provedores alternam entre o ID curto (`3EB0...`) e o serializado
  // (`true_<chat>_3EB0...`) nos dois sentidos. Converte ambos para a mesma
  // chave antes de procurar o eco da ponte.
  const partesId = idExterno?.split('_') ?? [];
  const idCurto = partesId[0] === 'true' && partesId.length >= 3
    ? partesId.at(-1) ?? null
    : idExterno && /^[a-f0-9]{16,}$/i.test(idExterno)
      ? idExterno
      : null;
  if (idCurto) {
    const ecoAnterior = await prisma.message.findFirst({
      where: {
        conversaId: String(data.conversaId),
        autor: 'AGENTE',
        enviadaPorDispositivo: true,
        OR: [
          { idExterno: idCurto },
          { idExterno: { startsWith: 'true_', endsWith: `_${idCurto}` } },
        ],
      },
      orderBy: { criadoEm: 'desc' },
      select: { id: true },
    });
    if (ecoAnterior) {
      const mensagem = await prisma.message.update({
        where: { id: ecoAnterior.id },
        data: { ...data, autor: 'AGENTE', autorId: solicitante.sub, idExterno, enviadaPorDispositivo: false, interno },
        include: { autorUsuario: { select: { nome: true } } },
      });
      return { mensagem, ecoReconciliado: true };
    }
  }

  try {
    const mensagem = await prisma.message.create({ data, include: { autorUsuario: { select: { nome: true } } } });
    return { mensagem, ecoReconciliado: false };
  } catch (erro) {
    if (idExterno === null || !colidiuNoIdExterno(erro)) throw erro;
    const existente = await prisma.message.findUnique({ where: { idExterno } });
    if (!existente) throw erro;
    const mensagem = await prisma.message.update({
      where: { id: existente.id },
      data: { autor: 'AGENTE', autorId: solicitante.sub, enviadaPorDispositivo: false, interno },
      include: { autorUsuario: { select: { nome: true } } },
    });
    return { mensagem, ecoReconciliado: true };
  }
}

export async function enviarMensagem(
  solicitante: Solicitante,
  id: string,
  conteudo: string,
  interno = false,
  chaveIdempotencia?: string,
) {
  const conversa = await carregarOuFalhar(id);
  if (conversa.status === 'FINALIZADO') throw badRequest('Conversa finalizada — não aceita novas mensagens');
  if (!interno) await exigirJanelaWhatsAppAberta(conversa);

  // Responder sem ter assumido atribui a conversa ao agente automaticamente.
  const assumir = conversa.agenteId ? {} : { agenteId: solicitante.sub, atribuidoEm: new Date() };

  // Nota interna nunca sai pelo canal externo nem alimenta o motor de IA —
  // e uma anotacao entre a equipe, nao parte da conversa com o cliente.
  const envio =
    !interno && exigeEnvioExterno(conversa.canal)
      ? await enviarParaCanal(conversa.canal, conversa.enderecoExterno, conteudo, conversa.canalConfigId, chaveIdempotencia)
      : { idExterno: null };

  const { mensagem, ecoReconciliado } = await criarMensagemDoAgente(solicitante, envio.idExterno, interno, {
    conversaId: id,
    autor: 'AGENTE',
    autorId: solicitante.sub,
    conteudo,
    idExterno: envio.idExterno,
    interno,
  });

  // So escreve a chave quando o status de fato muda -- uma nota interna cujo
  // calculo deu 'sem mudanca' nao deve regravar o valor lido antes do envio,
  // que pode ja estar desatualizado (achado da revisao final).
  const proximoStatus = aoFalarComCliente(conversa.status, interno);
  await prisma.conversation.update({
    where: { id },
    data: {
      ...assumir,
      ...(proximoStatus !== conversa.status ? { status: proximoStatus } : {}),
      ultimaMensagemEm: mensagem.criadoEm,
    },
  });
  if (!conversa.agenteId) {
    await marcarAtendenteInicial(id, solicitante.sub);
    await registrarAceiteFluxo(id);
  }

  const atualizada = await publicar(id, { filaAnteriorId: conversa.filaId });
  if (!ecoReconciliado) {
    notificarMensagem(
      { conversaId: id, mensagem: toMensagem(mensagem) },
      {
        conversaId: id,
        filaId: atualizada.fila?.id,
        agenteId: atualizada.agente?.id,
        // Nota interna nao pode chegar na sala da conversa: e la que o visitante
        // do Webchat escuta.
        incluirSalaDaConversa: !interno,
      },
    );
  }

  // Nota interna nao entra em contexto de IA (ver acima) — so agenda quando
  // a mensagem realmente saiu pro cliente.
  if (!interno) {
    void entregarParaIa(mensagem, { ...conversa, agenteId: conversa.agenteId ?? solicitante.sub });
  }

  return { mensagem: toMensagem(mensagem), conversa: atualizada };
}

/**
 * Anexo enviado pelo agente.
 *
 * Fala com o canal a partir do buffer e so depois grava: se a Meta recusar, nao
 * fica nem mensagem fantasma no historico nem arquivo orfao no disco.
 */
export async function enviarArquivo(
  solicitante: Solicitante,
  id: string,
  arquivo: { buffer: Buffer; nome: string; tipo: string },
  legenda?: string,
  interno = false,
) {
  const conversa = await carregarOuFalhar(id);
  if (conversa.status === 'FINALIZADO') throw badRequest('Conversa finalizada — não aceita novas mensagens');
  if (!interno) await exigirJanelaWhatsAppAberta(conversa);

  const envio =
    !interno && exigeEnvioExterno(conversa.canal)
      ? await enviarArquivoParaCanal(conversa.canal, conversa.enderecoExterno, { ...arquivo, legenda }, conversa.canalConfigId)
      : { idExterno: null };

  const salvo = await salvar(arquivo);
  const assumir = conversa.agenteId ? {} : { agenteId: solicitante.sub, atribuidoEm: new Date() };

  const { mensagem, ecoReconciliado } = await criarMensagemDoAgente(solicitante, envio.idExterno, interno, {
    conversaId: id,
    autor: 'AGENTE',
    autorId: solicitante.sub,
    conteudo: legenda?.trim() || salvo.nome,
    tipoAnexo: tipoAnexoDe(salvo.tipo),
    anexoUrl: salvo.url,
    idExterno: envio.idExterno,
    interno,
  });

  // So escreve a chave quando o status de fato muda -- uma nota interna cujo
  // calculo deu 'sem mudanca' nao deve regravar o valor lido antes do envio,
  // que pode ja estar desatualizado (achado da revisao final).
  const proximoStatus = aoFalarComCliente(conversa.status, interno);
  await prisma.conversation.update({
    where: { id },
    data: {
      ...assumir,
      ...(proximoStatus !== conversa.status ? { status: proximoStatus } : {}),
      ultimaMensagemEm: mensagem.criadoEm,
    },
  });
  if (!conversa.agenteId) {
    await marcarAtendenteInicial(id, solicitante.sub);
    await registrarAceiteFluxo(id);
  }

  const atualizada = await publicar(id, { filaAnteriorId: conversa.filaId });
  if (!ecoReconciliado) {
    notificarMensagem(
      { conversaId: id, mensagem: toMensagem(mensagem) },
      {
        conversaId: id,
        filaId: atualizada.fila?.id,
        agenteId: atualizada.agente?.id,
        incluirSalaDaConversa: !interno,
      },
    );
  }

  return { mensagem: toMensagem(mensagem), conversa: atualizada };
}

/** MIME -> classificacao do anexo usada no painel. */
function tipoAnexoDe(mime: string): AttachmentType {
  const grupo = mime.split('/')[0];
  if (grupo === 'image') return 'IMAGEM';
  if (grupo === 'audio') return 'AUDIO';
  if (grupo === 'video') return 'VIDEO';
  return 'ARQUIVO';
}

export async function transferirConversa(solicitante: Solicitante, id: string, input: TransferirInput) {
  const conversa = await carregarOuFalhar(id);
  if (conversa.status === 'FINALIZADO') throw badRequest('Conversa já finalizada');

  const sufixo = input.motivo ? ` Motivo: ${input.motivo}` : '';

  if (input.agenteId) {
    const destino = await prisma.user.findUnique({ where: { id: input.agenteId } });
    if (!destino) throw notFound('Agente de destino não encontrado');
    if (!destino.ativo) throw badRequest('Agente de destino esta desativado');
    if (destino.perfil === 'ADMIN') throw badRequest('Administradores não recebem atendimento');
    if (destino.id === conversa.agenteId) throw badRequest('A conversa já está com este agente');

    await prisma.conversation.update({
      where: { id },
      // Transferencia direta muda a caixa de responsabilidade para a pessoa;
      // limpar a fila de origem impede que notificacoes continuem indo para a
      // equipe anterior. A pessoa de destino acompanha por agenteId.
      data: { filaId: null, agenteId: destino.id, status: 'ATRIBUIDO', atribuidoEm: new Date() },
    });
    await registrarAceiteFluxo(id);
    await registrarEventoSistema(id, `${solicitante.nome} transferiu o atendimento para ${destino.nome}.${sufixo}`, 'TRANSFERENCIA');
    await marcarAtendenteInicial(id, destino.id);
  } else {
    const fila = await prisma.queue.findUnique({ where: { id: input.filaId! } });
    if (!fila) throw notFound('Fila de destino não encontrada');
    if (!fila.ativa) throw badRequest('Fila de destino está inativa');

    await prisma.conversation.update({
      where: { id },
      data: { filaId: fila.id, agenteId: null, status: 'EM_ESPERA', atribuidoEm: null },
    });
    await registrarEventoSistema(id, `${solicitante.nome} transferiu o atendimento para a equipe ${fila.nome}.${sufixo}`, 'TRANSFERENCIA');
  }

  return publicar(id, { agenteAnteriorId: conversa.agenteId, filaAnteriorId: conversa.filaId });
}

/**
 * Envio MANUAL do convite de pesquisa numa conversa de WhatsApp ja encerrada.
 * No WhatsApp a plataforma nunca envia pesquisa sozinha: mensagem automatica
 * em massa e o que derruba linha. So vale se a linha liberou (`pesquisaHabilitada`).
 */
export async function enviarPesquisaManual(solicitante: Solicitante, id: string) {
  void solicitante;
  const conversa = await carregarOuFalhar(id);
  if (conversa.canal !== 'WHATSAPP') throw badRequest('O envio manual de pesquisa vale só para conversas de WhatsApp');
  if (!conversa.canalConfig?.pesquisaHabilitada) throw badRequest('Esta linha não está com a pesquisa liberada');
  if (conversa.status !== 'FINALIZADO') throw badRequest('Finalize o atendimento antes de enviar a pesquisa');

  const existente = await prisma.survey.findUnique({ where: { conversaId: id } });
  if (existente?.entregueEm) throw badRequest('A pesquisa já foi enviada para este cliente');

  await criarPesquisa(id);
  const convite = await entregarPesquisa(id, { anotarFalha: true });
  if (!convite.entregue) throw badRequest(`Pesquisa não enviada: ${convite.motivo ?? 'falha no canal'}`);
  return publicar(id, { agenteAnteriorId: conversa.agenteId, filaAnteriorId: conversa.filaId });
}

export async function finalizarConversa(solicitante: Solicitante, id: string) {
  const conversa = await carregarOuFalhar(id);
  if (conversa.status === 'FINALIZADO') throw badRequest('Conversa já finalizada');

  await prisma.conversation.update({
    where: { id },
    data: { status: 'FINALIZADO', finalizadoEm: new Date() },
  });
  await registrarEventoSistema(id, `${solicitante.nome} encerrou o atendimento.`, 'ENCERRAMENTO');
  // WhatsApp: atendimento humano, sem mensagem automatica de saida (risco de
  // banimento da linha). A pesquisa, quando liberada, e enviada pelo atendente.
  if (conversa.canal === 'WHATSAPP') {
    return publicar(id, { agenteAnteriorId: conversa.agenteId, filaAnteriorId: conversa.filaId });
  }
  // Pesquisa de satisfacao pos-atendimento (Fase 3): cria e entrega o link ao
  // cliente. entregarPesquisa nao lanca — finalizar o atendimento nao pode
  // falhar porque o canal recusou o convite.
  await criarPesquisa(id);
  const convite = await entregarPesquisa(id, { anotarFalha: false });

  if (!convite.entregue) {
    // Falha que pode passar (rede, canal ainda sem configuracao) vai para a
    // fila; recusa definitiva fica registrada na hora e para ali.
    const texto = convite.permanente
      ? `Pesquisa de satisfação não enviada: ${convite.motivo}`
      : `Pesquisa de satisfação não enviada (${convite.motivo}). Nova tentativa automática em instantes.`;
    await registrarEventoSistema(id, texto);
    if (!convite.permanente) {
      await enfileirar(TIPO_CONVITE_PESQUISA, { conversaId: id }, { atrasoMs: 5_000 });
    }
  }

  return publicar(id, { agenteAnteriorId: conversa.agenteId, filaAnteriorId: conversa.filaId });
}

/** Zera o contador de nao lidas ao abrir a conversa no painel. */
export async function marcarComoLida(solicitante: Solicitante, id: string) {
  const conversa = await carregarOuFalhar(id);
  if (conversa.naoLidas === 0) return toConversaDetalhe(conversa);

  await prisma.conversation.update({ where: { id }, data: { naoLidas: 0 } });
  return publicar(id, { filaAnteriorId: conversa.filaId });
}

/**
 * Avisa quem deveria ver uma conversa RECEM-CRIADA — mesmos destinatarios de
 * `publicar` (fila, agente, quem tem a conversa aberta, supervisao), mas pelo
 * evento `conversa:nova`. Sem "anterior": conversa nova nao tira ninguem de
 * lugar nenhum, so entra numa lista.
 *
 * Espelha o que `inbound.service.ts` ja faz para conversa criada por mensagem
 * de cliente (`if (nova) notificarConversaNova(...)`) — `iniciarConversa` e o
 * outro lugar que cria `Conversation` e, ate aqui, nao avisava ninguem.
 */
async function publicarNova(id: string) {
  const detalhe = toConversaDetalhe(await carregarOuFalhar(id));

  // A sala da conversa (`conversaId` nos destinos) e a mesma que o visitante
  // do Webchat escuta — o payload nunca leva notas internas para ela nem para
  // ninguem mais: quem precisa da mensagem em si ja recebe pelo evento
  // `mensagem:nova` (`notificarMensagem`), que tem essa mesma garantia.
  notificarConversaNova(semNotasInternas(detalhe), {
    conversaId: id,
    filaId: detalhe.fila?.id,
    agenteId: detalhe.agente?.id,
  });

  return detalhe;
}

/**
 * Recarrega a conversa e avisa os interessados — incluindo a fila e o agente
 * ANTERIORES, que precisam remover o item das listas deles.
 */
async function publicar(
  id: string,
  anterior: { agenteAnteriorId?: string | null; filaAnteriorId?: string | null },
) {
  const detalhe = toConversaDetalhe(await carregarOuFalhar(id));

  // Mesmo cuidado de `publicarNova`: a sala da conversa e compartilhada com o
  // visitante do Webchat, entao o payload nunca leva notas internas.
  const semNotas = semNotasInternas(detalhe);
  // Fila ANTERIOR: so o id, para a linha sair da lista dela (R-01). Antes ela recebia o detalhe
  // inteiro (contato e ultima mensagem). Vai primeiro: quem tambem recebe o evento completo
  // abaixo (ex.: novo responsavel vinculado as duas filas) o mantem na lista.
  if (anterior.filaAnteriorId && anterior.filaAnteriorId !== detalhe.fila?.id) {
    notificarSaiuDaFila(id, anterior.filaAnteriorId);
  }
  notificarConversaAtualizada(semNotas, {
    conversaId: id,
    filaId: detalhe.fila?.id,
    agenteId: detalhe.agente?.id,
    agenteAnteriorId: anterior.agenteAnteriorId,
  });

  return detalhe;
}

/** Perfis que recebem atendimento por transferencia. ADMIN fica de fora (regra de `transferirConversa`). */
export const PERFIS_QUE_ATENDEM: Role[] = ['SUPERVISOR', 'GESTOR', 'COMERCIAL', 'SUPORTE'];

/**
 * Para onde qualquer atendente pode transferir: pessoas e equipes (filas).
 *
 * Antes a tela pedia `/usuarios?perfil=AGENTE`, rota so de ADMIN/SUPERVISOR e
 * perfil que a operacao nao usa — em producao a lista vinha vazia.
 */
export async function listarDestinosTransferencia() {
  const [usuarios, filas] = await Promise.all([
    prisma.user.findMany({
      where: { ativo: true, perfil: { in: PERFIS_QUE_ATENDEM } },
      select: { id: true, nome: true, perfil: true, status: true },
      orderBy: { nome: 'asc' },
    }),
    prisma.queue.findMany({ where: { ativa: true }, select: { id: true, nome: true }, orderBy: { nome: 'asc' } }),
  ]);
  return { usuarios, filas };
}
