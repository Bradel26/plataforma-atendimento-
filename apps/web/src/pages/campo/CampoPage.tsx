import { Link, useLocation, useNavigate } from 'react-router-dom';
import { EmptyState } from '../../components/ui';
import { CabecalhoPagina } from '../../components/ui/Pagina';
import { Tabs } from '../../components/ui/Tabs';
import { useAuth } from '../../features/auth/AuthProvider';
import { ConciliacaoView } from './ConciliacaoView';
import { MapaView } from './MapaView';

const ABAS = [
  { chave: 'mapa', rotulo: 'Mapa' },
  { chave: 'prospeccao', rotulo: 'Prospecção' },
  { chave: 'conciliacao', rotulo: 'Conciliação' },
] as const;
type Aba = (typeof ABAS)[number]['chave'];

/**
 * Campo Starlink: mapa, prospecção e conciliação da operação, separado da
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
      <CabecalhoPagina titulo="Campo Starlink" descricao="Mapa dos parceiros, prospecção de novos parceiros e conciliação de cadastros duplicados da operação Starlink." />
      {!operacoes.STARLINK ? (
        <EmptyState titulo="Você não tem acesso à operação Starlink" descricao="Peça a um administrador para liberar a Starlink no seu usuário." />
      ) : (
        <>
          <Tabs itens={abas} ativo={aba} aoSelecionar={(a) => navigate({ search: `?aba=${a}` })} />
          {aba === 'mapa' && <MapaView podeAbrirCartao={temModulo('esteira')} />}
          {aba === 'conciliacao' && <ConciliacaoView />}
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
