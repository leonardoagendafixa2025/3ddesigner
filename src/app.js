(() => {
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const BLEED = 3;
const fmt = n => (Math.round(n * 10) / 10).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const CAMPOS = { L: 'Comprimento (L)', W: 'Largura (W)', D: 'Altura (D)', T: 'Língua de encaixe', G: 'Orelha de cola', th: 'Espessura' };
const LIMITES = { L: [20, 800], W: [10, 600], D: [10, 800], T: [6, 60], G: [6, 80], th: [0.1, 7] };

const faceNova = base => ({ base, src: null, nome: '', escala: 100, x: 0, y: 0, rot: 0 });
const estado = {
  modelo: 'importada', p: { ...MODELOS.importada.padrao },
  faces: { ext: faceNova('#f4f1ea'), int: faceNova('#b99467') },
  desenhos: [], exemplo: false,
  importada: {
    nome: '',
    segs: [], baseSegs: [],
    baseP: { L: 100, W: 50, D: 156 }, folga: 1.5, base: null, eixo: 'z', ajustes: {}
  }
};
const img = { ext: null, int: null };
let paineis = [], geo, tool = 'sel', face = 'ext', view = { x: 0, y: 0, s: 3 };
let painelSel = null, furos = [];
let selecionado = -1, segsSel = [], hoverSeg = -1, pintarSeg = false, inicio = null, inicioC = null, cursor = [0, 0], medida = null, hover = null, snapOn = true;
const tex = { ext: document.createElement('canvas'), int: document.createElement('canvas') };
const svg = $('#cad');
const viewer = Viewer3D($('#gl'));
if (!viewer) { $('#noGl').hidden = false; }

const avisar = t => { $('#msg').textContent = t; };
const caixaArte = () => ({ x: geo.bbox.x - BLEED, y: geo.bbox.y - BLEED, w: geo.bbox.w + 2 * BLEED, h: geo.bbox.h + 2 * BLEED });

/* ---------- Arte ---------- */
function arteExemplo() {
  /* Marca fictícia desenhada sobre a dieline atual, só para o projeto abrir preenchido */
  const b = caixaArte(), k = Math.min(8, 2400 / Math.max(b.w, b.h));
  const c = document.createElement('canvas'); c.width = Math.round(b.w * k); c.height = Math.round(b.h * k);
  const g = c.getContext('2d'); g.scale(k, k); g.translate(-b.x, -b.y);
  g.fillStyle = '#1f4d43'; g.fillRect(b.x, b.y, b.w, b.h);
  for (const p of paineis.filter(p => ['frente', 'verso', 'base'].includes(p.id))) {
    const xs = p.pts.map(q => q[0]), ys = p.pts.map(q => q[1]);
    const x = Math.min(...xs), y = Math.min(...ys), w = Math.max(...xs) - x, h = Math.max(...ys) - y;
    const cx = x + w / 2;
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
    g.fillStyle = '#e8b04b'; g.beginPath(); g.arc(cx, y + h * .36, Math.min(w, h) * .23, 0, 7); g.fill();
    g.fillStyle = '#163a33';
    g.beginPath(); g.moveTo(x, y + h * .52); g.quadraticCurveTo(x + w * .3, y + h * .28, x + w * .62, y + h * .5);
    g.quadraticCurveTo(x + w * .82, y + h * .36, x + w, y + h * .46); g.lineTo(x + w, y + h); g.lineTo(x, y + h); g.fill();
    const s = Math.min(w * .18, h * .13);
    g.fillStyle = '#f5ead2'; g.textAlign = 'center';
    g.font = `700 ${s}px Georgia, serif`;
    g.fillText('Serra', cx, y + h * .68); g.fillText('Clara', cx, y + h * .68 + s);
    g.font = `600 ${s * .38}px system-ui, sans-serif`;
    g.fillText(p.id === 'verso' ? 'Torra média, moído' : 'Café especial  250 g', cx, y + h * .92);
    g.restore();
  }
  return c;
}
function carregarImagem(f, src, mm = null) {
  return new Promise((ok, erro) => {
    const i = new Image();
    i.onload = () => { if (mm) i._mm = mm; img[f] = i; ok(i); };
    i.onerror = erro;
    i.src = src;
  });
}
async function garantirPdfJs() {
  if (window.pdfjsLib) return window.pdfjsLib;
  const cdn = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
  const load = (id, url) => new Promise((ok, err) => {
    const el = document.getElementById('lib-' + id);
    const s = document.createElement('script');
    if (el) s.textContent = el.textContent;
    else { s.src = url; s.onload = ok; s.onerror = err; }
    document.head.appendChild(s);
    if (el) ok();
  });
  await load('pdfworker', cdn + 'pdf.worker.min.js');
  await load('pdf', cdn + 'pdf.min.js');
  if (window.pdfjsLib?.GlobalWorkerOptions && !window.pdfjsLib.GlobalWorkerOptions.workerSrc) window.pdfjsLib.GlobalWorkerOptions.workerSrc = cdn + 'pdf.worker.min.js';
  return window.pdfjsLib;
}
async function carregarPdfArte(f, arq) {
  const lib = await garantirPdfJs();
  const buf = await arq.arrayBuffer();
  const doc = await lib.getDocument({ data: new Uint8Array(buf), isEvalSupported: false }).promise;
  const page = await doc.getPage(1);
  const vp1 = page.getViewport({ scale: 1 });
  const PT = 25.4 / 72;
  const mm = { w: vp1.width * PT, h: vp1.height * PT };
  const esc = Math.min(4, 2048 / Math.max(vp1.width, vp1.height));
  const vp = page.getViewport({ scale: esc });
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.round(vp.width));
  cv.height = Math.max(1, Math.round(vp.height));
  await page.render({ canvasContext: cv.getContext('2d'), viewport: vp, background: 'rgba(0,0,0,0)' }).promise;
  const dataUrl = cv.toDataURL('image/png');
  await carregarImagem(f, dataUrl, mm);
  return { dataUrl, mm };
}
function compor(f) {
  const b = caixaArte(), k = 2048 / Math.max(b.w, b.h), c = tex[f];
  c.width = Math.max(1, Math.round(b.w * k)); c.height = Math.max(1, Math.round(b.h * k));
  const g = c.getContext('2d'), cfg = estado.faces[f];
  g.fillStyle = cfg.base; g.fillRect(0, 0, c.width, c.height);
  const im = f === 'ext' && estado.exemplo ? arteExemplo() : img[f];
  if (im) {
    const girada = cfg.rot % 180 !== 0;
    const iw = girada ? im.height : im.width, ih = girada ? im.width : im.height;
    let s;
    const mm = im._mm || cfg.mm;
    if (mm && mm.w > 0 && mm.h > 0) {
      // PDF com dimensões físicas exatas em mm: encaixa 1:1 na faca
      const targetW = (girada ? mm.h : mm.w) * k;
      s = (targetW / iw) * cfg.escala / 100;
    } else if (geo?.bbox?.w > 0 && geo?.bbox?.h > 0 && Math.abs(iw / ih - geo.bbox.w / geo.bbox.h) < 0.02) {
      // Imagem com mesma proporção da faca: encaixa exatamente na faca (sem esticar para o bleed)
      s = Math.max((geo.bbox.w * k) / iw, (geo.bbox.h * k) / ih) * cfg.escala / 100;
    } else {
      s = Math.max(c.width / iw, c.height / ih) * cfg.escala / 100;
    }
    g.save(); g.translate(c.width / 2 + cfg.x * k, c.height / 2 + cfg.y * k);
    g.rotate(cfg.rot * Math.PI / 180);
    g.drawImage(im, -im.width * s / 2, -im.height * s / 2, im.width * s, im.height * s);
    g.restore();
  }
  /* Desenha linhas de picote (destaque) da faca e dos traços do usuário na textura 3D */
  const perfSegs = [...(geo?.picotes || [])];
  for (const d of estado.desenhos.filter(x => x.camada === 'perf')) perfSegs.push(...amostrarDesenho(d));
  if (perfSegs.length) {
    g.save(); g.scale(c.width / b.w, c.height / b.h);
    if (f === 'int') { g.translate(b.w, 0); g.scale(-1, 1); }
    g.translate(-b.x, -b.y);
    g.strokeStyle = '#92400e'; g.lineWidth = Math.max(.6, b.w * .0028);
    g.setLineDash([Math.max(2, b.w * .012), Math.max(1.5, b.w * .01)]);
    g.beginPath();
    for (const [p, q] of perfSegs) { g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); }
    g.stroke();
    g.restore();
  }
}
/* Cortes fechados desenhados pelo usuário viram janelas (transparência) */
function vazar(f) {
  const b = caixaArte(), c = tex[f], g = c.getContext('2d');
  g.save(); g.scale(c.width / b.w, c.height / b.h);
  if (f === 'int') { g.translate(b.w, 0); g.scale(-1, 1); }
  g.translate(-b.x, -b.y); g.globalCompositeOperation = 'destination-out';
  for (const d of estado.desenhos.filter(d => d.camada === 'cut')) {
    g.beginPath();
    if (d.tipo === 'rect') {
      const x = Math.min(d.a[0], d.b[0]), y = Math.min(d.a[1], d.b[1]), w = Math.abs(d.b[0] - d.a[0]), h = Math.abs(d.b[1] - d.a[1]);
      const r = Math.max(0, Math.min(d.r || 0, Math.min(w, h) / 2));
      if (r > 0 && g.roundRect) g.roundRect(x, y, w, h, r);
      else if (r > 0) { const s = amostrarDesenho(d); s.forEach(([p], i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.closePath(); }
      else g.rect(x, y, w, h);
    } else if (d.tipo === 'circle') g.arc(d.a[0], d.a[1], Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1]), 0, 7);
    else continue;
    g.fill();
  }
  for (const f_ of furos) { g.beginPath(); f_.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.fill(); }
  g.restore();
}
let urls = { ext: '', int: '' };
function atualizarArte(faces = ['ext', 'int']) {
  for (const f of faces) {
    compor(f); vazar(f);
    urls[f] = tex[f].toDataURL('image/png');
    viewer?.setTexture(f === 'ext' ? 0 : 1, tex[f]);
  }
  desenhar();
  if ($('#app').dataset.view === 'imp') desenharImposicao?.();
}
let tArte = 0;
const arteDepois = f => { clearTimeout(tArte); tArte = setTimeout(() => atualizarArte(f), 90); };

