/**
 * Filtros das consultas da esteira (Kanban, Lista) — puro, sem banco (spec 6).
 *
 * `whereDosFiltros` monta só a parte dos filtros: a operação e os não
 * arquivados entram sempre; a carteira (`politicaCredenciamentos`) e as
 * operações permitidas são assíncronas e o serviço compõe com AND.
 */
import {
  Channel,
  DepTim,
  FaixaPotencialStarlink,
  OrigemLeadStarlink,
  OrigemTim,
  SituacaoCadastroStarlink,
  TipoCaptacao,
  VivensisStatus,
  type Operacao,
  type Prisma,
} from '@prisma/client';
import { z } from 'zod';
import { wherePassouPorEtapa } from './alcance';
import { ETAPAS, type ChaveEtapa } from './catalogo';
import { SITUACAO_DA_SAIDA, type Situacao } from './movimento';
import { CANAIS_SITE, FAIXAS_POTENCIAL, ORIGENS_LEAD, PENDENCIAS_VSM, SITUACOES_CADASTRO, STATUS_COMERCIAL, STATUS_VSM_SITE } from './starlink';

export type FiltrosEsteira = {
  busca?: string;
  responsavelIds?: string[];
  ufs?: string[];
  cidades?: string[];
  etapas?: ChaveEtapa[];
  /** Passou (ao menos) por esta etapa do trilho — mesma regra do funil (`alcance.ts`). */
  passouPorEtapa?: ChaveEtapa;
  situacoes?: Situacao[];
  periodoCampo?: 'criadoEm' | 'estagioDesde';
  desde?: Date;
  /** Fim do período: inclusivo, ou exclusivo com `ateExclusivo` (data sem hora → início do dia seguinte). */
  ate?: Date;
  ateExclusivo?: boolean;
  paradoHaMaisDe?: number;
  origem?: string[];
  tim?: { dep?: DepTim[]; trafegoPago?: boolean; vendaLiberada?: boolean };
  starlink?: {
    tipoCaptacao?: TipoCaptacao[];
    vivensis?: VivensisStatus[];
    vsm?: 'SIM' | 'NAO' | 'VAZIO';
    origemLead?: OrigemLeadStarlink[];
    faixaPotencial?: FaixaPotencialStarlink[];
    /** Vocabulário do site de prospecção: códigos (`STATUS_COMERCIAL` etc.), não o texto dela. */
    statusComercial?: Array<keyof typeof STATUS_COMERCIAL>;
    statusVsm?: Array<keyof typeof STATUS_VSM_SITE>;
    pendenciaVsm?: Array<keyof typeof PENDENCIAS_VSM>;
    situacaoCadastro?: SituacaoCadastroStarlink[];
    canal?: Array<keyof typeof CANAIS_SITE>;
    jaVendeu?: boolean;
  };
  /** Vínculos de uma empresa (ficha da empresa): da conta ou de um contato dela. */
  contaId?: string;
  /** Vínculos de um contato (ficha do contato): do próprio contato ou da conta dele. */
  contatoId?: string;
};

type Where = Prisma.CredenciamentoWhereInput;

const DIA_MS = 86_400_000;
/** Busca por documento/telefone só a partir de 3 dígitos (menos que isso casa quase tudo). */
const MIN_DIGITOS_BUSCA = 3;
/** Condição que não casa nada (lista vazia num filtro informado). */
const NADA: Where = { id: { in: [] } };

const insensitive = (valor: string) => ({ contains: valor, mode: 'insensitive' as const });

/**
 * Nome do contato/conta e cidade; com ≥ 3 dígitos, também CNPJ, CPF e telefone normalizado.
 * Na Starlink, também ID VSM e código REV (trecho: "452" acha "REV-452", como no site de prospecção).
 */
/** "REV452", "rev 452" e "Rev-452" viram o código gravado, "REV-452". */
export function codigoRevDaBusca(busca: string): string | null {
  const n = /^rev\W*(\d+)$/i.exec(busca.trim())?.[1];
  return n ? `REV-${n}` : null;
}

