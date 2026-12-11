/**
 * Vínculo operacional (parceiro × operação): criar, obter, mover entre etapas,
 * editar campos, notas e vendedores do PDV.
 *
 * As regras são puras (`tim.ts`, `starlink.ts`, `movimento.ts`, `auditoria.ts`);
 * aqui só a leitura, a gravação numa transação (com a auditoria campo a campo)
 * e os efeitos depois dela (liberação automática da venda TIM, início do ciclo).
 *
 * Vínculo de outra operação ou fora da carteira responde 404 — não revela que existe.
 */
import { randomUUID } from 'node:crypto';
import {
  Prisma,
  type ClasseMotivo,
  type MotivoPerdaStarlink,
  type NivelOperacao,
  type Operacao,
  type Role,
  type StatusVendedor,
  type TipoHistoricoEsteira,
} from '@prisma/client';
import { env } from '../../env';
import { prisma, type ClienteDeEscrita } from '../../lib/prisma';
import { AppError, badRequest, conflict, notFound } from '../../lib/errors';
import { colidiuNoVinculoDeCredenciamento } from '../../lib/erros-prisma';
import { exigirUsuarioDaOrganizacao, filtroDe, politicaContas, politicaContatos, politicaCredenciamentos } from '../../lib/politicas';
import { organizacaoAtual, usuarioAtual, usuarioAtualOuNulo } from '../../lib/tenant';
import { apenasVisivel } from '../../lib/visibilidade';
import { ufDoTelefone } from '../../lib/ddd';
import { numeroNormalizado } from '../channels/whatsapp.modo';
import { estagioIniciaCiclo } from '../crm/cicloParceiro';
import { camposDeFichaNovaStarlink } from './fichaNovaStarlink';
import { liberarCodigoRevDoSite, proximoCodigoRev } from './codigoRev';
import { responsavelDoTerritorio } from '../campo/prospeccao/territorio';
import { dataDoDia, diaCivil, diaDaData, maiorData, validarContato } from './followup';
import { iniciarCiclos } from '../crm/cicloParceiro.service';
import { diasDesde } from '../crm/esteira';
import { camposStarlinkDe, chaveDoVinculo } from './etapaDoVinculo';
import { acessoDoUsuarioAtual, filtroOperacoesPermitidas } from './acesso';
import { valoresDaLinha, type VinculoLinha } from './colunas';
import {
  CAMPO_JUSTIFICATIVA,
  diferencas,
  diferencasDoVendedor,
  mesclarVendedor,
  valorAuditavel,
  type DadosVendedor,
  type Diferenca,
} from './auditoria';
import { ETAPAS, MOTIVOS_PERDA, chaveConhecida, etapa, type ChaveEtapa, type ChaveStarlink, type ChaveTim } from './catalogo';
import type { CadastroEmpresaInput, CriarVinculoInput, FilialContaInput } from './esteiras.schemas';
import {
  MOTIVO_ESPELHO,
  camposEspelhadosNaEdicao,
  enderecoDoEspelho,
  espelhoAtivo,
  MOTIVO_IMPORTACAO,
  planejarEspelho,
  planejarPlanilha,
  semDonosDaPlanilha,
  MOTIVO_PLANILHA_DEP,
  type ContatoDaPlataforma,
  planejarImportacao,
  type EntradaDoEspelho,
  type EntradaDeImportacao,
  type PlanoDeImportacao,
  type PontoDePartida,
} from './importacao';
import {
  avisosDoVinculo,
  destinosStarlink,
  destinosTim,
  errosDeMovimento,
  estaParado,
  etiquetasDoVinculo,
  mudancaDeSituacao,
  patchStarlinkParaMovimento,
  semIndefinidos,
  situacaoDaEtapa,
  tipoDoHistorico,
  type Aviso,
  type Destinos,
  type ErroDeMovimento,
  type Situacao,
} from './movimento';
import {
  CAMPOS_STARLINK_VAZIO,
  CANAIS_SITE,
  aplicarTravas,
  avaliarMudancaStarlink,
  derivarEtapaStarlink,
  perdaSemMotivo,
  trocaDeOrigemRecusada,
  type CamposStarlink,
} from './starlink';
import {
  CAMPOS_TIM_VAZIO,
  avaliarMovimentoTim,
  camposBloqueadosTim,
  deveLiberarVenda,
  efeitosDeEntradaTim,
  liberaVendaNaEdicao,
  pendenciasDeCamposTim,
  prontoDesfeito,
  prontoTim,
  type CamposTim,
} from './tim';
import { vinculoAntesDeCriar, whereDoVinculo } from './vinculo';

export type { CriarVinculoInput } from './esteiras.schemas';
import type { ContatoInput } from './esteiras.schemas';

const JA_NA_ESTEIRA = 'Este parceiro já está nesta esteira';

const estagioSelect = { id: true, nome: true, chave: true, tipoEtapa: true, diasParado: true, ativa: true } satisfies Prisma.FunnelStageSelect;

/** O que a leitura do vínculo carrega (card, linha e detalhe montam a partir disto). */
export const inclusao = {
  contato: { select: { id: true, nome: true, telefone: true, cpf: true, cidade: true, uf: true } },
  conta: { select: { id: true, nome: true, razaoSocial: true, cnpj: true, nomeFantasia: true, inscricaoEstadual: true, telefone: true, email: true, site: true, logradouro: true, numero: true, complemento: true, bairro: true, cep: true, cidade: true, uf: true, latitude: true, longitude: true } },
  estagio: { select: estagioSelect },
  estagioAntesDaSaida: { select: { chave: true } },
  responsavel: { select: { id: true, nome: true } },
  funil: { select: { id: true, estagios: { select: estagioSelect, orderBy: { ordem: 'asc' } } } },
  tim: true,
  starlink: true,
} satisfies Prisma.CredenciamentoInclude;

export type VinculoDb = Prisma.CredenciamentoGetPayload<{ include: typeof inclusao }>;
type EstagioDb = VinculoDb['estagio'];

export type VinculoResumo = {
  id: string;
  operacao: Operacao;
  parceiro: {
    contatoId: string;
    contaId: string | null;
    nome: string;
    cnpj: string | null;
    cpf: string | null;
    telefone: string | null;
    cidade: string | null;
    uf: string | null;
    nomeFantasia?: string | null;
    inscricaoEstadual?: string | null;
    email?: string | null;
    site?: string | null;
    logradouro?: string | null;
    numero?: string | null;
    complemento?: string | null;
    bairro?: string | null;
    cep?: string | null;
    latitude?: number | null;
    longitude?: number | null;
  };
  responsavel: { id: string; nome: string } | null;
  etapa: { chave: ChaveEtapa | null; nome: string; tipo: EstagioDb['tipoEtapa']; diasParado: number | null };
  diasNaEtapa: number;
  parado: boolean;
  ultimaInteracaoEm: Date;
  /** Follow-up: próximo passo combinado, quando (dia civil `YYYY-MM-DD`) e o último contato. */
  proximaAcao: string | null;
  proximaAcaoEm: string | null;
  ultimoContatoEm: string | null;
  etiquetas: string[];
  /** Resultado da avaliação de mover para cada etapa ativa da operação (a atual é PROIBIDO). */
  destinos: Destinos;
};

export type VinculoDetalhe = VinculoResumo & {
  campos: CamposTim | CamposStarlink;
  /** Cartão copiado do site de prospecção com o espelho gravando: a ficha trava `estrutura.camposEspelhados`. */
  espelhado: boolean;
  vendedores?: Array<{ id: string; nome: string; cpf: string | null; telefone: string | null; status: string; criadoEm: Date; atualizadoEm: Date }>;
  notas: Array<{ id: string; texto: string; autorId: string | null; criadoEm: Date }>;
  contatos: Array<{ id: string; tipo: string; data: string; resumo: string; proximaAcao: string | null; proximaAcaoEm: string | null; autorId: string | null; responsavelId: string | null; criadoEm: Date }>;
  historico: Array<{
    id: string;
    tipo: TipoHistoricoEsteira;
    de: { id: string; nome: string; chave: string | null } | null;
    para: { id: string; nome: string; chave: string | null };
    motivo: string | null;
    observacao: string | null;
    usuario: { id: string; nome: string } | null;
    segundosNoEstagio: number | null;
    criadoEm: Date;
  }>;
  auditoria: Array<{ id: string; campo: string; de: unknown; para: unknown; usuarioId: string | null; criadoEm: Date }>;
  situacao: Situacao;
  motivoSituacao: string | null;
  classeMotivo: ClasseMotivo | null;
  situacaoDesde: Date | null;
  observacoes: string | null;
  criadoEm: Date;
  prontoTim?: boolean;
  avisos: Aviso[];
};

// ---------------------------------------------------------------------------
// Leitura
// ---------------------------------------------------------------------------

const camposTim = (v: VinculoDb): CamposTim => {
  if (!v.tim) return CAMPOS_TIM_VAZIO;
  const { credenciamentoId: _id, ...campos } = v.tim;
  return campos;
};
const camposStarlink = (v: VinculoDb): CamposStarlink => camposStarlinkDe(v.starlink);
const camposDoVinculo = (v: VinculoDb): CamposTim | CamposStarlink => (v.operacao === 'TIM' ? camposTim(v) : camposStarlink(v));

/** Chave da etapa atual: a mesma regra dos indicadores (`etapaDoVinculo.ts`). */
const chaveAtual = (v: VinculoDb): ChaveEtapa | null => chaveDoVinculo(v);

const estagioDaChave = (v: VinculoDb, chave: ChaveEtapa) => v.funil.estagios.find((e) => e.chave === chave) ?? null;

function destinosDoVinculo(v: VinculoDb, chave: ChaveEtapa | null, agora: Date): Destinos {
  if (!chave) return {};
  const calculados =
    v.operacao === 'TIM'
      ? destinosTim(chave as ChaveTim, camposTim(v), {
          perfil: usuarioAtual().perfil as Role,
          agora,
          antesDaSaida: chaveConhecida(v.estagioAntesDaSaida?.chave) ? (v.estagioAntesDaSaida!.chave as ChaveTim) : null,
        })
      : destinosStarlink(camposStarlink(v), agora);
  // Só as colunas que existem e estão ativas no funil da organização.
  const ativas = new Set(v.funil.estagios.filter((e) => e.ativa && e.chave).map((e) => e.chave));
  return Object.fromEntries(Object.entries(calculados).filter(([c]) => ativas.has(c))) as Destinos;
}

