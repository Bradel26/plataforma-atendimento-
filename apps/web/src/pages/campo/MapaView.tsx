import { useEffect, useMemo, useRef, useState, type PointerEvent, type WheelEvent } from 'react';
import { Alerta, Button, EmptyState } from '../../components/ui';
import { Segmentado } from '../../components/ui/Pagina';
import { SkeletonBloco } from '../../components/ui/Skeleton';
import { ApiError, api } from '../../lib/api';
import type { EstruturaEsteira, VinculoResumo } from '../../lib/esteiraTypes';
import { ESTADO } from '../../lib/viz';
import { DetalheVinculo } from '../esteira/DetalheVinculo';
import {
  GRUPOS_DO_MAPA,
  ROTULO_DA_ETAPA,
  UFS_DO_MAPA,
  centroideDoPath,
  corDaEtapa,
  etapasDosGrupos,
  nivelDeCalor,
  resumoParaAbrir,
  type GeoEstado,
  type GeoVisaoGeral,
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

/** Opacidade do calor por nível (0 = sem parceiro). */
const OPACIDADE = [0, 0.14, 0.26, 0.38, 0.52, 0.68, 0.85];
type Dica = { x: number; y: number; titulo: string; linhas: string[] };
type Caixa = { x: number; y: number; w: number; h: number };
type Selecao = { uf: string; microrregiao: string };

/**
 * Mapa do Campo Starlink (PA, TO, MA, GO): microrregiões coloridas pela
 * quantidade de parceiros Starlink da carteira e, na visão geral, uma bolinha
 * por parceiro na cor da etapa. Com um estado escolhido, mostra o estado com o
 * nome e o total de cada microrregião. Clicar na microrregião lista os
 * parceiros dela embaixo; quem tem a Esteira abre o cartão do parceiro.
 */
export function MapaView({ podeAbrirCartao }: { podeAbrirCartao: boolean }) {
  const [uf, setUf] = useState<string>('');
  const [grupos, setGrupos] = useState<string[]>([]);
  const [selecao, setSelecao] = useState<Selecao | null>(null);
  const [dados, setDados] = useState<RespostaMapa | null>(null);
  const [geo, setGeo] = useState<GeoVisaoGeral | GeoEstado | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [tentativa, setTentativa] = useState(0);
  const [aberto, setAberto] = useState<VinculoResumo | null>(null);
  const [estrutura, setEstrutura] = useState<EstruturaEsteira | null>(null);
  const [dica, setDica] = useState<Dica | null>(null);

  const caminho = useMemo(() => {
    const q = new URLSearchParams();
    if (uf) q.set('ufs', uf);
    const etapas = etapasDosGrupos(grupos);
    if (etapas.length) q.set('etapas', etapas.join(','));
    return `/campo/mapa?${q.toString()}`;
  }, [uf, grupos]);

  useEffect(() => {
    let ativo = true;
    setErro(null);
    setDados(null);
    Promise.all([api.get<RespostaMapa>(caminho), uf ? geometria<GeoEstado>(uf.toLowerCase()) : geometria<GeoVisaoGeral>('visao-geral')])
      .then(([d, g]) => {
        if (!ativo) return;
        setDados(d);
        setGeo(g);
      })
      .catch((e) => ativo && setErro(e instanceof ApiError ? e.message : 'Falha ao carregar o mapa'));
    return () => {
      ativo = false;
    };
  }, [caminho, uf, tentativa]);

  // A gaveta do parceiro é a da Esteira: precisa da estrutura (etapas, campos) da Starlink.
  useEffect(() => {
    if (!aberto || estrutura) return;
    api
      .get<EstruturaEsteira>('/esteiras/starlink/estrutura')
      .then(setEstrutura)
      .catch(() => setErro('Não foi possível abrir o parceiro'));
  }, [aberto, estrutura]);

  const mudarUf = (novo: string) => {
    setUf(novo);
    setSelecao(null);
  };
  const alternarGrupo = (chave: string) =>
    setGrupos((atual) => (atual.includes(chave) ? atual.filter((g) => g !== chave) : [...atual, chave]));

  const daSelecao = useMemo(
    () =>
      selecao && dados
        ? dados.marcadores
            .filter((m) => m.uf === selecao.uf && m.microrregiao === selecao.microrregiao)
            .sort((a, b) => a.cidade.localeCompare(b.cidade) || a.nome.localeCompare(b.nome))
        : [],
    [selecao, dados],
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

  const carregado = dados && geo && ('uf' in geo ? geo.uf === uf : !uf);
  const totalNoMapa = dados ? Object.values(dados.regioes).reduce((s, r) => s + r.total, 0) : 0;

  return (
    <div className="flex flex-col gap-4">
      <section className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="text-[12.5px] font-semibold text-slate-500">Estado:</span>
            <Segmentado
              rotulo="Estado do mapa"
              opcoes={[{ valor: '', rotulo: 'Todos' }, ...UFS_DO_MAPA.map((u) => ({ valor: u, rotulo: u }))]}
              valor={uf}
              aoMudar={mudarUf}
            />
          </div>
          {dados && (
            <p className="text-sm text-slate-600 dark:text-slate-400">
              <strong className="tabular-nums">{totalNoMapa}</strong> parceiro{totalNoMapa === 1 ? '' : 's'} no mapa
              {dados.semLocalizacao > 0 && (
                <>
                  {' · '}
                  <span className="tabular-nums">{dados.semLocalizacao}</span> sem localização (sem cidade ou fora de PA, TO, MA e GO)
                </>
              )}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filtrar por etapa">
          {GRUPOS_DO_MAPA.map((g) => {
            const ativo = grupos.includes(g.chave);
            return (
              <button
                key={g.chave}
                type="button"
                aria-pressed={ativo}
                onClick={() => alternarGrupo(g.chave)}
                className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition ${
                  ativo
                    ? 'border-slate-700 bg-slate-800 text-white dark:border-slate-300 dark:bg-slate-200 dark:text-slate-900'
                    : 'border-slate-200 text-slate-600 hover:border-slate-400 dark:border-slate-700 dark:text-slate-300'
                }`}
              >
                <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: g.cor }} aria-hidden />
                {g.rotulo}
              </button>
            );
          })}
          {grupos.length > 0 && (
            <Button variante="neutro" tamanho="sm" onClick={() => setGrupos([])}>
              Todas as etapas
            </Button>
          )}
        </div>

        {!carregado ? (
          <SkeletonBloco className="h-[620px]" />
        ) : (
          <Desenho
            chave={uf || 'geral'}
            geo={geo}
            dados={dados}
            selecao={selecao}
            aoDica={setDica}
            aoClicarRegiao={(u, mr) =>
              setSelecao((s) => (s && s.uf === u && s.microrregiao === mr ? null : { uf: u, microrregiao: mr }))
            }
            aoClicarParceiro={(id, nome) => podeAbrirCartao && setAberto(resumoParaAbrir(id, nome))}
          />
        )}

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-6 rounded-sm" style={{ background: `linear-gradient(90deg, transparent, ${ESTADO.grave})` }} aria-hidden />
            mais parceiros na microrregião
          </span>
          <span className="ml-auto">Role para aproximar, arraste para mover, clique na microrregião para ver os parceiros dela.</span>
        </div>
      </section>

      {selecao && (
        <section className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {selecao.microrregiao} · {selecao.uf}{' '}
              <span className="font-normal tabular-nums text-slate-500">({daSelecao.length})</span>
            </h2>
            <Button variante="neutro" tamanho="sm" onClick={() => setSelecao(null)}>
              Fechar
            </Button>
          </div>
          {daSelecao.length === 0 ? (
            <EmptyState titulo="Nenhum parceiro nesta microrregião" descricao="Com os filtros atuais, ninguém da sua carteira está aqui." />
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {daSelecao.map((m) => {
                const conteudo = (
                  <>
                    <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: corDaEtapa(m.etapa) }} aria-hidden />
                    <span className="min-w-0 flex-1 truncate font-medium text-slate-900 dark:text-slate-100">{m.nome}</span>
                    <span className="hidden w-48 truncate text-slate-500 sm:block">{m.cidade}</span>
                    <span className="w-40 truncate text-right text-slate-600 dark:text-slate-400">{ROTULO_DA_ETAPA[m.etapa] ?? m.etapa}</span>
                  </>
                );
                return (
                  <li key={m.id}>
                    {podeAbrirCartao ? (
                      <button
                        type="button"
                        onClick={() => setAberto(resumoParaAbrir(m.id, m.nome))}
                        className="flex w-full items-center gap-3 px-1 py-2 text-left text-sm hover:bg-slate-50 dark:hover:bg-slate-800/60"
                      >
                        {conteudo}
                      </button>
                    ) : (
                      <div className="flex items-center gap-3 px-1 py-2 text-sm">{conteudo}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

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

function Desenho({
  chave,
  geo,
  dados,
  selecao,
  aoDica,
  aoClicarRegiao,
  aoClicarParceiro,
}: {
  chave: string;
  geo: GeoVisaoGeral | GeoEstado;
  dados: RespostaMapa;
  selecao: Selecao | null;
  aoDica: (d: Dica | null) => void;
  aoClicarRegiao: (uf: string, microrregiao: string) => void;
  aoClicarParceiro: (id: string, nome: string) => void;
}) {
  const inicial = useMemo<Caixa>(() => ({ x: 0, y: 0, w: geo.w, h: geo.h }), [geo]);
  const [caixa, setCaixa] = useState<Caixa>(inicial);
  useEffect(() => setCaixa(inicial), [inicial, chave]);
  const svg = useRef<SVGSVGElement>(null);
  const arrasto = useRef<{ x: number; y: number; caixa: Caixa; moveu: boolean } | null>(null);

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

  const dicaDaRegiao = (e: { clientX: number; clientY: number }, uf: string, n: string) => {
    const r = dados.regioes[`${uf}|${n}`];
    aoDica({
      x: e.clientX,
      y: e.clientY,
      titulo: `${n} · ${uf}`,
      linhas: [`Parceiros: ${r?.total ?? 0}`, ...(r?.prontos ? [`Pronto p/ venda: ${r.prontos}`] : []), 'Clique para ver os parceiros'],
    });
  };

  const estado = 'uf' in geo ? geo : null;
  // Bolinha com ~5 px na tela em qualquer zoom (o raio é na unidade do SVG).
  const largura = svg.current?.getBoundingClientRect().width || 900;
  const raio = Math.max(caixa.w / largura, caixa.h / 620) * 5;
  const maxDoEstado = estado
    ? estado.regioes.reduce((m, r) => Math.max(m, dados.regioes[`${estado.uf}|${r.n}`]?.total ?? 0), 0)
    : dados.max;
  const regioes = estado ? estado.regioes.map((r) => ({ ...r, uf: estado.uf })) : (geo as GeoVisaoGeral).regioes;

  return (
    <div className="relative overflow-hidden rounded-lg border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950">
      <svg
        ref={svg}
        role="img"
        aria-label={estado ? `Mapa de ${estado.nome} por microrregião` : 'Mapa de PA, TO, MA e GO por microrregião'}
        viewBox={`${caixa.x} ${caixa.y} ${caixa.w} ${caixa.h}`}
        className="h-[620px] w-full text-slate-900 dark:text-white cursor-grab touch-none select-none active:cursor-grabbing"
        onWheel={aoRolar}
        onPointerDown={aoApertar}
        onPointerMove={aoMover}
        onPointerUp={aoSoltar}
        onPointerLeave={() => aoDica(null)}
      >
        <g>
          {regioes.map((r) => {
            const total = dados.regioes[`${r.uf}|${r.n}`]?.total ?? 0;
            const marcada = selecao?.uf === r.uf && selecao.microrregiao === r.n;
            return (
              <path
                key={`${r.uf}|${r.n}`}
                d={r.d}
                fill={ESTADO.grave}
                fillOpacity={OPACIDADE[nivelDeCalor(total, maxDoEstado)]}
                className="cursor-pointer stroke-slate-400 transition-[fill-opacity] hover:stroke-slate-800 dark:stroke-slate-600 dark:hover:stroke-slate-200"
                strokeWidth={marcada ? 2.5 : 0.6}
                style={marcada ? { stroke: 'currentColor' } : undefined}
                vectorEffect="non-scaling-stroke"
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
                className="pointer-events-none stroke-slate-300 dark:stroke-slate-700"
                strokeWidth={0.4}
                vectorEffect="non-scaling-stroke"
              />
            ))}
          {!estado &&
            Object.entries((geo as GeoVisaoGeral).contornos).map(([uf, d]) => (
              <path
                key={uf}
                d={d}
                fill="none"
                className="pointer-events-none stroke-slate-700 dark:stroke-slate-300"
                strokeWidth={1.4}
                vectorEffect="non-scaling-stroke"
              />
            ))}
          {estado &&
            estado.regioes.map((r) => {
              const [lx, ly] = r.lx != null && r.ly != null ? [r.lx, r.ly] : centroideDoPath(r.d);
              const total = dados.regioes[`${estado.uf}|${r.n}`]?.total ?? 0;
              return (
                <text
                  key={r.n}
                  x={lx}
                  y={ly}
                  textAnchor="middle"
                  className="pointer-events-none fill-slate-800 font-medium dark:fill-slate-100"
                  style={{ paintOrder: 'stroke', stroke: 'rgb(255 255 255 / 0.85)', strokeWidth: raio * 0.6, fontSize: raio * 2.3 }}
                >
                  {r.n}
                  <tspan x={lx} dy="1.1em" className="font-bold tabular-nums">
                    {total}
                  </tspan>
                </text>
              );
            })}
          {!estado &&
            dados.marcadores.map((m) => (
              <circle
                key={m.id}
                cx={m.x}
                cy={m.y}
                r={raio}
                fill={corDaEtapa(m.etapa)}
                stroke="white"
                strokeWidth={1}
                vectorEffect="non-scaling-stroke"
                className="cursor-pointer"
                onMouseMove={(e) =>
                  aoDica({ x: e.clientX, y: e.clientY, titulo: m.nome, linhas: [`${m.cidade} · ${m.uf}`, 'Clique para abrir'] })
                }
                onMouseLeave={() => aoDica(null)}
                onClick={(e) => {
                  e.stopPropagation();
                  if (cliqueValido()) aoClicarParceiro(m.id, m.nome);
                }}
              />
            ))}
        </g>
      </svg>
      <div className="absolute right-2 top-2 flex flex-col gap-1">
        <Button variante="neutro" tamanho="sm" aria-label="Aproximar" onClick={() => setCaixa((c) => zoom(c, 1 / 1.4))}>
          +
        </Button>
        <Button variante="neutro" tamanho="sm" aria-label="Afastar" onClick={() => setCaixa((c) => zoom(c, 1.4))}>
          −
        </Button>
        <Button variante="neutro" tamanho="sm" aria-label="Enquadrar o mapa" onClick={() => setCaixa(inicial)}>
          ⤢
        </Button>
      </div>
    </div>
  );
}

/** Aproxima/afasta mantendo o centro da caixa. */
function zoom(c: Caixa, fator: number): Caixa {
  const w = c.w * fator;
  const h = c.h * fator;
  return { x: c.x + (c.w - w) / 2, y: c.y + (c.h - h) / 2, w, h };
}