function condicaoDeBusca(busca: string, operacao: Operacao): Where {
  const digitos = busca.replace(/\D/g, '');
  const rev = codigoRevDaBusca(busca);
  return {
    OR: [
      { contato: { nome: insensitive(busca) } },
      { conta: { is: { nome: insensitive(busca) } } },
      { contato: { cidade: insensitive(busca) } },
      { conta: { is: { cidade: insensitive(busca) } } },
      ...(operacao === 'STARLINK'
        ? [
            { starlink: { is: { idVsm: insensitive(busca) } } },
            { starlink: { is: { codigoRev: insensitive(busca) } } },
            ...(rev ? [{ starlink: { is: { codigoRev: { equals: rev, mode: 'insensitive' as const } } } }] : []),
          ]
        : []),
      ...(digitos.length >= MIN_DIGITOS_BUSCA
        ? [
            { conta: { is: { cnpj: { contains: digitos } } } },
            { contato: { cpf: { contains: digitos } } },
            { contato: { telefoneNormalizado: { contains: digitos } } },
          ]
        : []),
    ],
  };
}

/** UF/cidade do parceiro: a do contato, senão a da conta (como no card). */
const doContatoSenaoConta = (campo: 'uf' | 'cidade', filtro: Prisma.StringNullableFilter): Where => ({
  OR: [{ contato: { [campo]: filtro } }, { contato: { [campo]: null }, conta: { is: { [campo]: filtro } } }],
});

const ouNada = (condicoes: Where[]): Where => (condicoes.length ? { OR: condicoes } : NADA);

const chavesDaOperacao = (operacao: Operacao) => new Set<string>(ETAPAS[operacao].map((e) => e.chave));

/** Saídas conhecidas da operação e a situação de cada uma. */
const saidasDaOperacao = (operacao: Operacao) =>
  ETAPAS[operacao].filter((e) => SITUACAO_DA_SAIDA[e.chave]).map((e) => ({ chave: e.chave, situacao: SITUACAO_DA_SAIDA[e.chave]! }));

/** Situação vem da etapa (spec 4.4): saída pela chave; em andamento é tudo que não é saída conhecida. */
function condicaoDeSituacao(operacao: Operacao, situacoes: Situacao[]): Where {
  const saidas = saidasDaOperacao(operacao);
  const condicoes: Where[] = [];
  if (situacoes.includes('EM_ANDAMENTO')) {
    condicoes.push({ NOT: { estagio: { tipoEtapa: 'SAIDA', chave: { in: saidas.map((s) => s.chave) } } } });
  }
  const chaves = saidas.filter((s) => situacoes.includes(s.situacao)).map((s) => s.chave);
  if (chaves.length) condicoes.push({ estagio: { tipoEtapa: 'SAIDA', chave: { in: chaves } } });
  return ouNada(condicoes);
}

const ORIGENS_TIM = new Set<string>(Object.values(OrigemTim));
const CANAIS = new Set<string>(Object.values(Channel));

/**
 * Origem: na TIM, a do vínculo (`MANUAL`/`PLANILHA`) ou o canal de origem do
 * contato; na Starlink, só o canal (a captação tem filtro próprio).
 */
function condicaoDeOrigem(operacao: Operacao, origem: string[]): Where {
  const daTim = operacao === 'TIM' ? (origem.filter((o) => ORIGENS_TIM.has(o)) as OrigemTim[]) : [];
  const canais = origem.filter((o) => CANAIS.has(o)) as Channel[];
  return ouNada([
    ...(daTim.length ? [{ tim: { is: { origem: { in: daTim } } } }] : []),
    ...(canais.length ? [{ contato: { canalOrigem: { in: canais } } }] : []),
  ]);
}

/** As três condições de `prontoTim`. */
const PRONTO_TIM = { sistemaTimVendas: true, compraChip: 'CONCLUIDO', treinamento: 'CONCLUIDO' } as const;

function condicoesTim(f: NonNullable<FiltrosEsteira['tim']>): Where[] {
  const c: Where[] = [];
  if (f.dep?.length) c.push({ tim: { is: { dep: { in: f.dep } } } });
  if (f.trafegoPago === true) c.push({ tim: { is: { flagTrafegoPago: true } } });
  // Sem a linha 1:1 (registro antigo) vale o padrão: sem tráfego pago.
  if (f.trafegoPago === false) c.push({ NOT: { tim: { is: { flagTrafegoPago: true } } } });
  if (f.vendaLiberada === true) c.push({ tim: { is: PRONTO_TIM } });
  if (f.vendaLiberada === false) c.push({ NOT: { tim: { is: PRONTO_TIM } } });
  return c;
}

