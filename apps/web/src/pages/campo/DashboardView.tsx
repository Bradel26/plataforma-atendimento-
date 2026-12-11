import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Alerta, Button, EmptyState } from '../../components/ui';
import { Modal } from '../../components/ui/Modal';
import { SkeletonBloco } from '../../components/ui/Skeleton';
import { useToast } from '../../components/ui/Toast';
import { ApiError, api } from '../../lib/api';
import type { EstruturaEsteira, VinculoResumo } from '../../lib/esteiraTypes';
import { DetalheVinculo } from '../esteira/DetalheVinculo';
import { FollowUpPainel } from '../dashboard/FollowUpPainel';
import { resumoParaAbrir } from './mapaCampo';
import { PlanilhasDep } from './PlanilhasDep';
import {
  CHIPS,
  COR,
  COR_DA_FAIXA,
  COR_DO_STATUS,
  acumulado,
  barras,
  corDaCobertura,
  queryDosChips,
  rotuloDoMes,
  trechos,
  type ChipsDashboard,
  type Conferencia,
  type EmpresaDoCartao,
  type GrupoDeChips,
  type PontoAcumulado,
  type RespostaDashboard,
} from './painelCampo';

type Drill = { titulo: string; cartao: string };

const pctBr = (n: number) => `${n.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;

/**
 * Dashboard do Campo Starlink no formato do site de prospecção: chips-filtro
 * (OU dentro do grupo, E entre os grupos) e os 14 painéis na ordem dela. Os
 * cartões dos 4 primeiros painéis abrem a lista das empresas; cada empresa abre
 * a gaveta da Esteira. A gestão vê a conferência da última rodada do espelho.
 */
export function DashboardView({
  podeAbrirCartao,
  podeVerConferencia,
  meus = false,
}: {
  podeAbrirCartao: boolean;
  podeVerConferencia: boolean;
  meus?: boolean;
}) {
  // Fixo na montagem: um `desde` novo a cada render refaria a busca do follow-up sem parar.
  const [desde30Dias] = useState(() => new Date(Date.now() - 30 * 86_400_000).toISOString());
  const mostrar = useToast();
  const [chips, setChips] = useState<ChipsDashboard>({});
  const [dados, setDados] = useState<RespostaDashboard | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [tentativa, setTentativa] = useState(0);
  const [conferencia, setConferencia] = useState<Conferencia | null>(null);
  const [drill, setDrill] = useState<Drill | null>(null);
  const [aberto, setAberto] = useState<VinculoResumo | null>(null);
  const [estrutura, setEstrutura] = useState<EstruturaEsteira | null>(null);

  // "Só os meus" vai junto dos chips: o drill dos cartões usa a mesma query.
  const query = [queryDosChips(chips), meus ? 'meus=1' : ''].filter(Boolean).join('&');
  useEffect(() => {
    let ativo = true;
    api
      .get<RespostaDashboard>(`/campo/dashboard${query ? `?${query}` : ''}`)
      .then((d) => {
        if (!ativo) return;
        setErro(null);
        setDados(d);
      })
      .catch((e) => ativo && setErro(e instanceof ApiError ? e.message : 'Falha ao carregar o dashboard'));
    return () => {
      ativo = false;
    };
  }, [query, tentativa]);

  useEffect(() => {
    if (!podeVerConferencia) return;
    let ativo = true;
    api
      .get<{ execucoes: Array<{ simulacao: boolean; conferencia: Conferencia | null }> }>('/campo/espelho')
      .then((r) => ativo && setConferencia(r.execucoes.find((e) => !e.simulacao && e.conferencia)?.conferencia ?? null))
      .catch(() => undefined);
    return () => {
      ativo = false;
    };
  }, [podeVerConferencia]);

  useEffect(() => {
    if (!aberto || estrutura) return;
    api
      .get<EstruturaEsteira>('/esteiras/starlink/estrutura')
      .then(setEstrutura)
      .catch(() => {
        setAberto(null);
        mostrar('erro', 'Não foi possível abrir o parceiro');
      });
  }, [aberto, estrutura, mostrar]);

  const alternar = useCallback((grupo: GrupoDeChips, valor: string) => {
    setChips((c) => {
      const atual = c[grupo] ?? [];
      const novo = atual.includes(valor) ? atual.filter((v) => v !== valor) : [...atual, valor];
      return { ...c, [grupo]: novo.length ? novo : undefined };
    });
  }, []);
  const ativos = Object.values(chips).reduce((n, v) => n + (v?.length ?? 0), 0);

  if (erro)
    return (
      <Alerta>
        <span className="flex flex-wrap items-center justify-between gap-2">
          {erro}
          <Button variante="neutro" tamanho="sm" onClick={() => setTentativa((t) => t + 1)}>
            Tentar de novo
          </Button>
        </span>
      </Alerta>
    );

  const cartao = (titulo: string, grupo: string, valor: string) => () => setDrill({ titulo, cartao: `${grupo}:${valor}` });

  return (
    <div className="flex flex-col gap-4">
      {/* Chips */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-3">
          {CHIPS.map((g) => (
            <div key={g.grupo} className="flex flex-wrap items-center gap-1.5">
              <span className="w-32 shrink-0 text-xs font-semibold text-slate-500 dark:text-slate-400">{g.titulo}</span>
              {g.opcoes.map((o) => {
                const on = chips[g.grupo]?.includes(o.valor) ?? false;
                return (
                  <button
                    key={o.valor}
                    type="button"
                    aria-pressed={on}
                    onClick={() => alternar(g.grupo, o.valor)}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                      on
                        ? 'border-[#0a2540] bg-[#0a2540] text-white dark:border-blue-500 dark:bg-blue-500'
                        : 'border-slate-200 text-slate-700 hover:border-slate-400 dark:border-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {o.cor && <span className="inline-block h-2 w-2 rounded-full" style={{ background: o.cor }} aria-hidden />}
                    {o.rotulo}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
          <span>
            {ativos
              ? `${ativos} filtro${ativos === 1 ? '' : 's'} ativo${ativos === 1 ? '' : 's'} — os indicadores abaixo refletem só a seleção.`
              : 'Sem filtros — visão geral de toda a operação.'}
          </span>
          <Button variante="neutro" tamanho="sm" disabled={!ativos} onClick={() => setChips({})}>
            Limpar filtros
          </Button>
        </div>
      </section>

      {podeVerConferencia && conferencia && <LinhaDaConferencia c={conferencia} />}
      {podeVerConferencia && <PlanilhasDep />}

      {!dados ? (
        <SkeletonBloco className="h-[600px]" />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <Painel titulo="Origem dos leads">
              <Grade colunas={4}>
                <Numero v={dados.total} rotulo="Total" aoClicar={cartao('Total', 'origem', 'VSM,FORMULARIO,OUTROS')} />
                <Numero v={dados.origem.VSM} rotulo="VSM" cor={COR.azul} aoClicar={cartao('Origem: VSM', 'origem', 'VSM')} />
                <Numero v={dados.origem.FORMULARIO} rotulo="Formulário" cor={COR.roxo} aoClicar={cartao('Origem: Formulário', 'origem', 'FORMULARIO')} />
                <Numero v={dados.origem.OUTROS} rotulo="Outros" cor={COR.cinza} aoClicar={cartao('Origem: Outros', 'origem', 'OUTROS')} />
              </Grade>
            </Painel>
            <Painel titulo="Status Vivensis">
              <Grade colunas={3}>
                {CHIPS[1]!.opcoes.map((o) => (
                  <Numero
                    key={o.valor}
                    v={dados.pendencia[o.valor as keyof RespostaDashboard['pendencia']] ?? 0}
                    rotulo={o.rotulo}
                    cor={o.cor}
                    aoClicar={cartao(`Status Vivensis: ${o.rotulo}`, 'pendencia', o.valor)}
                  />
                ))}
              </Grade>
            </Painel>
            <Painel titulo="Status VSM">
              <Grade colunas={5}>
                {CHIPS[2]!.opcoes.map((o) => (
                  <Numero
                    key={o.valor}
                    v={dados.statusVsm[o.valor as keyof RespostaDashboard['statusVsm']] ?? 0}
                    rotulo={o.rotulo}
                    cor={o.cor}
                    aoClicar={cartao(`Status VSM: ${o.rotulo}`, 'statusVsm', o.valor)}
                  />
                ))}
              </Grade>
            </Painel>
            <Painel titulo="Status comercial">
              <Grade colunas={5}>
                {Object.entries(COR_DO_STATUS).map(([st, cor]) => (
                  <Numero key={st} v={dados.porStatus[st] ?? 0} rotulo={st} cor={cor} aoClicar={cartao(`Status comercial: ${st}`, 'status', st)} />
                ))}
              </Grade>
            </Painel>
            <PainelDeVendas titulo="Venda por estado" cor={COR.verde} colunas={4} pares={Object.entries(dados.vendasPorUf).filter(([, n]) => n > 0)} vazio="Nenhuma venda registrada ainda." />
            <PainelDeVendas
              titulo="Venda por consultor"
              cor={COR.azul}
              colunas={5}
              pares={Object.entries(dados.vendasPorConsultor)}
              vazio="Nenhuma venda registrada para estes consultores ainda."
            />
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <Painel titulo="Por status comercial">
              <Barras pares={Object.entries(COR_DO_STATUS).map(([st]) => [st, dados.porStatus[st] ?? 0] as [string, number]).filter(([, n]) => n > 0)} cor={(r) => COR_DO_STATUS[r] ?? COR.cinza} />
            </Painel>
            <Painel titulo="Distribuição por estado">
              <Barras pares={Object.entries(dados.porUf)} cor={() => '#0a2540'} />
            </Painel>
            <Painel titulo="Cobertura VSM por estado">
              <div className="flex flex-col gap-2">
                {dados.cobertura.map((c) => (
                  <LinhaDeBarra key={c.uf} rotulo={c.uf} largura={Math.min(100, c.pct)} cor={corDaCobertura(c.pct)}>
                    <span className="tabular-nums">
                      {c.mapeadas} / {c.universo}
                    </span>
                    <span className="text-slate-300 dark:text-slate-600">|</span>
                    <span className="font-semibold tabular-nums" style={{ color: corDaCobertura(c.pct) }}>
                      {pctBr(c.pct)}
                    </span>
                  </LinhaDeBarra>
                ))}
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {dados.mapeadasTotal} de {dados.universoTotal} revendas do VSM mapeadas.
                </p>
              </div>
            </Painel>
            <Painel titulo="Captação por formulário por estado">
              <CaptacaoPorFormulario cobertura={dados.cobertura} />
            </Painel>
            <Painel titulo="Por potencial de vendas/mês">
              {dados.porFaixa.some(([, n]) => n > 0) || dados.semFaixa > 0 ? (
                <Barras
                  pares={[...dados.porFaixa, ...(dados.semFaixa ? [['Sem classificação', dados.semFaixa] as [string, number]] : [])]}
                  foraDaEscala={['Sem classificação']}
                  cor={(r) => COR_DA_FAIXA[r] ?? COR.cinza}
                />
              ) : (
                <Vazio>Nenhuma empresa classificada por potencial ainda.</Vazio>
              )}
            </Painel>
            <Painel titulo="Por segmento">
              {dados.porSegmento.length ? <Barras pares={dados.porSegmento} cor={() => COR.roxo} /> : <Vazio>Sem segmentos informados.</Vazio>}
            </Painel>
          </div>

          <Painel titulo="Evolução mensal">
            <EvolucaoMensal serie={dados.serieMensal} />
          </Painel>
          <Painel titulo="Conversão de leads em credenciamentos">
            <Conversao pontos={acumulado(dados.serieMensal)} />
          </Painel>

          {/* Saiu do dashboard principal (que ficou so com a TIM). Contatos contam os ultimos 30 dias;
              os chips acima nao filtram esta secao. */}
          <FollowUpPainel desde={desde30Dias} so="STARLINK" titulo="Follow-up dos parceiros Starlink (contatos dos últimos 30 dias)" />
        </>
      )}

      <Modal aberto={!!drill} titulo={drill?.titulo ?? ''} aoFechar={() => setDrill(null)} largura="max-w-3xl">
        {drill && (
          <ListaDoCartao
            chips={query}
            cartao={drill.cartao}
            podeAbrir={podeAbrirCartao}
            aoAbrir={(e) => {
              setDrill(null);
              setAberto(resumoParaAbrir(e.id, e.nome));
            }}
          />
        )}
      </Modal>

      {estrutura && (
        <DetalheVinculo vinculo={aberto} operacao="STARLINK" estrutura={estrutura} aoFechar={() => setAberto(null)} aoMudar={() => setTentativa((t) => t + 1)} />
      )}
    </div>
  );
}

function Painel({ titulo, acao, children }: { titulo: string; acao?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <header className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 dark:border-slate-800">
        <h2 className="text-[15px] font-semibold text-slate-900 dark:text-slate-100">{titulo}</h2>
        {acao}
      </header>
      <div className="p-4">{children}</div>
    </section>
  );
}

const COLUNAS: Record<number, string> = { 3: 'grid-cols-2 sm:grid-cols-3', 4: 'grid-cols-2 sm:grid-cols-4', 5: 'grid-cols-2 sm:grid-cols-5' };

function Grade({ colunas, children }: { colunas: 3 | 4 | 5; children: ReactNode }) {
  return <div className={`grid gap-2 ${COLUNAS[colunas]}`}>{children}</div>;
}

function Numero({ v, rotulo, cor, aoClicar }: { v: number; rotulo: string; cor?: string; aoClicar?: () => void }) {
  const corpo = (
    <>
      <span className="block text-2xl font-extrabold tabular-nums" style={cor ? { color: cor } : undefined}>
        {v}
      </span>
      <span className="block text-xs leading-tight text-slate-600 dark:text-slate-400">{rotulo}</span>
    </>
  );
  const base = 'rounded-lg border border-slate-200 p-3 text-left dark:border-slate-700';
  return aoClicar ? (
    <button type="button" onClick={aoClicar} aria-label={`${rotulo}: ${v} — ver registros`} className={`${base} transition hover:border-slate-400 dark:hover:border-slate-500`}>
      {corpo}
    </button>
  ) : (
    <div className={base}>{corpo}</div>
  );
}

function PainelDeVendas({ titulo, cor, colunas, pares, vazio }: { titulo: string; cor: string; colunas: 4 | 5; pares: Array<[string, number]>; vazio: string }) {
  const ordenados = [...pares].sort((a, b) => b[1] - a[1]);
  const total = ordenados.reduce((s, [, n]) => s + n, 0);
  return (
    <Painel
      titulo={titulo}
      acao={
        <span className="text-lg font-extrabold tabular-nums" style={{ color: cor }}>
          <small className="mr-1 text-[10px] font-semibold uppercase text-slate-400">total</small>
          {total}
        </span>
      }
    >
      {ordenados.length ? (
        <Grade colunas={colunas}>
          {ordenados.map(([r, n]) => (
            <Numero key={r} v={n} rotulo={r} cor={cor} />
          ))}
        </Grade>
      ) : (
        <Vazio>{vazio}</Vazio>
      )}
    </Painel>
  );
}

function LinhaDeBarra({ rotulo, largura, cor, children }: { rotulo: string; largura: number; cor: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(0,10rem)_1fr_auto] items-center gap-3 text-sm">
      <span className="truncate text-slate-700 dark:text-slate-300" title={rotulo}>
        {rotulo}
      </span>
      <span className="h-2.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
        <span className="block h-full rounded-full" style={{ width: largura > 0 ? `max(${largura}%, 10px)` : 0, background: cor }} />
      </span>
      <span className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400">{children}</span>
    </div>
  );
}

function Barras({ pares, cor, foraDaEscala }: { pares: Array<[string, number]>; cor: (rotulo: string) => string; foraDaEscala?: string[] }) {
  if (!pares.length) return <Vazio>Sem dados.</Vazio>;
  return (
    <div className="flex flex-col gap-2">
      {barras(pares, foraDaEscala).map((b) => (
        <LinhaDeBarra key={b.rotulo} rotulo={b.rotulo} largura={b.largura} cor={cor(b.rotulo)}>
          <span className="font-semibold tabular-nums">{b.n}</span>
        </LinhaDeBarra>
      ))}
    </div>
  );
}

function CaptacaoPorFormulario({ cobertura }: { cobertura: RespostaDashboard['cobertura'] }) {
  const total = cobertura.reduce((s, c) => s + c.formulario, 0);
  if (!total) return <Vazio>Sem empresas de formulários ainda.</Vazio>;
  const max = Math.max(1, ...cobertura.map((c) => c.formulario));
  return (
    <div className="flex flex-col gap-2">
      {cobertura.map((c) => {
        const fatia = Math.round((1000 * c.formulario) / total) / 10;
        return (
          <LinhaDeBarra key={c.uf} rotulo={c.uf} largura={Math.round((c.formulario / max) * 100)} cor={COR.azul}>
            <span className="tabular-nums">
              {c.formulario} empresa{c.formulario === 1 ? '' : 's'}
            </span>
            <span className="text-slate-300 dark:text-slate-600">|</span>
            <span className="font-semibold tabular-nums" style={{ color: COR.azul }}>
              {pctBr(fatia)}
            </span>
          </LinhaDeBarra>
        );
      })}
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{total} empresas captadas pelo formulário de credenciamento (origem = Formulário).</p>
    </div>
  );
}

function EvolucaoMensal({ serie }: { serie: RespostaDashboard['serieMensal'] }) {
  if (!serie.length) return <Vazio>Sem datas suficientes para a evolução mensal.</Vazio>;
  const max = Math.max(1, ...serie.map((s) => Math.max(s.leads, s.creds)));
  return (
    <div>
      <div className="flex h-56 items-end gap-2 overflow-x-auto">
        {serie.map((s) => (
          <div key={s.mes} className="flex min-w-[2.75rem] flex-1 flex-col items-center gap-1">
            <div className="flex h-48 w-full items-end justify-center gap-1">
              {(
                [
                  [s.leads, COR.azul, 'lead(s)'],
                  [s.creds, COR.verde, 'credenciamento(s)'],
                ] as const
              ).map(([n, cor, o]) => (
                <span
                  key={o}
                  title={`${n} ${o} em ${rotuloDoMes(s.mes)}`}
                  className="relative w-3.5 rounded-t"
                  style={{ height: `${Math.round((n / max) * 100)}%`, background: cor }}
                >
                  {n > 0 && <em className="absolute -top-4 left-1/2 -translate-x-1/2 text-[10px] not-italic tabular-nums text-slate-600 dark:text-slate-300">{n}</em>}
                </span>
              ))}
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">{rotuloDoMes(s.mes)}</span>
          </div>
        ))}
      </div>
      <Legenda itens={[['Leads (novas empresas)', COR.azul], ['Credenciamentos', COR.verde]]} />
      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
        Um credenciamento pode vir de um lead de meses anteriores, então as duas barras de um mesmo mês não são o mesmo grupo de empresas — a distância entre elas é o
        ritmo de conversão.
      </p>
    </div>
  );
}

const W = 680;
const H = 210;

function Conversao({ pontos }: { pontos: PontoAcumulado[] }) {
  if (!pontos.length) return <Vazio>Sem dados suficientes para a conversão.</Vazio>;
  const g = pontos[pontos.length - 1]!;
  const geral = g.leads ? Math.round((g.creds / g.leads) * 100) : 0;
  const n = pontos.length;
  const x = (i: number, pl: number, iw: number) => (n <= 1 ? pl + iw / 2 : pl + (iw * i) / (n - 1));

  // 1) Acumulado
  const [pl, pr, pt, pb] = [12, 12, 24, 26];
  const iw = W - pl - pr;
  const ih = H - pt - pb;
  const yMax = Math.max(1, ...pontos.map((p) => p.leads));
  const y = (v: number) => pt + ih * (1 - v / yMax);
  const linha = (f: (p: PontoAcumulado) => number) => pontos.map((p, i) => `${i ? 'L' : 'M'} ${x(i, pl, iw).toFixed(1)} ${y(f(p)).toFixed(1)}`).join(' ');
  const area = `M ${x(0, pl, iw).toFixed(1)} ${pt + ih} ${pontos.map((p, i) => `L ${x(i, pl, iw).toFixed(1)} ${y(p.leads).toFixed(1)}`).join(' ')} L ${x(n - 1, pl, iw).toFixed(1)} ${pt + ih} Z`;

  // 2) Conversão mensal (linha interrompida nos meses sem leads)
  const [ql, qr, qt] = [12, 28, 26];
  const qw = W - ql - qr;
  const qh = H - qt - 26;
  const vals = pontos.map((p) => p.pct).filter((v): v is number => v !== null);
  const qMax = Math.max(120, ...vals.map((v) => Math.ceil(v / 20) * 20));
  const qy = (v: number) => qt + qh * (1 - v / qMax);

  return (
    <div className="flex flex-col gap-3">
      <div>
        <p className="text-4xl font-extrabold tabular-nums text-[#2e9e5b]">{geral}%</p>
        <p className="text-xs text-slate-600 dark:text-slate-400">
          Conversão geral do período — <strong>{g.creds}</strong> credenciamentos de <strong>{g.leads}</strong> leads acumulados
        </p>
      </div>
      <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">1) Acumulado — de tudo que entrou, quanto já virou parceiro</p>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Acumulado de leads e credenciamentos">
        <path d={area} fill={COR.azul} opacity={0.15} />
        <path d={linha((p) => p.leads)} fill="none" stroke={COR.azul} strokeWidth={1.5} opacity={0.55} />
        <path d={linha((p) => p.creds)} fill="none" stroke={COR.verde} strokeWidth={2.6} strokeLinejoin="round" strokeLinecap="round" />
        {pontos.map((p, i) => {
          const cx = x(i, pl, iw);
          return (
            <g key={p.mes} className="fill-slate-600 text-[11px] dark:fill-slate-300">
              <circle cx={cx} cy={y(p.creds)} r={3.6} fill={COR.verde}>
                <title>{`${rotuloDoMes(p.mes)}: ${p.creds} credenciamentos de ${p.leads} leads acumulados`}</title>
              </circle>
              <text x={cx} y={y(p.creds) - 8} textAnchor="middle" fill={COR.verde}>
                {p.creds}
              </text>
              <text x={cx} y={y(p.leads) - 7} textAnchor="middle">
                {p.leads}
              </text>
              <text x={cx} y={H - 8} textAnchor="middle">
                {rotuloDoMes(p.mes)}
              </text>
            </g>
          );
        })}
      </svg>
      <Legenda itens={[['Leads acumulados (área)', COR.azul], ['Credenciamentos acumulados (linha)', COR.verde]]} />
      <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">2) Conversão mensal — credenciamentos ÷ leads de cada mês</p>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Conversão mensal em porcentagem">
        <line x1={ql} y1={qy(100)} x2={W - qr} y2={qy(100)} stroke="currentColor" strokeDasharray="4 4" className="text-slate-300 dark:text-slate-600" />
        <text x={W - qr + 4} y={qy(100) + 3} className="fill-slate-500 text-[10px]">
          100%
        </text>
        {trechos(pontos.map((p) => p.pct)).map((t) => (
          <path
            key={t[0]}
            d={t.map((i, k) => `${k ? 'L' : 'M'} ${x(i, ql, qw).toFixed(1)} ${qy(pontos[i]!.pct!).toFixed(1)}`).join(' ')}
            fill="none"
            stroke={COR.verde}
            strokeWidth={2.6}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        ))}
        {pontos.map((p, i) => {
          const cx = x(i, ql, qw);
          return (
            <g key={p.mes} className="fill-slate-600 text-[11px] dark:fill-slate-300">
              <text x={cx} y={H - 8} textAnchor="middle">
                {rotuloDoMes(p.mes)}
              </text>
              {p.pct !== null && (
                <>
                  <circle cx={cx} cy={qy(p.pct)} r={4} fill={p.pct > 100 ? COR.laranja : COR.verde}>
                    <title>{`${rotuloDoMes(p.mes)}: ${p.pct}% — ${p.credsMes} credenciamentos ÷ ${p.leadsMes} leads do mês`}</title>
                  </circle>
                  <text x={cx} y={qy(p.pct) - 10} textAnchor="middle">
                    {p.pct}%
                  </text>
                </>
              )}
            </g>
          );
        })}
      </svg>
      <p className="text-xs text-slate-500 dark:text-slate-400">
        A linha pontilhada marca 100%. Acima disso, o mês fechou mais credenciamentos do que leads novos — converteu leads de meses anteriores. Leitura de ritmo, não de
        funil.
      </p>
    </div>
  );
}

function Legenda({ itens }: { itens: Array<[string, string]> }) {
  return (
    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
      {itens.map(([r, c]) => (
        <span key={r} className="flex items-center gap-1.5">
          <i className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: c }} aria-hidden />
          {r}
        </span>
      ))}
    </div>
  );
}

function Vazio({ children }: { children: ReactNode }) {
  return <p className="text-sm text-slate-500 dark:text-slate-400">{children}</p>;
}

function LinhaDaConferencia({ c }: { c: Conferencia }) {
  const [aberta, setAberta] = useState(false);
  const quando = new Date(c.em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
  if (c.erro)
    return (
      <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
        Conferência com o site não rodou na última rodada ({c.erro}, {quando}).
      </p>
    );
  const n = c.diferencas.length;
  return (
    <div
      className={`rounded-lg px-3 py-2 text-xs ${
        n ? 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200' : 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200'
      }`}
    >
      <span className="flex flex-wrap items-center gap-2">
        Conferência com o site ({quando}): {n ? `${n} diferença${n === 1 ? '' : 's'}` : 'igual'}
        {c.total && (
          <span className="opacity-75">
            · {c.total.nossa} empresas aqui, {c.total.dela} no site
          </span>
        )}
        {n > 0 && (
          <button type="button" className="font-semibold underline" onClick={() => setAberta((a) => !a)}>
            {aberta ? 'esconder' : 'ver'}
          </button>
        )}
      </span>
      {aberta && (
        <table className="mt-2 w-full max-w-xl">
          <thead>
            <tr className="text-left">
              <th className="pr-3 font-semibold">Painel</th>
              <th className="pr-3 font-semibold">Item</th>
              <th className="pr-3 text-right font-semibold">Site</th>
              <th className="text-right font-semibold">Aqui</th>
            </tr>
          </thead>
          <tbody>
            {c.diferencas.map((d) => (
              <tr key={`${d.painel}|${d.chave}`}>
                <td className="pr-3">{d.painel}</td>
                <td className="pr-3">{d.chave}</td>
                <td className="pr-3 text-right tabular-nums">{d.dela}</td>
                <td className="text-right tabular-nums">{d.nossa}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function ListaDoCartao({ chips, cartao, podeAbrir, aoAbrir }: { chips: string; cartao: string; podeAbrir: boolean; aoAbrir: (e: EmpresaDoCartao) => void }) {
  const [empresas, setEmpresas] = useState<EmpresaDoCartao[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => {
    let ativo = true;
    const q = new URLSearchParams(chips);
    q.set('cartao', cartao);
    api
      .get<{ empresas: EmpresaDoCartao[] }>(`/campo/dashboard/empresas?${q.toString()}`)
      .then((r) => ativo && setEmpresas(r.empresas))
      .catch((e) => ativo && setErro(e instanceof ApiError ? e.message : 'Falha ao carregar as empresas'));
    return () => {
      ativo = false;
    };
  }, [chips, cartao]);

  if (erro) return <Alerta>{erro}</Alerta>;
  if (!empresas) return <SkeletonBloco className="h-40" />;
  if (!empresas.length) return <EmptyState titulo="Nenhuma empresa" descricao="Nenhum registro neste cartão com os filtros atuais." />;
  return (
    <div className="max-h-[60vh] overflow-auto">
      <p className="mb-2 text-xs text-slate-500 dark:text-slate-400">
        {empresas.length} empresa{empresas.length === 1 ? '' : 's'}
      </p>
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-slate-200 text-left text-xs font-semibold uppercase tracking-wide text-slate-500 dark:border-slate-700">
            <th className="py-2 pr-3">Empresa</th>
            <th className="py-2 pr-3">Cidade/UF</th>
            <th className="py-2 pr-3">Status</th>
            <th className="hidden py-2 pr-3 sm:table-cell">Contato</th>
            <th className="py-2">Responsável</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {empresas.map((e) => (
            <tr key={e.id}>
              <td className="py-2 pr-3 font-medium text-slate-900 dark:text-slate-100">
                {podeAbrir ? (
                  <button type="button" className="text-left hover:underline" onClick={() => aoAbrir(e)}>
                    {e.nome}
                  </button>
                ) : (
                  e.nome
                )}
              </td>
              <td className="py-2 pr-3 text-slate-600 dark:text-slate-400">{[e.cidade, e.uf].filter(Boolean).join(' · ') || '—'}</td>
              <td className="py-2 pr-3">
                <span className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300">
                  <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: COR_DO_STATUS[e.status ?? ''] ?? COR.cinza }} aria-hidden />
                  {e.status ?? '—'}
                </span>
              </td>
              <td className="hidden whitespace-nowrap py-2 pr-3 text-slate-600 sm:table-cell dark:text-slate-400">{e.telefone ?? '—'}</td>
              <td className="py-2 text-slate-600 dark:text-slate-400">{e.responsavel ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
