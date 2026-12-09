import { Link, useLocation, useNavigate } from 'react-router-dom';
import { EmptyState } from '../../components/ui';
import { CabecalhoPagina } from '../../components/ui/Pagina';
import { Tabs } from '../../components/ui/Tabs';
import { useAuth } from '../../features/auth/AuthProvider';
import { MapaView } from './MapaView';

const ABAS = [
  { chave: 'mapa', rotulo: 'Mapa' },
  { chave: 'prospeccao', rotulo: 'Prospecção' },
] as const;
type Aba = (typeof ABAS)[number]['chave'];

/**
 * Campo Starlink: mapa e prospecção da operação, separado da Esteira. Os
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
      <CabecalhoPagina titulo="Campo Starlink" descricao="Mapa dos parceiros e prospecção de novos parceiros para a operação Starlink." />
      {!operacoes.STARLINK ? (
        <EmptyState titulo="Você não tem acesso à operação Starlink" descricao="Peça a um administrador para liberar a Starlink no seu usuário." />
      ) : (
        <>
          <Tabs itens={[...ABAS]} ativo={aba} aoSelecionar={(a) => navigate({ search: `?aba=${a}` })} />
          {aba === 'mapa' && <MapaView podeAbrirCartao={temModulo('esteira')} />}
          {aba === 'prospeccao' && (
            <div className="flex flex-col gap-4">
              <EmptyState
                titulo="Encontre e cadastre novos parceiros"
                descricao="Pesquise primeiro pelo CNPJ, CPF ou telefone. O cadastro verifica se a empresa ou o contato já existe e reaproveita os dados antes de incluir o vínculo Starlink."
                acao={
                  <Link className="inline-flex items-center justify-center gap-2 rounded-lg bg-[var(--brand-primary)] px-3.5 py-2 text-sm font-medium text-white hover:brightness-110" to="/esteira/starlink?acao=novo">
                    Buscar ou cadastrar parceiro
                  </Link>
                }
              />
              <p className="text-sm text-slate-500">
                A origem da captação pode ser marcada como prospecção ativa no cadastro. O parceiro passa a aparecer na esteira e no mapa Starlink.
              </p>
            </div>
          )}
        </>
      )}
    </div>
  );
}