function condicoesStarlink(f: NonNullable<FiltrosEsteira['starlink']>): Where[] {
  const c: Where[] = [];
  if (f.tipoCaptacao?.length) c.push({ starlink: { is: { tipoCaptacao: { in: f.tipoCaptacao } } } });
  if (f.vivensis?.length) c.push({ starlink: { is: { vivensisStatus: { in: f.vivensis } } } });
  if (f.origemLead?.length) c.push({ starlink: { is: { origemLead: { in: f.origemLead } } } });
  if (f.faixaPotencial?.length) c.push({ starlink: { is: { faixaPotencial: { in: f.faixaPotencial } } } });
  if (f.vsm === 'SIM') c.push({ starlink: { is: { vsm: true } } });
  if (f.vsm === 'NAO') c.push({ starlink: { is: { vsm: false } } });
  // Não respondido é nulo (ou sem a linha 1:1), nunca NÃO.
  if (f.vsm === 'VAZIO') c.push({ OR: [{ starlink: { is: { vsm: null } } }, { starlink: { is: null } }] });
  // Campos do site de prospecção: o banco guarda o texto dela.
  if (f.statusComercial?.length) c.push({ starlink: { is: { statusComercial: { in: f.statusComercial.map((k) => STATUS_COMERCIAL[k]) } } } });
  if (f.statusVsm?.length) c.push({ starlink: { is: { statusVsm: { in: f.statusVsm.map((k) => STATUS_VSM_SITE[k]) } } } });
  if (f.pendenciaVsm?.length) {
    const condicoes: Where[] = [{ starlink: { is: { pendenciaVsm: { in: f.pendenciaVsm.map((k) => PENDENCIAS_VSM[k]) } } } }];
    // "Sem classificação" é o vazio dela: aqui também casa o nulo (e o cartão sem a linha 1:1).
    if (f.pendenciaVsm.includes('SEM_CLASSIFICACAO')) condicoes.push({ starlink: { is: { pendenciaVsm: null } } }, { starlink: { is: null } });
    c.push({ OR: condicoes });
  }
  if (f.situacaoCadastro?.length) c.push({ starlink: { is: { situacaoCadastro: { in: f.situacaoCadastro } } } });
  if (f.canal?.length) c.push({ starlink: { is: { canal: { in: f.canal.map((k) => CANAIS_SITE[k]) } } } });
  if (f.jaVendeu === true) c.push({ starlink: { is: { jaVendeu: true } } });
  if (f.jaVendeu === false) c.push({ NOT: { starlink: { is: { jaVendeu: true } } } });
  return c;
}

export function whereDosFiltros(operacao: Operacao, f: FiltrosEsteira, agora: Date): Where {
  const c: Where[] = [];
  const busca = f.busca?.trim();
  if (busca) c.push(condicaoDeBusca(busca, operacao));
  if (f.responsavelIds?.length) c.push({ responsavelId: { in: f.responsavelIds } });
  if (f.ufs?.length) c.push(doContatoSenaoConta('uf', { in: f.ufs }));
  if (f.cidades?.length) {
    c.push({ OR: f.cidades.flatMap((cidade) => doContatoSenaoConta('cidade', { equals: cidade, mode: 'insensitive' }).OR as Where[]) });
  }
  if (f.etapas?.length) {
    // Chave de outra operação não casa nada (nunca vaza para a outra esteira).
    const validas = chavesDaOperacao(operacao);
    c.push({ estagio: { chave: { in: f.etapas.filter((e) => validas.has(e)) } } });
  }
  if (f.passouPorEtapa) c.push(wherePassouPorEtapa(operacao, f.passouPorEtapa));
  if (f.situacoes?.length) c.push(condicaoDeSituacao(operacao, f.situacoes));
  if (f.desde || f.ate) {
    const fim = f.ate ? (f.ateExclusivo ? { lt: f.ate } : { lte: f.ate }) : {};
    c.push({ [f.periodoCampo ?? 'criadoEm']: { ...(f.desde ? { gte: f.desde } : {}), ...fim } });
  }
  if (f.paradoHaMaisDe != null) {
    // Saída nunca está "parada" (mesma regra do selo do card).
    c.push({
      estagioDesde: { lt: new Date(agora.getTime() - f.paradoHaMaisDe * DIA_MS) },
      estagio: { tipoEtapa: { not: 'SAIDA' } },
    });
  }
  if (f.origem?.length) c.push(condicaoDeOrigem(operacao, f.origem));
  if (f.contaId) c.push({ OR: [{ contaId: f.contaId }, { contato: { contaId: f.contaId } }] });
  // O vínculo de quem tem conta é da conta (`whereDoVinculo`), mesmo criado por outro contato dela.
  if (f.contatoId) c.push({ OR: [{ contatoId: f.contatoId }, { conta: { is: { contatos: { some: { id: f.contatoId } } } } }] });
  if (operacao === 'TIM' && f.tim) c.push(...condicoesTim(f.tim));
  if (operacao === 'STARLINK' && f.starlink) c.push(...condicoesStarlink(f.starlink));
  return { operacao, arquivadoEm: null, ...(c.length ? { AND: c } : {}) };
}

