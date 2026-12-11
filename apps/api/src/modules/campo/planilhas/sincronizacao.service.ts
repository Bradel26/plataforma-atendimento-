/**
 * Sincronização com as planilhas da pasta de rede (manual 13): o agente num
 * computador da Bradel envia o consolidado oficial e a planilha Vivensis; aqui
 * cada linha é casada com o cartão Starlink e recebe as regras de
 * `regras.ts`. Roda dentro do tenant e do usuário técnico (ver
 * `planilhas.agente.ts`). Com `gravar=false` calcula tudo e só registra a
 * `PlanilhaSincronizacao` (campos que mudariam e exemplos, para conferir).
 *
 * Casamento, como no site (manual 12.3 e 13.3): CNPJ; depois ID VSM; depois
 * nome + UF + cidade (no consolidado, só contra cartões sem CNPJ). Mais de um
 * cartão = ambíguo: nada é gravado e a linha vai para as pendências.
 */
import { createHash } from 'node:crypto';
import { AppError } from '../../../lib/errors';
import { prisma } from '../../../lib/prisma';
import type { CamposStarlink } from '../../esteira/starlink';
import { atualizarDaPlanilha, criarDaPlanilha } from '../../esteira/vinculos.service';
import { abrirLivro, lerAba } from './leitura';
import {
  alteracoesDaCapilaridade,
  alteracoesDaInstaladora,
  alteracoesDoConsolidado,
  idVsmDe,
  lerCapilaridade,
  lerConsolidado,
  lerInstaladoras,
  semMudanca,
  type Alteracoes,
  type CartaoAtual,
  type ContaDaPlanilha,
} from './regras';

export type TipoPlanilha = 'CONSOLIDADO' | 'VIVENSIS';

export type ResumoPlanilha = {
  arquivo: TipoPlanilha;
  nomeArquivo: string;
  simulacao: boolean;
  /** O mesmo arquivo (mesma impressão) já tinha sido processado: nada foi feito. */
  repetido: boolean;
  linhas: number;
  criados: number;
  atualizados: number;
  semMudanca: number;
  naoEncontrados: number;
  pendencias: number;
  campos: Record<string, number>;
};

type Pendencia = { linha: number; nome: string | null; motivo: string; candidatos?: string[] };
type Exemplo = { cartao: string | null; nome: string | null; campo: string; de: unknown; para: unknown };

/** Exemplos guardados por campo (para conferir a regra sem guardar a base inteira). */
const EXEMPLOS_POR_CAMPO = 3;
const MAX_PENDENCIAS = 200;

export const impressaoDe = (buffer: Buffer) => createHash('sha256').update(buffer).digest('hex');

const normal = (s: string | null | undefined) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const selecao = {
  id: true,
  conta: {
    select: { cnpj: true, nome: true, razaoSocial: true, nomeFantasia: true, inscricaoEstadual: true, telefone: true, email: true, cep: true, logradouro: true, numero: true, complemento: true, cidade: true, uf: true },
  },
  contato: { select: { nome: true, cidade: true, uf: true } },
  starlink: true,
} as const;

type CartaoDb = {
  id: string;
  conta: (ContaDaPlanilha & { nome: string }) | null;
  contato: { nome: string; cidade: string | null; uf: string | null };
  starlink: (Partial<CamposStarlink> & { credenciamentoId?: string }) | null;
};

/** Índices de casamento sobre os cartões Starlink ativos. */
class Cartoes {
  private porCnpj = new Map<string, CartaoDb[]>();
  private porIdVsm = new Map<string, CartaoDb[]>();
  private porNome = new Map<string, CartaoDb[]>();

  constructor(cartoes: CartaoDb[]) {
    for (const c of cartoes) this.indexar(c);
  }

  private static juntar(m: Map<string, CartaoDb[]>, chave: string | null, c: CartaoDb) {
    if (!chave) return;
    const l = m.get(chave) ?? [];
    if (!l.includes(c)) l.push(c);
    m.set(chave, l);
  }

  static chaveDoNome(nome: string | null | undefined, uf: string | null | undefined, cidade: string | null | undefined): string | null {
    const n = normal(nome);
    const u = (uf ?? '').trim().toUpperCase();
    const ci = normal(cidade);
    return n && u && ci ? `${n}|${u}|${ci}` : null;
  }

