import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

/**
 * Peças do visual "agenda": cartões com borda de cor pela urgência e pílulas
 * coloridas, no lugar de tabelas. Só tons que o tema escuro remapeia.
 */
export type TomPilula = 'vermelho' | 'verde' | 'cinza' | 'roxo' | 'azul' | 'ambar';
const TOM_PILULA: Record<TomPilula, string> = {
  vermelho: 'bg-red-50 text-red-700',
  verde: 'bg-emerald-50 text-emerald-700',
  cinza: 'bg-slate-100 text-slate-600',
  roxo: 'bg-violet-50 text-violet-700',
  azul: 'bg-blue-50 text-blue-700',
  ambar: 'bg-amber-50 text-amber-700',
};

export function Pilula({ tom, children, titulo }: { tom: TomPilula; children: ReactNode; titulo?: string }) {
  return (
    <span title={titulo} className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11.5px] font-semibold ${TOM_PILULA[tom]}`}>
      {children}
    </span>
  );
}

export type UrgenciaCartao = 'alta' | 'media' | 'ok' | 'neutra';
const BORDA: Record<UrgenciaCartao, string> = {
  alta: 'border-l-red-500',
  media: 'border-l-amber-400',
  ok: 'border-l-emerald-400',
  neutra: 'border-l-slate-300',
};

/**
 * Linha-cartão: nome e pílulas à esquerda, uma linha de detalhe e, opcionalmente,
 * a próxima ação; à direita o prazo e o telefone. Com `para` vira link.
 */
export function CartaoDeAcao({
  urgencia,
  titulo,
  pilulas,
  detalhe,
  acao,
  direita,
  para,
  aoClicar,
  icone,
  antes,
  destaque,
  rotulo,
}: {
  urgencia: UrgenciaCartao;
  titulo: ReactNode;
  pilulas?: ReactNode;
  detalhe?: ReactNode;
  acao?: ReactNode;
  direita?: ReactNode;
  /** Vira link. */
  para?: string;
  /** Vira botão (para abrir uma ficha sem trocar de rota). */
  aoClicar?: () => void;
  /** Avatar ou ícone dentro do cartão, à esquerda do texto. */
  icone?: ReactNode;
  /** Fora do cartão, à esquerda (ex.: caixa de seleção em massa). */
  antes?: ReactNode;
  /** Cartão aberto/selecionado. */
  destaque?: boolean;
  /** Nome acessível do botão/link. */
  rotulo?: string;
}) {
  const interativo = !!para || !!aoClicar;
  const classe = `anel-de-foco flex w-full items-start justify-between gap-4 rounded-xl border border-slate-200 border-l-4 bg-white px-4 py-3 text-left shadow-[0_1px_2px_rgba(15,23,42,0.05)] ${BORDA[urgencia]} ${
    interativo ? 'transition hover:-translate-y-px hover:shadow-md' : ''
  } ${destaque ? 'ring-2 ring-blue-200' : ''}`;
  const conteudo = (
    <>
      {icone && <span className="shrink-0">{icone}</span>}
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[14.5px] font-bold text-slate-900">{titulo}</span>
          {pilulas}
        </span>
        {detalhe && <span className="mt-1 block truncate text-xs text-slate-500">{detalhe}</span>}
        {acao && (
          <span className="mt-1.5 block truncate text-[13px] text-slate-800">
            <span className="mr-1.5 text-[9px] text-slate-500" aria-hidden="true">
              ▸
            </span>
            {acao}
          </span>
        )}
      </span>
      {direita && <span className="flex shrink-0 flex-col items-end gap-1.5">{direita}</span>}
    </>
  );
  return (
    <li className={antes ? 'flex items-start gap-2' : undefined}>
      {antes}
      {para ? (
        <Link to={para} className={classe} aria-label={rotulo}>
          {conteudo}
        </Link>
      ) : aoClicar ? (
        <button type="button" onClick={aoClicar} className={classe} aria-label={rotulo}>
          {conteudo}
        </button>
      ) : (
        <div className={classe}>{conteudo}</div>
      )}
    </li>
  );
}

/** Cabeçalho de seção: título, contador e uma frase dizendo o que a lista mostra. Sem itens, a seção some. */
export function SecaoDeCartoes({
  titulo,
  dica,
  total,
  tom,
  children,
}: {
  titulo: string;
  dica: string;
  total: number;
  tom: TomPilula;
  children: ReactNode;
}) {
  if (total === 0) return null;
  return (
    <section className="flex flex-col gap-2.5">
      <h2 className="flex flex-wrap items-center gap-2 text-sm font-bold text-slate-900">
        {titulo}
        <Pilula tom={tom}>{total}</Pilula>
        <span className="text-xs font-normal text-slate-500">{dica}</span>
      </h2>
      <ul className="flex flex-col gap-2.5">{children}</ul>
    </section>
  );
}
