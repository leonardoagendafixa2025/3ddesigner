/* Reconhece painéis dobráveis em linhas soltas de uma faca.
   Entrada: [{a, b, t: 'cut' | 'crease'}] em mm. folga: maior vão a fechar. */
function reconhecer(entrada, folga = 1.5, baseEscolhida = null, ajustes = {}) {
  const TOL = Math.max(0.08, Math.min(0.3, folga / 4));
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1]], cr = (a, b) => a[0] * b[1] - a[1] * b[0], norma = a => Math.hypot(a[0], a[1]);
  const picotesIn = entrada.filter(s => s.t === 'perf' && norma(sub(s.b, s.a)) > 1e-3).map(s => [[...s.a], [...s.b]]);
  let segs = entrada.filter(s => norma(sub(s.b, s.a)) > 1e-3).map(s => ({ a: [...s.a], b: [...s.b], t: s.t }));

  /* 1. Une vincos picotados ou interrompidos sobre a mesma reta */
  const retas = new Map(), outros = [];
  for (const s of segs) {
    if (s.t !== 'crease') { outros.push(s); continue; }
    let d = sub(s.b, s.a); const l = norma(d); d = [d[0] / l, d[1] / l];
    if (d[0] < -1e-6 || (Math.abs(d[0]) <= 1e-6 && d[1] < 0)) d = [-d[0], -d[1]];
    const ang = Math.round(Math.atan2(d[1], d[0]) * 360), off = cr(d, s.a);
    let chave = null;
    for (const da of [0, -1, 1]) { for (const r of retas.get(ang + da) || []) if (Math.abs(cr(r.d, s.a) - r.off) < TOL && Math.abs(cr(r.d, s.b) - r.off) < TOL) { chave = r; break; } if (chave) break; }
    if (!chave) { chave = { d, off, itens: [] }; if (!retas.has(ang)) retas.set(ang, []); retas.get(ang).push(chave); }
    const t = p => p[0] * chave.d[0] + p[1] * chave.d[1];
    chave.itens.push(t(s.a) < t(s.b) ? [t(s.a), t(s.b), s.a, s.b] : [t(s.b), t(s.a), s.b, s.a]);
  }
  const vincos = [];
  for (const lista of retas.values()) for (const r of lista) {
    r.itens.sort((a, b) => a[0] - b[0]); let c = null;
    for (const [i, f, p, q] of r.itens) {
      if (c && i - c.f <= folga) { if (f > c.f) { c.f = f; c.b = q; } }
      else { if (c) vincos.push({ a: c.a, b: c.b, t: 'crease' }); c = { f, a: p, b: q }; }
    }
    if (c) vincos.push({ a: c.a, b: c.b, t: 'crease' });
  }
  segs = [...outros, ...vincos];
  if (segs.length > 12000) return { erro: 'A faca tem segmentos demais para reconhecer. Ignore os grupos que não são corte nem vinco.' };

  /* 2. Prolonga pontas soltas (vincos recuados do corte) até a linha mais próxima */
  const dist = (p, s) => { const d = sub(s.b, s.a), l2 = d[0] * d[0] + d[1] * d[1], t = Math.max(0, Math.min(1, ((p[0] - s.a[0]) * d[0] + (p[1] - s.a[1]) * d[1]) / l2)); return norma(sub(p, [s.a[0] + d[0] * t, s.a[1] + d[1] * t])); };
  for (const s of segs) for (const [ponta, outra] of [['a', 'b'], ['b', 'a']]) {
    const p = s[ponta]; if (segs.some(o => o !== s && dist(p, o) <= TOL)) continue;
    const d = sub(p, s[outra]), l = norma(d), u = [d[0] / l, d[1] / l];
    let melhor = null, md = (s.t === 'crease' ? Math.max(folga, 4.0) : folga) + 1e-6;
    for (const o of segs) {
      if (o === s) continue;
      const v = sub(o.b, o.a), den = cr(u, v); if (Math.abs(den) < 1e-9) continue;
      const w = sub(o.a, p), t = cr(w, v) / den, q = cr(w, u) / den, m = TOL / norma(v);
      if (t > 0 && t < md && q >= -m && q <= 1 + m) { md = t; melhor = [p[0] + u[0] * t, p[1] + u[1] * t]; }
    }
    if (!melhor) for (const o of segs) if (o !== s) for (const q of [o.a, o.b]) { const k = norma(sub(q, p)); if (k < md) { md = k; melhor = q; } }
    if (melhor) s[ponta] = [...melhor];
  }

  /* 3. Nós e divisão em cruzamentos */
  const nos = [], grade = new Map();
  const no = p => {
    const gx = Math.floor(p[0] / TOL), gy = Math.floor(p[1] / TOL);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const n of grade.get(`${gx + i},${gy + j}`) || []) if (norma(sub(nos[n], p)) <= TOL) return n;
    nos.push(p); const k = `${gx},${gy}`; if (!grade.has(k)) grade.set(k, []); grade.get(k).push(nos.length - 1); return nos.length - 1;
  };
  segs.forEach(s => { s.n = [no(s.a), no(s.b)]; s.a = nos[s.n[0]]; s.b = nos[s.n[1]];
    s.min = [Math.min(s.a[0], s.b[0]) - TOL, Math.min(s.a[1], s.b[1]) - TOL]; s.max = [Math.max(s.a[0], s.b[0]) + TOL, Math.max(s.a[1], s.b[1]) + TOL]; s.cortes = new Set(s.n); });
  segs = segs.filter(s => s.n[0] !== s.n[1]).sort((a, b) => a.min[0] - b.min[0]);
  for (let i = 0; i < segs.length; i++) for (let j = i + 1; j < segs.length && segs[j].min[0] <= segs[i].max[0]; j++) {
    const s = segs[i], o = segs[j]; if (o.min[1] > s.max[1] || o.max[1] < s.min[1]) continue;
    for (const n of o.n) if (dist(nos[n], s) <= TOL) s.cortes.add(n);
    for (const n of s.n) if (dist(nos[n], o) <= TOL) o.cortes.add(n);
    const d = sub(s.b, s.a), v = sub(o.b, o.a), den = cr(d, v); if (Math.abs(den) < 1e-9) continue;
    const w = sub(o.a, s.a), t = cr(w, v) / den, q = cr(w, d) / den;
    if (t > 0 && t < 1 && q > 0 && q < 1) { const n = no([s.a[0] + d[0] * t, s.a[1] + d[1] * t]); s.cortes.add(n); o.cortes.add(n); }
  }
  const arestas = new Map(), chave = (a, b) => a < b ? `${a},${b}` : `${b},${a}`;
  for (const s of segs) {
    const d = sub(s.b, s.a), ns = [...s.cortes].sort((a, b) => (nos[a][0] - nos[b][0]) * d[0] + (nos[a][1] - nos[b][1]) * d[1]);
    for (let i = 1; i < ns.length; i++) { const k = chave(ns[i - 1], ns[i]); if (ns[i - 1] !== ns[i] && (!arestas.has(k) || s.t === 'crease')) arestas.set(k, { n: [ns[i - 1], ns[i]], t: s.t }); }
  }
  const todas = [...arestas.values()];

  /* 4. Faces do grafo plano */
  const viz = new Map();
  for (const { n: [a, b] } of todas) { if (!viz.has(a)) viz.set(a, new Set()); if (!viz.has(b)) viz.set(b, new Set()); viz.get(a).add(b); viz.get(b).add(a); }
  const fila = [...viz.keys()].filter(n => viz.get(n).size === 1);
  while (fila.length) { const n = fila.pop(); for (const m of viz.get(n)) { viz.get(m).delete(n); if (viz.get(m).size === 1) fila.push(m); } viz.get(n).clear(); }
  const ordem = new Map();
  for (const [n, s] of viz) ordem.set(n, [...s].sort((a, b) => Math.atan2(nos[a][1] - nos[n][1], nos[a][0] - nos[n][0]) - Math.atan2(nos[b][1] - nos[n][1], nos[b][0] - nos[n][0])));
  const comp = new Map(); let nc = 0;
  for (const [n, l] of ordem) if (l.length && !comp.has(n)) { const p = [n]; comp.set(n, nc); while (p.length) for (const m of ordem.get(p.pop())) if (!comp.has(m)) { comp.set(m, nc); p.push(m); } nc++; }
  const visto = new Set(), faces = [], contornos = [];
  const area = c => c.reduce((s, n, i) => s + cr(nos[n], nos[c[(i + 1) % c.length]]), 0) / 2;
  for (const [a, l] of ordem) for (const b of l) {
    if (visto.has(`${a}>${b}`)) continue;
    const ciclo = []; let u = a, v = b;
    while (!visto.has(`${u}>${v}`)) { visto.add(`${u}>${v}`); ciclo.push(u); const o = ordem.get(v); const w = o[(o.indexOf(u) + o.length - 1) % o.length]; u = v; v = w; }
    const s = area(ciclo);
    (s > 0 ? faces : contornos).push({ ciclo, area: Math.abs(s), comp: comp.get(a) });
  }
  const dentro = (p, c) => { let r = false; for (let i = 0, j = c.length - 1; i < c.length; j = i++) { const a = nos[c[i]], b = nos[c[j]]; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) r = !r; } return r; };
  const temVinco = c => c.some((n, i) => arestas.get(chave(n, c[(i + 1) % c.length]))?.t === 'crease');
  /* Componentes soltos dentro de um painel são janelas */
  const furos = [], excluidos = new Set();
  for (const c of contornos.sort((a, b) => b.area - a.area)) {
    if (excluidos.has(c.comp)) continue;
    const p = nos[c.ciclo[0]];
    const pai = faces.filter(f => f.comp !== c.comp && !excluidos.has(f.comp) && f.area > c.area && dentro(p, f.ciclo)).sort((a, b) => a.area - b.area)[0];
    if (pai && temVinco(pai.ciclo) && !temVinco(c.ciclo)) { excluidos.add(c.comp); furos.push(c.ciclo.map(n => nos[n])); }
  }

  /* 5. Painéis ligados por vinco */
  const validas = faces.filter(f => !excluidos.has(f.comp) && f.area > 4);
  const dono = new Map();
  validas.forEach((f, i) => f.ciclo.forEach((n, j) => { const k = chave(n, f.ciclo[(j + 1) % f.ciclo.length]); if (!dono.has(k)) dono.set(k, []); dono.get(k).push(i); }));
  const lig = validas.map(() => new Map());
  for (const [k, fs] of dono) {
    const tp = arestas.get(k).t;
    if (fs.length !== 2 || fs[0] === fs[1] || (tp !== 'crease' && tp !== 'perf')) continue;
    const [x, y] = fs;
    for (const [p, q] of [[x, y], [y, x]]) { if (!lig[p].has(q)) lig[p].set(q, []); lig[p].get(q).push({ e: arestas.get(k).n, perf: tp === 'perf' }); }
  }
  const grupos = []; const marcado = new Set();
  validas.forEach((_, i) => { if (marcado.has(i)) return; const g = [i]; marcado.add(i); for (let j = 0; j < g.length; j++) for (const m of lig[g[j]].keys()) if (!marcado.has(m)) { marcado.add(m); g.push(m); } grupos.push(g); });
  const soma = g => g.reduce((s, i) => s + validas[i].area, 0);
  grupos.sort((a, b) => (b.length > 1) - (a.length > 1) || soma(b) - soma(a));
  const usar = grupos[0];
  if (!usar) return { erro: 'Nenhum contorno fechado foi encontrado. Aumente a folga ou confira quais grupos são corte e vinco.' };

  const centro = i => { const c = validas[i].ciclo; return c.reduce((s, n) => [s[0] + nos[n][0] / c.length, s[1] + nos[n][1] / c.length], [0, 0]); };
  const ordenados = [...usar].sort((a, b) => centro(a)[1] - centro(b)[1] || centro(a)[0] - centro(b)[0]);
  const nome = new Map(ordenados.map((f, i) => [f, 'p' + (i + 1)]));
  let raiz = usar.find(i => nome.get(i) === baseEscolhida);
  if (raiz === undefined) raiz = usar.reduce((m, i) => validas[i].area > validas[m].area ? i : m, usar[0]);
  /* árvore: vincos de dobra antes de picotes, e os mais longos primeiro */
  const comprimento = es => es.reduce((s, x) => { const [a, b] = x.e || x; return s + norma(sub(nos[a], nos[b])); }, 0);
  const pai = new Map([[raiz, null]]), sequencia = [raiz];
  while (sequencia.length < usar.length) {
    let m = null;
    for (const p of sequencia) for (const [f, es] of lig[p]) if (!pai.has(f)) {
      const hasPerf = es.every(x => x.perf), l = comprimento(es);
      if (!m || (!hasPerf && m.perf) || (hasPerf === m.perf && l > m.l)) m = { p, f, es, l, perf: hasPerf };
    }
    if (!m) break;
    pai.set(m.f, { p: m.p, es: m.es.map(x => x.e), perf: m.perf }); sequencia.push(m.f);
  }
  const filhos = new Map(sequencia.map(i => [i, []])); sequencia.forEach(i => { if (pai.get(i)) filhos.get(pai.get(i).p).push(i); });
  const tampa = i => i !== raiz && filhos.get(i).length === 1 && !filhos.get(filhos.get(i)[0]).length && validas[i].area < validas[raiz].area * .75 && validas[filhos.get(i)[0]].area < validas[i].area * .75;
  const folhas = sequencia.filter(i => i !== raiz && !filhos.get(i).length).map(i => validas[i].area).sort((a, b) => a - b);
  const mediana = folhas[Math.floor(folhas.length / 2)] || 0;
  const ETAPAS = { 1: [0, .45], 2: [.45, .68], 3: [.62, .88], 4: [.72, 1] };

  const simplificar = pts => pts.filter((p, i) => { const a = pts[(i + pts.length - 1) % pts.length], b = pts[(i + 1) % pts.length]; const d = sub(b, a); return !(norma(d) > 0 && Math.abs(cr(d, sub(p, a))) / norma(d) < .01 && (p[0] - a[0]) * (b[0] - p[0]) + (p[1] - a[1]) * (b[1] - p[1]) > 0); });
  /* Detecta tampa poligonal regular de N lados (>=5) apenas quando há pelo menos N-1 paredes na cadeia */
  const paredesVert = sequencia.filter(i => {
    const l = pai.get(i);
    if (!l || !filhos.get(i).length) return false;
    const [a, b] = l.es[0].map(n => nos[n]);
    return Math.abs(b[0] - a[0]) < 1 && Math.abs(b[1] - a[1]) > 2;
  }).length;
  let poliLados = 0;
  for (const i of sequencia) {
    if (i === raiz || filhos.get(i).length) continue;
    const pPts = simplificar(validas[i].ciclo.map(k => nos[k]));
    const n = pPts.length;
    if (n >= 5 && n <= 12 && paredesVert >= n - 2 && validas[i].area > mediana * 1.1) {
      const lens = pPts.map((pt, idx) => norma(sub(pPts[(idx + 1) % n], pt)));
      if (Math.max(...lens) / Math.max(1e-3, Math.min(...lens)) < 1.35) { poliLados = n; break; }
    }
  }
  const angParede = poliLados >= 5 ? +(360 / poliLados).toFixed(2) : 90;
  /* Extrai cadeia curva quando a dobra compartilhada tem curvatura > 1.5 mm */
  const extrairCurva = (es, h, cPar, cChild) => {
    const [h0, h1] = h, len = norma(sub(h1, h0));
    if (!es || es.length < 3 || len < 12) return null;
    const ex = (h1[0] - h0[0]) / len, ey = (h1[1] - h0[1]) / len;
    let px = -ey, py = ex;
    if ((cChild[0] - cPar[0]) * px + (cChild[1] - cPar[1]) * py < 0) { px = -px; py = -py; }
    const bins = new Map();
    for (const edge of es) for (const idx of edge) {
      const q = nos[idx];
      const u = Math.max(0, Math.min(1, ((q[0] - h0[0]) * ex + (q[1] - h0[1]) * ey) / len));
      const s = (q[0] - h0[0]) * px + (q[1] - h0[1]) * py;
      const k = Math.round(u * 200);
      if (!bins.has(k) || Math.abs(s) > Math.abs(bins.get(k)[1])) bins.set(k, [u, s]);
    }
    const ptsC = [...bins.values()].sort((a, b) => a[0] - b[0]);
    let maxSag = 0;
    for (const [u, s] of ptsC) if (u > 0.04 && u < 0.96 && Math.abs(s) > Math.abs(maxSag)) maxSag = s;
    if (ptsC.length < 4 || Math.abs(maxSag) <= 1.5) return null;
    return { h0: [...h0], h1: [...h1], e: [ex, ey], nIn: [px, py], len, pts: ptsC, maxSag: +maxSag.toFixed(3) };
  };

  const paineis = sequencia.map(i => {
    const id = nome.get(i), pts = simplificar(validas[i].ciclo.map(n => nos[n])), liga = pai.get(i);
    let hinge = null, ref = null, quando = 1, interno = false, ang = 90, tear = false, curve = null;
    if (liga) {
      const ps = liga.es.flat().map(n => nos[n]); let h = [ps[0], ps[1]], md = 0;
      for (const a of ps) for (const b of ps) { const d = norma(sub(a, b)); if (d > md) { md = d; h = [a, b]; } }
      hinge = h;
      /* ponto de referência logo ao lado do vinco, dentro do painel */
      const [a, b] = liga.es.reduce((m, e) => comprimento([e]) > comprimento([m]) ? e : m).map(n => nos[n]);
      const d = sub(b, a), l = norma(d), meio = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], n = [-d[1] / l * .05, d[0] / l * .05];
      const q = [meio[0] + n[0], meio[1] + n[1]];
      ref = dentro(q, validas[i].ciclo) ? q : [meio[0] - n[0], meio[1] - n[1]];
      curve = extrairCurva(liga.es, h, centro(liga.p), centro(i));
      const folha = !filhos.get(i).length;
      const hdx = Math.abs(h[1][0] - h[0][0]), hdy = Math.abs(h[1][1] - h[0][1]);
      const diagonal = hdx > 1 && hdy > 1 && Math.abs(hdx - hdy) < Math.max(hdx, hdy) * 0.65;
      const ehParteParedePerf = !liga.perf && [...lig[i].entries()].some(([viz, es]) => viz !== liga.p && es.some(x => x.perf));
      if (liga.perf) {
        tear = true; ang = 0; quando = 4;
      } else if (ehParteParedePerf) {
        quando = 1; interno = false;
      } else if (diagonal && pts.length === 3 && validas[i].area < validas[raiz].area * .6) {
        ang = 180; interno = true; quando = 2;
      } else if (poliLados >= 5 && !folha && hdx < 1 && hdy > 1) {
        ang = angParede;
      } else if (poliLados >= 5 && folha && pts.length === poliLados) {
        quando = 4; ang = 90;
      } else if (tampa(i)) quando = 4;
      else if (folha && tampa(liga.p)) { quando = 3; interno = true; }
      else if (folha && validas[i].area < validas[raiz].area * .75) {
        const py = pts.map(p => p[1]), ph = Math.max(...py) - Math.min(...py);
        const ry = validas[raiz].ciclo.map(n => nos[n][1]), rh = Math.max(...ry) - Math.min(...ry);
        const px = pts.map(p => p[0]), pw = Math.max(...px) - Math.min(...px);
        if (Math.abs(ph - rh) < 4 && pw > 28) {
          quando = 1; interno = false;
        } else {
          const grande = validas[i].area > mediana * 1.35; quando = grande ? 4 : 2; interno = !grande;
        }
      }
    }
    const aj = ajustes[id] || {};
    quando = ETAPAS[aj.quando] ? aj.quando : quando; interno = aj.interno ?? interno;
    return { id, nome: `Painel ${id.slice(1)}`, pts, parent: liga ? nome.get(liga.p) : null, hinge, ref, curve, tear, tearAngle: -105,
      stage: liga ? ETAPAS[quando] : [0, 0], quando, interno, layer: interno ? 2 : 0, angle: Number.isFinite(aj.angle) ? aj.angle : ang };
  });

  /* Detecta caixas almofada / corpos curvados (2 paredes principais + vincos em arco) e calibra o fechamento */
  (() => {
    const porId = new Map(paineis.map(p => [p.id, p]));
    const raizP = porId.get(nome.get(raiz));
    if (!raizP) return;
    const span = (p, u) => {
      let lo = Infinity, hi = -Infinity;
      for (const q of p.pts) { const v = q[0] * u[0] + q[1] * u[1]; if (v < lo) lo = v; if (v > hi) hi = v; }
      return { lo, hi, w: hi - lo };
    };
    const flCurvosA = paineis.filter(p => p.parent === raizP.id && p.curve && Math.abs(p.curve.maxSag) > 3);
    if (!flCurvosA.length) return;
    const flRef = flCurvosA[0], seamCand = paineis.find(p => {
      if (p.parent !== raizP.id || p.curve || !p.hinge || p.tear) return false;
      const hd = sub(p.hinge[1], p.hinge[0]), hl = norma(hd);
      if (hl < 25) return false;
      const dotE = Math.abs((hd[0] / hl) * flRef.curve.e[0] + (hd[1] / hl) * flRef.curve.e[1]);
      if (dotE > 0.45) return false;
      const wA = span(raizP, flRef.curve.e).w, wB = span(p, flRef.curve.e).w;
      return wB >= wA * 0.62 && wB <= wA * 1.45;
    });
    if (!seamCand) return;
    const B = seamCand;
    const cA = raizP.pts.reduce((s, q) => [s[0] + q[0] / raizP.pts.length, s[1] + q[1] / raizP.pts.length], [0, 0]);
    const cB = B.pts.reduce((s, q) => [s[0] + q[0] / B.pts.length, s[1] + q[1] / B.pts.length], [0, 0]);
    const hd = sub(B.hinge[1], B.hinge[0]), hl = norma(hd), hDir = [hd[0] / hl, hd[1] / hl];
    let eW = [-hDir[1], hDir[0]];
    if ((cB[0] - cA[0]) * eW[0] + (cB[1] - cA[1]) * eW[1] < 0) eW = [-eW[0], -eW[1]];
    const spA = span(raizP, eW), spB = span(B, eW);
    /* Confirma apenas 2 paredes largas (descarta caixas de 3+ paredes retangulares com tampa curva) */
    const outrasLargas = paineis.filter(p => p !== raizP && p !== B && !p.curve && span(p, eW).w >= spA.w * 0.62 && span(p, hDir).w >= hl * 0.75);
    if (outrasLargas.length) return;
    const W = (spA.w + spB.w) / 2;

    /* Profundidade útil das abas curvas para calibrar a curvatura exata da almofada */
    const flTodas = paineis.filter(p => p.curve && (p.parent === raizP.id || p.parent === B.id));
    let dFlap = 0;
    for (const fl of flTodas) {
      const ext = span(fl, fl.curve.nIn).w;
      if (ext > dFlap) dFlap = ext;
    }
    const targetT = Math.min(0.42 * W, Math.max(0.16 * W, (dFlap || W * 0.25) * 0.92));
    let alpha = Math.max(0.24, Math.min(0.95, 2 * targetT / W));
    for (let it = 0; it < 5; it++) {
      const f = W * (1 - Math.cos(alpha)) / alpha - targetT;
      const df = W * (alpha * Math.sin(alpha) - (1 - Math.cos(alpha))) / (alpha * alpha);
      if (Math.abs(df) > 1e-6) alpha = Math.max(0.2, Math.min(0.96, alpha - f / df));
    }
    const alphaDeg = +(alpha * 180 / Math.PI).toFixed(2);
    const pOriginA = [spA.lo * eW[0], spA.lo * eW[1]];
    const pOriginB = [spB.lo * eW[0], spB.lo * eW[1]];
    raizP.arch = { o: pOriginA, e: eW, w: spA.w, alpha };
    B.arch = { o: pOriginB, e: eW, w: spB.w, alpha };
    B.angle = 180; B.quando = 1; B.stage = ETAPAS[1]; B.interno = false; B.layer = 0;

    /* Aba de cola ou alças laterais acopladas às extremidades do tubo almofada */
    for (const p of paineis) {
      if ((p.parent !== raizP.id && p.parent !== B.id) || p === B || p.curve || !p.hinge) continue;
      const wP = span(p, eW).w, hP = span(p, hDir).w;
      if (hP < hl * 0.65) continue;
      if (wP < W * 0.36) {
        p.angle = +(180 - alphaDeg).toFixed(2);
        p.quando = 2; p.stage = ETAPAS[2]; p.interno = true; p.layer = 2;
      } else {
        /* Alças largas (ex. EVF12001) ficam planas saindo pelas laterais pinçadas */
        const temSub = paineis.some(q => q.parent === p.id);
        p.angle = temSub ? +(180 - alphaDeg).toFixed(2) : 0;
        p.quando = 2; p.stage = ETAPAS[2]; p.layer = temSub ? 1 : 0;
      }
    }

    /* Abas curvas nas extremidades da almofada (ou lente + aba de encaixe) */
    for (const fl of flTodas) {
      const nIn = fl.curve.nIn;
      const sampleDMax = () => {
        const bins = 24, out = new Array(bins + 1).fill(0);
        for (let b = 0; b <= bins; b++) {
          const u = b / bins, tolU = 0.09;
          let maxOut = -Infinity;
          for (const q of fl.pts) {
            const qu = ((q[0] - fl.curve.h0[0]) * fl.curve.e[0] + (q[1] - fl.curve.h0[1]) * fl.curve.e[1]) / fl.curve.len;
            if (Math.abs(qu - u) <= tolU) {
              const s = (q[0] - fl.curve.h0[0]) * nIn[0] + (q[1] - fl.curve.h0[1]) * nIn[1];
              if (s > maxOut) maxOut = s;
            }
          }
          /* Interpola sC da curva em u */
          const ptsC = fl.curve.pts;
          let sC = 0;
          for (let j = 0; j < ptsC.length - 1; j++) {
            if (u >= ptsC[j][0] && u <= ptsC[j + 1][0]) {
              const t = (u - ptsC[j][0]) / Math.max(1e-6, ptsC[j + 1][0] - ptsC[j][0]);
              sC = ptsC[j][1] + t * (ptsC[j + 1][1] - ptsC[j][1]); break;
            }
          }
          out[b] = Math.max(0, (maxOut > -Infinity ? maxOut : 0) - sC);
        }
        return out;
      };
      fl.pillowCap = { dMax: sampleDMax() };
      const filhoCapa = paineis.find(q => q.parent === fl.id && q.curve);
      const entalhe = fl.pts.length > 16;
      fl.angle = 90;
      fl.quando = filhoCapa ? 2 : (entalhe || fl.parent === raizP.id ? 2 : 3);
      fl.stage = ETAPAS[fl.quando];
      fl.layer = fl.quando === 2 ? 1 : 0;
      if (filhoCapa) {
        filhoCapa.angle = 90; filhoCapa.quando = 3; filhoCapa.stage = ETAPAS[3];
        filhoCapa.interno = true; filhoCapa.layer = 2;
      }
    }
  })();

  /* Empenas inclinadas / sacolas com alça (ex.: ECMA X85) */
  (() => {
    const porId = new Map(paineis.map(p => [p.id, p]));
    const filhosDe = id => paineis.filter(p => p.parent === id);
    const dimAoLongo = (p, dir) => {
      let lo = Infinity, hi = -Infinity;
      for (const q of p.pts) {
        const v = q[0] * dir[0] + q[1] * dir[1];
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
      return hi - lo;
    };
    for (const p of paineis) {
      if (p.parent == null || !p.hinge || p.curve || p.pillowCap) continue;
      const pai = porId.get(p.parent);
      if (!pai || !pai.hinge) continue;
      // Verifica se p tem um filho (alça) com vinco quase paralelo ao de p
      const filhos = filhosDe(p.id).filter(q => q.hinge && !q.curve);
      if (!filhos.length) continue;
      const hx = p.hinge[1][0] - p.hinge[0][0], hy = p.hinge[1][1] - p.hinge[0][1];
      const hLen = Math.hypot(hx, hy);
      if (hLen < 10) continue;
      const eh = [hx / hLen, hy / hLen];
      const nPerp = [-eh[1], eh[0]];
      const alca = filhos.find(q => {
        const qx = q.hinge[1][0] - q.hinge[0][0], qy = q.hinge[1][1] - q.hinge[0][1];
        const qLen = Math.hypot(qx, qy);
        return qLen > 10 && Math.abs((qx * eh[0] + qy * eh[1]) / qLen) > 0.94;
      });
      if (!alca) continue;
      // Procura uma parede lateral adjacente ao pai (vinco quase perpendicular ao de p) para obter a profundidade D
      const irmaos = filhosDe(pai.id).concat(pai.parent != null ? [porId.get(pai.parent)] : []).filter(Boolean);
      let D = 0;
      for (const irm of irmaos) {
        if (irm === p || !irm.hinge) continue;
        const ix = irm.hinge[1][0] - irm.hinge[0][0], iy = irm.hinge[1][1] - irm.hinge[0][1];
        const iLen = Math.hypot(ix, iy);
        if (iLen > 10 && Math.abs((ix * eh[0] + iy * eh[1]) / iLen) < 0.25) {
          const w = dimAoLongo(irm, eh);
          if (w > D) D = w;
        }
      }
      const hInc = dimAoLongo(p, nPerp);
      if (D > 10 && hInc > (D / 2) * 1.05) {
        const theta = +(Math.asin(Math.min(0.98, (D / 2) / hInc)) * 180 / Math.PI).toFixed(2);
        if (ajustes?.[p.id]?.angle == null) p.angle = theta;
        if (ajustes?.[alca.id]?.angle == null) alca.angle = theta;
        if (ajustes?.[alca.id]?.interno == null) alca.interno = !p.interno;
        // Se a alça continua do outro lado (ex.: X85: alca1 -> alca2 -> inclinado2)
        const alca2 = filhosDe(alca.id).find(q => q.hinge && !q.curve && Math.abs(((q.hinge[1][0] - q.hinge[0][0]) * eh[0] + (q.hinge[1][1] - q.hinge[0][1]) * eh[1]) / Math.hypot(q.hinge[1][0] - q.hinge[0][0], q.hinge[1][1] - q.hinge[0][1])) > 0.94);
        if (alca2) {
          if (ajustes?.[alca2.id]?.angle == null) alca2.angle = 180;
          if (ajustes?.[alca2.id]?.interno == null) alca2.interno = false;
          const inc2 = filhosDe(alca2.id).find(q => q.hinge && !q.curve && Math.abs(((q.hinge[1][0] - q.hinge[0][0]) * eh[0] + (q.hinge[1][1] - q.hinge[0][1]) * eh[1]) / Math.hypot(q.hinge[1][0] - q.hinge[0][0], q.hinge[1][1] - q.hinge[0][1])) > 0.94);
          if (inc2) {
            if (ajustes?.[inc2.id]?.angle == null) inc2.angle = theta;
            if (ajustes?.[inc2.id]?.interno == null) inc2.interno = !alca.interno;
          }
        }
      }
    }
  })();

  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  paineis.forEach(p => p.pts.forEach(([x, y]) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }));
  const na = p => p[0] >= x0 - folga && p[0] <= x1 + folga && p[1] >= y0 - folga && p[1] <= y1 + folga;
  const linhas = t => todas.filter(e => e.t === t).map(e => e.n.map(n => nos[n])).filter(([a, b]) => na(a) && na(b));
  const janelas = furos.filter(f => na(f[0]));
  const picotes = picotesIn.filter(([a, b]) => na(a) && na(b));
  const areaTotal = usar.reduce((s, i) => s + validas[i].area, 0) - janelas.reduce((s, f) => s + Math.abs(f.reduce((t, a, i) => t + cr(a, f[(i + 1) % f.length]), 0)) / 2, 0);
  return { paineis, furos: janelas, soltos: grupos.length - 1, geo: { cortes: linhas('cut'), vincos: linhas('crease'), picotes, bbox: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, area: areaTotal } };
}

