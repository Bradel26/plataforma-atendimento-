import {
  DepTim,
  FaixaPotencialStarlink,
  MotivoPerdaStarlink,
  OrigemLeadStarlink,
  SegmentoStarlink,
  SituacaoCadastroStarlink,
  StatusItemTim,
  StatusVendedor,
  TipoCaptacao,
  VivensisStatus,
} from '@prisma/client';
import { z } from 'zod';
import { cnpjValido } from '../crm/cnpj';
import { ETAPAS } from './catalogo';
import { TIPOS_CONTATO, diaValido } from './followup';
import { CANAIS_SITE, PENDENCIAS_VSM, STATUS_COMERCIAL, STATUS_VSM_SITE } from './starlink';

/** Texto de uma lista fechada do site de prospecção (vazio limpa). Fora da lista quebraria filtros e cores. */
const daLista = (valores: Record<string, string>) => {
  const aceitos = new Set(Object.values(valores));
  return z
    .string()
    .trim()
    .transform((v) => v || null)
    .refine((v) => v === null || aceitos.has(v), { message: `Use um destes: ${[...aceitos].join(', ')}` })
    .nullable()
    .optional();
};
const PRIORIDADES = { ALTA: 'Alta', MEDIA: 'Média', BAIXA: 'Baixa' };
const INTERESSES = { SIM: 'Sim', TALVEZ: 'Talvez', A_AVALIAR: 'A avaliar', NAO: 'Não' };

const digitos = (v: string) => v.replace(/\D/g, '');

const CHAVES = [...ETAPAS.TIM, ...ETAPAS.STARLINK].map((e) => e.chave) as [string, ...string[]];

/**
 * Cadastro manual de um vínculo. O parceiro vem de um contato existente
 * (`contatoId`) ou é achado/criado pelos dados: CNPJ → conta; CPF/telefone → contato.
 */
export const criarVinculoSchema = z
  .object({
    contatoId: z.string().uuid().optional(),
    contaId: z.string().uuid().nullable().optional(),
    /** Nome da pessoa (contato). */
    nome: z.string().trim().min(2, 'Nome muito curto').max(160).optional(),
    /** Nome da empresa, quando o CNPJ cria uma conta nova; sem ele, usa `nome`. */
    empresa: z.string().trim().min(2, 'Nome da empresa muito curto').max(160).optional(),
    cnpj: z.string().trim().transform(digitos).refine(cnpjValido, 'Informe um CNPJ válido').optional(),
    cpf: z
      .string()
      .trim()
      .transform(digitos)
      .refine((v) => v.length === 11, 'Informe um CPF válido')
      .optional(),
    telefone: z.string().trim().min(8, 'Telefone inválido').max(30).optional().refine((v) => {
      if (!v) return true;
      const n = v.replace(/\D/g, '');
      // O 55 colado na frente sai, como no site (manual 2.7).
      const s = (n.length === 12 || n.length === 13) && n.startsWith('55') ? n.slice(2) : n;
      return s.length === 10 || (s.length === 11 && s[2] === '9');
    }, 'Telefone inválido. Use DDD + número; celular deve ter 9 após o DDD.'),
    email: z.string().trim().email('E-mail inválido').max(160).optional(),
    cidade: z.string().trim().max(120).optional(),
    uf: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{2}$/, 'UF inválida')
      .optional(),
    responsavelId: z.string().uuid().nullable().optional(),
    observacoes: z.string().trim().max(2000).nullable().optional(),
    /** Só Starlink: como o lead chegou (etiqueta, não etapa). */
    tipoCaptacao: z.nativeEnum(TipoCaptacao).optional(),
    /** Só Starlink: origem do contato (manual 2.2). Sem ela, "Prospecção comercial (consultor)", como no site. */
    origemLead: z.nativeEnum(OrigemLeadStarlink).optional(),
  })
  .refine((d) => d.contatoId || d.nome || d.empresa, {
    message: 'Informe o contato ou o nome do parceiro',
    path: ['nome'],
  });

export const moverVinculoSchema = z.object({
  paraChave: z.enum(CHAVES),
  justificativa: z.string().trim().max(1000).optional(),
  motivo: z.string().trim().max(500).optional(),
  motivoPerda: z.nativeEnum(MotivoPerdaStarlink).optional(),
});

