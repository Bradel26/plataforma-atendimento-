import type { GeoVisaoGeral } from './mapaCampo';
import type { Candidato } from './prospeccaoCampo';

const COR_NOVO = '#2f6fd0';
const COR_NA_BASE = '#16a34a';

/**
 * Mini-mapa dos resultados da busca (como no site de prospecção): cada achado vira
 * uma bolinha no município dele, azul se é novo e verde se já está na base. Achado
 * fora dos 4 estados do mapa não aparece (não inventa coordenada).
 */
export function MiniMapaResultados({ geo, resultados }: { geo: GeoVisaoGeral; resultados: Candidato[] }) {
  const porPonto = new Map<string, number>();
  const bolinhas = resultados.flatMap((c) => {
    if (!c.ponto) return [];
    const k = c.ponto.join(',');
    const i = porPonto.get(k) ?? 0;
    porPonto.set(k, i + 1);
    // Mesma cidade: espalha numa espiral pequena para não empilhar.
    const ang = i * 2.4;
    const raio = 4 * Math.sqrt(i);
    return [{ c, x: c.ponto[0] + raio * Math.cos(ang), y: c.ponto[1] + raio * Math.sin(ang) }];
  });
  const fora = resultados.length - bolinhas.length;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
        <span className="flex items-center gap-1">
          <i className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: COR_NOVO }} /> novo
        </span>
        <span className="flex items-center gap-1">
          <i className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: COR_NA_BASE }} /> já na base
        </span>
        {fora > 0 && <span>{fora} fora do mapa (sem município de PA, TO, MA ou GO)</span>}
      </div>
      {bolinhas.length === 0 ? (
        <p className="text-sm text-slate-500">Os resultados desta busca não têm município no mapa para plotar.</p>
      ) : (
        <svg role="img" aria-label="Mapa dos resultados da prospecção" viewBox={`0 0 ${geo.w} ${geo.h}`} className="h-[360px] w-full">
          {geo.regioes.map((r) => (
            <path key={`${r.uf}|${r.n}`} d={r.d} fill="#f1f3f6" stroke="#fff" strokeWidth={1} vectorEffect="non-scaling-stroke" />
          ))}
          {Object.entries(geo.contornos).map(([uf, d]) => (
            <path key={uf} d={d} fill="none" stroke="#334155" strokeWidth={2} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          ))}
          {bolinhas.map(({ c, x, y }, i) => (
            <circle key={`${c.nome}|${c.cnpj ?? c.fonte}|${i}`} cx={x} cy={y} r={5} fill={c.jaNaBase ? COR_NA_BASE : COR_NOVO} stroke="#fff" strokeWidth={1.2}>
              <title>{`${c.nome} · ${[c.cidade, c.uf].filter(Boolean).join('/')}${c.jaNaBase ? ' · já na base' : ''}`}</title>
            </circle>
          ))}
        </svg>
      )}
    </div>
  );
}
