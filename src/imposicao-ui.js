/* ---------- Interface e Exportação do Modo Imposição ---------- */
const impSvg = $('#impSvg');
let impPeca = null, impRes = { layouts: [], nearMiss: null }, impIdx = 0;
let impDesativadas = new Set(), impView = { x: -40, y: -40, s: 0.7 }, impHover = -1;

/* Preenche presets de folha */
$('#impFolha').innerHTML = Imposicao.FOLHAS_PADRAO.map(f => `<option value="${f.id}">${f.nome}</option>`).join('');
$('#impFolha').value = 'bb';

function lerCfgImposicao() {
  const gap = Math.max(0, Math.min(40, parseFloat($('#impGap').value) || 0));
  return {
    sheetW: Math.max(50, Math.min(3000, parseFloat($('#impSheetW').value) || 960)),
    sheetH: Math.max(50, Math.min(3000, parseFloat($('#impSheetH').value) || 660)),
    gripper: Math.max(0, Math.min(80, parseFloat($('#impGripper').value) || 0)),
    margL: Math.max(0, Math.min(50, parseFloat($('#impMargSide').value) || 0)),
    margR: Math.max(0, Math.min(50, parseFloat($('#impMargSide').value) || 0)),
    margT: Math.max(0, Math.min(50, parseFloat($('#impMargTop').value) || 0)),
    centerVert: $('#impCenterV').checked,
    gap,
    grain: $('#impGrain').value,
    dedup: $('#impDedup').checked
  };
}

function enquadrarImposicao() {
  const r = impSvg.getBoundingClientRect(); if (!r.width || !r.height) return;
  const cfg = lerCfgImposicao(), m = 36;
  impView.s = Math.max(0.08, Math.min((r.width - 2 * m) / cfg.sheetW, (r.height - 2 * m) / cfg.sheetH));
  impView.x = cfg.sheetW / 2 - r.width / 2 / impView.s;
  impView.y = cfg.sheetH / 2 - r.height / 2 / impView.s;
  desenharImposicao();
}

function posesAtivasLayout(layout) {
  return layout ? layout.poses.filter((_, i) => !impDesativadas.has(i)) : [];
}

function cortesFolha(poses, dedup) {
  const segs = [];
  for (const p of poses) {
    for (const [a, b] of p.s.cuts) segs.push([[a[0] + p.x, a[1] + p.y], [b[0] + p.x, b[1] + p.y]]);
  }
  return dedup ? Imposicao.mesclarSegmentos(segs) : segs;
}

function vincosFolha(poses) {
  const segs = [];
  for (const p of poses) {
    for (const [a, b] of p.s.creases) segs.push([[a[0] + p.x, a[1] + p.y], [b[0] + p.x, b[1] + p.y]]);
  }
  return segs;
}
function picotesFolha(poses) {
  const segs = [];
  for (const p of poses) {
    for (const [a, b] of p.s.perfs || []) segs.push([[a[0] + p.x, a[1] + p.y], [b[0] + p.x, b[1] + p.y]]);
  }
  return segs;
}

function rotTransformStr(ang, w0, h0) {
  if (ang === 90) return `translate(${h0},0) rotate(90)`;
  if (ang === 180) return `translate(${w0},${h0}) rotate(180)`;
  if (ang === 270) return `translate(0,${w0}) rotate(270)`;
  return '';
}