function montarFaces() {
  $('#faces').innerHTML = ['ext', 'int'].map(f => {
    const c = estado.faces[f], titulo = f === 'ext' ? 'Externa' : 'Interna';
    const nome = c.src ? c.nome : (f === 'ext' && estado.exemplo ? 'Arte de exemplo (marca fictícia)' : 'Sem arte, só o substrato');
    const faixa = (k, rot, min, max, un) => `<label>${rot}<input type="range" id="${f}-${k}" data-face-k="${f}.${k}" min="${min}" max="${max}" value="${c[k]}"><output>${c[k]}${un}</output></label>`;
    return `<div class="face"><h3>${titulo}</h3><span class="file">${esc(nome)}</span>
      <div class="row"><button data-up="${f}">Enviar arte</button><button data-rot="${f}">Girar 90°</button><button data-clear="${f}">Remover</button></div>
      <input type="file" id="file-${f}" data-file="${f}" accept="image/png,image/jpeg,image/webp,image/svg+xml,application/pdf,.pdf" hidden>
      ${faixa('escala', 'Escala', 10, 300, '%')}${faixa('x', 'Mover X', -300, 300, '')}${faixa('y', 'Mover Y', -300, 300, '')}
      <label>Substrato<input type="color" id="${f}-base" data-face-k="${f}.base" value="${c.base}"></label></div>`;
  }).join('');
}
$('#faces').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const { up, rot, clear } = b.dataset;
  if (up) $(`#file-${up}`).click();
  if (rot) { estado.faces[rot].rot = (estado.faces[rot].rot + 90) % 360; atualizarArte([rot]); }
  if (clear) { Object.assign(estado.faces[clear], { src: null, nome: '', mm: null }); img[clear] = null; if (clear === 'ext') estado.exemplo = false; montarFaces(); atualizarArte([clear]); }
});
$('#faces').addEventListener('input', e => {
  const k = e.target.dataset.faceK; if (!k) return;
  const [f, prop] = k.split('.');
  estado.faces[f][prop] = prop === 'base' ? e.target.value : +e.target.value;
  if (prop !== 'base') e.target.nextElementSibling.textContent = e.target.value + (prop === 'escala' ? '%' : '');
  arteDepois([f]);
});
$('#faces').addEventListener('change', async e => {
  const f = e.target.dataset.file, arq = e.target.files?.[0]; if (!f || !arq) return;
  const ehPdf = arq.type === 'application/pdf' || /\.pdf$/i.test(arq.name);
  if (ehPdf) {
    try {
      avisar(`Renderizando PDF ${arq.name}…`);
      const { dataUrl, mm } = await carregarPdfArte(f, arq);
      Object.assign(estado.faces[f], { src: dataUrl, nome: arq.name, escala: 100, x: 0, y: 0, rot: 0, mm });
      if (f === 'ext') estado.exemplo = false;
      montarFaces(); atualizarArte([f]); avisar(`Arte PDF ${f === 'ext' ? 'externa' : 'interna'} aplicada (${mm.w.toFixed(1)} × ${mm.h.toFixed(1)} mm).`);
    } catch { avisar('Não foi possível ler o PDF. Verifique se o arquivo é válido.'); }
    return;
  }
  const r = new FileReader();
  r.onload = async () => {
    try {
      await carregarImagem(f, r.result);
      Object.assign(estado.faces[f], { src: r.result, nome: arq.name, escala: 100, x: 0, y: 0, rot: 0, mm: null });
      if (f === 'ext') estado.exemplo = false;
      montarFaces(); atualizarArte([f]); avisar(`Arte ${f === 'ext' ? 'externa' : 'interna'} aplicada.`);
    } catch { avisar('Não foi possível ler a imagem. Use PNG, JPG, WebP, SVG ou PDF.'); }
  };
  r.readAsDataURL(arq);
});

/* ---------- Estrutura ---------- */
function montarCampos() {
  const m = MODELOS[estado.modelo];
  $('#modeloRef').textContent = estado.modelo === 'importada' ? estado.importada.nome : m.ref;
  $('#campos').innerHTML = [...m.usa, 'th'].map(k =>
    `<label>${CAMPOS[k]}<input type="number" id="p-${k}" data-p="${k}" value="${estado.p[k]}" min="${LIMITES[k][0]}" max="${LIMITES[k][1]}" step="${k === 'th' ? 0.1 : 1}"></label>`).join('');
}
function reconstruir(enquadrar) {
  const m = MODELOS[estado.modelo];
  let eixo = m.eixo;
  if (estado.modelo === 'importada') {
    const imp = estado.importada;
    if (!imp?.segs?.length && !imp?.baseSegs?.length) {
      geo = { cortes: [], vincos: [], picotes: [], bbox: { x: 0, y: 0, w: 100, h: 100 }, area: 0 };
      paineis = []; furos = [];
      viewer?.setModel({ panels: [], box: [0, 0, 1, 1], thickness: 0.5, axis: 'z' });
      desenhar(); return;
    }
    if (imp.baseSegs && imp.baseP) imp.segs = redimensionarFaca(imp.baseSegs, imp.baseP, estado.p);
    const r = reconhecer(imp.segs, imp.folga, imp.base, imp.ajustes);
    if (r.erro) return avisar(r.erro);
    paineis = r.paineis; geo = r.geo; furos = r.furos; eixo = imp.eixo;
    if (!paineis.some(p => p.id === painelSel)) painelSel = null;
  } else { paineis = m.build(estado.p); geo = geometria(paineis); furos = m.holes ? m.holes(estado.p) : []; painelSel = null; }
  montarPainel();
  const b = caixaArte();
  viewer?.setModel({ panels: paineis, box: [b.x, b.y, b.w, b.h], thickness: estado.p.th, axis: eixo });
  if (typeof syncMontagem3D === 'function') syncMontagem3D();
  viewer?.setHighlight(painelSel);
  const tearBtn = $('#tearBtn');
  if (tearBtn) {
    tearBtn.hidden = !paineis.some(p => p.tear);
    tearVal = 0; tearBtn.classList.remove('active');
    const lbl = tearBtn.querySelector('.lbl'); if (lbl) lbl.textContent = 'Destacar picote'; else tearBtn.textContent = 'Destacar picote';
    viewer?.setTear(0);
  }
  montarSelBar?.();
  $('#blank').textContent = `Planificado ${fmt(geo.bbox.w)} × ${fmt(geo.bbox.h)} mm, ${(geo.area / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 4 })} m² de material`;
  if (enquadrar) enquadrarVista();
  atualizarArte();
  if ($('#app').dataset.view === 'imp') recalcularImposicao?.(false);
}
function montarModelos() {
  if ($('#modeloRef')) $('#modeloRef').textContent = estado.importada?.nome || 'Nenhum modelo carregado';
}
montarModelos();
$('#campos').addEventListener('change', e => {
  const k = e.target.dataset.p; if (!k) return;
  const [min, max] = LIMITES[k]; let v = parseFloat(e.target.value);
  if (!Number.isFinite(v)) v = estado.p[k];
  const c = Math.min(max, Math.max(min, v)); estado.p[k] = c; e.target.value = c;
  avisar(c !== v ? `${CAMPOS[k]} aceita de ${min} a ${max} mm.` : 'Dieline atualizada.');
  reconstruir(true);
});

