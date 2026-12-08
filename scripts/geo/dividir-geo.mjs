// Divide a geometria do mapa do site de prospeccao Starlink (geo.json + state-outlines.json,
// repositorio marketingbradel-crypto/prospeccao-starlink) nos arquivos que a plataforma usa:
//   apps/web/public/geo/visao-geral.json  — microrregioes dos 4 estados + contornos
//   apps/web/public/geo/{pa,to,ma,go}.json — detalhe de cada estado (municipios + microrregioes)
//   apps/api/src/modules/esteira/mapa/geo-indice.json — municipio -> microrregiao e centroides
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

/** Centroide poligonal dos pontos do path (mesmo calculo do site original). */
function centroide(d) {
  const nums = (d.match(/-?\d+(?:\.\d+)?/g) || []).map(Number);
  const pts = [];
  for (let i = 0; i + 1 < nums.length; i += 2) pts.push([nums[i], nums[i + 1]]);
  const n = pts.length;
  if (!n) return [0, 0];
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < n; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % n];
    const cr = x0 * y1 - x1 * y0;
    a += cr; cx += (x0 + x1) * cr; cy += (y0 + y1) * cr;
  }
  if (Math.abs(a) < 1e-9) return [pts.reduce((s, p) => s + p[0], 0) / n, pts.reduce((s, p) => s + p[1], 0) / n];
  a *= 0.5;
  return [cx / (6 * a), cy / (6 * a)];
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

const municipios = {};
for (const v of Object.values(geo.muni_index)) {
  municipios[`${v.uf}|${norm(v.municipio)}`] = { municipio: v.municipio, regiao: v.regiao };
}
escrever('apps/api/src/modules/esteira/mapa/geo-indice.json', { municipios, centroides });
console.log(`${Object.keys(municipios).length} municipios, ${Object.keys(centroides).length} microrregioes`);