// ---------------------------------------------------------------------------
// Query string
// ---------------------------------------------------------------------------

const CHAVES = [...ETAPAS.TIM, ...ETAPAS.STARLINK].map((e) => e.chave) as [ChaveEtapa, ...ChaveEtapa[]];
const SITUACOES = ['EM_ANDAMENTO', 'DESISTENTE', 'DESCREDENCIADO', 'NURTURE', 'DESCARTADO'] as const satisfies readonly Situacao[];

/** Datas sem hora são dias de Brasília (sem horário de verão desde 2019: fuso fixo). */
const FUSO = '-03:00';
const SO_DATA = /^\d{4}-\d{2}-\d{2}$/;
const inicioDoDia = (dia: string) => new Date(`${dia}T00:00:00${FUSO}`);

/** Data da query: só data → início do dia em Brasília; com hora → o instante informado. */
const dataDaQuery = z.preprocess(
  (v) => (typeof v === 'string' && SO_DATA.test(v.trim()) ? inicioDoDia(v.trim()) : v),
  z.coerce.date().optional(),
);

/** Lista na query: CSV (`?ufs=GO,TO`) ou parâmetro repetido; itens vazios somem. */
const lista = <T extends z.ZodTypeAny>(item: T) =>
  z.preprocess((v) => {
    const itens = (Array.isArray(v) ? v : [v])
      .flatMap((x) => String(x ?? '').split(','))
      .map((s) => s.trim())
      .filter(Boolean);
    return itens.length ? itens : undefined;
  }, z.array(item).max(200).optional());

const booleano = z.preprocess(
  (v) => (v === 'true' || v === '1' ? true : v === 'false' || v === '0' ? false : v),
  z.boolean().optional(),
);

/** Enum zod com os códigos de um vocabulário do site (`{ CODIGO: 'texto dela' }`). */
const codigoDe = <T extends Record<string, string>>(vocabulario: T) =>
  z.enum(Object.keys(vocabulario) as [keyof T & string, ...Array<keyof T & string>]);

const filtrosSchema = z.object({
  busca: z.string().trim().max(120).optional(),
  responsavelIds: lista(z.string().uuid()),
  ufs: lista(
    z
      .string()
      .toUpperCase()
      .regex(/^[A-Z]{2}$/, 'UF inválida'),
  ),
  cidades: lista(z.string().max(120)),
  etapas: lista(z.enum(CHAVES)),
  passouPorEtapa: z.enum(CHAVES).optional(),
  situacoes: lista(z.enum(SITUACOES)),
  periodoCampo: z.enum(['criadoEm', 'estagioDesde']).optional(),
  desde: dataDaQuery,
  ate: dataDaQuery,
  paradoHaMaisDe: z.coerce.number().int().min(0).max(3650).optional(),
  origem: lista(z.string().max(40)),
  // TIM
  dep: lista(z.nativeEnum(DepTim)),
  trafegoPago: booleano,
  vendaLiberada: booleano,
  // Starlink
  tipoCaptacao: lista(z.nativeEnum(TipoCaptacao)),
  vivensis: lista(z.nativeEnum(VivensisStatus)),
  vsm: z.enum(['SIM', 'NAO', 'VAZIO']).optional(),
  origemLead: lista(z.nativeEnum(OrigemLeadStarlink)),
  faixaPotencial: lista(z.nativeEnum(FaixaPotencialStarlink)),
  statusComercial: lista(codigoDe(STATUS_COMERCIAL)),
  statusVsm: lista(codigoDe(STATUS_VSM_SITE)),
  pendenciaVsm: lista(codigoDe(PENDENCIAS_VSM)),
  situacaoCadastro: lista(z.nativeEnum(SituacaoCadastroStarlink)),
  canal: lista(codigoDe(CANAIS_SITE)),
  jaVendeu: booleano,
  contaId: z.string().uuid().optional(),
  contatoId: z.string().uuid().optional(),
});

