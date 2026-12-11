import { useLocation, useNavigate } from 'react-router-dom';
import { EmptyState } from '../../components/ui';
import { CabecalhoPagina } from '../../components/ui/Pagina';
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

/**
 * Campo Starlink: mapa, dashboard, produtividade, prospecção e conciliação da operação, separado da
 * Esteira. Os parceiros são os mesmos da esteira Starlink, na carteira de cada
 * um. Conciliação só para gestão (ADMIN, SUPERVISOR, GESTOR) com edição na Starlink.
 */
export function CampoPage() {
  const { operacoes, temModulo, temPerfil } = useAuth();
  const { search } = useLocation();
  const navigate = useNavigate();
  const podeConciliar = temPerfil('ADMIN', 'SUPERVISOR', 'GESTOR') && operacoes.STARLINK === 'EDICAO';
  const abas = ABAS.filter((a) => a.chave !== 'conciliacao' || podeConciliar);
  const pedida = new URLSearchParams(search).get('aba');
  const aba: Aba = abas.some((a) => a.chave === pedida) ? (pedida as Aba) : 'mapa';

  return (
    <div className="flex flex-col gap-4">
      <CabecalhoPagina titulo="Campo Starlink" descricao="Mapa e indicadores dos parceiros, prospecção de novos parceiros e conciliação de cadastros duplicados da operação Starlink." />
      {!operacoes.STARLINK ? (
        <EmptyState titulo="Você não tem acesso à operação Starlink" descricao="Peça a um administrador para liberar a Starlink no seu usuário." />
      ) : (
        <>
          <Tabs itens={abas} ativo={aba} aoSelecionar={(a) => navigate({ search: `?aba=${a}` })} />
          {aba === 'mapa' && <MapaView podeAbrirCartao={temModulo('esteira')} />}
          {aba === 'dashboard' && <DashboardView podeAbrirCartao={temModulo('esteira')} podeVerConferencia={podeConciliar} />}
          {aba === 'produtividade' && <ProdutividadeView podeAbrirCartao={temModulo('esteira')} />}
          {aba === 'conciliacao' && <ConciliacaoView />}
          {aba === 'prospeccao' && <ProspeccaoView podeCadastrar={operacoes.STARLINK === 'EDICAO'} podeGerir={podeConciliar} />}
        </>
      )}
    </div>
  );
}