  indexar(c: CartaoDb) {
    Cartoes.juntar(this.porCnpj, c.conta?.cnpj ?? null, c);
    Cartoes.juntar(this.porIdVsm, idVsmDe(c.starlink?.idVsm ?? null), c);
    const uf = c.conta?.uf ?? c.contato.uf;
    const cidade = c.conta?.cidade ?? c.contato.cidade;
    for (const nome of [c.conta?.razaoSocial, c.conta?.nome, c.conta?.nomeFantasia, c.contato.nome]) Cartoes.juntar(this.porNome, Cartoes.chaveDoNome(nome, uf, cidade), c);
  }

  cnpj = (cnpj: string | null) => (cnpj ? (this.porCnpj.get(cnpj) ?? []) : []);
  idVsm = (id: string | null) => (id ? (this.porIdVsm.get(id) ?? []) : []);
  nome = (nomes: Array<string | null>, uf: string | null, cidade: string | null, filtro: (c: CartaoDb) => boolean) => {
    const achados = new Set<CartaoDb>();
    for (const n of nomes) for (const c of this.porNome.get(Cartoes.chaveDoNome(n, uf, cidade) ?? '') ?? []) if (filtro(c)) achados.add(c);
    return [...achados];
  };
}

const atualDe = (c: CartaoDb): CartaoAtual => ({ starlink: c.starlink ?? {}, conta: c.conta, contato: c.contato });

/** Depois de gravar, o cartão em memória fica como o banco (duas abas podem tocar o mesmo cartão). */
function aplicarNaMemoria(c: CartaoDb, a: Alteracoes) {
  c.starlink = { ...(c.starlink ?? {}), ...a.starlink };
  if (c.conta) c.conta = { ...c.conta, ...a.conta };
  c.contato = { ...c.contato, ...a.contato };
}