/** Texto opcional: vazio vira nulo (limpa o campo). */
const textoOpcional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null)
    .nullable()
    .optional();

const triEstado = z.boolean().nullable().optional();
const dataOpcional = z.coerce.date().nullable().optional();

/**
 * Campos TIM editáveis. Fora daqui: `origem` (da importação) e `statusParceria`
 * (o serviço mantém em sincronia com a etapa). Campo desconhecido é recusado.
 */
const camposTimSchema = z
  .object({
    flagTrafegoPago: z.boolean().optional(),
    statusDescritivo: textoOpcional(1000),
    dep: z.nativeEnum(DepTim).nullable().optional(),
    dataCredenciamento: dataOpcional,
    matriculaSappdv: textoOpcional(60),
    promoStatus: textoOpcional(60),
    tipoCarteira: textoOpcional(60),
    sistemaTimVendas: triEstado,
    sistemaGn: triEstado,
    sistemaTimFormaMais: triEstado,
    sistemaPortalFornecedor: triEstado,
    sistemaMeuTim: triEstado,
    compraChip: z.nativeEnum(StatusItemTim).nullable().optional(),
    treinamento: z.nativeEnum(StatusItemTim).nullable().optional(),
  })
  .strict();

/** Campos Starlink editáveis (tri-estado: `null` = não respondido, nunca NÃO). */
const camposStarlinkSchema = z
  .object({
    tipoCaptacao: z.nativeEnum(TipoCaptacao).nullable().optional(),
    origemLead: z.nativeEnum(OrigemLeadStarlink).nullable().optional(),
    faixaPotencial: z.nativeEnum(FaixaPotencialStarlink).nullable().optional(),
    primeiroContatoEm: dataOpcional,
    cnpjApto: triEstado,
    mei: triEstado,
    altCnae: triEstado,
    vsm: triEstado,
    treinamento: triEstado,
    parceiro: triEstado,
    contrato: triEstado,
    prontoVenda: triEstado,
    perdido: triEstado,
    vivensisStatus: z.nativeEnum(VivensisStatus).nullable().optional(),
    motivoPerda: z.nativeEnum(MotivoPerdaStarlink).nullable().optional(),
    jaVendeu: triEstado,
    vendasVsm: z.number().int().min(0).max(1_000_000).nullable().optional(),
    instalacoesVsm: z.number().int().min(0).max(1_000_000).nullable().optional(),
    segmento: z.nativeEnum(SegmentoStarlink).nullable().optional(),
    situacaoCadastro: z.nativeEnum(SituacaoCadastroStarlink).nullable().optional(),
    situacaoCadastroObs: z.string().trim().max(500).nullable().optional(),
    trabalhaTelecom: triEstado,
    statusComercial: daLista(STATUS_COMERCIAL),
    statusVsm: daLista(STATUS_VSM_SITE),
    pendenciaVsm: daLista(PENDENCIAS_VSM),
    canal: daLista(CANAIS_SITE),
    prioridade: daLista(PRIORIDADES),
    interesseParceiro: daLista(INTERESSES),
    capacidadeVendasMes: z.number().int().min(0).max(1_000_000).nullable().optional(),
    jaStarlink: triEstado,
    expAntenas: triEstado,
    equipeTecnica: triEstado,
    lojaFisica: triEstado,
    qtdFiliais: z.number().int().min(0).max(100_000).nullable().optional(),
    possuiEstoque: triEstado,
    produtos: textoOpcional(1000),
    microrregiao: textoOpcional(120),
    siteInstagram: textoOpcional(500),
    inscricaoEstadual: textoOpcional(40),
    respNome: textoOpcional(160),
    respCargo: textoOpcional(100),
    respTelefone: textoOpcional(40),
    respWhatsapp: textoOpcional(40),
    respEmail: z.string().trim().email().max(160).nullable().optional(),
  })
  .strict();

/** Dia civil `YYYY-MM-DD` (follow-up). */
const diaIso = z.string().refine(diaValido, 'Data inválida');

const edicaoComum = {
  responsavelId: z.string().uuid().nullable().optional(),
  observacoes: textoOpcional(2000),
  justificativa: z.string().trim().max(1000).optional(),
  /** Follow-up: reagendar (os dois juntos) ou limpar (os dois nulos). */
  proximaAcao: textoOpcional(500),
  proximaAcaoEm: diaIso.nullable().optional(),
};

