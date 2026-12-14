import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Button, Input, Select } from '../../components/ui';
import { ErroComTentarDeNovo } from '../../components/ui/EstadoDeCarga';
import { api } from '../../lib/api';
import { Indicador, Painel } from '../dashboard/blocos';
import { parametroDaOperacao } from '../esteira/estadoEsteira';
import {
  SEM_FILTROS,
  antenasInstaladas,
  conversao,
  csvDaProdutividade,
  csvDosInstaladores,
  filtrar,
  formatarCnpj,
  indicadores,
  opcoesDosFiltros,
  ordenar,
  podio,
  porEstado,
  type FiltrosProdutividade,
  type Ordem,
  type ParceiroProdutivo,
} from './produtividadeCampo';

/** Funil pré-venda → habilitação: continua no Power BI da Starlink (essas etapas não existem na esteira). */
const POWER_BI_FUNIL =
  'https://app.powerbi.com/view?r=eyJrIjoiYjliNzQ2NDgtMGVkNy00NDg5LWEzMWQtNzEzMjdiZGNkODk0IiwidCI6IjdmZjk1OTlhLWY3NTItNDNlNC04YWRmLWFlZTQ1MTgyOWMxZCJ9';

const decimal = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 1 });

/** A Lista da Starlink já buscando o parceiro: um clique e o card está na tela. */
const linkDoCard = (p: ParceiroProdutivo) => `/esteira/${parametroDaOperacao('STARLINK')}?visao=lista&busca=${encodeURIComponent(p.nome)}`;

