/**
 * Regras da sincronização com as planilhas da pasta de rede, como no site de
 * prospecção (manual, capítulo 13). Puro, sem banco.
 *
 * Consolidado oficial (13.2): "o cadastral prevalece, o comercial é protegido".
 * O que a planilha traz substitui o dado cadastral (célula vazia nunca apaga);
 * CNPJ, razão social e ID VSM só preenchem o vazio; status comercial,
 * responsável, prioridade, observações e o resto do comercial nunca mudam numa
 * ficha que já existe.
 *
 * Planilha Vivensis (13.3): não cria ficha. Capilaridade-vsm manda em vendas,
 * instalações e "já vendeu"; nas fichas VSM, também na pendência e no Status
 * VSM ("Aprovado"). Instaladoras-wfm só preenche contato e telefone do
 * responsável vazios. As outras abas não são lidas.
 *
 * Cada regra devolve as `Alteracoes` (só o que muda) e os `donos`: os campos
 * que a planilha trouxe preenchidos. O espelho do site não regrava os donos (a
 * plataforma é a fonte deles); o resto continua vindo do site.
 */
import type { CamposStarlink } from '../../esteira/starlink';
import type { SituacaoCadastroStarlink } from '@prisma/client';
import { trilhoDaPendencia, VIVENSIS } from '../espelho/mapear';
import type { LinhaDaAba } from './leitura';

// ---------------------------------------------------------------------------
// Valores
// ---------------------------------------------------------------------------

const semAcento = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .trim();

/** Texto da célula; vazio e "-" são ausência de valor. */
export function texto(v: string | undefined): string | null {
  const t = (v ?? '').replace(/\s+/g, ' ').trim();
  return t === '' || t === '-' ? null : t;
}

/** CNPJ só com dígitos; a célula numérica perde o zero da frente (13 dígitos). */
export function cnpjDe(v: string | undefined): string | null {
  const d = (v ?? '').replace(/\D/g, '');
  if (d.length === 13) return `0${d}`;
  return d.length === 14 ? d : null;
}

/** "Sim…" → true, "Não…" → false; o resto → null. */
export function simNao(v: string | undefined): boolean | null {
  const t = semAcento(v ?? '');
  if (t.startsWith('sim')) return true;
  if (t.startsWith('nao')) return false;
  return null;
}

/** "Nenhuma" → 0, "1" → 1, "2 a 3" → 2, "Mais de 5" → 6. */
export function quantidade(v: string | undefined): number | null {
  const t = semAcento(v ?? '');
  if (!t) return null;
  if (t.startsWith('nenhum')) return 0;
  const n = /\d+/.exec(t);
  if (!n) return null;
  return t.startsWith('mais de') ? Number(n[0]) + 1 : Number(n[0]);
}

/** Inteiro da célula ("3", "3.0"); vazio → null. */
export function inteiro(v: string | undefined): number | null {
  const t = (v ?? '').trim();
  if (!/^-?\d+(?:[.,]0+)?$/.test(t)) return null;
  return Math.trunc(Number(t.replace(',', '.')));
}

/** "dd/mm/aaaa" (como a leitura entrega uma data) → meia-noite UTC; texto → null. */
export function data(v: string | undefined): Date | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec((v ?? '').trim());
  if (!m) return null;
  const [d, me, a] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const r = new Date(Date.UTC(a, me - 1, d));
  return r.getUTCFullYear() === a && r.getUTCMonth() === me - 1 && r.getUTCDate() === d ? r : null;
}

/** ID do parceiro no VSM: só dígitos ("4280", "4280.0" → "4280"). */
export function idVsmDe(v: string | null | undefined): string | null {
  const t = (v ?? '').trim().replace(/[.,]0+$/, '');
  return /^\d{1,9}$/.test(t) ? String(Number(t)) : null;
}

/** Situação do cadastro pela marcação da coluna "(auto)", na ordem do manual 2.4. */
export function situacaoDoTexto(v: string | null): { situacao: SituacaoCadastroStarlink; obs: string | null } | null {
  if (!v) return null;
  const t = semAcento(v);
  if (t.includes('chave') && t.includes('pix')) return { situacao: 'CHAVE_PIX', obs: null };
  if (t.includes('inapto')) return { situacao: 'INAPTO_CNAE', obs: null };
  if (t.includes('nao cadastr')) return { situacao: 'NAO_CADASTRADO', obs: null };
  if (t.includes('cadastr') && t.includes('vsm')) return { situacao: 'CADASTRO_VSM', obs: null };
  if (t === 'pronto') return { situacao: 'PRONTO', obs: null };
  return { situacao: 'OUTRO', obs: v };
}