function atualizarPainelImposicao() {
  const cfg = lerCfgImposicao();
  const layout = impRes.layouts[impIdx];
  const kpiEl = $('#impKpis'), tipEl = $('#impNearMiss'), listEl = $('#impLista');

  if (!layout) {
    kpiEl.innerHTML = '<div class="imp-kpi full"><small>Sem encaixe</small><strong>0 peças</strong></div>';
    tipEl.hidden = true; listEl.innerHTML = '<p class="hint">Nenhuma peça coube nesta folha com as margens atuais. Tente aumentar a folha ou girar.</p>';
    atualizarTiragem(0, cfg);
    desenharImposicao();
    return;
  }

  const ativas = posesAtivasLayout(layout);
  const count = ativas.length;
  const areaFolha = cfg.sheetW * cfg.sheetH;
  const somaArea = ativas.reduce((s, p) => s + (p.area ?? impPeca.area), 0);
  const aprov = areaFolha > 0 ? (somaArea / areaFolha) * 100 : 0;
  const apara = Math.max(0, 100 - aprov);
  const cuts = cortesFolha(ativas, cfg.dedup);
  const rawLen = ativas.reduce((s, p) => s + (p.cutLen ?? impPeca.cutLen), 0);
  const cutLen = cuts.reduce((s, [a, b]) => s + Math.hypot(b[0] - a[0], b[1] - a[1]), 0);
  const econ = Math.max(0, rawLen - cutLen);
  const creaseLen = ativas.reduce((s, p) => s + (p.creaseLen ?? impPeca.creaseLen), 0);
  const corBar = aprov >= 68 ? 'var(--bleed)' : aprov >= 48 ? '#d97706' : 'var(--cut)';

  const b = ativas.reduce((u, p) => ({
    x0: Math.min(u.x0, p.x), y0: Math.min(u.y0, p.y),
    x1: Math.max(u.x1, p.x + p.s.w), y1: Math.max(u.y1, p.y + p.s.h)
  }), { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
  const manchaTxt = count ? `${fmt(b.x1 - b.x0)} × ${fmt(b.y1 - b.y0)} mm` : '—';

  kpiEl.innerHTML = `
    <div class="imp-kpi"><small>Peças / folha</small><strong>${count} un</strong></div>
    <div class="imp-kpi"><small>Apara / perda</small><strong>${fmt(apara)}%</strong></div>
    <div class="imp-kpi full hero">
      <small>Aproveitamento real da folha</small>
      <strong>${fmt(aprov)}%</strong>
      <div class="imp-meter"><i style="width:${Math.min(100, aprov).toFixed(1)}%"></i></div>
    </div>
    <div class="imp-kpi full">
      <small>Faca (${cfg.dedup ? 'faca única ativa' : 'corte padrão'})</small>
      <strong style="font-size:15px">Corte: ${(cutLen / 1000).toFixed(2).replace('.', ',')} m · Vinco: ${(creaseLen / 1000).toFixed(2).replace('.', ',')} m</strong>
      ${econ > 1 ? `<small style="color:var(--bleed);margin-top:2px">Economia de ${(econ / 1000).toFixed(2).replace('.', ',')} m com corte compartilhado</small>` : ''}
    </div>
    <div class="imp-kpi full"><small>Mancha imposta</small><strong style="font-size:15px">${manchaTxt}</strong></div>`;

  if (impRes.nearMiss) {
    tipEl.hidden = false;
    tipEl.innerHTML = `<b>Dica inteligente:</b> ${esc(impRes.nearMiss)}`;
  } else tipEl.hidden = true;

  listEl.innerHTML = impRes.layouts.map((l, i) => `
    <button class="imp-card" data-imp-idx="${i}" aria-pressed="${i === impIdx}">
      <span class="row"><span>#${i + 1} · ${esc(l.titulo)}</span><span>${l.count} un · ${fmt(l.aprov)}%</span></span>
      <small>${esc(l.desc)}</small>
    </button>`).join('');

  atualizarTiragem(count, cfg);
  desenharImposicao();
}

function atualizarTiragem(pecasPorFolha, cfg = lerCfgImposicao()) {
  const q = Math.max(1, parseInt($('#impRunQty').value, 10) || 1000);
  if (!pecasPorFolha) { $('#impRunInfo').textContent = 'Ajuste a folha para calcular o consumo.'; return; }
  const folhas = Math.ceil(q / pecasPorFolha);
  const areaFolhaM2 = (cfg.sheetW * cfg.sheetH) / 1e6;
  const totalM2 = folhas * areaFolhaM2;
  const m2Milheiro = (1000 / pecasPorFolha) * areaFolhaM2;
  const sobraUn = folhas * pecasPorFolha - q;
  $('#impRunInfo').textContent = `${folhas.toLocaleString('pt-BR')} folhas líquidas · ${totalM2.toFixed(1).replace('.', ',')} m² de papel/cartão (${m2Milheiro.toFixed(2).replace('.', ',')} m² por milheiro${sobraUn ? `, +${sobraUn} un de sobra` : ''}).`;
}

function desenharImposicao() {
  if ($('#app').dataset.view !== 'imp' || !geo) return;
  const r = impSvg.getBoundingClientRect(); if (!r.width || !r.height) return;
  const cfg = lerCfgImposicao();
  const px = 1 / impView.s;
  const vw = r.width / impView.s, vh = r.height / impView.s;
  impSvg.setAttribute('viewBox', `${impView.x.toFixed(2)} ${impView.y.toFixed(2)} ${vw.toFixed(2)} ${vh.toFixed(2)}`);

  const W = cfg.sheetW, H = cfg.sheetH;
  const ux0 = cfg.margL, uy0 = cfg.margT, uw = W - cfg.margL - cfg.margR, uh = H - cfg.margT - cfg.gripper;
  const showArt = $('#impShowArt').checked, showBleed = $('#impShowBleed').checked, showDims = $('#impShowDims').checked;
  const bx = geo.bbox.x, by = geo.bbox.y, w0 = geo.bbox.w, h0 = geo.bbox.h;
  const a = caixaArte();

  /* Geometria normalizada base (0..w0, 0..h0) para reutilização nas poses */
  const normPath = pts => 'M' + pts.map(([x, y]) => `${(x - bx).toFixed(2)} ${(y - by).toFixed(2)}`).join('L') + 'Z';
  const baseSeg = list => list.map(([p, q]) => `M${p[0].toFixed(2)} ${p[1].toFixed(2)}L${q[0].toFixed(2)} ${q[1].toFixed(2)}`).join('');
  const panelsD = paineis.map(p => normPath(p.pts)).join('');
  const o0 = impPeca?.orientacoes?.[0];
  const creasesD = baseSeg(o0 ? o0.creases : []);
  const perfsD = baseSeg(o0 ? (o0.perfs || []) : []);
  const cutsD = baseSeg(o0 ? o0.cuts : []);
  const holesD = furos.map(f => normPath(f)).join('');

  const out = [];
  out.push(`<defs>
    <pattern id="impPin" width="${8 * px}" height="${8 * px}" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <line x1="0" y1="0" x2="0" y2="${8 * px}" stroke="var(--cut)" stroke-opacity=".28" stroke-width="${1.5 * px}"/>
    </pattern>
    <clipPath id="impClip"><path d="${panelsD}"/></clipPath>
    <g id="impBase">${paineis.map(p => `<path d="${normPath(p.pts)}" fill="var(--sheet)"/>`).join('')}
      ${showArt && urls.ext ? `<g clip-path="url(#impClip)"><image href="${urls.ext}" x="${(a.x - bx).toFixed(2)}" y="${(a.y - by).toFixed(2)}" width="${a.w.toFixed(2)}" height="${a.h.toFixed(2)}" preserveAspectRatio="none"/></g>` : ''}
      ${holesD ? `<path d="${holesD}" fill="var(--table)"/>` : ''}
      ${creasesD ? `<path d="${creasesD}" fill="none" stroke="var(--crease)" stroke-width="${1.15 * px}" stroke-dasharray="${5 * px} ${3 * px}"/>` : ''}
      ${perfsD ? `<path d="${perfsD}" fill="none" stroke="var(--perf)" stroke-width="${1.25 * px}" stroke-dasharray="${3 * px} ${2.5 * px}"/>` : ''}
      ${!cfg.dedup && cutsD ? `<path d="${cutsD}" fill="none" stroke="var(--cut)" stroke-width="${1.35 * px}"/>` : ''}
    </g>
  </defs>`);

  /* Sombra + Folha */
  out.push(`<rect x="${4 * px}" y="${5 * px}" width="${W}" height="${H}" fill="#000" opacity=".12"/>`);
  out.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="var(--sheet)" stroke="var(--ink)" stroke-width="${1.5 * px}"/>`);

  /* Faixa de Pinça + Área Útil */
  if (cfg.gripper > 0) {
    out.push(`<rect x="0" y="${H - cfg.gripper}" width="${W}" height="${cfg.gripper}" fill="url(#impPin)"/>`);
    out.push(`<line x1="0" y1="${H - cfg.gripper}" x2="${W}" y2="${H - cfg.gripper}" stroke="var(--cut)" stroke-opacity=".55" stroke-width="${px}" stroke-dasharray="${6 * px} ${4 * px}"/>`);
    const pFs = Math.min(11 * px, cfg.gripper * 0.72);
    if (pFs >= 3 * px) {
      out.push(`<text x="${W / 2}" y="${H - cfg.gripper / 2 + pFs * 0.35}" text-anchor="middle" font-size="${pFs}" fill="var(--cut)" font-weight="700" opacity=".82">PINÇA (${fmt(cfg.gripper)} mm)</text>`);
    }
  }
  if (uw > 0 && uh > 0) {
    out.push(`<rect x="${ux0}" y="${uy0}" width="${uw}" height="${uh}" fill="none" stroke="var(--dim)" stroke-opacity=".35" stroke-width="${px}" stroke-dasharray="${4 * px} ${4 * px}"/>`);
  }

  const layout = impRes.layouts[impIdx];
  if (layout) {
    const ativas = [];
    layout.poses.forEach((p, idx) => {
      const off = impDesativadas.has(idx);
      if (!off) ativas.push(p);
      if (p.pecaNome) {
        const segD = list => list.map(([a, b]) => `M${a[0].toFixed(2)} ${a[1].toFixed(2)}L${b[0].toFixed(2)} ${b[1].toFixed(2)}`).join('');
        const polyD = p.s.rawPolys.map(pts => `M${pts.map(q => q.map(v => v.toFixed(2)).join(' ')).join('L')}Z`).join('');
        out.push(`<g class="imp-pose${off ? ' off' : ''}" data-imp-pose="${idx}" transform="translate(${p.x.toFixed(2)},${p.y.toFixed(2)})">`);
        if (showBleed) out.push(`<path d="${polyD}" fill="none" stroke="var(--bleed)" stroke-opacity=".32" stroke-width="${2 * BLEED}" stroke-linejoin="round"/>`);
        out.push(`<path d="${polyD}" fill="var(--sheet)"/>`);
        if (p.s.creases.length) out.push(`<path d="${segD(p.s.creases)}" fill="none" stroke="var(--crease)" stroke-width="${1.15 * px}" stroke-dasharray="${5 * px} ${3 * px}"/>`);
        if (p.s.perfs?.length) out.push(`<path d="${segD(p.s.perfs)}" fill="none" stroke="var(--perf)" stroke-width="${1.25 * px}" stroke-dasharray="${3 * px} ${2.5 * px}"/>`);
        if (!cfg.dedup && p.s.cuts.length) out.push(`<path d="${segD(p.s.cuts)}" fill="none" stroke="var(--cut)" stroke-width="${1.35 * px}"/>`);
        if (idx === impHover) out.push(`<path d="${polyD}" fill="var(--accent)" fill-opacity=".22"/>`);
        out.push(`</g>`);
        if (showDims && !off && p.s.w * impView.s > 36 && p.s.h * impView.s > 22) {
          out.push(`<text x="${p.x + p.s.w / 2}" y="${p.y + p.s.h / 2 + 4 * px}" text-anchor="middle" font-size="${10.5 * px}" font-weight="700" paint-order="stroke" stroke="var(--sheet)" stroke-width="${3 * px}" pointer-events="none">${esc(p.pecaNome)} · ${p.s.ang}°</text>`);
        }
      } else {
        const tf = `translate(${p.x.toFixed(2)},${p.y.toFixed(2)}) ${rotTransformStr(p.s.ang, w0, h0)}`;
        out.push(`<g class="imp-pose${off ? ' off' : ''}" data-imp-pose="${idx}" transform="${tf}">`);
        if (showBleed) out.push(`<path d="${panelsD}" fill="none" stroke="var(--bleed)" stroke-opacity=".32" stroke-width="${2 * BLEED}" stroke-linejoin="round"/>`);
        out.push(`<use href="#impBase"/>`);
        if (idx === impHover) out.push(`<path d="${panelsD}" fill="var(--accent)" fill-opacity=".22"/>`);
        out.push(`</g>`);
        if (showDims && !off && p.s.w * impView.s > 36 && p.s.h * impView.s > 22) {
          out.push(`<text x="${p.x + p.s.w / 2}" y="${p.y + p.s.h / 2 + 4 * px}" text-anchor="middle" font-size="${11 * px}" font-weight="700" paint-order="stroke" stroke="var(--sheet)" stroke-width="${3 * px}" pointer-events="none">#${idx + 1} · ${p.s.ang}°</text>`);
        }
      }
    });

    /* Se faca única / dedup ativo, desenha os cortes unificados por cima sem sobreposição */
    if (cfg.dedup && ativas.length) {
      const merged = cortesFolha(ativas, true);
      const d = merged.map(([p, q]) => `M${p[0].toFixed(2)} ${p[1].toFixed(2)}L${q[0].toFixed(2)} ${q[1].toFixed(2)}`).join('');
      out.push(`<path d="${d}" fill="none" stroke="var(--cut)" stroke-width="${1.4 * px}" stroke-linecap="round" pointer-events="none"/>`);
    }

    /* Cotas da folha e mancha */
    if (showDims) {
      const fs = 12 * px, off = 18 * px;
      const cotaF = (x1, y1, x2, y2, ox, oy, txt) =>
        `<line x1="${x1}" y1="${y1}" x2="${x1 + ox}" y2="${y1 + oy}" stroke="var(--dim)" stroke-width="${.8 * px}"/>` +
        `<line x1="${x2}" y1="${y2}" x2="${x2 + ox}" y2="${y2 + oy}" stroke="var(--dim)" stroke-width="${.8 * px}"/>` +
        `<line x1="${x1 + ox}" y1="${y1 + oy}" x2="${x2 + ox}" y2="${y2 + oy}" stroke="var(--dim)" stroke-width="${.9 * px}"/>` +
        `<text x="${(x1 + x2) / 2 + ox}" y="${(y1 + y2) / 2 + oy - 4 * px}" text-anchor="middle" font-size="${fs}">${txt}</text>`;
      out.push(cotaF(0, 0, W, 0, 0, -off, `Folha ${fmt(W)} mm`));
      out.push(`<g transform="rotate(-90 ${-off} ${H / 2})"><text x="${-off}" y="${H / 2 - 4 * px}" text-anchor="middle" font-size="${fs}">Altura ${fmt(H)} mm</text></g>`);
      out.push(`<line x1="0" y1="0" x2="${-off}" y2="0" stroke="var(--dim)" stroke-width="${.8 * px}"/>`);
      out.push(`<line x1="0" y1="${H}" x2="${-off}" y2="${H}" stroke="var(--dim)" stroke-width="${.8 * px}"/>`);
      out.push(`<line x1="${-off}" y1="0" x2="${-off}" y2="${H}" stroke="var(--dim)" stroke-width="${.9 * px}"/>`);

      /* Indicador do sentido da fibra */
      const fTxt = cfg.grain === '0_180' ? 'FIBRA TRAVADA 0°/180° ↔' : cfg.grain === '90_270' ? 'FIBRA CRUZADA 90°/270° ↕' : cfg.grain === '0_only' ? 'SENTIDO ÚNICO 0°' : 'FIBRA LIVRE ↻';
      out.push(`<text x="${W - 6 * px}" y="${-6 * px}" text-anchor="end" font-size="${11 * px}" fill="var(--accent)" font-weight="600">${fTxt}</text>`);
    }
  }
  impSvg.innerHTML = out.join('');
}