function baixarCsv(conteudo: string, arquivo: string) {
  const blob = new Blob([conteudo], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = arquivo;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

const temFiltroEm = (f: FiltrosProdutividade) => f.uf !== '' || f.cidade !== '' || f.responsavel !== '' || f.busca !== '';

/** Estado, cidade, responsável, busca e Limpar: a mesma barra no ranking e nos instaladores. */
function BarraDeFiltros({
  lista,
  f,
  setF,
  placeholder,
}: {
  lista: ParceiroProdutivo[];
  f: FiltrosProdutividade;
  setF: (f: FiltrosProdutividade) => void;
  placeholder: string;
}) {
  const opcoes = useMemo(() => opcoesDosFiltros(lista, f.uf), [lista, f.uf]);
  return (
    <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-[repeat(3,minmax(0,1fr))_minmax(0,1.4fr)_auto]">
      <Select aria-label="Estado" value={f.uf} onChange={(e) => setF({ ...f, uf: e.target.value, cidade: '' })}>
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
      <Input type="search" aria-label="Buscar" placeholder={placeholder} value={f.busca} onChange={(e) => setF({ ...f, busca: e.target.value })} />
      {temFiltroEm(f) && (
        <Button variante="neutro" tamanho="sm" onClick={() => setF(SEM_FILTROS)}>
          Limpar
        </Button>
      )}
    </div>
  );
}

const MEDALHAS = ['1º', '2º', '3º'];
const COR_DA_MEDALHA = ['bg-amber-100 text-amber-800', 'bg-slate-200 text-slate-700', 'bg-orange-100 text-orange-800'];

/**
 * Campo Starlink → Produtividade (aba Produtividade do site de prospecção): os
 * parceiros que já venderam, o pódio e os instaladores sem venda própria, na carteira
 * de quem abre. Lê a esteira a cada abertura: "Já fez venda", vendas, instalações e
 * ID VSM se editam no card do parceiro.
 */
export function ProdutividadeView({ podeAbrirCartao, meus = false }: { podeAbrirCartao: boolean; meus?: boolean }) {
  const [dados, setDados] = useState<{ itens: ParceiroProdutivo[]; instaladores: ParceiroProdutivo[] } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [f, setF] = useState<FiltrosProdutividade>(SEM_FILTROS);
  const [fi, setFi] = useState<FiltrosProdutividade>(SEM_FILTROS);
  const [ordem, setOrdem] = useState<Ordem>('vendas');
  const secaoInstaladores = useRef<HTMLDivElement>(null);

  const carregar = useCallback(() => {
    setErro(null);
    api
      .get<{ itens: ParceiroProdutivo[]; instaladores: ParceiroProdutivo[] }>(meus ? '/campo/produtividade?meus=1' : '/campo/produtividade')
      .then(setDados)
      .catch(() => setErro('Não foi possível carregar a produtividade dos parceiros.'));
  }, [meus]);

  useEffect(carregar, [carregar]);

  const itens = dados?.itens ?? null;
  const todos = useMemo(() => dados?.itens ?? [], [dados]);
  const instaladores = useMemo(() => dados?.instaladores ?? [], [dados]);
  const filtrados = useMemo(() => ordenar(filtrar(todos, f), ordem), [todos, f, ordem]);
  // KPIs: os instaladores entram nas antenas com os mesmos filtros do ranking.
  const instaladoresNoFiltro = useMemo(() => filtrar(instaladores, f), [instaladores, f]);
  const instaladoresDaSecao = useMemo(() => ordenar(filtrar(instaladores, fi), 'instalacoes'), [instaladores, fi]);
  const ind = indicadores(filtrados);
  const antenas = antenasInstaladas(filtrados, instaladoresNoFiltro);
  const topo = podio(filtrados);
  const estados = useMemo(() => porEstado(todos), [todos]);
  const maxEstado = Math.max(0, ...estados.map((e) => e.parceiros));
  const temFiltro = temFiltroEm(f);

  const mudarUf = (uf: string) => setF((atual) => ({ ...atual, uf, cidade: '' }));
  const nomeDoParceiro = (p: ParceiroProdutivo): ReactNode =>
    podeAbrirCartao ? (
      <Link to={linkDoCard(p)} className="text-slate-800 hover:underline" title={`Abrir ${p.nome} na esteira`}>
        {p.nome}
      </Link>
    ) : (
      p.nome
    );

  if (erro && !dados) return <ErroComTentarDeNovo mensagem={erro} aoTentar={carregar} />;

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

      <section aria-label="Indicadores de produtividade" className="grid gap-3 sm:grid-cols-3 xl:grid-cols-7">
        <Indicador rotulo="Parceiros com vendas" valor={itens ? ind.parceiros : '—'} />
        <Indicador rotulo="Total de vendas" valor={itens ? ind.vendas : '—'} />
        <Indicador rotulo="Média por parceiro" valor={itens ? decimal(ind.mediaPorParceiro) : '—'} />
        <Indicador
          rotulo="Antenas instaladas"
          valor={itens ? antenas.total : '—'}
          detalhe={itens && antenas.deInstaladores > 0 ? `${antenas.deInstaladores} de instaladores sem venda própria` : undefined}
        />
        <Indicador rotulo="Estados ativos" valor={itens ? ind.estados : '—'} />
        <Indicador
          rotulo="Maior volume"
          valor={<span className="block truncate text-[18px]" title={ind.maiorVolume?.nome}>{ind.maiorVolume?.nome ?? '—'}</span>}
          detalhe={ind.maiorVolume ? `${ind.maiorVolume.vendas} venda${ind.maiorVolume.vendas === 1 ? '' : 's'}` : undefined}
        />
        <button
          type="button"
          className="rounded-2xl text-left hover:ring-2 hover:ring-sky-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
          onClick={() => secaoInstaladores.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
          title="Ver os instaladores sem vendas"
        >
          <Indicador rotulo="Instaladores sem vendas" valor={itens ? instaladores.length : '—'} detalhe="Ver lista ↓" />
        </button>
      </section>

      {topo.length > 0 && (
        <section aria-label="Pódio de vendas" className="grid gap-3 sm:grid-cols-3">
          {topo.map((p, i) => (
            <div key={p.id} className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-4">
              <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full text-sm font-bold ${COR_DA_MEDALHA[i]}`}>{MEDALHAS[i]}</span>
              <div className="min-w-0">
                <p className="truncate text-[14px] font-semibold" title={p.nome}>{nomeDoParceiro(p)}</p>
                <p className="text-[12.5px] text-slate-500">
                  {p.vendas} venda{p.vendas === 1 ? '' : 's'} · {p.instalacoes} instalada{p.instalacoes === 1 ? '' : 's'}
                  {p.uf ? ` · ${p.uf}` : ''}
                </p>
              </div>
            </div>
          ))}
        </section>
      )}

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
            <Button
              variante="neutro"
              tamanho="sm"
              disabled={filtrados.length === 0}
              onClick={() => baixarCsv(csvDaProdutividade(filtrados), 'produtividade-parceiros-starlink.csv')}
            >
              Exportar Excel
            </Button>
          }
        >
          <BarraDeFiltros lista={todos} f={f} setF={setF} placeholder="Buscar parceiro, razão social, cidade, CNPJ ou ID VSM" />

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
              <table className="w-full min-w-[800px] border-collapse text-[13px]">
                <thead className="sticky top-0 bg-white text-left text-xs text-slate-500">
                  <tr className="border-b border-slate-200">
                    <th scope="col" className="w-10 py-2 pr-2 text-right">#</th>
                    {cabecalhoOrdenavel('nome', 'Parceiro')}
                    <th scope="col" className="py-2 pr-3">CNPJ</th>
                    <th scope="col" className="py-2 pr-3">ID VSM</th>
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
                          {nomeDoParceiro(p)}
                        </td>
                        <td className="whitespace-nowrap py-2 pr-3 tabular-nums text-slate-600">{formatarCnpj(p.cnpj) || '—'}</td>
                        <td className="whitespace-nowrap py-2 pr-3 tabular-nums text-slate-600">{p.idVsm ?? '—'}</td>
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

      <div ref={secaoInstaladores} className="scroll-mt-4">
        <Painel
          titulo={`Instaladores sem vendas${itens ? ` (${instaladoresDaSecao.length})` : ''}`}
          descricao="Parceiros com antena instalada no VSM e sem venda própria."
          acao={
            <Button
              variante="neutro"
              tamanho="sm"
              disabled={instaladoresDaSecao.length === 0}
              onClick={() => baixarCsv(csvDosInstaladores(instaladoresDaSecao), 'instaladores-sem-vendas-starlink.csv')}
            >
              Exportar Excel
            </Button>
          }
        >
          <BarraDeFiltros lista={instaladores} f={fi} setF={setFi} placeholder="Buscar parceiro, razão social, cidade, CNPJ ou ID VSM" />
          {!itens ? (
            <p className="text-sm text-slate-500">Carregando…</p>
          ) : instaladoresDaSecao.length === 0 ? (
            <p className="text-sm text-slate-500">
              {instaladores.length === 0 ? 'Nenhum instalador sem venda própria.' : 'Nenhum instalador para os filtros atuais.'}
            </p>
          ) : (
            <div className="max-h-[480px] overflow-auto">
              <table className="w-full min-w-[800px] border-collapse text-[13px]">
                <thead className="sticky top-0 bg-white text-left text-xs text-slate-500">
                  <tr className="border-b border-slate-200">
                    <th scope="col" className="py-2 pr-3">Parceiro</th>
                    <th scope="col" className="py-2 pr-3">Razão social</th>
                    <th scope="col" className="py-2 pr-3">ID VSM</th>
                    <th scope="col" className="py-2 pr-3">Cidade</th>
                    <th scope="col" className="py-2 pr-3">UF</th>
                    <th scope="col" className="py-2 pr-3">Responsável</th>
                    <th scope="col" className="py-2 pl-3 text-right">Antenas instaladas</th>
                    <th scope="col" className="py-2 pl-3 text-right">Vendas</th>
                  </tr>
                </thead>
                <tbody>
                  {instaladoresDaSecao.map((p) => (
                    <tr key={p.id} className="border-b border-slate-100 last:border-0">
                      <td className="max-w-[220px] truncate py-2 pr-3 font-medium">{nomeDoParceiro(p)}</td>
                      <td className="max-w-[220px] truncate py-2 pr-3 text-slate-600" title={p.razaoSocial ?? undefined}>{p.razaoSocial ?? '—'}</td>
                      <td className="whitespace-nowrap py-2 pr-3 tabular-nums text-slate-600">{p.idVsm ?? '—'}</td>
                      <td className="py-2 pr-3 text-slate-600">{p.cidade ?? '—'}</td>
                      <td className="py-2 pr-3 text-slate-600">{p.uf ?? '—'}</td>
                      <td className="py-2 pr-3 text-slate-600">{p.responsavel ?? '—'}</td>
                      <td className="py-2 pl-3 text-right font-semibold tabular-nums text-slate-900">{p.instalacoes}</td>
                      <td className="py-2 pl-3 text-right tabular-nums text-slate-700">{p.vendas}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Painel>
      </div>

      <details className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-slate-800">
          Funil pré-venda → processamento → elegível → habilitação (Power BI)
        </summary>
        <div className="border-t border-slate-200 p-3">
          <iframe
            title="Funil de pré-venda Starlink no Power BI"
            src={POWER_BI_FUNIL}
            className="h-[min(75vh,850px)] min-h-[480px] w-full rounded-lg border-0"
            loading="lazy"
            allowFullScreen
          />
          <a href={POWER_BI_FUNIL} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block text-xs font-medium text-sky-700 hover:underline">
            Abrir em nova aba ↗
          </a>
        </div>
      </details>
    </div>
  );
}
