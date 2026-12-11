/**
 * Lógica da gaveta do vínculo — pura, sem React (testada com vitest).
 * Tri-estado: `null` = não respondido, nunca NÃO; toda comparação é explícita.
 */
import type { CamposStarlink, ColunaEsteira, EstruturaEsteira, SituacaoCadastroStarlink, TipoHistoricoEsteira, VinculoDetalhe } from '../../lib/esteiraTypes';

/** Tons de pílula que o tema escuro remapeia (index.css). */
export type TomPilula = 'vermelho' | 'verde' | 'cinza' | 'roxo' | 'azul' | 'ambar';
export const CLASSE_DO_TOM: Record<TomPilula, string> = {
  vermelho: 'bg-red-50 text-red-700',
  verde: 'bg-emerald-50 text-emerald-700',
  cinza: 'bg-slate-100 text-slate-600',
  roxo: 'bg-violet-50 text-violet-700',
  azul: 'bg-blue-50 text-blue-700',
  ambar: 'bg-amber-50 text-amber-700',
};
/** Cores da Situação do cadastro no site de prospecção (manual 2.4). */
export const TOM_SITUACAO_CADASTRO: Record<SituacaoCadastroStarlink, TomPilula> = {
  CHAVE_PIX: 'azul',
  INAPTO_CNAE: 'vermelho',
  CADASTRO_VSM: 'ambar',
  PRONTO: 'verde',
  NAO_CADASTRADO: 'cinza',
  OUTRO: 'roxo',
};

/** Botão SIM/NÃO: clicar no valor ativo volta a vazio (`null`). */
export function proximoTriEstado(atual: boolean | null, clicado: boolean): boolean | null {
  return atual === clicado ? null : clicado;
}

/** O campo da operação (`campos.<nome>`) é editável segundo a estrutura. */
export function campoEditavel(colunas: ColunaEsteira[], nome: string): boolean {
  return colunas.some((c) => c.editavel && c.campo === `campos.${nome}`);
}

/** Campo da auditoria que guarda a justificativa (`auditoria.ts` da API). */
export const CAMPO_JUSTIFICATIVA = '_justificativa';

const ROTULOS_FIXOS: Record<string, string> = {
  [CAMPO_JUSTIFICATIVA]: 'Justificativa',
  responsavelId: 'Responsável',
  observacoes: 'Observações',
  motivoSituacao: 'Motivo da situação',
  classeMotivo: 'Classe do motivo',
};

const ROTULOS_VENDEDOR: Record<string, string> = { nome: 'Nome', cpf: 'CPF', telefone: 'Telefone', status: 'Situação' };
const VALORES_FIXOS: Record<string, string> = {
  ATIVO: 'Ativo',
  INATIVO: 'Inativo',
  RECUPERAVEL: 'Recuperável',
  DEFINITIVO: 'Definitivo',
};

/** Coluna da estrutura que corresponde ao campo gravado na auditoria. */
const colunaDoCampo = (campo: string, colunas: ColunaEsteira[]) =>
  colunas.find((c) => c.campo === campo || c.campo === `campos.${campo}`) ?? colunas.find((c) => c.chave === campo);

/** Rótulo de uma linha de auditoria; `vendedores.<id>.<campo>` vira "Vendedor <nome>: <campo>". */
export function rotuloDoCampoAuditado(
  campo: string,
  colunas: ColunaEsteira[],
  vendedores: ReadonlyArray<{ id: string; nome: string }>,
): string {
  const vendedor = /^vendedores\.([^.]+)\.(.+)$/.exec(campo);
  if (vendedor) {
    const nome = vendedores.find((v) => v.id === vendedor[1])?.nome;
    return `Vendedor ${nome ?? '(removido)'}: ${ROTULOS_VENDEDOR[vendedor[2]!] ?? vendedor[2]}`;
  }
  return ROTULOS_FIXOS[campo] ?? colunaDoCampo(campo, colunas)?.rotulo ?? campo;
}

const ISO = /^\d{4}-\d{2}-\d{2}T/;

export const dataCurta = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
export const dataHora = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });

/** Valor legível de uma linha de auditoria. */
export function formatarValorAuditado(
  campo: string,
  valor: unknown,
  colunas: ColunaEsteira[],
  nomes: ReadonlyMap<string, string>,
): string {
  if (valor === null || valor === undefined || valor === '') return '—';
  if (valor === true) return 'Sim';
  if (valor === false) return 'Não';
  if (campo === 'responsavelId' && typeof valor === 'string') return nomes.get(valor) ?? 'Outro usuário';
  if (typeof valor === 'string') {
    const opcao = colunaDoCampo(campo, colunas)?.opcoes?.find((o) => o.valor === valor);
    if (opcao) return opcao.rotulo;
    if (VALORES_FIXOS[valor]) return VALORES_FIXOS[valor];
    if (ISO.test(valor) && !Number.isNaN(Date.parse(valor))) return dataCurta(valor);
    return valor;
  }
  return typeof valor === 'number' ? String(valor) : JSON.stringify(valor);
}

export type LinhaAuditoria = VinculoDetalhe['auditoria'][number];
export type GrupoAuditoria = {
  chave: string;
  criadoEm: string;
  usuarioId: string | null;
  justificativa: string | null;
  mudancas: LinhaAuditoria[];
};

/**
 * Uma gravação gera várias linhas no mesmo instante (uma por campo, mais a
 * `_justificativa`): agrupa por instante e usuário, mantendo a ordem recebida.
 */