/* ---------- Prancheta 2D ---------- */
const mx = x => face === 'int' ? 2 * geo.bbox.x + geo.bbox.w - x : x;   /* espelha na face interna */
const paraTela = ([x, y]) => [(mx(x) - view.x) * view.s, (y - view.y) * view.s];
const paraMm = (sx, sy) => [mx(sx / view.s + view.x), sy / view.s + view.y];
function enquadrarVista() {
  const r = svg.getBoundingClientRect(); if (!r.width) return;
  const b = geo.bbox, m = 44;
  view.s = Math.max(.2, Math.min((r.width - 2 * m) / b.w, (r.height - 2 * m) / b.h));
  view.x = b.x + b.w / 2 - r.width / 2 / view.s; view.y = b.y + b.h / 2 - r.height / 2 / view.s;
  desenhar();
}
const caminho = pts => 'M' + pts.map(p => paraTela(p).map(v => v.toFixed(2)).join(' ')).join('L') + 'Z';
const linha = (a, b, attrs) => { const [x1, y1] = paraTela(a), [x2, y2] = paraTela(b); return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" ${attrs}/>`; };
const quadPt = (a, c, b, t) => { const u = 1 - t; return [u*u*a[0] + 2*u*t*c[0] + t*t*b[0], u*u*a[1] + 2*u*t*c[1] + t*t*b[1]]; };
const pontoMeio = d => d.tipo === 'curve' && d.c ? quadPt(d.a, d.c, d.b, .5) : [(d.a[0] + d.b[0]) / 2, (d.a[1] + d.b[1]) / 2];
function amostrarDesenho(d) {
  if (d.tipo === 'line') return [[d.a, d.b]];
  if (d.tipo === 'curve' && d.c) {
    const out = []; let prev = d.a;
    for (let i = 1; i <= 20; i++) { const cur = quadPt(d.a, d.c, d.b, i / 20); out.push([prev, cur]); prev = cur; }
    return out;
  }
  if (d.tipo === 'rect') {
    const x0 = Math.min(d.a[0], d.b[0]), y0 = Math.min(d.a[1], d.b[1]), x1 = Math.max(d.a[0], d.b[0]), y1 = Math.max(d.a[1], d.b[1]);
    const r = Math.max(0, Math.min(d.r || 0, Math.min(x1 - x0, y1 - y0) / 2));
    if (r < 0.05) { const c = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]; return c.map((p, i) => [p, c[(i + 1) % 4]]); }
    const pts = [], addArc = (cx, cy, a0, a1) => { for (let i = 0; i <= 6; i++) { const a = a0 + (a1 - a0) * i / 6; pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); } };
    addArc(x0 + r, y0 + r, Math.PI, Math.PI * 1.5); addArc(x1 - r, y0 + r, -Math.PI / 2, 0);
    addArc(x1 - r, y1 - r, 0, Math.PI / 2); addArc(x0 + r, y1 - r, Math.PI / 2, Math.PI);
    return pts.map((p, i) => [p, pts[(i + 1) % pts.length]]);
  }
  const R = Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1]), pts = [];
  for (let i = 0; i < 36; i++) { const a = 2 * Math.PI * i / 36; pts.push([d.a[0] + Math.cos(a) * R, d.a[1] + Math.sin(a) * R]); }
  return pts.map((p, i) => [p, pts[(i + 1) % 36]]);
}
const COR = { cut: 'var(--cut)', crease: 'var(--crease)', perf: 'var(--perf)', note: 'var(--dim)' };
const DASH = { crease: 'stroke-dasharray="7 4"', perf: 'stroke-dasharray="3 3"' };
function forma(d, extra = '') {
  const st = `fill="none" stroke="${COR[d.camada] || COR.cut}" stroke-width="1.6" stroke-linecap="round" ${DASH[d.camada] || ''} ${extra}`;
  if (d.tipo === 'line') return linha(d.a, d.b, st);
  if (d.tipo === 'curve' && d.c) {
    const [ax, ay] = paraTela(d.a), [cx, cy] = paraTela(d.c), [bx, by] = paraTela(d.b);
    return `<path d="M${ax.toFixed(2)} ${ay.toFixed(2)}Q${cx.toFixed(2)} ${cy.toFixed(2)} ${bx.toFixed(2)} ${by.toFixed(2)}" ${st}/>`;
  }
  if (d.tipo === 'rect') {
    const [x0, y0] = paraTela([Math.min(d.a[0], d.b[0]), Math.min(d.a[1], d.b[1])]);
    const [x1, y1] = paraTela([Math.max(d.a[0], d.b[0]), Math.max(d.a[1], d.b[1])]);
    const x = Math.min(x0, x1), y = Math.min(y0, y1), w = Math.abs(x1 - x0), h = Math.abs(y1 - y0);
    const rs = Math.max(0, Math.min((d.r || 0) * view.s, Math.min(w, h) / 2));
    return `<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" ${rs > 0 ? `rx="${rs.toFixed(2)}" ry="${rs.toFixed(2)}"` : ''} ${st}/>`;
  }
  const [cx, cy] = paraTela(d.a); return `<circle cx="${cx}" cy="${cy}" r="${Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1]) * view.s}" ${st}/>`;
}
function cota(a, b, off, texto) {
  const p = paraTela(a), q = paraTela(b), len = Math.hypot(q[0] - p[0], q[1] - p[1]); if (len < 26) return '';
  let ang = Math.atan2(q[1] - p[1], q[0] - p[0]); if (ang > Math.PI / 2 + .01 || ang < -Math.PI / 2 + .01) ang += Math.PI;
  const nx = -Math.sin(ang) * off, ny = Math.cos(ang) * off;
  const P1 = [p[0] + nx, p[1] + ny], Q1 = [q[0] + nx, q[1] + ny], m = [(P1[0] + Q1[0]) / 2, (P1[1] + Q1[1]) / 2];
  const l = (u, v) => `<line x1="${u[0]}" y1="${u[1]}" x2="${v[0]}" y2="${v[1]}" stroke="var(--dim)" stroke-width=".8"/>`;
  const tick = u => l([u[0] - 3, u[1] + 3], [u[0] + 3, u[1] - 3]);
  return l(p, P1) + l(q, Q1) + l(P1, Q1) + tick(P1) + tick(Q1) +
    `<text x="${m[0]}" y="${m[1]}" dy="-4" text-anchor="middle" font-size="12.5" transform="rotate(${ang * 180 / Math.PI} ${m[0]} ${m[1]})" paint-order="stroke" stroke="var(--table)" stroke-width="4">${texto}</text>`;
}
function desenhar() {
  if (!geo) return;
  const r = svg.getBoundingClientRect(); if (!r.width) return;
  const on = id => $(id).checked, b = geo.bbox, a = caixaArte(), o = [];
  let passo = 1; while (passo * view.s < 14) passo *= [2, 2.5, 2][String(passo)[0] === '1' ? 0 : String(passo)[0] === '2' ? 1 : 2];
  const gx = ((-view.x * view.s) % (passo * view.s)), gy = ((-view.y * view.s) % (passo * view.s));
  o.push(`<defs><pattern id="grade" width="${passo * view.s}" height="${passo * view.s}" patternUnits="userSpaceOnUse" x="${gx}" y="${gy}"><path d="M${passo * view.s} 0H0V${passo * view.s}" fill="none" stroke="var(--grid)" stroke-width=".6"/></pattern>
    <clipPath id="recorte">${paineis.map(p => `<path d="${caminho(p.pts)}"/>`).join('')}</clipPath></defs><rect width="100%" height="100%" fill="url(#grade)"/>`);
  if (on('#lyBleed')) o.push(paineis.map(p => `<path d="${caminho(p.pts)}" fill="none" stroke="var(--bleed)" stroke-opacity=".38" stroke-width="${2 * BLEED * view.s}" stroke-linejoin="round"/>`).join(''));
  o.push(paineis.map(p => `<path d="${caminho(p.pts)}" fill="var(--sheet)" data-id="${p.id}"/>`).join(''));
  if (on('#lyArt')) {
    /* a textura interna já vem desenhada vista por dentro; paraTela espelha o ponto de partida */
    const [x, y] = paraTela([face === 'int' ? a.x + a.w : a.x, a.y]);
    o.push(`<g clip-path="url(#recorte)" pointer-events="none"><image href="${urls[face]}" x="${x}" y="${y}" width="${a.w * view.s}" height="${a.h * view.s}" preserveAspectRatio="none"/></g>`);
  }
  o.push(furos.map(f => `<path d="${caminho(f)}" fill="var(--table)" pointer-events="none"/>`).join(''));
  const marca = hover || painelSel;
  if (marca) { const p = paineis.find(p => p.id === marca); if (p) o.push(`<path d="${caminho(p.pts)}" fill="var(--accent)" fill-opacity=".3" pointer-events="none"/>`); }
  if (on('#lyCrease')) o.push(geo.vincos.map(([p, q]) => linha(p, q, 'stroke="var(--crease)" stroke-width="1.4" stroke-dasharray="7 4"')).join(''));
  if ($('#lyPerf')?.checked && geo.picotes?.length) o.push(geo.picotes.map(([p, q]) => linha(p, q, 'stroke="var(--perf)" stroke-width="1.4" stroke-dasharray="3 3"')).join(''));
  if (on('#lyCut')) o.push(geo.cortes.map(([p, q]) => linha(p, q, 'stroke="var(--cut)" stroke-width="1.5" stroke-linecap="round"')).join(''));
  if (segsSel.length && estado.importada?.segs?.length) {
    o.push(segsSel.map(idx => {
      const s = estado.importada.segs[idx];
      return s ? linha(s.a, s.b, 'stroke="var(--accent)" stroke-width="5" stroke-linecap="round" opacity=".72"') : '';
    }).join(''));
  }
  if (tool === 'editseg' && hoverSeg >= 0 && estado.importada?.segs?.[hoverSeg]) {
    const hs = estado.importada.segs[hoverSeg];
    o.push(linha(hs.a, hs.b, 'stroke="#f59e0b" stroke-width="5.5" stroke-linecap="round" opacity=".85"'));
  }
  if (on('#lyDim')) {
    const esq = face === 'int' ? b.x + b.w : b.x, dir = face === 'int' ? b.x : b.x + b.w;
    o.push(cota([esq, b.y + b.h], [dir, b.y + b.h], 28, fmt(b.w)));
    o.push(cota([esq, b.y], [esq, b.y + b.h], 28, fmt(b.h)));
    const vistos = new Set();
    for (const p of paineis.filter(p => p.layer === 0)) {
      const xs = p.pts.map(q => q[0]), ys = p.pts.map(q => q[1]);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      if ((x1 - x0) * view.s < 24 || (y1 - y0) * view.s < 24) continue;
      const w = fmt(x1 - x0), h = fmt(y1 - y0);
      const xKey = `${Math.round(x0 * 2)}_${Math.round(x1 * 2)}`;
      if (!vistos.has(xKey)) { vistos.add(xKey); o.push(cota([x0, y0], [x1, y0], face === 'int' ? -18 : 18, w)); }
      if (!vistos.has('h' + h)) { vistos.add('h' + h); o.push(cota([x1, y0], [x1, y1], face === 'int' ? -18 : 18, h)); }
    }
  }
  o.push(estado.desenhos.map((d, i) => {
    let s = (i === selecionado ? forma(d, 'style="stroke:var(--accent);stroke-width:4;opacity:.45"') : '') + forma(d);
    if (i === selecionado) {
      const [ax, ay] = paraTela(d.a), [bx, by] = paraTela(d.b);
      if (d.tipo === 'curve' && d.c) s += linha(d.a, d.c, 'stroke="var(--accent)" stroke-width=".9" stroke-dasharray="3 3" opacity=".7"') + linha(d.c, d.b, 'stroke="var(--accent)" stroke-width=".9" stroke-dasharray="3 3" opacity=".7"');
      s += `<circle cx="${ax}" cy="${ay}" r="6" fill="var(--panel-solid)" stroke="var(--accent)" stroke-width="2" data-handle="a" style="cursor:move"/>`;
      s += `<circle cx="${bx}" cy="${by}" r="6" fill="var(--panel-solid)" stroke="var(--accent)" stroke-width="2" data-handle="b" style="cursor:move"/>`;
      if (d.tipo === 'line' || d.tipo === 'curve') {
        const [mx_, my_] = paraTela(pontoMeio(d));
        s += `<polygon points="${mx_},${my_-7} ${mx_+7},${my_} ${mx_},${my_+7} ${mx_-7},${my_}" fill="var(--accent)" stroke="#fff" stroke-width="1.5" data-handle="m" style="cursor:move"/>`;
      }
    }
    return s;
  }).join(''));
  if (inicio && tool !== 'measure') {
    if (tool === 'curve' && inicioC) {
      const cTmp = [2 * cursor[0] - (inicio[0] + inicioC[0]) / 2, 2 * cursor[1] - (inicio[1] + inicioC[1]) / 2];
      o.push(linha(inicio, inicioC, 'stroke="var(--dim)" stroke-width="1" stroke-dasharray="3 3" opacity=".6"'));
      o.push(forma({ tipo: 'curve', camada: $('#drawLayer').value, a: inicio, b: inicioC, c: cTmp }, 'opacity=".85"'));
    } else {
      o.push(forma({ tipo: tool === 'curve' ? 'line' : tool, camada: $('#drawLayer').value, a: inicio, b: cursor }, 'opacity=".75"'));
    }
  }
  const m = tool === 'measure' && inicio ? { a: inicio, b: cursor } : medida;
  if (m) o.push(linha(m.a, m.b, 'stroke="var(--accent)" stroke-width="1.5"') + cota(m.a, m.b, 16, `${fmt(Math.hypot(m.b[0] - m.a[0], m.b[1] - m.a[1]))} mm`));
  if (tool !== 'sel' && tool !== 'editseg') { const [x, y] = paraTela(cursor); o.push(`<rect x="${x - 4}" y="${y - 4}" width="8" height="8" fill="none" stroke="var(--accent)" stroke-width="1.5"/>`); }
  svg.innerHTML = o.join('');
}

