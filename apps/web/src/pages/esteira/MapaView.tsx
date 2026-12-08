import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent, type WheelEvent } from 'react';
import { Alerta, Button } from '../../components/ui';
import { Segmentado } from '../../components/ui/Pagina';
import { SkeletonBloco } from '../../components/ui/Skeleton';
import { ApiError, api } from '../../lib/api';
import type { RespostaMapa, VinculoResumo } from '../../lib/esteiraTypes';
import { ESTADO } from '../../lib/viz';
import { DetalheVinculo } from './DetalheVinculo';
import { parametroDaOperacao, queryDosFiltros, type PropsDaVisao } from './estadoEsteira';
import {
  LEGENDA_DO_MAPA,
  UFS_DO_MAPA,
  centroideDoPath,
  cidadesDaMicrorregiao,
  corDaEtapa,
  nivelDeCalor,
  resumoParaAbrir,
  type GeoEstado,
  type GeoVisaoGeral,
} from './mapaEsteira';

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

/**
 * Mapa da esteira Starlink (PA, TO, MA, GO): microrregiões coloridas pela
 * quantidade de parceiros do escopo (filtros + carteira) e, na visão geral, uma
 * bolinha por parceiro na cor da etapa. Com um só desses estados no filtro de
 * UF, mostra o estado com o nome e o total de cada microrregião. Clicar na
 * microrregião abre a Lista com as cidades dela; na bolinha, o parceiro.
 */
export function MapaView({ operacao, estrutura, filtros, irPara }: PropsDaVisao) {
  const ufUnica = filtros.ufs?.length === 1 && (UFS_DO_MAPA as readonly string[]).includes(filtros.ufs[0]!) ? filtros.ufs[0]! : null;
  const [dados, setDados] = useState<RespostaMapa | null>(null);
  const [geo, setGeo] = useState<GeoVisaoGeral | GeoEstado | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [tentativa, setTentativa] = useState(0);
  const [aberto, setAberto] = useState<VinculoResumo | null>(null);
  const [dica, setDica] = useState<Dica | null>(null);
  const caminho = `/esteiras/${parametroDaOperacao(operacao)}/mapa?${queryDosFiltros(filtros).toString()}`;

  useEffect(() => {
    let ativo = true;
    setErro(null);
    setDados(null);
    Promise.all([
      api.get<RespostaMapa>(caminho),
      ufUnica ? geometria<GeoEstado>(ufUnica.toLowerCase()) : geometria<GeoVisaoGeral>('visao-geral'),
    ])
      .then(([d, g]) => {
        if (!ativo) return;
        setDados(d);
        setGeo(g);
      })
      .catch((e) => ativo && setErro(e instanceof ApiError ? e.message : 'Falha ao carregar o mapa'));
    return () => {
      ativo = false;
    };
  }, [caminho, ufUnica, tentativa]);

  const abrirMicrorregiao = useCallback(
    async (uf: string, microrregiao: string) => {
      try {
        const g = await geometria<GeoEstado>(uf.toLowerCase());
        irPara('lista', { ...filtros, ufs: [uf], cidades: cidadesDaMicrorregiao(g, microrregiao) });
      } catch {
        setErro('Falha ao carregar o mapa');
      }
    },
    [filtros, irPara],
  );

  const verEstado = (uf: string) => irPara('mapa', { ...filtros, ufs: uf ? [uf] : undefined, cidades: undefined });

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

  const carregado = dados && geo && ('uf' in geo ? geo.uf === ufUnica : !ufUnica);
  const totalNoMapa = dados ? Object.values(dados.regioes).reduce((s, r) => s + r.total, 0) : 0;

  return (
    <section className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="text-[12.5px] font-semibold text-slate-500">Estado:</span>
          <Segmentado
            rotulo="Estado do mapa"
            opcoes={[{ valor: '', rotulo: 'Todos' }, ...UFS_DO_MAPA.map((uf) => ({ valor: uf, rotulo: uf }))]}
            valor={ufUnica ?? ''}
            aoMudar={verEstado}
          />
        </div>
        {dados && (
          <p className="text-sm text-slate-600 dark:text-slate-400">
            <strong className="tabular-nums">{totalNoMapa}</strong> parceiro{totalNoMapa === 1 ? '' : 's'} no mapa
            {dados.semLocalizacao > 0 && (
              <>
                {' · '}
                <span className="tabular-nums">{dados.semLocalizacao}</span> sem localização no mapa (sem cidade ou fora de PA, TO, MA e GO)
              </>
            )}
          </p>
        )}
      </div>

      {!carregado ? (
        <SkeletonBloco className="h-[520px]" />
      ) : (
        <Desenho
          chave={ufUnica ?? 'geral'}
          geo={geo}
          dados={dados}
          aoDica={setDica}
          aoClicarRegiao={(uf, mr) => void abrirMicrorregiao(uf, mr)}
          aoClicarParceiro={(id, nome) => setAberto(resumoParaAbrir(id, nome))}
        />
      )}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
        {!ufUnica &&
          LEGENDA_DO_MAPA.map((l) => (
            <span key={l.rotulo} className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: l.cor }} aria-hidden />
              {l.rotulo}
            </span>
          ))}
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-6 rounded-sm" style={{ background: `linear-gradient(90deg, transparent, ${ESTADO.grave})` }} aria-hidden />
          mais parceiros na microrregião
        </span>
        <span className="ml-auto">Role para aproximar, arraste para mover, clique na microrregião para ver a lista.</span>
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

      <DetalheVinculo
        vinculo={aberto}
        operacao={operacao}
        estrutura={estrutura}
        aoFechar={() => setAberto(null)}
        aoMudar={() => setTentativa((t) => t + 1)}
      />
    </section>
  );
}

function Desenho({
  chave,
  geo,
  dados,
  aoDica,
  aoClicarRegiao,
  aoClicarParceiro,
}: {
  chave: string;
  geo: GeoVisaoGeral | GeoEstado;
  dados: RespostaMapa;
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
      linhas: [`Parceiros: ${r?.total ?? 0}`, ...(r?.prontos ? [`Pronto p/ venda: ${r.prontos}`] : []), 'Clique para ver a lista'],
    });
  };

  const estado = 'uf' in geo ? geo : null;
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
        className="h-[520px] w-full cursor-grab touch-none select-none active:cursor-grabbing"
        onWheel={aoRolar}
        onPointerDown={aoApertar}
        onPointerMove={aoMover}
        onPointerUp={aoSoltar}
        onPointerLeave={() => aoDica(null)}
      >
        <g>
          {regioes.map((r) => {
            const total = dados.regioes[`${r.uf}|${r.n}`]?.total ?? 0;
            return (
              <path
                key={`${r.uf}|${r.n}`}
                d={r.d}
                fill={ESTADO.grave}
                fillOpacity={OPACIDADE[nivelDeCalor(total, maxDoEstado)]}
                className="cursor-pointer stroke-slate-400 transition-[fill-opacity] hover:stroke-slate-800 dark:stroke-slate-600 dark:hover:stroke-slate-200"
                strokeWidth={0.6}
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
                  className="pointer-events-none fill-slate-800 text-[11px] font-medium dark:fill-slate-100"
                  style={{ paintOrder: 'stroke', stroke: 'rgb(255 255 255 / 0.85)', strokeWidth: 3 }}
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
                r={4.5}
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