/** Card sem os destinos (a Lista não os usa: avaliar cada destino é o custo do card). */
function montarBase(v: VinculoDb, agora: Date): Omit<VinculoResumo, 'destinos'> {
  const chave = chaveAtual(v);
  const estagio = (chave && estagioDaChave(v, chave)) || v.estagio;
  const diasNaEtapa = diasDesde(v.estagioDesde, agora.getTime());
  const tipo = chave ? etapa(chave).tipo : estagio.tipoEtapa;
  return {
    id: v.id,
    operacao: v.operacao,
    parceiro: {
      contatoId: v.contatoId,
      contaId: v.contaId,
      nome: v.conta?.nome ?? v.contato.nome,
      cnpj: v.conta?.cnpj ?? null,
      cpf: v.contato.cpf,
      telefone: v.contato.telefone,
      cidade: v.contato.cidade ?? v.conta?.cidade ?? null,
      uf: v.contato.uf ?? v.conta?.uf ?? null,
      nomeFantasia: v.conta?.nomeFantasia ?? null,
      inscricaoEstadual: v.conta?.inscricaoEstadual ?? null,
      email: v.conta?.email ?? null,
      site: v.conta?.site ?? null,
      logradouro: v.conta?.logradouro ?? null,
      numero: v.conta?.numero ?? null,
      complemento: v.conta?.complemento ?? null,
      bairro: v.conta?.bairro ?? null,
      cep: v.conta?.cep ?? null,
      latitude: v.conta?.latitude ?? null,
      longitude: v.conta?.longitude ?? null,
    },
    responsavel: v.responsavel,
    etapa: { chave, nome: estagio.nome, tipo, diasParado: estagio.diasParado },
    diasNaEtapa,
    parado: estaParado(diasNaEtapa, estagio.diasParado, tipo),
    ultimaInteracaoEm: v.ultimaInteracaoEm,
    proximaAcao: v.proximaAcao,
    proximaAcaoEm: diaDaData(v.proximaAcaoEm),
    ultimoContatoEm: diaDaData(v.ultimoContatoEm),
    etiquetas: etiquetasDoVinculo(v.operacao, camposDoVinculo(v)),
  };
}

/** Card do vínculo (Kanban, resposta das escritas): o básico mais os destinos permitidos. */
export function montarResumo(v: VinculoDb, agora = new Date()): VinculoResumo {
  const base = montarBase(v, agora);
  return { ...base, destinos: destinosDoVinculo(v, base.etapa.chave, agora) };
}

/**
 * Linha da Lista: o card sem destinos mais o valor de cada coluna da operação.
 * `colunas` limita o cálculo a essas chaves (a Agenda só usa algumas).
 */
export function montarLinha(v: VinculoDb, agora = new Date(), colunas?: readonly string[]): VinculoLinha {
  const base = montarBase(v, agora);
  const valores = valoresDaLinha(
    {
      ...base,
      situacao: situacaoDaEtapa(base.etapa.tipo, base.etapa.chave),
      criadoEm: v.criadoEm,
      observacoes: v.observacoes,
      campos: camposDoVinculo(v),
    },
    colunas,
  );
  return { ...base, valores };
}

async function montarDetalhe(v: VinculoDb): Promise<VinculoDetalhe> {
  const resumo = montarResumo(v);
  const [historico, notas, contatos, auditoria, vendedores, espelhado] = await Promise.all([
    prisma.credenciamentoHistorico.findMany({
      where: { credenciamentoId: v.id },
      include: {
        deEstagio: { select: { id: true, nome: true, chave: true } },
        paraEstagio: { select: { id: true, nome: true, chave: true } },
        usuario: { select: { id: true, nome: true } },
      },
      orderBy: { criadoEm: 'desc' },
    }),
    prisma.credenciamentoNota.findMany({ where: { credenciamentoId: v.id }, orderBy: { criadoEm: 'desc' } }),
    prisma.credenciamentoContato.findMany({ where: { credenciamentoId: v.id }, orderBy: [{ data: 'desc' }, { criadoEm: 'desc' }] }),
    prisma.credenciamentoAuditoria.findMany({ where: { credenciamentoId: v.id }, orderBy: { criadoEm: 'desc' } }),
    v.operacao === 'TIM'
      ? prisma.pdvVendedor.findMany({ where: { credenciamentoId: v.id }, orderBy: { criadoEm: 'asc' } })
      : Promise.resolve(null),
    vinculoEspelhado(v.operacao, v.id),
  ]);

  const chave = resumo.etapa.chave;
  const campos = camposDoVinculo(v);
  const avisos: Aviso[] = !chave
    ? []
    : v.operacao === 'TIM'
      ? avisosDoVinculo({ operacao: 'TIM', chave: chave as ChaveTim, campos: campos as CamposTim })
      : avisosDoVinculo({ operacao: 'STARLINK', chave: chave as ChaveStarlink, campos: campos as CamposStarlink });

  return {
    ...resumo,
    campos,
    espelhado,
    ...(vendedores
      ? {
          vendedores: vendedores.map((p) => ({
            id: p.id,
            nome: p.nome,
            cpf: p.cpf,
            telefone: p.telefone,
            status: p.status,
            criadoEm: p.criadoEm,
            atualizadoEm: p.atualizadoEm,
          })),
        }
      : {}),
    notas: notas.map((n) => ({ id: n.id, texto: n.texto, autorId: n.autorId, criadoEm: n.criadoEm })),
    contatos: contatos.map((c) => ({
      id: c.id,
      tipo: c.tipo,
      data: diaDaData(c.data)!,
      resumo: c.resumo,
      proximaAcao: c.proximaAcao,
      proximaAcaoEm: diaDaData(c.proximaAcaoEm),
      autorId: c.autorId,
      responsavelId: c.responsavelId,
      criadoEm: c.criadoEm,
    })),
    historico: historico.map((h) => ({
      id: h.id,
      tipo: h.tipo,
      de: h.deEstagio,
      para: h.paraEstagio,
      motivo: h.motivo,
      observacao: h.observacao,
      usuario: h.usuario,
      segundosNoEstagio: h.segundosNoEstagio,
      criadoEm: h.criadoEm,
    })),
    auditoria: auditoria.map((a) => ({ id: a.id, campo: a.campo, de: a.de, para: a.para, usuarioId: a.usuarioId, criadoEm: a.criadoEm })),
    situacao: situacaoDaEtapa(resumo.etapa.tipo, chave),
    motivoSituacao: v.motivoSituacao,
    classeMotivo: v.classeMotivo,
    situacaoDesde: v.situacaoDesde,
    observacoes: v.observacoes,
    criadoEm: v.criadoEm,
    ...(v.operacao === 'TIM' ? { prontoTim: prontoTim(campos as CamposTim) } : {}),
    avisos,
  };
}

/**
 * Vínculo da operação dentro da carteira do usuário; 404 se de outra operação,
 * fora dela ou arquivado (duplicata da migração — movê-lo criaria um segundo card vivo).
 */
/**
 * Cartão copiado do site de prospecção, com o espelho gravando nesta
 * organização (`espelhoAtivo`): o dado vem de lá e a edição aqui seria
 * desfeita na próxima rodada.
 */
export async function cartaoEspelhado(credenciamentoId: string): Promise<boolean> {
  if (!espelhoAtivo(env, organizacaoAtual())) return false;
  return (await prisma.espelhoVinculo.count({ where: { credenciamentoId } })) > 0;
}

/** `cartaoEspelhado` para o detalhe: a TIM nunca é espelhada (nem consulta o banco). */
export async function vinculoEspelhado(operacao: Operacao, credenciamentoId: string): Promise<boolean> {
  return operacao === 'STARLINK' ? cartaoEspelhado(credenciamentoId) : false;
}

async function exigirForaDoEspelho(credenciamentoId: string, campos: string[]): Promise<void> {
  if (!campos.length || !(await cartaoEspelhado(credenciamentoId))) return;
  throw new AppError(409, 'CAMPO_ESPELHADO', 'Este dado vem do site de prospecção: altere lá, a plataforma copia em até 30 minutos.', { campos });
}

async function carregarVisivel(operacao: Operacao, id: string): Promise<VinculoDb> {
  const v = await prisma.credenciamento.findFirst({
    where: { AND: [apenasVisivel(id, await filtroDe(politicaCredenciamentos)), { operacao, arquivadoEm: null }] },
    include: inclusao,
  });
  if (!v) {
    // Starlink: o Campo mostra a base inteira (como no site), mas a ficha é da carteira.
    // Quem clica num parceiro de outro consultor fica sabendo de quem é, em vez de "não encontrado".
    if (operacao === 'STARLINK') {
      const deOutro = await prisma.credenciamento.findFirst({
        where: { AND: [{ id, operacao, arquivadoEm: null }, await filtroOperacoesPermitidas()] },
        select: { responsavel: { select: { nome: true } } },
      });
      if (deOutro) {
        const dono = deOutro.responsavel?.nome;
        throw new AppError(403, 'FORA_DA_CARTEIRA', dono ? `Este parceiro é da carteira de ${dono}.` : 'Este parceiro está sem responsável: peça à gestão para distribuir.');
      }
    }
    throw notFound('Vínculo não encontrado');
  }
  return v;
}

/** Releitura depois de gravar: a visibilidade já foi conferida antes da escrita. */
async function recarregar(id: string): Promise<VinculoDb> {
  return prisma.credenciamento.findUniqueOrThrow({ where: { id }, include: inclusao });
}

export async function obterVinculo(operacao: Operacao, id: string): Promise<VinculoDetalhe> {
  return montarDetalhe(await carregarVisivel(operacao, id));
}

// ---------------------------------------------------------------------------
// Criação
// ---------------------------------------------------------------------------

/** Funil ESTEIRA ativo da operação com as etapas (a sincronização de estrutura cria). */
export async function funilDaOperacao(operacao: Operacao) {
  const funil = await prisma.funnel.findFirst({
    where: { tipo: 'ESTEIRA', operacao, ativo: true },
    orderBy: { criadoEm: 'asc' },
    include: { estagios: { select: estagioSelect, orderBy: { ordem: 'asc' } } },
  });
  if (!funil) throw badRequest('Esta esteira não está configurada nesta organização');
  return funil;
}

type ContatoParceiro = { id: string; contaId: string | null; responsavelId: string | null };
const contatoSelect = { id: true, contaId: true, responsavelId: true } satisfies Prisma.ContactSelect;

/**
 * Parceiro do vínculo, sem gravar nada: o que já existe e o que falta criar.
 * A criação fica para a transação do vínculo, depois da checagem de unicidade —
 * senão um 409 deixaria conta/contato órfãos para trás.
 */
type PlanoParceiro = {
  /** Contato existente; nulo quando será criado (`novoContato`). */
  contato: ContatoParceiro | null;
  /** Conta existente que identifica o parceiro; nula sem conta ou quando será criada (`novaConta`). */
  contaId: string | null;
  novaConta: { nome: string; cnpj: string; cidade: string | null; uf: string | null } | null;
  novoContato: {
    nome: string;
    telefone: string | null;
    cpf: string | null;
    email: string | null;
    cidade: string | null;
    uf: string | null;
    canalOrigem: 'PROSPECCAO_ATIVA';
  } | null;
};

/** Conta visível pelo CNPJ; CNPJ de conta fora da carteira é recusado; nula se não existe. */
async function acharConta(cnpj: string): Promise<string | null> {
  const visivel = await prisma.account.findFirst({
    where: { AND: [await filtroDe(politicaContas), { cnpj }] },
    select: { id: true },
  });
  if (visivel) return visivel.id;
  if (await prisma.account.findFirst({ where: { cnpj }, select: { id: true } })) {
    throw badRequest('Já existe uma empresa com este CNPJ fora da sua carteira');
  }
  return null;
}

