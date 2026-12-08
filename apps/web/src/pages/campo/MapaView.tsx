import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode, type WheelEvent } from 'react';
import { Alerta, Button, EmptyState, Input, Select } from '../../components/ui';
import { SkeletonBloco } from '../../components/ui/Skeleton';
import { useToast } from '../../components/ui/Toast';
import { useTema } from '../../features/tema/TemaProvider';
import { ApiError, api } from '../../lib/api';
import type { EstruturaEsteira, VinculoResumo } from '../../lib/esteiraTypes';
import { DetalheVinculo } from '../esteira/DetalheVinculo';
import {
  CALOR,
  CALOR_ESCURO_ZERO,
  GRUPOS_DO_MAPA,
  ORIGENS_DO_MAPA,
  PENDENCIAS_DO_MAPA,
  POTENCIAIS_DO_MAPA,
  SEGMENTOS_DO_MAPA,
  SITUACOES_CADASTRO_DO_MAPA,
  ROTULO_DA_ETAPA,
  UFS_DO_MAPA,
  agruparPorRegiao,
  centroideDoPath,
  corDaEtapa,
  filtrarMarcadores,
  formulariosPorEstado,
  nivelDeCalor,
  posicaoDaBolinha,
  renumerarPorCidade,
  resumoParaAbrir,
  type FiltroMapa,
  type PendenciaVsm,
  type GeoEstado,
  type GeoVisaoGeral,
  type MarcadorMapa,
  type RegiaoMapa,
  type RespostaMapa,
} from './mapaCampo';

/** Geometria baixada uma vez por sessão (arquivos estáticos de `public/geo`). */
const geometrias = new Map<string, Promise<unknown>>();
function geometria<T>(arquivo: string): Promise<T> {
  let p = geometrias.get(arquivo);
  if (!p) {
    p = fetch(`/geo/${arquivo}.json`).then((r) => {
      if (!r.ok) throw new Error('Falha ao carregar o mapa');
      return r.json();
    });
    p.catch(() => geometrias.delete(arquivo));
    geometrias.set(arquivo, p);
  }
  return p as Promise<T>;
}

const NOME_UF: Record<string, string> = { PA: 'Pará', TO: 'Tocantins', MA: 'Maranhão', GO: 'Goiás' };
/** Linhas da lista desenhadas de uma vez (o resto entra ao refinar a busca/filtros). */
const LIMITE_DA_LISTA = 300;
const ALTURA_DO_MAPA = 700;

type Dica = { x: number; y: number; titulo: string; linhas: string[] };
type Caixa = { x: number; y: number; w: number; h: number };

/**
 * Mapa do Campo Starlink, no formato do site de prospecção: filtros à
 * esquerda, mapa de calor por microrregião no centro (bolinha por parceiro na
 * cor da etapa; com um estado escolhido, desce para o estado com nome e total
 * de cada microrregião), indicadores por estado à direita e a lista dos
 * parceiros embaixo. A consulta traz a carteira Starlink inteira uma vez; os
 * filtros rodam aqui, na hora.
 */