/** Status VSM nos textos dela (manual 2.3): o da planilha, com a grafia dela. */
const STATUS_VSM = ['Aprovado', 'Reprovado', 'Impossibilitado de ser cadastrado', 'Pendente', 'Não cadastrado ainda'];
export function statusVsmDe(v: string | null): string | null {
  if (!v) return null;
  const t = semAcento(v);
  return STATUS_VSM.find((s) => semAcento(s) === t) ?? (t.startsWith('impossibilitado') ? 'Impossibilitado de ser cadastrado' : v);
}

// ---------------------------------------------------------------------------
// Consolidado oficial (aba Sheet1)
// ---------------------------------------------------------------------------

export type LinhaConsolidado = {
  numero: number;
  cnpj: string | null;
  razaoSocial: string | null;
  nomeFantasia: string | null;
  inscricaoEstadual: string | null;
  email: string | null;
  telefone: string | null;
  whatsapp: string | null;
  cargo: string | null;
  proprietario: string | null;
  cep: string | null;
  logradouro: string | null;
  numeroEndereco: string | null;
  complemento: string | null;
  cidade: string | null;
  uf: string | null;
  lojaFisica: boolean | null;
  qtdLojas: number | null;
  trabalhaTelecom: boolean | null;
  equipeTecnica: boolean | null;
  expAntenas: boolean | null;
  produtos: string | null;
  dataCadastro: Date | null;
  statusVsm: string | null;
  idVsm: string | null;
  situacao: string | null;
  pendenciaVsm: string | null;
  /** Coluna OBS: o consultor que atende (Mateus, Márcio…). */
  consultor: string | null;
};

/** Valor da primeira coluna cujo cabeçalho (normalizado) passa no teste. */
function coluna(valores: Record<string, string>, teste: (cabecalho: string) => boolean): string | undefined {
  const chave = Object.keys(valores).find(teste);
  return chave === undefined ? undefined : valores[chave];
}
const igual = (alvo: string) => (c: string) => c === alvo;
const comeca = (alvo: string) => (c: string) => c.startsWith(alvo);

/** Endereço "AVENIDA" + "Goiás" → "AVENIDA Goiás" (sem repetir o tipo que já está no logradouro). */
function logradouroCom(tipo: string | null, logradouro: string | null): string | null {
  if (!logradouro) return null;
  if (!tipo || semAcento(logradouro).startsWith(semAcento(tipo))) return logradouro;
  return `${tipo} ${logradouro}`;
}

/** Cidade da coluna CIDADE SEDE (fórmula do ViaCEP): o texto de erro dela não é cidade. */
function cidadeDe(v: string | undefined): string | null {
  const t = texto(v);
  return t && !semAcento(t).startsWith('cep nao encontrado') ? t : null;
}

/** UF de 2 letras. */
const ufDe = (v: string | undefined): string | null => {
  const t = (v ?? '').trim().toUpperCase();
  return /^[A-Z]{2}$/.test(t) ? t : null;
};

