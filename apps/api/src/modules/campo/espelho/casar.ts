/**
 * Empresa do site de prospecção ↔ cartão da plataforma, e nome do responsável
 * dela ↔ usuário. Puro, sem banco.
 *
 * Ordem: vínculo já gravado, CNPJ, telefone, nome parecido na mesma cidade. No
 * primeiro critério que encontra algo, um candidato liga; mais de um é ambíguo
 * (não liga nem cria — vai para conferência). Vários ids dela podem cair no
 * mesmo cartão (cartões fundidos na Conciliação continuam fundidos).
 */
import { chaveDoTelefone, similaridadeDeNome } from '../conciliacao/conciliacao';
import type { CartaoEspelhado } from './mapear';

export type CartaoParaCasar = { id: string; cnpj: string | null; telefones: string[]; nomes: string[]; cidade: string | null; uf: string | null };

export type Casamento = {
  ligados: Array<{ idDela: number; credenciamentoId: string }>;
  novos: number[];
  ambiguos: Array<{ idDela: number; nome: string; candidatos: string[] }>;
};

const NOME_MINIMO = 0.9;

const normal = (s: string | null | undefined) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

export function casarEmpresas(empresas: Array<{ idDela: number; cartao: CartaoEspelhado }>, cartoes: CartaoParaCasar[], vinculos: Map<number, string>): Casamento {
  const r: Casamento = { ligados: [], novos: [], ambiguos: [] };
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

  for (const { idDela, cartao } of empresas) {
    const p = cartao.parceiro;
    const ja = vinculos.get(idDela);
    let candidatos: string[] = ja ? [ja] : [];
    if (!candidatos.length && p.cnpj) candidatos = porCnpj.get(p.cnpj) ?? [];
    if (!candidatos.length) {
      // CNPJ diferente dos dois lados = empresas diferentes, mesmo com o mesmo telefone.
      candidatos = (porTelefone.get(chaveDoTelefone(p.telefone) ?? '') ?? []).filter((id) => !p.cnpj || !cnpjDe.get(id) || cnpjDe.get(id) === p.cnpj);
    }
    if (!candidatos.length && p.cidade && p.uf) {
      const cidade = normal(p.cidade);
      candidatos = cartoes
        .filter((c) => c.uf === p.uf && normal(c.cidade) === cidade && (!p.cnpj || !c.cnpj))
        .filter((c) => c.nomes.some((n) => similaridadeDeNome(n, p.nome) >= NOME_MINIMO || (p.empresa != null && similaridadeDeNome(n, p.empresa) >= NOME_MINIMO)))
        .map((c) => c.id);
    }
    if (candidatos.length === 1) r.ligados.push({ idDela, credenciamentoId: candidatos[0]! });
    else if (candidatos.length > 1) r.ambiguos.push({ idDela, nome: p.nome, candidatos });
    else r.novos.push(idDela);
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
