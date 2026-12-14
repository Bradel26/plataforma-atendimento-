/**
 * Regra do follow-up das esteiras (pura, sem banco): em que grupo cada card cai a
 * partir da data da proxima acao, e a validacao do registro de contato.
 * Mesma logica do follow-up do site de prospeccao Starlink; ver
 * docs/superpowers/specs/2026-12-03-esteiras-followup-design.md.
 *
 * Datas sao dias civis `YYYY-MM-DD` no fuso de Sao Paulo.
 */

export const TIPOS_CONTATO = ['Ligação', 'WhatsApp', 'E-mail', 'Visita', 'Reunião', 'Outro'] as const;
export type TipoContato = (typeof TIPOS_CONTATO)[number];

/**
 * Colunas de `valores` que o cartao da Agenda usa (etiquetas de TIM e Starlink, em
 * `AgendaView.etiquetasDe`). A Agenda traz a carteira inteira; mandar as ~40 colunas
 * da Lista em cada linha so pesava a resposta. Etiqueta nova na Agenda = coluna aqui.
 */
export const VALORES_DA_AGENDA = [
  'tipoCaptacao',
  'statusComercial',
  'prioridade',
  'origemLead',
  'faixaPotencial',
  'vsm',
  'prontoVenda',
  'treinamento',
  'contrato',
  'jaVendeu',
  'vendasVsm',
  'instalacoesVsm',
  'situacaoCadastro',
  'pendenciaVsm',
  'codigoRev',
  'idVsm',
  'dep',
  'vendaLiberada',
] as const;

/** A linha com so as colunas da Agenda em `valores` (o resto da linha fica igual). */
export function soValoresDaAgenda<T extends { valores: Record<string, unknown> }>(linha: T): T {
  const valores: Record<string, unknown> = {};
  for (const chave of VALORES_DA_AGENDA) if (chave in linha.valores) valores[chave] = linha.valores[chave];
  return { ...linha, valores };
}

const FUSO = 'America/Sao_Paulo';
const DATA = /^\d{4}-\d{2}-\d{2}$/;

/**
 * `YYYY-MM-DD` de um dia que existe no calendario. Sem isto, 2026-02-30 passaria no
 * formato e o banco gravaria 02/03 em silencio.
 */