/** Contato visível por CPF, senão por telefone, senão (com conta) o primeiro da conta. */
async function acharContato(input: CriarVinculoInput, contaId: string | null): Promise<ContatoParceiro | null> {
  const visivel = await filtroDe(politicaContatos);
  const buscar = (where: Prisma.ContactWhereInput) =>
    prisma.contact.findFirst({ where: { AND: [visivel, { excluidoEm: null }, where] }, select: contatoSelect, orderBy: { criadoEm: 'asc' } });

  if (input.cpf) {
    const porCpf = await buscar({ cpf: input.cpf });
    if (porCpf) return porCpf;
  }
  if (input.telefone) {
    const normalizado = numeroNormalizado(input.telefone);
    const porTelefone = await buscar(normalizado ? { telefoneNormalizado: normalizado } : { telefone: input.telefone });
    if (porTelefone) return porTelefone;
  }
  if (contaId && !input.cpf && !input.telefone) return buscar({ contaId });
  return null;
}

/**
 * Parceiro do vínculo: o contato informado, ou achado pelos dados; o que não
 * existe vira plano de criação. A conta (CNPJ) identifica o parceiro (spec 4.2).
 */
async function planejarParceiro(input: CriarVinculoInput, reaproveitarContato = true): Promise<PlanoParceiro> {
  if (input.contaId) {
    const conta = await prisma.account.findFirst({
      where: apenasVisivel(input.contaId, await filtroDe(politicaContas)),
      select: { id: true },
    });
    if (!conta) throw notFound('Conta não encontrada');
  }

  if (input.contatoId) {
    const contato = await prisma.contact.findFirst({
      where: { AND: [apenasVisivel(input.contatoId, await filtroDe(politicaContatos)), { excluidoEm: null }] },
      select: contatoSelect,
    });
    if (!contato) throw notFound('Contato não encontrado');
    return { contato, contaId: input.contaId ?? contato.contaId ?? null, novaConta: null, novoContato: null };
  }

  const nome = (input.nome ?? input.empresa)!;
  let contaId = input.contaId ?? null;
  let novaConta: PlanoParceiro['novaConta'] = null;
  if (!contaId && input.cnpj) {
    contaId = await acharConta(input.cnpj);
    if (!contaId) novaConta = { nome: input.empresa ?? nome, cnpj: input.cnpj, cidade: input.cidade ?? null, uf: input.uf ?? null };
  }

  const existente = reaproveitarContato ? await acharContato(input, contaId) : null;
  if (existente) {
    // Conta nova (CNPJ inédito) identifica o parceiro; senão a conta achada, ou a do contato.
    return { contato: existente, contaId: novaConta ? null : (contaId ?? existente.contaId ?? null), novaConta, novoContato: null };
  }

  return {
    contato: null,
    contaId,
    novaConta,
    novoContato: {
      nome: input.nome ?? nome,
      telefone: input.telefone ?? null,
      cpf: input.cpf ?? null,
      email: input.email ?? null,
      cidade: input.cidade ?? null,
      uf: input.uf ?? ufDoTelefone(input.telefone),
      canalOrigem: 'PROSPECCAO_ATIVA',
    },
  };
}

type FunilDaOperacao = Awaited<ReturnType<typeof funilDaOperacao>>;

/** Etapa inicial da operação no funil da organização. */
function etapaInicial(operacao: Operacao, funil: FunilDaOperacao) {
  const primeira = funil.estagios.find((e) => e.chave === ETAPAS[operacao][0]!.chave);
  if (!primeira) throw badRequest('A esteira não tem a etapa inicial configurada');
  return primeira;
}

/**
 * Um vínculo não arquivado por parceiro por operação (critério dos índices
 * parciais), conferido ANTES de criar conta ou contato.
 */
async function conferirSemVinculo(operacao: Operacao, plano: PlanoParceiro) {
  const conferir = vinculoAntesDeCriar(operacao, {
    contaId: plano.contaId,
    contaNova: plano.novaConta != null,
    contatoId: plano.contato?.id ?? null,
  });
  if (conferir) {
    const aberto = await prisma.credenciamento.findFirst({ where: whereDoVinculo(conferir), select: { id: true } });
    if (aberto) throw conflict(JA_NA_ESTEIRA);
  }
}

/** Como o vínculo nasce: manual (Novo parceiro) ou pela importação da planilha. */
type OpcoesDeCriacao = {
  tipoHistorico: TipoHistoricoEsteira;
  origemTim: 'MANUAL' | 'PLANILHA';
  /** Grava mais coisas no vínculo recém-criado, na MESMA transação (importação: campos e etapa). */
  depoisDeCriar?: (tx: ClienteDeEscrita, id: string) => Promise<void>;
  /** Starlink criado à mão (Novo parceiro, Prospecção): nasce como a ficha nova do site. */
  fichaNova?: boolean;
};

export async function criarVinculo(operacao: Operacao, input: CriarVinculoInput): Promise<VinculoDetalhe> {
  await exigirUsuarioDaOrganizacao(input.responsavelId);
  const funil = await funilDaOperacao(operacao);
  const primeira = etapaInicial(operacao, funil);
  const plano = await planejarParceiro(input);
  await conferirSemVinculo(operacao, plano);
  const id = await criarComPlano(operacao, funil.id, primeira.id, plano, input, { tipoHistorico: 'MOVIMENTO', origemTim: 'MANUAL', fichaNova: true });
  return montarDetalhe(await recarregar(id));
}

/** Cria conta/contato que faltam e o vínculo na etapa inicial, numa transação. Devolve o id. */
async function criarComPlano(
  operacao: Operacao,
  funilId: string,
  primeiraId: string,
  plano: PlanoParceiro,
  input: CriarVinculoInput,
  opcoes: OpcoesDeCriacao,
): Promise<string> {
  const agora = new Date();
  // A consulta acima não fecha a corrida; o índice fecha, e a colisão vira a mesma resposta.
  // Conta e contato novos nascem na mesma transação do vínculo: nada fica órfão.
  return prisma
    .$transaction(async (tx) => {
      const contaId = plano.novaConta
        ? (await tx.account.create({ data: plano.novaConta, select: { id: true } })).id
        : plano.contaId;
      const contato =
        plano.contato ?? (await tx.contact.create({ data: { ...plano.novoContato!, contaId }, select: contatoSelect }));

      let codigoRev: string | undefined;
      if (operacao === 'STARLINK' && opcoes.fichaNova) {
        codigoRev = await proximoCodigoRev(tx);
      }
      let responsavelId = input.responsavelId ?? contato.responsavelId;
      if (!responsavelId && operacao === 'STARLINK' && opcoes.fichaNova) {
        const regiao = camposDeFichaNovaStarlink({ cidade: input.cidade, uf: input.uf }, agora).microrregiao;
        const nome = responsavelDoTerritorio(input.uf, regiao);
        if (nome) responsavelId = (await tx.user.findFirst({ where: { nome: { equals: nome, mode: 'insensitive' }, ativo: true }, select: { id: true } }))?.id ?? null;
      }

      const criado = await tx.credenciamento.create({
        data: {
          contatoId: contato.id,
          contaId,
          funilId,
          estagioId: primeiraId,
          operacao,
          responsavelId,
          observacoes: input.observacoes ?? null,
          estagioDesde: agora,
          ultimaInteracaoEm: agora,
          ...(operacao === 'TIM'
            ? { tim: { create: { origem: opcoes.origemTim } } }
            : {
                starlink: {
                  create: {
                    tipoCaptacao: input.tipoCaptacao ?? null,
                    ...(opcoes.fichaNova
                      ? camposDeFichaNovaStarlink({ cidade: input.cidade, uf: input.uf }, agora, codigoRev, input.origemLead)
                      : { origemLead: input.origemLead ?? null }),
                  },
                },
              }),
          historico: {
            create: { paraEstagioId: primeiraId, operacao, tipo: opcoes.tipoHistorico, usuarioId: usuarioAtualOuNulo()?.id ?? null },
          },
        },
        select: { id: true },
      });
      // Associação de operação do cadastro central (continua servindo a Campanhas).
      await tx.contactOperation.upsert({
        where: { contatoId_operacao: { contatoId: contato.id, operacao } },
        create: { contatoId: contato.id, operacao },
        update: {},
      });
      if (contaId) {
        await tx.accountOperation.upsert({
          where: { contaId_operacao: { contaId, operacao } },
          create: { contaId, operacao },
          update: {},
        });
      }
      if (opcoes.depoisDeCriar) await opcoes.depoisDeCriar(tx, criado.id);
      return criado.id;
    })
    .catch((erro: unknown) => {
      if (colidiuNoVinculoDeCredenciamento(erro)) throw conflict(JA_NA_ESTEIRA);
      throw erro;
    });
}

// ---------------------------------------------------------------------------
// Gravação (movimento, edição, nota, vendedor) — um caminho só
// ---------------------------------------------------------------------------

const erroHttp = (e: ErroDeMovimento) => new AppError(e.status, e.code, e.mensagem, e.details);
const proibido = (mensagem: string) => new AppError(400, 'TRANSICAO_PROIBIDA', mensagem);

/** Mudança de etapa: grava etapa, situação e uma linha de histórico. */
type Movimento = {
  para: EstagioDb;
  tipo: TipoHistoricoEsteira;
  motivo: string | null;
  observacao: string | null;
  motivoSituacao: string | null;
  classeMotivo: ClasseMotivo | null;
};

/** Colunas comuns do vínculo editáveis (auditadas como os campos da operação). */
type ColunasDoVinculo = {
  responsavelId?: string | null;
  observacoes?: string | null;
  motivoSituacao?: string | null;
  classeMotivo?: ClasseMotivo | null;
  /** Follow-up (datas como valor de coluna `@db.Date`). */
  proximaAcao?: string | null;
  proximaAcaoEm?: Date | null;
  ultimoContatoEm?: Date | null;
};

type Gravacao = {
  usuarioId: string | null;
  /** Nulo numa alteração que não muda a etapa (sem histórico). */
  movimento: Movimento | null;
  tim?: Partial<CamposTim>;
  starlink?: Partial<CamposStarlink>;
  vinculo?: ColunasDoVinculo;
  /** Linhas de auditoria além das dos campos (vendedores do PDV). */
  auditoriaExtra?: Diferenca[];
  /** Justificativa de alteração fora da regra sem mudar a etapa: vai para a auditoria. */
  justificativa?: string | null;
};

/** Uma linha de auditoria por campo que muda (operação, vínculo e extras). */
/** Os campos de `depois` com valor diferente de `antes` (mesma comparação da auditoria). */
function soOQueMudou<T extends Record<string, unknown>>(antes: Record<string, unknown>, depois: T): Partial<T> {
  const campos = new Set(diferencas(antes, depois).map((d) => d.campo));
  return Object.fromEntries(Object.entries(depois).filter(([campo]) => campos.has(campo))) as Partial<T>;
}

