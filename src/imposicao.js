/* Motor de Imposição Inteligente e Otimização de Folha (estilo ArtiosCAD / Prinect).
   Coordenadas em mm: X para direita, Y para baixo. Pinça na borda inferior (Y máximo). */

const Imposicao = (() => {
  const FOLHAS_PADRAO = [
    { id: 'bb', nome: 'BB / B1 Brasil (660 × 960 mm)', w: 960, h: 660 },
    { id: 'b1', nome: 'B1 Cheio (700 × 1000 mm)', w: 1000, h: 700 },
    { id: '64x88', nome: 'Folha 640 × 880 mm', w: 880, h: 640 },
    { id: 'b2', nome: 'B2 / Meia Folha (500 × 700 mm)', w: 700, h: 500 },
    { id: 'mbb', nome: 'Meia BB (480 × 660 mm)', w: 660, h: 480 },
    { id: 'sra3p', nome: 'SRA3+ Digital (330 × 480 mm)', w: 480, h: 330 },
    { id: 'sra3', nome: 'SRA3 (320 × 450 mm)', w: 450, h: 320 },
    { id: 'b0', nome: 'B0 Cartonagem (1000 × 1400 mm)', w: 1400, h: 1000 },
    { id: 'ond', nome: 'Chapa Ondulado (800 × 1200 mm)', w: 1200, h: 800 },
    { id: 'custom', nome: 'Personalizado', w: 960, h: 660 }
  ];

  /* Simplificação Douglas-Peucker para acelerar colisão mantendo precisão sub-milimétrica */
  function simplificar(pts, tol = 0.25) {
    if (pts.length <= 4) return pts;
    const sq = tol * tol;
    const distSeg = (p, a, b) => {
      let x = a[0], y = a[1], dx = b[0] - x, dy = b[1] - y;
      if (dx || dy) {
        const t = ((p[0] - x) * dx + (p[1] - y) * dy) / (dx * dx + dy * dy);
        if (t > 1) { x = b[0]; y = b[1]; }
        else if (t > 0) { x += dx * t; y += dy * t; }
      }
      return (p[0] - x) ** 2 + (p[1] - y) ** 2;
    };
    const keep = new Uint8Array(pts.length);
    keep[0] = keep[pts.length - 1] = 1;
    const stack = [[0, pts.length - 1]];
    while (stack.length) {
      const [i, j] = stack.pop();
      let maxD = 0, idx = -1;
      for (let k = i + 1; k < j; k++) {
        const d = distSeg(pts[k], pts[i], pts[j]);
        if (d > maxD) { maxD = d; idx = k; }
      }
      if (maxD > sq && idx > 0) { keep[idx] = 1; stack.push([i, idx], [idx, j]); }
    }
    const out = pts.filter((_, i) => keep[i]);
    return out.length >= 3 ? out : pts;
  }

  function polyMeta(pts) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, signed2 = 0, cx = 0, cy = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      minX = Math.min(minX, a[0]); minY = Math.min(minY, a[1]);
      maxX = Math.max(maxX, a[0]); maxY = Math.max(maxY, a[1]);
      const cr = a[0] * b[1] - b[0] * a[1];
      signed2 += cr;
      cx += (a[0] + b[0]) * cr;
      cy += (a[1] + b[1]) * cr;
    }
    const area = Math.abs(signed2) / 2;
    if (area > 1e-6) {
      const f = 1 / (3 * signed2);
      cx *= f; cy *= f;
    } else {
      cx = (minX + maxX) / 2; cy = (minY + maxY) / 2;
    }
    const isRect = pts.length === 4 && Math.abs(area - (maxX - minX) * (maxY - minY)) < 0.05;
    return { pts, minX, minY, maxX, maxY, area, cx, cy, isRect };
  }

  /* Transforma um ponto (x, y) da caixa normalizada (0..w0, 0..h0) para ângulo 0/90/180/270 */
  function rotPt(x, y, w0, h0, ang) {
    if (ang === 90) return [h0 - y, x];
    if (ang === 180) return [w0 - x, h0 - y];
    if (ang === 270) return [y, w0 - x];
    return [x, y];
  }

  /* Prepara peça normalizada com suas 4 orientações ortogonais e comprimentos de corte/vinco */
  function prepararPeca(paineis, geo, desenhos = []) {
    if (!paineis?.length || !geo) return null;
    const bx = geo.bbox.x, by = geo.bbox.y, w0 = geo.bbox.w, h0 = geo.bbox.h;
    if (!(w0 > 0 && h0 > 0)) return null;

    const shift = ([x, y]) => [x - bx, y - by];
    const basePolys = paineis.map(p => simplificar(p.pts.map(shift), 1.0)).filter(pts => pts.length >= 3);
    const cuts = geo.cortes.map(([a, b]) => [shift(a), shift(b)]);
    const creases = geo.vincos.map(([a, b]) => [shift(a), shift(b)]);
    const perfs = (geo.picotes || []).map(([a, b]) => [shift(a), shift(b)]);

    /* Inclui desenhos manuais em corte/vinco na exportação da folha */
    for (const d of desenhos) {
      if (d.camada === 'note') continue;
      const dst = d.camada === 'cut' ? cuts : creases;
      if (d.tipo === 'line') dst.push([shift(d.a), shift(d.b)]);
      else if (d.tipo === 'rect') {
        const p = [shift(d.a), shift([d.b[0], d.a[1]]), shift(d.b), shift([d.a[0], d.b[1]])];
        for (let i = 0; i < 4; i++) dst.push([p[i], p[(i + 1) % 4]]);
      } else if (d.tipo === 'circle') {
        const c = shift(d.a), r = Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1]), N = 24;
        for (let i = 0; i < N; i++) {
          const a1 = i / N * Math.PI * 2, a2 = (i + 1) / N * Math.PI * 2;
          dst.push([[c[0] + r * Math.cos(a1), c[1] + r * Math.sin(a1)], [c[0] + r * Math.cos(a2), c[1] + r * Math.sin(a2)]]);
        }
      }
    }

    const lenSum = list => list.reduce((s, [a, b]) => s + Math.hypot(b[0] - a[0], b[1] - a[1]), 0);
    const orientacoes = {};
    for (const ang of [0, 90, 180, 270]) {
      const w = ang % 180 ? h0 : w0, h = ang % 180 ? w0 : h0;
      const tr = ([x, y]) => rotPt(x, y, w0, h0, ang);
      orientacoes[ang] = {
        ang, w, h,
        polys: basePolys.map(pts => polyMeta(pts.map(tr))),
        rawPolys: paineis.map(p => p.pts.map(q => tr(shift(q)))),
        cuts: cuts.map(([a, b]) => [tr(a), tr(b)]),
        creases: creases.map(([a, b]) => [tr(a), tr(b)]),
        perfs: perfs.map(([a, b]) => [tr(a), tr(b)])
      };
    }
    return {
      w0, h0, area: geo.area,
      cutLen: lenSum(cuts), creaseLen: lenSum(creases),
      orientacoes
    };
  }

  /* ---------- Geometria exata de colisão e distância entre polígonos ---------- */
  function pointInPolyStrict(px, py, pts) {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const ax = pts[i][0], ay = pts[i][1], bx = pts[j][0], by = pts[j][1];
      /* Se o ponto cai em cima da borda, não conta como estritamente interno */
      const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
      if (l2 > 1e-9) {
        const t = ((px - ax) * dx + (py - ay) * dy) / l2;
        if (t >= -1e-4 && t <= 1 + 1e-4 && Math.abs((px - ax) * dy - (py - ay) * dx) <= 1e-3 * Math.sqrt(l2)) return false;
      }
      if ((ay > py) !== (by > py) && px < (bx - ax) * (py - ay) / (by - ay) + ax) inside = !inside;
    }
    return inside;
  }

  function segProperCross(ax, ay, bx, by, cx, cy, dx, dy) {
    const abx = bx - ax, aby = by - ay, cdx = dx - cx, cdy = dy - cy;
    const den = abx * cdy - aby * cdx;
    if (Math.abs(den) < 1e-9) return false;
    const acx = cx - ax, acy = cy - ay;
    const t = (acx * cdy - acy * cdx) / den;
    const u = (acx * aby - acy * abx) / den;
    return t > 1e-4 && t < 1 - 1e-4 && u > 1e-4 && u < 1 - 1e-4;
  }

  function segDistSq(ax, ay, bx, by, cx, cy, dx, dy) {
    const ptSeg = (px, py, x1, y1, x2, y2) => {
      const vx = x2 - x1, vy = y2 - y1, l2 = vx * vx + vy * vy;
      const t = l2 > 1e-12 ? Math.max(0, Math.min(1, ((px - x1) * vx + (py - y1) * vy) / l2)) : 0;
      const dx_ = px - (x1 + vx * t), dy_ = py - (y1 + vy * t);
      return dx_ * dx_ + dy_ * dy_;
    };
    return Math.min(
      ptSeg(ax, ay, cx, cy, dx, dy), ptSeg(bx, by, cx, cy, dx, dy),
      ptSeg(cx, cy, ax, ay, bx, by), ptSeg(dx, dy, ax, ay, bx, by)
    );
  }

  function polysConflict(A, dxA, dyA, B, dxB, dyB, gap) {
    const ox = dxB - dxA, oy = dyB - dyA;
    const bx0 = B.minX + ox, bx1 = B.maxX + ox, by0 = B.minY + oy, by1 = B.maxY + oy;
    const tol = gap - 1e-3;
    if (A.maxX + tol <= bx0 || bx1 + tol <= A.minX ||
        A.maxY + tol <= by0 || by1 + tol <= A.minY) return false;
    if (A.isRect && B.isRect) {
      const dx = Math.max(0, bx0 - A.maxX, A.minX - bx1);
      const dy = Math.max(0, by0 - A.maxY, A.minY - by1);
      if (dx === 0 && dy === 0) return A.maxX > bx0 + 1e-3 && bx1 > A.minX + 1e-3 && A.maxY > by0 + 1e-3 && by1 > A.minY + 1e-3;
      return gap > 1e-3 && (dx * dx + dy * dy) < tol * tol;
    }

    const pa = A.pts, pb = B.pts;
    /* 1. Sobreposição de interior (mesmo se gap === 0) */
    if (pointInPolyStrict(A.cx - ox, A.cy - oy, pb) || pointInPolyStrict(B.cx + ox, B.cy + oy, pa)) return true;
    for (let i = 0; i < pa.length; i++) {
      const a1 = pa[i], a2 = pa[(i + 1) % pa.length];
      if (pointInPolyStrict((a1[0] + a2[0]) / 2 - ox, (a1[1] + a2[1]) / 2 - oy, pb)) return true;
      if (pointInPolyStrict(a1[0] - ox, a1[1] - oy, pb)) return true;
    }
    for (let j = 0; j < pb.length; j++) {
      const b1 = pb[j], b2 = pb[(j + 1) % pb.length];
      if (pointInPolyStrict((b1[0] + b2[0]) / 2 + ox, (b1[1] + b2[1]) / 2 + oy, pa)) return true;
      if (pointInPolyStrict(b1[0] + ox, b1[1] + oy, pa)) return true;
    }
    /* 2. Cruzamento próprio de arestas ou distância < gap */
    const gapSq = gap > 1e-3 ? (gap - 1e-3) ** 2 : 0;
    for (let i = 0; i < pa.length; i++) {
      const a1 = pa[i], a2 = pa[(i + 1) % pa.length];
      const ax = a1[0], ay = a1[1], bx = a2[0], by = a2[1];
      for (let j = 0; j < pb.length; j++) {
        const b1 = pb[j], b2 = pb[(j + 1) % pb.length];
        const cx = b1[0] + ox, cy = b1[1] + oy, dx = b2[0] + ox, dy = b2[1] + oy;
        if (segProperCross(ax, ay, bx, by, cx, cy, dx, dy)) return true;
        if (gapSq > 0 && segDistSq(ax, ay, bx, by, cx, cy, dx, dy) < gapSq) return true;
      }
    }
    return false;
  }

  function shapesCollide(S1, x1, y1, S2, x2, y2, gap) {
    const tol = gap - 1e-3;
    if (x1 + S1.w + tol <= x2 || x2 + S2.w + tol <= x1 ||
        y1 + S1.h + tol <= y2 || y2 + S2.h + tol <= y1) return false;
    for (const A of S1.polys)
      for (const B of S2.polys)
        if (polysConflict(A, x1, y1, B, x2, y2, gap)) return true;
    return false;
  }

  function groupCollides(items, S, x, y, gap) {
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (shapesCollide(it.s, it.x, it.y, S, x, y, gap)) return true;
    }
    return false;
  }

  /* Encontra o menor deslocamento válido garantindo que o retorno 'a' esteja sempre livre de colisão */
  function minValidPos(testFn, loFree, hiColl) {
    let a = loFree, b = hiColl;
    for (let i = 0; i < 12; i++) {
      const m = (a + b) / 2;
      if (testFn(m)) b = m;
      else a = m;
    }
    return a;
  }

  /* Desliza movGroup contra fixGroup ao longo de um eixo (dx ou dy) encontrando o menor passo positivo >= start */
  function minStepGroup(fixGroup, movGroup, axis, fixOffset, gap, maxSpan) {
    const test = d => {
      const ox = axis === 'x' ? d : fixOffset, oy = axis === 'y' ? d : fixOffset;
      for (const m of movGroup) if (groupCollides(fixGroup, m.s, m.x + ox, m.y + oy, gap)) return true;
      return false;
    };
    const coarse = Math.max(1.5, maxSpan / 28);
    let d = 0, lastColl = -1;
    while (d <= maxSpan + coarse) {
      if (test(d)) lastColl = d;
      else if (lastColl >= 0 || d === 0) break;
      d += coarse;
    }
    if (lastColl < 0) return 0;
    return minValidPos(test, d, lastColl);
  }

  /* Encontra o menor passo periódico para repetir uma linha horizontalmente */
  function stepRowX(S, gap) {
    return minStepGroup([{ s: S, x: 0, y: 0 }], [{ s: S, x: 0, y: 0 }], 'x', 0, gap, S.w + gap);
  }

  /* Encontra todos os contatos apertados possíveis de S2 (ang2) ao redor de S1 (ang1) em (0, 0) */
  function findTightPairs(S1, S2, gap) {
    const cand = [];
    const stepY = Math.max(4, (S1.h + S2.h) / 22);
    const stepX = Math.max(4, (S1.w + S2.w) / 22);
    const xBound = S1.w + gap + 0.5, xNegBound = -S2.w - gap - 0.5;
    const yBound = S1.h + gap + 0.5, yNegBound = -S2.h - gap - 0.5;

    const record = (dx, dy) => {
      const minX = Math.min(0, dx), maxX = Math.max(S1.w, dx + S2.w);
      const minY = Math.min(0, dy), maxY = Math.max(S1.h, dy + S2.h);
      const w = maxX - minX, h = maxY - minY;
      cand.push({
        items: [
          { s: S1, x: -minX, y: -minY },
          { s: S2, x: dx - minX, y: dy - minY }
        ],
        w, h, area: w * h
      });
    };

    /* Deduplica coordenadas preservando alinhamentos estruturais exatos */
    const addSample = (map, v, lo, hi, q = 1.0) => {
      if (v < lo || v > hi) return;
      const k = Math.round(v / q);
      if (!map.has(k)) map.set(k, +v.toFixed(2));
    };

    const yMap = new Map();
    [0, S1.h - S2.h, S1.h + gap, -S2.h - gap].forEach(v => addSample(yMap, v, yNegBound - 1, yBound + 1, 0.25));
    for (const p1 of S1.polys) for (const p2 of S2.polys) {
      addSample(yMap, p1.minY - p2.maxY - gap, yNegBound - 1, yBound + 1, 0.5);
      addSample(yMap, p1.maxY - p2.minY + gap, yNegBound - 1, yBound + 1, 0.5);
    }
    for (let y = -S2.h; y <= S1.h; y += stepY) addSample(yMap, y, yNegBound - 1, yBound + 1, 1.5);
    for (const dy of yMap.values()) {
      let prevX = xNegBound - stepX, prevC = false;
      for (let x = xNegBound; x <= xBound; x += stepX) {
        const c = shapesCollide(S1, 0, 0, S2, x, dy, gap);
        if (!c && prevC) record(minValidPos(v => shapesCollide(S1, 0, 0, S2, v, dy, gap), x, prevX), dy);
        if (c && !prevC && x > xNegBound) record(minValidPos(v => shapesCollide(S1, 0, 0, S2, v, dy, gap), prevX, x), dy);
        prevX = x; prevC = c;
      }
      if (prevC) record(xBound, dy);
    }

    const xMap = new Map();
    [0, S1.w - S2.w, S1.w + gap, -S2.w - gap].forEach(v => addSample(xMap, v, xNegBound - 1, xBound + 1, 0.25));
    for (const p1 of S1.polys) for (const p2 of S2.polys) {
      addSample(xMap, p1.minX - p2.maxX - gap, xNegBound - 1, xBound + 1, 0.5);
      addSample(xMap, p1.maxX - p2.minX + gap, xNegBound - 1, xBound + 1, 0.5);
    }
    for (let x = -S2.w; x <= S1.w; x += stepX) addSample(xMap, x, xNegBound - 1, xBound + 1, 1.5);
    for (const dx of xMap.values()) {
      let prevY = yNegBound - stepY, prevC = false;
      for (let y = yNegBound; y <= yBound; y += stepY) {
        const c = shapesCollide(S1, 0, 0, S2, dx, y, gap);
        if (!c && prevC) record(dx, minValidPos(v => shapesCollide(S1, 0, 0, S2, dx, v, gap), y, prevY));
        if (c && !prevC && y > yNegBound) record(dx, minValidPos(v => shapesCollide(S1, 0, 0, S2, dx, v, gap), prevY, y));
        prevY = y; prevC = c;
      }
    }

    /* Seleciona até 12 candidatos diversos: menor área, menor largura e menor altura */
    const top = [];
    const pick = (list, n) => {
      let added = 0;
      for (const c of list) {
        const dup = top.some(t => Math.abs(t.items[1].x - t.items[0].x - (c.items[1].x - c.items[0].x)) < 3 &&
          Math.abs(t.items[1].y - t.items[0].y - (c.items[1].y - c.items[0].y)) < 3);
        if (!dup) { top.push(c); if (++added >= n) break; }
      }
    };
    pick([...cand].sort((a, b) => a.area - b.area), 5);
    pick([...cand].sort((a, b) => a.w - b.w || a.h - b.h), 4);
    pick([...cand].sort((a, b) => a.h - b.h || a.w - b.w), 3);
    return top;
  }

  /* Repete uma unidade (1 peça ou par) em grade periódica com defasagem e coleta todas as peças que cabem na área útil */
  function tileUnit(unitItems, stepX, stepY, shiftX, shiftY, uw, uh, ux0, uy0) {
    const out = [];
    const maxR = Math.ceil((uh + stepY * 2) / Math.max(1, stepY)) + 1;
    const maxC = Math.ceil((uw + stepX * 2) / Math.max(1, stepX)) + 2;
    for (let r = -1; r <= maxR; r++) {
      const rowShiftX = r % 2 !== 0 ? shiftX : 0;
      for (let c = -2; c <= maxC; c++) {
        const colShiftY = c % 2 !== 0 ? shiftY : 0;
        const bx = c * stepX + rowShiftX;
        const by = r * stepY + colShiftY;
        for (const it of unitItems) {
          const x = bx + it.x, y = by + it.y;
          if (x >= -0.05 && y >= -0.05 && x + it.s.w <= uw + 0.05 && y + it.s.h <= uh + 0.05) {
            out.push({ s: it.s, x: ux0 + x, y: uy0 + y });
          }
        }
      }
    }
    return out;
  }

  /* Tenta encaixar peças extras nas bordas livres (aproveitamento misto ou pocket fill) */
  function greedyFill(existing, orients, uw, uh, ux0, uy0, gap) {
    const res = existing.map(p => ({ ...p }));
    const step = Math.max(14, Math.min(...orients.map(o => Math.min(o.w, o.h))) / 3.5);
    for (const S of orients) {
      if (S.w > uw + 0.05 || S.h > uh + 0.05) continue;
      for (let y = uy0 + uh - S.h; y >= uy0 - 0.01; y -= step) {
        for (let x = ux0; x <= ux0 + uw - S.w + 0.01; x += step) {
          if (!groupCollides(res, S, x, y, gap)) {
            let fx = x, fy = y;
            for (const d of [8, 2, 0.5]) {
              while (fy + d <= uy0 + uh - S.h && !groupCollides(res, S, fx, fy + d, gap)) fy += d;
              while (fx - d >= ux0 && !groupCollides(res, S, fx - d, fy, gap)) fx -= d;
            }
            res.push({ s: S, x: fx, y: fy });
          }
        }
      }
    }
    return res;
  }

  /* Centraliza horizontalmente o conjunto dentro da área útil e encosta na pinça (ou centraliza verticalmente) */
  function alignPlacements(list, ux0, uy0, uw, uh, centerVert) {
    if (!list.length) return list;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const p of list) {
      minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x + p.s.w);
      minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y + p.s.h);
    }
    const dx = ux0 + (uw - (maxX - minX)) / 2 - minX;
    const dy = centerVert ? (uy0 + (uh - (maxY - minY)) / 2 - minY) : (uy0 + uh - maxY);
    return list.map(p => ({ ...p, x: p.x + dx, y: p.y + dy }));
  }

  /* Desduplicação de segmentos colineares sobrepostos (para faca única / economia de corte) */
  function mesclarSegmentos(segs, tol = 0.08) {
    const grupos = new Map(), unicos = [];
    for (const [a, b] of segs) {
      let dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
      if (len < 1e-4) continue;
      let ux = dx / len, uy = dy / len;
      if (ux < -1e-6 || (Math.abs(ux) <= 1e-6 && uy < 0)) { ux = -ux; uy = -uy; }
      const ang = Math.round(Math.atan2(uy, ux) * 1800);
      const off = ux * a[1] - uy * a[0];
      let g = null;
      for (const da of [0, -1, 1]) {
        for (const cand of grupos.get(ang + da) || []) {
          if (Math.abs(ux * a[1] - uy * a[0] - cand.off) < tol && Math.abs(ux * b[1] - uy * b[0] - cand.off) < tol) {
            g = cand; break;
          }
        }
        if (g) break;
      }
      if (!g) {
        g = { ux, uy, off, items: [] };
        if (!grupos.has(ang)) grupos.set(ang, []);
        grupos.get(ang).push(g);
      }
      const ta = a[0] * g.ux + a[1] * g.uy, tb = b[0] * g.ux + b[1] * g.uy;
      g.items.push(ta <= tb ? [ta, tb, a, b] : [tb, ta, b, a]);
    }
    for (const lista of grupos.values()) {
      for (const g of lista) {
        g.items.sort((u, v) => u[0] - v[0]);
        let cur = null;
        for (const [t0, t1, p0, p1] of g.items) {
          if (cur && t0 <= cur.t1 + tol) {
            if (t1 > cur.t1) { cur.t1 = t1; cur.b = p1; }
          } else {
            if (cur) unicos.push([cur.a, cur.b]);
            cur = { t0, t1, a: p0, b: p1 };
          }
        }
        if (cur) unicos.push([cur.a, cur.b]);
      }
    }
    return unicos;
  }

  /* Calcula métricas reais da folha imposta (mesclagem de cortes pesados feita sob demanda no top ranking) */
  function avaliarLayout(id, titulo, desc, peca, poses, cfg, calcularDedup = false) {
    const areaFolha = cfg.sheetW * cfg.sheetH;
    const areaUtil = (cfg.sheetW - cfg.margL - cfg.margR) * (cfg.sheetH - cfg.margT - cfg.gripper);
    const count = poses.length;
    const areaPecas = count * peca.area;
    const aprov = areaFolha > 0 ? (areaPecas / areaFolha) * 100 : 0;
    const aprovUtil = areaUtil > 0 ? (areaPecas / areaUtil) * 100 : 0;
    let rawCutLen = count * peca.cutLen, mergedCutLen = rawCutLen;
    if (calcularDedup && cfg.dedup && count > 0) {
      const allCuts = [];
      for (const p of poses) for (const [a, b] of p.s.cuts) allCuts.push([[a[0] + p.x, a[1] + p.y], [b[0] + p.x, b[1] + p.y]]);
      const merged = mesclarSegmentos(allCuts);
      mergedCutLen = merged.reduce((s, [a, b]) => s + Math.hypot(b[0] - a[0], b[1] - a[1]), 0);
    }
    const bbox = poses.reduce((b, p) => ({
      x0: Math.min(b.x0, p.x), y0: Math.min(b.y0, p.y),
      x1: Math.max(b.x1, p.x + p.s.w), y1: Math.max(b.y1, p.y + p.s.h)
    }), { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
    return {
      id, titulo, desc, count, poses, aprov, aprovUtil,
      rawCutLen, mergedCutLen, creaseLen: count * peca.creaseLen,
      bbox
    };
  }

  /* Executa todas as estratégias industriais e devolve o ranking ordenado */
  function otimizar(peca, cfg, comNearMiss = true, cache = new Map()) {
    const uw = cfg.sheetW - cfg.margL - cfg.margR;
    const uh = cfg.sheetH - cfg.margT - cfg.gripper;
    const ux0 = cfg.margL, uy0 = cfg.margT;
    if (!peca || uw <= 1 || uh <= 1) return { layouts: [], nearMiss: null };

    const allowed = cfg.grain === '0_only' ? [0]
      : cfg.grain === '0_180' ? [0, 180]
      : cfg.grain === '90_270' ? [90, 270]
      : [0, 90, 180, 270];
    const gap = Math.max(0, cfg.gap);
    const layouts = [];
    const getPairs = (a1, a2) => {
      const key = `${a1},${a2},${gap.toFixed(2)}`;
      if (!cache.has(key)) cache.set(key, findTightPairs(peca.orientacoes[a1], peca.orientacoes[a2], gap));
      return cache.get(key);
    };

    const pushLayout = (id, titulo, desc, rawPoses) => {
      if (!rawPoses.length) return;
      const aligned = alignPlacements(rawPoses, ux0, uy0, uw, uh, cfg.centerVert);
      layouts.push(avaliarLayout(id, titulo, desc, peca, aligned, cfg, false));
    };

    /* 1. Grade Reta & Escalonada para cada ângulo permitido (0° e 90°) */
    for (const ang of allowed.filter(a => a === 0 || a === 90)) {
      const S = peca.orientacoes[ang];
      const sx = stepRowX(S, gap);
      const sySimple = minStepGroup([{ s: S, x: 0, y: 0 }], [{ s: S, x: 0, y: 0 }], 'y', 0, gap, S.h + gap);
      const cols = Math.floor((uw - S.w + 0.05) / sx) + 1;
      const rows = Math.floor((uh - S.h + 0.05) / sySimple) + 1;
      if (cols > 0 && rows > 0) {
        pushLayout(`grid_${ang}`, `Grade reta ${ang}°`, `${cols} col × ${rows} lin (passo ${sx.toFixed(1)}×${sySimple.toFixed(1)} mm)`,
          tileUnit([{ s: S, x: 0, y: 0 }], sx, sySimple, 0, 0, uw, uh, ux0, uy0));
      }

      /* Escalonado (tijolo) mesmo sentido */
      const rowFix = [-1, 0, 1].map(k => ({ s: S, x: k * sx, y: 0 }));
      let bestStag = { sy: sySimple, shift: 0 };
      for (let f = 0; f < 8; f++) {
        const sh = (f / 8) * sx;
        const sy = minStepGroup(rowFix, [{ s: S, x: sh, y: 0 }], 'y', 0, gap, S.h + gap);
        if (sy < bestStag.sy - 0.1) bestStag = { sy, shift: sh };
      }
      if (bestStag.sy < sySimple - 0.3) {
        pushLayout(`stag_${ang}`, `Escalonado ${ang}°`, `Linhas defasadas em ${bestStag.shift.toFixed(1)} mm`,
          tileUnit([{ s: S, x: 0, y: 0 }], sx, bestStag.sy, bestStag.shift, 0, uw, uh, ux0, uy0));
      }
    }

    /* 2. Linhas Alternadas (Cabeça-com-Pé 0°/180°, 180°/0°, 90°/270° e 270°/90°) */
    const paresOpostos = [[0, 180], [180, 0], [90, 270], [270, 90]].filter(([a, b]) => allowed.includes(a) && allowed.includes(b));
    for (const [a1, a2] of paresOpostos) {
      const S1 = peca.orientacoes[a1], S2 = peca.orientacoes[a2];
      const sxMin = stepRowX(S1, gap);
      const sxCands = [sxMin];
      const maxColsAlt = Math.floor((uw - S1.w + 0.05) / sxMin) + 1;
      for (let cols = Math.min(maxColsAlt, 10); cols >= 2; cols--) {
        for (const denom of [cols - 0.5, cols - 0.25, cols - 1]) {
          if (denom <= 0.5) continue;
          const sxSpread = (uw - S1.w - 0.1) / denom;
          if (sxSpread > sxMin + 1 && sxSpread <= sxMin + S2.w * 1.15) {
            if (!sxCands.some(v => Math.abs(v - sxSpread) < 2)) sxCands.push(sxSpread);
          }
        }
      }
      if (S1.w + gap > sxMin + 1 && !sxCands.some(v => Math.abs(v - (S1.w + gap)) < 2)) sxCands.push(S1.w + gap);

      for (const sx of sxCands.slice(0, 14)) {
        const row0 = [-1, 0, 1, 2].map(k => ({ s: S1, x: k * sx, y: 0 }));
        let bestH = { sy: Infinity, sh: 0 };
        for (let f = 0; f < 24; f++) {
          const sh = (f / 24) * sx;
          const row1 = [0, 1].map(k => ({ s: S2, x: k * sx + sh, y: 0 }));
          const sy = minStepGroup(row0, row1, 'y', 0, gap, S1.h + S2.h + gap);
          if (sy < bestH.sy) bestH = { sy, sh };
        }
        const pairUnit = [
          { s: S1, x: 0, y: 0 },
          { s: S2, x: bestH.sh, y: bestH.sy }
        ];
        const row1 = [-1, 0, 1, 2].map(k => ({ s: S2, x: k * sx + bestH.sh, y: bestH.sy }));
        const row2 = [0, 1].map(k => ({ s: S1, x: k * sx, y: 0 }));
        const stepPairY = minStepGroup([...row0, ...row1], row2, 'y', 0, gap, bestH.sy + S2.h + S1.h + gap);
        if (Number.isFinite(bestH.sy) && stepPairY > 1) {
          pushLayout(`altrow_${a1}_${Math.round(sx)}`, `Cabeça-com-pé ${a1}°/${a2}° (linhas)`,
            `Linhas alternadas passo X=${sx.toFixed(1)}, Y=${bestH.sy.toFixed(1)} / ${(stepPairY - bestH.sy).toFixed(1)} mm`,
            tileUnit(pairUnit, sx, stepPairY, 0, 0, uw, uh, ux0, uy0));
        }
      }

      /* Colunas alternadas */
      const syMin = minStepGroup([{ s: S1, x: 0, y: 0 }], [{ s: S1, x: 0, y: 0 }], 'y', 0, gap, S1.h + gap);
      const syCands = [syMin];
      const maxRowsAlt = Math.floor((uh - S1.h + 0.05) / syMin) + 1;
      for (let rows = Math.min(maxRowsAlt, 10); rows >= 2; rows--) {
        for (const denom of [rows - 0.5, rows - 0.25, rows - 1]) {
          if (denom <= 0.5) continue;
          const sySpread = (uh - S1.h - 0.1) / denom;
          if (sySpread > syMin + 1 && sySpread <= syMin + S2.h * 1.15) {
            if (!syCands.some(v => Math.abs(v - sySpread) < 2)) syCands.push(sySpread);
          }
        }
      }
      if (S1.h + gap > syMin + 1 && !syCands.some(v => Math.abs(v - (S1.h + gap)) < 2)) syCands.push(S1.h + gap);

      for (const sy of syCands.slice(0, 14)) {
        const col0 = [-1, 0, 1, 2].map(k => ({ s: S1, x: 0, y: k * sy }));
        let bestV = { sx: Infinity, sh: 0 };
        for (let f = 0; f < 24; f++) {
          const sh = (f / 24) * sy;
          const col1 = [0, 1].map(k => ({ s: S2, x: 0, y: k * sy + sh }));
          const sxC = minStepGroup(col0, col1, 'x', 0, gap, S1.w + S2.w + gap);
          if (sxC < bestV.sx) bestV = { sx: sxC, sh };
        }
        const pairCol = [{ s: S1, x: 0, y: 0 }, { s: S2, x: bestV.sx, y: bestV.sh }];
        const col1 = [-1, 0, 1, 2].map(k => ({ s: S2, x: bestV.sx, y: k * sy + bestV.sh }));
        const col2 = [0, 1].map(k => ({ s: S1, x: 0, y: k * sy }));
        const stepPairX = minStepGroup([...col0, ...col1], col2, 'x', 0, gap, bestV.sx + S2.w + S1.w + gap);
        if (Number.isFinite(bestV.sx) && stepPairX > 1) {
          pushLayout(`altcol_${a1}_${Math.round(sy)}`, `Cabeça-com-pé ${a1}°/${a2}° (colunas)`,
            `Colunas alternadas passo Y=${sy.toFixed(1)}, X=${bestV.sx.toFixed(1)} / ${(stepPairX - bestV.sx).toFixed(1)} mm`,
            tileUnit(pairCol, stepPairX, sy, 0, 0, uw, uh, ux0, uy0));
        }
      }
    }

    /* 3. Encaixe Profundo 2-Up (Interlocking Twin Lattice — busca geométrica em 2D) */
    const paresEncaixe = [...paresOpostos];
    if (comNearMiss && cfg.grain === 'free') paresEncaixe.push([0, 90], [0, 270]);
    for (const [a1, a2] of paresEncaixe) {
      const topPairs = getPairs(a1, a2);
      let bestLattice = null;
      for (const pair of (comNearMiss ? topPairs : topPairs.slice(0, 3))) {
        const px = minStepGroup(pair.items, pair.items, 'x', 0, gap, pair.w + gap);
        const rowPairs = [-1, 0, 1].flatMap(k => pair.items.map(it => ({ s: it.s, x: it.x + k * px, y: it.y })));
        for (const sh of [0, px * 0.25, px * 0.5, px * 0.75]) {
          const py = minStepGroup(rowPairs, pair.items.map(it => ({ ...it, x: it.x + sh })), 'y', 0, gap, pair.h + gap);
          const poses = tileUnit(pair.items, px, py, sh, 0, uw, uh, ux0, uy0);
          if (!bestLattice || poses.length > bestLattice.poses.length ||
            (poses.length === bestLattice.poses.length && px * py < bestLattice.cellArea)) {
            bestLattice = { poses, cellArea: px * py, px, py, sh, a1, a2 };
          }
        }
        /* Também repete primeiro no eixo Y e depois empilha no eixo X */
        const pyV = minStepGroup(pair.items, pair.items, 'y', 0, gap, pair.h + gap);
        const colPairs = [-1, 0, 1].flatMap(k => pair.items.map(it => ({ s: it.s, x: it.x, y: it.y + k * pyV })));
        for (const shY of [0, pyV * 0.5]) {
          const pxV = minStepGroup(colPairs, pair.items.map(it => ({ ...it, y: it.y + shY })), 'x', 0, gap, pair.w + gap);
          const poses = tileUnit(pair.items, pxV, pyV, 0, shY, uw, uh, ux0, uy0);
          if (!bestLattice || poses.length > bestLattice.poses.length ||
            (poses.length === bestLattice.poses.length && pxV * pyV < bestLattice.cellArea)) {
            bestLattice = { poses, cellArea: pxV * pyV, px: pxV, py: pyV, sh: shY, a1, a2 };
          }
        }
      }
      if (bestLattice?.poses.length) {
        pushLayout(`pair_${a1}_${a2}`, `Par intertravado (${a1}°+${a2}°)`,
          `Encaixe de casal com célula periódica ${bestLattice.px.toFixed(1)}×${bestLattice.py.toFixed(1)} mm`,
          bestLattice.poses);
      }
    }

    /* 4. Layouts Híbridos / Mistos (ArtiosCAD Guillotine Split + Preenchimento de Sobras) */
    if (layouts.length && allowed.length > 1) {
      if (comNearMiss) {
        const orients = allowed.map(a => peca.orientacoes[a]);
        const topBase = [...layouts].sort((a, b) => b.count - a.count || b.aprov - a.aprov)[0];
        const filled = greedyFill(topBase.poses, orients, uw, uh, ux0, uy0, gap);
        if (filled.length > topBase.count) {
          pushLayout('mixed_fill', `Misto inteligente (aproveitamento de sobra)`,
            `${topBase.titulo} + ${filled.length - topBase.count} peça(s) encaixada(s) na apara`, filled);
        }
      }

      /* Corte guilhotina horizontal ou vertical: N colunas/linhas a 0° + resto a 90° */
      if (cfg.grain === 'free') {
        const S0 = peca.orientacoes[0], S90 = peca.orientacoes[90];
        const sx0 = stepRowX(S0, gap), sy0 = minStepGroup([{ s: S0, x: 0, y: 0 }], [{ s: S0, x: 0, y: 0 }], 'y', 0, gap, S0.h + gap);
        const sx90 = stepRowX(S90, gap), sy90 = minStepGroup([{ s: S90, x: 0, y: 0 }], [{ s: S90, x: 0, y: 0 }], 'y', 0, gap, S90.h + gap);
        const maxCols = Math.floor((uw - S0.w + 0.05) / sx0) + 1;
        for (let c = 1; c < maxCols; c++) {
          const usedW = (c - 1) * sx0 + S0.w + gap, remW = uw - usedW;
          if (remW < S90.w - 0.05) continue;
          const left = tileUnit([{ s: S0, x: 0, y: 0 }], sx0, sy0, 0, 0, usedW - gap, uh, ux0, uy0);
          const right = tileUnit([{ s: S90, x: 0, y: 0 }], sx90, sy90, 0, 0, remW, uh, ux0 + usedW, uy0);
          if (left.length && right.length) {
            pushLayout(`split_x_${c}`, `Misto guilhotina (${c} col 0° + resto 90°)`,
              `${left.length} em pé + ${right.length} giradas na lateral`, [...left, ...right]);
          }
        }
        const maxRows = Math.floor((uh - S0.h + 0.05) / sy0) + 1;
        for (let r = 1; r < maxRows; r++) {
          const usedH = (r - 1) * sy0 + S0.h + gap, remH = uh - usedH;
          if (remH < S90.h - 0.05) continue;
          const top = tileUnit([{ s: S0, x: 0, y: 0 }], sx0, sy0, 0, 0, uw, usedH - gap, ux0, uy0);
          const bot = tileUnit([{ s: S90, x: 0, y: 0 }], sx90, sy90, 0, 0, uw, remH, ux0, uy0 + usedH);
          if (top.length && bot.length) {
            pushLayout(`split_y_${r}`, `Misto guilhotina (${r} lin 0° + resto 90°)`,
              `${top.length} na base + ${bot.length} giradas no topo`, [...top, ...bot]);
          }
        }
      }
    }

    /* Caso extremo: tenta ao menos 1 peça se nenhum tiling coube (por exemplo, uma única peça girada) */
    if (!layouts.length) {
      for (const ang of allowed) {
        const S = peca.orientacoes[ang];
        if (S.w <= uw + 0.05 && S.h <= uh + 0.05) {
          pushLayout(`single_${ang}`, `Peça única (${ang}°)`, '1 peça por folha', [{ s: S, x: ux0, y: uy0 }]);
          break;
        }
      }
    }

    /* Desduplica layouts e calcula métricas de faca única apenas para os 6 melhores */
    layouts.sort((a, b) => b.count - a.count || b.aprov - a.aprov);
    const unicos = [];
    for (const l of layouts) {
      const mesmo = unicos.some(u => u.count === l.count && Math.abs(u.aprov - l.aprov) < 0.05 &&
        u.poses.length === l.poses.length && u.poses[0]?.s.ang === l.poses[0]?.s.ang &&
        Math.abs(u.bbox.x1 - u.bbox.x0 - (l.bbox.x1 - l.bbox.x0)) < 1);
      if (!mesmo) unicos.push(cfg.dedup ? avaliarLayout(l.id, l.titulo, l.desc, peca, l.poses, cfg, true) : l);
      if (unicos.length >= 6) break;
    }
    if (cfg.dedup) unicos.sort((a, b) => b.count - a.count || b.aprov - a.aprov || a.mergedCutLen - b.mergedCutLen);

    /* Análise Near-Miss (estilo ArtiosCAD): verifica quanto falta para caber +peças */
    let nearMiss = null;
    if (comNearMiss && unicos.length) {
      const melhor = unicos[0];
      const testar = (dW, dH, gNovo) => {
        const r = otimizar(peca, { ...cfg, sheetW: cfg.sheetW + dW, sheetH: cfg.sheetH + dH, gap: gNovo, dedup: false }, false, cache);
        return r.layouts[0]?.count || 0;
      };
      const dicas = [];
      if (gap > 0.5 && testar(0, 0, Math.max(0, gap - 2.5)) > melhor.count) {
        let a = Math.max(0, gap - 2.5), b = gap;
        for (let i = 0; i < 4; i++) { const m = (a + b) / 2; if (testar(0, 0, m) > melhor.count) a = m; else b = m; }
        const gGanho = Math.floor(a * 10) / 10;
        const nGanho = testar(0, 0, gGanho) - melhor.count;
        if (nGanho > 0) dicas.push(`Reduzindo a calha de ${gap.toFixed(1)} para ${gGanho.toFixed(1)} mm cabem +${nGanho} peça(s).`);
      }
      if (testar(16, 0, gap) > melhor.count) {
        let a = 0, b = 16;
        for (let i = 0; i < 4; i++) { const m = (a + b) / 2; if (testar(m, 0, gap) > melhor.count) b = m; else a = m; }
        const nGanho = testar(Math.ceil(b * 10) / 10, 0, gap) - melhor.count;
        if (b <= 15 && nGanho > 0) dicas.push(`Faltaram ${b.toFixed(1)} mm na largura útil da folha para ganhar +${nGanho} peça(s).`);
      }
      if (testar(0, 16, gap) > melhor.count) {
        let a = 0, b = 16;
        for (let i = 0; i < 4; i++) { const m = (a + b) / 2; if (testar(0, m, gap) > melhor.count) b = m; else a = m; }
        const nGanho = testar(0, Math.ceil(b * 10) / 10, gap) - melhor.count;
        if (b <= 15 && nGanho > 0) dicas.push(`Faltaram ${b.toFixed(1)} mm na altura útil (pinça/margem) para ganhar +${nGanho} peça(s).`);
      }
      if (dicas.length) nearMiss = dicas[0];
    }

    return { layouts: unicos, nearMiss };
  }

  /* Empacotamento de kits completos (Caixa + Berço + Luva) na mesma folha */
  function otimizarConjunto(itens, cfg) {
    const uW = cfg.sheetW - cfg.margL - cfg.margR;
    const uH = cfg.sheetH - cfg.margT - cfg.gripper;
    const gap = cfg.gap || 0;
    if (uW <= 0 || uH <= 0 || !itens?.length) return { layouts: [], nearMiss: null };

    const angsPermitidos = cfg.grain === '0_180' ? [0] : cfg.grain === '90_270' ? [90] : cfg.grain === '0_only' ? [0] : [0, 90];

    const tentarOrdem = (ordem) => {
      // Shelf packing: cada prateleira tem { y, h, x }
      let shelves = [], poses = [], kits = 0;
      const tentarColocar = (shList, item) => {
        let best = null;
        for (const ang of angsPermitidos) {
          const s = item.peca.orientacoes[ang];
          if (!s || s.w > uW + 1e-4 || s.h > uH + 1e-4) continue;
          // Tenta encaixar em prateleira existente
          for (let i = 0; i < shList.length; i++) {
            const sh = shList[i];
            const nx = sh.x === 0 ? 0 : sh.x + gap;
            if (nx + s.w <= uW + 1e-4 && s.h <= sh.h + 1e-4) {
              const score = (sh.h - s.h) * 1000 + nx;
              if (!best || score < best.score) best = { shIdx: i, x: nx, y: sh.y, ang, s, score };
            }
          }
          // Ou abre nova prateleira abaixo
          const topY = shList.length ? shList[shList.length - 1].y + shList[shList.length - 1].h + gap : 0;
          if (topY + s.h <= uH + 1e-4) {
            const score = 1e6 + topY * 10 + s.h;
            if (!best || score < best.score) best = { shIdx: -1, x: 0, y: topY, ang, s, score };
          }
        }
        return best;
      };

      while (kits < 200) {
        const shCopy = shelves.map(sh => ({ ...sh }));
        const kitPoses = [];
        let ok = true;
        for (const item of ordem) {
          const b = tentarColocar(shCopy, item);
          if (!b) { ok = false; break; }
          if (b.shIdx >= 0) shCopy[b.shIdx].x = b.x + b.s.w;
          else shCopy.push({ y: b.y, h: b.s.h, x: b.x + b.s.w });
          kitPoses.push({
            x: b.x, y: b.y, ang: b.ang, s: b.s,
            area: item.peca.area, cutLen: item.peca.cutLen, creaseLen: item.peca.creaseLen,
            pecaNome: item.nome
          });
        }
        if (!ok) break;
        shelves = shCopy;
        poses.push(...kitPoses);
        kits++;
      }
      if (!poses.length) return null;
      const maxX = Math.max(...poses.map(p => p.x + p.s.w));
      const maxY = Math.max(...poses.map(p => p.y + p.s.h));
      const offX = cfg.margL + Math.max(0, (uW - maxX) / 2);
      const offY = cfg.margT + (cfg.centerVert ? Math.max(0, (uH - maxY) / 2) : Math.max(0, uH - maxY));
      const finalPoses = poses.map(p => ({ ...p, x: p.x + offX, y: p.y + offY }));
      return {
        nome: `Kit combinado (${kits} kit${kits > 1 ? 's' : ''} · ${finalPoses.length} peças)`,
        poses: finalPoses,
        count: finalPoses.length,
        kits,
        maxY
      };
    };

    const porArea = [...itens].sort((a, b) => b.peca.area - a.peca.area);
    const porAlt = [...itens].sort((a, b) => Math.max(b.peca.w0, b.peca.h0) - Math.max(a.peca.w0, a.peca.h0));
    const cands = [tentarOrdem(porArea), tentarOrdem(porAlt), tentarOrdem(itens)].filter(Boolean);
    if (!cands.length) return { layouts: [], nearMiss: null };
    cands.sort((a, b) => b.kits - a.kits || a.maxY - b.maxY);
    return { layouts: [cands[0]], nearMiss: null };
  }

  return { FOLHAS_PADRAO, prepararPeca, otimizar, otimizarConjunto, mesclarSegmentos };
})();
