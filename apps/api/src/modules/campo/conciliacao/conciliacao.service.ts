/**
 * Conciliação do Campo Starlink: lista os pares de cartões parecidos que o
 * usuário enxerga (mesma carteira e operações da esteira), funde e recusa.
 *
 * Fundir não apaga nada: o cartão absorvido é ARQUIVADO (sai da esteira e do
 * mapa), suas notas e contatos do follow-up passam para o principal, e os campos
 * Starlink que o principal tem vazios são completados pelo caminho normal de
 * edição (trilho de etapas + auditoria). Os contatos e a empresa continuam no CRM.
 */
import { Prisma } from '@prisma/client';
import { AppError, badRequest, notFound } from '../../../lib/errors';
import { prisma } from '../../../lib/prisma';
import { organizacaoAtual, usuarioAtual } from '../../../lib/tenant';
import { numeroNormalizado } from '../../channels/whatsapp.modo';
import { invalidarCachesDaEsteira } from '../../esteira/cachesDaEsteira';
import { whereDaConsulta } from '../../esteira/consultas.service';
import { camposStarlinkDe } from '../../esteira/etapaDoVinculo';
import { parseFiltros } from '../../esteira/filtros';
import { semCamposEspelhados } from '../../esteira/importacao';
import { cartaoEspelhado, editarCampos } from '../../esteira/vinculos.service';
import {
  camposParaCompletar,
  chaveDoPar,
  escolherPrincipal,
  pontuar,
  encontrarPares,
  type FichaConciliacao,
  type ParConciliacao,
} from './conciliacao';

const selecao = {
  id: true,
  contatoId: true,
  contaId: true,
  responsavelId: true,
  proximaAcao: true,
  proximaAcaoEm: true,
  ultimoContatoEm: true,
  ultimaInteracaoEm: true,
  criadoEm: true,
  estagio: { select: { nome: true, ordem: true, tipoEtapa: true } },
  responsavel: { select: { nome: true } },
  contato: { select: { nome: true, telefone: true, cpf: true, email: true, cidade: true, uf: true, contaId: true } },
  conta: { select: { nome: true, razaoSocial: true, nomeFantasia: true, cnpj: true, telefone: true, email: true, cidade: true, uf: true, cep: true, logradouro: true, numero: true, complemento: true, bairro: true } },
  starlink: true,
} satisfies Prisma.CredenciamentoSelect;

type CartaoDb = Prisma.CredenciamentoGetPayload<{ select: typeof selecao }>;

export type CartaoConciliacao = {
  id: string;
  nome: string;
  contato: string;
  cnpj: string | null;
  telefone: string | null;
  email: string | null;
  cidade: string | null;
  uf: string | null;
  etapa: string;
  responsavel: string | null;
  origem: string | null;
  /** Campos do site dela, mostrados como na conciliação de lá. */
  idVsm: string | null;
  origemContato: string | null;
  statusComercial: string | null;
  criadoEm: string;
  ultimaInteracaoEm: string;
  /** Quantos campos Starlink estão preenchidos (ajuda a ver qual cadastro é mais completo). */
  camposPreenchidos: number;
};

export type ParDaTela = Omit<ParConciliacao, 'a' | 'b'> & { a: CartaoConciliacao; b: CartaoConciliacao };
export type RespostaConciliacao = { pares: ParDaTela[]; avaliados: number };

function ficha(v: CartaoDb): FichaConciliacao {
  const nomes = [v.conta?.nome, v.conta?.razaoSocial, v.conta?.nomeFantasia, v.contato.nome].filter((n): n is string => !!n?.trim());
  return {
    id: v.id,
    contatoId: v.contatoId,
    cpf: v.contato.cpf,
    cnpj: v.conta?.cnpj ?? null,
    idVsm: v.starlink?.idVsm ?? null,
    origemContato: v.starlink?.origemContato ?? v.starlink?.origemLead ?? null,
    camposPreenchidos: Object.values(camposStarlinkDe(v.starlink)).filter((x) => x != null).length,
    nomes,
    fantasia: v.conta?.nomeFantasia ?? null,
    telefones: [v.contato.telefone, v.conta?.telefone].filter((t): t is string => !!t),
    email: v.contato.email ?? v.conta?.email ?? null,
    cidade: v.contato.cidade ?? v.conta?.cidade ?? null,
    uf: v.contato.uf ?? v.conta?.uf ?? null,
    etapaOrdem: v.estagio.ordem,
    etapaSaida: v.estagio.tipoEtapa === 'SAIDA',
    ultimaInteracaoEm: v.ultimaInteracaoEm,
    criadoEm: v.criadoEm,
  };
}