/* Atração: vértices e meios de linhas primeiro, depois grade de 1 mm */
function atrair(p, orto) {
  if (!snapOn) return orto && inicio ? (Math.abs(p[0] - inicio[0]) > Math.abs(p[1] - inicio[1]) ? [p[0], inicio[1]] : [inicio[0], p[1]]) : [...p];
  const alvos = [];
  const seg = [...geo.cortes, ...geo.vincos, ...estado.desenhos.flatMap(amostrarDesenho)];
  for (const [a, b] of seg) alvos.push(a, b, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
  let q = null, melhor = 10 / view.s;
  for (const t of alvos) { const d = Math.hypot(t[0] - p[0], t[1] - p[1]); if (d < melhor) { melhor = d; q = t; } }
  q = q ? [...q] : [Math.round(p[0]), Math.round(p[1])];
  if (orto && inicio) Math.abs(q[0] - inicio[0]) > Math.abs(q[1] - inicio[1]) ? q[1] = inicio[1] : q[0] = inicio[0];
  return q;
}
function distancia(d, p) {
  const seg = (a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); };
  if (d.tipo === 'circle') return Math.abs(Math.hypot(p[0] - d.a[0], p[1] - d.a[1]) - Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1]));
  return Math.min(...amostrarDesenho(d).map(([a, b]) => seg(a, b)));
}
const sagitta = d => {
  if (d.tipo !== 'curve' || !d.c) return 0;
  const m = pontoMeio(d), dx = d.b[0] - d.a[0], dy = d.b[1] - d.a[1], l = Math.hypot(dx, dy) || 1;
  return ((m[0] - d.a[0]) * -dy + (m[1] - d.a[1]) * dx) / l;
};
function selecionarCadeiaSegs(idxIni) {
  const list = estado.importada?.segs || [];
  const base = list[idxIni];
  if (!base) return [];
  const alvoTipo = base.t, vis = new Set([idxIni]), fila = [idxIni];
  const perto = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) <= 0.35;
  while (fila.length) {
    const cur = list[fila.pop()];
    for (let i = 0; i < list.length; i++) {
      if (vis.has(i) || list[i].t !== alvoTipo) continue;
      if (perto(cur.a, list[i].a) || perto(cur.a, list[i].b) || perto(cur.b, list[i].a) || perto(cur.b, list[i].b)) {
        vis.add(i); fila.push(i);
      }
    }
  }
  return [...vis];
}
function montarSelBar() {
  const bar = $('#selBar'), ap3d = $('#apply3d');
  if (ap3d) ap3d.hidden = !estado.desenhos.some(d => d.camada === 'cut' || d.camada === 'crease' || d.camada === 'perf');
  const d = estado.desenhos[selecionado];
  const props = $('#selProps'), tog = $('#selCurveToggle'), dup = $('#selDup');
  if (!d && segsSel.length && estado.importada?.segs?.length) {
    const s0 = estado.importada.segs[segsSel[0]];
    if (!s0) { segsSel = []; if (bar) bar.hidden = true; return; }
    bar.hidden = false;
    $$('[data-sel-camada]').forEach(b => {
      b.hidden = b.dataset.selCamada === 'note';
      b.setAttribute('aria-pressed', b.dataset.selCamada === s0.t);
    });
    if (tog) tog.hidden = true;
    if (dup) dup.hidden = true;
    props.innerHTML = `<span style="font-size:11.5px;font-weight:600;color:var(--mute);padding:0 4px">${segsSel.length} linha(s)</span><button type="button" id="selChain">Ligados</button><button type="button" id="selClearSegs">Limpar</button>`;
    return;
  }
  if (!d) { if (bar) bar.hidden = true; return; }
  bar.hidden = false;
  $$('[data-sel-camada]').forEach(b => { b.hidden = false; b.setAttribute('aria-pressed', b.dataset.selCamada === d.camada); });
  if (dup) dup.hidden = false;
  tog.hidden = !(d.tipo === 'line' || d.tipo === 'curve');
  tog.textContent = d.tipo === 'curve' ? 'Retificar' : 'Curvar linha';
  if (d.tipo === 'line' || d.tipo === 'curve') {
    const comp = Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1]), sag = sagitta(d);
    props.innerHTML = `<label>Comp.<input type="number" step="0.5" min="0.5" data-sp="len" value="${+comp.toFixed(1)}">mm</label>` +
      `<label>Curva<input type="number" step="1" data-sp="sag" value="${+sag.toFixed(1)}">mm</label>`;
  } else if (d.tipo === 'rect') {
    const w = Math.abs(d.b[0] - d.a[0]), h = Math.abs(d.b[1] - d.a[1]);
    props.innerHTML = `<label>L<input type="number" step="0.5" min="0.5" data-sp="rw" value="${+w.toFixed(1)}"></label>` +
      `<label>A<input type="number" step="0.5" min="0.5" data-sp="rh" value="${+h.toFixed(1)}"></label>` +
      `<label>Canto<input type="number" step="0.5" min="0" data-sp="rr" value="${+(d.r || 0).toFixed(1)}">r</label>`;
  } else if (d.tipo === 'circle') {
    const diam = 2 * Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1]);
    props.innerHTML = `<label>Ø<input type="number" step="0.5" min="1" data-sp="cd" value="${+diam.toFixed(1)}">mm</label>`;
  }
}
function concluir(b) {
  if (tool === 'measure') {
    if (Math.hypot(b[0] - inicio[0], b[1] - inicio[1]) < .05) return;
    const dx = Math.abs(b[0] - inicio[0]), dy = Math.abs(b[1] - inicio[1]), d = Math.hypot(dx, dy);
    medida = { a: inicio, b }; avisar(`Distância ${fmt(d)} mm · ΔX ${fmt(dx)} · ΔY ${fmt(dy)} · ${Math.round(Math.atan2(dy, dx) * 180 / Math.PI)}°`);
    inicio = null; desenhar(); return;
  }
  if (tool === 'curve' && !inicioC) {
    if (Math.hypot(b[0] - inicio[0], b[1] - inicio[1]) < .05) return;
    inicioC = b; avisar('Mova o mouse para curvar a linha e clique no 3º ponto para finalizar.'); desenhar(); return;
  }
  const camada = $('#drawLayer').value;
  if (tool === 'curve') {
    const c = [2 * b[0] - (inicio[0] + inicioC[0]) / 2, 2 * b[1] - (inicio[1] + inicioC[1]) / 2];
    estado.desenhos.push({ tipo: 'curve', camada, a: inicio, b: inicioC, c });
  } else {
    if (Math.hypot(b[0] - inicio[0], b[1] - inicio[1]) < .05) return;
    estado.desenhos.push({ tipo: tool, camada, a: inicio, b });
  }
  selecionado = estado.desenhos.length - 1;
  inicio = null; inicioC = null; $('#len').value = '';
  montarSelBar();
  avisar('Criado! Use a barra abaixo para trocar Corte / Vinco / Picote ou curvar/ajustar medidas.');
  (camada === 'cut' || camada === 'perf') ? atualizarArte() : desenhar();
}
const acharSegFaca = p => {
  const list = estado.importada?.segs || [];
  let md = 7 / view.s, hit = -1;
  for (let i = 0; i < list.length; i++) {
    const s = list[i], dx = s.b[0] - s.a[0], dy = s.b[1] - s.a[1];
    const t = Math.max(0, Math.min(1, ((p[0] - s.a[0]) * dx + (p[1] - s.a[1]) * dy) / (dx * dx + dy * dy || 1)));
    const k = Math.hypot(p[0] - s.a[0] - t * dx, p[1] - s.a[1] - t * dy);
    if (k < md) { md = k; hit = i; }
  }
  return hit;
};
const dedos = new Map(); let arrasto = null, pinca = 0;
const local = e => { const r = svg.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
function zoom(f, [sx, sy]) {
  const s = Math.max(.15, Math.min(60, view.s * f));
  view.x += sx / view.s - sx / s; view.y += sy / view.s - sy / s; view.s = s; desenhar();
}
svg.addEventListener('pointerdown', e => {
  svg.focus({ preventScroll: true }); svg.setPointerCapture(e.pointerId);
  const l = local(e); dedos.set(e.pointerId, l);
  if (dedos.size > 1) { arrasto = null; return; }
  const hd = e.target.dataset?.handle;
  if (tool === 'sel' && hd && selecionado >= 0) {
    arrasto = { handle: hd, de: l, moveu: false }; svg.classList.add('drag-pt'); return;
  }
  if (tool === 'sel' || e.button === 1) { arrasto = { de: l, vx: view.x, vy: view.y, moveu: false, id: e.target.dataset?.id || null }; return; }
  if (tool === 'editseg') {
    pintarSeg = true; selecionado = -1;
    const hit = acharSegFaca(paraMm(...l));
    if (hit >= 0) {
      if (e.shiftKey) {
        for (const k of selecionarCadeiaSegs(hit)) if (!segsSel.includes(k)) segsSel.push(k);
      } else {
        const pos = segsSel.indexOf(hit);
        if (pos >= 0) segsSel.splice(pos, 1); else segsSel.push(hit);
      }
      montarSelBar(); desenhar();
    }
    return;
  }
  const q = atrair(paraMm(...l), e.shiftKey); cursor = q;
  if (!inicio) { inicio = q; inicioC = null; medida = null; avisar('Clique no 2º ponto ou digite a medida e tecle Enter. Shift trava o ângulo.'); desenhar(); }
  else concluir(q);
});
svg.addEventListener('pointermove', e => {
  const l = local(e);
  if (dedos.has(e.pointerId)) dedos.set(e.pointerId, l);
  if (dedos.size === 2) { const [a, b] = [...dedos.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinca) zoom(d / pinca, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]); pinca = d; return; }
  const mm = paraMm(...l);
  cursor = tool === 'sel' && !arrasto?.handle ? mm : atrair(mm, e.shiftKey);
  $('#coord').textContent = `X ${fmt(cursor[0])}  Y ${fmt(cursor[1])}`;
  if (arrasto?.handle && selecionado >= 0) {
    const d = estado.desenhos[selecionado], q = atrair(mm, e.shiftKey); arrasto.moveu = true;
    if (arrasto.handle === 'm') {
      d.tipo = 'curve';
      d.c = [2 * q[0] - (d.a[0] + d.b[0]) / 2, 2 * q[1] - (d.a[1] + d.b[1]) / 2];
    } else if (arrasto.handle === 'a' || arrasto.handle === 'b') {
      const antigo = d[arrasto.handle]; d[arrasto.handle] = q;
      if (d.c) { d.c = [d.c[0] + (q[0] - antigo[0]) * .5, d.c[1] + (q[1] - antigo[1]) * .5]; }
    }
    montarSelBar(); desenhar(); return;
  }
  if (arrasto) {
    const dx = l[0] - arrasto.de[0], dy = l[1] - arrasto.de[1];
    if (Math.hypot(dx, dy) > 3) arrasto.moveu = true;
    view.x = arrasto.vx - dx / view.s; view.y = arrasto.vy - dy / view.s; desenhar(); return;
  }
  if (tool === 'editseg') {
    const h = acharSegFaca(mm);
    if (pintarSeg && h >= 0 && !segsSel.includes(h)) { segsSel.push(h); montarSelBar(); }
    if (h !== hoverSeg || pintarSeg) { hoverSeg = h; desenhar(); }
    return;
  }
  const id = tool === 'sel' ? e.target.dataset?.id || null : null;
  if (id !== hover) { hover = id; viewer?.setHighlight(id || painelSel); if (id) avisar(paineis.find(p => p.id === id).nome); desenhar(); }
  else if (tool !== 'sel') desenhar();
});
const soltar = e => {
  dedos.delete(e.pointerId); pinca = 0; svg.classList.remove('drag-pt');
  if (pintarSeg) { pintarSeg = false; return; }
  if (arrasto?.handle) {
    const d = estado.desenhos[selecionado];
    if (d && (d.camada === 'cut' || d.camada === 'perf')) atualizarArte();
    arrasto = null; return;
  }
  if (arrasto && !arrasto.moveu && tool === 'sel') {
    const p = paraMm(...arrasto.de); let m = 10 / view.s; selecionado = -1; segsSel = [];
    estado.desenhos.forEach((d, i) => { const k = distancia(d, p); if (k < m) { m = k; selecionado = i; } });
    if (selecionado < 0 && estado.importada?.segs?.length) {
      let mdSeg = 6 / view.s, hitSeg = -1;
      estado.importada.segs.forEach((s, idx) => {
        const dx = s.b[0] - s.a[0], dy = s.b[1] - s.a[1], t = Math.max(0, Math.min(1, ((p[0] - s.a[0]) * dx + (p[1] - s.a[1]) * dy) / (dx * dx + dy * dy || 1)));
        const k = Math.hypot(p[0] - s.a[0] - t * dx, p[1] - s.a[1] - t * dy);
        if (k < mdSeg) { mdSeg = k; hitSeg = idx; }
      });
      if (hitSeg >= 0) segsSel = e.shiftKey ? selecionarCadeiaSegs(hitSeg) : [hitSeg];
    }
    if (estado.modelo === 'importada') { painelSel = (selecionado < 0 && !segsSel.length) ? arrasto.id : null; viewer?.setHighlight(painelSel); montarPainel(); }
    montarSelBar(); desenhar();
  }
  arrasto = null;
};
svg.addEventListener('pointerup', soltar); svg.addEventListener('pointercancel', soltar);
svg.addEventListener('pointerleave', () => { if (hover) { hover = null; viewer?.setHighlight(painelSel); desenhar(); } });
svg.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(-e.deltaY * .0012), local(e)); }, { passive: false });
$('#len').addEventListener('keydown', e => {
  if (e.key !== 'Enter') return;
  const v = parseFloat(e.target.value);
  if (!inicio) return avisar('Marque o 1º ponto na prancheta antes de digitar a medida.');
  if (!(v > 0)) return avisar('Digite uma medida maior que zero.');
  const dx = cursor[0] - inicio[0], dy = cursor[1] - inicio[1], d = Math.hypot(dx, dy);
  concluir(d < .01 ? [inicio[0] + v, inicio[1]] : [inicio[0] + dx / d * v, inicio[1] + dy / d * v]);
});
function escolher(t) {
  tool = t; inicio = null; inicioC = null; medida = null;
  $$('[data-tool]').forEach(b => b.setAttribute('aria-pressed', b.dataset.tool === t));
  svg.classList.toggle('drawing', t !== 'sel'); desenhar();
}
function apagar() {
  if (segsSel.length && estado.importada?.segs?.length) {
    const rm = new Set(segsSel);
    if (estado.importada.baseSegs?.length === estado.importada.segs.length) estado.importada.baseSegs = estado.importada.baseSegs.filter((_, i) => !rm.has(i));
    estado.importada.segs = estado.importada.segs.filter((_, i) => !rm.has(i));
    segsSel = []; montarSelBar(); reconstruir(false); atualizarArte(); avisar('Linha(s) da faca apagada(s).');
    return;
  }
  if (selecionado < 0) return avisar('Selecione um elemento desenhado ou uma linha da faca para apagar.');
  estado.desenhos.splice(selecionado, 1); selecionado = -1; montarSelBar(); atualizarArte(); avisar('Elemento apagado.');
}
function desfazer() {
  if (!estado.desenhos.length) return avisar('Não há desenho para desfazer.');
  estado.desenhos.pop(); selecionado = -1; montarSelBar(); atualizarArte(); avisar('Último desenho desfeito.');
}
$$('[data-tool]').forEach(b => b.onclick = () => escolher(b.dataset.tool));
$('#undo').onclick = desfazer; $('#del').onclick = apagar; $('#fit').onclick = enquadrarVista;
$('#snapBtn').onclick = e => { snapOn = !snapOn; e.currentTarget.setAttribute('aria-pressed', snapOn); avisar(snapOn ? 'Imã ativado (vértices e grade).' : 'Imã desativado (desenho livre).'); };
$$('[data-sel-camada]').forEach(b => b.onclick = () => {
  if (segsSel.length && estado.importada?.segs?.length) {
    const nt = b.dataset.selCamada;
    if (nt === 'note') return;
    for (const idx of segsSel) {
      if (estado.importada.segs[idx]) estado.importada.segs[idx].t = nt;
      if (estado.importada.baseSegs?.[idx]) estado.importada.baseSegs[idx].t = nt;
    }
    montarSelBar(); reconstruir(false); atualizarArte(); avisar(`${segsSel.length} linha(s) da faca alterada(s) para ${b.textContent.trim()}.`);
    return;
  }
  const d = estado.desenhos[selecionado]; if (!d) return;
  d.camada = b.dataset.selCamada;
  $('#drawLayer').value = d.camada;
  montarSelBar(); atualizarArte(); avisar(`Linha alterada para ${b.textContent.trim()}.`);
});
$('#selProps').addEventListener('click', e => {
  if (e.target.id === 'selChain' && segsSel.length) {
    const novos = new Set(segsSel);
    for (const i of segsSel) for (const k of selecionarCadeiaSegs(i)) novos.add(k);
    segsSel = [...novos];
    montarSelBar(); desenhar();
    avisar(`${segsSel.length} linha(s) conectadas selecionadas.`);
  }
  if (e.target.id === 'selClearSegs') {
    segsSel = []; hoverSeg = -1; montarSelBar(); desenhar();
  }
});
$('#selProps').addEventListener('change', e => {
  const d = estado.desenhos[selecionado], k = e.target.dataset.sp, v = parseFloat(e.target.value);
  if (!d || !k || !Number.isFinite(v)) return;
  if (k === 'len' && v > 0) {
    const dx = d.b[0] - d.a[0], dy = d.b[1] - d.a[1], l = Math.hypot(dx, dy) || 1, sc = v / l;
    d.b = [d.a[0] + dx * sc, d.a[1] + dy * sc];
    if (d.c) d.c = [d.a[0] + (d.c[0] - d.a[0]) * sc, d.a[1] + (d.c[1] - d.a[1]) * sc];
  } else if (k === 'sag') {
    if (Math.abs(v) < 0.1) { d.tipo = 'line'; delete d.c; }
    else {
      d.tipo = 'curve';
      const dx = d.b[0] - d.a[0], dy = d.b[1] - d.a[1], l = Math.hypot(dx, dy) || 1;
      const mid = [(d.a[0] + d.b[0]) / 2, (d.a[1] + d.b[1]) / 2], m = [mid[0] + (-dy / l) * v, mid[1] + (dx / l) * v];
      d.c = [2 * m[0] - mid[0], 2 * m[1] - mid[1]];
    }
  } else if (k === 'rw' && v > 0) { const x0 = Math.min(d.a[0], d.b[0]), y0 = Math.min(d.a[1], d.b[1]), h = Math.abs(d.b[1] - d.a[1]); d.a = [x0, y0]; d.b = [x0 + v, y0 + h]; }
  else if (k === 'rh' && v > 0) { const x0 = Math.min(d.a[0], d.b[0]), y0 = Math.min(d.a[1], d.b[1]), w = Math.abs(d.b[0] - d.a[0]); d.a = [x0, y0]; d.b = [x0 + w, y0 + v]; }
  else if (k === 'rr') d.r = Math.max(0, v);
  else if (k === 'cd' && v > 0) d.b = [d.a[0] + v / 2, d.a[1]];
  montarSelBar(); atualizarArte();
});
$('#selCurveToggle').onclick = () => {
  const d = estado.desenhos[selecionado]; if (!d) return;
  if (d.tipo === 'curve') { d.tipo = 'line'; delete d.c; }
  else {
    d.tipo = 'curve';
    const dx = d.b[0] - d.a[0], dy = d.b[1] - d.a[1], l = Math.hypot(dx, dy) || 1, sag = Math.max(8, l * .16);
    const mid = [(d.a[0] + d.b[0]) / 2, (d.a[1] + d.b[1]) / 2], m = [mid[0] + (-dy / l) * sag, mid[1] + (dx / l) * sag];
    d.c = [2 * m[0] - mid[0], 2 * m[1] - mid[1]];
  }
  montarSelBar(); atualizarArte(); avisar(d.tipo === 'curve' ? 'Arraste o losango central para ajustar a curva!' : 'Convertida em linha reta.');
};
$('#selDup').onclick = () => {
  const d = estado.desenhos[selecionado]; if (!d) return;
  const copy = JSON.parse(JSON.stringify(d));
  [copy.a, copy.b, copy.c].filter(Boolean).forEach(q => { q[0] += 10; q[1] += 10; });
  estado.desenhos.push(copy); selecionado = estado.desenhos.length - 1;
  montarSelBar(); atualizarArte(); avisar('Elemento duplicado.');
};
$('#selDel').onclick = apagar;
$('#apply3d').onclick = () => {
  const baseSegs = [
    ...geo.cortes.map(([a, b]) => ({ a: [...a], b: [...b], t: 'cut' })),
    ...geo.vincos.map(([a, b]) => ({ a: [...a], b: [...b], t: 'crease' })),
    ...(geo.picotes || []).map(([a, b]) => ({ a: [...a], b: [...b], t: 'perf' }))
  ];
  for (const d of estado.desenhos) if (d.camada !== 'note') for (const [a, b] of amostrarDesenho(d)) baseSegs.push({ a: [...a], b: [...b], t: d.camada });
  const r = reconhecer(baseSegs, estado.importada?.folga || 3.0, estado.importada?.base || null, estado.importada?.ajustes || {});
  if (r.erro) return avisar(r.erro);
  const nome = estado.importada?.nome || 'Faca personalizada';
  const baseP = estimarDimensoes(r.paineis, r.geo);
  estado.importada = { nome, segs: baseSegs, baseSegs, baseP, folga: estado.importada?.folga || 3.0, base: estado.importada?.base || null, eixo: estado.importada?.eixo || 'z', ajustes: estado.importada?.ajustes || {} };
  estado.modelo = 'importada'; estado.p = { ...baseP, th: estado.p.th || .5 };
  estado.desenhos = estado.desenhos.filter(d => d.camada === 'note'); selecionado = -1;
  montarCampos(); reconstruir(false); montarSelBar();
  avisar(`Linhas aplicadas ao 3D (${r.paineis.length} painéis reconhecidos).`);
};
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { inicio = null; inicioC = null; medida = null; selecionado = -1; segsSel = []; montarSelBar(); desenhar(); return; }
  if (e.target.matches('input, select, textarea')) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); desfazer(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const t = { v: 'sel', e: 'editseg', l: 'line', a: 'curve', r: 'rect', c: 'circle', m: 'measure' }[e.key.toLowerCase()];
  if (t) escolher(t);
  if (e.key === 'Delete' || e.key === 'Backspace') apagar();
});
$$('[data-face]').forEach(b => b.onclick = () => {
  face = b.dataset.face; $$('[data-face]').forEach(x => x.setAttribute('aria-pressed', x === b)); desenhar();
  viewer?.setView(face === 'int' ? -0.6 : -0.6, face === 'int' ? 0.95 : 0.38);
  if (face === 'int') setFold(Math.min(+$('#fold').value, 55));
});
$$('.layers input').forEach(i => i.onchange = desenhar);

