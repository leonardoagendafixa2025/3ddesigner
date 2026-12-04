/* ---------- Importação de faca ---------- */
let leitura = null, arquivoImp = null, tipos = {}, giro = 0, resultado = null, tImp = 0, vez = 0;
let excluidas = new Set(), impDelMode = false, impHoverIdx = -1, linhasVis = [];
const dlg = $('#dlgImp');
function linhasImportadas() {
  const esc_ = Math.max(.001, +$('#impEscala').value / 100 || 1), esp = $('#impEspelho').checked;
  const vira = ([x, y]) => {
    if (esp) x = -x;
    for (let i = 0; i < giro; i++) [x, y] = [-y, x];
    return [x * esc_, y * esc_];
  };
  const l = leitura.linhas.map((s, idx) => ({ ...s, idx })).filter(s => !excluidas.has(s.idx) && tipos[s.g] !== 'ignore').map(s => ({ a: vira(s.a), b: vira(s.b), t: tipos[s.g], idx: s.idx }));
  const x0 = l.reduce((m, s) => Math.min(m, s.a[0], s.b[0]), Infinity), y0 = l.reduce((m, s) => Math.min(m, s.a[1], s.b[1]), Infinity);
  const mover = p => [+(p[0] - x0).toFixed(4), +(p[1] - y0).toFixed(4)];
  return l.map(s => ({ a: mover(s.a), b: mover(s.b), t: s.t, idx: s.idx }));
}
const folgaImp = () => Math.max(.1, Math.min(10, +$('#impFolga').value || 3.0));
function atualizarBotaoRestaurar() {
  const b = $('#impRestoreLines');
  b.hidden = excluidas.size === 0;
  b.textContent = `Restaurar excluídas (${excluidas.size})`;
}
function previa() {
  clearTimeout(tImp); $('#impOk').disabled = true; $('#impInfo').textContent = 'Reconhecendo painéis…';
  tImp = setTimeout(() => {
    const l = linhasImportadas();
    linhasVis = l;
    if (!l.length) { $('#impPrevia').innerHTML = ''; $('#impInfo').textContent = 'Marque ao menos um grupo como corte ou vinco.'; return; }
    try { resultado = { linhas: l.map(({ a, b, t }) => ({ a, b, t })), ...reconhecer(l, folgaImp()) }; }
    catch { resultado = { linhas: l.map(({ a, b, t }) => ({ a, b, t })), erro: 'Não foi possível reconhecer os painéis nesta faca.' }; }
    const xs = l.flatMap(s => [s.a[0], s.b[0]]), ys = l.flatMap(s => [s.a[1], s.b[1]]);
    const w = xs.reduce((m, v) => Math.max(m, v), 0), h = ys.reduce((m, v) => Math.max(m, v), 0), m = Math.max(w, h) * .03 || 1;
    const poli = (resultado.paineis || []).map(p => `<polygon points="${p.pts.map(q => q.join(',')).join(' ')}" fill="var(--accent)" fill-opacity=".14"/>`).join('');
    const traco = (t, dash = '') => `<path d="${l.filter(s => s.t === t).map(s => `M${s.a.join(' ')}L${s.b.join(' ')}`).join('')}" fill="none" stroke="var(--${t})" stroke-width="1.4" ${dash} vector-effect="non-scaling-stroke"/>`;
    const hov = impDelMode ? l.find(s => s.idx === impHoverIdx) : null;
    const hovEl = hov ? `<line x1="${hov.a[0]}" y1="${hov.a[1]}" x2="${hov.b[0]}" y2="${hov.b[1]}" stroke="var(--accent)" stroke-width="4.5" stroke-linecap="round" vector-effect="non-scaling-stroke"/>` : '';
    $('#impPrevia').setAttribute('viewBox', `${-m} ${-m} ${w + 2 * m} ${h + 2 * m}`);
    $('#impPrevia').innerHTML = poli + traco('cut') + traco('crease', 'stroke-dasharray="6 4"') + traco('perf', 'stroke-dasharray="3 3"') + hovEl;
    const temVinco = l.some(s => s.t === 'crease');
    $('#impInfo').textContent = resultado.erro || [
      `Desenho com ${fmt(w)} × ${fmt(h)} mm.`, `${resultado.paineis.length} painéis reconhecidos${resultado.furos.length ? `, ${resultado.furos.length} janelas` : ''}.`,
      !temVinco ? 'Nenhum grupo está marcado como vinco, então nada vai dobrar.' : '',
      resultado.soltos ? `${resultado.soltos} contornos soltos ficaram de fora.` : '', ...leitura.avisos].filter(Boolean).join(' ');
    $('#impOk').disabled = !!resultado.erro;
  }, 60);
}
function listarGrupos() {
  const n = {}; leitura.linhas.forEach(s => n[s.g] = (n[s.g] || 0) + 1);
  const chaves = Object.keys(leitura.grupos).sort((a, b) => n[b] - n[a]);
  tipos = {}; chaves.forEach(g => tipos[g] = palpite(leitura.grupos[g]));
  $('#impGrupos').innerHTML = chaves.map((g, i) => {
    const q = leitura.grupos[g];
    return `<label><i style="border-top-color:${/^#[0-9a-f]{6}$/i.test(q.cor) ? q.cor : '#000'};border-top-style:${q.trac ? 'dashed' : 'solid'}"></i>
      <span>${esc(q.nome)}<small>${n[g]} segmentos</small></span>
      <select data-g="${i}" aria-label="Tipo do grupo ${esc(q.nome)}">${[['cut', 'Corte'], ['crease', 'Vinco'], ['perf', 'Picote (destaque)'], ['ignore', 'Ignorar']].map(([v, t]) => `<option value="${v}" ${tipos[g] === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`;
  }).join('');
  $('#impGrupos').onchange = e => { tipos[chaves[e.target.dataset.g]] = e.target.value; previa(); };
}
async function abrirFaca(arq, pagina = 1) {
  const minha = ++vez;
  arquivoImp = arq; leitura = null; resultado = null; excluidas.clear(); impHoverIdx = -1; atualizarBotaoRestaurar();
  $('#impNome').textContent = arq.name; $('#impOk').disabled = true; $('#impCorpo').hidden = true;
  $('#impInfo').textContent = 'Lendo o arquivo…'; if (!dlg.open) dlg.showModal();
  try {
    const r = await Leitores.ler(arq, pagina); if (minha !== vez) return;
    leitura = r; $('#impCorpo').hidden = false;
    $('#impPagBox').hidden = r.paginas < 2; $('#impPag').max = r.paginas; $('#impPag').value = pagina;
    listarGrupos(); previa();
  } catch (e) {
    if (minha === vez) $('#impInfo').textContent = e instanceof Error && e.message && !/^[A-Z]\w*Error/.test(e.name + e.message) ? e.message : 'Não foi possível ler o arquivo. Confira se ele abre no programa de origem.';
  }
}
$('#importar').onclick = () => $('#fFaca').click();
$('#impOutro').onclick = () => $('#fFaca').click();
$('#fFaca').onchange = e => {
  const a = e.target.files[0]; e.target.value = ''; if (!a) return;
  giro = 0; $('#impEscala').value = 100; $('#impFolga').value = 3.0; $('#impEspelho').checked = false; abrirFaca(a);
};
$('#impPag').onchange = e => abrirFaca(arquivoImp, +e.target.value);
$('#impGirar').onclick = () => { giro = (giro + 1) % 4; previa(); };
$('#impDelMode').onclick = e => {
  impDelMode = !impDelMode; impHoverIdx = -1;
  e.currentTarget.setAttribute('aria-pressed', impDelMode);
  $('#impPrevia').classList.toggle('del', impDelMode);
  previa();
};
$('#impRestoreLines').onclick = () => { excluidas.clear(); impHoverIdx = -1; atualizarBotaoRestaurar(); previa(); };
const impPonto = e => {
  const svgEl = $('#impPrevia'), ctm = svgEl.getScreenCTM();
  if (!ctm) return null;
  const pt = svgEl.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
  const q = pt.matrixTransform(ctm.inverse());
  return [q.x, q.y];
};
const impNearest = p => {
  if (!p || !linhasVis.length) return -1;
  const vb = $('#impPrevia').viewBox.baseVal;
  const tol = Math.max(2, Math.max(vb.width, vb.height) * 0.025);
  let best = -1, md = tol;
  for (const s of linhasVis) {
    const dx = s.b[0] - s.a[0], dy = s.b[1] - s.a[1], l2 = dx * dx + dy * dy;
    const t = l2 > 1e-6 ? Math.max(0, Math.min(1, ((p[0] - s.a[0]) * dx + (p[1] - s.a[1]) * dy) / l2)) : 0;
    const d = Math.hypot(p[0] - (s.a[0] + dx * t), p[1] - (s.a[1] + dy * t));
    if (d < md) { md = d; best = s.idx; }
  }
  return best;
};
$('#impPrevia').addEventListener('pointermove', e => {
  if (!impDelMode) return;
  const idx = impNearest(impPonto(e));
  if (idx !== impHoverIdx) {
    impHoverIdx = idx;
    const prev = $('#impPrevia').querySelector('.imp-hov');
    if (prev) prev.remove();
    const hov = linhasVis.find(s => s.idx === impHoverIdx);
    if (hov) {
      const ln = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      ln.setAttribute('class', 'imp-hov');
      ln.setAttribute('x1', hov.a[0]); ln.setAttribute('y1', hov.a[1]);
      ln.setAttribute('x2', hov.b[0]); ln.setAttribute('y2', hov.b[1]);
      ln.setAttribute('stroke', 'var(--accent)'); ln.setAttribute('stroke-width', '4.5');
      ln.setAttribute('stroke-linecap', 'round'); ln.setAttribute('vector-effect', 'non-scaling-stroke');
      $('#impPrevia').appendChild(ln);
    }
  }
});
$('#impPrevia').addEventListener('pointerleave', () => {
  if (impHoverIdx >= 0) { impHoverIdx = -1; const prev = $('#impPrevia').querySelector('.imp-hov'); if (prev) prev.remove(); }
});
$('#impPrevia').addEventListener('click', e => {
  if (!impDelMode) return;
  const idx = impNearest(impPonto(e));
  if (idx >= 0) { excluidas.add(idx); impHoverIdx = -1; atualizarBotaoRestaurar(); previa(); }
});
['#impEscala', '#impFolga', '#impEspelho'].forEach(s => $(s).onchange = previa);
$('#impCancelar').onclick = () => { vez++; dlg.close(); };
$('#impOk').onclick = () => {
  if (!resultado || resultado.erro) return;
  const baseP = estimarDimensoes(resultado.paineis, resultado.geo);
  estado.importada = { nome: arquivoImp.name, segs: resultado.linhas, baseSegs: resultado.linhas, baseP, folga: folgaImp(), base: null, eixo: 'z', ajustes: {} };
  estado.modelo = 'importada'; estado.p = { ...baseP, th: 0.5 }; estado.desenhos = []; estado.exemplo = false;
  img.ext = img.int = null; Object.assign(estado.faces, { ext: faceNova('#f4f1ea'), int: faceNova('#b99467') });
  selecionado = -1; painelSel = null; inicio = medida = null;
  $('#nome').value = arquivoImp.name.replace(/\.[^.]+$/, '');
  dlg.close(); montarModelos(); montarCampos(); montarFaces(); reconstruir(true); setFold(100);
  avisar('Faca importada. Confira a dobra no 3D e clique em um painel para ajustar o ângulo.');
};
/* arrastar e soltar a faca sobre a prancheta */
const alvoSolta = $('.pane2d');
alvoSolta.addEventListener('dragover', e => e.preventDefault());
alvoSolta.addEventListener('drop', e => { e.preventDefault(); const a = e.dataTransfer.files[0]; if (a) { giro = 0; abrirFaca(a); } });

/* ---------- Ajuste dos painéis da faca importada ---------- */
function montarPainel() {
  if (document.activeElement?.id === 'pAng') return;
  const box = $('#painelBox'), imp = estado.importada;
  box.hidden = estado.modelo !== 'importada';
  if (box.hidden) return;
  const p = paineis.find(p => p.id === painelSel);
  const op = (v, t, a) => `<option value="${v}" ${String(a) === String(v) ? 'selected' : ''}>${t}</option>`;
  const pDim = p ? (() => {
    const pxs = p.pts.map(q => q[0]), pys = p.pts.map(q => q[1]);
    return `<div style="display:flex;justify-content:space-between;background:var(--table);padding:6px 10px;border-radius:6px;font-size:12px;margin:4px 0 8px 0;color:var(--text)">
      <span>Largura: <strong>${fmt(Math.max(...pxs) - Math.min(...pxs))} mm</strong></span>
      <span>Altura: <strong>${fmt(Math.max(...pys) - Math.min(...pys))} mm</strong></span>
    </div>`;
  })() : '';
  box.innerHTML = `<label class="full">Posição no 3D<select id="eixo">${op('z', 'Em pé', imp.eixo)}${op('y', 'Deitada', imp.eixo)}</select></label>
    <h2>Painel</h2>` + (!paineis.length ? '<p class="hint">Carregue ou envie uma faca para ajustar os ângulos dos painéis.</p>'
    : `<label class="full">Painel selecionado<select id="pSel">${!p ? '<option value="">-- Escolha um painel --</option>' : ''}${paineis.map(q => op(q.id, q.nome + (q.parent ? '' : ' (base)'), p?.id || '')).join('')}</select></label>${pDim}` + (!p ? '<p class="hint">Escolha um painel acima ou clique na dieline para ajustar o ângulo de dobra.</p>'
    : (p.parent ? `<div class="campos">
      <label>Ângulo (°)<input type="number" id="pAng" min="-180" max="180" value="${p.angle}"></label>
      <label>Quando dobra<select id="pQuando">${op(1, 'Primeiro', p.quando)}${op(2, 'Segundo', p.quando)}${op(3, 'Terceiro', p.quando)}${op(4, 'Por último', p.quando)}</select></label></div>
      <div class="ang-chips"><button type="button" data-ang="-90">-90°</button><button type="button" data-ang="90">+90°</button><button type="button" data-ang="180">180°</button><button type="button" data-ang="flip">Inverter ±</button></div>
      <label class="inline"><input type="checkbox" id="pInt" ${p.interno ? 'checked' : ''}>Fica por dentro</label>
      <button id="pBase" class="wide">Usar como base</button>` : '<p class="hint">A base fica parada e os outros painéis dobram a partir dela.</p>')));
}
$('#painelBox').addEventListener('input', e => {
  if (e.target.id !== 'pAng' || !painelSel) return;
  const v = e.target.value.trim();
  if (v === '' || v === '-') return;
  const n = Number(v);
  if (!Number.isFinite(n)) return;
  const a = estado.importada.ajustes[painelSel] ||= {};
  a.angle = Math.max(-180, Math.min(180, n));
  reconstruir(false);
});
$('#painelBox').addEventListener('change', e => {
  const imp = estado.importada, id = e.target.id;
  if (id === 'eixo') imp.eixo = e.target.value;
  else if (id === 'pSel') { painelSel = e.target.value; viewer?.setHighlight(painelSel); montarPainel(); return desenhar(); }
  else {
    const a = imp.ajustes[painelSel] ||= {};
    if (id === 'pAng') a.angle = Math.max(-180, Math.min(180, +e.target.value || 0));
    if (id === 'pQuando') a.quando = +e.target.value;
    if (id === 'pInt') a.interno = e.target.checked;
  }
  reconstruir(false);
});
$('#painelBox').addEventListener('click', e => {
  const angBtn = e.target.closest('[data-ang]');
  if (angBtn && painelSel) {
    const p = paineis.find(q => q.id === painelSel);
    if (!p || !p.parent) return;
    const v = angBtn.dataset.ang;
    const novo = v === 'flip' ? -(p.angle || 0) : Number(v);
    const a = estado.importada.ajustes[painelSel] ||= {};
    a.angle = Math.max(-180, Math.min(180, novo));
    reconstruir(false);
    return;
  }
  if (e.target.id !== 'pBase') return;
  estado.importada.base = painelSel; delete estado.importada.ajustes[painelSel]; reconstruir(false);
  avisar('Base trocada. A árvore de dobra foi recalculada.');
});