function recalcularImposicao(enquadrar = false) {
  if (!geo || !paineis.length) return;
  const cfg = lerCfgImposicao();
  const mtgBox = $('#impMtgBox');
  if (typeof pecas !== 'undefined' && pecas.length > 1) {
    salvarPecaAtual();
    mtgBox.hidden = false;
    const selP = $('#impMtgPeca');
    const prevIdx = selP.value !== '' ? +selP.value : pecaAtiva;
    selP.innerHTML = pecas.map((p, i) => `<option value="${i}">${i + 1}. ${esc(p.nome)}</option>`).join('');
    selP.value = String(Math.min(pecas.length - 1, Math.max(0, prevIdx)));
    const modo = $('#impMtgModo').value;
    $('#impMtgPecaWrap').hidden = modo !== 'separada';
    if (modo === 'juntas') {
      const itens = pecas.map(p => ({
        nome: p.nome,
        peca: Imposicao.prepararPeca(p.model3d.panels, p.geo, p.estado.desenhos)
      })).filter(x => x.peca);
      impPeca = itens[0]?.peca || Imposicao.prepararPeca(paineis, geo, estado.desenhos);
      impRes = Imposicao.otimizarConjunto(itens, cfg);
    } else {
      const alvo = pecas[+selP.value] || pecas[pecaAtiva];
      impPeca = Imposicao.prepararPeca(alvo.model3d.panels, alvo.geo, alvo.estado.desenhos);
      impRes = Imposicao.otimizar(impPeca, cfg, true);
      if (alvo !== pecas[pecaAtiva] && impRes.layouts.length) {
        impRes.layouts.forEach(l => l.poses.forEach(ps => ps.pecaNome = alvo.nome));
      }
    }
  } else {
    if (mtgBox) mtgBox.hidden = true;
    impPeca = Imposicao.prepararPeca(paineis, geo, estado.desenhos);
    impRes = Imposicao.otimizar(impPeca, cfg, true);
  }
  impIdx = 0; impDesativadas.clear();
  atualizarPainelImposicao();
  if (enquadrar) enquadrarImposicao();
}

