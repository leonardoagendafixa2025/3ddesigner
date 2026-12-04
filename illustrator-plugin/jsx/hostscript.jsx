/* ExtendScript para Adobe Illustrator — Ponte Primacor CAD 3D */
var PT_TO_MM = 25.4 / 72;
var MM_TO_PT = 72 / 25.4;

function _classificar(item) {
  var ln = (item.layer && item.layer.name ? item.layer.name : '').toLowerCase();
  if (ln.indexOf('picot') >= 0 || ln.indexOf('perf') >= 0 || ln.indexOf('serrilh') >= 0) return 'perf';
  if (ln.indexOf('vinco') >= 0 || ln.indexOf('creas') >= 0 || ln.indexOf('fold') >= 0 || ln.indexOf('dobr') >= 0) return 'crease';
  if (ln.indexOf('corte') >= 0 || ln.indexOf('cut') >= 0) return 'cut';
  if (item.stroked && item.strokeDashes && item.strokeDashes.length > 0) return 'crease';
  if (item.stroked && item.strokeColor && item.strokeColor.typename === 'RGBColor') {
    var c = item.strokeColor;
    if (c.blue > c.red + 40 || c.green > c.red + 40) return 'crease';
  }
  return 'cut';
}

function exportarFacaDocumento() {
  if (!app.documents.length) return '{"erro":"Nenhum documento aberto no Illustrator."}';
  var doc = app.activeDocument;
  var segs = [];
  var items = doc.pathItems;
  var minX = 1e9, minY = 1e9;
  var raw = [];

  var hasDielineLayer = false;
  for (var li = 0; li < doc.layers.length; li++) {
    var lnm = doc.layers[li].name.toLowerCase();
    if (lnm.indexOf('corte') >= 0 || lnm.indexOf('vinco') >= 0 || lnm.indexOf('picot') >= 0 || lnm.indexOf('faca') >= 0 || lnm.indexOf('dieline') >= 0) {
      hasDielineLayer = true;
      break;
    }
  }

  for (var i = 0; i < items.length; i++) {
    var it = items[i];
    if (it.hidden || !it.layer.visible || it.guides) continue;
    if (it.filled || !it.stroked) continue;
    if (hasDielineLayer) {
      var iln = (it.layer && it.layer.name ? it.layer.name : '').toLowerCase();
      if (iln.indexOf('corte') < 0 && iln.indexOf('vinco') < 0 && iln.indexOf('picot') < 0 && iln.indexOf('faca') < 0 && iln.indexOf('dieline') < 0) continue;
    }
    var pts = it.pathPoints;
    if (!pts || pts.length < 2) continue;
    var t = _classificar(it);
    var n = pts.length;
    var lim = it.closed ? n : n - 1;
    for (var j = 0; j < lim; j++) {
      var p0 = pts[j].anchor;
      var p1 = pts[(j + 1) % n].anchor;
      var x0 = p0[0] * PT_TO_MM, y0 = -p0[1] * PT_TO_MM;
      var x1 = p1[0] * PT_TO_MM, y1 = -p1[1] * PT_TO_MM;
      if (Math.abs(x1 - x0) < 0.001 && Math.abs(y1 - y0) < 0.001) continue;
      if (x0 < minX) minX = x0; if (x1 < minX) minX = x1;
      if (y0 < minY) minY = y0; if (y1 < minY) minY = y1;
      raw.push([x0, y0, x1, y1, t]);
    }
  }
  if (!raw.length) return '{"erro":"Nenhuma linha vetorial encontrada no documento."}';
  for (var k = 0; k < raw.length; k++) {
    var r = raw[k];
    segs.push({
      a: [Math.round((r[0] - minX) * 1000) / 1000, Math.round((r[1] - minY) * 1000) / 1000],
      b: [Math.round((r[2] - minX) * 1000) / 1000, Math.round((r[3] - minY) * 1000) / 1000],
      t: r[4]
    });
  }
  var nome = doc.name.replace(/"/g, '');
  var out = '{"nome":"' + nome + '","segs":[';
  for (var m = 0; m < segs.length; m++) {
    var s = segs[m];
    if (m > 0) out += ',';
    out += '{"a":[' + s.a[0] + ',' + s.a[1] + '],"b":[' + s.b[0] + ',' + s.b[1] + '],"t":"' + s.t + '"}';
  }
  return out + ']}';
}

function _rgb(r, g, b) {
  var c = new RGBColor();
  c.red = r; c.green = g; c.blue = b;
  return c;
}

function _getLayer(doc, name) {
  for (var i = 0; i < doc.layers.length; i++) {
    if (doc.layers[i].name === name) {
      doc.layers[i].locked = false;
      doc.layers[i].visible = true;
      return doc.layers[i];
    }
  }
  var l = doc.layers.add();
  l.name = name;
  return l;
}

function desenharFacaDocumento(jsonStr) {
  var d = eval('(' + jsonStr + ')');
  var doc = app.documents.length ? app.activeDocument : app.documents.add(DocumentColorSpace.CMYK);
  var bbox = d.bbox || { x: 0, y: 0, w: 200, h: 200 };
  var artW = (bbox.w + 40) * MM_TO_PT;
  var artH = (bbox.h + 40) * MM_TO_PT;
  doc.artboards[0].artboardRect = [0, artH, artW, 0];
  var ox = (20 - (bbox.x || 0)) * MM_TO_PT;
  var oy = artH - (20 - (bbox.y || 0)) * MM_TO_PT;
  var desenharGrupo = function(lista, layerName, cor, dash) {
    if (!lista || !lista.length) return;
    var lay = _getLayer(doc, layerName);
    for (var i = 0; i < lista.length; i++) {
      var seg = lista[i];
      var p = lay.pathItems.add();
      p.setEntirePath([
        [ox + seg[0][0] * MM_TO_PT, oy - seg[0][1] * MM_TO_PT],
        [ox + seg[1][0] * MM_TO_PT, oy - seg[1][1] * MM_TO_PT]
      ]);
      p.filled = false;
      p.stroked = true;
      p.strokeColor = cor;
      p.strokeWidth = 0.7;
      if (dash) p.strokeDashes = dash;
    }
  };
  desenharGrupo(d.cortes, 'CORTE', _rgb(225, 29, 72), null);
  desenharGrupo(d.vincos, 'VINCO', _rgb(37, 99, 235), [6, 4]);
  desenharGrupo(d.picotes, 'PICOTE', _rgb(217, 119, 6), [3, 3]);
  try { app.executeMenuCommand('fitall'); } catch (e) {}
  return 'Faca desenhada com sucesso no Illustrator!';
}

function exportarArteDocumento() {
  if (!app.documents.length) return '';
  var doc = app.activeDocument;
  var hasDielineLayer = false;
  for (var li = 0; li < doc.layers.length; li++) {
    var lnm = doc.layers[li].name.toLowerCase();
    if (lnm.indexOf('corte') >= 0 || lnm.indexOf('vinco') >= 0 || lnm.indexOf('picot') >= 0 || lnm.indexOf('faca') >= 0 || lnm.indexOf('dieline') >= 0) {
      hasDielineLayer = true;
      break;
    }
  }
  var dL = 1e9, dT = -1e9, dR = -1e9, dB = 1e9, foundD = false;
  var items = doc.pathItems;
  for (var pi = 0; pi < items.length; pi++) {
    var it = items[pi];
    if (it.hidden || !it.layer.visible || it.guides || it.filled || !it.stroked) continue;
    if (hasDielineLayer) {
      var iln = (it.layer && it.layer.name ? it.layer.name : '').toLowerCase();
      if (iln.indexOf('corte') < 0 && iln.indexOf('vinco') < 0 && iln.indexOf('picot') < 0 && iln.indexOf('faca') < 0 && iln.indexOf('dieline') < 0) continue;
    }
    var b = it.geometricBounds;
    if (b[0] < dL) dL = b[0];
    if (b[1] > dT) dT = b[1];
    if (b[2] > dR) dR = b[2];
    if (b[3] < dB) dB = b[3];
    foundD = true;
  }

  var hiddenItems = [];
  for (var i = 0; i < items.length; i++) {
    var hit = items[i];
    if (!hit.hidden && hit.layer.visible && !hit.layer.locked && !hit.filled && hit.stroked) {
      var hln = (hit.layer && hit.layer.name ? hit.layer.name : '').toLowerCase();
      if (!hasDielineLayer || hln.indexOf('corte') >= 0 || hln.indexOf('vinco') >= 0 || hln.indexOf('picot') >= 0 || hln.indexOf('faca') >= 0 || hln.indexOf('dieline') >= 0) {
        hit.hidden = true;
        hiddenItems.push(hit);
      }
    }
  }
  var ab = doc.artboards[doc.artboards.getActiveArtboardIndex()];
  var origRect = ab.artboardRect;
  var file = new File(Folder.temp + '/primacor_arte_sync.png');
  var opts = new ExportOptionsPNG24();
  opts.artBoardClipping = true;
  opts.transparency = true;
  opts.horizontalScale = 200;
  opts.verticalScale = 200;
  try {
    if (foundD && dR > dL && dT > dB) ab.artboardRect = [dL, dT, dR, dB];
    doc.exportFile(file, ExportType.PNG24, opts);
  } finally {
    ab.artboardRect = origRect;
    for (var j = 0; j < hiddenItems.length; j++) hiddenItems[j].hidden = false;
  }
  return file.fsName;
}
