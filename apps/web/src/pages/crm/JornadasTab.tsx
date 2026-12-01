import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alerta, Card, EmptyState, Input, Select } from '../../components/ui';
import { SkeletonBloco } from '../../components/ui/Skeleton';
import { ApiError, api } from '../../lib/api';
import {
  AJUDA_STATUS_CICLO,
  LABEL_STATUS_CICLO,
  ORDEM_STATUS,
  type ItemCiclo,
  type ListaCiclos,
  type StatusCiclo,
} from './cicloParceiro';
import { PainelDoCiclo, SeloCiclo } from './PainelDoCiclo';
import { CartaoDeAcao, SecaoDeCartoes, type TomPilula } from '../../components/ui/CartaoDeAcao';
import { URGENCIA_STATUS } from './CicloParceiroTab';

/**
 * Jornadas: a etapa atual de cada parceiro na relacao com a empresa
 * (Novo parceiro -> Em implantacao -> Ativo -> ... -> Reativado).
 *
 * Jornada e relacionamento, nao resultado financeiro: nada aqui mostra valor,
 * faturamento, ticket ou previsao. Quando existirem dados financeiros, ficam em
 * um campo proprio (Produtividade/Financeiro), separado da jornada.
 */
export function JornadasTab() {
  const [dados, setDados] = useState<ListaCiclos | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [funilId, setFunilId] = useState('');
  const [busca, setBusca] = useState('');
  const [aberto, setAberto] = useState<string | null>(null);
  const painelRef = useRef<HTMLDivElement>(null);

  const carregar = useCallback(async () => {
    try {
      setDados(await api.get<ListaCiclos>('/ciclo-parceiro'));
      setErro(null);
    } catch (e) {
      setErro(e instanceof ApiError ? e.message : 'Falha ao carregar as jornadas');
    }
  }, []);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const operacoes = useMemo(() => {
    const mapa = new Map<string, string>();
    for (const i of dados?.itens ?? []) mapa.set(i.funil.id, i.funil.nome);
    return [...mapa.entries()];
  }, [dados]);

  const colunas = useMemo(() => {
    const termo = busca.trim().toLocaleLowerCase('pt-BR');
    const itens = (dados?.itens ?? []).filter(
      (i) =>
        (!funilId || i.funil.id === funilId) &&
        (!termo || i.contato.nome.toLocaleLowerCase('pt-BR').includes(termo)),
    );
    return ORDEM_STATUS.map((status) => ({ status, itens: itens.filter((i) => i.status === status) }));
  }, [dados, funilId, busca]);

  const abrir = (id: string) => {
    setAberto(id);
    // O painel abre abaixo do quadro: sem rolar, o clique pareceria nao fazer nada.
    setTimeout(() => painelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  };

  if (erro && !dados) return <Alerta>{erro}</Alerta>;
  if (!dados) {
    return (
      <div className="space-y-3" aria-hidden="true">
        <SkeletonBloco className="h-20 w-full" />
        <SkeletonBloco className="h-72 w-full" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {erro && <Alerta>{erro}</Alerta>}

      <Card
        titulo="Jornadas"
        descricao="Em que etapa da relação com a empresa cada parceiro está. Clique num parceiro para ver a implantação e o histórico."
      >
        <div className="grid gap-3 sm:grid-cols-[minmax(0,260px)_1fr]">
          <Select aria-label="Filtrar por operação" value={funilId} onChange={(e) => setFunilId(e.target.value)}>
            <option value="">Todas as operações</option>
            {operacoes.map(([id, nome]) => (
              <option key={id} value={id}>
                {nome}
              </option>
            ))}
          </Select>
          <Input
            placeholder="Buscar parceiro pelo nome"
            aria-label="Buscar parceiro pelo nome"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
        </div>
      </Card>

      {dados.resumo.total === 0 ? (
        <Card>
          <EmptyState
            titulo="Nenhum parceiro em jornada ainda"
            descricao="O parceiro entra aqui, como Novo parceiro, quando o credenciamento chega ao estágio Ativo da esteira."
            acao={
              <Link to="/esteira" className="text-sm text-[var(--brand-primary)] hover:underline">
                Abrir esteira
              </Link>
            }
          />
        </Card>
      ) : (
        <div className="space-y-6">
          {colunas.map(({ status, itens }) => (
            <SecaoDeCartoes
              key={status}
              titulo={LABEL_STATUS_CICLO[status]}
              dica={AJUDA_STATUS_CICLO[status]}
              total={itens.length}
              tom={TOM_SECAO[status]}
            >
              {itens.map((i) => (
                <CartaoDaJornada key={i.id} item={i} ativo={aberto === i.credenciamentoId} aoAbrir={() => abrir(i.credenciamentoId)} />
              ))}
            </SecaoDeCartoes>
          ))}
          {colunas.every((c) => c.itens.length === 0) && <p className="text-sm text-slate-500">Nenhum parceiro com esse filtro.</p>}
        </div>
      )}

      <div ref={painelRef}>
        {aberto && <PainelDoCiclo credenciamentoId={aberto} aoMudar={() => void carregar()} />}
      </div>
    </div>
  );
}

const TOM_SECAO: Record<StatusCiclo, TomPilula> = {
  NOVO_PARCEIRO: 'azul',
  EM_IMPLANTACAO: 'ambar',
  ATIVO: 'verde',
  SEM_ACOMPANHAMENTO: 'ambar',
  EM_RISCO: 'vermelho',
  INATIVO: 'vermelho',
  REATIVADO: 'verde',
};

/** Cartao sem valor: nome, operacao, ha quanto tempo e quem cuida. */
function CartaoDaJornada({ item, ativo, aoAbrir }: { item: ItemCiclo; ativo: boolean; aoAbrir: () => void }) {
  const parado = item.status === 'SEM_ACOMPANHAMENTO' ? `${item.diasSemInteracao} dias sem acompanhamento` : null;
  const implantacao =
    item.status === 'EM_IMPLANTACAO' ? `Implantação: ${item.etapasConcluidas.length} de ${item.totalEtapas} etapas` : null;
  return (
    <CartaoDeAcao
      urgencia={URGENCIA_STATUS[item.status]}
      destaque={ativo}
      rotulo={`Abrir ${item.contato.nome}`}
      aoClicar={aoAbrir}
      titulo={item.contato.nome}
      pilulas={<SeloCiclo status={item.status} />}
      detalhe={`${item.funil.nome} · parceiro há ${item.diasComoParceiro} dia${item.diasComoParceiro === 1 ? '' : 's'} · ${item.responsavel?.nome ?? 'sem responsável'}`}
      acao={parado ?? implantacao ?? undefined}
    />
  );
}
