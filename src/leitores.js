/* Leitores de faca: PDF, SVG, DXF e DWG.
   Todos devolvem { linhas: [{a, b, g}], grupos: {g: {nome, cor, trac}}, paginas, avisos } em mm, y para baixo. */
const Leitores = (() => {
  const PT = 25.4 / 72;
  const mat = {
    id: [1, 0, 0, 1, 0, 0],
    mul: (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]],
    ap: (m, [x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
  };
  function coletor() {
    const r = { linhas: [], grupos: {}, paginas: 1, avisos: [] };
    r.add = (pts, nome, cor, trac) => {
      const g = `${nome}|${cor}|${trac ? 1 : 0}`;
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i];
        if (![...a, ...b].every(Number.isFinite) || Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-4) continue;
        if (r.linhas.length >= 120000) throw new Error('O arquivo tem linhas demais. Deixe nele apenas a faca (sem arte vetorizada) e importe de novo.');
        r.linhas.push({ a, b, g }); r.grupos[g] ||= { nome, cor, trac: !!trac };
      }
    };
    return r;
  }
  const bezier = (p0, p1, p2, p3, n = 16) => Array.from({ length: n }, (_, i) => {
    const t = (i + 1) / n, u = 1 - t;
    return [0, 1].map(k => u * u * u * p0[k] + 3 * u * u * t * p1[k] + 3 * u * t * t * p2[k] + t * t * t * p3[k]);
  });
  const arco = (cx, cy, rx, ry, a0, da, rot = 0) => {
    const n = Math.max(2, Math.ceil(Math.abs(da) / (Math.PI / 30))), c = Math.cos(rot), s = Math.sin(rot);
    return Array.from({ length: n + 1 }, (_, i) => {
      const a = a0 + da * i / n, x = rx * Math.cos(a), y = ry * Math.sin(a);
      return [cx + x * c - y * s, cy + x * s + y * c];
    });
  };
  const hex = (r, g, b) => '#' + [r, g, b].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');

  /* ---------- Bibliotecas carregadas só quando necessárias ---------- */
  const prontos = {};
  function carregar(id, url) {
    return prontos[id] ||= new Promise((ok, erro) => {
      const embutido = document.getElementById('lib-' + id), s = document.createElement('script');
      if (embutido) { s.textContent = embutido.textContent; document.head.appendChild(s); ok(); }
      else if (url) { s.src = url; s.onload = ok; s.onerror = () => { delete prontos[id]; erro(new Error('Não foi possível carregar o leitor. Verifique a conexão e tente de novo.')); }; document.head.appendChild(s); }
      else erro(new Error('Este leitor não está incluído nesta cópia do aplicativo.'));
    });
  }

  /* ---------- PDF ---------- */
  async function pdf(buf, pagina) {
    const cdn = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
    await carregar('pdfworker', cdn + 'pdf.worker.min.js'); await carregar('pdf', cdn + 'pdf.min.js');
    const lib = window.pdfjsLib;
    if (lib?.GlobalWorkerOptions && !lib.GlobalWorkerOptions.workerSrc) lib.GlobalWorkerOptions.workerSrc = cdn + 'pdf.worker.min.js';
    const doc = await lib.getDocument({ data: new Uint8Array(buf), isEvalSupported: false }).promise;
    const r = coletor(); r.paginas = doc.numPages;
    const page = await doc.getPage(Math.max(1, Math.min(doc.numPages, pagina || 1)));
    const vp = page.getViewport({ scale: 1 }), k = PT * (page.userUnit || 1);
    const ops = await page.getOperatorList(), O = lib.OPS;
    let st = { m: [...vp.transform], cor: '#000000', trac: false }, pilha = [], caminhos = [];
    const risca = new Set([O.stroke, O.closeStroke, O.fillStroke, O.eoFillStroke, O.closeFillStroke, O.closeEOFillStroke]);
    const fecha = new Set([O.closeStroke, O.closeFillStroke, O.closeEOFillStroke]);
    for (let i = 0; i < ops.fnArray.length; i++) {
      const fn = ops.fnArray[i], arg = ops.argsArray[i];
      if (fn === O.save) pilha.push({ ...st });
      else if (fn === O.restore) st = pilha.pop() || st;
      else if (fn === O.transform) st.m = mat.mul(st.m, arg);
      else if (fn === O.paintFormXObjectBegin) { pilha.push({ ...st }); if (arg[0]) st.m = mat.mul(st.m, arg[0]); }
      else if (fn === O.paintFormXObjectEnd) st = pilha.pop() || st;
      else if (fn === O.setStrokeRGBColor) st.cor = typeof arg[0] === 'string' ? arg[0] : hex(arg[0], arg[1], arg[2]);
      else if (fn === O.setDash) st.trac = arg[0].length > 0;
      else if (fn === O.constructPath) {
        const [cmds, v] = arg; let j = 0, atual = null, sub = null;
        const P = () => mat.ap(st.m, [v[j++], v[j++]]).map(c => c * k);
        const novo = p => { sub = [p]; caminhos.push(sub); atual = p; };
        const vai = (...p) => { if (!sub) novo(atual || p[0]); sub.push(...p); atual = p[p.length - 1]; };
        for (const c of cmds) {
          if (c === O.moveTo) novo(P());
          else if (c === O.lineTo) vai(P());
          else if (c === O.curveTo) { const a = P(), b = P(), d = P(); vai(...bezier(atual, a, b, d)); }
          else if (c === O.curveTo2) { const b = P(), d = P(); vai(...bezier(atual, atual, b, d)); }
          else if (c === O.curveTo3) { const a = P(), d = P(); vai(...bezier(atual, a, d, d)); }
          else if (c === O.closePath) { if (sub) { vai(sub[0]); sub = null; } }
          else if (c === O.rectangle) {
            const x = v[j++], y = v[j++], w = v[j++], h = v[j++];
            const q = [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]].map(p => mat.ap(st.m, p).map(c => c * k));
            caminhos.push(q); sub = null; atual = q[0];
          }
        }
      } else if (risca.has(fn)) {
        for (const s of caminhos) r.add(fecha.has(fn) ? [...s, s[0]] : s, 'PDF', st.cor, st.trac);
        caminhos = [];
      } else if (fn === O.fill || fn === O.eoFill || fn === O.endPath) caminhos = [];
    }
    await doc.destroy();
    return r;
  }

  /* ---------- SVG ---------- */
  function dPath(d) {
    let i = 0; const subs = []; let sub = null, p = [0, 0], ini = [0, 0], ctrl = null, cmd = '', ant = '';
    const pula = () => { while (i < d.length && /[\s,]/.test(d[i])) i++; };
    const re = /[+-]?(\d*\.\d+|\d+\.?)([eE][+-]?\d+)?/y;
    const num = () => { pula(); re.lastIndex = i; const m = re.exec(d); if (!m) throw 0; i = re.lastIndex; return +m[0]; };
    const flag = () => { pula(); const c = d[i++]; if (c !== '0' && c !== '1') throw 0; return +c; };
    const vai = (...q) => { if (!sub) { sub = [p]; subs.push(sub); } sub.push(...q); p = q[q.length - 1]; };
    try {
      while (true) {
        pula(); if (i >= d.length) break;
        if (/[a-zA-Z]/.test(d[i])) cmd = d[i++]; else if (!cmd || /z/i.test(cmd)) break;
        const C = cmd.toUpperCase(), rel = cmd !== C;
        const pt = () => { const x = num(), y = num(); return rel ? [p[0] + x, p[1] + y] : [x, y]; };
        if (C === 'M') { p = pt(); ini = p; sub = [p]; subs.push(sub); cmd = rel ? 'l' : 'L'; }
        else if (C === 'L') vai(pt());
        else if (C === 'H') { const x = num(); vai([rel ? p[0] + x : x, p[1]]); }
        else if (C === 'V') { const y = num(); vai([p[0], rel ? p[1] + y : y]); }
        else if (C === 'C' || C === 'S') {
          const a = C === 'C' ? pt() : (/[CS]/.test(ant) ? [2 * p[0] - ctrl[0], 2 * p[1] - ctrl[1]] : p), b = pt(), e = pt();
          ctrl = b; vai(...bezier(p, a, b, e));
        } else if (C === 'Q' || C === 'T') {
          const q = C === 'Q' ? pt() : (/[QT]/.test(ant) ? [2 * p[0] - ctrl[0], 2 * p[1] - ctrl[1]] : p), e = pt(), s = p;
          ctrl = q; vai(...bezier(s, [s[0] + 2 / 3 * (q[0] - s[0]), s[1] + 2 / 3 * (q[1] - s[1])], [e[0] + 2 / 3 * (q[0] - e[0]), e[1] + 2 / 3 * (q[1] - e[1])], e));
        } else if (C === 'A') {
          let rx = Math.abs(num()), ry = Math.abs(num()); const rot = num() * Math.PI / 180, la = flag(), sw = flag(), e = pt();
          if (!rx || !ry) vai(e); else {
            const c = Math.cos(rot), s = Math.sin(rot), dx = (p[0] - e[0]) / 2, dy = (p[1] - e[1]) / 2, x = c * dx + s * dy, y = -s * dx + c * dy;
            const l = x * x / (rx * rx) + y * y / (ry * ry); if (l > 1) { rx *= Math.sqrt(l); ry *= Math.sqrt(l); }
            const den = rx * rx * y * y + ry * ry * x * x;
            const f = (la === sw ? -1 : 1) * Math.sqrt(Math.max(0, (rx * rx * ry * ry - den) / (den || 1)));
            const cx1 = f * rx * y / ry, cy1 = -f * ry * x / rx;
            const cx = c * cx1 - s * cy1 + (p[0] + e[0]) / 2, cy = s * cx1 + c * cy1 + (p[1] + e[1]) / 2;
            const a0 = Math.atan2((y - cy1) / ry, (x - cx1) / rx); let da = Math.atan2((-y - cy1) / ry, (-x - cx1) / rx) - a0;
            if (sw && da < 0) da += 2 * Math.PI; if (!sw && da > 0) da -= 2 * Math.PI;
            const q = arco(cx, cy, rx, ry, a0, da, rot).slice(1); q[q.length - 1] = e; vai(...q);
          }
        } else if (C === 'Z') { if (sub) { vai(ini); } p = ini; sub = null; }
        else break;
        ant = C;
      }
    } catch { /* caminho malformado: mantém o que foi lido */ }
    return subs;
  }
  function transformacao(t) {
    let m = mat.id;
    for (const [, f, args] of (t || '').matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
      const v = args.trim().split(/[\s,]+/).map(Number), rad = (v[0] || 0) * Math.PI / 180;
      let n = mat.id;
      if (f === 'matrix') n = v;
      if (f === 'translate') n = [1, 0, 0, 1, v[0], v[1] || 0];
      if (f === 'scale') n = [v[0], 0, 0, v[1] ?? v[0], 0, 0];
      if (f === 'rotate') { const r = [Math.cos(rad), Math.sin(rad), -Math.sin(rad), Math.cos(rad), 0, 0]; n = v.length > 2 ? mat.mul(mat.mul([1, 0, 0, 1, v[1], v[2]], r), [1, 0, 0, 1, -v[1], -v[2]]) : r; }
      if (f === 'skewX') n = [1, 0, Math.tan(rad), 1, 0, 0];
      if (f === 'skewY') n = [1, Math.tan(rad), 0, 1, 0, 0];
      m = mat.mul(m, n);
    }
    return m;
  }
  function svg(texto) {
    const doc = new DOMParser().parseFromString(texto, 'image/svg+xml'), raiz = doc.documentElement;
    if (raiz.localName !== 'svg' || doc.querySelector('parsererror')) throw new Error('O arquivo não é um SVG válido.');
    const unid = { mm: 1, cm: 10, in: 25.4, pt: PT, pc: PT * 12, px: 25.4 / 96, '': 25.4 / 96 };
    const vb = (raiz.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
    const w = /^([\d.]+)\s*(mm|cm|in|pt|pc|px)?$/.exec(raiz.getAttribute('width') || '');
    const px = /Adobe Illustrator/i.test(texto.slice(0, 600)) ? PT : 25.4 / 96;
    let k = px;
    if (w) { const mm = +w[1] * (w[2] && w[2] !== 'px' ? unid[w[2]] : px); k = vb.length === 4 && vb[2] ? mm / vb[2] : mm / +w[1]; }
    const regras = [];
    for (const s of doc.querySelectorAll('style'))
      for (const [, sel, corpo] of s.textContent.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^}]*)\}/g))
        sel.split(',').forEach(q => regras.push([q.trim(), corpo]));
    const decl = t => Object.fromEntries((t || '').split(';').map(x => x.split(':').map(y => y?.trim())).filter(x => x[1]));
    const cv = document.createElement('canvas').getContext('2d');
    const cor = c => { cv.fillStyle = '#000000'; cv.fillStyle = c; return String(cv.fillStyle).slice(0, 7); };
    const r = coletor(), semTraco = [];
    function visitar(el, m, herda, camada, nivel) {
      if (nivel > 40) return;
      const tag = el.localName, est = { ...herda };
      for (const a of ['stroke', 'stroke-dasharray', 'display']) if (el.hasAttribute(a)) est[a] = el.getAttribute(a);
      const classes = (el.getAttribute('class') || '').split(/\s+/);
      for (const [sel, corpo] of regras) if (sel === tag || classes.some(c => c && (sel === '.' + c || sel === `${tag}.${c}`))) Object.assign(est, decl(corpo));
      Object.assign(est, decl(el.getAttribute('style')));
      if (est.display === 'none') return;
      m = mat.mul(m, transformacao(el.getAttribute('transform')));
      const n = a => parseFloat(el.getAttribute(a)) || 0;
      if (tag === 'g') camada = el.getAttribute('inkscape:label') || el.getAttribute('data-name') || el.getAttribute('id') || camada;
      let subs = [];
      if (tag === 'path') subs = dPath(el.getAttribute('d') || '');
      if (tag === 'line') subs = [[[n('x1'), n('y1')], [n('x2'), n('y2')]]];
      if (tag === 'polyline' || tag === 'polygon') {
        const v = (el.getAttribute('points') || '').trim().split(/[\s,]+/).map(Number), q = [];
        for (let i = 0; i + 1 < v.length; i += 2) q.push([v[i], v[i + 1]]);
        if (tag === 'polygon' && q.length) q.push(q[0]); subs = [q];
      }
      if (tag === 'rect' && n('width') && n('height')) {
        const x = n('x'), y = n('y'), W = n('width'), H = n('height'), rx = Math.min(n('rx') || n('ry'), W / 2), ry = Math.min(n('ry') || rx, H / 2), h = Math.PI / 2;
        subs = rx ? [dPath(`M${x + rx} ${y}H${x + W - rx}A${rx} ${ry} 0 0 1 ${x + W} ${y + ry}V${y + H - ry}A${rx} ${ry} 0 0 1 ${x + W - rx} ${y + H}H${x + rx}A${rx} ${ry} 0 0 1 ${x} ${y + H - ry}V${y + ry}A${rx} ${ry} 0 0 1 ${x + rx} ${y}Z`)[0]]
          : [[[x, y], [x + W, y], [x + W, y + H], [x, y + H], [x, y]]];
      }
      if (tag === 'circle') subs = [arco(n('cx'), n('cy'), n('r'), n('r'), 0, 2 * Math.PI)];
      if (tag === 'ellipse') subs = [arco(n('cx'), n('cy'), n('rx'), n('ry'), 0, 2 * Math.PI)];
      if (tag === 'use') {
        const id = (el.getAttribute('href') || el.getAttribute('xlink:href') || '').slice(1), alvo = id && doc.getElementById(id);
        if (alvo) visitar(alvo, mat.mul(m, [1, 0, 0, 1, n('x'), n('y')]), est, camada, nivel + 1);
      }
      if (subs.length) {
        const t = subs.map(s => s.map(p => mat.ap(m, p).map(c => c * k)));
        const trac = est['stroke-dasharray'] && est['stroke-dasharray'] !== 'none';
        if (est.stroke && est.stroke !== 'none') t.forEach(s => r.add(s, camada, cor(est.stroke), trac));
        else semTraco.push(...t.map(s => [s, camada]));
      }
      for (const f of el.children) if (!['defs', 'clipPath', 'mask', 'pattern', 'marker', 'symbol', 'style', 'metadata'].includes(f.localName)) visitar(f, m, est, camada, nivel + 1);
    }
    visitar(raiz, mat.id, {}, 'SVG', 0);
    if (!r.linhas.length) semTraco.forEach(([s, c]) => r.add(s, c, '#000000', false));
    return r;
  }

  /* ---------- DXF e DWG (mesma estrutura de entidades) ---------- */
  const ACI = { 1: '#ff0000', 2: '#d0b000', 3: '#00a000', 4: '#00a0c0', 5: '#0000ff', 6: '#c000c0', 7: '#000000', 8: '#666666', 9: '#999999' };
  function spline(e) {
    const c = e.controlPoints || [], U = e.knots || [], p = e.degree;
    if (c.length <= p || U.length < c.length + p + 1) return (e.fitPoints || []).map(q => [q.x, q.y]);
    const W = e.weights?.length === c.length ? e.weights : null, n = Math.min(2000, c.length * 12), u0 = U[p], u1 = U[c.length], out = [];
    for (let s = 0; s <= n; s++) {
      const u = u0 + (u1 - u0) * s / n; let k = p; while (k < c.length - 1 && u >= U[k + 1]) k++;
      const d = []; for (let j = 0; j <= p; j++) { const q = c[j + k - p], w = W ? W[j + k - p] : 1; d.push([q.x * w, q.y * w, w]); }
      for (let r = 1; r <= p; r++) for (let j = p; j >= r; j--) {
        const i = j + k - p, den = U[i + p - r + 1] - U[i], a = den ? (u - U[i]) / den : 0;
        d[j] = d[j].map((v, x) => (1 - a) * d[j - 1][x] + a * v);
      }
      out.push([d[p][0] / d[p][2], d[p][1] / d[p][2]]);
    }
    return out;
  }
  function polilinha(v, fechada) {
    const out = []; const n = v.length;
    for (let i = 0; i < (fechada ? n : n - 1); i++) {
      const a = v[i], b = v[(i + 1) % n], bu = a.bulge || 0;
      if (!out.length) out.push([a.x, a.y]);
      const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
      if (Math.abs(bu) < 1e-6 || len < 1e-9) { out.push([b.x, b.y]); continue; }
      const th = 4 * Math.atan(bu), off = (1 - bu * bu) / (4 * bu), cx = (a.x + b.x) / 2 - dy * off, cy = (a.y + b.y) / 2 + dx * off;
      const R = Math.hypot(a.x - cx, a.y - cy), q = arco(cx, cy, R, R, Math.atan2(a.y - cy, a.x - cx), th).slice(1);
      q[q.length - 1] = [b.x, b.y]; out.push(...q);
    }
    return out;
  }
  function entidades(lista, blocos, camadas, unidade, dwg) {
    const r = coletor(), ignoradas = {};
    const U = { 1: 25.4, 2: 304.8, 4: 1, 5: 10, 6: 1000, 8: 0.0000254, 9: 0.0254, 10: 914.4, 14: 100 }[unidade];
    if (!U) r.avisos.push('O arquivo não informa a unidade. Foi usado milímetro; confira a largura total.');
    const k = U || 1;
    function andar(ents, m, pai, nivel) {
      for (const e of ents) {
        if (e.isInPaperSpace || e.isVisible === false) continue;
        const camada = (e.layer === '0' && pai?.layer) || e.layer || '0', L = camadas[camada] || {};
        if (L.off || L.frozen) continue;
        let ci = e.colorIndex ?? 256; if (ci === 0) ci = pai?.ci ?? 7; if (ci === 256) ci = Math.abs(L.colorIndex ?? 7);
        const cor = ACI[ci] || (e.color > 0 && e.color < 16777215 ? '#' + e.color.toString(16).padStart(6, '0') : '#555555');
        const tipoL = e.lineType && !/bylayer|byblock/i.test(e.lineType) ? e.lineType : L.lineType || '';
        const trac = /dash|hidden|trac|center|dot|vinco/i.test(tipoL);
        const flip = e.extrusionDirection?.z < -0.5;
        const sai = (pts, ocs) => r.add(pts.map(p => { const q = mat.ap(m, ocs && flip ? [-p[0], p[1]] : p); return [q[0] * k, -q[1] * k]; }), camada, cor, trac);
        const t = e.type;
        if (t === 'LINE') sai([[e.startPoint.x, e.startPoint.y], [e.endPoint.x, e.endPoint.y]]);
        else if (t === 'CIRCLE') sai(arco(e.center.x, e.center.y, e.radius, e.radius, 0, 2 * Math.PI), true);
        else if (t === 'ARC') { let da = e.endAngle - e.startAngle; while (da <= 0) da += 2 * Math.PI; sai(arco(e.center.x, e.center.y, e.radius, e.radius, e.startAngle, da), true); }
        else if (t === 'ELLIPSE') {
          const M = e.majorAxisEndPoint, R = Math.hypot(M.x, M.y); let da = e.endAngle - e.startAngle; while (da <= 1e-9) da += 2 * Math.PI;
          sai(arco(e.center.x, e.center.y, R, R * e.axisRatio * (flip ? -1 : 1), e.startAngle, da, Math.atan2(M.y, M.x)));
        } else if (t === 'LWPOLYLINE') sai(polilinha(e.vertices, e.flag & (dwg ? 512 : 1)), true);
        else if (t === 'POLYLINE2D') sai(polilinha(e.vertices, e.flag & 1), true);
        else if (t === 'SPLINE') sai(spline(e));
        else if (t === 'INSERT' && blocos[e.name] && nivel < 8) {
          const b = blocos[e.name], c = Math.cos(e.rotation || 0), s = Math.sin(e.rotation || 0), p = e.insertionPoint;
          let n = mat.mul([c, s, -s, c, (flip ? -p.x : p.x), p.y], [(e.xScale || 1) * (flip ? -1 : 1), 0, 0, e.yScale || 1, 0, 0]);
          n = mat.mul(n, [1, 0, 0, 1, -(b.base?.x || 0), -(b.base?.y || 0)]);
          andar(b.entidades, mat.mul(m, n), { layer: camada, ci }, nivel + 1);
        } else if (!['TEXT', 'MTEXT', 'DIMENSION', 'HATCH', 'VIEWPORT', 'ATTDEF', 'ATTRIB', 'POINT'].includes(t)) ignoradas[t] = (ignoradas[t] || 0) + 1;
      }
    }
    andar(lista, mat.id, null, 0);
    const ig = Object.entries(ignoradas).map(([t, n]) => `${t} (${n})`);
    if (ig.length) r.avisos.push(`Elementos não lidos: ${ig.join(', ')}.`);
    return r;
  }
  function dxf(texto) {
    if (texto.startsWith('AutoCAD Binary DXF')) throw new Error('DXF binário não é lido. Salve como DXF ASCII.');
    const l = texto.split(/\r\n|\r|\n/), pares = [];
    for (let i = 0; i + 1 < l.length; i += 2) pares.push([parseInt(l[i], 10), l[i + 1].trim()]);
    const blocos = {}, camadas = {}, ents = []; let unidade = 0, sec = '', bloco = null, poli = null;
    let i = 0;
    const registro = () => { const g = []; i++; while (i < pares.length && pares[i][0] !== 0) g.push(pares[i++]); return g; };
    while (i < pares.length) {
      const [c, v] = pares[i];
      if (c === 9 && v === '$INSUNITS') { unidade = +pares[i + 1][1]; i += 2; continue; }
      if (c !== 0) { i++; continue; }
      const g = registro();
      const s = n => g.find(x => x[0] === n)?.[1], f = (n, d = 0) => { const q = s(n); return q === undefined ? d : +q; };
      const P = (x, y) => ({ x: f(x), y: f(y) });
      if (v === 'SECTION') { sec = s(2); if (sec === 'HEADER') { const u = g.findIndex(x => x[0] === 9 && x[1] === '$INSUNITS'); if (u >= 0) unidade = +g[u + 1][1]; } continue; }
      if (v === 'LAYER' && sec === 'TABLES') { camadas[s(2)] = { colorIndex: f(62, 7), lineType: s(6) || '', off: f(62, 7) < 0, frozen: !!(f(70) & 1) }; continue; }
      if (v === 'ENDSEC' || v === 'EOF') { sec = ''; continue; }
      if (sec !== 'BLOCKS' && sec !== 'ENTITIES') continue;
      if (v === 'BLOCK') { bloco = blocos[s(2)] = { base: P(10, 20), entidades: [] }; continue; }
      if (v === 'ENDBLK') { bloco = null; continue; }
      if (v === 'VERTEX') { if (poli && !(f(70) & 16)) poli.vertices.push({ ...P(10, 20), bulge: f(42) }); continue; }
      if (v === 'SEQEND') { poli = null; continue; }
      const e = { type: v, layer: s(8) || '0', colorIndex: f(62, 256), lineType: s(6) || '', isInPaperSpace: f(67) === 1 && sec === 'ENTITIES', extrusionDirection: { z: f(230, 1) } };
      if (v === 'LINE') Object.assign(e, { startPoint: P(10, 20), endPoint: P(11, 21) });
      if (v === 'CIRCLE' || v === 'ARC') Object.assign(e, { center: P(10, 20), radius: f(40), startAngle: f(50) * Math.PI / 180, endAngle: f(51) * Math.PI / 180 });
      if (v === 'ELLIPSE') Object.assign(e, { center: P(10, 20), majorAxisEndPoint: P(11, 21), axisRatio: f(40, 1), startAngle: f(41), endAngle: f(42, 2 * Math.PI) });
      if (v === 'LWPOLYLINE') { e.flag = f(70); e.vertices = []; for (const [n, q] of g) { if (n === 10) e.vertices.push({ x: +q, y: 0, bulge: 0 }); const u = e.vertices[e.vertices.length - 1]; if (u && n === 20) u.y = +q; if (u && n === 42) u.bulge = +q; } }
      if (v === 'POLYLINE') { Object.assign(e, { type: 'POLYLINE2D', flag: f(70), vertices: [] }); poli = e; }
      if (v === 'SPLINE') {
        const lista = (a, b) => { const o = []; for (const [n, q] of g) { if (n === a) o.push({ x: +q, y: 0 }); if (n === b && o.length) o[o.length - 1].y = +q; } return o; };
        Object.assign(e, { degree: f(71, 3), knots: g.filter(x => x[0] === 40).map(x => +x[1]), weights: g.filter(x => x[0] === 41).map(x => +x[1]), controlPoints: lista(10, 20), fitPoints: lista(11, 21) });
      }
      if (v === 'INSERT') Object.assign(e, { name: s(2), insertionPoint: P(10, 20), xScale: f(41, 1), yScale: f(42, 1), rotation: f(50) * Math.PI / 180 });
      (bloco ? bloco.entidades : ents).push(e);
    }
    if (!ents.length) throw new Error('Não encontrei desenho neste DXF.');
    return entidades(ents, blocos, camadas, unidade, false);
  }
  async function dwg(buf) {
    await carregar('dwg');
    const el = document.getElementById('wasm-dwg');
    if (!el || !window.DecompressionStream) throw new Error('Este navegador não consegue abrir DWG. Salve a faca como DXF ou atualize o navegador.');
    const gz = Uint8Array.from(atob(el.textContent.trim()), c => c.charCodeAt(0));
    const wasm = await new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    let db;
    try { db = await window.LeitorDWG(wasm, buf); }
    catch (e) { throw new Error(/CompileError|Content Security|WebAssembly/i.test(String(e)) ? 'Esta visualização bloqueia o leitor de DWG. Use o arquivo do aplicativo no computador.' : 'Não foi possível ler este DWG. Salve como DXF ou como DWG 2018 ou anterior.'); }
    const blocos = {}; let modelo = null;
    for (const b of db.tables.BLOCK_RECORD.entries) { blocos[b.name] = { base: b.basePoint, entidades: b.entities || [] }; if (/^\*model_space$/i.test(b.name)) modelo = b.entities; }
    const camadas = {}; for (const c of db.tables.LAYER.entries) camadas[c.name] = c;
    return entidades(modelo?.length ? modelo : db.entities, blocos, camadas, db.header.INSUNITS, true);
  }

  return {
    async ler(arquivo, pagina) {
      const ext = arquivo.name.split('.').pop().toLowerCase();
      if (arquivo.size > 40e6) throw new Error('O arquivo passa de 40 MB. Deixe nele apenas a faca.');
      let r;
      if (ext === 'pdf' || ext === 'ai') r = await pdf(await arquivo.arrayBuffer(), pagina);
      else if (ext === 'svg') r = svg(await arquivo.text());
      else if (ext === 'dxf') r = dxf(await arquivo.text());
      else if (ext === 'dwg') r = await dwg(await arquivo.arrayBuffer());
      else throw new Error('Formato não aceito. Envie PDF, SVG, DXF ou DWG.');
      if (!r.linhas.length) throw new Error('Não encontrei linhas vetoriais. Se a faca for uma imagem escaneada, ela precisa ser vetorizada antes.');
      return r;
    }
  };
})();