/** Só as chaves definidas (objeto sem `undefined`, para comparar e serializar limpo). */
const definidos = <T extends object>(o: T): T =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

/**
 * Filtros a partir da query string (lança `ZodError` → 400). Parâmetros vazios
 * são ignorados; os de paginação/ordenação passam ao largo. Os específicos de
 * operação vêm achatados (`dep`, `vsm`…) e saem agrupados em `tim`/`starlink`.
 */
export function parseFiltros(query: Record<string, unknown>): FiltrosEsteira {
  const preenchidos = Object.fromEntries(Object.entries(query).filter(([, v]) => v !== '' && v != null));
  const {
    dep,
    trafegoPago,
    vendaLiberada,
    tipoCaptacao,
    vivensis,
    vsm,
    origemLead,
    faixaPotencial,
    statusComercial,
    statusVsm,
    pendenciaVsm,
    situacaoCadastro,
    canal,
    jaVendeu,
    busca,
    ate,
    ...comuns
  } = filtrosSchema.parse(preenchidos);
  // `ate` só com data inclui o dia inteiro: vai até o início do dia seguinte, exclusivo.
  const ateSoData = typeof preenchidos.ate === 'string' && SO_DATA.test(preenchidos.ate.trim());
  const tim = definidos({ dep, trafegoPago, vendaLiberada });
  const starlink = definidos({
    tipoCaptacao,
    vivensis,
    vsm,
    origemLead,
    faixaPotencial,
    statusComercial,
    statusVsm,
    pendenciaVsm,
    situacaoCadastro,
    canal,
    jaVendeu,
  });
  return definidos({
    ...comuns,
    busca: busca || undefined,
    ...(ate ? (ateSoData ? { ate: new Date(ate.getTime() + DIA_MS), ateExclusivo: true } : { ate }) : {}),
    ...(Object.keys(tim).length ? { tim } : {}),
    ...(Object.keys(starlink).length ? { starlink } : {}),
  });
}

// ---------------------------------------------------------------------------
// Opções dos filtros (para a estrutura da esteira)
// ---------------------------------------------------------------------------

type Opcao = { valor: string; rotulo: string };
export type FiltroEspecifico = { chave: string; rotulo: string; tipo: 'enum' | 'booleano'; multiplo: boolean; opcoes?: Opcao[] };

const opcoesDe = (o: Record<string, string>): Opcao[] => Object.entries(o).map(([valor, rotulo]) => ({ valor, rotulo }));