function auditoriaDaGravacao(v: VinculoDb, g: Gravacao): Diferenca[] {
  const linhas = [
    ...(g.vinculo
      ? diferencas(
          {
            responsavelId: v.responsavelId,
            observacoes: v.observacoes,
            motivoSituacao: v.motivoSituacao,
            classeMotivo: v.classeMotivo,
            proximaAcao: v.proximaAcao,
            proximaAcaoEm: v.proximaAcaoEm,
            ultimoContatoEm: v.ultimoContatoEm,
          },
          g.vinculo,
        )
      : []),
    ...(g.tim ? diferencas(camposTim(v), g.tim) : []),
    ...(g.starlink ? diferencas(camposStarlink(v), g.starlink) : []),
    ...(g.auditoriaExtra ?? []),
  ];
  // Com movimento, a justificativa fica no histórico.
  if (!g.movimento && g.justificativa && linhas.length > 0) linhas.push({ campo: CAMPO_JUSTIFICATIVA, de: null, para: g.justificativa });
  return linhas;
}

const json = (v: unknown) => {
  const valor = valorAuditavel(v);
  return valor === null ? Prisma.DbNull : (valor as Prisma.InputJsonValue);
};

/**
 * Grava uma alteração do vínculo numa transação: colunas comuns, campos da
 * operação, etapa/situação/histórico (se houver movimento) e a auditoria campo
 * a campo. Toda gravação conta como interação (`ultimaInteracaoEm`).
 */
async function gravar(tx: ClienteDeEscrita, v: VinculoDb, g: Gravacao, agora: Date) {
  const auditoria = auditoriaDaGravacao(v, g);
  const m = g.movimento;
  await tx.credenciamento.update({
    where: { id: v.id },
    data: {
      ultimaInteracaoEm: agora,
      ...g.vinculo,
      ...(m
        ? {
            estagioId: m.para.id,
            estagioDesde: agora,
            ...mudancaDeSituacao({
              de: { id: v.estagioId, tipo: v.estagio.tipoEtapa, chave: v.estagio.chave },
              para: { tipo: m.para.tipoEtapa, chave: m.para.chave },
              motivo: m.motivoSituacao,
              classe: m.classeMotivo,
              agora,
            }),
          }
        : {}),
    },
  });
  if (g.tim && (Object.keys(g.tim).length > 0 || !v.tim)) {
    await tx.credenciamentoTim.upsert({
      where: { credenciamentoId: v.id },
      create: { credenciamentoId: v.id, ...g.tim },
      update: g.tim,
    });
  }
  // Só o que mudou em relação ao lido: duas edições seguidas no card (ex.: sair do campo
  // de instalações e clicar em "Já fez venda") não regravam o valor antigo uma da outra.
  const starlinkMudou = g.starlink ? soOQueMudou(camposStarlink(v), g.starlink) : {};
  if (g.starlink && (Object.keys(starlinkMudou).length > 0 || !v.starlink)) {
    await tx.credenciamentoStarlink.upsert({
      where: { credenciamentoId: v.id },
      create: { credenciamentoId: v.id, ...g.starlink },
      update: starlinkMudou,
    });
  }
  if (m) {
    await tx.credenciamentoHistorico.create({
      data: {
        credenciamentoId: v.id,
        deEstagioId: v.estagioId,
        paraEstagioId: m.para.id,
        operacao: v.operacao,
        tipo: m.tipo,
        motivo: m.motivo,
        observacao: m.observacao,
        usuarioId: g.usuarioId,
        segundosNoEstagio: Math.max(0, Math.round((agora.getTime() - v.estagioDesde.getTime()) / 1000)),
      },
    });
  }
  if (auditoria.length > 0) {
    await tx.credenciamentoAuditoria.createMany({
      data: auditoria.map((d) => ({
        credenciamentoId: v.id,
        operacao: v.operacao,
        campo: d.campo,
        de: json(d.de),
        para: json(d.para),
        usuarioId: g.usuarioId,
      })),
    });
  }
}

/** Falha no ciclo não desfaz o movimento: a listagem e o agendador criam o ciclo depois. */
async function iniciarCicloSemFalhar(id: string) {
  try {
    await iniciarCiclos(id);
  } catch (erro) {
    console.error('[ciclo-parceiro] não iniciou o ciclo', erro);
  }
}

/**
 * TIM em Pós-cred que ficou "pronto": a venda é liberada sozinha (5 → 6), como
 * movimento AUTOMATICO em transação própria. Devolve o vínculo relido.
 */
async function liberarVendaSePronta(atual: VinculoDb, agora: Date): Promise<VinculoDb> {
  if (atual.operacao !== 'TIM') return atual;
  const chave = chaveAtual(atual);
  const campos = camposTim(atual);
  if (!chave || !deveLiberarVenda(chave as ChaveTim, campos)) return atual;
  const liberada = estagioDaChave(atual, 'TIM_VENDA_LIBERADA');
  if (!liberada?.ativa) return atual;
  await prisma.$transaction((tx) =>
    gravar(
      tx,
      atual,
      {
        usuarioId: null,
        movimento: {
          para: liberada,
          tipo: 'AUTOMATICO',
          motivo: 'Venda liberada automaticamente: parceiro pronto',
          observacao: null,
          motivoSituacao: null,
          classeMotivo: null,
        },
        tim: efeitosDeEntradaTim('TIM_VENDA_LIBERADA', campos, agora),
      },
      agora,
    ),
  );
  return recarregar(atual.id);
}

/**
 * Depois de gravar: liberação automática da venda (quando quem gravou pede —
 * mover para Pós-cred, ou edição em que o "pronto" virou verdadeiro), ciclo do
 * parceiro e o detalhe.
 */
async function concluir(id: string, agora: Date, liberarVenda: boolean): Promise<VinculoDetalhe> {
  const relido = await recarregar(id);
  const atual = liberarVenda ? await liberarVendaSePronta(relido, agora) : relido;
  // Ciclo do parceiro: a mesma regra de `iniciarCiclos` (TIM em Acompanhamento, Starlink em Pronto p/ venda).
  if (estagioIniciaCiclo(atual.estagio)) await iniciarCicloSemFalhar(id);
  return montarDetalhe(atual);
}

const texto = (v: string | null | undefined): string | null => v?.trim() || null;

/** Justificativa quando houver; senão o motivo da saída. Os dois juntos: o motivo vai para a observação. */
const textosDoHistorico = (justificativa: string | null, motivoSaida: string | null) => ({
  motivo: justificativa ?? motivoSaida,
  observacao: justificativa && motivoSaida ? motivoSaida : null,
});

/**
 * Avalia uma mudança de campos Starlink (travas já aplicadas em `depois`) e
 * lança o erro HTTP se não pode gravar. Perda: `motivoSituacao` e `classeMotivo`
 * acompanham o motivo da perda (Nurture/Descartado).
 */
function avaliarGravacaoStarlink(
  antes: CamposStarlink,
  depois: CamposStarlink,
  ctx: { justificativa: string | null; perfil: Role; nivel: NivelOperacao | undefined; motivo: string | null },
) {
  // Perdido sem motivo cairia em Descartado sem situação (ex.: limpar o motivo de um Nurture).
  if (perdaSemMotivo(depois)) throw erroHttp({ status: 400, code: 'EXIGE_MOTIVO', mensagem: 'Informe o motivo da perda' });
  const avaliacao = avaliarMudancaStarlink(antes, depois);
  const rotuloPerda = depois.motivoPerda ? MOTIVOS_PERDA[depois.motivoPerda].rotulo : null;
  const erro = errosDeMovimento(avaliacao, { ...ctx, motivo: ctx.motivo ?? rotuloPerda });
  if (erro) throw erroHttp(erro);
  if (avaliacao.resultado === 'PROIBIDO') throw proibido(avaliacao.motivo); // já tratado; estreita o tipo
  const perdido = depois.perdido === true && depois.motivoPerda != null;
  return {
    avaliacao,
    motivoSituacao: perdido ? (ctx.motivo ?? rotuloPerda) : null,
    classeMotivo: perdido ? MOTIVOS_PERDA[depois.motivoPerda!].classe : null,
  };
}

// ---------------------------------------------------------------------------
// Movimento
// ---------------------------------------------------------------------------

export async function moverVinculo(
  operacao: Operacao,
  id: string,
  input: { paraChave: ChaveEtapa; justificativa?: string; motivo?: string; motivoPerda?: MotivoPerdaStarlink },
): Promise<VinculoDetalhe> {
  // Trava contra mover entre fluxos: a chave tem de ser do catálogo da operação da rota.
  if (!ETAPAS[operacao].some((e) => e.chave === input.paraChave)) {
    throw proibido('Esta etapa não pertence a esta esteira');
  }
  const v = await carregarVisivel(operacao, id);
  if (operacao === 'STARLINK') await exigirForaDoEspelho(v.id, ['etapa']);
  const para = estagioDaChave(v, input.paraChave);
  if (!para || !para.ativa) throw proibido('Esta etapa não está ativa nesta esteira');

  const usuario = usuarioAtual();
  const perfil = usuario.perfil as Role;
  const nivel = (await acessoDoUsuarioAtual())[operacao];
  const agora = new Date();
  const justificativa = texto(input.justificativa);
  const motivo = texto(input.motivo);

  let gravacao: Gravacao;

  if (operacao === 'TIM') {
    const de = chaveAtual(v);
    if (!de) throw proibido('A etapa atual não tem chave; sincronize a estrutura da esteira');
    const campos = camposTim(v);
    const avaliacao = avaliarMovimentoTim(de as ChaveTim, input.paraChave as ChaveTim, campos, {
      perfil,
      agora,
      antesDaSaida: chaveConhecida(v.estagioAntesDaSaida?.chave) ? (v.estagioAntesDaSaida!.chave as ChaveTim) : null,
    });
    const erro = errosDeMovimento(avaliacao, { justificativa, perfil, nivel, motivo });
    if (erro) throw erroHttp(erro);
    if (avaliacao.resultado === 'PROIBIDO') throw proibido(avaliacao.motivo); // já tratado; estreita o tipo
    gravacao = {
      usuarioId: usuario.id,
      movimento: {
        para,
        tipo: tipoDoHistorico(avaliacao),
        ...textosDoHistorico(justificativa, motivo),
        motivoSituacao: motivo,
        classeMotivo: null,
      },
      // Efeitos calculados sobre os campos de ANTES da gravação.
      tim: efeitosDeEntradaTim(input.paraChave as ChaveTim, campos, agora),
    };
  } else {
    const antes = camposStarlink(v);
    const destino = input.paraChave as ChaveStarlink;
    if ((destino === 'SL_NURTURE' || destino === 'SL_DESCARTADO') && !input.motivoPerda) {
      throw erroHttp({ status: 400, code: 'EXIGE_MOTIVO', mensagem: 'Informe o motivo da perda' });
    }
    let patch: Partial<CamposStarlink>;
    try {
      patch = semIndefinidos(patchStarlinkParaMovimento(destino, antes, agora, input.motivoPerda));
    } catch (erro) {
      throw proibido(erro instanceof Error ? erro.message : 'Movimento não previsto');
    }
    const depois = aplicarTravas(antes, patch);
    if (derivarEtapaStarlink(depois) !== destino) throw proibido(`O parceiro não pode ir para ${para.nome}`);
    const { avaliacao, motivoSituacao, classeMotivo } = avaliarGravacaoStarlink(antes, depois, { justificativa, perfil, nivel, motivo });
    gravacao = {
      usuarioId: usuario.id,
      movimento: {
        para,
        tipo: tipoDoHistorico(avaliacao),
        ...textosDoHistorico(justificativa, motivoSituacao),
        motivoSituacao,
        classeMotivo,
      },
      starlink: depois,
    };
  }

  await prisma.$transaction((tx) => gravar(tx, v, gravacao, agora));
  // Entrar em Pós-cred já "pronto" libera a venda (5 → 6).
  return concluir(id, agora, true);
}