$('#impMtgModo')?.addEventListener('change', () => recalcularImposicao(false));
$('#impMtgPeca')?.addEventListener('change', () => recalcularImposicao(false));

/* Eventos dos parâmetros e controles da Imposição */
$('#impFolha').addEventListener('change', e => {
  const f = Imposicao.FOLHAS_PADRAO.find(x => x.id === e.target.value);
  if (f && f.id !== 'custom') { $('#impSheetW').value = f.w; $('#impSheetH').value = f.h; recalcularImposicao(true); }
});
['#impSheetW', '#impSheetH'].forEach(s => $(s).addEventListener('change', () => { $('#impFolha').value = 'custom'; recalcularImposicao(true); }));
$('#impRotSheet').onclick = () => {
  const w = $('#impSheetW').value; $('#impSheetW').value = $('#impSheetH').value; $('#impSheetH').value = w;
  $('#impFolha').value = 'custom'; recalcularImposicao(true);
};
['#impGripper', '#impMargSide', '#impMargTop', '#impCenterV', '#impGap', '#impGrain', '#impDedup'].forEach(s =>
  $(s).addEventListener('change', () => {
    if (s === '#impGap' && parseFloat($('#impGap').value) === 0) $('#impDedup').checked = true;
    recalcularImposicao(false);
  })
);
$$('[data-gap]').forEach(b => b.onclick = () => {
  $('#impGap').value = b.dataset.gap;
  if (+b.dataset.gap === 0) $('#impDedup').checked = true;
  recalcularImposicao(false);
});
$('#impRun').onclick = () => recalcularImposicao(false);
$('#impRunQty').addEventListener('input', () => {
  const l = impRes.layouts[impIdx];
  atualizarTiragem(l ? posesAtivasLayout(l).length : 0);
});
['#impShowArt', '#impShowBleed', '#impShowDims'].forEach(s => $(s).addEventListener('change', desenharImposicao));
$('#impFit').onclick = enquadrarImposicao;
$('#impLista').addEventListener('click', e => {
  const b = e.target.closest('[data-imp-idx]'); if (!b) return;
  impIdx = +b.dataset.impIdx; impDesativadas.clear(); atualizarPainelImposicao();
});