/** Texto e data da próxima ação andam juntos: os dois preenchidos, os dois nulos ou nenhum dos dois. */
const proximaAcaoJunta = (e: { proximaAcao?: string | null; proximaAcaoEm?: string | null }) =>
  e.proximaAcao === undefined && e.proximaAcaoEm === undefined
    ? true
    : e.proximaAcao !== undefined && e.proximaAcaoEm !== undefined && (e.proximaAcao === null) === (e.proximaAcaoEm === null);
const MSG_PROXIMA_ACAO = { message: 'Informe a próxima ação e a data juntas', path: ['proximaAcao'] };

/** Edição do vínculo, um schema por operação (a rota escolhe pela URL). */
export const editarVinculoSchemas = {
  TIM: z.object({ campos: camposTimSchema.default({}), ...edicaoComum }).refine(proximaAcaoJunta, MSG_PROXIMA_ACAO),
  STARLINK: z.object({ campos: camposStarlinkSchema.default({}), ...edicaoComum }).refine(proximaAcaoJunta, MSG_PROXIMA_ACAO),
};

/** Contato do follow-up: os cinco campos são obrigatórios; a regra da data futura fica em `validarContato`. */
export const contatoSchema = z.object({
  tipo: z.enum(TIPOS_CONTATO),
  data: diaIso,
  responsavelId: z.string().uuid().optional(),
  resumo: z.string().trim().min(1, 'Escreva o resumo').max(5000),
  proximaAcao: z.string().trim().min(1, 'Informe a próxima ação').max(500),
  proximaAcaoEm: diaIso,
});

export const filialContaSchema = z.object({
  nome: textoOpcional(160),
  cidade: textoOpcional(120),
  uf: z.string().trim().toUpperCase().transform((v) => v || undefined).pipe(z.string().length(2).optional()),
  telefone: textoOpcional(40),
}).refine((v) => !!v.nome || !!v.cidade, 'Informe o nome ou a cidade da filial');
export type FilialContaInput = z.infer<typeof filialContaSchema>;

export const cadastroEmpresaSchema = z.object({
  nomeFantasia: textoOpcional(200),
  inscricaoEstadual: textoOpcional(40),
  telefone: textoOpcional(40),
  email: z.string().trim().email().max(160).nullable().optional(),
  site: textoOpcional(500),
  logradouro: textoOpcional(200),
  numero: textoOpcional(30),
  complemento: textoOpcional(100),
  bairro: textoOpcional(120),
  cep: textoOpcional(10),
  cidade: textoOpcional(120),
  uf: z.string().trim().toUpperCase().length(2).nullable().optional(),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
}).strict();
export type CadastroEmpresaInput = z.infer<typeof cadastroEmpresaSchema>;

/** Gestão: vencidas há mais tempo. Operação aceita como na URL (tim/starlink) ou o código. */
export const vencidasQuerySchema = z.object({
  operacao: z
    .preprocess((v) => (typeof v === 'string' && v.trim() ? v.trim().toUpperCase() : undefined), z.enum(['TIM', 'STARLINK']).optional()),
  limite: z.coerce.number().int().min(1).max(100).default(20),
});

export const notaSchema = z.object({
  texto: z.string().trim().min(1, 'Escreva a nota').max(5000),
});

export const vendedorSchema = z.object({
  /** Sem `id`, cria; com `id`, atualiza o vendedor do vínculo. */
  id: z.string().uuid().optional(),
  nome: z.string().trim().min(2, 'Nome muito curto').max(160),
  cpf: z
    .string()
    .trim()
    .transform(digitos)
    .refine((v) => v === '' || v.length === 11, 'Informe um CPF válido')
    .transform((v) => v || null)
    .nullable()
    .optional(),
  telefone: textoOpcional(30),
  /** Criação: padrão ATIVO. Atualização: omitido mantém o atual (não reativa em silêncio). */
  status: z.nativeEnum(StatusVendedor).optional(),
});

// ---------------------------------------------------------------------------
// Consultas (os filtros vêm de `parseFiltros`, na mesma query string)
// ---------------------------------------------------------------------------

/** Kanban: tamanho da página de cada coluna. */
export const kanbanQuerySchema = z.object({
  porColuna: z.coerce.number().int().min(1).max(100).default(50),
});