// ---------------------------------------------------------------------------
// Edição de campos
// ---------------------------------------------------------------------------

/** Responsável informado tem de ser usuário desta organização (a extensão do Prisma isola). */
async function exigirResponsavel(responsavelId: string | null | undefined) {
  if (!responsavelId) return;
  const existe = await prisma.user.findFirst({ where: { id: responsavelId }, select: { id: true } });
  if (!existe) throw badRequest('O responsável precisa ser um usuário desta organização');
}

export type EditarCamposInput = {
  campos: Partial<CamposTim> | Partial<CamposStarlink>;
  responsavelId?: string | null;
  observacoes?: string | null;
  justificativa?: string;
  /** Reagendar (os dois juntos) ou limpar (os dois nulos). */
  proximaAcao?: string | null;
  proximaAcaoEm?: string | null;
};

/**
 * Edita campos da operação, responsável e observações. TIM: matrícula só a partir
 * de Credenciamento OK; sistema indo a Sim sem vendedor ativo é exceção autorizada;
 * a etapa não muda (salvo a liberação automática da venda). Starlink: a etapa é
 * derivada dos campos — se muda, grava histórico igual a mover.
 */
export async function editarCampos(operacao: Operacao, id: string, input: EditarCamposInput): Promise<VinculoDetalhe> {
  const v = await carregarVisivel(operacao, id);
  if (operacao === 'STARLINK') await exigirForaDoEspelho(v.id, camposEspelhadosNaEdicao(input));
  await exigirResponsavel(input.responsavelId);

  const usuario = usuarioAtual();
  const perfil = usuario.perfil as Role;
  const nivel = (await acessoDoUsuarioAtual())[operacao];
  const agora = new Date();
  const justificativa = texto(input.justificativa);
  const vinculo: ColunasDoVinculo = semIndefinidos({
    responsavelId: input.responsavelId,
    observacoes: input.observacoes === undefined ? undefined : texto(input.observacoes),
    proximaAcao: input.proximaAcao === undefined ? undefined : texto(input.proximaAcao),
    proximaAcaoEm: input.proximaAcaoEm === undefined ? undefined : input.proximaAcaoEm === null ? null : dataDoDia(input.proximaAcaoEm),
  });
  const avisosExtras: Aviso[] = [];
  let gravacao: Gravacao;
  let liberarVenda = false;

  if (operacao === 'TIM') {
    const chave = chaveAtual(v) as ChaveTim | null;
    const antes = camposTim(v);
    const patch = semIndefinidos(input.campos as Partial<CamposTim>);
    const bloqueados = camposBloqueadosTim(chave, antes, patch);
    if (bloqueados.length > 0) {
      throw new AppError(400, 'CAMPO_BLOQUEADO', 'A matrícula SAPPDV só pode ser preenchida a partir de Credenciamento OK', {
        campos: bloqueados,
      });
    }
    const depois: CamposTim = { ...antes, ...patch };
    const vendedoresAtivos = await prisma.pdvVendedor.count({ where: { credenciamentoId: v.id, status: 'ATIVO' } });
    const pendencias = pendenciasDeCamposTim(antes, depois, vendedoresAtivos);
    if (pendencias.length > 0) {
      const erro = errosDeMovimento({ resultado: 'EXCECAO', pendencias }, { justificativa, perfil, nivel });
      if (erro) throw erroHttp(erro);
    }
    if (prontoDesfeito(chave, antes, depois)) avisosExtras.push('PRONTO_DESFEITO');
    liberarVenda = liberaVendaNaEdicao(chave, antes, depois);
    gravacao = { usuarioId: usuario.id, movimento: null, tim: patch, vinculo, justificativa: pendencias.length > 0 ? justificativa : null };
  } else {
    const antes = camposStarlink(v);
    const patchCampos = semIndefinidos(input.campos as Partial<CamposStarlink>);
    // Como no site (manual 2.2): só o admin troca a origem de uma ficha que já existe.
    if (trocaDeOrigemRecusada(perfil, antes.origemLead, patchCampos.origemLead)) {
      throw new AppError(403, 'ORIGEM_SO_ADMIN', 'Só o administrador altera a origem do contato.', { campos: ['origemLead'] });
    }
    if (patchCampos.segmento === 'MOVEIS_ELETRO') {
      if (!antes.canal && patchCampos.canal === undefined) patchCampos.canal = CANAIS_SITE.VAREJO;
      if (!v.responsavelId && input.responsavelId === undefined && vinculo.responsavelId === undefined) {
        const sunamita = await prisma.user.findFirst({ where: { nome: { contains: 'Sunamita', mode: 'insensitive' }, ativo: true }, select: { id: true } });
        if (sunamita) vinculo.responsavelId = sunamita.id;
      }
    }
    const depois = aplicarTravas(antes, patchCampos);
    const { avaliacao, motivoSituacao, classeMotivo } = avaliarGravacaoStarlink(antes, depois, { justificativa, perfil, nivel, motivo: null });
    const destino = derivarEtapaStarlink(depois);
    const para = estagioDaChave(v, destino);
    if (!para) throw proibido(`A etapa ${etapa(destino).nome} não está configurada nesta esteira`);
    // Compara com o cache gravado: também corrige um `estagioId` desatualizado.
    const muda = para.id !== v.estagioId;
    // Perdido continua perdido na mesma coluna, com outro motivo: a situação acompanha o motivo.
    const trocouMotivo = !muda && motivoSituacao != null && depois.motivoPerda !== antes.motivoPerda;
    gravacao = {
      usuarioId: usuario.id,
      movimento: muda
        ? { para, tipo: tipoDoHistorico(avaliacao), ...textosDoHistorico(justificativa, motivoSituacao), motivoSituacao, classeMotivo }
        : null,
      starlink: depois,
      vinculo: trocouMotivo ? { ...vinculo, motivoSituacao, classeMotivo } : vinculo,
      justificativa: avaliacao.resultado === 'LIVRE' ? null : justificativa,
    };
  }

  // Nada mudou: não grava (nem conta como interação).
  if (!gravacao.movimento && auditoriaDaGravacao(v, gravacao).length === 0) return montarDetalhe(v);

  await prisma.$transaction((tx) => gravar(tx, v, gravacao, agora));
  const detalhe = await concluir(id, agora, liberarVenda);
  return avisosExtras.length > 0 ? { ...detalhe, avisos: [...detalhe.avisos, ...avisosExtras] } : detalhe;
}

// ---------------------------------------------------------------------------
// Notas
// ---------------------------------------------------------------------------

/**
 * Nota do vínculo (por operação). Conta como interação; na Starlink, a primeira
 * nota carimba `primeiroContatoEm` — o card sai de Aguardando para Em atendimento,
 * gravado como MOVIMENTO pelo mesmo caminho de mover.
 */
/**
 * Na Starlink, o primeiro contato (por nota ou por contato registrado) carimba
 * `primeiroContatoEm` e tira o card de Aguardando para Em atendimento, gravado como
 * MOVIMENTO pelo mesmo caminho de mover. Na TIM, e nos contatos seguintes, não muda a etapa.
 */
function gravacaoDoPrimeiroContato(v: VinculoDb, usuarioId: string, agora: Date, origem: 'nota' | 'contato'): Gravacao {
  const base: Gravacao = { usuarioId, movimento: null };
  if (v.operacao !== 'STARLINK') return base;
  const antes = camposStarlink(v);
  if (antes.primeiroContatoEm != null) return base;
  const depois = aplicarTravas(antes, { primeiroContatoEm: agora });
  const para = estagioDaChave(v, derivarEtapaStarlink(depois));
  return {
    ...base,
    starlink: depois,
    movimento:
      para && para.id !== v.estagioId
        ? { para, tipo: 'MOVIMENTO', motivo: `Primeiro contato registrado por ${origem}`, observacao: null, motivoSituacao: null, classeMotivo: null }
        : null,
  };
}

export async function adicionarNota(operacao: Operacao, id: string, textoNota: string): Promise<VinculoDetalhe> {
  const v = await carregarVisivel(operacao, id);
  const usuario = usuarioAtual();
  const agora = new Date();
  const gravacao = gravacaoDoPrimeiroContato(v, usuario.id, agora, 'nota');

  await prisma.$transaction(async (tx) => {
    await tx.credenciamentoNota.create({ data: { credenciamentoId: v.id, autorId: usuario.id, texto: textoNota } });
    await gravar(tx, v, gravacao, agora);
  });
  // Nota não libera a venda: o "pronto" não muda.
  return concluir(id, agora, false);
}

// ---------------------------------------------------------------------------
// Contatos do follow-up
// ---------------------------------------------------------------------------

/**
 * Registra um contato: histórico, último contato (nunca regride) e a próxima ação
 * do card, numa transação só. Os cinco campos são obrigatórios e a data do contato
 * não pode ser futura (400 sem gravar nada). Na Starlink vale como primeiro contato.
 */
export async function registrarContato(operacao: Operacao, id: string, input: ContatoInput): Promise<VinculoDetalhe> {
  if (input.responsavelId) await exigirUsuarioDaOrganizacao(input.responsavelId);
  const v = await carregarVisivel(operacao, id);
  // Cartão espelhado também aceita contato, como no site (manual 4.4): o espelho não desfaz a
  // próxima ação enquanto este for o contato mais recente (`planejarEspelho`, `contatoDaqui`).
  const agora = new Date();
  const valido = validarContato(input, diaCivil(agora));
  if (!valido.ok) throw new AppError(400, 'CONTATO_INVALIDO', `Corrija: ${valido.faltando.join(', ')}`, { campos: valido.faltando });
  const c = valido.valor;
  const usuario = usuarioAtual();
  await prisma.$transaction(async (tx) => {
    // Dois contatos ao mesmo tempo: sem a trava, os dois leriam o mesmo "ultimo
    // contato" e o mais antigo poderia sobrescrever o mais novo. Com ela, o segundo
    // espera o primeiro terminar e calcula sobre o valor ja gravado.
    await tx.$queryRaw`SELECT id FROM credenciamentos WHERE id = ${v.id} FOR UPDATE`;
    // findFirst (e nao findUnique): a extensao de isolamento desviaria o findUnique para
    // fora da transacao, e a leitura nao esperaria a trava (ver prisma.transacao.test.ts).
    const atual = await tx.credenciamento.findFirstOrThrow({ where: { id: v.id }, select: { ultimoContatoEm: true, proximaAcao: true, proximaAcaoEm: true } });
    const fresco: VinculoDb = { ...v, ...atual };
    const gravacao: Gravacao = {
      ...gravacaoDoPrimeiroContato(v, usuario.id, agora, 'contato'),
      vinculo: {
        proximaAcao: c.proximaAcao,
        proximaAcaoEm: dataDoDia(c.proximaAcaoEm),
        ultimoContatoEm: dataDoDia(maiorData(diaDaData(atual.ultimoContatoEm), c.data)),
      },
    };
    await tx.credenciamentoContato.create({
      data: {
        credenciamentoId: v.id,
        tipo: c.tipo,
        data: dataDoDia(c.data),
        resumo: c.resumo,
        proximaAcao: c.proximaAcao,
        proximaAcaoEm: dataDoDia(c.proximaAcaoEm),
        autorId: usuario.id,
        responsavelId: input.responsavelId ?? usuario.id,
      },
    });
    await gravar(tx, fresco, gravacao, agora);
  });
  return concluir(id, agora, false);
}

