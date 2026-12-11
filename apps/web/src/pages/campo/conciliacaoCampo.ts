/** Tipos e regras puras da aba Conciliação do Campo Starlink (espelho de `campo/conciliacao` na API). */

export type Confianca = 'CERTEZA' | 'PROVAVEL' | 'POSSIVEL';
export type SinalConciliacao = 'idVsm' | 'idVsmDiferente' | 'contato' | 'cpf' | 'nome' | 'nomeFantasia' | 'telefone' | 'cidade' | 'uf' | 'email' | 'cnpjDiferente';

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
  idVsm: string | null;
  origemContato: string | null;
  statusComercial: string | null;
  criadoEm: string;
  ultimaInteracaoEm: string;
  camposPreenchidos: number;
};

export type ParConciliacao = {
  chave: string;
  a: CartaoConciliacao;
  b: CartaoConciliacao;
  score: number;
  sinais: Partial<Record<SinalConciliacao, true>>;
  decisivo: boolean;
  confianca: Confianca;
  /** Id do cartão sugerido para ficar (o mais avançado na esteira). */
  principal: string;
};

export type RespostaConciliacao = { pares: ParConciliacao[]; avaliados: number };

export const ROTULO_DA_CONFIANCA: Record<Confianca, string> = {
  CERTEZA: 'Certeza',
  PROVAVEL: 'Provável',
  POSSIVEL: 'Possível',
};

export const ROTULO_DO_SINAL: Record<SinalConciliacao, string> = {
  idVsm: 'mesmo ID VSM',
  idVsmDiferente: 'ID VSM diferente',
  contato: 'mesmo contato',
  cpf: 'mesmo CPF',
  nome: 'nome parecido',
  nomeFantasia: 'mesmo nome fantasia',
  telefone: 'mesmo telefone',
  cidade: 'mesma cidade',
  uf: 'mesmo estado',
  email: 'mesmo e-mail',
  cnpjDiferente: 'CNPJs diferentes: confira se não são duas empresas',
};

const normalizar = (s: string | null | undefined) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();

function textoDoCartao(c: CartaoConciliacao): string {
  return normalizar([c.nome, c.contato, c.cidade, c.uf, c.email].join(' '));
}

export function filtrarPares(pares: ParConciliacao[], f: { confianca: Confianca | ''; busca: string }): ParConciliacao[] {
  const termo = normalizar(f.busca).trim();
  const digitos = f.busca.replace(/\D/g, '');
  return pares.filter((p) => {
    if (f.confianca && p.confianca !== f.confianca) return false;
    if (!termo) return true;
    return [p.a, p.b].some(
      (c) => textoDoCartao(c).includes(termo) || (digitos.length >= 4 && (c.telefone ?? '').replace(/\D/g, '').includes(digitos)),
    );
  });
}

/** Depois de fundir: some todo par que cite um cartão arquivado. */
export function semOsCartoes(pares: ParConciliacao[], ids: string[]): ParConciliacao[] {
  const fora = new Set(ids);
  return pares.filter((p) => !fora.has(p.a.id) && !fora.has(p.b.id));
}
