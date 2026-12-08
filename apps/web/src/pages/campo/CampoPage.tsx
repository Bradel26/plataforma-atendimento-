import { useLocation, useNavigate } from 'react-router-dom';
import { EmptyState } from '../../components/ui';
import { CabecalhoPagina } from '../../components/ui/Pagina';
import { Tabs } from '../../components/ui/Tabs';
import { useAuth } from '../../features/auth/AuthProvider';
import { MapaView } from './MapaView';

const ABAS = [
  { chave: 'mapa', rotulo: 'Mapa' },
  { chave: 'rota', rotulo: 'Rota' },
  { chave: 'prospeccao', rotulo: 'Prospecção' },
] as const;
type Aba = (typeof ABAS)[number]['chave'];

/**
 * Campo Starlink: o trabalho de campo da operação Starlink (Mapa, Rota e
 * Prospecção, vindos do site de prospecção), separado da Esteira. Os
 * parceiros são os mesmos da esteira Starlink, na carteira de cada um.
 */
export function CampoPage() {
  const { operacoes, temModulo } = useAuth();
  const { search } = useLocation();
  const navigate = useNavigate();
  const pedida = new URLSearchParams(search).get('aba');
  const aba: Aba = ABAS.some((a) => a.chave === pedida) ? (pedida as Aba) : 'mapa';

  return (
    <div className="flex flex-col gap-4">
      <CabecalhoPagina titulo="Campo Starlink" descricao="Onde estão os parceiros Starlink, a rota dos consultores e a prospecção de novos parceiros." />
      {!operacoes.STARLINK ? (
        <EmptyState titulo="Você não tem acesso à operação Starlink" descricao="Peça a um administrador para liberar a Starlink no seu usuário." />
      ) : (
        <>
          <Tabs itens={[...ABAS]} ativo={aba} aoSelecionar={(a) => navigate({ search: `?aba=${a}` })} />
          {aba === 'mapa' && <MapaView podeAbrirCartao={temModulo('esteira')} />}
          {aba === 'rota' && (
            <EmptyState
              titulo="Rota em construção"
              descricao="Os credenciamentos do dia por consultor e cidade, a partir da planilha de cadastros. Depende de a plataforma receber a planilha."
            />
          )}
          {aba === 'prospeccao' && (
            <EmptyState
              titulo="Prospecção em construção"
              descricao="Busca de novas empresas por cidade e segmento para virar parceiro Starlink."
            />
          )}
        </>
      )}
    </div>
  );
}
