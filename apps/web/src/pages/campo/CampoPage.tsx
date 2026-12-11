import { useLocation, useNavigate } from 'react-router-dom';
import { EmptyState } from '../../components/ui';
import { CabecalhoPagina, Segmentado } from '../../components/ui/Pagina';
import { Tabs } from '../../components/ui/Tabs';
import { useAuth } from '../../features/auth/AuthProvider';
import { ConciliacaoView } from './ConciliacaoView';
import { DashboardView } from './DashboardView';
import { MapaView } from './MapaView';
import { ProdutividadeView } from './ProdutividadeView';
import { ProspeccaoView } from './ProspeccaoView';

const ABAS = [
  { chave: 'mapa', rotulo: 'Mapa' },
  { chave: 'dashboard', rotulo: 'Dashboard' },
  { chave: 'produtividade', rotulo: 'Produtividade' },
  { chave: 'prospeccao', rotulo: 'Prospecção' },
  { chave: 'conciliacao', rotulo: 'Conciliação' },
] as const;
type Aba = (typeof ABAS)[number]['chave'];

/** Abas de leitura que, como no site, mostram a base inteira e podem recortar para "Só os meus". */
const ABAS_COM_ESCOPO: readonly Aba[] = ['mapa', 'dashboard', 'produtividade'];
const OPCOES_ESCOPO = [
  { valor: 'base', rotulo: 'Base inteira' },
  { valor: 'meus', rotulo: 'Só os meus' },
] as const;

/**
 * Campo Starlink: mapa, dashboard, produtividade, prospecção e conciliação da operação, separado da
 * Esteira. Os parceiros são os mesmos da esteira Starlink. Como no site, Mapa,
 * Dashboard e Produtividade mostram a base inteira para todos, com a opção "Só os
 * meus" (`?meus=1`, mantido ao trocar de aba); a ficha continua presa à carteira.
 * Conciliação só para gestão (ADMIN, SUPERVISOR, GESTOR) com edição na Starlink.
 */
export function CampoPage() {
  const { operacoes, temModulo, temPerfil } = useAuth();
  const { search } = useLocation();
  const navigate = useNavigate();
  const podeConciliar = temPerfil('ADMIN', 'SUPERVISOR', 'GESTOR') && operacoes.STARLINK === 'EDICAO';
  const abas = ABAS.filter((a) => a.chave !== 'conciliacao' || podeConciliar);
  const params = new URLSearchParams(search);
  const pedida = params.get('aba');
  const aba: Aba = abas.some((a) => a.chave === pedida) ? (pedida as Aba) : 'mapa';
  const meus = params.get('meus') === '1';
  const mudarEscopo = (v: 'base' | 'meus') => {
    const p = new URLSearchParams(search);
    if (v === 'meus') p.set('meus', '1');
    else p.delete('meus');
    navigate({ search: `?${p.toString()}` }, { replace: true });
  };

  return (
    <div className="flex flex-col gap-4">
      <CabecalhoPagina titulo="Campo Starlink" descricao="Mapa e indicadores dos parceiros, prospecção de novos parceiros e conciliação de cadastros duplicados da operação Starlink." />
      {!operacoes.STARLINK ? (
        <EmptyState titulo="Você não tem acesso à operação Starlink" descricao="Peça a um administrador para liberar a Starlink no seu usuário." />
      ) : (
        <>
          <Tabs itens={abas} ativo={aba} aoSelecionar={(a) => navigate({ search: `?aba=${a}${meus ? '&meus=1' : ''}` })} />
          {ABAS_COM_ESCOPO.includes(aba) && (
            <div className="flex items-center gap-2">
              <span className="text-[12.5px] font-semibold text-slate-500">Mostrar:</span>
              <Segmentado rotulo="Parceiros mostrados" opcoes={OPCOES_ESCOPO} valor={meus ? 'meus' : 'base'} aoMudar={mudarEscopo} />
            </div>
          )}
          {aba === 'mapa' && <MapaView podeAbrirCartao={temModulo('esteira')} meus={meus} />}
          {aba === 'dashboard' && <DashboardView podeAbrirCartao={temModulo('esteira')} podeVerConferencia={podeConciliar} meus={meus} />}
          {aba === 'produtividade' && <ProdutividadeView podeAbrirCartao={temModulo('esteira')} meus={meus} />}
          {aba === 'conciliacao' && <ConciliacaoView />}
          {aba === 'prospeccao' && <ProspeccaoView podeCadastrar={operacoes.STARLINK === 'EDICAO'} podeGerir={podeConciliar} />}
        </>
      )}
    </div>
  );
}