export const FILTROS_ESPECIFICOS: Record<Operacao, FiltroEspecifico[]> = {
  TIM: [
    {
      chave: 'dep',
      rotulo: 'DEP',
      tipo: 'enum',
      multiplo: true,
      opcoes: [
        { valor: 'TIM', rotulo: 'TIM' },
        { valor: 'PARCEIRO', rotulo: 'Parceiro' },
        { valor: 'BRADEL', rotulo: 'Bradel' },
      ],
    },
    { chave: 'trafegoPago', rotulo: 'Tráfego pago', tipo: 'booleano', multiplo: false },
    { chave: 'vendaLiberada', rotulo: 'Venda liberada', tipo: 'booleano', multiplo: false },
  ],
  STARLINK: [
    {
      chave: 'tipoCaptacao',
      rotulo: 'Captação',
      tipo: 'enum',
      multiplo: true,
      opcoes: [
        { valor: 'LEAD_INBOUND', rotulo: 'Lead inbound' },
        { valor: 'PROSPECCAO_ATIVA', rotulo: 'Prospecção ativa' },
      ],
    },
    {
      chave: 'vivensis',
      rotulo: 'Vivensis',
      tipo: 'enum',
      multiplo: true,
      opcoes: [
        { valor: 'PENDENTE', rotulo: 'Pendente' },
        { valor: 'APROVADO', rotulo: 'Aprovado' },
        { valor: 'REPROVADO', rotulo: 'Reprovado' },
      ],
    },
    {
      chave: 'vsm',
      rotulo: 'VSM',
      tipo: 'enum',
      multiplo: false,
      opcoes: [
        { valor: 'SIM', rotulo: 'Sim' },
        { valor: 'NAO', rotulo: 'Não' },
        { valor: 'VAZIO', rotulo: 'Não respondido' },
      ],
    },
    {
      chave: 'origemLead',
      rotulo: 'Origem do lead',
      tipo: 'enum',
      multiplo: true,
      opcoes: Object.entries(ORIGENS_LEAD).map(([valor, rotulo]) => ({ valor, rotulo })),
    },
    {
      chave: 'faixaPotencial',
      rotulo: 'Potencial',
      tipo: 'enum',
      multiplo: true,
      opcoes: Object.entries(FAIXAS_POTENCIAL).map(([valor, rotulo]) => ({ valor, rotulo })),
    },
    // Com os nomes do site de prospecção.
    { chave: 'statusComercial', rotulo: 'Status comercial', tipo: 'enum', multiplo: true, opcoes: opcoesDe(STATUS_COMERCIAL) },
    { chave: 'statusVsm', rotulo: 'Status VSM', tipo: 'enum', multiplo: true, opcoes: opcoesDe(STATUS_VSM_SITE) },
    { chave: 'pendenciaVsm', rotulo: 'Pendência VSM', tipo: 'enum', multiplo: true, opcoes: opcoesDe(PENDENCIAS_VSM) },
    { chave: 'situacaoCadastro', rotulo: 'Situação do cadastro', tipo: 'enum', multiplo: true, opcoes: opcoesDe(SITUACOES_CADASTRO) },
    { chave: 'canal', rotulo: 'Canal', tipo: 'enum', multiplo: true, opcoes: opcoesDe(CANAIS_SITE) },
    { chave: 'jaVendeu', rotulo: 'Já vendeu', tipo: 'booleano', multiplo: false },
  ],
};

const CANAIS_ROTULO: Record<Channel, string> = {
  WEBCHAT: 'Webchat',
  WHATSAPP: 'WhatsApp',
  INSTAGRAM: 'Instagram',
  FACEBOOK: 'Facebook',
  EMAIL: 'E-mail',
  VOZ: 'Voz',
  PROSPECCAO_ATIVA: 'Prospecção ativa',
  INDICACAO: 'Indicação',
};
const canais = Object.entries(CANAIS_ROTULO).map(([valor, rotulo]) => ({ valor, rotulo }));

/** Valores aceitos no filtro `origem` de cada operação. */
export const ORIGENS: Record<Operacao, Opcao[]> = {
  TIM: [{ valor: 'MANUAL', rotulo: 'Cadastro manual' }, { valor: 'PLANILHA', rotulo: 'Planilha' }, ...canais],
  STARLINK: canais,
};

// ---------------------------------------------------------------------------
// Cursor do Kanban
// ---------------------------------------------------------------------------

/** Posição na coluna: a ordem é `estagioDesde` asc (mais antigo primeiro), desempate pelo id. */
export type PosicaoNaColuna = { estagioDesde: Date; id: string };

/** Cursor opaco: base64url de `estagioDesde|id`. */
export function codificarCursor(p: PosicaoNaColuna): string {
  return Buffer.from(`${p.estagioDesde.toISOString()}|${p.id}`).toString('base64url');
}

/** Nulo se o cursor não for um que `codificarCursor` produziu. */
export function decodificarCursor(cursor: string): PosicaoNaColuna | null {
  const texto = Buffer.from(cursor, 'base64url').toString('utf8');
  const separador = texto.indexOf('|');
  if (separador < 0) return null;
  const estagioDesde = new Date(texto.slice(0, separador));
  const id = texto.slice(separador + 1);
  if (Number.isNaN(estagioDesde.getTime()) || !id) return null;
  return { estagioDesde, id };
}

/** Itens depois da posição do cursor, na ordem da coluna. */
export function whereDepoisDoCursor(p: PosicaoNaColuna): Where {
  return { OR: [{ estagioDesde: { gt: p.estagioDesde } }, { estagioDesde: p.estagioDesde, id: { gt: p.id } }] };
}