/* Pan, Zoom e Clique em poses no SVG de Imposição */
const impDedos = new Map(); let impArr = null, impPinca = 0;
const impLocal = e => { const r = impSvg.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
const impZoom = (f, [sx, sy]) => {
  const s = Math.max(0.05, Math.min(25, impView.s * f));
  impView.x += sx / impView.s - sx / s; impView.y += sy / impView.s - sy / s; impView.s = s; desenharImposicao();
};
impSvg.addEventListener('pointerdown', e => {
  impSvg.focus({ preventScroll: true }); impSvg.setPointerCapture(e.pointerId);
  const l = impLocal(e); impDedos.set(e.pointerId, l);
  if (impDedos.size > 1) { impArr = null; return; }
  const pose = e.target.closest('[data-imp-pose]');
  impArr = { de: l, vx: impView.x, vy: impView.y, moveu: false, poseIdx: pose ? +pose.dataset.impPose : -1 };
});
impSvg.addEventListener('pointermove', e => {
  const l = impLocal(e);
  if (impDedos.has(e.pointerId)) impDedos.set(e.pointerId, l);
  if (impDedos.size === 2) {
    const [a, b] = [...impDedos.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
    if (impPinca) impZoom(d / impPinca, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
    impPinca = d; return;
  }
  $('#coord').textContent = `X ${fmt(l[0] / impView.s + impView.x)}  Y ${fmt(l[1] / impView.s + impView.y)}`;
  if (impArr) {
    const dx = l[0] - impArr.de[0], dy = l[1] - impArr.de[1];
    if (Math.hypot(dx, dy) > 3) impArr.moveu = true;
    impView.x = impArr.vx - dx / impView.s; impView.y = impArr.vy - dy / impView.s; desenharImposicao(); return;
  }
  const pose = e.target.closest('[data-imp-pose]');
  const idx = pose ? +pose.dataset.impPose : -1;
  if (idx !== impHover) {
    impHover = idx;
    if (idx >= 0 && impRes.layouts[impIdx]?.poses[idx]) {
      const p = impRes.layouts[impIdx].poses[idx];
      avisar(`Pose #${idx + 1} (${p.s.ang}°) em X=${fmt(p.x)} mm, Y=${fmt(p.y)} mm. Clique para ativar/desativar.`);
    }
    desenharImposicao();
  }
});
const impSoltar = e => {
  impDedos.delete(e.pointerId); impPinca = 0;
  if (impArr && !impArr.moveu && impArr.poseIdx >= 0) {
    if (impDesativadas.has(impArr.poseIdx)) impDesativadas.delete(impArr.poseIdx);
    else impDesativadas.add(impArr.poseIdx);
    atualizarPainelImposicao();
  }
  impArr = null;
};
impSvg.addEventListener('pointerup', impSoltar); impSvg.addEventListener('pointercancel', impSoltar);
impSvg.addEventListener('pointerleave', () => { if (impHover >= 0) { impHover = -1; desenharImposicao(); } });
impSvg.addEventListener('wheel', e => { e.preventDefault(); impZoom(Math.exp(-e.deltaY * .0012), impLocal(e)); }, { passive: false });

/* Exportações da Imposição (SVG e DXF industriais) */
function imposicaoSVG() {
  const cfg = lerCfgImposicao(), layout = impRes.layouts[impIdx];
  const ativas = posesAtivasLayout(layout), W = cfg.sheetW, H = cfg.sheetH;
  const bx = geo.bbox.x, by = geo.bbox.y, w0 = geo.bbox.w, h0 = geo.bbox.h, a = caixaArte();
  const f = v => +v.toFixed(3);
  const normPath = pts => 'M' + pts.map(([x, y]) => `${f(x - bx)} ${f(y - by)}`).join('L') + 'Z';
  const panelsD = paineis.map(p => normPath(p.pts)).join('');
  const cuts = cortesFolha(ativas, cfg.dedup), creases = vincosFolha(ativas), perfs = picotesFolha(ativas);
  const ln = ([p, q]) => `<line x1="${f(p[0])}" y1="${f(p[1])}" x2="${f(q[0])}" y2="${f(q[1])}"/>`;
  const comArte = $('#impShowArt').checked && urls.ext;

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${f(W)}mm" height="${f(H)}mm" viewBox="0 0 ${f(W)} ${f(H)}">
<title>${esc($('#nome').value)} - Imposição (${ativas.length} poses)</title>
<defs><clipPath id="pClip"><path d="${panelsD}"/></clipPath></defs>
<g id="FOLHA" fill="none" stroke="#000000" stroke-width="0.35"><rect x="0" y="0" width="${f(W)}" height="${f(H)}"/></g>
<g id="PINCA" fill="none" stroke="#888888" stroke-width="0.2" stroke-dasharray="4 2">
  ${cfg.gripper > 0 ? `<line x1="0" y1="${f(H - cfg.gripper)}" x2="${f(W)}" y2="${f(H - cfg.gripper)}"/>` : ''}
  <rect x="${f(cfg.margL)}" y="${f(cfg.margT)}" width="${f(W - cfg.margL - cfg.margR)}" height="${f(H - cfg.margT - cfg.gripper)}"/>
</g>
${comArte ? `<g id="ARTE">${ativas.map(p => `<g transform="translate(${f(p.x)},${f(p.y)}) ${rotTransformStr(p.s.ang, w0, h0)}" clip-path="url(#pClip)"><image href="${urls.ext}" x="${f(a.x - bx)}" y="${f(a.y - by)}" width="${f(a.w)}" height="${f(a.h)}" preserveAspectRatio="none"/></g>`).join('')}</g>` : ''}
<g id="CORTE" fill="none" stroke="#ff0000" stroke-width="0.25">${cuts.map(ln).join('')}</g>
<g id="VINCO" fill="none" stroke="#0000ff" stroke-width="0.25" stroke-dasharray="3 1.5">${creases.map(ln).join('')}</g>
${perfs.length ? `<g id="PICOTE" fill="none" stroke="#d97706" stroke-width="0.25" stroke-dasharray="1.5 1.5">${perfs.map(ln).join('')}</g>` : ''}
</svg>`;
}

function imposicaoDXF() {
  const cfg = lerCfgImposicao(), layout = impRes.layouts[impIdx];
  const ativas = posesAtivasLayout(layout), W = cfg.sheetW, H = cfg.sheetH;
  const o = [], par = (...v) => o.push(...v), Y = y => H - y;
  const ln = (p, q, layer, color) => par(0, 'LINE', 8, layer, 62, color, 10, p[0].toFixed(4), 20, Y(p[1]).toFixed(4), 11, q[0].toFixed(4), 21, Y(q[1]).toFixed(4));
  par(0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1009', 9, '$INSUNITS', 70, 4, 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES');
  /* Folha e linha de pinça */
  [[[0, 0], [W, 0]], [[W, 0], [W, H]], [[W, H], [0, H]], [[0, H], [0, 0]]].forEach(([p, q]) => ln(p, q, 'FOLHA', 7));
  if (cfg.gripper > 0) ln([0, H - cfg.gripper], [W, H - cfg.gripper], 'PINCA', 3);
  cortesFolha(ativas, cfg.dedup).forEach(([p, q]) => ln(p, q, 'CORTE', 1));
  vincosFolha(ativas).forEach(([p, q]) => ln(p, q, 'VINCO', 5));
  picotesFolha(ativas).forEach(([p, q]) => ln(p, q, 'PICOTE', 30));
  par(0, 'ENDSEC', 0, 'EOF');
  return o.join('\r\n') + '\r\n';
}

$('#impExpSvg').onclick = () => {
  const l = impRes.layouts[impIdx]; if (!l) return avisar('Nenhuma imposição válida para exportar.');
  baixar(`${slug()}-imposicao-${posesAtivasLayout(l).length}un.svg`, imposicaoSVG(), 'image/svg+xml');
};
$('#impExpDxf').onclick = () => {
  const l = impRes.layouts[impIdx]; if (!l) return avisar('Nenhuma imposição válida para exportar.');
  baixar(`${slug()}-imposicao-${posesAtivasLayout(l).length}un.dxf`, imposicaoDXF(), 'application/dxf');
};

let impLastW = 0;
new ResizeObserver(() => {
  if ($('#app').dataset.view === 'imp' && impSvg.clientWidth) {
    if (!impSvg.dataset.ok || Math.abs(impSvg.clientWidth - impLastW) > 40) {
      impSvg.dataset.ok = 1; impLastW = impSvg.clientWidth; enquadrarImposicao();
    } else desenharImposicao();
  }
}).observe(impSvg);