/* Palpite de tipo pelo nome da camada, cor e tracejado */
function palpite({ nome, cor, trac }) {
  const n = nome.toLowerCase();
  if (/picot|perf|serrilh|tear|destaque|zip/.test(n)) return 'perf';
  if (/vinco|creas|dobra|fold|score|rill|nut/.test(n)) return 'crease';
  if (/cota|dim|sangr|bleed|texto|text|guia|guide|arte|art\b|anot|margem|frame|legenda/.test(n)) return 'ignore';
  if (/corte|cut|knife|schneid/.test(n)) return 'cut';
  const [r, g, b] = [1, 3, 5].map(i => parseInt(cor.slice(i, i + 2), 16) || 0);
  if (trac || (b > r + 50 && b >= g - 40) || (g > r + 50 && g > b + 40)) return 'crease';
  return 'cut';
}

/* Estima L, W, D a partir dos painéis reconhecidos de uma faca avulsa */
function estimarDimensoes(paineis, geo) {
  if (!paineis?.length) return { L: Math.round(geo.bbox.w), W: Math.round(geo.bbox.w * .4), D: Math.round(geo.bbox.h) };
  const base = paineis[0];
  const xs = base.pts.map(p => p[0]), ys = base.pts.map(p => p[1]);
  const L = Math.max(10, Math.round(Math.max(...xs) - Math.min(...xs)));
  const D = Math.max(10, Math.round(Math.max(...ys) - Math.min(...ys)));
  let W = Math.max(10, Math.round(L * .5));
  for (const p of paineis) {
    if (p === base) continue;
    const px = p.pts.map(q => q[0]), py = p.pts.map(q => q[1]);
    const pw = Math.max(...px) - Math.min(...px), ph = Math.max(...py) - Math.min(...py);
    if (Math.abs(ph - D) < 5 && pw > 8 && pw < L * .95) { W = Math.round(pw); break; }
  }
  return { L, W, D };
}

