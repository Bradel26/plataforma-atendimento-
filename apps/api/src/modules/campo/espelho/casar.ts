/**
 * Empresa do site de prospecção ↔ cartão da plataforma, e nome do responsável
 * dela ↔ usuário. Puro, sem banco.
 *
 * Ordem: vínculo já gravado, CNPJ, telefone, nome parecido na mesma cidade. No
 * primeiro critério que encontra algo, um candidato liga; mais de um é ambíguo
 * (não liga nem cria — vai para conferência). Vários ids dela podem cair no
 * mesmo cartão (cartões fundidos na Conciliação continuam fundidos).
 *
 * Empresas dela que dividem telefone (filiais, mesmo dono) não caem num cartão
 * só: se o cartão já é de outra empresa dela, ou se uma delas tem o nome dele,
 * as demais ganham cartão próprio (`separados`), como no site dela.
 */
import { chaveDoTelefone, similaridadeDeNome } from '../conciliacao/conciliacao';
import type { CartaoEspelhado } from './mapear';

export type CartaoParaCasar = { id: string; cnpj: string | null; telefones: string[]; nomes: string[]; cidade: string | null; uf: string | null };

export type Casamento = {
  ligados: Array<{ idDela: number; credenciamentoId: string }>;
  novos: number[];
  /** Ganham cartão novo com contato próprio: o telefone delas já é de outro cartão. */
  separados: number[];
  ambiguos: Array<{ idDela: number; nome: string; candidatos: string[] }>;
};

const NOME_MINIMO = 0.9;
/** Prefixo mínimo (em letras) para aceitar nome truncado (o site dela corta em ~30). */
const PREFIXO_MINIMO = 15;

const normal = (s: string | null | undefined) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** Nome sem os números (MEI traz o CNPJ no começo, às vezes cortado). */
const semNumeros = (s: string | null | undefined) => normal(s).replace(/\d+/g, ' ').replace(/\s+/g, ' ').trim();

/** Mesmo nome: palavras quase iguais sem os números, ou um é o começo do outro (nome truncado). */
function mesmoNome(a: string | null | undefined, b: string | null | undefined): boolean {
  const na = semNumeros(a);
  const nb = semNumeros(b);
  if (!na || !nb) return false;
  if (similaridadeDeNome(na, nb) >= NOME_MINIMO) return true;
  const [curto, longo] = na.length <= nb.length ? [na, nb] : [nb, na];
  return curto.length >= PREFIXO_MINIMO && longo.startsWith(curto);
}

