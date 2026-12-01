import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alerta, Button, EmptyState } from '../../components/ui';
import { SkeletonBloco } from '../../components/ui/Skeleton';
import { ApiError, api } from '../../lib/api';
import type { RespostaLista, VinculoLinha, VinculoResumo } from '../../lib/esteiraTypes';
import { telefoneLegivel } from '../../lib/telefone';
import { DetalheVinculo } from './DetalheVinculo';
import { parametroDaOperacao, queryDosFiltros, type PropsDaVisao } from './estadoEsteira';
import { textoUltimaInteracao } from './regrasMovimento';

const TAMANHO = 100;
const resumoDaLinha = (l: VinculoLinha): VinculoResumo => ({ ...l, destinos: {} });

type Tom = 'vermelho' | 'verde' | 'cinza' | 'roxo' | 'azul' | 'ambar';
// So tons que o tema escuro remapeia em index.css.
const TOM: Record<Tom, string> = {
  vermelho: 'bg-red-50 text-red-700',
  verde: 'bg-emerald-50 text-emerald-700',
  cinza: 'bg-slate-100 text-slate-600',
  roxo: 'bg-violet-50 text-violet-700',
  azul: 'bg-blue-50 text-blue-700',
  ambar: 'bg-amber-50 text-amber-700',
};