export function linhaDoConsolidado(l: LinhaDaAba): LinhaConsolidado | null {
  const v = l.valores;
  const c = (teste: (cabecalho: string) => boolean) => coluna(v, teste);
  const cnpj = cnpjDe(c(igual('cnpj')));
  const razaoSocial = texto(c(igual('razao social')));
  const nomeFantasia = texto(c(igual('nome fantasia')));
  // Linha de fórmula sem formulário (o fim da aba): nada a sincronizar.
  if (!cnpj && !razaoSocial && !nomeFantasia) return null;
  const equipe = semAcento(c(comeca('possui equipe tecnica')) ?? '');
  return {
    numero: l.numero,
    cnpj,
    razaoSocial,
    nomeFantasia,
    inscricaoEstadual: texto(c(comeca('inscricao estadual'))),
    email: texto(c(igual('e-mail'))),
    telefone: texto(c(comeca('telefone'))),
    whatsapp: texto(c(comeca('whatsapp'))),
    cargo: texto(c(comeca('cargo'))),
    proprietario: texto(c(comeca('nome do proprietario'))),
    cep: texto(c(igual('cep'))),
    logradouro: logradouroCom(texto(c(igual('tipo de logradouro'))), texto(c(igual('logradouro')))),
    numeroEndereco: texto(c(igual('numero'))),
    complemento: texto(c(igual('complemento'))),
    cidade: cidadeDe(c(igual('cidade sede'))),
    uf: ufDe(c(igual('uf'))) ?? ufDe(c(comeca('estado (uf)'))),
    lojaFisica: simNao(c(comeca('possui loja fisica'))),
    qtdLojas: quantidade(c(comeca('quantidade de lojas'))),
    trabalhaTelecom: simNao(c(comeca('ja atua com venda'))),
    equipeTecnica: equipe ? equipe.startsWith('sim') : null,
    expAntenas: simNao(c(comeca('ja realiza instalacoes'))),
    produtos: texto(c(comeca('qual credenciamento'))),
    dataCadastro: data(c(comeca('cadastro feito em'))),
    statusVsm: statusVsmDe(texto(c(igual('status vivensis (auto)'))) ?? texto(c(igual('status vivensis')))),
    idVsm: idVsmDe(c((k) => k.includes('cad vivensis'))) ?? idVsmDe(c(igual('id parceiro'))),
    situacao: texto(c(comeca('situacao do cadastro'))),
    pendenciaVsm: texto(c(comeca('pendencia treino'))),
    consultor: texto(c(igual('obs'))),
  };
}

/**
 * Linhas do consolidado; o mesmo CNPJ repetido vira uma linha só (a de baixo,
 * mais nova, completa a de cima: célula vazia não apaga).
 */
export function lerConsolidado(linhas: LinhaDaAba[]): LinhaConsolidado[] {
  const porCnpj = new Map<string, LinhaConsolidado>();
  const semCnpj: LinhaConsolidado[] = [];
  for (const bruta of linhas) {
    const l = linhaDoConsolidado(bruta);
    if (!l) continue;
    if (!l.cnpj) {
      semCnpj.push(l);
      continue;
    }
    const antes = porCnpj.get(l.cnpj);
    porCnpj.set(
      l.cnpj,
      antes ? (Object.fromEntries(Object.entries(l).map(([k, val]) => [k, val ?? antes[k as keyof LinhaConsolidado]])) as LinhaConsolidado) : l,
    );
  }
  return [...porCnpj.values(), ...semCnpj];
}

// ---------------------------------------------------------------------------
// Alterações num cartão
// ---------------------------------------------------------------------------

/** Dados da conta (empresa) que a planilha mexe. */
export type ContaDaPlanilha = {
  razaoSocial: string | null;
  cnpj: string | null;
  nomeFantasia: string | null;
  inscricaoEstadual: string | null;
  telefone: string | null;
  email: string | null;
  cep: string | null;
  logradouro: string | null;
  numero: string | null;
  complemento: string | null;
  cidade: string | null;
  uf: string | null;
};

/** O cartão como está, no que as regras leem. */
export type CartaoAtual = {
  starlink: Partial<CamposStarlink>;
  conta: ContaDaPlanilha | null;
  contato: { cidade: string | null; uf: string | null };
};

export type Alteracoes = {
  starlink: Partial<CamposStarlink>;
  conta: Partial<ContaDaPlanilha>;
  contato: Partial<{ cidade: string; uf: string }>;
  /** Campos que a planilha trouxe preenchidos ("starlink.x", "conta.x", "contato.x"). */
  donos: string[];
};

const vazio = (v: unknown) => v === null || v === undefined || v === '';
/** Datas pelo instante; texto sem olhar maiúscula nem espaço da ponta ("Jaraguá" = "JARAGUÁ"). */
const mesmo = (a: unknown, b: unknown) => {
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  if (typeof a === 'string' && typeof b === 'string') return a.trim().toLocaleUpperCase('pt-BR') === b.trim().toLocaleUpperCase('pt-BR');
  return (a ?? null) === (b ?? null);
};

function novoConjunto(): Alteracoes {
  return { starlink: {}, conta: {}, contato: {}, donos: [] };
}

type Alvo = 'starlink' | 'conta' | 'contato';

function atualDe(cartao: CartaoAtual, alvo: Alvo, campo: string): unknown {
  if (alvo === 'starlink') return (cartao.starlink as Record<string, unknown>)[campo];
  if (alvo === 'conta') return cartao.conta ? (cartao.conta as Record<string, unknown>)[campo] : null;
  return (cartao.contato as Record<string, unknown>)[campo];
}