function cartao(v: CartaoDb): CartaoConciliacao {
  const campos = camposStarlinkDe(v.starlink);
  return {
    id: v.id,
    nome: v.conta?.nome ?? v.contato.nome,
    contato: v.contato.nome,
    cnpj: v.conta?.cnpj ?? null,
    telefone: v.contato.telefone ?? v.conta?.telefone ?? null,
    email: v.contato.email ?? v.conta?.email ?? null,
    cidade: v.contato.cidade ?? v.conta?.cidade ?? null,
    uf: v.contato.uf ?? v.conta?.uf ?? null,
    etapa: v.estagio.nome,
    responsavel: v.responsavel?.nome ?? null,
    origem: campos.origemLead,
    idVsm: campos.idVsm,
    origemContato: campos.origemContato,
    statusComercial: campos.statusComercial,
    criadoEm: v.criadoEm.toISOString(),
    ultimaInteracaoEm: v.ultimaInteracaoEm.toISOString(),
    camposPreenchidos: Object.values(campos).filter((x) => x != null).length,
  };
}

async function cartoesVisiveis(ids?: string[]): Promise<CartaoDb[]> {
  const where = await whereDaConsulta('STARLINK', parseFiltros({}), new Date());
  return prisma.credenciamento.findMany({
    where: ids ? { AND: [where, { id: { in: ids } }] } : where,
    select: selecao,
  });
}

export async function listarConciliacao(): Promise<RespostaConciliacao> {
  const [cartoes, recusas, execucaoEspelho, importacoes] = await Promise.all([
    cartoesVisiveis(),
    prisma.conciliacaoDecisao.findMany({ where: { decisao: 'RECUSADO' }, select: { vinculoA: true, vinculoB: true } }),
    prisma.espelhoExecucao.findFirst({ where: { erro: null, simulacao: false }, orderBy: { iniciadaEm: 'desc' }, select: { ambiguos: true } }),
    // Sem filtro JSON no banco (forma nunca usada no projeto): os registros sem "ambiguos" são ignorados abaixo.
    prisma.registroEsteira.findMany({ where: { operacao: 'STARLINK', acao: 'IMPORTACAO' }, orderBy: { criadoEm: 'desc' }, take: 500, select: { detalhe: true } }),
  ]);
  const recusados = new Set(recusas.map((r) => chaveDoPar(r.vinculoA, r.vinculoB)));
  const porId = new Map(cartoes.map((c) => [c.id, c]));
  const pares = encontrarPares(cartoes.map(ficha), recusados);
  const adicionados = new Set(pares.map((p) => p.chave));
  const porCandidato = new Map<string, string[]>();
  const ambiguos = Array.isArray(execucaoEspelho?.ambiguos) ? execucaoEspelho.ambiguos as Array<{ candidatos?: unknown }> : [];
  for (const registro of importacoes) {
    const detalhe = registro.detalhe as { ambiguos?: Array<{ candidatos?: unknown }> } | null;
    if (Array.isArray(detalhe?.ambiguos)) ambiguos.push(...detalhe.ambiguos);
  }
  for (const amb of ambiguos) {
    const ids = Array.isArray(amb.candidatos) ? amb.candidatos.filter((id): id is string => typeof id === 'string' && porId.has(id)) : [];
    if (ids.length > 1) porCandidato.set(ids.join('|'), ids);
  }
  for (const ids of porCandidato.values()) for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
    const a = ids[i]!, b = ids[j]!, chave = chaveDoPar(a, b);
    if (adicionados.has(chave) || recusados.has(chave)) continue;
    if (pontuar(ficha(porId.get(a)!), ficha(porId.get(b)!)).sinais.idVsmDiferente) continue;
    const principal = escolherPrincipal(ficha(porId.get(a)!), ficha(porId.get(b)!));
    pares.push({ chave, a, b, score: 45, sinais: {}, decisivo: false, confianca: 'POSSIVEL', principal });
    adicionados.add(chave);
  }
  return {
    avaliados: cartoes.length,
    pares: pares.map((p) => ({ ...p, a: cartao(porId.get(p.a)!), b: cartao(porId.get(p.b)!) })),
  };
}

async function carregarPar(principalId: string, absorvidoId: string): Promise<[CartaoDb, CartaoDb]> {
  if (principalId === absorvidoId) throw badRequest('Escolha dois cartões diferentes');
  const achados = await cartoesVisiveis([principalId, absorvidoId]);
  const principal = achados.find((c) => c.id === principalId);
  const absorvido = achados.find((c) => c.id === absorvidoId);
  if (!principal || !absorvido) throw notFound('Cartão não encontrado (já fundido, arquivado ou fora da sua carteira)');
  return [principal, absorvido];
}