export function diaValido(iso: string): boolean {
  if (!DATA.test(iso)) return false;
  const d = new Date(`${iso}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso;
}

// Um so: criar o formatador custa ~50x mais que usar, e diaCivil roda para cada
// card e cada passagem nos indicadores (segundos de CPU na VPS).
const FORMATO_DO_DIA = new Intl.DateTimeFormat('en-CA', { timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit' });

/** Dia civil (`YYYY-MM-DD`) de um instante, no fuso de Sao Paulo. */
export function diaCivil(d: Date): string {
  return FORMATO_DO_DIA.format(d);
}

const utc = (iso: string) => {
  const [a = 0, m = 1, d = 1] = iso.split('-').map(Number);
  return Date.UTC(a, m - 1, d);
};

/** `ate - de` em dias, com sinal. */
export function diasEntre(deISO: string, ateISO: string): number {
  return Math.round((utc(ateISO) - utc(deISO)) / 86_400_000);
}

/** Dia civil gravado numa coluna `@db.Date` (meia-noite UTC), como `YYYY-MM-DD`. */
export const diaDaData = (d: Date | null): string | null => (d ? d.toISOString().slice(0, 10) : null);

/** `YYYY-MM-DD` como valor para uma coluna `@db.Date` (meia-noite UTC, sem deslocar o dia). */
export const dataDoDia = (iso: string): Date => new Date(`${iso}T00:00:00.000Z`);

/** O ultimo contato nunca regride: vale a maior das duas datas. */
export function maiorData(atual: string | null, nova: string): string {
  return atual && atual > nova ? atual : nova;
}

export type CartaoFollowUp = {
  proximaAcaoEm: string | null;
  ultimoContatoEm: string | null;
  encerrado: boolean;
  /** Starlink: prioridade da ficha do site de prospecção (Alta/Média/Baixa); ordena o "Para hoje". */
  prioridade?: string | null;
};
export type ItemFollowUp<T> = T & { diasAtraso: number | null; diasPara: number | null; diasSemContato: number | null };
export type GruposFollowUp<T> = {
  vencidas: ItemFollowUp<T>[];
  paraHoje: ItemFollowUp<T>[];
  proximas: ItemFollowUp<T>[];
  futuras: ItemFollowUp<T>[];
  parados: ItemFollowUp<T>[];
  encerrados: number;
};

const ORDEM_DA_PRIORIDADE: Record<string, number> = { alta: 0, media: 1, baixa: 2 };
const posicaoDaPrioridade = (p: string | null | undefined) =>
  ORDEM_DA_PRIORIDADE[String(p ?? '').normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase()] ?? 3;

/** Mais tempo sem contato primeiro; quem nunca foi contatado (null) vem antes de todos. */
const maisFrioPrimeiro = (a: { diasSemContato: number | null }, b: { diasSemContato: number | null }) =>
  (b.diasSemContato ?? Infinity) - (a.diasSemContato ?? Infinity);

/**
 * Vencida (< 0 dias), para hoje (0), proximos 7 dias (1 a 7), futura (> 7) ou parada
 * (sem acao agendada). Encerrados ficam fora dos grupos e so entram na contagem.
 */
export function classificarFollowUp<T extends CartaoFollowUp>(cartoes: T[], hoje: string): GruposFollowUp<T> {
  const g: GruposFollowUp<T> = { vencidas: [], paraHoje: [], proximas: [], futuras: [], parados: [], encerrados: 0 };
  for (const c of cartoes) {
    if (c.encerrado) {
      g.encerrados += 1;
      continue;
    }
    const diasSemContato = c.ultimoContatoEm ? diasEntre(c.ultimoContatoEm, hoje) : null;
    if (!c.proximaAcaoEm) {
      g.parados.push({ ...c, diasAtraso: null, diasPara: null, diasSemContato });
      continue;
    }
    const d = diasEntre(hoje, c.proximaAcaoEm);
    const item = { ...c, diasAtraso: d < 0 ? -d : null, diasPara: d >= 0 ? d : null, diasSemContato };
    if (d < 0) g.vencidas.push(item);
    else if (d === 0) g.paraHoje.push(item);
    else if (d <= 7) g.proximas.push(item);
    else g.futuras.push(item);
  }
  g.vencidas.sort((a, b) => (b.diasAtraso ?? 0) - (a.diasAtraso ?? 0));
  // Como no site de prospecção: Alta, Média, Baixa; no empate, o mais frio primeiro.
  g.paraHoje.sort((a, b) => posicaoDaPrioridade(a.prioridade) - posicaoDaPrioridade(b.prioridade) || maisFrioPrimeiro(a, b));
  g.proximas.sort((a, b) => (a.diasPara ?? 0) - (b.diasPara ?? 0));
  g.futuras.sort((a, b) => (a.diasPara ?? 0) - (b.diasPara ?? 0));
  g.parados.sort(maisFrioPrimeiro);
  return g;
}

/** Gestao: junta as vencidas de varias operacoes, mais atrasada primeiro (empate: nome), ate `limite`. */
export function maisAtrasadas<T extends { diasAtraso: number | null; nome: string }>(listas: T[][], limite: number): T[] {
  return listas
    .flat()
    .sort((a, b) => (b.diasAtraso ?? 0) - (a.diasAtraso ?? 0) || a.nome.localeCompare(b.nome, 'pt-BR'))
    .slice(0, limite);
}

export type ContatoEntrada ={ tipo: string; data: string; resumo: string; proximaAcao: string; proximaAcaoEm: string };

const texto = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/** Os cinco campos sao obrigatorios; a data do contato nao pode ser futura; a da proxima acao pode ser passada. */
export function validarContato(
  e: Partial<Record<keyof ContatoEntrada, unknown>>,
  hoje: string,
): { ok: true; valor: ContatoEntrada } | { ok: false; faltando: string[] } {
  const tipo = texto(e.tipo);
  const data = texto(e.data);
  const resumo = texto(e.resumo);
  const proximaAcao = texto(e.proximaAcao);
  const proximaAcaoEm = texto(e.proximaAcaoEm);

  const faltando: string[] = [];
  if (!(TIPOS_CONTATO as readonly string[]).includes(tipo)) faltando.push('Tipo');
  if (!diaValido(data)) faltando.push('Data');
  else if (data > hoje) faltando.push('Data do contato não pode ser futura');
  if (!resumo) faltando.push('Resumo');
  if (!proximaAcao) faltando.push('Próxima ação');
  if (!diaValido(proximaAcaoEm)) faltando.push('Data da próxima ação');
  if (faltando.length > 0) return { ok: false, faltando };
  return { ok: true, valor: { tipo, data, resumo, proximaAcao, proximaAcaoEm } };
}