/** A planilha substitui quando traz valor, e passa a ser a dona do campo. */
function substitui(a: Alteracoes, cartao: CartaoAtual, alvo: Alvo, campo: string, novo: unknown) {
  if (vazio(novo)) return;
  a.donos.push(`${alvo}.${campo}`);
  if (!mesmo(atualDe(cartao, alvo, campo), novo)) (a[alvo] as Record<string, unknown>)[campo] = novo;
}

/** A planilha só preenche o que está vazio (não vira dona: o site continua mandando). */
function preenche(a: Alteracoes, cartao: CartaoAtual, alvo: Alvo, campo: string, novo: unknown) {
  if (vazio(novo) || !vazio(atualDe(cartao, alvo, campo))) return;
  (a[alvo] as Record<string, unknown>)[campo] = novo;
}

/** Pendência e o trilho que sai dela (a mesma regra do espelho). */
function pendencia(a: Alteracoes, cartao: CartaoAtual, valor: string | null) {
  if (!valor) return;
  substitui(a, cartao, 'starlink', 'pendenciaVsm', valor);
  for (const [campo, novo] of Object.entries(trilhoDaPendencia(valor))) {
    a.donos.push(`starlink.${campo}`);
    if (!mesmo(atualDe(cartao, 'starlink', campo), novo)) (a.starlink as Record<string, unknown>)[campo] = novo;
  }
}

/** Status VSM e os dois campos que saem dele (como `mapearEmpresa`). */
function statusVsm(a: Alteracoes, cartao: CartaoAtual, valor: string | null) {
  if (!valor) return;
  substitui(a, cartao, 'starlink', 'statusVsm', valor);
  for (const [campo, novo] of Object.entries({ vivensisStatus: VIVENSIS[valor] ?? null, vsm: valor === 'Aprovado' ? true : null })) {
    a.donos.push(`starlink.${campo}`);
    if (!mesmo(atualDe(cartao, 'starlink', campo), novo)) (a.starlink as Record<string, unknown>)[campo] = novo;
  }
}

/** Manual 13.2. A linha do consolidado é de formulário: a ficha sem origem fica com Formulário. */
export function alteracoesDoConsolidado(l: LinhaConsolidado, cartao: CartaoAtual): Alteracoes {
  const a = novoConjunto();
  // Trava cadastral: só preenchem o vazio.
  preenche(a, cartao, 'conta', 'cnpj', l.cnpj);
  preenche(a, cartao, 'conta', 'razaoSocial', l.razaoSocial);
  preenche(a, cartao, 'starlink', 'idVsm', l.idVsm);
  // Cadastral: a planilha prevalece.
  substitui(a, cartao, 'conta', 'nomeFantasia', l.nomeFantasia);
  substitui(a, cartao, 'conta', 'inscricaoEstadual', l.inscricaoEstadual);
  substitui(a, cartao, 'starlink', 'inscricaoEstadual', l.inscricaoEstadual);
  substitui(a, cartao, 'conta', 'telefone', l.telefone ?? l.whatsapp);
  substitui(a, cartao, 'conta', 'email', l.email);
  substitui(a, cartao, 'conta', 'cep', l.cep);
  substitui(a, cartao, 'conta', 'logradouro', l.logradouro);
  substitui(a, cartao, 'conta', 'numero', l.numeroEndereco);
  substitui(a, cartao, 'conta', 'complemento', l.complemento);
  substitui(a, cartao, 'conta', 'cidade', l.cidade);
  substitui(a, cartao, 'conta', 'uf', l.uf);
  substitui(a, cartao, 'contato', 'cidade', l.cidade);
  substitui(a, cartao, 'contato', 'uf', l.uf);
  substitui(a, cartao, 'starlink', 'respNome', l.proprietario);
  substitui(a, cartao, 'starlink', 'respCargo', l.cargo);
  substitui(a, cartao, 'starlink', 'respTelefone', l.telefone);
  substitui(a, cartao, 'starlink', 'respWhatsapp', l.whatsapp);
  substitui(a, cartao, 'starlink', 'respEmail', l.email);
  substitui(a, cartao, 'starlink', 'produtos', l.produtos);
  substitui(a, cartao, 'starlink', 'lojaFisica', l.lojaFisica);
  substitui(a, cartao, 'starlink', 'qtdFiliais', l.qtdLojas);
  substitui(a, cartao, 'starlink', 'trabalhaTelecom', l.trabalhaTelecom);
  substitui(a, cartao, 'starlink', 'equipeTecnica', l.equipeTecnica);
  substitui(a, cartao, 'starlink', 'expAntenas', l.expAntenas);
  substitui(a, cartao, 'starlink', 'dataCadastro', l.dataCadastro);
  const situacao = situacaoDoTexto(l.situacao);
  if (situacao) {
    substitui(a, cartao, 'starlink', 'situacaoCadastro', situacao.situacao);
    a.donos.push('starlink.situacaoCadastroObs');
    if (!mesmo(cartao.starlink.situacaoCadastroObs, situacao.obs)) a.starlink.situacaoCadastroObs = situacao.obs;
  }
  // Fichas de Formulário: Status VSM e pendência vêm do consolidado (manual 2.3).
  statusVsm(a, cartao, l.statusVsm);
  pendencia(a, cartao, l.pendenciaVsm);
  // A origem é comercial (o site também a edita): Formulário só na ficha sem origem.
  preenche(a, cartao, 'starlink', 'origemLead', 'FORMULARIO');
  preenche(a, cartao, 'starlink', 'origemContato', 'Formulário');
  return a;
}