/* ---------- 3D ---------- */
function setFold(v) {
  const fEl = $('#fold'); fEl.value = v;
  fEl.style.setProperty('--pct', Math.max(0, Math.min(100, v)) + '%');
  $('#foldOut').textContent = Math.round(v) + '%';
  viewer?.setFold(v / 100);
}
let anim = 0, tearVal = 0, tearAnim = 0;
const setBtnLbl = (sel, txt) => { const el = $(sel), l = el?.querySelector('.lbl'); if (l) l.textContent = txt; else if (el) el.textContent = txt; };
const parar = () => { cancelAnimationFrame(anim); anim = 0; $('#play')?.classList.remove('playing'); setBtnLbl('#play', 'Animar'); };
$('#tearBtn').onclick = () => {
  cancelAnimationFrame(tearAnim);
  const alvo = tearVal > 0.5 ? 0 : 1, de = tearVal, t0 = performance.now(), dur = 750;
  $('#tearBtn').classList.toggle('active', !!alvo);
  setBtnLbl('#tearBtn', alvo ? 'Fechar picote' : 'Destacar picote');
  const step = t => {
    const k = Math.min(1, (t - t0) / dur);
    tearVal = de + (alvo - de) * (k * k * (3 - 2 * k));
    viewer?.setTear(tearVal);
    if (k < 1) tearAnim = requestAnimationFrame(step);
  };
  tearAnim = requestAnimationFrame(step);
};
$('#fold').addEventListener('input', e => { parar(); setFold(+e.target.value); });
$('#play').onclick = () => {
  if (anim) return parar();
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return setFold(+$('#fold').value > 50 ? 0 : 100);
  const abrir = +$('#fold').value >= 100; const de = abrir ? 100 : +$('#fold').value, ate = abrir ? 0 : 100;
  const t0 = performance.now(), dur = 2600 * Math.abs(ate - de) / 100;
  $('#play').classList.add('playing');
  setBtnLbl('#play', 'Pausar');
  const passo = t => { const k = Math.min(1, (t - t0) / dur); setFold(de + (ate - de) * k); k < 1 ? anim = requestAnimationFrame(passo) : parar(); };
  anim = requestAnimationFrame(passo);
};
$$('[data-cam]').forEach(b => b.onclick = () => {
  $$('[data-cam]').forEach(x => x.setAttribute('aria-pressed', x === b));
  viewer?.setView(...b.dataset.cam.split(',').map(Number));
});
$('#wire3d').onclick = e => {
  const on = e.currentTarget.getAttribute('aria-pressed') !== 'true';
  e.currentTarget.setAttribute('aria-pressed', on);
  viewer?.setWireframe(on);
};
$$('[data-view]').forEach(b => { if (b.tagName === 'BUTTON') b.onclick = () => {
  $('#app').dataset.view = b.dataset.view;
  $$('button[data-view]').forEach(x => x.setAttribute('aria-pressed', x === b));
  requestAnimationFrame(() => {
    if (b.dataset.view === 'imp') recalcularImposicao(true);
    else { enquadrarVista(); viewer?.draw(); }
  });
}; });

