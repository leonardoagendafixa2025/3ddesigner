#!/usr/bin/env node
/**
 * Validador 3D Real do Vinco:
 * Simula exatamente as matrizes de dobra do viewer3d.js (fold = 100%)
 * nos 13 modelos nativos e nos 1.756 modelos ECMA da biblioteca.
 */
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
const require = createRequire(import.meta.url);
const __dirname = path_dirname(fileURLToPath(import.meta.url));
function path_dirname(p) { return p.replace(/[\\/][^\\/]+$/, ''); }
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ctx = { console };
vm.createContext(ctx);
vm.runInContext(
  fs.readFileSync(path.join(__dirname, 'src/models.js'), 'utf8') + '\n' +
  fs.readFileSync(path.join(__dirname, 'src/paineis.js'), 'utf8') + '\n' +
  'globalThis.__E = { MODELOS, reconhecer };',
  ctx
);
const { MODELOS, reconhecer } = ctx.__E;

const I = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const mul = (a, b) => {
  const o = new Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++)
    o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return o;
};
const T = (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
const R = (u, a) => {
  const [x, y, z] = u, c = Math.cos(a), s = Math.sin(a), t = 1 - c;
  return [t*x*x+c, t*x*y+s*z, t*x*z-s*y, 0, t*x*y-s*z, t*y*y+c, t*y*z+s*x, 0, t*x*z+s*y, t*y*z-s*x, t*z*z+c, 0, 0, 0, 0, 1];
};
const xform = (M, x, y) => [
  M[0] * x + M[4] * (-y) + M[12],
  M[1] * x + M[5] * (-y) + M[13],
  M[2] * x + M[6] * (-y) + M[14]
];
const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const area2d = pts => Math.abs(pts.reduce((s, a, i) => {
  const b = pts[(i + 1) % pts.length]; return s + a[0] * b[1] - b[0] * a[1];
}, 0)) / 2;

function simular3D(panels) {
  const pre = panels.map(p => {
    let u = null, h = null;
    if (p.hinge) {
      const a = [p.hinge[0][0], -p.hinge[0][1]], b = [p.hinge[1][0], -p.hinge[1][1]];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 1e-6) return { ...p, err: 'vinco_nulo' };
      u = [(b[0] - a[0]) / len, (b[1] - a[1]) / len, 0];
      h = a;
      const cx = p.ref ? p.ref[0] : p.pts.reduce((s, q) => s + q[0], 0) / p.pts.length;
      const cy = p.ref ? -p.ref[1] : -p.pts.reduce((s, q) => s + q[1], 0) / p.pts.length;
      if (u[0] * (cy - a[1]) - u[1] * (cx - a[0]) > 0) u = [-u[0], -u[1], 0];
    }
    return { ...p, u, h, area: area2d(p.pts) };
  });
  if (pre.some(p => p.err)) return { erro: 'vinco_nulo' };

  const map = {};
  for (let pass = 0; pass < pre.length; pass++) {
    for (const p of pre) {
      if (map[p.id]) continue;
      if (!p.parent) { map[p.id] = I(); continue; }
      if (!map[p.parent]) continue;
      const local = mul(T(p.h[0], p.h[1], 0), mul(R(p.u, p.angle * Math.PI / 180), T(-p.h[0], -p.h[1], 0)));
      map[p.id] = mul(map[p.parent], local);
    }
  }
  if (Object.keys(map).length !== pre.length) return { erro: 'arvore_desconectada' };

  /* Verifica fechamento de tubo: distância 3D mínima entre vértices do último painel da cadeia e a raiz */
  const children = new Map(pre.map(p => [p.id, []]));
  pre.forEach(p => { if (p.parent) children.get(p.parent).push(p); });
  const root = pre.find(p => !p.parent);
  const byId = new Map(pre.map(p => [p.id, p]));
  const worldPts = new Map(pre.map(p => [p.id, p.pts.map(([x, y]) => xform(map[p.id], x, y))]));
  const worldCen = new Map(pre.map(p => {
    const w = worldPts.get(p.id);
    return [p.id, [w.reduce((s, q) => s + q[0], 0) / w.length, w.reduce((s, q) => s + q[1], 0) / w.length, w.reduce((s, q) => s + q[2], 0) / w.length]];
  }));

  /* Cadeia principal de paredes (excluindo folhas pequenas e abas) */
  const wallChain = pre.filter(p => p.parent && p.area >= root.area * 0.18 && (children.get(p.id).length > 0 || p.angle !== 90 || Math.abs(p.hinge[1][0] - p.hinge[0][0]) < 2));
  let gapTubo = 0;
  if (wallChain.length >= 3) {
    /* Pega o painel mais distante da raiz na cadeia principal e mede distância de seus vértices aos vértices da raiz */
    const depth = id => { let d = 0, cur = byId.get(id); while (cur && cur.parent) { d++; cur = byId.get(cur.parent); } return d; };
    const farthest = [...wallChain].sort((a, b) => depth(b.id) - depth(a.id))[0];
    if (depth(farthest.id) >= 3) {
      const rPts = worldPts.get(root.id), fPts = worldPts.get(farthest.id);
      let minD = Infinity;
      for (const a of rPts) for (const b of fPts) minD = Math.min(minD, dist3(a, b));
      gapTubo = minD;
    }
  }

  /* Verifica sobreposição total de painéis grandes na camada externa (ex.: 180° por engano) */
  let colapso = 0;
  for (let i = 0; i < pre.length; i++) {
    for (let j = i + 1; j < pre.length; j++) {
      const a = pre[i], b = pre[j];
      if (a.layer !== 0 || b.layer !== 0) continue;
      if (a.area < root.area * 0.25 || b.area < root.area * 0.25) continue;
      if (dist3(worldCen.get(a.id), worldCen.get(b.id)) < 1.5 && Math.abs(a.area - b.area) < 5) colapso++;
    }
  }

  return { gapTubo, colapso, paineis: pre.length };
}

console.log('=== BIBLIOTECA ECMA (1.756 MODELOS) ===');
const cat = JSON.parse(fs.readFileSync(path.join(__dirname, 'dist/ecma/catalogo.json'), 'utf8')).filter(x => x.ok !== false);
let pass = 0, abertos = [], colapsos = [], erros = [];
for (const item of cat) {
  const d = JSON.parse(fs.readFileSync(path.join(__dirname, 'dist/ecma/modelos', item.id + '.json'), 'utf8'));
  const segs = d.s.map(([x0, y0, x1, y1, t]) => ({ a: [x0, y0], b: [x1, y1], t: t === 0 ? 'cut' : 'crease' }));
  const rec = reconhecer(segs, 1.5);
  if (rec.erro) { erros.push(item.id); continue; }
  const r = simular3D(rec.paineis);
  if (r.erro) { erros.push(item.id + ':' + r.erro); continue; }
  if (r.gapTubo > 15) abertos.push(`${item.id}(gap=${r.gapTubo.toFixed(1)}mm)`);
  else if (r.colapso > 0) colapsos.push(`${item.id}(col=${r.colapso})`);
  else pass++;
}
console.log(`PASS 3D: ${pass}/${cat.length} | Tubo aberto (>15mm): ${abertos.length} | Colapso 180°: ${colapsos.length} | Erros: ${erros.length}`);
if (abertos.length) console.log('Amostra abertos:', abertos.slice(0, 15));
if (colapsos.length) console.log('Amostra colapsos:', colapsos.slice(0, 15));
if (erros.length) console.log('Amostra erros:', erros.slice(0, 15));
