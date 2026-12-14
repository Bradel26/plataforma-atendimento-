// Divide a geometria do mapa do site de prospeccao Starlink (geo.json + state-outlines.json,
// repositorio marketingbradel-crypto/prospeccao-starlink) nos arquivos que a plataforma usa:
//   apps/web/public/geo/visao-geral.json  — microrregioes dos 4 estados + contornos
//   apps/web/public/geo/{pa,to,ma,go}.json — detalhe de cada estado (municipios + microrregioes)
//   apps/api/src/modules/campo/mapa/geo-indice.json — municipio -> microrregiao e centroides
// Uso: node scripts/geo/dividir-geo.mjs <geo.json> <state-outlines.json>
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [arqGeo, arqContornos] = process.argv.slice(2);
if (!arqGeo || !arqContornos) {
  console.error('Uso: node scripts/geo/dividir-geo.mjs <geo.json> <state-outlines.json>');
  process.exit(1);
}
const raiz = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const geo = JSON.parse(readFileSync(arqGeo, 'utf8'));
const contornos = JSON.parse(readFileSync(arqContornos, 'utf8'));

const norm = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');

/** Centroide pela area; varias partes (M...Z) ponderadas pela area de cada uma. */
function centroide(d) {
  let area = 0, sx = 0, sy = 0;
  const todos = [];
  for (const trecho of d.split(/[Mm]/)) {
    const nums = (trecho.match(/-?\d+(?:\.\d+)?/g) || []).map(Number);
    const pts = [];
    for (let i = 0; i + 1 < nums.length; i += 2) pts.push([nums[i], nums[i + 1]]);
    todos.push(...pts);
    let a = 0, cx = 0, cy = 0;
    for (let i = 0; i < pts.length; i++) {
      const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % pts.length];
      const cr = x0 * y1 - x1 * y0;
      a += cr; cx += (x0 + x1) * cr; cy += (y0 + y1) * cr;
    }
    area += a / 2; sx += cx / 6; sy += cy / 6;
  }
  const n = todos.length;
  if (!n) return [0, 0];
  if (Math.abs(area) < 1e-9) return [todos.reduce((s, p) => s + p[0], 0) / n, todos.reduce((s, p) => s + p[1], 0) / n];
  return [sx / area, sy / area];
}
const r2 = (x) => Math.round(x * 100) / 100;

const escrever = (rel, dados) => {
  const caminho = join(raiz, rel);
  mkdirSync(dirname(caminho), { recursive: true });
  writeFileSync(caminho, JSON.stringify(dados));
  console.log(`${rel}: ${Math.round(JSON.stringify(dados).length / 1024)} KB`);
};

const centroides = {};
const regioes = geo.overview.regions.map((r) => {
  const [cx, cy] = centroide(r.d).map(r2);
  centroides[`${r.uf}|${r.n}`] = [cx, cy];
  return { n: r.n, uf: r.uf, d: r.d, cx, cy };
});
escrever('apps/web/public/geo/visao-geral.json', { w: geo.overview.w, h: geo.overview.h, regioes, contornos });

for (const [uf, s] of Object.entries(geo.states)) {
  escrever(`apps/web/public/geo/${uf}.json`, {
    uf: s.uf,
    nome: s.nome,
    w: Number(s.w),
    h: Number(s.h),
    municipios: s.municipios,
    regioes: s.regioes ?? [],
  });
}

// Posicao do municipio. O geo.json so traz o centro do municipio no desenho DO ESTADO
// (muni_index.cx/cy); o mapa geral so tem microrregioes. Cada estado e uma copia
// escalada do mapa geral: ajusta escala+deslocamento por eixo (minimos quadrados
// sobre os centroides das microrregioes) e corrige o resto pela propria microrregiao,
// para o ponto cair dentro dela.
const ajuste = (xs, ys) => {
  const n = xs.length, mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0;
  for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; }
  const a = sxy / sxx;
  return [a, my - a * mx];
};
const subpaths = (d) =>
  d.split(/[Mm]/).map((t) => (t.match(/-?\d+(?:\.\d+)?/g) || []).map(Number)).filter((n) => n.length >= 6)
    .map((n) => { const pts = []; for (let i = 0; i + 1 < n.length; i += 2) pts.push([n[i], n[i + 1]]); return pts; });