/* Redimensionamento paramétrico por faixas estruturais (estilo parametricMorph) */
function redimensionarFaca(baseSegs, baseP, newP) {
  if (!baseP || !newP) return baseSegs;
  const { L: bL, W: bW, D: bD } = baseP;
  const { L: nL, W: nW, D: nD } = newP;
  if (Math.abs(bL - nL) < .05 && Math.abs(bW - nW) < .05 && Math.abs(bD - nD) < .05) return baseSegs;

  const cluster = (vals, tol = 1.5) => {
    const s = [...vals].sort((a, b) => a - b), out = [];
    for (const v of s) if (!out.length || v - out[out.length - 1] > tol) out.push(v);
    return out;
  };
  const vx = [], hy = [];
  for (const s of baseSegs) {
    if (s.t !== 'crease') continue;
    const dx = Math.abs(s.b[0] - s.a[0]), dy = Math.abs(s.b[1] - s.a[1]);
    if (dx < .8 && dy > 6) vx.push((s.a[0] + s.b[0]) / 2);
    if (dy < .8 && dx > 6) hy.push((s.a[1] + s.b[1]) / 2);
  }
  const xs = cluster(vx), ys = cluster(hy);
  const allX = baseSegs.flatMap(s => [s.a[0], s.b[0]]), allY = baseSegs.flatMap(s => [s.a[1], s.b[1]]);
  const minX = Math.min(...allX), maxX = Math.max(...allX);
  const minY = Math.min(...allY), maxY = Math.max(...allY);
  if (xs.length && xs[0] - minX > 15 && (Math.abs(xs[0] - minX - bL) / bL < 0.4 || Math.abs(xs[0] - minX - bW) / bW < 0.4)) xs.unshift(minX);
  if (xs.length && maxX - xs[xs.length - 1] > 30 && (Math.abs(maxX - xs[xs.length - 1] - bL) / bL < 0.4 || Math.abs(maxX - xs[xs.length - 1] - bW) / bW < 0.4)) xs.push(maxX);
  if (ys.length && ys[0] - minY > 15 && (Math.abs(ys[0] - minY - bD) / bD < 0.4 || Math.abs(ys[0] - minY - bW) / bW < 0.4)) ys.unshift(minY);
  if (ys.length && maxY - ys[ys.length - 1] > 30 && (Math.abs(maxY - ys[ys.length - 1] - bD) / bD < 0.4 || Math.abs(maxY - ys[ys.length - 1] - bW) / bW < 0.4)) ys.push(maxY);

  const buildMapper = (stops, matchFn) => {
    if (stops.length < 2) return null;
    const spans = [];
    let acc = stops[0];
    for (let i = 0; i < stops.length - 1; i++) {
      const a = stops[i], b = stops[i + 1], len = b - a;
      const newLen = matchFn(len);
      spans.push({ a, b, na: acc, nb: acc + newLen });
      acc += newLen;
    }
    const shiftEnd = acc - stops[stops.length - 1];
    return v => {
      if (v <= stops[0]) return v;
      if (v >= stops[stops.length - 1]) return v + shiftEnd;
      for (const sp of spans) if (v <= sp.b) return sp.na + (v - sp.a) * (sp.nb - sp.na) / (sp.b - sp.a || 1);
      return v + shiftEnd;
    };
  };

  const mx = buildMapper(xs, len => {
    if (len < 8) return len;
    const dL = Math.abs(len - bL) / Math.max(1, bL), dW = Math.abs(len - bW) / Math.max(1, bW);
    if (dL <= dW && dL < .35) return len * (nL / bL);
    if (dW < dL && dW < .35) return len * (nW / bW);
    return len * (nL / bL);
  }) || (x => x * (nL / Math.max(1, bL)));

  const my = buildMapper(ys, len => {
    if (len < 8) return len;
    const dD = Math.abs(len - bD) / Math.max(1, bD), dW = Math.abs(len - bW) / Math.max(1, bW);
    if (dD <= dW && dD < .35) return len * (nD / bD);
    if (dW < dD && dW < .35) return len * (nW / bW);
    return len * (nD / bD);
  }) || (y => y * (nD / Math.max(1, bD)));

  const raw = baseSegs.map(s => ({ a: [mx(s.a[0]), my(s.a[1])], b: [mx(s.b[0]), my(s.b[1])], t: s.t }));
  const outMinX = raw.reduce((m, s) => Math.min(m, s.a[0], s.b[0]), Infinity);
  const outMinY = raw.reduce((m, s) => Math.min(m, s.a[1], s.b[1]), Infinity);
  return raw.map(s => ({ a: [+(s.a[0] - outMinX).toFixed(3), +(s.a[1] - outMinY).toFixed(3)], b: [+(s.b[0] - outMinX).toFixed(3), +(s.b[1] - outMinY).toFixed(3)], t: s.t }));
}
