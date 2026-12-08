import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Input, Select } from '../../components/ui';
import { ErroComTentarDeNovo } from '../../components/ui/EstadoDeCarga';
import { api } from '../../lib/api';
import { Indicador, Painel } from '../dashboard/blocos';
import { parametroDaOperacao } from '../esteira/estadoEsteira';
import {
  SEM_FILTROS,
  conversao,
  csvDaProdutividade,
  filtrar,
  formatarCnpj,
  indicadores,
  opcoesDosFiltros,
  ordenar,
  porEstado,
  type FiltrosProdutividade,
  type Ordem,
  type ParceiroProdutivo,
} from './produtividadeParceiros';

/** Funil pré-venda → habilitação: continua no Power BI da Starlink (essas etapas não existem na esteira). */
const POWER_BI_FUNIL =
  'https://app.powerbi.com/view?r=eyJrIjoiYjliNzQ2NDgtMGVkNy00NDg5LWEzMWQtNzEzMjdiZGNkODk0IiwidCI6IjdmZjk1OTlhLWY3NTItNDNlNC04YWRmLWFlZTQ1MTgyOWMxZCJ9';

const decimal = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 1 });

/** A Lista da Starlink já buscando o parceiro: um clique e o card está na tela. */
const linkDoCard = (p: ParceiroProdutivo) => `/esteira/${parametroDaOperacao('STARLINK')}?visao=lista&busca=${encodeURIComponent(p.nome)}`;

