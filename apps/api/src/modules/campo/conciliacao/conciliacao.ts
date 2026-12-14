/**
 * Conciliação do Campo Starlink: pares de cartões que provavelmente são o mesmo
 * parceiro. Mesma regra do site de prospecção: chave decisiva (aqui, mesmo
 * contato ou mesmo CPF; CNPJ já é único por conta na plataforma) é certeza;
 * sem ela, soma sinais fracos e nome sozinho nunca basta. CNPJs diferentes dos
 * dois lados são empresas distintas: nunca é certeza, e afasta o par.
 * ID VSM igual é certeza e ID VSM diferente dos dois lados descarta o par
 * (filiais são cadastros distintos), exatamente como no site dela.
 */
import type { CamposStarlink } from '../../esteira/starlink';

export type FichaConciliacao = {
  id: string;
  contatoId: string;
  cpf: string | null;
  /** CNPJ da empresa do cartão (nulo quando o cartão é só da pessoa). */
  cnpj: string | null;
  /** ID VSM do cartão (vem do espelho); compara só os dígitos iniciais, como o site dela. */
  idVsm: string | null;
  origemContato?: string | null;
  /** Campos Starlink preenchidos: desempata quem fica. */
  camposPreenchidos: number;
  /** Nome da conta, razão social, nome fantasia e nome do contato (os que existirem). */
  nomes: string[];
  fantasia: string | null;
  /** Telefones crus (contato e conta). */
  telefones: string[];
  email: string | null;
  cidade: string | null;
  uf: string | null;
  etapaOrdem: number;
  /** Etapa de saída (perdido/desistiu). */
  etapaSaida: boolean;
  ultimaInteracaoEm: Date;
  /** Cadastro do cartão (usado como último critério do mestre sugerido). */
  criadoEm?: Date;
};

export type SinalConciliacao = 'idVsm' | 'idVsmDiferente' | 'contato' | 'cpf' | 'nome' | 'nomeFantasia' | 'telefone' | 'cidade' | 'uf' | 'email' | 'cnpjDiferente';
export type Pontuacao = { score: number; sinais: Partial<Record<SinalConciliacao, true>>; decisivo: boolean };
export type Confianca = 'CERTEZA' | 'PROVAVEL' | 'POSSIVEL';
export type ParConciliacao = Pontuacao & { chave: string; a: string; b: string; confianca: Confianca; principal: string };

/** Pesos do site dela (somam 100 no caso ideal sem chave). */
const PESO = { nome: 34, nomeFantasia: 10, telefone: 30, cidade: 14, uf: 6, email: 20 } as const;
/** CNPJs diferentes dos dois lados: tira mais que nome + telefone juntos valem. */
const PENALIDADE_CNPJ_DIFERENTE = 60;
/** Mesma pessoa com duas empresas: vira "possível", para alguém conferir. */
const SCORE_MESMO_CONTATO_CNPJ_DIFERENTE = 50;
/** Abaixo disso a semelhança é fraca demais para virar par. */
export const CONCILIACAO_MINIMO = 45;
/** A partir daqui o par é "provável"; entre o mínimo e isto, "possível". */
const PROVAVEL_MINIMO = 70;
/** Palavra de nome presente em mais fichas que isto (na mesma UF) não serve para aproximar. */
const BALDE_NOME_MAX = 150;

const STOP = new Set([
  'ltda', 'me', 'epp', 'eireli', 'sa', 's', 'a', 'cia', 'mei', 'eir',
  'comercio', 'comercial', 'servicos', 'servico', 'e', 'de', 'da', 'do', 'dos', 'das',
]);