export function MapaView({ podeAbrirCartao }: { podeAbrirCartao: boolean }) {
  const mostrar = useToast();
  const [filtro, setFiltro] = useState<FiltroMapa>({});
  const [dados, setDados] = useState<RespostaMapa | null>(null);
  const [visaoGeral, setVisaoGeral] = useState<GeoVisaoGeral | null>(null);
  const [geoUf, setGeoUf] = useState<GeoEstado | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [tentativa, setTentativa] = useState(0);
  const [aberto, setAberto] = useState<VinculoResumo | null>(null);
  const [estrutura, setEstrutura] = useState<EstruturaEsteira | null>(null);
  const [dica, setDica] = useState<Dica | null>(null);

  // Carteira inteira (recarrega sem apagar a tela, ex.: depois de editar um parceiro).
  useEffect(() => {
    let ativo = true;
    Promise.all([api.get<RespostaMapa>('/campo/mapa'), geometria<GeoVisaoGeral>('visao-geral')])
      .then(([d, g]) => {
        if (!ativo) return;
        setErro(null);
        setDados(d);
        setVisaoGeral(g);
      })
      .catch((e) => ativo && setErro(e instanceof ApiError ? e.message : 'Falha ao carregar o mapa'));
    return () => {
      ativo = false;
    };
  }, [tentativa]);

  // Detalhe do estado escolhido (municípios e microrregiões).
  useEffect(() => {
    if (!filtro.uf) return setGeoUf(null);
    let ativo = true;
    geometria<GeoEstado>(filtro.uf.toLowerCase())
      .then((g) => ativo && setGeoUf(g))
      .catch(() => ativo && setErro('Falha ao carregar o mapa'));
    return () => {
      ativo = false;
    };
  }, [filtro.uf]);

  // A gaveta do parceiro é a da Esteira: precisa da estrutura (etapas, campos) da Starlink.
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

  const mudar = useCallback((p: Partial<FiltroMapa>) => setFiltro((f) => ({ ...f, ...p })), []);
  const abrir = (m: MarcadorMapa) => podeAbrirCartao && setAberto(resumoParaAbrir(m.id, m.nome));

  const todos = dados?.marcadores ?? [];
  // O mapa mostra o filtro sem a microrregião (para ela continuar no contexto, em destaque);
  // a lista e os indicadores, com ela.
  const doMapa = useMemo(() => filtrarMarcadores(todos, { ...filtro, microrregiao: undefined }), [todos, filtro]);
  const daLista = useMemo(() => filtrarMarcadores(todos, filtro), [todos, filtro]);
  const calor = useMemo(() => agruparPorRegiao(doMapa), [doMapa]);
  const responsaveis = useMemo(
    () => [...new Set(todos.map((m) => m.responsavel).filter((r): r is string => !!r))].sort((a, b) => a.localeCompare(b)),
    [todos],
  );
  const microrregioes = useMemo(
    () => (filtro.uf && visaoGeral ? visaoGeral.regioes.filter((r) => r.uf === filtro.uf).map((r) => r.n).sort((a, b) => a.localeCompare(b)) : []),
    [filtro.uf, visaoGeral],
  );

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

  const geo = filtro.uf ? geoUf : visaoGeral;
  const pronto = dados && geo && (!filtro.uf || geoUf?.uf === filtro.uf);
  const temFiltro = Object.values(filtro).some((v) => v !== undefined && v !== '' && v !== false);

  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[230px_minmax(0,1fr)] 2xl:grid-cols-[240px_minmax(0,1.35fr)_minmax(300px,0.95fr)]">
      {/* Filtros */}
      <Cartao
        titulo="Filtros"
        acao={
          temFiltro ? (
            <button type="button" className="text-xs font-medium text-blue-600 hover:underline dark:text-blue-400" onClick={() => setFiltro({})}>
              limpar
            </button>
          ) : undefined
        }
      >
        <div className="flex flex-col gap-3">
          <Campo rotulo="Estado">
            <Select value={filtro.uf ?? ''} onChange={(e) => mudar({ uf: e.target.value || undefined, microrregiao: undefined })}>
              <option value="">Todos (PA, TO, MA, GO)</option>
              {UFS_DO_MAPA.map((uf) => (
                <option key={uf} value={uf}>
                  {NOME_UF[uf]}
                </option>
              ))}
            </Select>
          </Campo>
          <Campo rotulo="Microrregião">
            <Select value={filtro.microrregiao ?? ''} disabled={!filtro.uf} onChange={(e) => mudar({ microrregiao: e.target.value || undefined })}>
              <option value="">{filtro.uf ? 'Todas' : 'Escolha um estado'}</option>
              {microrregioes.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </Select>
          </Campo>
          <Campo rotulo="Etapa">
            <Select value={filtro.grupo ?? ''} onChange={(e) => mudar({ grupo: e.target.value || undefined })}>
              <option value="">Todas</option>
              {GRUPOS_DO_MAPA.map((g) => (
                <option key={g.chave} value={g.chave}>
                  {g.rotulo}
                </option>
              ))}
            </Select>
          </Campo>
          <Campo rotulo="Responsável">
            <Select value={filtro.responsavel ?? ''} onChange={(e) => mudar({ responsavel: e.target.value || undefined })}>
              <option value="">Todos</option>
              {responsaveis.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </Select>
          </Campo>
          <Campo rotulo="Segmento">
            <Select value={filtro.segmento ?? ''} onChange={(e) => mudar({ segmento: e.target.value || undefined })}>
              <option value="">Todos</option>
              {SEGMENTOS_DO_MAPA.map(([v, r]) => (
                <option key={v} value={v}>
                  {r}
                </option>
              ))}
            </Select>
          </Campo>
          <Campo rotulo="Origem">
            <Select value={filtro.origem ?? ''} onChange={(e) => mudar({ origem: e.target.value || undefined })}>
              <option value="">Todas</option>
              {ORIGENS_DO_MAPA.map(([v, r]) => (
                <option key={v} value={v}>
                  {r}
                </option>
              ))}
            </Select>
          </Campo>
          <Campo rotulo="Potencial (vendas/mês)">
            <Select value={filtro.potencial ?? ''} onChange={(e) => mudar({ potencial: e.target.value || undefined })}>
              <option value="">Todos</option>
              {POTENCIAIS_DO_MAPA.map(([v, r]) => (
                <option key={v} value={v}>
                  {r}
                </option>
              ))}
            </Select>
          </Campo>
          <Campo rotulo="Pendência (VSM)">
            <Select
              value={filtro.pendencia ?? ''}
              onChange={(e) => mudar({ pendencia: (e.target.value || undefined) as PendenciaVsm | undefined })}
            >
              <option value="">Todas</option>
              {PENDENCIAS_DO_MAPA.map(([v, r]) => (
                <option key={v} value={v}>
                  {r}
                </option>
              ))}
            </Select>
          </Campo>
          <Campo rotulo="Situação do cadastro">
            <Select value={filtro.situacaoCadastro ?? ''} onChange={(e) => mudar({ situacaoCadastro: e.target.value || undefined })}>
              <option value="">Todas</option>
              {SITUACOES_CADASTRO_DO_MAPA.map(([v, r]) => (
                <option key={v} value={v}>
                  {r}
                </option>
              ))}
            </Select>
          </Campo>
          <Campo rotulo="Já fez venda?">
            <Select value={filtro.vendeu ?? ''} onChange={(e) => mudar({ vendeu: (e.target.value || undefined) as FiltroMapa['vendeu'] })}>
              <option value="">Todos</option>
              <option value="sim">Sim</option>
              <option value="nao">Não</option>
            </Select>
          </Campo>
          <div className="flex flex-col gap-1.5 border-t border-slate-100 pt-3 text-sm text-slate-700 dark:border-slate-800 dark:text-slate-300">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={!!filtro.soProntos} onChange={(e) => mudar({ soProntos: e.target.checked || undefined })} />
              Só pronto p/ venda
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={!!filtro.soPotenciais} onChange={(e) => mudar({ soPotenciais: e.target.checked || undefined })} />
              Só potenciais
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={!!filtro.soTelecom} onChange={(e) => mudar({ soTelecom: e.target.checked || undefined })} />
              Internet / Telecom
            </label>
          </div>
        </div>
      </Cartao>

      {/* Mapa */}
      <Cartao
        titulo="Mapa de prospecção"
        subtitulo={
          filtro.microrregiao
            ? `Microrregião: ${filtro.microrregiao} · ${filtro.uf}`
            : filtro.uf
              ? `${NOME_UF[filtro.uf]} por microrregião · clique numa região para filtrar`
              : 'Concentração de parceiros por microrregião · bolinhas = parceiros por etapa'
        }
      >
        {!pronto ? (
          <SkeletonBloco className="h-[700px]" />
        ) : (
          <Desenho
            chave={filtro.uf ?? 'geral'}
            geo={geo}
            regioes={calor.regioes}
            maxGeral={calor.max}
            marcadores={doMapa}
            selecao={filtro.microrregiao && filtro.uf ? `${filtro.uf}|${filtro.microrregiao}` : null}
            aoDica={setDica}
            aoClicarRegiao={(uf, mr) =>
              mudar(filtro.uf === uf && filtro.microrregiao === mr ? { microrregiao: undefined } : { uf, microrregiao: mr })
            }
            aoClicarParceiro={abrir}
          />
        )}
        <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400">
          <span>Menos parceiros</span>
          {CALOR.slice(1).map((c) => (
            <i key={c} className="inline-block h-2.5 w-6 rounded-sm" style={{ background: c }} aria-hidden />
          ))}
          <span>Mais parceiros</span>
          {filtro.uf && <span className="text-slate-400">· escala relativa ao estado</span>}
        </div>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
          {GRUPOS_DO_MAPA.map((g) => (
            <span key={g.chave} className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-full ring-1 ring-white dark:ring-slate-900" style={{ background: g.cor }} aria-hidden />
              {g.rotulo}
            </span>
          ))}
        </div>
      </Cartao>

      {/* Indicadores por estado */}
      <div className="lg:col-span-2 2xl:col-span-1">
        <Indicadores
          marcadores={doMapa}
          semLocalizacao={dados?.semLocalizacao ?? 0}
          ufAtivo={filtro.uf}
          aoEscolherUf={(uf) => mudar({ uf: filtro.uf === uf ? undefined : uf, microrregiao: undefined })}
          origemAtiva={filtro.origem}
          aoEscolherFormularios={(uf) =>
            mudar(
              filtro.uf === uf && filtro.origem === 'FORMULARIO'
                ? { uf: undefined, origem: undefined, microrregiao: undefined }
                : { uf, origem: 'FORMULARIO', microrregiao: undefined },
            )
          }
        />
      </div>

      {/* Lista */}
      <div className="lg:col-span-2 2xl:col-span-3">
        <Cartao
          titulo={`Parceiros (${daLista.length})`}
          acao={
            <Input
              type="search"
              placeholder="Buscar nome, cidade, responsável…"
              value={filtro.busca ?? ''}
              onChange={(e) => mudar({ busca: e.target.value || undefined })}
              className="w-72 max-w-full"
            />
          }
        >
          <ListaDeParceiros itens={daLista} podeAbrir={podeAbrirCartao} aoAbrir={abrir} />
        </Cartao>
      </div>

      {dica && (
        <div
          role="tooltip"
          className="pointer-events-none fixed z-50 max-w-xs rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg dark:border-slate-700 dark:bg-slate-800"
          style={{ left: dica.x + 14, top: dica.y + 14 }}
        >
          <strong className="block text-slate-900 dark:text-slate-100">{dica.titulo}</strong>
          {dica.linhas.map((l) => (
            <span key={l} className="block text-slate-600 dark:text-slate-300">
              {l}
            </span>
          ))}
        </div>
      )}

      {estrutura && (
        <DetalheVinculo
          vinculo={aberto}
          operacao="STARLINK"
          estrutura={estrutura}
          aoFechar={() => setAberto(null)}
          aoMudar={() => setTentativa((t) => t + 1)}
        />
      )}
    </div>
  );
}

function Cartao({ titulo, subtitulo, acao, children }: { titulo: string; subtitulo?: string; acao?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-slate-100 px-4 py-3 dark:border-slate-800">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold text-slate-900 dark:text-slate-100">{titulo}</h2>
          {subtitulo && <p className="text-xs text-slate-500 dark:text-slate-400">{subtitulo}</p>}
        </div>
        {acao}
      </header>
      <div className="p-4">{children}</div>
    </section>
  );
}

function Campo({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">{rotulo}</span>
      {children}
    </label>
  );
}

const METRICAS: ReadonlyArray<{ chave: string; rotulo: string; titulo: string; vale: (m: MarcadorMapa) => boolean }> = [
  { chave: 'parceiros', rotulo: 'Parceiros', titulo: 'Total de parceiros no mapa', vale: () => true },
  {
    chave: 'contatados',
    rotulo: 'Contatados',
    titulo: 'Parceiros já contatados',
    vale: (m) => m.etapa !== 'SL_AGUARDANDO' && m.etapa !== 'SL_NURTURE' && m.etapa !== 'SL_DESCARTADO',
  },
  { chave: 'prontos', rotulo: 'Pronto p/ venda', titulo: 'Parceiros prontos para venda', vale: (m) => m.etapa === 'SL_PRONTO_VENDA' },
  { chave: 'pendencias', rotulo: 'Pendências', titulo: 'Com pendência (MEI/CNAE)', vale: (m) => m.etapa === 'SL_MEI' || m.etapa === 'SL_ALT_CNAE' },
];

function Indicadores({
  marcadores,
  semLocalizacao,
  ufAtivo,
  aoEscolherUf,
  origemAtiva,
  aoEscolherFormularios,
}: {
  marcadores: readonly MarcadorMapa[];
  semLocalizacao: number;
  ufAtivo: string | undefined;
  aoEscolherUf: (uf: string) => void;
  origemAtiva: string | undefined;
  aoEscolherFormularios: (uf: string) => void;
}) {
  const formularios = formulariosPorEstado(marcadores);
  const doVsm = marcadores.filter((m) => m.origem === 'VSM').length;
  const [chave, setChave] = useState('parceiros');
  const metrica = METRICAS.find((m) => m.chave === chave) ?? METRICAS[0]!;
  const base = marcadores.length;
  const valem = marcadores.filter(metrica.vale);
  const total = valem.length;
  const porUf = UFS_DO_MAPA.map((uf) => ({ uf, valor: valem.filter((m) => m.uf === uf).length, base: marcadores.filter((m) => m.uf === uf).length }));
  const maxUf = Math.max(1, ...porUf.map((u) => u.valor));
  const pct = (v: number, b: number) => (b ? `${((v / b) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%` : '0%');
  return (
    <Cartao titulo="Apuração da prospecção" subtitulo="Com os filtros atuais">
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4" role="group" aria-label="Métrica">
          {METRICAS.map((m) => (
            <button
              key={m.chave}
              type="button"
              aria-pressed={m.chave === chave}
              onClick={() => setChave(m.chave)}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                m.chave === chave
                  ? 'bg-[#0a2540] text-white dark:bg-blue-500'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
              }`}
            >
              {m.rotulo}
            </button>
          ))}
        </div>
        <div className="rounded-xl bg-slate-50 p-4 dark:bg-slate-800/60">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">{metrica.titulo}</p>
          <p className="text-5xl font-extrabold leading-tight tabular-nums text-slate-900 dark:text-slate-50">{total}</p>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            {chave === 'parceiros' ? (
              <>
                <strong className="tabular-nums">{doVsm}</strong> VSM + <strong className="tabular-nums">{base - doVsm}</strong> de outras origens
              </>
            ) : (
              <>
                <strong>{pct(total, base)}</strong> dos {base} parceiros da seleção
              </>
            )}
          </p>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
            <div className="h-full rounded-full bg-[#0a2540] dark:bg-blue-400" style={{ width: chave === 'parceiros' ? '100%' : pct(total, base).replace(',', '.') }} />
          </div>
        </div>
        <div>
          <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">Por estado</p>
          <div className="grid grid-cols-2 gap-2">
            {porUf.map((u) => {
              const ativo = ufAtivo === u.uf;
              return (
                <button
                  key={u.uf}
                  type="button"
                  aria-pressed={ativo}
                  title={`Filtrar ${NOME_UF[u.uf]}`}
                  onClick={() => aoEscolherUf(u.uf)}
                  className={`rounded-lg border p-3 text-left transition ${
                    ativo
                      ? 'border-blue-500 ring-1 ring-blue-500 dark:border-blue-400'
                      : 'border-slate-200 hover:border-slate-400 dark:border-slate-700 dark:hover:border-slate-500'
                  }`}
                >
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="text-base font-extrabold tracking-wide text-slate-900 dark:text-slate-100">{u.uf}</span>
                    <span className="text-xl font-bold tabular-nums text-slate-900 dark:text-slate-100">{u.valor}</span>
                  </span>
                  <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <span className="block h-full rounded-full bg-[#2f6fd0]" style={{ width: `${(u.valor / maxUf) * 100}%` }} />
                  </span>
                  <span className="mt-1.5 flex justify-between font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    <span>{chave === 'parceiros' ? `${pct(u.valor, total)} do total` : `${u.valor} / ${u.base}`}</span>
                    <span className="font-semibold text-[#2f6fd0] dark:text-blue-400">{chave === 'parceiros' ? pct(u.valor, total) : pct(u.valor, u.base)}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
        <div className="rounded-xl border-l-4 border-[#e8811f] bg-slate-50 p-4 dark:bg-slate-800/60">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">Total de parceiros de formulários</p>
          <p className="text-5xl font-extrabold leading-tight tabular-nums text-[#e8811f]">{formularios.total}</p>
          <p className="text-xs text-slate-600 dark:text-slate-400">captados pelo formulário de credenciamento</p>
        </div>
        <div>
          <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">Formulários por estado</p>
          {formularios.total === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">Nenhum parceiro de formulário nos filtros atuais.</p>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              {formularios.estados.map((u) => {
                const ativo = ufAtivo === u.uf && origemAtiva === 'FORMULARIO';
                const fatia = `${u.pct.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
                return (
                  <button
                    key={u.uf}
                    type="button"
                    aria-pressed={ativo}
                    title={`${NOME_UF[u.uf] ?? u.uf}: parceiros de formulário — clique para filtrar o mapa e a lista`}
                    onClick={() => aoEscolherFormularios(u.uf)}
                    className={`rounded-lg border p-3 text-left transition ${
                      ativo
                        ? 'border-[#e8811f] ring-1 ring-[#e8811f]'
                        : 'border-slate-200 hover:border-slate-400 dark:border-slate-700 dark:hover:border-slate-500'
                    }`}
                  >
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="text-base font-extrabold tracking-wide text-slate-900 dark:text-slate-100">{u.uf}</span>
                      <span className="text-xl font-bold tabular-nums text-slate-900 dark:text-slate-100">{u.n}</span>
                    </span>
                    <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <span className="block h-full rounded-full bg-[#e8811f]" style={{ width: `${u.pct}%` }} />
                    </span>
                    <span className="mt-1.5 flex justify-between font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      <span>{fatia} do total</span>
                      <span className="font-semibold text-[#e8811f]">{fatia}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
        {semLocalizacao > 0 && (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
            <strong className="tabular-nums">{semLocalizacao}</strong> parceiro{semLocalizacao === 1 ? '' : 's'} da carteira fora do mapa: sem
            cidade, cidade não reconhecida ou fora de PA, TO, MA e GO.
          </p>
        )}
      </div>
    </Cartao>
  );
}

function ListaDeParceiros({ itens, podeAbrir, aoAbrir }: { itens: MarcadorMapa[]; podeAbrir: boolean; aoAbrir: (m: MarcadorMapa) => void }) {
  if (!itens.length) return <EmptyState titulo="Nenhum parceiro para os filtros atuais" descricao="Mude ou limpe os filtros para ver mais parceiros." />;
  const visiveis = itens.slice(0, LIMITE_DA_LISTA);
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-slate-200 text-left text-xs font-semibold uppercase tracking-wide text-slate-500 dark:border-slate-700">
            <th className="py-2 pr-3">Parceiro</th>
            <th className="py-2 pr-3">Cidade/UF</th>
            <th className="hidden py-2 pr-3 md:table-cell">Microrregião</th>
            <th className="py-2 pr-3">Etapa</th>
            <th className="py-2">Responsável</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {visiveis.map((m) => (
            <tr
              key={m.id}
              onClick={() => aoAbrir(m)}
              className={podeAbrir ? 'cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/60' : undefined}
            >
              <td className="py-2 pr-3 font-medium text-slate-900 dark:text-slate-100">
                {podeAbrir ? (
                  <button type="button" className="text-left hover:underline" onClick={(e) => (e.stopPropagation(), aoAbrir(m))}>
                    {m.nome}
                  </button>
                ) : (
                  m.nome
                )}
              </td>
              <td className="py-2 pr-3 text-slate-600 dark:text-slate-400">
                {m.cidade} · {m.uf}
              </td>
              <td className="hidden py-2 pr-3 text-slate-600 md:table-cell dark:text-slate-400">{m.microrregiao}</td>
              <td className="py-2 pr-3">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 px-2 py-0.5 text-xs text-slate-700 dark:border-slate-700 dark:text-slate-300">
                  <span className="inline-block h-2 w-2 rounded-full" style={{ background: corDaEtapa(m.etapa) }} aria-hidden />
                  {ROTULO_DA_ETAPA[m.etapa] ?? m.etapa}
                </span>
              </td>
              <td className="py-2 text-slate-600 dark:text-slate-400">{m.responsavel ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {itens.length > visiveis.length && (
        <p className="pt-3 text-xs text-slate-500">
          Mostrando {visiveis.length} de {itens.length}. Use a busca ou os filtros para achar os demais.
        </p>
      )}
    </div>
  );
}

function Desenho({
  chave,
  geo,
  regioes: totais,
  maxGeral,
  marcadores,
  selecao,
  aoDica,
  aoClicarRegiao,
  aoClicarParceiro,
}: {
  chave: string;
  geo: GeoVisaoGeral | GeoEstado;
  regioes: Record<string, RegiaoMapa>;
  maxGeral: number;
  marcadores: readonly MarcadorMapa[];
  /** `UF|microrregião` em destaque (as outras ficam apagadas). */
  selecao: string | null;
  aoDica: (d: Dica | null) => void;
  aoClicarRegiao: (uf: string, microrregiao: string) => void;
  aoClicarParceiro: (m: MarcadorMapa) => void;
}) {
  const inicial = useMemo<Caixa>(() => ({ x: 0, y: 0, w: geo.w, h: geo.h }), [geo]);
  const [caixa, setCaixa] = useState<Caixa>(inicial);
  useEffect(() => setCaixa(inicial), [inicial, chave]);
  const quadro = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const arrasto = useRef<{ x: number; y: number; caixa: Caixa; moveu: boolean } | null>(null);
  const { escuro } = useTema();

  const escala = () => {
    const r = svg.current?.getBoundingClientRect();
    return r && r.width ? Math.max(caixa.w / r.width, caixa.h / r.height) : 1;
  };

  const aoRolar = (e: WheelEvent<SVGSVGElement>) => {
    const r = svg.current?.getBoundingClientRect();
    if (!r) return;
    const fator = e.deltaY > 0 ? 1.15 : 1 / 1.15;
    const w = Math.min(inicial.w * 1.5, Math.max(inicial.w / 12, caixa.w * fator));
    const h = (w / caixa.w) * caixa.h;
    const px = caixa.x + ((e.clientX - r.left) / r.width) * caixa.w;
    const py = caixa.y + ((e.clientY - r.top) / r.height) * caixa.h;
    setCaixa({ x: px - ((px - caixa.x) * w) / caixa.w, y: py - ((py - caixa.y) * h) / caixa.h, w, h });
  };
  // `wheel` passivo do React não deixa cancelar a rolagem da página: registra direto.
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const parar = (e: globalThis.WheelEvent) => e.preventDefault();
    el.addEventListener('wheel', parar, { passive: false });
    return () => el.removeEventListener('wheel', parar);
  }, []);

  const aoApertar = (e: PointerEvent<SVGSVGElement>) => {
    arrasto.current = { x: e.clientX, y: e.clientY, caixa, moveu: false };
  };
  const aoMover = (e: PointerEvent<SVGSVGElement>) => {
    const a = arrasto.current;
    if (!a || !(e.buttons & 1)) return;
    const dx = e.clientX - a.x;
    const dy = e.clientY - a.y;
    if (!a.moveu && Math.hypot(dx, dy) < 4) return;
    if (!a.moveu) svg.current?.setPointerCapture(e.pointerId);
    a.moveu = true;
    aoDica(null);
    const k = escala();
    setCaixa({ ...a.caixa, x: a.caixa.x - dx * k, y: a.caixa.y - dy * k });
  };
  const aoSoltar = () => {
    // O clique que vem depois de um arrasto não conta (ver `cliqueValido`).
    setTimeout(() => (arrasto.current = null), 0);
  };
  const cliqueValido = () => !arrasto.current?.moveu;

  const telaCheia = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void quadro.current?.requestFullscreen?.();
  };

  const dicaDaRegiao = (e: { clientX: number; clientY: number }, uf: string, n: string) => {
    const r = totais[`${uf}|${n}`];
    aoDica({
      x: e.clientX,
      y: e.clientY,
      titulo: `${n} · ${uf}`,
      linhas: [`Parceiros: ${r?.total ?? 0}`, ...(r?.prontos ? [`Pronto p/ venda: ${r.prontos}`] : []), 'Clique para filtrar'],
    });
  };

  const estado = 'uf' in geo ? geo : null;
  // Bolinha e rótulo com tamanho fixo na tela em qualquer zoom (as medidas são na unidade do SVG).
  const largura = svg.current?.getBoundingClientRect().width || 900;
  const px = Math.max(caixa.w / largura, caixa.h / ALTURA_DO_MAPA);
  const max = estado ? estado.regioes.reduce((m, r) => Math.max(m, totais[`${estado.uf}|${r.n}`]?.total ?? 0), 0) : maxGeral;
  const regioes = estado ? estado.regioes.map((r) => ({ ...r, uf: estado.uf })) : (geo as GeoVisaoGeral).regioes;
  const corDoNivel = (nivel: number) => (nivel === 0 && escuro ? CALOR_ESCURO_ZERO : CALOR[nivel]);
  const fundo = escuro ? '#161e29' : '#ffffff';
  // Bolinhas da mesma cidade numeradas só entre as visíveis (o cacho não fica com buracos).
  const visiveis = useMemo(() => renumerarPorCidade(marcadores), [marcadores]);

  return (
    <div ref={quadro} className="relative overflow-hidden bg-white dark:bg-slate-900">
      <svg
        ref={svg}
        role="img"
        aria-label={estado ? `Mapa de ${estado.nome} por microrregião` : 'Mapa de PA, TO, MA e GO por microrregião'}
        viewBox={`${caixa.x} ${caixa.y} ${caixa.w} ${caixa.h}`}
        className="h-[700px] w-full cursor-grab touch-none select-none active:cursor-grabbing [:fullscreen_&]:h-full"
        onWheel={aoRolar}
        onPointerDown={aoApertar}
        onPointerMove={aoMover}
        onPointerUp={aoSoltar}
        onPointerLeave={() => aoDica(null)}
      >
        <g>
          {regioes.map((r) => {
            const chaveRegiao = `${r.uf}|${r.n}`;
            const marcada = selecao === chaveRegiao;
            return (
              <path
                key={chaveRegiao}
                d={r.d}
                fill={corDoNivel(nivelDeCalor(totais[chaveRegiao]?.total ?? 0, max))}
                stroke={marcada ? '#1f6feb' : fundo}
                strokeWidth={marcada ? 2.6 : estado ? 1.2 : 1}
                opacity={selecao && !marcada ? 0.45 : 1}
                vectorEffect="non-scaling-stroke"
                className="cursor-pointer transition-opacity hover:[stroke:#1f6feb] hover:[stroke-width:2]"
                onMouseMove={(e) => dicaDaRegiao(e, r.uf, r.n)}
                onMouseLeave={() => aoDica(null)}
                onClick={() => cliqueValido() && aoClicarRegiao(r.uf, r.n)}
              />
            );
          })}
          {estado &&
            estado.municipios.map((m) => (
              <path
                key={m.n}
                d={m.d}
                fill="none"
                stroke={escuro ? 'rgba(255,220,180,.22)' : 'rgba(120,70,20,.28)'}
                strokeWidth={0.6}
                vectorEffect="non-scaling-stroke"
                className="pointer-events-none"
              />
            ))}
          {!estado &&
            Object.entries((geo as GeoVisaoGeral).contornos).map(([uf, d]) => (
              <path
                key={uf}
                d={d}
                fill="none"
                stroke={escuro ? '#8fa6c4' : '#334155'}
                strokeWidth={3.2}
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
                className="pointer-events-none"
              />
            ))}
          {visiveis.map((m) => {
            const pos = posicaoDaBolinha(m, px, !!estado);
            if (!pos) return null;
            return (
              <circle
                key={m.id}
                cx={pos[0]}
                cy={pos[1]}
                r={2.9 * px}
                fill={corDaEtapa(m.etapa)}
                stroke={escuro ? '#0e141c' : '#fff'}
                strokeWidth={0.8}
                vectorEffect="non-scaling-stroke"
                className="cursor-pointer hover:[stroke:#0a2540] hover:[stroke-width:2.4]"
                onMouseMove={(e) =>
                  aoDica({
                    x: e.clientX,
                    y: e.clientY,
                    titulo: m.nome,
                    linhas: [`${m.cidade} · ${m.uf}`, ROTULO_DA_ETAPA[m.etapa] ?? m.etapa, ...(m.responsavel ? [`Responsável: ${m.responsavel}`] : [])],
                  })
                }
                onMouseLeave={() => aoDica(null)}
                onClick={(e) => {
                  e.stopPropagation();
                  if (cliqueValido()) aoClicarParceiro(m);
                }}
              />
            );
          })}
          {estado &&
            estado.regioes.map((r) => {
              const [lx, ly] = r.lx != null && r.ly != null ? [r.lx, r.ly] : centroideDoPath(r.d);
              const total = totais[`${estado.uf}|${r.n}`]?.total ?? 0;
              return (
                <text
                  key={r.n}
                  x={lx}
                  y={ly}
                  textAnchor="middle"
                  className="pointer-events-none font-bold"
                  fill={escuro ? '#f1f5f9' : '#1b1205'}
                  style={{ paintOrder: 'stroke', stroke: escuro ? 'rgba(14,20,28,.85)' : 'rgba(255,255,255,.9)', strokeWidth: 3 * px, fontSize: 12.5 * px }}
                >
                  {r.n}
                  <tspan x={lx} dy="1.15em" className="font-extrabold tabular-nums">
                    {total}
                  </tspan>
                </text>
              );
            })}
          {!estado &&
            Object.entries(
              (geo as GeoVisaoGeral).regioes.reduce<Record<string, [number, number, number]>>((acc, r) => {
                const a = (acc[r.uf] ??= [0, 0, 0]);
                a[0] += r.cx;
                a[1] += r.cy;
                a[2] += 1;
                return acc;
              }, {}),
            ).map(([uf, [sx, sy, n]]) => (
              <text
                key={uf}
                x={sx / n}
                y={sy / n}
                textAnchor="middle"
                className="pointer-events-none font-extrabold"
                fill={escuro ? '#dce6f3' : '#0f2238'}
                style={{ paintOrder: 'stroke', stroke: escuro ? '#0e141c' : '#fff', strokeWidth: 3 * px, fontSize: 13 * px, letterSpacing: '0.04em' }}
              >
                {uf}
              </text>
            ))}
        </g>
      </svg>
      <div className="absolute right-2 top-2 flex flex-col gap-1" role="group" aria-label="Controles do mapa">
        <BotaoMapa rotulo="Aproximar" onClick={() => setCaixa((c) => zoom(c, 1 / 1.4))}>
          +
        </BotaoMapa>
        <BotaoMapa rotulo="Afastar" onClick={() => setCaixa((c) => zoom(c, 1.4))}>
          −
        </BotaoMapa>
        <BotaoMapa rotulo="Voltar à visão inicial" onClick={() => setCaixa(inicial)}>
          ⌂
        </BotaoMapa>
        <BotaoMapa rotulo="Tela cheia" onClick={telaCheia}>
          ⛶
        </BotaoMapa>
      </div>
    </div>
  );
}

function BotaoMapa({ rotulo, onClick, children }: { rotulo: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      title={rotulo}
      aria-label={rotulo}
      onClick={onClick}
      className="flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 bg-white text-base text-slate-700 shadow-sm hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
    >
      {children}
    </button>
  );
}

/** Aproxima/afasta mantendo o centro da caixa. */
function zoom(c: Caixa, fator: number): Caixa {
  const w = c.w * fator;
  const h = c.h * fator;
  return { x: c.x + (c.w - w) / 2, y: c.y + (c.h - h) / 2, w, h };
}