function baixarCsv(lista: ParceiroProdutivo[]) {
  const blob = new Blob([csvDaProdutividade(lista)], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'produtividade-parceiros-starlink.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/**
 * Gestão → Produtividade: os parceiros Starlink que já venderam (aba Produtividade do
 * site de prospecção). Lê a esteira a cada abertura: "Já fez venda", vendas e
 * instalações se editam no card do parceiro.
 */
export function ProdutividadeGestao() {
  const [itens, setItens] = useState<ParceiroProdutivo[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [f, setF] = useState<FiltrosProdutividade>(SEM_FILTROS);
  const [ordem, setOrdem] = useState<Ordem>('vendas');

  const carregar = useCallback(() => {
    setErro(null);
    api
      .get<{ itens: ParceiroProdutivo[] }>(`/esteiras/${parametroDaOperacao('STARLINK')}/produtividade`)
      .then((r) => setItens(r.itens))
      .catch(() => setErro('Não foi possível carregar a produtividade dos parceiros.'));
  }, []);

  useEffect(carregar, [carregar]);

  const todos = useMemo(() => itens ?? [], [itens]);
  const opcoes = useMemo(() => opcoesDosFiltros(todos, f.uf), [todos, f.uf]);
  const filtrados = useMemo(() => ordenar(filtrar(todos, f), ordem), [todos, f, ordem]);
  const ind = indicadores(filtrados);
  const estados = useMemo(() => porEstado(todos), [todos]);
  const maxEstado = Math.max(0, ...estados.map((e) => e.parceiros));
  const temFiltro = f.uf !== '' || f.cidade !== '' || f.responsavel !== '' || f.busca !== '';

  const mudarUf = (uf: string) => setF((atual) => ({ ...atual, uf, cidade: '' }));

  if (erro && !itens) return <ErroComTentarDeNovo mensagem={erro} aoTentar={carregar} />;

  const cabecalhoOrdenavel = (chave: Ordem, rotulo: string, direita = false) => (
    <th scope="col" aria-sort={ordem === chave ? (chave === 'nome' ? 'ascending' : 'descending') : 'none'} className={`py-2 ${direita ? 'pl-3 text-right' : 'pr-3'}`}>
      <button type="button" onClick={() => setOrdem(chave)} className={`font-semibold hover:text-slate-900 ${ordem === chave ? 'text-slate-900' : ''}`}>
        {rotulo}
        {ordem === chave && <span aria-hidden> ▾</span>}
      </button>
    </th>
  );

  return (
    <div className="flex flex-col gap-4">
      <p className="text-[13px] text-slate-600">
        Parceiros Starlink com <b>Já fez venda</b> marcado na esteira. Vendas e instalações são as do VSM, editadas no card do parceiro (seção
        Vendas). {temFiltro && 'Os indicadores seguem os filtros.'}
      </p>

      <section aria-label="Indicadores de produtividade" className="grid gap-3 sm:grid-cols-3 xl:grid-cols-6">
        <Indicador rotulo="Parceiros com vendas" valor={itens ? ind.parceiros : '—'} />
        <Indicador rotulo="Total de vendas" valor={itens ? ind.vendas : '—'} />
        <Indicador rotulo="Média por parceiro" valor={itens ? decimal(ind.mediaPorParceiro) : '—'} />
        <Indicador rotulo="Antenas instaladas" valor={itens ? ind.instalacoes : '—'} />
        <Indicador rotulo="Estados ativos" valor={itens ? ind.estados : '—'} />
        <Indicador
          rotulo="Maior volume"
          valor={<span className="block truncate text-[18px]" title={ind.maiorVolume?.nome}>{ind.maiorVolume?.nome ?? '—'}</span>}
          detalhe={ind.maiorVolume ? `${ind.maiorVolume.vendas} venda${ind.maiorVolume.vendas === 1 ? '' : 's'}` : undefined}
        />
      </section>

      <div className="grid items-start gap-4 xl:grid-cols-[260px_minmax(0,1fr)]">
        <Painel titulo="Parceiros por estado" descricao="Clique num estado para filtrar; de novo para limpar.">
          {estados.length === 0 ? (
            <p className="text-sm text-slate-500">{itens ? 'Nenhum parceiro com venda e estado informado.' : 'Carregando…'}</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {estados.map((e) => (
                <li key={e.uf}>
                  <button
                    type="button"
                    aria-pressed={f.uf === e.uf}
                    onClick={() => mudarUf(f.uf === e.uf ? '' : e.uf)}
                    title={`${e.parceiros} parceiro(s) · ${e.vendas} venda(s)`}
                    className={`grid w-full grid-cols-[32px_minmax(0,1fr)_auto] items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] hover:bg-slate-50 ${
                      f.uf === e.uf ? 'bg-slate-100 font-semibold' : ''
                    }`}
                  >
                    <span className="font-semibold text-slate-700">{e.uf}</span>
                    <span className="h-2 overflow-hidden rounded-full bg-slate-100">
                      <span className="block h-full rounded-full bg-sky-600" style={{ width: `${maxEstado ? Math.round((e.parceiros / maxEstado) * 100) : 0}%` }} />
                    </span>
                    <span className="tabular-nums text-slate-700">{e.parceiros}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Painel>

        <Painel
          titulo={`Ranking de parceiros${itens ? ` (${filtrados.length})` : ''}`}
          acao={
            <Button variante="neutro" tamanho="sm" disabled={filtrados.length === 0} onClick={() => baixarCsv(filtrados)}>
              Exportar Excel
            </Button>
          }
        >
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-[repeat(3,minmax(0,1fr))_minmax(0,1.4fr)_auto]">
            <Select aria-label="Estado" value={f.uf} onChange={(e) => mudarUf(e.target.value)}>
              <option value="">Todos os estados</option>
              {opcoes.ufs.map((u) => (
                <option key={u} value={u}>{u}</option>
              ))}
            </Select>
            <Select aria-label="Cidade" value={f.cidade} onChange={(e) => setF({ ...f, cidade: e.target.value })}>
              <option value="">Todas as cidades</option>
              {opcoes.cidades.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </Select>
            <Select aria-label="Responsável" value={f.responsavel} onChange={(e) => setF({ ...f, responsavel: e.target.value })}>
              <option value="">Todos os responsáveis</option>
              {opcoes.responsaveis.map((r) => (
                <option key={r} value={r}>{r}</option>
              ))}
            </Select>
            <Input
              type="search"
              aria-label="Buscar parceiro"
              placeholder="Buscar parceiro, cidade ou CNPJ"
              value={f.busca}
              onChange={(e) => setF({ ...f, busca: e.target.value })}
             
            />
            {temFiltro && (
              <Button variante="neutro" tamanho="sm" onClick={() => setF(SEM_FILTROS)}>
                Limpar
              </Button>
            )}
          </div>

          {!itens ? (
            <p className="text-sm text-slate-500">Carregando…</p>
          ) : filtrados.length === 0 ? (
            <p className="text-sm text-slate-500">
              {todos.length === 0
                ? 'Nenhum parceiro com "Já fez venda" marcado. Marque no card do parceiro, na seção Vendas.'
                : 'Nenhum parceiro com vendas para os filtros atuais.'}
            </p>
          ) : (
            <div className="max-h-[560px] overflow-auto">
              <table className="w-full min-w-[720px] border-collapse text-[13px]">
                <thead className="sticky top-0 bg-white text-left text-xs text-slate-500">
                  <tr className="border-b border-slate-200">
                    <th scope="col" className="w-10 py-2 pr-2 text-right">#</th>
                    {cabecalhoOrdenavel('nome', 'Parceiro')}
                    <th scope="col" className="py-2 pr-3">CNPJ</th>
                    <th scope="col" className="py-2 pr-3">Cidade</th>
                    <th scope="col" className="py-2 pr-3">UF</th>
                    <th scope="col" className="py-2 pr-3">Responsável</th>
                    {cabecalhoOrdenavel('vendas', 'Vendas', true)}
                    {cabecalhoOrdenavel('instalacoes', 'Instalações', true)}
                  </tr>
                </thead>
                <tbody>
                  {filtrados.map((p, i) => {
                    const conv = conversao(p);
                    return (
                      <tr key={p.id} className="border-b border-slate-100 last:border-0">
                        <td className="py-2 pr-2 text-right tabular-nums text-slate-400">{i + 1}</td>
                        <td className="max-w-[240px] truncate py-2 pr-3 font-medium">
                          <Link to={linkDoCard(p)} className="text-slate-800 hover:underline" title={`Abrir ${p.nome} na esteira`}>
                            {p.nome}
                          </Link>
                        </td>
                        <td className="whitespace-nowrap py-2 pr-3 tabular-nums text-slate-600">{formatarCnpj(p.cnpj) || '—'}</td>
                        <td className="py-2 pr-3 text-slate-600">{p.cidade ?? '—'}</td>
                        <td className="py-2 pr-3 text-slate-600">{p.uf ?? '—'}</td>
                        <td className="py-2 pr-3 text-slate-600">{p.responsavel ?? '—'}</td>
                        <td className="py-2 pl-3 text-right font-semibold tabular-nums text-slate-900">{p.vendas}</td>
                        <td className="whitespace-nowrap py-2 pl-3 text-right tabular-nums text-slate-700">
                          {p.instalacoes}
                          {conv !== null && (
                            <span className="ml-1 text-xs text-slate-400" title="Instalações ÷ vendas">
                              ({conv}%)
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Painel>
      </div>

      <p className="text-[12.5px] text-slate-500">
        O funil pré-venda → processamento → elegível → habilitação continua no relatório da Starlink:{' '}
        <a href={POWER_BI_FUNIL} target="_blank" rel="noopener noreferrer" className="font-medium text-sky-700 hover:underline">
          abrir no Power BI ↗
        </a>
      </p>
    </div>
  );
}