const dentro = (d, x, y) => {
  let in_ = false;
  for (const pts of subpaths(d))
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) in_ = !in_;
    }
  return in_;
};
const dGeral = Object.fromEntries(geo.overview.regions.map((r) => [`${r.uf}|${r.n}`, r.d]));
const transformacao = {};
const correcao = {};
for (const s of Object.values(geo.states)) {
  const pares = (s.regioes ?? []).filter((r) => centroides[`${s.uf}|${r.n}`]).map((r) => [centroide(r.d), centroides[`${s.uf}|${r.n}`], r.n]);
  const [ax, bx] = ajuste(pares.map((p) => p[0][0]), pares.map((p) => p[1][0]));
  const [ay, by] = ajuste(pares.map((p) => p[0][1]), pares.map((p) => p[1][1]));
  transformacao[s.uf] = (x, y) => [ax * x + bx, ay * y + by];
  for (const [st, ov, n] of pares) {
    const [tx, ty] = transformacao[s.uf](st[0], st[1]);
    correcao[`${s.uf}|${n}`] = [ov[0] - tx, ov[1] - ty];
  }
}
// Distancia do ponto ate a borda mais proxima do poligono.
const distBorda = (d, x, y) => {
  let m = Infinity;
  for (const pts of subpaths(d))
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [x1, y1] = pts[j], [x2, y2] = pts[i];
      const dx = x2 - x1, dy = y2 - y1, l = dx * dx + dy * dy;
      const t = l ? Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / l)) : 0;
      m = Math.min(m, Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy)));
    }
  return m;
};
const caixaDe = (d) => {
  const n = (d.match(/-?\d+(?:\.\d+)?/g) || []).map(Number);
  const xs = n.filter((_, i) => i % 2 === 0), ys = n.filter((_, i) => i % 2 === 1);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
};
/**
 * Ponto garantidamente DENTRO do poligono, o mais perto possivel de `alvo`, com folga
 * da borda (municipio em formato de "C", com ilhas, ou litoral simplificado). Se o
 * alvo ja esta dentro com folga, fica nele.
 */
function pontoDentro(d, alvo, folgaMin) {
  if (dentro(d, alvo[0], alvo[1]) && distBorda(d, alvo[0], alvo[1]) >= folgaMin) return alvo;
  const [x0, y0, x1, y1] = caixaDe(d);
  const passo = Math.max(x1 - x0, y1 - y0) / 60;
  let melhor = null;
  let maiorFolga = null;
  for (let x = x0 + passo / 2; x < x1; x += passo)
    for (let y = y0 + passo / 2; y < y1; y += passo) {
      if (!dentro(d, x, y)) continue;
      const folga = distBorda(d, x, y);
      if (!maiorFolga || folga > maiorFolga[0]) maiorFolga = [folga, x, y];
      if (folga < folgaMin) continue;
      const dist = Math.hypot(x - alvo[0], y - alvo[1]);
      if (!melhor || dist < melhor[0]) melhor = [dist, x, y];
    }
  const p = melhor ?? maiorFolga;
  return p ? [r2(p[1]), r2(p[2])] : alvo;
}

const dMunicipio = {};
for (const s of Object.values(geo.states)) for (const m of s.municipios) dMunicipio[`${s.uf}|${m.n}`] = m.d;
const municipios = {};
let ajustadosEstado = 0;
let ajustadosGeral = 0;
for (const v of Object.values(geo.muni_index)) {
  const chaveRg = `${v.uf}|${v.regiao}`;
  // 1) No desenho do estado: centro pela area do proprio municipio, garantido dentro dele.
  const dm = dMunicipio[`${v.uf}|${v.municipio}`];
  let estado = dm ? centroide(dm).map(r2) : [r2(v.cx), r2(v.cy)];
  if (dm) {
    const [bx0, by0, bx1, by1] = caixaDe(dm);
    const novo = pontoDentro(dm, estado, Math.min(bx1 - bx0, by1 - by0) * 0.08);
    if (novo !== estado) ajustadosEstado += 1;
    estado = novo;
  }
  // 2) No mapa geral: o mesmo ponto convertido (escala do estado + correcao da microrregiao),
  //    garantido dentro da microrregiao (o litoral do mapa geral e simplificado).
  const [tx, ty] = transformacao[v.uf](estado[0], estado[1]);
  const [dx, dy] = correcao[chaveRg] ?? [0, 0];
  let geral = [r2(tx + dx), r2(ty + dy)];
  if (dGeral[chaveRg]) {
    const novo = pontoDentro(dGeral[chaveRg], geral, 2);
    if (novo !== geral) {
      ajustadosGeral += 1;
      console.log(`  mapa geral: ${v.uf}|${v.municipio} movido ${Math.round(Math.hypot(novo[0] - geral[0], novo[1] - geral[1]))} unidades para dentro de ${v.regiao}`);
    }
    geral = novo;
  }
  municipios[`${v.uf}|${norm(v.municipio)}`] = { municipio: v.municipio, regiao: v.regiao, geral, estado };
}
console.log(`${ajustadosEstado} municipios com o centro fora do proprio desenho (usado ponto interno); ${ajustadosGeral} ajustados no mapa geral`);
escrever('apps/api/src/modules/campo/mapa/geo-indice.json', { municipios, centroides });
console.log(`${Object.keys(municipios).length} municipios, ${Object.keys(centroides).length} microrregioes`);