/**
 * Apaga um contato do histórico (só do vínculo visível; de outro alcance, 404) e
 * audita. Não recalcula o card: a próxima ação e o último contato ficam como estão.
 */
export async function excluirContato(operacao: Operacao, id: string, contatoId: string): Promise<VinculoDetalhe> {
  const v = await carregarVisivel(operacao, id);
  const contato = await prisma.credenciamentoContato.findFirst({ where: { id: contatoId, credenciamentoId: v.id } });
  if (!contato) throw notFound('Contato não encontrado');
  const agora = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.credenciamentoContato.delete({ where: { id: contato.id } });
    await gravar(
      tx,
      v,
      { usuarioId: usuarioAtual().id, movimento: null, auditoriaExtra: [{ campo: 'contato_excluido', de: `${contato.tipo} em ${diaDaData(contato.data)}`, para: null }] },
      agora,
    );
  });
  return concluir(id, agora, false);
}

/**
 * A empresa do cartão também precisa estar na carteira de quem mexe: o cartão visível
 * não basta, porque a conta pode ser compartilhada com cartões de outra carteira.
 */
async function exigirContaVisivel(contaId: string): Promise<void> {
  const conta = await prisma.account.findFirst({ where: apenasVisivel(contaId, await filtroDe(politicaContas)), select: { id: true } });
  if (!conta) throw notFound('Empresa não encontrada');
}

export async function listarFiliaisConta(operacao: Operacao, id: string) {
  if (operacao !== 'STARLINK') throw notFound('Recurso não encontrado');
  const v = await carregarVisivel(operacao, id);
  if (!v.contaId) return { filiais: [], qtdFiliais: 0 };
  await exigirContaVisivel(v.contaId);
  const filiais = await prisma.accountFilial.findMany({ where: { contaId: v.contaId }, orderBy: [{ criadoEm: 'asc' }, { id: 'asc' }] });
  return { filiais, qtdFiliais: filiais.length };
}

async function sincronizarQuantidadeDeFiliais(tx: ClienteDeEscrita, contaId: string): Promise<number> {
  const qtdFiliais = await tx.accountFilial.count({ where: { contaId } });
  const ids = await tx.credenciamento.findMany({ where: { contaId, operacao: 'STARLINK' }, select: { id: true } });
  if (ids.length) await tx.credenciamentoStarlink.updateMany({ where: { credenciamentoId: { in: ids.map((v) => v.id) } }, data: { qtdFiliais } });
  return qtdFiliais;
}

export async function adicionarFilialConta(operacao: Operacao, id: string, input: FilialContaInput) {
  if (operacao !== 'STARLINK') throw notFound('Recurso não encontrado');
  const v = await carregarVisivel(operacao, id);
  await exigirForaDoEspelho(v.id, ['qtdFiliais']);
  if (!v.contaId) throw badRequest('Associe uma empresa ao cartão antes de cadastrar filiais');
  await exigirContaVisivel(v.contaId);
  const contaId = v.contaId;
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM contas WHERE id = ${contaId} FOR UPDATE`;
    const filial = await tx.accountFilial.create({ data: { contaId, ...input } });
    return { filial, qtdFiliais: await sincronizarQuantidadeDeFiliais(tx, contaId) };
  });
}

export async function removerFilialConta(operacao: Operacao, id: string, filialId: string) {
  if (operacao !== 'STARLINK') throw notFound('Recurso não encontrado');
  const v = await carregarVisivel(operacao, id);
  await exigirForaDoEspelho(v.id, ['qtdFiliais']);
  if (!v.contaId) throw notFound('Filial não encontrada');
  await exigirContaVisivel(v.contaId);
  const filial = await prisma.accountFilial.findFirst({ where: { id: filialId, contaId: v.contaId }, select: { id: true } });
  if (!filial) throw notFound('Filial não encontrada');
  const contaId = v.contaId;
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM contas WHERE id = ${contaId} FOR UPDATE`;
    await tx.accountFilial.delete({ where: { id: filial.id } });
    return { qtdFiliais: await sincronizarQuantidadeDeFiliais(tx, contaId) };
  });
}

export async function editarCadastroEmpresa(operacao: Operacao, id: string, input: CadastroEmpresaInput): Promise<VinculoDetalhe> {
  if (operacao !== 'STARLINK') throw notFound('Recurso não encontrado');
  const v = await carregarVisivel(operacao, id);
  if (!v.contaId || !v.conta) throw badRequest('Este cartão ainda não tem uma empresa associada');
  await exigirForaDoEspelho(v.id, ['cadastroEmpresa']);
  await exigirContaVisivel(v.contaId);
  const antes: Record<string, unknown> = {
    nomeFantasia: v.conta.nomeFantasia, inscricaoEstadual: v.conta.inscricaoEstadual, telefone: v.conta.telefone,
    email: v.conta.email, site: v.conta.site, logradouro: v.conta.logradouro, numero: v.conta.numero,
    complemento: v.conta.complemento, bairro: v.conta.bairro, cep: v.conta.cep, cidade: v.conta.cidade,
    uf: v.conta.uf, latitude: v.conta.latitude, longitude: v.conta.longitude,
  };
  const mudancas = diferencas(antes, input);
  if (!mudancas.length) return montarDetalhe(v);
  const usuario = usuarioAtual();
  await prisma.$transaction(async (tx) => {
    await tx.account.update({ where: { id: v.contaId! }, data: input });
    await tx.credenciamentoAuditoria.createMany({ data: mudancas.map((m) => ({
      credenciamentoId: v.id, operacao: 'STARLINK', campo: `empresa.${m.campo}`,
      de: json(m.de), para: json(m.para), usuarioId: usuario.id,
    })) });
  });
  return montarDetalhe(await recarregar(v.id));
}

// ---------------------------------------------------------------------------
// Vendedores do PDV (só TIM)
// ---------------------------------------------------------------------------

/** Omitido na atualização mantém o valor atual; `null` explícito limpa (ver `mesclarVendedor`). */
export type SalvarVendedorInput = { id?: string; nome: string; cpf?: string | null; telefone?: string | null; status?: StatusVendedor };

const dadosDoVendedor = (p: DadosVendedor): DadosVendedor => ({ nome: p.nome, cpf: p.cpf, telefone: p.telefone, status: p.status });

/** Grava o vendedor (novo se `antes` é nulo) com a auditoria, na mesma transação. */
async function gravarVendedor(v: VinculoDb, vendedorId: string, antes: DadosVendedor | null, depois: DadosVendedor) {
  const auditoriaExtra = diferencasDoVendedor(vendedorId, antes, depois);
  if (auditoriaExtra.length === 0) return;
  const agora = new Date();
  await prisma.$transaction(async (tx) => {
    // `tim: {}` cria a linha 1:1 se faltar (o vendedor referencia `credenciamentos_tim`).
    await gravar(tx, v, { usuarioId: usuarioAtual().id, movimento: null, tim: {}, auditoriaExtra }, agora);
    if (antes) await tx.pdvVendedor.update({ where: { id: vendedorId }, data: depois });
    else await tx.pdvVendedor.create({ data: { id: vendedorId, credenciamentoId: v.id, ...depois } });
  });
}

async function vendedorDoVinculo(v: VinculoDb, vendedorId: string) {
  const vendedor = await prisma.pdvVendedor.findFirst({ where: { id: vendedorId, credenciamentoId: v.id } });
  if (!vendedor) throw notFound('Vendedor não encontrado');
  return vendedor;
}

/** Cria (sem `id`) ou atualiza um vendedor do PDV. */
export async function salvarVendedor(operacao: 'TIM', id: string, dados: SalvarVendedorInput): Promise<VinculoDetalhe> {
  const v = await carregarVisivel(operacao, id);
  if (dados.id) {
    const atual = dadosDoVendedor(await vendedorDoVinculo(v, dados.id));
    await gravarVendedor(v, dados.id, atual, mesclarVendedor(atual, dados));
  } else {
    await gravarVendedor(v, randomUUID(), null, mesclarVendedor(null, dados));
  }
  return montarDetalhe(await recarregar(id));
}

/** "Remover" vendedor: marca INATIVO, preservando o histórico. */
export async function inativarVendedor(operacao: 'TIM', id: string, vendedorId: string): Promise<VinculoDetalhe> {
  const v = await carregarVisivel(operacao, id);
  const atual = await vendedorDoVinculo(v, vendedorId);
  await gravarVendedor(v, atual.id, dadosDoVendedor(atual), { ...dadosDoVendedor(atual), status: 'INATIVO' });
  return montarDetalhe(await recarregar(id));
}

// ---------------------------------------------------------------------------
// Importação por planilha (spec 6.4)
// ---------------------------------------------------------------------------

export type { EntradaDeImportacao } from './importacao';
export type ResultadoDaImportacao = 'CRIADO' | 'ATUALIZADO';

/** O que vale para o lote inteiro: calculado uma vez por requisição, não por linha. */
export type ContextoDeImportacao = {
  operacao: Operacao;
  previa: boolean;
  funil: FunilDaOperacao;
  carteira: Prisma.CredenciamentoWhereInput;
  usuarioId: string | null;
  /** Responsáveis já conferidos neste lote (defesa em profundidade sem repetir consulta). */
  responsaveisConferidos: Set<string>;
};

export async function contextoDeImportacao(operacao: Operacao, previa: boolean): Promise<ContextoDeImportacao> {
  const [funil, carteira] = await Promise.all([funilDaOperacao(operacao), filtroDe(politicaCredenciamentos)]);
  return { operacao, previa, funil, carteira, usuarioId: usuarioAtualOuNulo()?.id ?? null, responsaveisConferidos: new Set() };
}

const gravacaoDoPlano = (plano: PlanoDeImportacao<EstagioDb>, usuarioId: string | null): Gravacao => ({
  usuarioId,
  movimento: plano.movimento
    ? {
        para: plano.movimento.para,
        tipo: 'IMPORTACAO',
        motivo: MOTIVO_IMPORTACAO,
        observacao: plano.movimento.motivoSituacao,
        motivoSituacao: plano.movimento.motivoSituacao,
        classeMotivo: plano.movimento.classeMotivo,
      }
    : null,
  ...(plano.tim ? { tim: plano.tim } : {}),
  ...(plano.starlink ? { starlink: plano.starlink } : {}),
  vinculo: plano.vinculo,
});

const pontoDoVinculo = (v: VinculoDb): PontoDePartida<EstagioDb> => ({
  operacao: v.operacao,
  chave: chaveAtual(v),
  estagioId: v.estagioId,
  estagios: v.funil.estagios,
  tim: camposTim(v),
  starlink: camposStarlink(v),
});