export function casarEmpresas(empresas: Array<{ idDela: number; cartao: CartaoEspelhado }>, cartoes: CartaoParaCasar[], vinculos: Map<number, string>): Casamento {
  const r: Casamento = { ligados: [], novos: [], separados: [], ambiguos: [] };
  const porCnpj = new Map<string, string[]>();
  const porTelefone = new Map<string, string[]>();
  const juntar = (m: Map<string, string[]>, k: string | null, id: string) => {
    if (!k) return;
    const l = m.get(k) ?? [];
    if (!l.includes(id)) l.push(id);
    m.set(k, l);
  };
  for (const c of cartoes) {
    juntar(porCnpj, c.cnpj, c.id);
    for (const t of c.telefones) juntar(porTelefone, chaveDoTelefone(t), c.id);
  }
  const cnpjDe = new Map(cartoes.map((c) => [c.id, c.cnpj]));

  // Ligações por telefone/nome ficam em espera: se o cartão já for de outra empresa dela, são ambíguas.
  const fracas: Array<{ idDela: number; nome: string; credenciamentoId: string; parceiro: CartaoEspelhado['parceiro'] }> = [];
  // Mesmo estado e mesma cidade; cartão daqui sem cidade (ou sem UF) também vale: 640 de 925 estão assim.
  const porNome = (p: CartaoEspelhado['parceiro']) => {
    const cidade = normal(p.cidade);
    return cartoes
      .filter((c) => (!c.uf || c.uf === p.uf) && (!normal(c.cidade) || normal(c.cidade) === cidade) && (!p.cnpj || !c.cnpj))
      .filter((c) => c.nomes.some((n) => mesmoNome(n, p.nome) || (p.empresa != null && mesmoNome(n, p.empresa))))
      .map((c) => c.id);
  };
  for (const { idDela, cartao } of empresas) {
    const p = cartao.parceiro;
    const ja = vinculos.get(idDela);
    let candidatos: string[] = ja ? [ja] : [];
    if (!candidatos.length && p.cnpj) candidatos = porCnpj.get(p.cnpj) ?? [];
    const forte = candidatos.length > 0;
    if (!candidatos.length) {
      // CNPJ diferente dos dois lados = empresas diferentes, mesmo com o mesmo telefone.
      candidatos = (porTelefone.get(chaveDoTelefone(p.telefone) ?? '') ?? []).filter((id) => !p.cnpj || !cnpjDe.get(id) || cnpjDe.get(id) === p.cnpj);
    }
    if (!candidatos.length && p.uf) candidatos = porNome(p);
    if (candidatos.length === 1 && !forte) fracas.push({ idDela, nome: p.nome, credenciamentoId: candidatos[0]!, parceiro: p });
    else if (candidatos.length === 1) r.ligados.push({ idDela, credenciamentoId: candidatos[0]! });
    else if (candidatos.length > 1) r.ambiguos.push({ idDela, nome: p.nome, candidatos });
    else r.novos.push(idDela);
  }
  // Empresas diferentes dela que dividem telefone (filiais, mesmo dono) não podem cair num cartão só.
  const ocupados = new Set(r.ligados.map((l) => l.credenciamentoId));
  const nomesDe = new Map(cartoes.map((c) => [c.id, c.nomes]));
  const porCartao = new Map<string, typeof fracas>();
  for (const f of fracas) porCartao.set(f.credenciamentoId, [...(porCartao.get(f.credenciamentoId) ?? []), f]);
  // Antes de criar cartão: a filial pode já ter o seu aqui, sem telefone (importação de 04/12), pelo nome na cidade.
  const ligadosAntes = new Set([...vinculos.values()]);
  const separar = (f: (typeof fracas)[number]) => {
    const livres = f.parceiro.uf ? porNome(f.parceiro).filter((id) => id !== f.credenciamentoId && !ocupados.has(id) && !ligadosAntes.has(id)) : [];
    if (livres.length === 1) {
      r.ligados.push({ idDela: f.idDela, credenciamentoId: livres[0]! });
      ocupados.add(livres[0]!);
    } else r.separados.push(f.idDela);
  };
  for (const [credenciamentoId, grupo] of porCartao) {
    if (ocupados.has(credenciamentoId)) {
      // O cartão já é de outra empresa dela: estas são outras empresas.
      grupo.forEach(separar);
      continue;
    }
    if (grupo.length === 1) {
      r.ligados.push({ idDela: grupo[0]!.idDela, credenciamentoId });
      continue;
    }
    // Uma só com o nome do cartão: ela é o cartão; as outras, cartões próprios. Nenhuma ou várias: não dá para saber.
    const doCartao = grupo.filter((f) => (nomesDe.get(credenciamentoId) ?? []).some((n) => mesmoNome(n, f.nome)));
    if (doCartao.length === 1) {
      r.ligados.push({ idDela: doCartao[0]!.idDela, credenciamentoId });
      grupo.filter((f) => f !== doCartao[0]).forEach(separar);
    } else {
      r.ambiguos.push(...grupo.map((f) => ({ idDela: f.idDela, nome: f.nome, candidatos: [credenciamentoId] })));
    }
  }
  return r;
}

/**
 * Usuário do responsável dela: mesmo nome sem acento/caixa, ou o nome dela é o
 * começo do nome do usuário palavra por palavra ("Luis Carlos" ↔ "Luís Carlos
 * Silva"). Nenhum ou mais de um → null.
 */
export function casarResponsavel(nome: string | null, usuarios: Array<{ id: string; nome: string }>): string | null {
  const alvo = normal(nome).split(' ').filter(Boolean);
  if (!alvo.length) return null;
  const achados = usuarios.filter((u) => {
    const p = normal(u.nome).split(' ').filter(Boolean);
    return p.length >= alvo.length && alvo.every((w, i) => p[i] === w);
  });
  return achados.length === 1 ? achados[0]!.id : null;
}