function normalizar(s: string | null | undefined): string {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

function digitos(s: string | null | undefined): string {
  return String(s ?? '').replace(/\D/g, '');
}

/** DDD + 8 últimos dígitos: casa celular com e sem o nono dígito, com e sem o 55. */
export function chaveDoTelefone(tel: string | null | undefined): string | null {
  let d = digitos(tel);
  if (d.length >= 12 && d.startsWith('55')) d = d.slice(2);
  if (d.length < 10 || d.length > 11) return null;
  return d.slice(0, 2) + d.slice(-8);
}

function palavras(s: string | null | undefined): Set<string> {
  const base = normalizar(s).replace(/[^a-z0-9 ]+/g, ' ');
  return new Set(base.split(' ').filter((t) => t.length >= 2 && !STOP.has(t)));
}

/** Jaccard das palavras significativas (0..1). */
export function similaridadeDeNome(a: string | null | undefined, b: string | null | undefined): number {
  const pa = palavras(a);
  const pb = palavras(b);
  if (!pa.size || !pb.size) return 0;
  let comuns = 0;
  for (const t of pa) if (pb.has(t)) comuns += 1;
  return comuns / (pa.size + pb.size - comuns);
}

export function chaveDoPar(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

function telefonesDe(f: FichaConciliacao): Set<string> {
  const s = new Set<string>();
  for (const t of f.telefones) {
    const k = chaveDoTelefone(t);
    if (k) s.add(k);
  }
  return s;
}

/** Dígitos iniciais do ID VSM ("4711 - filial" → "4711"), a normalização do site dela. */
export function normalizarIdVsm(s: string | null | undefined): string {
  return String(s ?? '').trim().match(/^\d+/)?.[0] ?? '';
}

function cnpjsDiferentes(a: FichaConciliacao, b: FichaConciliacao): boolean {
  const ca = digitos(a.cnpj);
  const cb = digitos(b.cnpj);
  return ca.length > 0 && cb.length > 0 && ca !== cb;
}

export function pontuar(a: FichaConciliacao, b: FichaConciliacao): Pontuacao {
  const va = normalizarIdVsm(a.idVsm);
  const vb = normalizarIdVsm(b.idVsm);
  if (va && vb) {
    if (va !== vb) return { score: 0, sinais: { idVsmDiferente: true }, decisivo: false };
    return { score: 100, sinais: { idVsm: true }, decisivo: true };
  }
  const outraEmpresa = cnpjsDiferentes(a, b);
  const cpfA = digitos(a.cpf);
  const mesmaPessoa: Pontuacao['sinais'] | null =
    a.contatoId === b.contatoId ? { contato: true } : cpfA.length === 11 && cpfA === digitos(b.cpf) ? { cpf: true } : null;
  if (mesmaPessoa) {
    if (!outraEmpresa) return { score: 100, sinais: mesmaPessoa, decisivo: true };
    return { score: SCORE_MESMO_CONTATO_CNPJ_DIFERENTE, sinais: { ...mesmaPessoa, cnpjDiferente: true }, decisivo: false };
  }

  const sinais: Pontuacao['sinais'] = {};
  let score = 0;

  let simNome = 0;
  for (const na of a.nomes) for (const nb of b.nomes) simNome = Math.max(simNome, similaridadeDeNome(na, nb));
  if (simNome >= 0.6) {
    sinais.nome = true;
    score += PESO.nome * Math.min(1, simNome);
  }

  const fa = normalizar(a.fantasia);
  if (fa && fa === normalizar(b.fantasia)) {
    sinais.nomeFantasia = true;
    score += PESO.nomeFantasia;
  }

  const telB = telefonesDe(b);
  for (const t of telefonesDe(a)) {
    if (telB.has(t)) {
      sinais.telefone = true;
      score += PESO.telefone;
      break;
    }
  }

  const ca = normalizar(a.cidade);
  if (ca && ca === normalizar(b.cidade)) {
    sinais.cidade = true;
    score += PESO.cidade;
  }

  const ua = normalizar(a.uf);
  const ub = normalizar(b.uf);
  if (ua && ub) {
    if (ua === ub) {
      sinais.uf = true;
      score += PESO.uf;
    } else score -= PESO.uf * 2;
  }

  const ea = normalizar(a.email);
  if (ea && ea === normalizar(b.email)) {
    sinais.email = true;
    score += PESO.email;
  }

  if (outraEmpresa) {
    sinais.cnpjDiferente = true;
    score -= PENALIDADE_CNPJ_DIFERENTE;
  }

  return { score: Math.max(0, Math.round(score)), sinais, decisivo: false };
}

/**
 * Quem fica: etapa viva antes de saída; depois o cartão com empresa (CNPJ); depois
 * a etapa mais avançada; depois o mais completo; por fim a interação mais recente.
 * Os campos vazios de quem fica são completados pelo outro, então ficar com o
 * cartão com CNPJ não perde o andamento registrado no outro.
 */
export function escolherPrincipal(a: FichaConciliacao, b: FichaConciliacao): string {
  const origemA = normalizar(a.origemContato);
  const origemB = normalizar(b.origemContato);
  const formularioA = origemA.includes('formulario');
  const formularioB = origemB.includes('formulario');
  if (formularioA !== formularioB) return formularioA ? a.id : b.id;
  const vsmA = normalizarIdVsm(a.idVsm).length > 0;
  const vsmB = normalizarIdVsm(b.idVsm).length > 0;
  if (vsmA !== vsmB) return vsmA ? b.id : a.id;
  if (a.criadoEm && b.criadoEm && a.criadoEm.getTime() !== b.criadoEm.getTime()) return a.criadoEm < b.criadoEm ? a.id : b.id;
  // Compatibilidade para cartões anteriores à identificação de origem/data no payload.
  if (a.etapaSaida !== b.etapaSaida) return a.etapaSaida ? b.id : a.id;
  const temA = digitos(a.cnpj).length > 0;
  const temB = digitos(b.cnpj).length > 0;
  if (temA !== temB) return temA ? a.id : b.id;
  if (a.etapaOrdem !== b.etapaOrdem) return a.etapaOrdem > b.etapaOrdem ? a.id : b.id;
  if (a.camposPreenchidos !== b.camposPreenchidos) return a.camposPreenchidos > b.camposPreenchidos ? a.id : b.id;
  return a.ultimaInteracaoEm.getTime() >= b.ultimaInteracaoEm.getTime() ? a.id : b.id;
}

/**
 * Compara só fichas que dividem algum sinal (ID VSM, contato, CPF, telefone ou uma
 * palavra do nome na mesma UF) — não todas contra todas.
 */
export function encontrarPares(fichas: FichaConciliacao[], recusados: ReadonlySet<string>): ParConciliacao[] {
  const baldes = new Map<string, FichaConciliacao[]>();
  const porNoBalde = (k: string, f: FichaConciliacao) => {
    const g = baldes.get(k);
    if (g) g.push(f);
    else baldes.set(k, [f]);
  };
  for (const f of fichas) {
    porNoBalde(`p:${f.contatoId}`, f);
    const vsm = normalizarIdVsm(f.idVsm);
    if (vsm) porNoBalde(`v:${vsm}`, f);
    const cpf = digitos(f.cpf);
    if (cpf.length === 11) porNoBalde(`c:${cpf}`, f);
    for (const t of telefonesDe(f)) porNoBalde(`t:${t}`, f);
    const uf = normalizar(f.uf);
    const ps = new Set<string>();
    for (const n of f.nomes) for (const p of palavras(n)) ps.add(p);
    for (const p of ps) porNoBalde(`n:${p}|${uf}`, f);
  }

  const vistos = new Set<string>();
  const pares: ParConciliacao[] = [];
  for (const [k, grupo] of baldes) {
    if (grupo.length < 2) continue;
    if (k.startsWith('n:') && grupo.length > BALDE_NOME_MAX) continue;
    for (let i = 0; i < grupo.length; i++) {
      for (let j = i + 1; j < grupo.length; j++) {
        const a = grupo[i]!;
        const b = grupo[j]!;
        if (a.id === b.id) continue;
        const chave = chaveDoPar(a.id, b.id);
        if (vistos.has(chave)) continue;
        vistos.add(chave);
        if (recusados.has(chave)) continue;
        const p = pontuar(a, b);
        if (!p.decisivo && p.score < CONCILIACAO_MINIMO) continue;
        const confianca: Confianca = p.decisivo ? 'CERTEZA' : p.score >= PROVAVEL_MINIMO ? 'PROVAVEL' : 'POSSIVEL';
        const [x, y] = a.id < b.id ? [a, b] : [b, a];
        pares.push({ ...p, chave, a: x.id, b: y.id, confianca, principal: escolherPrincipal(x, y) });
      }
    }
  }
  const peso: Record<Confianca, number> = { CERTEZA: 0, PROVAVEL: 1, POSSIVEL: 2 };
  return pares.sort((p, q) => peso[p.confianca] - peso[q.confianca] || q.score - p.score || p.chave.localeCompare(q.chave));
}

/** Campos Starlink que o principal tem vazios (null) e o absorvido tem preenchidos. Não sobrescreve nada. */
export function camposParaCompletar(principal: CamposStarlink, absorvido: CamposStarlink): Partial<CamposStarlink> {
  const saida: Record<string, unknown> = {};
  for (const k of Object.keys(absorvido) as (keyof CamposStarlink)[]) {
    if (principal[k] == null && absorvido[k] != null) saida[k] = absorvido[k];
  }
  return saida as Partial<CamposStarlink>;
}