/**
 * Vínculo DESTA operação do parceiro, na carteira do usuário: pelo CNPJ; sem
 * CNPJ, pelo CPF e depois pelo telefone normalizado (spec 6.4). O vínculo da
 * outra operação nunca é tocado.
 */
async function acharVinculoDoParceiro(ctx: ContextoDeImportacao, p: EntradaDeImportacao['parceiro']): Promise<VinculoDb | null> {
  const buscar = async (where: Prisma.CredenciamentoWhereInput): Promise<VinculoDb | null> => {
    if (ctx.operacao === 'STARLINK') {
      const candidatos = await prisma.credenciamento.findMany({ where: { AND: [ctx.carteira, { operacao: ctx.operacao, arquivadoEm: null }, where] }, include: inclusao, orderBy: { criadoEm: 'asc' }, take: 10 });
      if (candidatos.length > 1) {
        if (!ctx.previa) await prisma.registroEsteira.create({ data: { operacao: 'STARLINK', acao: 'IMPORTACAO', usuarioId: usuarioAtualOuNulo()?.id ?? null, detalhe: { ambiguos: [{ candidatos: candidatos.map((v) => v.id) }], motivo: 'Correspondência ambígua na importação' } } });
        throw new AppError(409, 'IMPORTACAO_AMBIGUA', 'Há mais de um cadastro correspondente. Resolva o par na Conciliação e importe novamente.');
      }
      return candidatos[0] ?? null;
    }
    return prisma.credenciamento.findFirst({
      where: { AND: [ctx.carteira, { operacao: ctx.operacao, arquivadoEm: null }, where] },
      include: inclusao,
      orderBy: { criadoEm: 'asc' },
    });
  };
  if (p.cnpj) {
    const porCnpj = await buscar({ conta: { is: { cnpj: p.cnpj } } });
    if (porCnpj) return porCnpj;
  }
  if (p.idVsm) {
    const porIdVsm = await buscar({ starlink: { is: { idVsm: p.idVsm } } });
    if (porIdVsm) return porIdVsm;
  }
  if (ctx.operacao === 'STARLINK' && p.nome && p.uf && p.cidade) {
    const porCadastro = await buscar({
      AND: [
        { OR: [{ conta: { is: { cnpj: null } } }, { contaId: null }] },
        { OR: [{ conta: { is: { razaoSocial: { equals: p.nome, mode: 'insensitive' } } } }, { conta: { is: { nome: { equals: p.nome, mode: 'insensitive' } } } }, { contaId: null, contato: { nome: { equals: p.nome, mode: 'insensitive' } } }] },
        { OR: [{ conta: { is: { uf: { equals: p.uf, mode: 'insensitive' } } } }, { contato: { uf: { equals: p.uf, mode: 'insensitive' } } }] },
        { OR: [{ conta: { is: { cidade: { equals: p.cidade, mode: 'insensitive' } } } }, { contato: { cidade: { equals: p.cidade, mode: 'insensitive' } } }] },
      ],
    });
    if (porCadastro) return porCadastro;
  }
  if (p.cpf) {
    const porCpf = await buscar({ contato: { cpf: p.cpf } });
    if (porCpf) return porCpf;
  }
  if (p.telefone) {
    const normalizado = numeroNormalizado(p.telefone);
    return buscar({ contato: normalizado ? { telefoneNormalizado: normalizado } : { telefone: p.telefone } });
  }
  return null;
}

/** Grava o plano (se algo muda) na transação dada. Devolve se houve movimento. */
async function gravarPlano(tx: ClienteDeEscrita, v: VinculoDb, g: Gravacao, agora: Date): Promise<boolean> {
  if (!g.movimento && auditoriaDaGravacao(v, g).length === 0) return false;
  await gravar(tx, v, g, agora);
  return g.movimento != null;
}

async function cadastroDaImportacao(tx: ClienteDeEscrita, v: VinculoDb, entrada: EntradaDeImportacao) {
  if (v.operacao !== 'STARLINK') return;
  const p = entrada.parceiro;
  const dados: Record<string, string | number> = { ...entrada.cadastro };
  if (p.telefone) dados.telefone = p.telefone;
  if (p.cidade) dados.cidade = p.cidade;
  if (p.uf) dados.uf = p.uf;
  const campos = entrada.campos as Partial<CamposStarlink>;
  if (campos.inscricaoEstadual) dados.inscricaoEstadual = campos.inscricaoEstadual;
  if (campos.siteInstagram) dados.site = campos.siteInstagram;
  if (!v.conta?.cnpj && p.cnpj) dados.cnpj = p.cnpj;
  if (!v.conta?.razaoSocial && p.nome) dados.razaoSocial = p.nome;
  if (v.contaId) await tx.account.update({ where: { id: v.contaId }, data: dados });
  else if (p.nome) {
    const conta = await tx.account.create({ data: { nome: p.nome, ...dados }, select: { id: true } });
    await tx.credenciamento.update({ where: { id: v.id }, data: { contaId: conta.id } });
    await tx.contact.update({ where: { id: v.contatoId }, data: { contaId: conta.id } });
  }
  if (p.cidade || p.uf || p.telefone) await tx.contact.update({ where: { id: v.contatoId }, data: { ...(p.cidade ? { cidade: p.cidade } : {}), ...(p.uf ? { uf: p.uf } : {}), ...(p.telefone ? { telefone: p.telefone, telefoneNormalizado: numeroNormalizado(p.telefone) } : {}) } });
  if (p.idVsm && !v.starlink?.idVsm) await tx.credenciamentoStarlink.update({ where: { credenciamentoId: v.id }, data: { idVsm: p.idVsm } });
}

/**
 * Importa uma linha: cria ou atualiza o vínculo desta operação (idempotente).
 * Na prévia faz as mesmas leituras e validações e não grava nada. Erro de
 * regra (etapa impossível, saída TIM, CNPJ fora da carteira…) é lançado: é o
 * erro da linha. O cadastro central de um parceiro existente não é alterado.
 */
export async function importarVinculo(ctx: ContextoDeImportacao, entrada: EntradaDeImportacao): Promise<ResultadoDaImportacao> {
  const { operacao, funil, usuarioId } = ctx;
  const agora = new Date();
  // O id vem de `usuariosCitados` (consulta sob o tenant); conferir de novo é defesa em profundidade.
  if (entrada.responsavelId && !ctx.responsaveisConferidos.has(entrada.responsavelId)) {
    await exigirUsuarioDaOrganizacao(entrada.responsavelId);
    ctx.responsaveisConferidos.add(entrada.responsavelId);
  }

  const existente = await acharVinculoDoParceiro(ctx, entrada.parceiro);
  if (existente) {
    if (operacao === 'STARLINK') {
      await exigirForaDoEspelho(existente.id, ['importacao']);
      if (existente.responsavelId) entrada = { ...entrada, responsavelId: undefined };
      if (existente.observacoes) entrada = { ...entrada, observacoes: undefined };
      // Origem só o admin troca (manual 2.2), também pela planilha: para os demais, a linha só preenche a vazia.
      const campos = entrada.campos as Partial<CamposStarlink>;
      if (existente.starlink?.origemLead && trocaDeOrigemRecusada(usuarioAtual().perfil, existente.starlink.origemLead, campos.origemLead)) {
        const { origemLead: _ignorada, ...semOrigem } = campos;
        entrada = { ...entrada, campos: semOrigem as typeof entrada.campos };
      }
    }
    const gravacao = gravacaoDoPlano(planejarImportacao(pontoDoVinculo(existente), entrada, agora), usuarioId);
    if (!ctx.previa) {
      const moveu = await prisma.$transaction(async (tx) => { const moveu = await gravarPlano(tx, existente, gravacao, agora); await cadastroDaImportacao(tx, existente, entrada); return moveu; });
      if (moveu && estagioIniciaCiclo(gravacao.movimento!.para)) await iniciarCicloSemFalhar(existente.id);
    }
    return 'ATUALIZADO';
  }

  const { nome, cnpj, cpf, telefone, cidade, uf } = entrada.parceiro;
  if (!nome) throw badRequest('Informe o nome do parceiro para cadastrá-lo');
  const primeira = etapaInicial(operacao, funil);
  // Planeja sobre o vínculo como ele nasce, antes de criar qualquer coisa.
  const inicio: PontoDePartida<EstagioDb> = {
    operacao,
    chave: ETAPAS[operacao][0]!.chave,
    estagioId: primeira.id,
    estagios: funil.estagios,
    tim: { ...CAMPOS_TIM_VAZIO, origem: 'PLANILHA' },
    starlink: CAMPOS_STARLINK_VAZIO,
  };
  const planoInicial = planejarImportacao(inicio, entrada, agora);

  const input: CriarVinculoInput = {
    nome,
    empresa: cnpj ? nome : undefined,
    cnpj,
    cpf,
    telefone,
    cidade,
    uf,
    responsavelId: entrada.responsavelId,
  };
  const plano = await planejarParceiro(input);
  await conferirSemVinculo(operacao, plano);
  if (ctx.previa) return 'CRIADO';

  // Vínculo, campos e etapa numa transação só: erro não deixa card pela metade.
  const id = await criarComPlano(operacao, funil.id, primeira.id, plano, input, {
    tipoHistorico: 'IMPORTACAO',
    origemTim: 'PLANILHA',
    depoisDeCriar: async (tx, novoId) => {
      // findFirst, não findUnique: a extensão de isolamento desvia o findUnique
      // para fora da transação, e ele não veria o vínculo recém-criado (P2025).
      const criado = await tx.credenciamento.findFirstOrThrow({ where: { id: novoId }, include: inclusao });
      // Replaneja sobre o vínculo gravado (mesmo resultado, com os campos reais para a auditoria).
      await gravarPlano(tx, criado, gravacaoDoPlano(planejarImportacao(pontoDoVinculo(criado), entrada, agora), usuarioId), agora);
      await cadastroDaImportacao(tx, criado, entrada);
      // Como no site (manual 13): empresa nova da planilha nasce com código REV, se a linha não trouxe um.
      if (operacao === 'STARLINK' && !(entrada.campos as Partial<CamposStarlink>).codigoRev) {
        await tx.credenciamentoStarlink.update({ where: { credenciamentoId: novoId }, data: { codigoRev: await proximoCodigoRev(tx) } });
      }
    },
  });
  if (planoInicial.movimento && estagioIniciaCiclo(planoInicial.movimento.para)) await iniciarCicloSemFalhar(id);
  return 'CRIADO';
}

// ---------------------------------------------------------------------------
// Espelho do site de prospecção (spec 2026-12-09)
// ---------------------------------------------------------------------------

export type CartaoDoEspelho = EntradaDoEspelho & {
  parceiro: { nome: string; empresa: string | null; cnpj?: string; telefone?: string; email?: string; cidade?: string; uf?: string };
};
export type ResultadoDoEspelho = { id: string; resultado: 'CRIADO' | 'ATUALIZADO' | 'SEM_MUDANCA' };

/**
 * Grava um cartão Starlink como cópia fiel da ficha do site de prospecção
 * (`planejarEspelho`). Com `alvo`, atualiza aquele cartão (e o reativa se
 * estava arquivado); sem, cria conta/contato/cartão como a importação. Nada a
 * mudar → `SEM_MUDANCA`, sem gravar. Roda no contexto do usuário técnico do
 * espelho (ver `modules/campo/espelho`).
 */