export async function sincronizarPlanilha(
  tipo: TipoPlanilha,
  arquivo: { buffer: Buffer; nome: string },
  opcoes: { gravar: boolean; forcar?: boolean },
): Promise<ResumoPlanilha> {
  const simulacao = !opcoes.gravar;
  const impressao = impressaoDe(arquivo.buffer);
  const r: ResumoPlanilha = {
    arquivo: tipo, nomeArquivo: arquivo.nome, simulacao, repetido: false,
    linhas: 0, criados: 0, atualizados: 0, semMudanca: 0, naoEncontrados: 0, pendencias: 0, campos: {},
  };

  // O mesmo arquivo de novo não é reprocessado (a simulação não conta para quem vai gravar).
  if (!opcoes.forcar) {
    const ultima = await prisma.planilhaSincronizacao.findFirst({
      where: { arquivo: tipo, erro: null, terminadaEm: { not: null } },
      orderBy: { iniciadaEm: 'desc' },
      select: { impressao: true, simulacao: true },
    });
    if (ultima && ultima.impressao === impressao && (!ultima.simulacao || simulacao)) return { ...r, repetido: true };
  }

  const pendencias: Pendencia[] = [];
  const exemplos: Exemplo[] = [];
  const porCampo = new Map<string, number>();
  const execucao = await prisma.planilhaSincronizacao.create({ data: { arquivo: tipo, nomeArquivo: arquivo.nome.slice(0, 200), impressao, simulacao } });
  const fechar = (erro: string | null) =>
    prisma.planilhaSincronizacao.update({
      where: { id: execucao.id },
      data: {
        terminadaEm: new Date(),
        linhas: r.linhas, criados: r.criados, atualizados: r.atualizados, semMudanca: r.semMudanca, naoEncontrados: r.naoEncontrados,
        pendencias: pendencias.slice(0, MAX_PENDENCIAS), campos: r.campos, exemplos: exemplos as unknown as object[], erro,
      },
    });

  const anotar = (c: CartaoDb | null, nome: string | null, a: Alteracoes, novo: boolean) => {
    const antes = c ? atualDe(c) : null;
    const lista: Array<[string, unknown, unknown]> = [
      ...Object.entries(a.starlink).map(([k, v]): [string, unknown, unknown] => [`starlink.${k}`, antes ? (antes.starlink as Record<string, unknown>)[k] : null, v]),
      ...Object.entries(a.conta).map(([k, v]): [string, unknown, unknown] => [`conta.${k}`, antes?.conta ? (antes.conta as Record<string, unknown>)[k] : null, v]),
      ...Object.entries(a.contato).map(([k, v]): [string, unknown, unknown] => [`contato.${k}`, antes ? (antes.contato as Record<string, unknown>)[k] : null, v]),
    ];
    for (const [campo, de, para] of lista) {
      if (novo) continue;
      const n = (porCampo.get(campo) ?? 0) + 1;
      porCampo.set(campo, n);
      if (n <= EXEMPLOS_POR_CAMPO) exemplos.push({ cartao: c?.id ?? null, nome, campo, de: de ?? null, para: para ?? null });
    }
    if (novo && exemplos.filter((e) => e.campo === '(novo)').length < 20) exemplos.push({ cartao: null, nome, campo: '(novo)', de: null, para: null });
  };

  // Campos que já são da planilha em cada cartão: sem mudança e sem dono novo, o cartão nem é relido.
  const donosDe = new Map((await prisma.planilhaDono.findMany({ select: { credenciamentoId: true, campos: true } })).map((d) => [d.credenciamentoId, new Set(d.campos)]));

  const pendente = (p: Pendencia) => {
    r.pendencias += 1;
    pendencias.push(p);
  };

  /** Atualiza (ou simula) um cartão achado. */
  const atualizar = async (c: CartaoDb, nome: string | null, linha: number, a: Alteracoes) => {
    if (semMudanca(a)) {
      r.semMudanca += 1;
      // Os donos ainda podem ser novos (o valor já era o da planilha).
      const ja = donosDe.get(c.id) ?? new Set<string>();
      if (!simulacao && a.donos.some((d) => !ja.has(d))) {
        await atualizarDaPlanilha(c.id, a);
        donosDe.set(c.id, new Set([...ja, ...a.donos]));
      }
      return;
    }
    try {
      if (!simulacao) {
        await atualizarDaPlanilha(c.id, a);
        donosDe.set(c.id, new Set([...(donosDe.get(c.id) ?? []), ...a.donos]));
      }
      anotar(c, nome, a, false);
      aplicarNaMemoria(c, a);
      r.atualizados += 1;
    } catch (erro) {
      if (!(erro instanceof AppError)) throw erro;
      pendente({ linha, nome, motivo: erro.message });
    }
  };

  try {
    const livro = await abrirLivro(arquivo);
    const cartoesDb = (await prisma.credenciamento.findMany({ where: { operacao: 'STARLINK', arquivadoEm: null }, select: selecao })) as unknown as CartaoDb[];
    const cartoes = new Cartoes(cartoesDb);

    if (tipo === 'CONSOLIDADO') {
      const aba = lerAba(livro, 'Sheet1') ?? (livro.worksheets[0] ? lerAba(livro, livro.worksheets[0].name) : null);
      if (!aba) throw new AppError(400, 'PLANILHA_SEM_ABA', 'O consolidado não tem a aba de formulários (Sheet1)');
      const linhas = lerConsolidado(aba);
      if (!linhas.length) throw new AppError(400, 'PLANILHA_VAZIA', 'O consolidado veio sem nenhuma linha de formulário');
      r.linhas = linhas.length;
      const casar = (l: (typeof linhas)[number]) => {
        let achados = cartoes.cnpj(l.cnpj);
        if (!achados.length) achados = cartoes.idVsm(l.idVsm);
        if (!achados.length) achados = cartoes.nome([l.razaoSocial, l.nomeFantasia], l.uf, l.cidade, (c) => !c.conta?.cnpj);
        return achados;
      };
      // Duas linhas (CNPJs diferentes) no mesmo cartão trocariam os dados entre si a cada envio.
      const casamentos = linhas.map(casar);
      const linhasPorCartao = new Map<string, number[]>();
      casamentos.forEach((achados, i) => {
        if (achados.length === 1) linhasPorCartao.set(achados[0]!.id, [...(linhasPorCartao.get(achados[0]!.id) ?? []), linhas[i]!.numero]);
      });
      for (const [i, l] of linhas.entries()) {
        const nome = l.nomeFantasia ?? l.razaoSocial;
        // Sem cartão no começo: pode ter sido criado por uma linha de cima com a mesma chave.
        const achados = casamentos[i]!.length ? casamentos[i]! : casar(l);
        if (achados.length > 1) {
          pendente({ linha: l.numero, nome, motivo: 'Mais de um cartão corresponde: resolva na Conciliação', candidatos: achados.map((c) => c.id) });
          continue;
        }
        const outras = achados.length === 1 ? (linhasPorCartao.get(achados[0]!.id) ?? []).filter((n) => n !== l.numero) : [];
        if (outras.length) {
          pendente({ linha: l.numero, nome, motivo: `A linha ${outras.join(', ')} do consolidado cai no mesmo cartão: confira o CNPJ e o ID VSM`, candidatos: [achados[0]!.id] });
          continue;
        }
        if (achados.length === 1) {
          await atualizar(achados[0]!, nome, l.numero, alteracoesDoConsolidado(l, atualDe(achados[0]!)));
          continue;
        }
        // Empresa nova (manual 13.2).
        if (!nome) {
          pendente({ linha: l.numero, nome: null, motivo: 'Linha sem razão social e sem nome fantasia' });
          continue;
        }
        const vazio: CartaoAtual = { starlink: {}, conta: null, contato: { cidade: null, uf: null } };
        const a = alteracoesDoConsolidado(l, vazio);
        try {
          if (!simulacao) {
            const id = await criarDaPlanilha(
              {
                nome,
                empresa: l.razaoSocial,
                ...(l.cnpj ? { cnpj: l.cnpj } : {}),
                ...(l.whatsapp ?? l.telefone ? { telefone: (l.whatsapp ?? l.telefone)! } : {}),
                ...(l.email ? { email: l.email } : {}),
                ...(l.cidade ? { cidade: l.cidade } : {}),
                ...(l.uf ? { uf: l.uf } : {}),
              },
              a,
            );
            // Outra linha com a mesma chave no arquivo cai neste cartão.
            const criado = (await prisma.credenciamento.findFirst({ where: { id }, select: selecao })) as unknown as CartaoDb | null;
            if (criado) cartoes.indexar(criado);
          }
          anotar(null, nome, a, true);
          r.criados += 1;
        } catch (erro) {
          if (!(erro instanceof AppError)) throw erro;
          pendente({ linha: l.numero, nome, motivo: erro.message });
        }
      }
    } else {
      const capilaridade = lerAba(livro, 'Capilaridade-vsm');
      const instaladoras = lerAba(livro, 'Instaladoras-wfm');
      if (!capilaridade) throw new AppError(400, 'PLANILHA_SEM_ABA', 'A planilha Vivensis não tem a aba Capilaridade-vsm');
      const linhasCap = lerCapilaridade(capilaridade);
      if (!linhasCap.length) throw new AppError(400, 'PLANILHA_VAZIA', 'A aba Capilaridade-vsm veio sem linhas');
      const linhasIns = instaladoras ? lerInstaladoras(instaladoras) : [];
      r.linhas = linhasCap.length + linhasIns.length;
      // Capilaridade-vsm: é a que manda. Não cria ficha (manual 13.3).
      for (const l of linhasCap) {
        let achados = cartoes.idVsm(l.idVsm);
        if (!achados.length) achados = cartoes.nome([l.empresa], l.uf, l.municipio, (c) => !idVsmDe(c.starlink?.idVsm ?? null));
        if (achados.length > 1) {
          pendente({ linha: l.numero, nome: l.empresa, motivo: `ID VSM ${l.idVsm} corresponde a mais de um cartão`, candidatos: achados.map((c) => c.id) });
          continue;
        }
        if (!achados.length) {
          r.naoEncontrados += 1;
          continue;
        }
        await atualizar(achados[0]!, l.empresa, l.numero, alteracoesDaCapilaridade(l, atualDe(achados[0]!)));
      }
      // Instaladoras-wfm: só completa o responsável; empresa que não é nossa é ignorada.
      for (const l of linhasIns) {
        const achados = cartoes.cnpj(l.cnpj);
        if (achados.length !== 1) continue;
        await atualizar(achados[0]!, null, l.numero, alteracoesDaInstaladora(l, atualDe(achados[0]!)));
      }
    }

    r.campos = Object.fromEntries([...porCampo].sort(([a], [b]) => a.localeCompare(b)));
    await fechar(null);
    return r;
  } catch (erro) {
    r.campos = Object.fromEntries(porCampo);
    const mensagem = erro instanceof Error ? erro.message : String(erro);
    await fechar(mensagem.slice(0, 500)).catch(() => undefined);
    throw erro;
  }
}