/** "Carregar mais" de uma coluna: cursor opaco devolvido em `proximoCursor`. */
export const kanbanColunaQuerySchema = kanbanQuerySchema.extend({
  cursor: z.string().trim().max(300).optional(),
});

/** Lista: paginação por offset; `ordenarPor` é a chave de uma coluna ordenável da operação. */
export const listaQuerySchema = z.object({
  pagina: z.coerce.number().int().min(1).max(100_000).default(1),
  tamanho: z.coerce.number().int().min(1).max(100).default(50),
  ordenarPor: z.string().trim().max(60).optional(),
  direcao: z.enum(['asc', 'desc']).default('asc'),
});

/** Teto de ids numa exportação por seleção (a seleção da Lista respeita o mesmo limite). */
export const LIMITE_IDS_EXPORTACAO = 1000;

/** `ids` da seleção: CSV ou parâmetro repetido, sem repetição; vazio = sem seleção. */
const idsDaSelecao = z.preprocess(
  (v) => {
    const itens = (Array.isArray(v) ? v : [v])
      .flatMap((x) => String(x ?? '').split(','))
      .map((s) => s.trim())
      .filter(Boolean);
    return itens.length ? [...new Set(itens)] : undefined;
  },
  z.array(z.string().uuid('Id inválido na seleção')).max(LIMITE_IDS_EXPORTACAO, `Selecione no máximo ${LIMITE_IDS_EXPORTACAO} parceiros`).optional(),
);

/**
 * Exportação: formato, colunas (chaves separadas por vírgula; vazio = as padrão),
 * a ordenação da Lista e, opcionalmente, os `ids` selecionados (em AND com os filtros).
 */
export const exportarQuerySchema = z.object({
  formato: z.enum(['csv', 'xlsx']).default('csv'),
  colunas: z.string().trim().max(2000).optional(),
  ordenarPor: z.string().trim().max(60).optional(),
  direcao: z.enum(['asc', 'desc']).default('asc'),
  ids: idsDaSelecao,
});

/** POST da exportação: a seleção no corpo (os demais parâmetros seguem na query). */
export const exportarCorpoSchema = z.object({ ids: idsDaSelecao });
export type ExportarCorpo = z.infer<typeof exportarCorpoSchema>;

/** Campos de texto do multipart da importação: `mapa` (JSON cabeçalho → chave ou nulo) e `previa`. */
export const importarCorpoSchema = z.object({
  mapa: z
    .string()
    .trim()
    .optional()
    .transform((texto, ctx) => {
      if (!texto) return undefined;
      try {
        return JSON.parse(texto) as unknown;
      } catch {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'O mapa de colunas não é um JSON válido' });
        return z.NEVER;
      }
    })
    .pipe(z.record(z.string(), z.string().max(60).nullable()).optional()),
  previa: z
    .preprocess((v) => v === true || v === 'true' || v === '1', z.boolean())
    .default(false),
});

export type CriarVinculoInput = z.infer<typeof criarVinculoSchema>;
export type ExportarQuery = z.infer<typeof exportarQuerySchema>;
export type MoverVinculoInput = z.infer<typeof moverVinculoSchema>;
export type NotaInput = z.infer<typeof notaSchema>;
export type ContatoInput = z.infer<typeof contatoSchema>;
export type VendedorInput = z.infer<typeof vendedorSchema>;
export type KanbanQuery = z.infer<typeof kanbanQuerySchema>;
export type KanbanColunaQuery = z.infer<typeof kanbanColunaQuerySchema>;
export type ListaQuery = z.infer<typeof listaQuerySchema>;

/** Configuração de etapa pelo ADMIN: só nome e limite de dias parado (nunca ordem, tipo ou chave). */
export const configEtapaSchema = z
  .object({
    nome: z.string().trim().min(1, 'Informe o nome da etapa').max(60, 'Nome com no máximo 60 caracteres').optional(),
    diasParado: z.number().int('Use dias inteiros').min(1, 'Mínimo 1 dia').max(365, 'Máximo 365 dias').nullable().optional(),
  })
  .strict()
  .refine((d) => d.nome !== undefined || d.diasParado !== undefined, { message: 'Informe o nome ou os dias parado' });
export type ConfigEtapaInput = z.infer<typeof configEtapaSchema>;