function Pilula({ tom, children, titulo }: { tom: Tom; children: React.ReactNode; titulo?: string }) {
  return (
    <span title={titulo} className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11.5px] font-semibold ${TOM[tom]}`}>
      {children}
    </span>
  );
}

/** Etiquetas de situacao do parceiro, em linguagem do dia a dia (so o que vem preenchido). */
function etiquetasDe(l: VinculoLinha): Array<{ tom: Tom; texto: string }> {
  const v = l.valores;
  const lista: Array<{ tom: Tom; texto: string }> = [{ tom: 'azul', texto: l.etapa.nome }];
  if (v.tipoCaptacao === 'LEAD_INBOUND') lista.push({ tom: 'roxo', texto: 'Formulário' });
  if (v.tipoCaptacao === 'PROSPECCAO_ATIVA') lista.push({ tom: 'verde', texto: 'Prospecção ativa' });
  if (v.vsm === true) lista.push({ tom: 'azul', texto: 'VSM' });
  if (v.prontoVenda === true) lista.push({ tom: 'verde', texto: 'Pronto para vender' });
  if (v.treinamento === false) lista.push({ tom: 'ambar', texto: 'Falta treinar' });
  // TIM: DEP (de quem e a vez), venda liberada e treinamento pendente.
  const dep = { TIM: 'Aguarda a TIM', PARCEIRO: 'Aguarda o parceiro', BRADEL: 'Aguarda a Bradel' }[String(v.dep)];
  if (dep) lista.push({ tom: 'cinza', texto: dep });
  if (v.vendaLiberada === true) lista.push({ tom: 'verde', texto: 'Venda liberada' });
  if (v.treinamento === 'PENDENTE') lista.push({ tom: 'ambar', texto: 'Treinamento pendente' });
  return lista;
}

function CartaoAgenda({ l, aoAbrir }: { l: VinculoLinha; aoAbrir: (l: VinculoLinha) => void }) {
  const local = [l.parceiro.cidade, l.parceiro.uf].filter(Boolean).join(' · ');
  const digitos = (l.parceiro.telefone ?? '').replace(/\D/g, '');
  const telefone = digitos ? telefoneLegivel(digitos.length <= 11 ? `55${digitos}` : digitos) : null;
  const observacao = typeof l.valores.observacoes === 'string' ? l.valores.observacoes.trim() : '';
  return (
    <li>
      <button
        type="button"
        onClick={() => aoAbrir(l)}
        aria-label={`Abrir ${l.parceiro.nome}`}
        className={`anel-de-foco flex w-full items-start justify-between gap-4 rounded-xl border border-slate-200 border-l-4 bg-white px-4 py-3 text-left shadow-[0_1px_2px_rgba(15,23,42,0.05)] transition hover:-translate-y-px hover:shadow-md ${
          l.parado ? 'border-l-red-500' : 'border-l-emerald-400'
        }`}
      >
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[14.5px] font-bold text-slate-900">{l.parceiro.nome}</span>
            {etiquetasDe(l).map((e) => (
              <Pilula key={e.texto} tom={e.tom}>{e.texto}</Pilula>
            ))}
          </span>
          <span className="mt-1 block truncate text-xs text-slate-500">
            {[local, l.responsavel?.nome ?? 'Sem responsável'].filter(Boolean).join(' · ')}
          </span>
          {observacao && (
            <span className="mt-1.5 block truncate text-[13px] text-slate-800">
              <span className="mr-1.5 text-[9px] text-slate-500" aria-hidden="true">▸</span>
              {observacao}
            </span>
          )}
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1.5">
          {l.parado ? (
            <Pilula tom="vermelho" titulo="Ficou mais tempo nesta etapa do que o combinado">
              {l.diasNaEtapa}d parado
            </Pilula>
          ) : (
            <Pilula tom="verde">{l.diasNaEtapa}d na etapa</Pilula>
          )}
          {telefone && <span className="text-[13px] font-medium tabular-nums text-slate-900">{telefone}</span>}
          <span className="text-[11.5px] text-slate-500" title="Última interação">
            Contato: {textoUltimaInteracao(l.ultimaInteracaoEm)}
          </span>
        </span>
      </button>
    </li>
  );
}

function Grupo({
  titulo,
  dica,
  total,
  tom,
  linhas,
  aoAbrir,
}: {
  titulo: string;
  dica: string;
  total: number;
  tom: 'vermelho' | 'verde';
  linhas: VinculoLinha[];
  aoAbrir: (l: VinculoLinha) => void;
}) {
  if (!linhas.length) return null;
  return (
    <section className="flex flex-col gap-2.5">
      <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
        {titulo}
        <Pilula tom={tom}>{total}</Pilula>
        <span className="text-xs font-normal text-slate-500">{dica}</span>
      </h2>
      <ul className="flex flex-col gap-2.5">
        {linhas.map((l) => (
          <CartaoAgenda key={l.id} l={l} aoAbrir={aoAbrir} />
        ))}
      </ul>
    </section>
  );
}

/**
 * Agenda (visão simples): os parceiros em cartões, separando quem precisa de
 * atenção (parado além do limite da etapa) de quem está em dia. Mais tempo
 * parado primeiro. Usa a mesma consulta da Lista; clicar abre a gaveta.
 */
export function AgendaView({ operacao, estrutura, filtros }: PropsDaVisao) {
  const base = `/esteiras/${parametroDaOperacao(operacao)}`;
  const query = useMemo(() => queryDosFiltros(filtros).toString(), [filtros]);
  const [linhas, setLinhas] = useState<VinculoLinha[]>([]);
  const [total, setTotal] = useState(0);
  const [pagina, setPagina] = useState(1);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [tentativa, setTentativa] = useState(0);
  const [aberto, setAberto] = useState<VinculoResumo | null>(null);

  // Trocar filtros recomeça da primeira página (ajuste durante a renderização).
  const [chave, setChave] = useState(query);
  if (chave !== query) {
    setChave(query);
    setPagina(1);
  }

  useEffect(() => {
    let ativo = true;
    setErro(null);
    setCarregando(true);
    const q = new URLSearchParams(query);
    q.set('pagina', String(pagina));
    q.set('tamanho', String(TAMANHO));
    q.set('ordenarPor', 'diasNaEtapa');
    q.set('direcao', 'desc');
    api
      .get<RespostaLista>(`${base}/lista?${q.toString()}`)
      .then((r) => {
        if (!ativo) return;
        setTotal(r.total);
        setLinhas((antes) => (pagina === 1 ? r.linhas : [...antes, ...r.linhas]));
      })
      .catch((e) => ativo && setErro(e instanceof ApiError ? e.message : 'Falha ao carregar a agenda'))
      .finally(() => ativo && setCarregando(false));
    return () => {
      ativo = false;
    };
  }, [base, query, pagina, tentativa]);

  const recarregar = useCallback(() => {
    setPagina(1);
    setTentativa((t) => t + 1);
  }, []);
  const fechar = useCallback(() => setAberto(null), []);
  const abrir = useCallback((l: VinculoLinha) => setAberto(resumoDaLinha(l)), []);

  const paradas = linhas.filter((l) => l.parado);
  const emDia = linhas.filter((l) => !l.parado);

  return (
    <div className="flex flex-col gap-5">
      {erro && (
        <Alerta>
          <span className="flex flex-wrap items-center justify-between gap-2">
            {erro}
            <Button variante="neutro" tamanho="sm" onClick={recarregar}>Tentar de novo</Button>
          </span>
        </Alerta>
      )}
      {carregando && pagina === 1 ? (
        <div className="flex flex-col gap-3" aria-busy="true">
          <SkeletonBloco className="h-20" />
          <SkeletonBloco className="h-20" />
          <SkeletonBloco className="h-20" />
        </div>
      ) : !erro && linhas.length === 0 ? (
        <EmptyState titulo="Nenhum parceiro por aqui" descricao="Ajuste os filtros ou cadastre um novo parceiro." />
      ) : (
        <>
          <Grupo
            titulo="Precisam de atenção"
            dica="parados além do prazo da etapa"
            total={paradas.length}
            tom="vermelho"
            linhas={paradas}
            aoAbrir={abrir}
          />
          <Grupo titulo="Em dia" dica="dentro do prazo da etapa" total={emDia.length} tom="verde" linhas={emDia} aoAbrir={abrir} />
          <div className="flex items-center justify-between gap-3 text-xs text-slate-500">
            <span>
              Mostrando {linhas.length} de {total} parceiro(s)
            </span>
            {linhas.length < total && (
              <Button variante="neutro" tamanho="sm" disabled={carregando} onClick={() => setPagina((p) => p + 1)}>
                {carregando ? 'Carregando…' : 'Carregar mais'}
              </Button>
            )}
          </div>
        </>
      )}
      <DetalheVinculo vinculo={aberto} operacao={operacao} estrutura={estrutura} aoFechar={fechar} aoMudar={recarregar} />
    </div>
  );
}