/* ---------- Exportação ---------- */
const slug = () => ($('#nome').value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^[-._]+|[-._]+$/g, '').slice(0, 100) || 'embalagem');
let downloads;
const capacidade = window.claude?.use ? window.claude.use('downloads').then(d => downloads = d) : null;
async function baixar(nome, dados, tipo) {
  try {
    if (window.self !== window.top && location.search.includes('cep=1')) {
      if (dados instanceof Blob) {
        const b64 = await new Promise((ok, err) => {
          const r = new FileReader();
          r.onload = () => ok(String(r.result || '').split(',')[1] || '');
          r.onerror = err;
          r.readAsDataURL(dados);
        });
        window.parent.postMessage({ tipo: 'primacor-baixar', nome, mime: tipo, base64: b64 }, '*');
      } else {
        window.parent.postMessage({ tipo: 'primacor-baixar', nome, mime: tipo, texto: String(dados) }, '*');
      }
      avisar(`Solicitando gravação de ${nome}...`);
      return;
    }
    if (capacidade) {
      await capacidade;
      if (!downloads) return avisar('Esta visualização não permite salvar arquivos. Abra o arquivo HTML do aplicativo no computador.');
      if (nome.endsWith('.dxf')) { dados = zip(nome, dados); nome = nome.replace(/dxf$/, 'zip'); }
      await downloads.save({ filename: nome, data: dados });
    } else {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(dados instanceof Blob ? dados : new Blob([dados], { type: tipo }));
      a.download = nome; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    }
    avisar(`${nome} exportado.`);
  } catch (e) { avisar(e?.code === 'declined' ? 'Exportação cancelada.' : 'Não foi possível salvar o arquivo. Tente novamente.'); }
}
/* ZIP sem compressão, para entregar o DXF onde a extensão não é aceita */
function zip(nome, texto) {
  const enc = new TextEncoder(), n = enc.encode(nome), d = enc.encode(texto);
  let c = ~0; for (const x of d) { c ^= x; for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } c = ~c >>> 0;
  const rec = campos => { const out = []; for (const [v, s] of campos) for (let i = 0; i < s; i++) out.push((v >>> (8 * i)) & 255); return new Uint8Array(out); };
  const comum = [[20, 2], [0, 2], [0, 2], [0, 2], [33, 2], [c, 4], [d.length, 4], [d.length, 4], [n.length, 2], [0, 2]];
  const loc = rec([[0x04034b50, 4], ...comum]);
  const cen = rec([[0x02014b50, 4], [20, 2], ...comum, [0, 2], [0, 2], [0, 2], [0, 4], [0, 4]]);
  const ini = loc.length + n.length + d.length;
  const fim = rec([[0x06054b50, 4], [0, 2], [0, 2], [1, 2], [1, 2], [cen.length + n.length, 4], [ini, 4], [0, 2]]);
  return new Blob([loc, n, d, cen, n, fim], { type: 'application/zip' });
}
function dielineSVG(gabarito) {
  const a = caixaArte(), f = v => +v.toFixed(3);
  const ln = ([p, q]) => `<line x1="${f(p[0])}" y1="${f(p[1])}" x2="${f(q[0])}" y2="${f(q[1])}"/>`;
  const user = c => estado.desenhos.filter(d => d.camada === c).map(d => {
    if (d.tipo === 'line') return ln([d.a, d.b]);
    if (d.tipo === 'curve' && d.c) return `<path d="M${f(d.a[0])} ${f(d.a[1])}Q${f(d.c[0])} ${f(d.c[1])} ${f(d.b[0])} ${f(d.b[1])}"/>`;
    if (d.tipo === 'rect') {
      const w = Math.abs(d.b[0] - d.a[0]), h = Math.abs(d.b[1] - d.a[1]), r = Math.max(0, Math.min(d.r || 0, Math.min(w, h) / 2));
      return `<rect x="${f(Math.min(d.a[0], d.b[0]))}" y="${f(Math.min(d.a[1], d.b[1]))}" width="${f(w)}" height="${f(h)}"${r > 0 ? ` rx="${f(r)}" ry="${f(r)}"` : ''}/>`;
    }
    return `<circle cx="${f(d.a[0])}" cy="${f(d.a[1])}" r="${f(Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1]))}"/>`;
  }).join('');
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${f(a.w)}mm" height="${f(a.h)}mm" viewBox="${f(a.x)} ${f(a.y)} ${f(a.w)} ${f(a.h)}">
<title>${esc($('#nome').value)}</title>
${gabarito ? `<g id="sangria" fill="none" stroke="#00a060" stroke-opacity=".35" stroke-width="${2 * BLEED}">${paineis.map(p => `<path d="M${p.pts.map(q => q.map(f).join(' ')).join('L')}Z"/>`).join('')}</g>
<g id="area-painel" fill="#ffffff">${paineis.map(p => `<path d="M${p.pts.map(q => q.map(f).join(' ')).join('L')}Z"/>`).join('')}</g>` : ''}
<g id="corte" fill="none" stroke="#ff0000" stroke-width="0.25">${geo.cortes.map(ln).join('')}${user('cut')}</g>
<g id="vinco" fill="none" stroke="#0000ff" stroke-width="0.25" stroke-dasharray="3 1.5">${geo.vincos.map(ln).join('')}${user('crease')}</g>
${(geo.picotes?.length || estado.desenhos.some(d => d.camada === 'perf')) ? `<g id="picote" fill="none" stroke="#d97706" stroke-width="0.25" stroke-dasharray="1.5 1.5">${(geo.picotes || []).map(ln).join('')}${user('perf')}</g>` : ''}
<g id="anotacao" fill="none" stroke="#000000" stroke-width="0.2">${user('note')}</g>
</svg>`;
}
function dielineDXF() {
  const o = [], par = (...v) => o.push(...v), Y = y => -y;
  const NOMES = { cut: 'CORTE', crease: 'VINCO', perf: 'PICOTE', note: 'ANOTACAO' };
  const ln = (p, q, c) => par(0, 'LINE', 8, NOMES[c], 62, { cut: 1, crease: 5, perf: 30, note: 7 }[c], 10, p[0].toFixed(4), 20, Y(p[1]).toFixed(4), 11, q[0].toFixed(4), 21, Y(q[1]).toFixed(4));
  par(0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1009', 9, '$INSUNITS', 70, 4, 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES');
  geo.cortes.forEach(([p, q]) => ln(p, q, 'cut')); geo.vincos.forEach(([p, q]) => ln(p, q, 'crease'));
  (geo.picotes || []).forEach(([p, q]) => ln(p, q, 'perf'));
  for (const d of estado.desenhos) {
    if (d.tipo === 'circle') par(0, 'CIRCLE', 8, NOMES[d.camada], 10, d.a[0].toFixed(4), 20, Y(d.a[1]).toFixed(4), 40, Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1]).toFixed(4));
    else amostrarDesenho(d).forEach(([p, q]) => ln(p, q, d.camada));
  }
  par(0, 'ENDSEC', 0, 'EOF'); return o.join('\r\n') + '\r\n';
}
function projetoHTML(nomeCustom) {
  const a = caixaArte(), m = MODELOS[estado.modelo];
  const temJanela = furos.length > 0 || estado.desenhos.some(d => d.camada === 'cut' && d.tipo !== 'line');
  const url = (c, jan) => c.toDataURL(jan ? 'image/png' : 'image/jpeg', .92);
  let extrasData = [], mainPos = [0, 0, 0], mainRot = [0, 0, 0];
  if (pecas.length > 1) {
    salvarPecaAtual();
    const ativa = pecas[pecaAtiva];
    mainPos = ativa.pos; mainRot = ativa.rot;
    extrasData = pecas.filter((_, i) => i !== pecaAtiva).map(p => ({
      nome: p.nome,
      model: p.model3d,
      ext: url(p.extCanvas, true),
      int: url(p.intCanvas, true),
      pos: p.pos, rot: p.rot, visible: p.visible
    }));
  }
  const mainNome = esc(pecas.length > 1 ? pecas[pecaAtiva].nome : $('#nome').value);
  const dados = JSON.stringify({
    model: { panels: paineis, box: [a.x, a.y, a.w, a.h], thickness: estado.p.th, axis: estado.modelo === 'importada' ? estado.importada.eixo : m.eixo },
    ext: url(tex.ext, temJanela), int: url(tex.int, temJanela),
    mainPos, mainRot, extras: extrasData
  }).replace(/</g, '\\u003c');
  const titulo = esc(nomeCustom || $('#nome').value);
  const medidas = pecas.length > 1 ? `${pecas.length} peças montadas` : (estado.modelo === 'importada' ? `planificado ${fmt(geo.bbox.w)} × ${fmt(geo.bbox.h)} mm` : `${fmt(estado.p.L)} × ${fmt(estado.p.W)} × ${fmt(estado.p.D)} mm`);
  const fim = '<' + '/script>';
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${titulo}</title>
<style>html,body{margin:0;height:100%;overflow:hidden;font:14px system-ui,-apple-system,sans-serif;color:#0f172a;background:radial-gradient(620px 380px at 12% 0%,rgba(255,107,53,.13),transparent 70%),radial-gradient(620px 420px at 90% 10%,rgba(225,29,72,.10),transparent 70%),#eef2f7}
canvas{width:100%;height:100%;display:block;cursor:grab}header{position:fixed;top:16px;left:16px;right:16px;display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;pointer-events:none}header>div:first-child{background:rgba(255,255,255,.78);backdrop-filter:blur(18px) saturate(165%);-webkit-backdrop-filter:blur(18px) saturate(165%);border:1px solid rgba(148,163,184,.28);border-radius:18px;padding:10px 16px;box-shadow:0 8px 24px -4px rgba(15,23,42,.08);pointer-events:auto}h1{font-size:17px;margin:0;letter-spacing:-.01em}p{margin:2px 0 0;font-size:12.5px;color:#64748b}
.views{display:inline-flex;flex-wrap:wrap;gap:4px;padding:4px;background:rgba(255,255,255,.78);backdrop-filter:blur(18px) saturate(165%);-webkit-backdrop-filter:blur(18px) saturate(165%);border:1px solid rgba(148,163,184,.28);border-radius:999px;box-shadow:0 8px 24px -4px rgba(15,23,42,.08);pointer-events:auto}.views button{background:transparent;color:#64748b;border:none;border-radius:999px;padding:6px 12px;font:inherit;font-size:12.5px;font-weight:600;cursor:pointer;transition:.18s ease}.views button:hover{color:#0f172a;background:rgba(15,23,42,.05)}.views button[aria-pressed="true"]{background:#0f172a;color:#fff;box-shadow:0 4px 12px -2px rgba(15,23,42,.28)}
footer{position:fixed;left:16px;right:16px;bottom:16px;max-width:580px;margin:auto;display:flex;flex-wrap:wrap;gap:10px 14px;align-items:center;background:rgba(255,255,255,.8);backdrop-filter:blur(20px) saturate(175%);-webkit-backdrop-filter:blur(20px) saturate(175%);border:1px solid rgba(148,163,184,.28);border-radius:999px;padding:10px 18px;box-shadow:0 10px 28px -4px rgba(15,23,42,.1)}footer label{font-size:12.5px;font-weight:600;color:#64748b}
input{flex:1;min-width:90px;accent-color:#e11d48;cursor:pointer}.btn-an{background:#0f172a;color:#fff;border:none;border-radius:999px;padding:5px 12px;font:600 12px inherit;cursor:pointer}
.pecas-bar{position:fixed;left:50%;bottom:70px;transform:translateX(-50%);display:inline-flex;flex-wrap:wrap;gap:4px;padding:4px;background:rgba(255,255,255,.78);backdrop-filter:blur(18px) saturate(165%);-webkit-backdrop-filter:blur(18px) saturate(165%);border:1px solid rgba(148,163,184,.28);border-radius:999px;box-shadow:0 8px 24px -4px rgba(15,23,42,.08);max-width:92vw}
.pecas-bar button{background:transparent;color:#64748b;border:none;border-radius:999px;padding:5px 12px;font:600 12px inherit;cursor:pointer;transition:.15s}.pecas-bar button[aria-pressed="true"]{background:#0f172a;color:#fff}
.dims-box{position:fixed;top:76px;left:16px;background:rgba(255,255,255,.86);backdrop-filter:blur(18px) saturate(165%);-webkit-backdrop-filter:blur(18px) saturate(165%);border:1px solid rgba(148,163,184,.28);border-radius:14px;padding:10px 14px;box-shadow:0 8px 24px -4px rgba(15,23,42,.1);font-size:12px;color:#0f172a;line-height:1.5}.dims-box b{display:block;font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:#e11d48;margin-bottom:2px}</style></head><body>
<header><div><h1>${titulo}</h1><p>${esc(m.nome)}, ${medidas}</p></div>
<div class="views"><button data-c="-0.6,0.38" aria-pressed="true">Perspectiva</button><button data-c="0,0" aria-pressed="false">Frente</button><button data-c="3.14159,0" aria-pressed="false">Verso</button><button data-c="0,1.5" aria-pressed="false">Topo</button><button data-c="0,-1.5" aria-pressed="false">Fundo</button><button id="w" aria-pressed="false">Aramado</button><button id="spin" aria-pressed="false">⟳ Girar</button><button id="dimBtn" aria-pressed="false">📏 Medidas</button></div></header>
<div id="dimsBox" class="dims-box" hidden><b>Dimensões do Projeto</b>${fmt(estado.p.L)} × ${fmt(estado.p.W)} × ${fmt(estado.p.D)} mm<br><span style="color:#64748b">(${(estado.p.L/10).toFixed(1)} × ${(estado.p.W/10).toFixed(1)} × ${(estado.p.D/10).toFixed(1)} cm) · ${medidas}</span></div>
<canvas id="c" aria-label="Embalagem em 3D. Arraste para girar, role para aproximar."></canvas>
${extrasData.length ? `<div class="pecas-bar" id="pbar"><button data-p="all" aria-pressed="true">Todas juntas</button><button data-p="main" aria-pressed="false">${mainNome}</button>${extrasData.map((ex, i) => `<button data-p="${i}" aria-pressed="false">${esc(ex.nome)}</button>`).join('')}</div>` : ''}
<footer><label for="f">Abrir</label><input id="f" type="range" min="0" max="100" value="100"><label for="f">Fechar</label>${extrasData.length ? `<label for="ex">Juntas</label><input id="ex" type="range" min="0" max="100" value="0"><label for="ex">Soltas</label><button class="btn-an" id="an">Animar</button>` : ''}</footer>
<script>
${Viewer3D.toString()}
const D = ${dados};
const v = Viewer3D(document.getElementById('c'));
if (v) {
  let mainImgs = [];
  const loadPair = (s0, s1) => Promise.all([s0, s1].map(s => new Promise(ok => { const im = new Image(); im.onload = im.onerror = () => ok(im); im.src = s; })));
  v.setModel(D.model); if (D.mainPos) v.setTransform(D.mainPos, D.mainRot);
  loadPair(D.ext, D.int).then(([e0, e1]) => { mainImgs = [e0, e1]; v.setTexture(0, e0); v.setTexture(1, e1); });
if (D.extras && D.extras.length) {
  let extrasLoaded = [];
  Promise.all(D.extras.map(ex => loadPair(ex.ext, ex.int).then(([e0, e1]) => ({ model: ex.model, ext: e0, int: e1, pos: ex.pos, rot: ex.rot, visible: ex.visible }))))
    .then(list => { extrasLoaded = list; v.setExtras(list); });
  document.getElementById('pbar').onclick = e => {
    const b = e.target.closest('[data-p]'); if (!b) return;
    document.querySelectorAll('#pbar button').forEach(x => x.setAttribute('aria-pressed', x === b));
    const p = b.dataset.p;
    if (p === 'all') {
      v.setModel(D.model); v.setTransform(D.mainPos, D.mainRot);
      if (mainImgs[0]) { v.setTexture(0, mainImgs[0]); v.setTexture(1, mainImgs[1]); }
      v.setExtras(extrasLoaded);
    } else if (p === 'main') {
      v.setExtras([]); v.setModel(D.model); v.setTransform([0, 0, 0], [0, 0, 0]);
      if (mainImgs[0]) { v.setTexture(0, mainImgs[0]); v.setTexture(1, mainImgs[1]); }
    } else {
      const ex = extrasLoaded[+p]; if (!ex) return;
      v.setExtras([]); v.setModel(ex.model); v.setTransform([0, 0, 0], [0, 0, 0]);
      v.setTexture(0, ex.ext); v.setTexture(1, ex.int);
    }
  };
  const exEl = document.getElementById('ex'), anEl = document.getElementById('an');
  exEl.oninput = e => v.setExplode(e.target.value / 100);
  let raf = 0;
  anEl.onclick = () => {
    cancelAnimationFrame(raf);
    const de = +exEl.value >= 50 ? 100 : 0, ate = de ? 0 : 100, t0 = performance.now();
    const step = t => { const k = Math.min(1, (t - t0) / 1400), e = k < .5 ? 2*k*k : 1 - Math.pow(-2*k + 2, 2)/2;
      const val = Math.round(de + (ate - de) * e); exEl.value = val; v.setExplode(val / 100);
      if (k < 1) raf = requestAnimationFrame(step);
    }; raf = requestAnimationFrame(step);
  };
}
document.getElementById('f').oninput = e => v.setFold(e.target.value / 100);
document.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { document.querySelectorAll('[data-c]').forEach(x => x.setAttribute('aria-pressed', x === b)); v.setView(...b.dataset.c.split(',').map(Number)); });
document.getElementById('w').onclick = e => { const on = e.currentTarget.getAttribute('aria-pressed') !== 'true'; e.currentTarget.setAttribute('aria-pressed', on); v.setWireframe(on); };
document.getElementById('spin').onclick = e => { const on = e.currentTarget.getAttribute('aria-pressed') !== 'true'; e.currentTarget.setAttribute('aria-pressed', on); v.setSpin(on); };
document.getElementById('c').addEventListener('spinstop', () => document.getElementById('spin').setAttribute('aria-pressed', 'false'));
document.getElementById('dimBtn').onclick = e => { const on = e.currentTarget.getAttribute('aria-pressed') !== 'true'; e.currentTarget.setAttribute('aria-pressed', on); document.getElementById('dimsBox').hidden = !on; }; }
else document.querySelector('header').insertAdjacentHTML('beforeend', '<p>Este navegador não abriu o WebGL.</p>');
${fim}</body></html>`;
}
$('#exportar').onclick = () => {
  const t = $('#expSel').value;
  if (t === 'html') {
    const padrao = (pecas.length > 1 ? pecas[0]?.nome : '') || $('#nome').value;
    const isCep = document.body.classList.contains('cep-mode');
    const nomeCli = (pecas.length > 1 && !isCep) ? prompt('Nome do projeto no HTML 3D para o cliente:', padrao) : padrao;
    if (nomeCli === null) return;
    const arqNome = (nomeCli.trim() || slug()).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || slug();
    baixar(`${arqNome}-3d.html`, projetoHTML(nomeCli.trim() || padrao), 'text/html');
  }
  if (t === 'svg') baixar(`${slug()}-dieline.svg`, dielineSVG(false), 'image/svg+xml');
  if (t === 'dxf') baixar(`${slug()}-dieline.dxf`, dielineDXF(), 'application/dxf');
  if (t === 'png') {
    if (!viewer) return avisar('O 3D não está disponível neste navegador.');
    if (!$('#gl').clientWidth) return avisar('Mostre a vista 3D antes de exportar a imagem.');
    fetchless(viewer.snapshot()).then(b => baixar(`${slug()}-3d.png`, b, 'image/png'));
  }
};
const fetchless = async u => { const s = atob(u.split(',')[1]); return new Blob([Uint8Array.from(s, c => c.charCodeAt(0))], { type: 'image/png' }); };
$('#template').onclick = () => baixar(`${slug()}-gabarito.svg`, dielineSVG(true), 'image/svg+xml');
$('#novo')?.addEventListener('click', () => {
  if (!confirm('Iniciar um novo projeto em branco? Alterações não salvas serão perdidas.')) return;
  location.reload();
});
$('#salvar').onclick = () => {
  if (pecas.length > 1) salvarPecaAtual();
  const pecasSave = pecas.length > 1 ? pecas.map(p => ({ nome: p.nome, estado: p.estado, pos: p.pos, rot: p.rot, visible: p.visible })) : null;
  let arq = slug();
  if (pecas.length > 1 && !document.body.classList.contains('cep-mode')) {
    const n = prompt('Nome do arquivo da montagem (.json):', `montagem-${pecas[0]?.nome || arq}`);
    if (n === null) return;
    arq = (n.trim() || arq).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || arq;
  }
  baixar(`${arq}.json`, JSON.stringify({ app: 'vinco', versao: 1, nome: $('#nome').value, ...estado, pecas: pecasSave, pecaAtiva }), 'application/json');
};
$('#abrir').onclick = () => $('#fProj').click();
$('#fProj').onchange = e => {
  const arq = e.target.files[0]; if (!arq) return;
  const r = new FileReader();
  r.onload = async () => {
    try {
      const d = JSON.parse(r.result);
      if (d.app !== 'vinco' || !Object.hasOwn(MODELOS, d.modelo)) throw 0;
      const num = (v, pad) => Number.isFinite(v) ? v : pad;
      const p = {}; for (const [k, v] of Object.entries(MODELOS[d.modelo].padrao)) p[k] = LIMITES[k] && v ? Math.min(LIMITES[k][1], Math.max(LIMITES[k][0], num(d.p?.[k], v))) : v;
      const faces = {};
      for (const f of ['ext', 'int']) {
        const s = d.faces?.[f] || {};
        faces[f] = { base: /^#[0-9a-f]{6}$/i.test(s.base) ? s.base : '#ffffff', src: typeof s.src === 'string' && s.src.startsWith('data:image/') ? s.src : null, nome: String(s.nome || ''), escala: num(s.escala, 100), x: num(s.x, 0), y: num(s.y, 0), rot: num(s.rot, 0) };
        img[f] = null; if (faces[f].src) await carregarImagem(f, faces[f].src);
      }
      const ponto = q => Array.isArray(q) && q.length === 2 && q.every(Number.isFinite);
      let importada = null;
      if (d.importada && Array.isArray(d.importada.segs)) {
        const i = d.importada, segs = i.segs.filter(s => ponto(s.a) && ponto(s.b) && ['cut', 'crease', 'perf'].includes(s.t)).map(s => ({ a: s.a, b: s.b, t: s.t })), ajustes = {};
        for (const [k, a] of Object.entries(i.ajustes || {})) if (/^p\d+$/.test(k)) ajustes[k] = { angle: num(a.angle, undefined), quando: num(a.quando, undefined), interno: typeof a.interno === 'boolean' ? a.interno : undefined };
        importada = { nome: String(i.nome || 'faca'), segs, baseSegs: i.baseSegs || segs, baseP: i.baseP || { L: 100, W: 60, D: 150 }, folga: num(i.folga, 1.5), base: /^p\d+$/.test(i.base) ? i.base : null, eixo: i.eixo === 'y' ? 'y' : 'z', ajustes };
        if (reconhecer(importada.segs, importada.folga).erro) throw 0;
      }
      if (d.modelo === 'importada' && !importada) throw 0;
      const desenhos = (d.desenhos || []).filter(x => ['line', 'curve', 'rect', 'circle'].includes(x.tipo) && ['cut', 'crease', 'perf', 'note'].includes(x.camada) && ponto(x.a) && ponto(x.b) && (!x.c || ponto(x.c)));
      Object.assign(estado, { modelo: d.modelo, p, faces, desenhos, importada, exemplo: !!d.exemplo });
      $('#nome').value = String(d.nome || 'Projeto'); montarModelos(); selecionado = -1; painelSel = null;
      if (Array.isArray(d.pecas) && d.pecas.length > 1) {
        pecas = d.pecas.map(p => ({ nome: p.nome || 'Peça', estado: p.estado, pos: p.pos || [0, 0, 0], rot: p.rot || [0, 0, 0], visible: p.visible !== false }));
        const alvoIdx = Math.min(pecas.length - 1, Math.max(0, d.pecaAtiva || 0));
        // Reconstrói model3d e texturas de cada peça para que todas apareçam juntas no 3D
        for (let idx = 0; idx < pecas.length; idx++) {
          pecaAtiva = idx;
          $('#nome').value = pecas[idx].nome;
          Object.assign(estado, structuredClone(pecas[idx].estado));
          img.ext = img.int = null;
          for (const f of ['ext', 'int']) if (estado.faces[f].src) await carregarImagem(f, estado.faces[f].src, estado.faces[f].mm).catch(() => {});
          reconstruir(false);
          salvarPecaAtual();
        }
        pecaAtiva = alvoIdx;
        Object.assign(estado, structuredClone(pecas[alvoIdx].estado));
        $('#nome').value = pecas[alvoIdx].nome;
        img.ext = img.int = null;
        for (const f of ['ext', 'int']) if (estado.faces[f].src) await carregarImagem(f, estado.faces[f].src, estado.faces[f].mm).catch(() => {});
      } else { pecas = []; pecaAtiva = 0; }
      montarCampos(); montarFaces(); montarMontagem(); reconstruir(true);
      avisar(pecas.length > 1 ? `Montagem aberta (${pecas.length} peças).` : 'Projeto aberto.');
    } catch { avisar('Este arquivo não é um projeto válido. Escolha um .json salvo pelo aplicativo.'); }
  };
  r.readAsText(arq); e.target.value = '';
};

/*IMPORT_UI*/
/*IMPOSICAO_UI*/
/*BIBLIOTECA_UI*/
const themeBtn = $('#themeBtn');
const SUN_SVG = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>';
const MOON_SVG = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>';
const applyTheme = t => {
  document.documentElement.dataset.theme = t;
  themeBtn.innerHTML = t === 'dark' ? MOON_SVG : SUN_SVG;
  try { localStorage.setItem('vinco_theme', t); } catch {}
};
try {
  const savedTheme = localStorage.getItem('vinco_theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  applyTheme(savedTheme);
} catch { applyTheme('light'); }
themeBtn.onclick = () => applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');

/* ---------- Montagem 3D (Multi-peças: Caixa / Berço / Luva) ---------- */
let pecas = [], pecaAtiva = 0, verTodas3D = true, explodeVal = 0, nextPecaUid = 1, rootPecaUid = 'P1';
const getPecaUid = () => pecas[pecaAtiva]?.uid || rootPecaUid;
function cepAbrirPeca() {
  if (!(location.search.includes('cep=1') || window.self !== window.top)) return;
  if (!geo || (!geo.cortes?.length && !geo.vincos?.length && !geo.picotes?.length)) return;
  window.parent.postMessage({
    tipo: 'primacor-abrir-peca',
    uid: getPecaUid(),
    nome: $('#nome').value || pecas[pecaAtiva]?.nome || 'Peca',
    cortes: geo.cortes || [],
    vincos: geo.vincos || [],
    picotes: geo.picotes || [],
    bbox: geo.bbox || { x: 0, y: 0, w: 100, h: 100 }
  }, '*');
}
function clonarCanvas(src) {
  const c = document.createElement('canvas');
  c.width = src.width || 1; c.height = src.height || 1;
  c.getContext('2d').drawImage(src, 0, 0);
  return c;
}
function salvarPecaAtual() {
  if (!pecas[pecaAtiva]) return;
  const b = caixaArte(), m = MODELOS[estado.modelo];
  const eixo = estado.modelo === 'importada' ? estado.importada.eixo : m.eixo;
  Object.assign(pecas[pecaAtiva], {
    nome: $('#nome').value || `Peça ${pecaAtiva + 1}`,
    estado: structuredClone(estado),
    geo: structuredClone(geo),
    model3d: { panels: structuredClone(paineis), box: [b.x, b.y, b.w, b.h], thickness: estado.p.th, axis: eixo },
    extCanvas: clonarCanvas(tex.ext),
    intCanvas: clonarCanvas(tex.int)
  });
}
function syncMontagem3D() {
  if (!viewer) return;
  if (pecas.length <= 1) {
    viewer.setExtras([]);
    viewer.setTransform([0, 0, 0], [0, 0, 0]);
    return;
  }
  salvarPecaAtual();
  const ativa = pecas[pecaAtiva];
  if (!verTodas3D) {
    viewer.setExtras([]);
    viewer.setTransform([0, 0, 0], [0, 0, 0]);
  } else {
    viewer.setTransform(ativa.pos, ativa.rot);
    const extrasList = pecas
      .filter((p, i) => i !== pecaAtiva && p.model3d)
      .map(p => ({ model: p.model3d, ext: p.extCanvas, int: p.intCanvas, pos: p.pos, rot: p.rot, visible: p.visible }));
    viewer.setExtras(extrasList);
  }
}
async function selecionarPeca(idx) {
  if (!pecas[idx]) return;
  if (idx !== pecaAtiva) {
    salvarPecaAtual();
    pecaAtiva = idx;
    const alvo = pecas[idx];
    Object.assign(estado, structuredClone(alvo.estado));
    $('#nome').value = alvo.nome;
    img.ext = img.int = null;
    for (const f of ['ext', 'int']) if (estado.faces[f].src) await carregarImagem(f, estado.faces[f].src, estado.faces[f].mm).catch(() => {});
    montarModelos(); montarCampos(); montarFaces(); reconstruir(true); montarMontagem();
  }
  cepAbrirPeca();
}
function adicionarPeca() {
  if (!pecas.length) {
    pecas.push({ uid: rootPecaUid, nome: $('#nome').value || 'Peça 1', estado: structuredClone(estado), pos: [0, 0, 0], rot: [0, 0, 0], visible: true });
    salvarPecaAtual();
  } else salvarPecaAtual();
  const nova = {
    uid: 'P' + (++nextPecaUid),
    nome: `Peça ${pecas.length + 1}`,
    estado: { ...structuredClone(estado), faces: { ext: faceNova('#f4f1ea'), int: faceNova('#b99467') }, desenhos: [], exemplo: false },
    pos: [0, 0, 0], rot: [0, 0, 0], visible: true
  };
  pecas.push(nova);
  pecaAtiva = pecas.length - 1;
  Object.assign(estado, structuredClone(nova.estado));
  $('#nome').value = nova.nome;
  img.ext = img.int = null;
  montarModelos(); montarCampos(); montarFaces(); reconstruir(true); montarMontagem();
  avisar(`Peça ${pecas.length} adicionada! Escolha na Biblioteca ECMA ou importe a faca dela.`);
}
function montarMontagem() {
  const box = $('#montagemBox');
  const btnCep = $('#btnMtgCep');
  if (btnCep) {
    const lbl = btnCep.querySelector('span');
    if (lbl) lbl.textContent = pecas.length > 1 ? `Montagem (${pecas.length})` : 'Montagem 3D';
  }
  if (!box) return;
  if (pecas.length <= 1) {
    box.innerHTML = `<button id="btnAddPeca" class="wide">NOVA PEÇA</button>`;
    return;
  }
  const ativa = pecas[pecaAtiva];
  const inp = (grp, i, rot) => `<label>${rot}<input type="number" step="${grp === 'pos' ? '0.5' : '1'}" data-mtg="${grp}.${i}" value="${ativa[grp][i]}"></label>`;
  box.innerHTML = `
    <div class="mtg-list">${pecas.map((p, i) => `
      <div class="mtg-item${i === pecaAtiva ? ' ativo' : ''}" data-mtg-sel="${i}">
        <span>${i + 1}. ${esc(p.nome)}</span>
        <button type="button" data-mtg-vis="${i}" title="Mostrar/ocultar no 3D">${p.visible ? '👁️' : '🙈'}</button>
        <button type="button" data-mtg-del="${i}" title="Remover peça">✕</button>
      </div>`).join('')}
    </div>
    <div class="mtg-row">
      <button type="button" id="btnAddPeca">+ Peça</button>
      <button type="button" id="btnMtgModo">${verTodas3D ? 'Juntas' : 'Só selecionada'}</button>
      <button type="button" id="btnSalvarMtg" title="Salvar montagem completa (.json)">💾 Salvar</button>
    </div>
    <label>Explodir<input type="range" id="mtgExplode" min="0" max="100" value="${explodeVal}"><output>${explodeVal}%</output></label>
    <div class="mtg-grid">${inp('pos', 0, 'X (mm)')}${inp('pos', 1, 'Y (mm)')}${inp('pos', 2, 'Z (mm)')}</div>
    <div class="mtg-grid">${inp('rot', 0, 'Girar X°')}${inp('rot', 1, 'Girar Y°')}${inp('rot', 2, 'Girar Z°')}</div>`;
}
$('#montagemBox')?.addEventListener('click', e => {
  if (e.target.id === 'btnAddPeca') return adicionarPeca();
  if (e.target.id === 'btnSalvarMtg') return $('#salvar').click();
  if (e.target.id === 'btnMtgModo') { verTodas3D = !verTodas3D; syncMontagem3D(); montarMontagem(); return; }
  const vis = e.target.closest('[data-mtg-vis]');
  if (vis) { e.stopPropagation(); const i = +vis.dataset.mtgVis; pecas[i].visible = !pecas[i].visible; syncMontagem3D(); montarMontagem(); return; }
  const del = e.target.closest('[data-mtg-del]');
  if (del) {
    e.stopPropagation();
    const i = +del.dataset.mtgDel;
    pecas.splice(i, 1);
    if (pecaAtiva >= pecas.length) pecaAtiva = Math.max(0, pecas.length - 1);
    if (pecas.length === 1) {
      Object.assign(estado, structuredClone(pecas[0].estado));
      pecas = []; pecaAtiva = 0;
      montarModelos(); montarCampos(); montarFaces(); reconstruir(true);
    } else {
      const a = pecas[pecaAtiva];
      Object.assign(estado, structuredClone(a.estado));
      montarModelos(); montarCampos(); montarFaces(); reconstruir(true);
    }
    montarMontagem(); return;
  }
  const sel = e.target.closest('[data-mtg-sel]');
  if (sel) selecionarPeca(+sel.dataset.mtgSel);
});
$('#montagemBox')?.addEventListener('input', e => {
  if (e.target.id === 'mtgExplode') {
    explodeVal = +e.target.value;
    e.target.nextElementSibling.textContent = explodeVal + '%';
    viewer?.setExplode(explodeVal / 100);
    return;
  }
  const k = e.target.dataset.mtg;
  if (!k || !pecas[pecaAtiva]) return;
  const [grp, idx] = k.split('.');
  pecas[pecaAtiva][grp][+idx] = +e.target.value || 0;
  syncMontagem3D();
});

/* ---------- Ponte Plugin Adobe Illustrator (postMessage) ---------- */
$('#btnMtgCep')?.addEventListener('click', () => {
  document.body.classList.remove('cep-open-ang');
  $('#btnAngCep')?.setAttribute('aria-pressed', 'false');
  const abriu = document.body.classList.toggle('cep-open-mtg');
  $('#btnMtgCep')?.setAttribute('aria-pressed', String(abriu));
  setTimeout(() => window.dispatchEvent(new Event('resize')), 40);
});
$('#gl')?.addEventListener('pointerdown', () => {
  if (painelSel || document.body.classList.contains('cep-open-ang')) {
    viewer?.setHighlight(null);
  }
});
$('#btnAngCep')?.addEventListener('click', () => {
  document.body.classList.remove('cep-open-mtg');
  $('#btnMtgCep')?.setAttribute('aria-pressed', 'false');
  const abriu = document.body.classList.toggle('cep-open-ang');
  $('#btnAngCep')?.setAttribute('aria-pressed', String(abriu));
  if (abriu) {
    if (!painelSel && paineis.length) {
      painelSel = (paineis.find(q => q.parent) || paineis[0]).id;
    }
    viewer?.setHighlight(painelSel);
    montarPainel();
  } else {
    viewer?.setHighlight(null);
  }
  setTimeout(() => window.dispatchEvent(new Event('resize')), 40);
});
if (location.search.includes('cep=1') || window.self !== window.top) {
  document.body.classList.add('cep-mode');
  const btnAi = document.getElementById('btnPluginAi');
  if (btnAi) btnAi.style.display = 'none';
  document.querySelector('[data-view="3d"]')?.click();
}
window.addEventListener('message', e => {
  const d = e.data;
  if (!d || typeof d !== 'object') return;
  if (d.tipo === 'primacor-importar-faca' && Array.isArray(d.segs) && d.segs.length) {
    const segs = d.segs;
    const baseP = estimarDimensoes([], { bbox: { x: 0, y: 0, w: 100, h: 100 } });
    estado.importada = { nome: d.nome || 'Illustrator.ai', segs, baseSegs: segs, baseP: null, folga: 3.0, base: null, eixo: 'z', ajustes: {} };
    estado.modelo = 'importada';
    estado.desenhos = []; estado.exemplo = false;
    $('#nome').value = (d.nome || 'Illustrator').replace(/\.[^.]+$/, '');
    reconstruir(true);
    if (paineis.length) {
      const bp = estimarDimensoes(paineis, geo);
      estado.importada.baseP = bp; estado.p = { ...bp, th: 0.5 };
      montarCampos();
    }
    montarFaces(); setFold(100);
    if (pecas[pecaAtiva]) {
      pecas[pecaAtiva].nome = $('#nome').value || pecas[pecaAtiva].nome;
      salvarPecaAtual(); montarMontagem();
    }
    e.source?.postMessage({ tipo: 'primacor-marcar-doc', uid: getPecaUid(), nome: $('#nome').value || 'Peca' }, '*');
    avisar(`Faca recebida do Illustrator (${segs.length} segmentos).`);
  }
  if (d.tipo === 'primacor-importar-arte' && d.dataUrl) {
    const lado = d.lado === 'int' ? 'int' : 'ext';
    carregarImagem(lado, d.dataUrl, d.mm || null).then(() => {
      Object.assign(estado.faces[lado], { src: d.dataUrl, nome: `Illustrator_${lado}.png`, escala: 100, x: 0, y: 0, rot: 0, mm: d.mm || null });
      if (lado === 'ext') estado.exemplo = false;
      montarFaces(); atualizarArte([lado]);
      if (pecas[pecaAtiva]) salvarPecaAtual();
      avisar(`Arte ${lado === 'int' ? 'interna' : 'externa'} sincronizada do Illustrator.`);
    }).catch(err => avisar('Erro ao carregar arte do Illustrator: ' + (err?.message || err)));
  }
  if (d.tipo === 'primacor-pedir-faca') {
    e.source?.postMessage({
      tipo: 'primacor-faca-atual',
      uid: getPecaUid(),
      nome: $('#nome').value || 'faca',
      cortes: geo?.cortes || [],
      vincos: geo?.vincos || [],
      picotes: geo?.picotes || [],
      bbox: geo?.bbox || { x: 0, y: 0, w: 100, h: 100 }
    }, '*');
  }
});

new ResizeObserver(() => { if (!svg.dataset.ok && svg.clientWidth) { svg.dataset.ok = 1; enquadrarVista(); } else desenhar(); }).observe(svg);
montarMontagem(); montarCampos(); montarFaces(); reconstruir(false); setFold(100);
requestAnimationFrame(() => { enquadrarVista(); window.dispatchEvent(new Event('resize')); });
})();