function diaIso(d: Date | null): string | null {
  return d ? d.toISOString().slice(0, 10) : null;
}

export async function fundirCartoes(principalId: string, absorvidoId: string, observacao: string | null): Promise<{ principalId: string }> {
  const [principal, absorvido] = await carregarPar(principalId, absorvidoId);
  if (pontuar(ficha(principal), ficha(absorvido)).sinais.idVsmDiferente) throw badRequest('Cadastros com IDs VSM diferentes não podem ser fundidos');
  const usuario = usuarioAtual();

  // 1) Completa o principal pelo caminho normal de edição (etapa derivada + auditoria).
  //    Se a edição for recusada, nada foi arquivado ainda.
  //    Principal copiado do site de prospecção: os campos de lá vêm do site (e a trava recusaria),
  //    então só completa os que são só da plataforma.
  const espelhado = await cartaoEspelhado(principal.id);
  const camposDoPrincipal = camposStarlinkDe(principal.starlink);
  const camposDoAbsorvido = camposStarlinkDe(absorvido.starlink);
  const todos = camposParaCompletar(camposDoPrincipal, camposDoAbsorvido);
  // Indicador comercial é agregado: uma venda em qualquer cadastro mantém o Sim.
  if (camposDoPrincipal.jaVendeu === true || camposDoAbsorvido.jaVendeu === true) todos.jaVendeu = true;
  const campos = espelhado ? semCamposEspelhados(todos) : todos;
  const herdaResponsavel = !principal.responsavelId && absorvido.responsavelId ? absorvido.responsavelId : undefined;
  const herdaAcao = !espelhado && !principal.proximaAcao && !principal.proximaAcaoEm && absorvido.proximaAcao && absorvido.proximaAcaoEm;
  if (Object.keys(campos).length > 0 || herdaResponsavel || herdaAcao) {
    try {
      await editarCampos('STARLINK', principal.id, {
        campos,
        ...(herdaResponsavel ? { responsavelId: herdaResponsavel } : {}),
        ...(herdaAcao ? { proximaAcao: absorvido.proximaAcao, proximaAcaoEm: diaIso(absorvido.proximaAcaoEm) } : {}),
        justificativa: 'Conciliação: dados completados pelo cadastro duplicado',
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      throw new AppError(409, 'CONCILIACAO_CAMPOS', `Não deu para completar os campos do cartão principal: ${msg}`);
    }
  }

  // 2) Move o histórico de conversa do absorvido, arquiva e registra a decisão.
  const agora = new Date();
  const origemPrincipal = String(principal.starlink?.origemContato ?? principal.starlink?.origemLead ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const origemAbsorvido = String(absorvido.starlink?.origemContato ?? absorvido.starlink?.origemLead ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const vsm = origemPrincipal.includes('vsm') && origemAbsorvido.includes('formulario') ? principal :
    origemAbsorvido.includes('vsm') && origemPrincipal.includes('formulario') ? absorvido : null;
  const [vinculoA, vinculoB] = principal.id < absorvido.id ? [principal.id, absorvido.id] : [absorvido.id, principal.id];
  const local = [absorvido.contato.cidade ?? absorvido.conta?.cidade, absorvido.contato.uf ?? absorvido.conta?.uf].filter(Boolean).join('/');
  const descricao = [
    absorvido.conta?.nome ?? absorvido.contato.nome,
    absorvido.conta?.nome ? `contato ${absorvido.contato.nome}` : null,
    absorvido.contato.telefone ? `tel. ${absorvido.contato.telefone}` : null,
    local || null,
  ]
    .filter(Boolean)
    .join(' · ');

  await prisma.$transaction(async (tx) => {
    // Libera a unicidade do cartão por conta antes de associar a conta canônica.
    await tx.credenciamento.update({ where: { id: absorvido.id }, data: { arquivadoEm: agora } });
    // Quando um formulário e um registro VSM são conciliados, o cadastro do VSM
    // é a fonte cadastral prioritária. Só copia valores informados.
    if (vsm) {
      const contato = vsm.contato;
      const conta = vsm.conta;
      if (vsm.contaId && vsm.contaId !== principal.contaId) {
        // O CNPJ é único: associar a conta VSM evita copiá-lo para outra conta.
        await tx.credenciamento.update({ where: { id: principal.id }, data: { contaId: vsm.contaId } });
        await tx.contact.update({ where: { id: principal.contatoId }, data: { contaId: vsm.contaId } });
      } else if (principal.contaId && conta) {
        const dadosConta = Object.fromEntries(Object.entries({
          nome: conta.nome, razaoSocial: conta.razaoSocial, nomeFantasia: conta.nomeFantasia,
          cnpj: conta.cnpj, telefone: conta.telefone, email: conta.email, cidade: conta.cidade,
          uf: conta.uf, cep: conta.cep, logradouro: conta.logradouro, numero: conta.numero,
          complemento: conta.complemento, bairro: conta.bairro,
        }).filter(([, valor]) => valor != null && String(valor).trim() !== ''));
        if (Object.keys(dadosConta).length) await tx.account.update({ where: { id: principal.contaId }, data: dadosConta });
      }
      const dadosContato = Object.fromEntries(Object.entries({
        nome: contato.nome, telefone: contato.telefone, email: contato.email, cidade: contato.cidade, uf: contato.uf,
      }).filter(([, valor]) => valor != null && String(valor).trim() !== ''));
      // O telefone normalizado acompanha (busca e casamento usam ele).
      if (typeof dadosContato.telefone === 'string') dadosContato.telefoneNormalizado = numeroNormalizado(dadosContato.telefone);
      if (Object.keys(dadosContato).length) await tx.contact.update({ where: { id: principal.contatoId }, data: dadosContato });
    }
    await tx.credenciamentoNota.updateMany({ where: { credenciamentoId: absorvido.id }, data: { credenciamentoId: principal.id } });
    await tx.credenciamentoContato.updateMany({ where: { credenciamentoId: absorvido.id }, data: { credenciamentoId: principal.id } });
    // A ficha do site de prospecção que era do absorvido passa a ser do principal: o espelho não recria o duplicado.
    await tx.espelhoVinculo.updateMany({ where: { credenciamentoId: absorvido.id }, data: { credenciamentoId: principal.id } });
    if (absorvido.ultimoContatoEm && (!principal.ultimoContatoEm || absorvido.ultimoContatoEm > principal.ultimoContatoEm)) {
      await tx.credenciamento.update({ where: { id: principal.id }, data: { ultimoContatoEm: absorvido.ultimoContatoEm } });
    }
    // A pessoa do cadastro duplicado sem empresa passa a constar na empresa do principal.
    if (!absorvido.contato.contaId && principal.contaId) {
      await tx.contact.update({ where: { id: absorvido.contatoId }, data: { contaId: principal.contaId } });
    }
    await tx.credenciamento.update({
      where: { id: absorvido.id },
      data: { arquivadoEm: agora, motivoSituacao: `Cadastro duplicado: fundido em ${principal.conta?.nome ?? principal.contato.nome}` },
    });
    await tx.credenciamentoAuditoria.createMany({
      data: [
        { credenciamentoId: principal.id, operacao: 'STARLINK', campo: 'conciliacao', de: Prisma.DbNull, para: { absorvido: absorvido.id, descricao }, usuarioId: usuario.id },
        { credenciamentoId: absorvido.id, operacao: 'STARLINK', campo: 'conciliacao', de: Prisma.DbNull, para: { fundidoEm: principal.id }, usuarioId: usuario.id },
      ],
    });
    await tx.credenciamentoNota.create({
      data: {
        credenciamentoId: principal.id,
        autorId: usuario.id,
        texto:
          `Cadastro duplicado fundido pela conciliação: ${descricao}. As notas e contatos do follow-up dele vieram para este cartão.` +
          (observacao ? ` Obs.: ${observacao}` : ''),
      },
    });
    await tx.conciliacaoDecisao.upsert({
      where: { organizacaoId_vinculoA_vinculoB: { organizacaoId: organizacaoAtual(), vinculoA, vinculoB } },
      create: { vinculoA, vinculoB, decisao: 'FUNDIDO', principalId: principal.id, usuarioId: usuario.id, observacao },
      update: { decisao: 'FUNDIDO', principalId: principal.id, usuarioId: usuario.id, observacao, criadoEm: agora },
    });
  });
  invalidarCachesDaEsteira();
  return { principalId: principal.id };
}

export async function recusarPar(aId: string, bId: string, observacao: string): Promise<void> {
  await carregarPar(aId, bId);
  const usuario = usuarioAtual();
  const [vinculoA, vinculoB] = aId < bId ? [aId, bId] : [bId, aId];
  await prisma.conciliacaoDecisao.upsert({
    where: { organizacaoId_vinculoA_vinculoB: { organizacaoId: organizacaoAtual(), vinculoA, vinculoB } },
    create: { vinculoA, vinculoB, decisao: 'RECUSADO', usuarioId: usuario.id, observacao },
    update: { decisao: 'RECUSADO', usuarioId: usuario.id, observacao },
  });
}
