/* ---------- Biblioteca ECMA (Cartão) ---------- */
const dlgBib = $('#dlgBib');
let bibCat = null, bibFiltrado = [], bibLimit = 60;

/* --- Favoritos --- */
const FAV_KEY = 'vinco_fav_ecma';
let bibFavs = new Set(JSON.parse(localStorage.getItem(FAV_KEY) || '[]'));
function salvarFavs() { try { localStorage.setItem(FAV_KEY, JSON.stringify([...bibFavs])); } catch {} }
function toggleFav(id, e) {
  e.stopPropagation();
  if (bibFavs.has(id)) bibFavs.delete(id); else bibFavs.add(id);
  salvarFavs();
  renderBiblioteca();
}

async function abrirBiblioteca() {
  if (!dlgBib.open) dlgBib.showModal();
  if (bibCat) return;
  $('#bibInfo').textContent = 'Carregando catálogo ECMA…';
  try {
    let r = await fetch('ecma/catalogo.json');
    if (!r.ok) r = await fetch('dist/ecma/catalogo.json');
    if (!r.ok) throw 0;
    bibCat = await r.json();
    const series = [...new Set(bibCat.map(x => x.series))].sort();
    $('#bibSerie').innerHTML = '<option value="">Todas as séries (' + bibCat.length + ')</option>' +
      series.map(s => `<option value="${esc(s)}">${esc(s)}</option>`).join('');
    filtrarBiblioteca();
  } catch {
    $('#bibInfo').textContent = 'Não foi possível carregar ecma/catalogo.json. Verifique os arquivos no servidor.';
  }
}

function filtrarBiblioteca() {
  if (!bibCat) return;
  const q = $('#bibBusca').value.trim().toLowerCase();
  const ser = $('#bibSerie').value;
  const soFav = document.getElementById('bibSoFav')?.checked;
  bibFiltrado = bibCat.filter(x =>
    x.ok !== false &&
    (!soFav || bibFavs.has(x.id)) &&
    (!ser || x.series === ser) &&
    (!q || x.code.toLowerCase().includes(q) || x.name.toLowerCase().includes(q) || x.series.toLowerCase().includes(q))
  );
  bibLimit = 60;
  renderBiblioteca();
}

function renderBiblioteca() {
  const mostra = bibFiltrado.slice(0, bibLimit);
  $('#bibInfo').textContent = `${bibFiltrado.length} modelo(s) ECMA encontrados`;
  $('#bibGrid').innerHTML = mostra.map(x => `
    <button class="bib-card" data-bib-id="${esc(x.id)}">
      ${x.thumb
        ? `<img class="bib-thumb" src="${esc(x.thumb)}" alt="${esc(x.name)}" loading="lazy" onerror="if(!this.dataset.fb){this.dataset.fb=1;this.src='dist/'+this.getAttribute('src');}">`
        : `<div class="bib-thumb empty"><span>${esc(x.code)}</span></div>`}
      <span class="bib-code">${esc(x.code)}</span>
      <strong>${esc(x.name)}</strong>
      <small>${esc(x.series)}</small>
      <span class="bib-dim">Planificado ${fmt(x.w)} × ${fmt(x.h)} mm</span>
      <span class="bib-fav${bibFavs.has(x.id) ? ' ativo' : ''}" data-fav-id="${esc(x.id)}" role="button" tabindex="0" title="${bibFavs.has(x.id) ? 'Remover dos favoritos' : 'Salvar nos favoritos'}" aria-label="Favoritar">${bibFavs.has(x.id) ? '★' : '☆'}</span>
    </button>`).join('');
  $('#bibMais').hidden = bibFiltrado.length <= bibLimit;
}

const ECMA_PRESETS = {
  ecma_x85: {
    base: 'p12',
    ajustes: {
      p7: { angle: 15 },
      p4: { angle: -15 },
      p3: { angle: 179 },
      p2: { angle: -15 },
      p1: { angle: 15 },
      p11: { angle: 91 },
      p17: { angle: 1 },
      p18: { angle: 1 }
    }
  }
};

async function carregarModeloEcma(id) {
  const item = bibCat?.find(x => x.id === id);
  if (!item) return;
  $('#bibInfo').textContent = `Carregando ${item.code}…`;
  try {
    let r = await fetch(`ecma/modelos/${id}.json`);
    if (!r.ok) r = await fetch(`dist/ecma/modelos/${id}.json`);
    if (!r.ok) throw 0;
    const d = await r.json();
    const segs = d.s.map(([x0, y0, x1, y1, t]) => ({ a: [x0, y0], b: [x1, y1], t: t === 0 ? 'cut' : 'crease' }));
    const rec = reconhecer(segs, 1.5);
    if (rec.erro) { $('#bibInfo').textContent = rec.erro; return; }
    const preset = ECMA_PRESETS[id];
    const baseP = estimarDimensoes(rec.paineis, rec.geo);
    estado.importada = {
      nome: `${item.code} — ${item.name}`,
      segs,
      baseSegs: segs,
      baseP,
      folga: 1.5,
      base: preset?.base || null,
      eixo: 'z',
      ajustes: preset?.ajustes ? JSON.parse(JSON.stringify(preset.ajustes)) : {}
    };
    estado.modelo = 'importada';
    estado.p = { ...baseP, th: item.p?.th || 0.5 };
    estado.desenhos = []; estado.exemplo = false;
    img.ext = img.int = null;
    Object.assign(estado.faces, { ext: faceNova('#f4f1ea'), int: faceNova('#b99467') });
    selecionado = -1; painelSel = null; inicio = medida = null;
    $('#nome').value = `${item.code} - ${item.name}`;
    dlgBib.close();
    montarModelos(); montarCampos(); montarFaces(); reconstruir(true); setFold(100);
    avisar(`Modelo ${item.code} carregado (${rec.paineis.length} painéis).`);
  } catch {
    $('#bibInfo').textContent = `Erro ao carregar a geometria de ${item.code}.`;
  }
}

$('#btnBib').onclick = abrirBiblioteca;
$('#bibFechar').onclick = () => dlgBib.close();
$('#bibBusca').addEventListener('input', filtrarBiblioteca);
$('#bibSerie').addEventListener('change', filtrarBiblioteca);
document.getElementById('bibSoFav')?.addEventListener('change', filtrarBiblioteca);
$('#bibMais').onclick = () => { bibLimit += 60; renderBiblioteca(); };
$('#bibGrid').addEventListener('click', e => {
  const fav = e.target.closest('[data-fav-id]');
  if (fav) { toggleFav(fav.dataset.favId, e); return; }
  const b = e.target.closest('[data-bib-id]');
  if (b) carregarModeloEcma(b.dataset.bibId);
});