export async function espelharVinculo(
  alvo: { credenciamentoId: string } | null,
  cartao: CartaoDoEspelho,
  responsavelId: string | null,
  /**
   * contatoProprio: filial dela que divide o telefone com outro cartão; o contato desse telefone não é dela.
   * donosDaPlanilha: campos do cartão que vêm das planilhas da pasta de rede; o espelho não os regrava.
   */
  opcoes: { contatoProprio?: boolean; donosDaPlanilha?: string[] } = {},
): Promise<ResultadoDoEspelho> {
  if (alvo && opcoes.donosDaPlanilha?.length) cartao = semDonosDaPlanilha(cartao, new Set(opcoes.donosDaPlanilha));
  const agora = new Date();
  const usuarioId = usuarioAtualOuNulo()?.id ?? null;
  const gravacaoDe = (v: VinculoDb, contatoDaqui: ContatoDaPlataforma | null = null): Gravacao => {
    const plano = planejarEspelho(pontoDoVinculo(v), cartao, responsavelId, contatoDaqui);
    return {
      usuarioId,
      movimento: plano.movimento
        ? {
            para: plano.movimento.para,
            tipo: 'IMPORTACAO',
            motivo: MOTIVO_ESPELHO,
            observacao: plano.movimento.motivoSituacao,
            motivoSituacao: plano.movimento.motivoSituacao,
            classeMotivo: plano.movimento.classeMotivo,
          }
        : null,
      starlink: plano.starlink,
      vinculo: plano.vinculo,
    };
  };

  if (alvo) {
    const v = await prisma.credenciamento.findFirst({ where: { id: alvo.credenciamentoId, operacao: 'STARLINK' }, include: inclusao });
    if (!v) throw notFound('Cartão do espelho não encontrado');
    // Contato registrado aqui que ainda não chegou ao site: a ficha fica com ele (planejarEspelho).
    const contatoDaqui = await prisma.credenciamentoContato.findFirst({
      where: { credenciamentoId: v.id, idSiteAntigo: null },
      orderBy: [{ data: 'desc' }, { criadoEm: 'desc' }],
      select: { data: true, proximaAcao: true, proximaAcaoEm: true },
    });
    // Cidade/UF da ficha dela no contato e na conta (a UF do contato costuma vir do DDD do telefone).
    const noContato = enderecoDoEspelho({ cidade: v.contato.cidade, uf: v.contato.uf }, cartao.parceiro);
    const naConta = v.conta ? enderecoDoEspelho({ cidade: v.conta.cidade, uf: v.conta.uf }, cartao.parceiro) : {};
    const g: Gravacao = {
      ...gravacaoDe(v, contatoDaqui),
      auditoriaExtra: (Object.keys(noContato) as Array<'cidade' | 'uf'>).map((campo) => ({ campo, de: v.contato[campo], para: noContato[campo]! })),
    };
    const reativar = v.arquivadoEm != null;
    const mudaEndereco = Object.keys(noContato).length > 0 || Object.keys(naConta).length > 0;
    if (!g.movimento && auditoriaDaGravacao(v, g).length === 0 && !reativar && !mudaEndereco) return { id: v.id, resultado: 'SEM_MUDANCA' };
    await prisma.$transaction(async (tx) => {
      await liberarCodigoRevDoSite(tx, cartao.campos.codigoRev, v.id);
      await gravar(tx, v, g, agora);
      if (Object.keys(noContato).length) await tx.contact.update({ where: { id: v.contato.id }, data: noContato });
      if (v.conta && Object.keys(naConta).length) await tx.account.update({ where: { id: v.conta.id }, data: naConta });
      if (reativar) await tx.credenciamento.update({ where: { id: v.id }, data: { arquivadoEm: null } });
    });
    if (g.movimento && estagioIniciaCiclo(g.movimento.para)) await iniciarCicloSemFalhar(v.id);
    return { id: v.id, resultado: 'ATUALIZADO' };
  }

  const funil = await funilDaOperacao('STARLINK');
  const primeira = etapaInicial('STARLINK', funil);
  const p = cartao.parceiro;
  const input: CriarVinculoInput = {
    nome: p.nome,
    empresa: p.cnpj ? (p.empresa ?? p.nome) : undefined,
    cnpj: p.cnpj,
    telefone: p.telefone,
    email: p.email,
    cidade: p.cidade,
    uf: p.uf,
    ...(responsavelId ? { responsavelId } : {}),
  };
  const plano = await planejarParceiro(input, !opcoes.contatoProprio);
  await conferirSemVinculo('STARLINK', plano);
  let destino: EstagioDb | null = null;
  const id = await criarComPlano('STARLINK', funil.id, primeira.id, plano, input, {
    tipoHistorico: 'IMPORTACAO',
    origemTim: 'PLANILHA',
    depoisDeCriar: async (tx, novoId) => {
      // findFirst, não findUnique: a extensão de isolamento desvia o findUnique para fora da transação.
      const criado = await tx.credenciamento.findFirstOrThrow({ where: { id: novoId }, include: inclusao });
      const g = gravacaoDe(criado);
      destino = g.movimento?.para ?? null;
      await liberarCodigoRevDoSite(tx, cartao.campos.codigoRev, criado.id);
      await gravar(tx, criado, g, agora);
    },
  });
  if (destino && estagioIniciaCiclo(destino)) await iniciarCicloSemFalhar(id);
  return { id, resultado: 'CRIADO' };
}

// ---------------------------------------------------------------------------
// Planilhas da pasta de rede (manual 13)
// ---------------------------------------------------------------------------

/** O que a sincronização muda num cartão (ver `campo/planilhas/regras.ts`). */
export type AlteracoesDaPlanilha = {
  starlink: Partial<CamposStarlink>;
  conta: Partial<Record<'razaoSocial' | 'cnpj' | 'nomeFantasia' | 'inscricaoEstadual' | 'telefone' | 'email' | 'cep' | 'logradouro' | 'numero' | 'complemento' | 'cidade' | 'uf', string | null>>;
  contato: Partial<Record<'cidade' | 'uf', string>>;
  /** Campos que a planilha trouxe preenchidos: o espelho do site deixa de regravá-los. */
  donos: string[];
};

/**
 * Grava as alterações da planilha num cartão lido (na transação dada): campos
 * Starlink e etapa derivada (`planejarPlanilha`), conta e contato com auditoria,
 * e a lista de campos que passam a vir da planilha. Devolve o destino do
 * movimento, se houve.
 */
async function gravarAlteracoesDaPlanilha(tx: ClienteDeEscrita, v: VinculoDb, a: AlteracoesDaPlanilha, agora: Date): Promise<EstagioDb | null> {
  const plano = planejarPlanilha(pontoDoVinculo(v), a.starlink);
  const conta = v.conta ? soOQueMudou(v.conta as Record<string, unknown>, a.conta) : {};
  const contato = soOQueMudou(v.contato as Record<string, unknown>, a.contato);
  const g: Gravacao = {
    usuarioId: usuarioAtualOuNulo()?.id ?? null,
    movimento: plano.movimento
      ? {
          para: plano.movimento.para,
          tipo: 'IMPORTACAO',
          motivo: MOTIVO_PLANILHA_DEP,
          observacao: null,
          motivoSituacao: plano.movimento.motivoSituacao,
          classeMotivo: plano.movimento.classeMotivo,
        }
      : null,
    starlink: plano.starlink,
    auditoriaExtra: [
      ...Object.entries(conta).map(([campo, para]) => ({ campo: `conta.${campo}`, de: (v.conta as Record<string, unknown>)[campo] ?? null, para })),
      ...Object.entries(contato).map(([campo, para]) => ({ campo: `contato.${campo}`, de: (v.contato as Record<string, unknown>)[campo] ?? null, para })),
    ],
  };
  if (g.movimento || auditoriaDaGravacao(v, g).length > 0) await gravar(tx, v, g, agora);
  if (v.conta && Object.keys(conta).length) await tx.account.update({ where: { id: v.conta.id }, data: conta });
  if (Object.keys(contato).length) await tx.contact.update({ where: { id: v.contato.id }, data: contato });
  if (a.donos.length) {
    const atual = await tx.planilhaDono.findFirst({ where: { credenciamentoId: v.id }, select: { id: true, campos: true } });
    const campos = [...new Set([...(atual?.campos ?? []), ...a.donos])].sort();
    if (!atual) await tx.planilhaDono.create({ data: { credenciamentoId: v.id, campos } });
    else if (campos.length !== atual.campos.length) await tx.planilhaDono.update({ where: { id: atual.id }, data: { campos } });
  }
  return plano.movimento?.para ?? null;
}

/** Atualiza um cartão Starlink com o que a planilha mudou. Roda no contexto do usuário técnico. */
export async function atualizarDaPlanilha(credenciamentoId: string, a: AlteracoesDaPlanilha): Promise<void> {
  const agora = new Date();
  const v = await prisma.credenciamento.findFirst({ where: { id: credenciamentoId, operacao: 'STARLINK' }, include: inclusao });
  if (!v) throw notFound('Cartão da planilha não encontrado');
  const destino = await prisma.$transaction((tx) => gravarAlteracoesDaPlanilha(tx, v, a, agora));
  if (destino && estagioIniciaCiclo(destino)) await iniciarCicloSemFalhar(v.id);
}

/**
 * Empresa nova do consolidado (manual 13.2): nasce como a ficha nova da tela
 * (código REV, "Aguardando contato", responsável pelo território), com origem
 * Formulário, e recebe na mesma transação o que a planilha traz.
 */
export async function criarDaPlanilha(
  parceiro: { nome: string; empresa: string | null; cnpj?: string; telefone?: string; email?: string; cidade?: string; uf?: string },
  a: AlteracoesDaPlanilha,
): Promise<string> {
  const agora = new Date();
  const funil = await funilDaOperacao('STARLINK');
  const primeira = etapaInicial('STARLINK', funil);
  const input: CriarVinculoInput = {
    nome: parceiro.nome,
    empresa: parceiro.cnpj ? (parceiro.empresa ?? parceiro.nome) : undefined,
    cnpj: parceiro.cnpj,
    telefone: parceiro.telefone,
    email: parceiro.email,
    cidade: parceiro.cidade,
    uf: parceiro.uf,
    origemLead: 'FORMULARIO',
  };
  const plano = await planejarParceiro(input);
  await conferirSemVinculo('STARLINK', plano);
  let destino: EstagioDb | null = null;
  const id = await criarComPlano('STARLINK', funil.id, primeira.id, plano, input, {
    tipoHistorico: 'IMPORTACAO',
    origemTim: 'PLANILHA',
    fichaNova: true,
    depoisDeCriar: async (tx, novoId) => {
      // findFirst, não findUnique: a extensão de isolamento desvia o findUnique para fora da transação.
      const criado = await tx.credenciamento.findFirstOrThrow({ where: { id: novoId }, include: inclusao });
      destino = await gravarAlteracoesDaPlanilha(tx, criado, a, agora);
    },
  });
  if (destino && estagioIniciaCiclo(destino)) await iniciarCicloSemFalhar(id);
  return id;
}
