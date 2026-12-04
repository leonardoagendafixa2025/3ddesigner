/* Visualizador 3D em WebGL puro, sem dependências.
   A função é autocontida: o HTML exportado leva uma cópia dela (Function.toString). */
function Viewer3D(canvas) {
  const gl = canvas.getContext('webgl', { antialias: true, alpha: true, preserveDrawingBuffer: true });
  if (!gl) return null;
  const vs = `attribute vec3 p, n; attribute vec2 r2d;
    uniform mat4 M, VP; uniform vec4 box; uniform float z, rigid;
    varying vec2 uv; varying vec3 nv;
    void main(){ uv = vec2((r2d.x - box.x) / box.z, (r2d.y - box.y) / box.w);
      nv = normalize((M * vec4(n, 0.)).xyz);
      gl_Position = VP * M * vec4(rigid > .5 ? vec3(p.x, p.y, p.z + z) : p, 1.); }`;
  const fs = `precision mediump float; uniform sampler2D ext, int_; uniform float hl;
    varying vec2 uv; varying vec3 nv;
    void main(){ bool f = gl_FrontFacing;
      vec4 c = f ? texture2D(ext, uv) : texture2D(int_, vec2(1. - uv.x, uv.y));
      if(c.a < .5) discard;
      vec3 N = normalize(f ? nv : -nv);
      float l = .70 + .26*max(dot(N, normalize(vec3(-.35,.65,.68))),0.) + .08*max(dot(N, normalize(vec3(.8,.1,-.5))),0.);
      vec3 col = c.rgb * l;
      if(hl > 1.5) { gl_FragColor = vec4(.12,.22,.34,1.); return; }
      if(hl > .5) col = mix(col, vec3(.80,.0,.42), .38);
      gl_FragColor = vec4(col, 1.); }`;
  const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o);
    if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
  const pr = gl.createProgram();
  gl.attachShader(pr, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(pr); gl.useProgram(pr);
  const loc = {}; ['M', 'VP', 'box', 'z', 'rigid', 'ext', 'int_', 'hl'].forEach(k => loc[k] = gl.getUniformLocation(pr, k));
  const aP = gl.getAttribLocation(pr, 'p'), aN = gl.getAttribLocation(pr, 'n'), aR = gl.getAttribLocation(pr, 'r2d');
  [aP, aN, aR].forEach(a => gl.enableVertexAttribArray(a));
  gl.enable(gl.DEPTH_TEST);

  const I = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const mul = (a, b) => { const o = new Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++)
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    return o; };
  const T = (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
  const R = (u, a) => { const [x, y, z] = u, c = Math.cos(a), s = Math.sin(a), t = 1 - c;
    return [t*x*x+c, t*x*y+s*z, t*x*z-s*y, 0, t*x*y-s*z, t*y*y+c, t*y*z+s*x, 0, t*x*z+s*y, t*y*z-s*x, t*z*z+c, 0, 0, 0, 0, 1]; };
  const tfm = (M, [x, y, z]) => [M[0]*x + M[4]*y + M[8]*z + M[12], M[1]*x + M[5]*y + M[9]*z + M[13], M[2]*x + M[6]*y + M[10]*z + M[14]];
  const rotV = (M, [x, y, z]) => [M[0]*x + M[4]*y + M[8]*z, M[1]*x + M[5]*y + M[9]*z, M[2]*x + M[6]*y + M[10]*z];
  const ortho = M => {
    const n3 = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
    const cr3 = (a, b) => [a[1]*b[2] - a[2]*b[1], a[2]*b[0] - a[0]*b[2], a[0]*b[1] - a[1]*b[0]];
    const x = n3([M[0], M[1], M[2]]), z = n3(cr3(x, [M[4], M[5], M[6]])), y = cr3(z, x);
    return [x[0], x[1], x[2], 0, y[0], y[1], y[2], 0, z[0], z[1], z[2], 0, 0, 0, 0, 1];
  };
  const sinc = x => Math.abs(x) < 1e-4 ? 1 - x * x / 6 : Math.sin(x) / x;

  function triangular(pts) {
    const q = pts.filter((p, i) => { const n = pts[(i + 1) % pts.length]; return Math.hypot(p[0] - n[0], p[1] - n[1]) > 1e-5; });
    if (q.length < 3) return [];
    let area = 0; q.forEach((a, i) => { const b = q[(i + 1) % q.length]; area += a[0] * b[1] - b[0] * a[1]; });
    const v = area < 0 ? q.slice().reverse() : q.slice(), out = [];
    const cr = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    let guard = 0;
    while (v.length > 3 && guard++ < 5000) {
      let cut = false;
      for (let i = 0; i < v.length; i++) {
        const a = v[(i + v.length - 1) % v.length], b = v[i], c = v[(i + 1) % v.length];
        if (cr(a, b, c) <= 1e-9) continue;
        if (v.some(p => p !== a && p !== b && p !== c && cr(a, b, p) >= 0 && cr(b, c, p) >= 0 && cr(c, a, p) >= 0)) continue;
        out.push(a, b, c); v.splice(i, 1); cut = true; break;
      }
      if (!cut) v.splice(0, 1);
    }
    out.push(...v);
    for (let i = 0; i + 2 < out.length; i += 3) {
      const a = out[i], b = out[i + 1], c = out[i + 2];
      if (cr([a[0], -a[1]], [b[0], -b[1]], [c[0], -c[1]]) < 0) { out[i + 1] = c; out[i + 2] = b; }
    }
    return out;
  }

  function clipHalf(pts, nx, ny, c) {
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      const da = nx * a[0] + ny * a[1] - c, db = nx * b[0] + ny * b[1] - c;
      if (da >= -1e-6) {
        out.push(a);
        if (db < -1e-6) { const t = da / (da - db); out.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]); }
      } else if (db >= -1e-6) {
        const t = da / (da - db); out.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
      }
    }
    return out.filter((p, i) => { const n = out[(i + 1) % out.length]; return Math.hypot(p[0] - n[0], p[1] - n[1]) > 1e-5; });
  }

  function subdividir(pts, o, e, W, N = 22) {
    const rawU = [];
    for (let i = 0; i <= N; i++) rawU.push(i / N * W);
    for (const q of pts) rawU.push(Math.max(0, Math.min(W, (q[0] - o[0]) * e[0] + (q[1] - o[1]) * e[1])));
    rawU.sort((a, b) => a - b);
    const stops = [];
    for (const u of rawU) if (!stops.length || u - stops[stops.length - 1] > 0.25) stops.push(u);
    if (stops.length < 2) return triangular(pts);
    if (Math.abs(stops[stops.length - 1] - W) > 0.25) stops.push(W); else stops[stops.length - 1] = W;
    const tris = [], c0 = o[0] * e[0] + o[1] * e[1];
    for (let i = 0; i < stops.length - 1; i++) {
      let pol = clipHalf(pts, e[0], e[1], c0 + stops[i]);
      if (pol.length < 3) continue;
      pol = clipHalf(pol, -e[0], -e[1], -(c0 + stops[i + 1]));
      if (pol.length >= 3) tris.push(...triangular(pol));
    }
    return tris;
  }

  function densificarContorno(pts, passoMax = 5) {
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length], d = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const n = Math.max(1, Math.ceil(d / passoMax));
      for (let j = 0; j < n; j++) out.push([a[0] + (b[0] - a[0]) * j / n, a[1] + (b[1] - a[1]) * j / n]);
    }
    return out;
  }

  const empacotarRigid = (tris) => {
    const f = new Float32Array(tris.length * 8);
    for (let i = 0; i < tris.length; i++) {
      const [x, y] = tris[i], k = i * 8;
      f[k] = x; f[k + 1] = -y; f[k + 2] = 0;
      f[k + 3] = 0; f[k + 4] = 0; f[k + 5] = 1;
      f[k + 6] = x; f[k + 7] = y;
    }
    return f;
  };

  let panels = [], byId = {}, box = [0, 0, 1, 1], thick = .5, axis = 'z', fold = 1, tear = 0, hl = null, wire = false, pending = 0, spin = false, spinRaf = 0;
  let mainPos = [0, 0, 0], mainRot = [0, 0, 0], extras = [], explode = 0;
  const cam = { rot: mul(R([1, 0, 0], 0.38), R([0, 1, 0], -0.6)), dist: 2.7, panX: 0, panY: 0 };
  const tex = [gl.createTexture(), gl.createTexture()];
  function uploadTex(tObj, i, src) {
    const c = document.createElement('canvas'); c.width = c.height = Math.min(2048, gl.getParameter(gl.MAX_TEXTURE_SIZE));
    c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
    gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, tObj);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  }
  function setTexture(i, src) {
    uploadTex(tex[i], i, src);
    draw();
  }

  function compilePanels(m) {
    const rawById = {}; m.panels.forEach(p => rawById[p.id] = p);
    const curvedAncestor = p => !!(p.arch || p.curve || (p.parent && rawById[p.parent] && curvedAncestor(rawById[p.parent])));
    const list = m.panels.map(p => {
      const hasCurve = curvedAncestor(p);
      let tris = null, wirePts = null, buf = gl.createBuffer(), wbuf = gl.createBuffer(), data = null, wdata = null;
      if (hasCurve) {
        const ax = p.arch ? { o: p.arch.o, e: p.arch.e, w: p.arch.w }
          : (p.curve ? { o: p.curve.h0, e: p.curve.e, w: p.curve.len }
          : null);
        tris = ax ? subdividir(p.pts, ax.o, ax.e, ax.w, 22) : triangular(p.pts);
        wirePts = densificarContorno(p.pts, 6);
        data = new Float32Array(tris.length * 8);
        wdata = new Float32Array(wirePts.length * 8);
      } else {
        const tPts = triangular(p.pts);
        data = empacotarRigid(tPts);
        wdata = empacotarRigid(p.pts);
        gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
        gl.bindBuffer(gl.ARRAY_BUFFER, wbuf); gl.bufferData(gl.ARRAY_BUFFER, wdata, gl.STATIC_DRAW);
      }
      let u = null, h = null;
      if (p.hinge) {
        const a = [p.hinge[0][0], -p.hinge[0][1]], b = [p.hinge[1][0], -p.hinge[1][1]];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]); u = [(b[0] - a[0]) / len, (b[1] - a[1]) / len, 0]; h = a;
        const cx = p.ref ? p.ref[0] : p.pts.reduce((s, q) => s + q[0], 0) / p.pts.length;
        const cy = p.ref ? -p.ref[1] : -p.pts.reduce((s, q) => s + q[1], 0) / p.pts.length;
        if (u[0] * (cy - a[1]) - u[1] * (cx - a[0]) > 0) u = [-u[0], -u[1], 0];
      }
      return { ...p, curved: hasCurve, tris, wirePts, buf, wbuf, data, wdata, n: data.length / 8, wn: wdata.length / 8, u, h };
    });
    const mapId = {}; list.forEach(p => mapId[p.id] = p);
    return { list, mapId };
  }

  function setModel(m) {
    panels.forEach(p => { gl.deleteBuffer(p.buf); gl.deleteBuffer(p.wbuf); });
    const res = compilePanels(m);
    panels = res.list; byId = res.mapId;
    box = m.box; thick = m.thickness; axis = m.axis; draw();
  }

  function setExtras(list) {
    for (const ex of extras) {
      ex.panels.forEach(p => { gl.deleteBuffer(p.buf); gl.deleteBuffer(p.wbuf); });
      ex.tex.forEach(t => gl.deleteTexture(t));
    }
    extras = (list || []).map((item, idx) => {
      const res = compilePanels(item.model);
      const t0 = gl.createTexture(), t1 = gl.createTexture();
      if (item.ext) uploadTex(t0, 0, item.ext);
      if (item.int) uploadTex(t1, 1, item.int);
      return {
        panels: res.list, byId: res.mapId,
        box: item.model.box, thick: item.model.thickness, axis: item.model.axis,
        tex: [t0, t1], pos: item.pos || [0, 0, 0], rot: item.rot || [0, 0, 0],
        idx: idx + 1, visible: item.visible !== false
      };
    });
    draw();
  }

  const evalArch3D = (arch, x2d, y2d, k) => {
    const a = k * arch.alpha;
    const dx = x2d - arch.o[0], dy = y2d - arch.o[1];
    const s = dx * arch.e[0] + dy * arch.e[1], u = Math.max(0, Math.min(1, s / arch.w));
    const remX = dx - s * arch.e[0], remY = dy - s * arch.e[1];
    const phi = (u - 0.5) * 2 * a;
    const ch = 0.5 * arch.w * (sinc(a) + (2 * u - 1) * sinc(phi));
    const bulge = arch.w * a * u * (1 - u) * sinc(a * u) * sinc(a * (1 - u));
    return [arch.o[0] + ch * arch.e[0] + remX, -(arch.o[1] + ch * arch.e[1] + remY), bulge];
  };

  const sampleCurve = (arr, u) => {
    for (let i = 0; i < arr.length - 1; i++) {
      if (u <= arr[i + 1][0]) {
        const t = (u - arr[i][0]) / Math.max(1e-6, arr[i + 1][0] - arr[i][0]);
        return arr[i][1] + Math.max(0, Math.min(1, t)) * (arr[i + 1][1] - arr[i][1]);
      }
    }
    return arr[arr.length - 1]?.[1] || 0;
  };

  const sampleArr = (arr, u) => {
    const f = Math.max(0, Math.min(1, u)) * (arr.length - 1);
    const i = Math.min(arr.length - 2, Math.floor(f));
    return arr[i] + (f - i) * (arr[i + 1] - arr[i]);
  };

  const foldK = p => {
    if (!p.parent) {
      let k = Math.min(1, Math.max(0, fold / 0.45));
      return k * k * (3 - 2 * k);
    }
    let k = Math.min(1, Math.max(0, (fold - p.stage[0]) / (p.stage[1] - p.stage[0] || 1)));
    return k * k * (3 - 2 * k);
  };

  function matrices(kMap) {
    const map = {};
    for (let pass = 0; pass < panels.length; pass++) for (const p of panels) {
      if (map[p.id]) continue;
      if (!p.parent) { map[p.id] = I(); continue; }
      if (!map[p.parent]) continue;
      const k = kMap[p.id], par = byId[p.parent];
      const ang = p.tear ? (tear * (p.tearAngle ?? -105) * Math.min(1, fold * 1.25)) : (k * p.angle);
      const hp = par.arch ? evalArch3D(par.arch, p.hinge[0][0], p.hinge[0][1], kMap[par.id]) : [p.h[0], p.h[1], 0];
      const local = mul(T(hp[0], hp[1], hp[2]), mul(R(p.u, ang * Math.PI / 180), T(-p.h[0], -p.h[1], 0)));
      map[p.id] = mul(map[p.parent], local);
    }
    return map;
  }

  function evalPosAndBasis(p, x2d, y2d, map, kMap) {
    const M = map[p.id], k = kMap[p.id];
    if (!p.curve) {
      const loc = p.arch ? evalArch3D(p.arch, x2d, y2d, k) : [x2d, -y2d, 0];
      return { pos: tfm(M, loc), archZ: p.arch ? loc[2] : 0, M };
    }
    const c = p.curve, u = Math.max(0, Math.min(1, ((x2d - c.h0[0]) * c.e[0] + (y2d - c.h0[1]) * c.e[1]) / c.len));
    const sC = sampleCurve(c.pts, u);
    const cx = c.h0[0] + u * c.len * c.e[0] + sC * c.nIn[0], cy = c.h0[1] + u * c.len * c.e[1] + sC * c.nIn[1];
    const d = (x2d - c.h0[0]) * c.nIn[0] + (y2d - c.h0[1]) * c.nIn[1] - sC;
    const par = byId[p.parent];
    let P0, nDir, zIn, archZ = 0;
    if (!par.curve) {
      const rp = evalPosAndBasis(par, cx, cy, map, kMap);
      P0 = rp.pos; archZ = rp.archZ;
      nDir = rotV(map[par.id], [c.nIn[0], -c.nIn[1], 0]);
      zIn = rotV(map[par.id], [0, 0, -1]);
    } else {
      const rp = evalPosAndBasis(par, cx, cy, map, kMap);
      P0 = rp.pos; archZ = rp.archZ;
      const sg = c.nIn[0] * par.curve.nIn[0] + c.nIn[1] * par.curve.nIn[1] >= 0 ? 1 : -1;
      nDir = [sg * rp.outN[0], sg * rp.outN[1], sg * rp.outN[2]];
      zIn = rp.outZin;
    }
    const ang = (p.tear ? (tear * (p.tearAngle ?? -105) * Math.min(1, fold * 1.25)) : (k * p.angle)) * Math.PI / 180;
    const cosA = Math.cos(ang), sinA = Math.sin(ang);
    let dn = d * cosA, dz = d * sinA;
    if (p.pillowCap) {
      const dMax = sampleArr(p.pillowCap.dMax, u);
      const gapZ = Math.max(0, 2 * Math.abs(archZ) - (p.layer ? 0.6 : 0));
      const zReach = Math.min(dMax, gapZ);
      const ratio = dMax > 1e-3 ? zReach / dMax : 1;
      const scaleZ = 1 - Math.abs(sinA) * (1 - ratio);
      const tNorm = dMax > 1e-3 ? Math.max(0, Math.min(1, d / dMax)) : 0;
      const bow = 0.35 * Math.sqrt(Math.max(0, dMax * dMax - zReach * zReach)) * Math.sin(Math.PI * tNorm) * Math.abs(sinA);
      dn = d * cosA - bow;
      dz = d * scaleZ * sinA;
    }
    return {
      pos: [P0[0] + dn * nDir[0] + dz * zIn[0], P0[1] + dn * nDir[1] + dz * zIn[1], P0[2] + dn * nDir[2] + dz * zIn[2]],
      archZ,
      outN: [cosA * nDir[0] + sinA * zIn[0], cosA * nDir[1] + sinA * zIn[1], cosA * nDir[2] + sinA * zIn[2]],
      outZin: [-sinA * nDir[0] + cosA * zIn[0], -sinA * nDir[1] + cosA * zIn[1], -sinA * nDir[2] + cosA * zIn[2]]
    };
  }

  function render() {
    pending = 0;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
    if (!w || !h) return;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (!panels.length) return;

    const foldK = p => {
      if (p.tear) return Math.min(1, fold * 1.25);
      let k = Math.min(1, Math.max(0, (fold - p.stage[0]) / (p.stage[1] - p.stage[0] || 1)));
      return k * k * (3 - 2 * k);
    };
    const matricesOf = (list, mapId, kMap) => {
      const out = {};
      const mOf = id => {
        if (out[id]) return out[id];
        const p = mapId[id]; if (!p.parent) return out[id] = I();
        const par = mapId[p.parent];
        if (p.zipAfter && par?.parent) return out[id] = mOf(par.parent);
        if (p.zipStrip && p.hinge) {
          const [h0, h1] = [[p.hinge[0][0], -p.hinge[0][1]], [p.hinge[1][0], -p.hinge[1][1]]];
          const p0 = h0[1] <= h1[1] ? h0 : h1, p1 = h0[1] <= h1[1] ? h1 : h0; // p0 = fundo, p1 = topo
          const vx = p1[0] - p0[0], vy = p1[1] - p0[1], vl = Math.hypot(vx, vy) || 1;
          const ax = [vy / vl, -vx / vl, 0];
          const ang = tear * 115 * Math.min(1, fold * 1.25);
          const locM = mul(T(p0[0], p0[1], 0), mul(R(ax, ang * Math.PI / 180), T(-p0[0], -p0[1], 0)));
          return out[id] = mul(mOf(p.parent), locM);
        }
        const k = kMap[id], ang = p.tear ? (tear * (p.tearAngle ?? -105) * Math.min(1, fold * 1.25)) : (k * p.angle);
        const locM = mul(T(p.h[0], p.h[1], 0), mul(R(p.u, ang * Math.PI / 180), T(-p.h[0], -p.h[1], 0)));
        return out[id] = mul(mOf(p.parent), locM);
      };
      list.forEach(p => mOf(p.id)); return out;
    };
    const xformBase = (ax, pos, rot, expIdx) => {
      const b0 = ax === 'y' ? R([1, 0, 0], Math.PI / 2) : I();
      const [rx, ry, rz] = rot || [0, 0, 0];
      const rM = mul(R([0, 0, 1], rz * Math.PI / 180), mul(R([0, 1, 0], ry * Math.PI / 180), R([1, 0, 0], rx * Math.PI / 180)));
      const [px, py, pz] = pos || [0, 0, 0];
      const expY = expIdx ? explode * 110 * expIdx : 0;
      return mul(T(px, py + expY, pz), mul(rM, b0));
    };

    const parts = [
      { panels, byId, box, thick, axis, tex, pos: mainPos, rot: mainRot, expIdx: 0, isMain: true },
      ...extras.filter(ex => ex.visible).map(ex => ({ ...ex, expIdx: ex.idx, isMain: false }))
    ];

    const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
    const accBox = v => { for (let i = 0; i < 3; i++) { mn[i] = Math.min(mn[i], v[i]); mx[i] = Math.max(mx[i], v[i]); } };

    for (const pt of parts) {
      const kMap = {}; pt.panels.forEach(p => kMap[p.id] = foldK(p));
      pt.map = matricesOf(pt.panels, pt.byId, kMap);
      pt.base = xformBase(pt.axis, pt.pos, pt.rot, pt.expIdx);
      for (const p of pt.panels) {
        if (p.curved) {
          for (let i = 0; i < p.tris.length; i += 3) {
            const [a2, b2, c2] = [p.tris[i], p.tris[i + 1], p.tris[i + 2]];
            const A = evalPosAndBasis(p, a2[0], a2[1], pt.map, kMap).pos;
            const B = evalPosAndBasis(p, b2[0], b2[1], pt.map, kMap).pos;
            const C = evalPosAndBasis(p, c2[0], c2[1], pt.map, kMap).pos;
            let nx = (B[1]-A[1])*(C[2]-A[2]) - (B[2]-A[2])*(C[1]-A[1]);
            let ny = (B[2]-A[2])*(C[0]-A[0]) - (B[0]-A[0])*(C[2]-A[2]);
            let nz = (B[0]-A[0])*(C[1]-A[1]) - (B[1]-A[1])*(C[0]-A[0]);
            const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
            const off = p.layer * Math.max(pt.thick * 0.6, 0.2) * Math.min(1, fold * 3);
            const pts3 = [A, B, C], pts2 = [a2, b2, c2];
            for (let j = 0; j < 3; j++) {
              const k = (i + j) * 8;
              const px = pts3[j][0] - nx * off, py = pts3[j][1] - ny * off, pz = pts3[j][2] - nz * off;
              p.data[k] = px; p.data[k + 1] = py; p.data[k + 2] = pz;
              p.data[k + 3] = nx; p.data[k + 4] = ny; p.data[k + 5] = nz;
              p.data[k + 6] = pts2[j][0]; p.data[k + 7] = pts2[j][1];
              accBox(tfm(pt.base, [px, py, pz]));
            }
          }
          if (wire && p.wirePts) {
            for (let i = 0; i < p.wirePts.length; i++) {
              const q = p.wirePts[i], ptPos = evalPosAndBasis(p, q[0], q[1], pt.map, kMap).pos, k = i * 8;
              p.wdata[k] = ptPos[0]; p.wdata[k + 1] = ptPos[1]; p.wdata[k + 2] = ptPos[2];
              p.wdata[k + 3] = 0; p.wdata[k + 4] = 0; p.wdata[k + 5] = 1;
              p.wdata[k + 6] = q[0]; p.wdata[k + 7] = q[1];
            }
          }
        } else {
          const M = mul(pt.base, pt.map[p.id]);
          for (const [x, y] of p.pts) accBox(tfm(M, [x, -y, 0]));
        }
      }
    }

    const c = [0, 1, 2].map(i => (mn[i] + mx[i]) / 2);
    const radius = Math.max(1, Math.hypot(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]) / 2);
    const asp = w / h, f = 1 / Math.tan(0.32), d = radius * cam.dist * 1.45 / Math.min(1, asp);
    const near = radius * .05, far = d + radius * 40;
    const proj = [f / asp, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, 2 * far * near / (near - far), 0];
    const view = mul(T(cam.panX * radius, cam.panY * radius, -d), mul(cam.rot, T(-c[0], -c[1], -c[2])));
    gl.uniformMatrix4fv(loc.VP, false, mul(proj, view));
    gl.uniform1i(loc.ext, 0); gl.uniform1i(loc.int_, 1);

    const bindInterleaved = (b) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.vertexAttribPointer(aP, 3, gl.FLOAT, false, 32, 0);
      gl.vertexAttribPointer(aN, 3, gl.FLOAT, false, 32, 12);
      gl.vertexAttribPointer(aR, 2, gl.FLOAT, false, 32, 24);
    };

    for (const pt of parts) {
      gl.uniform4fv(loc.box, pt.box);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, pt.tex[0]);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, pt.tex[1]);
      for (const p of pt.panels) {
        const isHl = pt.isMain && hl === p.id;
        if (p.curved) {
          gl.uniformMatrix4fv(loc.M, false, pt.base);
          gl.uniform1f(loc.z, 0); gl.uniform1f(loc.rigid, 0);
          if (wire) {
            gl.bindBuffer(gl.ARRAY_BUFFER, p.wbuf); gl.bufferData(gl.ARRAY_BUFFER, p.wdata, gl.DYNAMIC_DRAW);
            bindInterleaved(p.wbuf); gl.uniform1f(loc.hl, isHl ? 1 : 2);
            gl.drawArrays(gl.LINE_LOOP, 0, p.wn);
          } else {
            gl.bindBuffer(gl.ARRAY_BUFFER, p.buf); gl.bufferData(gl.ARRAY_BUFFER, p.data, gl.DYNAMIC_DRAW);
            bindInterleaved(p.buf); gl.uniform1f(loc.hl, isHl ? 1 : 0);
            gl.drawArrays(gl.TRIANGLES, 0, p.n);
          }
        } else {
          gl.uniformMatrix4fv(loc.M, false, mul(pt.base, pt.map[p.id]));
          gl.uniform1f(loc.z, -p.layer * Math.max(pt.thick, radius * .0025) * Math.min(1, fold * 3));
          gl.uniform1f(loc.rigid, 1);
          if (wire) {
            bindInterleaved(p.wbuf); gl.uniform1f(loc.hl, isHl ? 1 : 2);
            gl.drawArrays(gl.LINE_LOOP, 0, p.wn);
          } else {
            bindInterleaved(p.buf); gl.uniform1f(loc.hl, isHl ? 1 : 0);
            gl.drawArrays(gl.TRIANGLES, 0, p.n);
          }
        }
      }
    }
  }
  function draw() { if (!pending) pending = requestAnimationFrame(render); }

  const ptr = new Map(); let pinch = 0;
  canvas.style.touchAction = 'none';
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('pointerdown', e => {
    if (spin) { spin = false; cancelAnimationFrame(spinRaf); canvas.dispatchEvent(new CustomEvent('spinstop')); }
    canvas.setPointerCapture(e.pointerId);
    const isPan = e.button === 2 || e.button === 1;
    ptr.set(e.pointerId, [e.clientX, e.clientY, isPan]);
    if (isPan) canvas.style.cursor = 'move';
  });
  const up = e => { ptr.delete(e.pointerId); pinch = 0; canvas.style.cursor = 'grab'; };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('pointermove', e => {
    const o = ptr.get(e.pointerId); if (!o) return;
    const isPan = o[2] || !!(e.buttons & 6);
    ptr.set(e.pointerId, [e.clientX, e.clientY, isPan]);
    if (ptr.size === 1) {
      const dx = e.clientX - o[0], dy = e.clientY - o[1];
      if (isPan) {
        const ch = Math.max(1, canvas.clientHeight), asp = Math.max(.2, canvas.clientWidth / ch);
        const px2pan = (2 * cam.dist * 1.45 / Math.min(1, asp)) * Math.tan(0.32) / ch;
        cam.panX += dx * px2pan;
        cam.panY -= dy * px2pan;
        canvas.style.cursor = 'move';
      } else {
        cam.rot = ortho(mul(R([1, 0, 0], dy * .011), mul(R([0, 1, 0], dx * .011), cam.rot)));
      }
    }
    else { const [a, b] = [...ptr.values()], dd = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (pinch) cam.dist = Math.max(1, Math.min(9, cam.dist * pinch / dd)); pinch = dd; }
    draw();
  });
  canvas.addEventListener('wheel', e => { e.preventDefault(); cam.dist = Math.max(1, Math.min(9, cam.dist * Math.exp(e.deltaY * .001))); draw(); }, { passive: false });
  canvas.tabIndex = 0;
  canvas.addEventListener('keydown', e => {
    const k = { ArrowLeft: [-.12, 0], ArrowRight: [.12, 0], ArrowUp: [0, -.1], ArrowDown: [0, .1] }[e.key];
    if (k) cam.rot = ortho(mul(R([1, 0, 0], k[1]), mul(R([0, 1, 0], k[0]), cam.rot)));
    else if (e.key === '+' || e.key === '=') cam.dist *= .9;
    else if (e.key === '-') cam.dist *= 1.1; else return;
    e.preventDefault(); draw();
  });
  new ResizeObserver(draw).observe(canvas);
  return {
    setModel, setTexture, setExtras, draw,
    setTransform(pos, rot) { mainPos = pos || [0, 0, 0]; mainRot = rot || [0, 0, 0]; draw(); },
    setExplode(v) { explode = v || 0; draw(); },
    setFold(v) { fold = v; draw(); },
    setTear(v) { tear = v; draw(); },
    setHighlight(id) { if (hl !== id) { hl = id; draw(); } },
    setWireframe(w) { wire = !!w; draw(); },
    setSpin(on) {
      spin = !!on; cancelAnimationFrame(spinRaf);
      if (spin) {
        const loop = () => { if (!spin) return; cam.rot = ortho(mul(R([0, 1, 0], .008), cam.rot)); draw(); spinRaf = requestAnimationFrame(loop); };
        spinRaf = requestAnimationFrame(loop);
      }
    },
    setView(yaw, pitch) { cam.rot = mul(R([1, 0, 0], pitch), R([0, 1, 0], yaw)); cam.dist = 2.7; cam.panX = 0; cam.panY = 0; draw(); },
    snapshot() { render(); return canvas.toDataURL('image/png'); }
  };
}