// ---------------------------------------------------------------------------
// Planilha Vivensis
// ---------------------------------------------------------------------------

export type LinhaCapilaridade = {
  numero: number;
  idVsm: string;
  uf: string | null;
  municipio: string | null;
  empresa: string | null;
  pendencia: string | null;
  vendas: number | null;
  instalacoes: number | null;
};

export function lerCapilaridade(linhas: LinhaDaAba[]): LinhaCapilaridade[] {
  const r: LinhaCapilaridade[] = [];
  for (const { numero, valores: v } of linhas) {
    const idVsm = idVsmDe(coluna(v, igual('id parceiro')));
    if (!idVsm) continue;
    r.push({
      numero,
      idVsm,
      uf: ufDe(coluna(v, igual('uf'))),
      municipio: texto(coluna(v, igual('municipio'))),
      empresa: texto(coluna(v, igual('empresa'))),
      pendencia: texto(coluna(v, comeca('pendencia treino'))),
      vendas: inteiro(coluna(v, comeca('vendas concluidas'))),
      instalacoes: inteiro(coluna(v, comeca('instalacoes executadas'))),
    });
  }
  return r;
}

/**
 * Manual 13.3, aba Capilaridade-vsm. Vendas e instalações vazias ficam como
 * estão (a célula vazia não apaga, como no consolidado).
 */
export function alteracoesDaCapilaridade(l: LinhaCapilaridade, cartao: CartaoAtual): Alteracoes {
  const a = novoConjunto();
  substitui(a, cartao, 'starlink', 'vendasVsm', l.vendas);
  substitui(a, cartao, 'starlink', 'instalacoesVsm', l.instalacoes);
  if ((l.vendas ?? 0) > 0) substitui(a, cartao, 'starlink', 'jaVendeu', true);
  if (cartao.starlink.origemLead === 'VSM') {
    pendencia(a, cartao, l.pendencia);
    statusVsm(a, cartao, 'Aprovado');
  }
  return a;
}

export type LinhaInstaladora = { numero: number; cnpj: string; contato: string | null; celular: string | null };

export function lerInstaladoras(linhas: LinhaDaAba[]): LinhaInstaladora[] {
  const r: LinhaInstaladora[] = [];
  for (const { numero, valores: v } of linhas) {
    const cnpj = cnpjDe(coluna(v, igual('cnpj')));
    if (!cnpj) continue;
    r.push({ numero, cnpj, contato: texto(coluna(v, igual('nome do contato'))), celular: texto(coluna(v, igual('celular do contato'))) });
  }
  return r;
}

/** Manual 13.3, aba Instaladoras-wfm: só preenche o responsável vazio. */
export function alteracoesDaInstaladora(l: LinhaInstaladora, cartao: CartaoAtual): Alteracoes {
  const a = novoConjunto();
  preenche(a, cartao, 'starlink', 'respNome', l.contato);
  preenche(a, cartao, 'starlink', 'respTelefone', l.celular);
  return a;
}

/** Nada muda (os donos podem existir: o valor já era o da planilha). */
export function semMudanca(a: Alteracoes): boolean {
  return !Object.keys(a.starlink).length && !Object.keys(a.conta).length && !Object.keys(a.contato).length;
}