export function agruparAuditoria(linhas: LinhaAuditoria[]): GrupoAuditoria[] {
  const grupos = new Map<string, GrupoAuditoria>();
  for (const l of linhas) {
    const chave = `${l.criadoEm}|${l.usuarioId ?? ''}`;
    let g = grupos.get(chave);
    if (!g) {
      g = { chave, criadoEm: l.criadoEm, usuarioId: l.usuarioId, justificativa: null, mudancas: [] };
      grupos.set(chave, g);
    }
    if (l.campo === CAMPO_JUSTIFICATIVA) g.justificativa = typeof l.para === 'string' ? l.para : String(l.para ?? '');
    else g.mudancas.push(l);
  }
  return [...grupos.values()];
}

export const ROTULO_TIPO_HISTORICO: Record<TipoHistoricoEsteira, string> = {
  MOVIMENTO: 'Movimento',
  EXCECAO: 'Exceção',
  AUTOMATICO: 'Automático',
  SAIDA: 'Saída',
  REATIVACAO: 'Reativação',
  IMPORTACAO: 'Importação',
  CORRECAO: 'Correção',
};

// ---------------------------------------------------------------------------
// Cartão do site de prospecção (espelho)
// ---------------------------------------------------------------------------

/** Aviso da ficha de um cartão espelhado (o mesmo texto do 409 `CAMPO_ESPELHADO` da API). */
export const AVISO_ESPELHO = 'Este dado vem do site de prospecção: altere lá, a plataforma copia em até 30 minutos.';
/**
 * Cartão espelhado: o contato se registra aqui também (como no site), mas não sobe para o
 * site; a próxima ação dele vale enquanto ele for o contato mais recente.
 */
export const AVISO_CONTATO_ESPELHO =
  'Este parceiro vem do site de prospecção. O contato registrado aqui fica na plataforma (não vai para o site) e a próxima ação dele vale enquanto for o contato mais recente. Para só mudar a data, registre um contato.';

/** Campo travado na ficha: cartão espelhado e campo que o espelho grava. */
export function travadoPeloEspelho(detalhe: Pick<VinculoDetalhe, 'espelhado'>, estrutura: Pick<EstruturaEsteira, 'camposEspelhados'>, nome: string): boolean {
  return detalhe.espelhado === true && (estrutura.camposEspelhados ?? []).includes(nome);
}

type ItemDoSite = { rotulo: string; valor: string };
type CampoDoSite = [keyof CamposStarlink, string];

const SECOES_DO_SITE: ReadonlyArray<{ titulo: string; campos: CampoDoSite[] }> = [
  {
    titulo: 'Comercial',
    campos: [
      ['statusComercial', 'Status comercial'],
      ['statusVsm', 'Status VSM'],
      ['pendenciaVsm', 'Pendência VSM'],
      ['canal', 'Canal'],
      ['prioridade', 'Prioridade'],
      ['interesseParceiro', 'Interesse'],
      ['idVsm', 'ID VSM'],
      ['codigoRev', 'Código REV'],
    ],
  },
  {
    titulo: 'Perfil',
    campos: [
      ['capacidadeVendasMes', 'Capacidade de vendas/mês'],
      ['jaStarlink', 'Já vende Starlink'],
      ['expAntenas', 'Experiência com antenas'],
      ['equipeTecnica', 'Equipe técnica'],
      ['lojaFisica', 'Loja física'],
      ['qtdFiliais', 'Filiais'],
      ['possuiEstoque', 'Possui estoque'],
      ['produtos', 'Produtos'],
      ['microrregiao', 'Microrregião'],
      ['siteInstagram', 'Site / Instagram'],
      ['inscricaoEstadual', 'Inscrição estadual'],
    ],
  },
  {
    titulo: 'Contato do parceiro',
    campos: [
      ['respNome', 'Nome'],
      ['respCargo', 'Cargo'],
      ['respTelefone', 'Telefone'],
      ['respWhatsapp', 'WhatsApp'],
      ['respEmail', 'E-mail'],
    ],
  },
  {
    titulo: 'Funil no site',
    campos: [
      ['dataLead', 'Data do lead'],
      ['dataApresentacao', 'Data da apresentação'],
      ['dataInteresse', 'Data do interesse'],
      ['dataCadastro', 'Data do cadastro'],
      ['dataInicioCred', 'Início do credenciamento'],
      ['dataCred', 'Credenciado em'],
      ['dataPrimeiraVenda', 'Primeira venda'],
      ['dataUltimaVenda', 'Última venda'],
      ['ativacoesMes', 'Ativações no mês'],
      ['ativacoesAcum', 'Ativações acumuladas'],
      ['responsavelTexto', 'Responsável no site'],
    ],
  },
];

const DATA_ISO = /^(\d{4})-(\d{2})-(\d{2})/;

/** Valor para leitura: Sim/Não, data `dd/mm/aaaa` (o dia gravado, sem fuso), número e texto; vazio → nulo. */
function textoDoSite(campo: keyof CamposStarlink, v: unknown): string | null {
  if (v == null || v === '') return null;
  if (typeof v === 'boolean') return v ? 'Sim' : 'Não';
  if (typeof v === 'number') return String(v);
  const s = String(v);
  const m = String(campo).startsWith('data') ? DATA_ISO.exec(s) : null;
  return m ? `${m[3]}/${m[2]}/${m[1]}` : s;
}

/** Blocos "do site de prospecção" da ficha: só os itens preenchidos; bloco vazio some. */
export function secoesDoSite(c: CamposStarlink): Array<{ titulo: string; itens: ItemDoSite[] }> {
  return SECOES_DO_SITE.flatMap(({ titulo, campos }) => {
    const itens = campos.flatMap(([campo, rotulo]) => {
      const valor = textoDoSite(campo, c[campo]);
      return valor == null ? [] : [{ rotulo, valor }];
    });
    return itens.length ? [{ titulo, itens }] : [];
  });
}
