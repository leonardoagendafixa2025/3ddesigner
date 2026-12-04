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

function _isTechLayerName(name) {
  if (!name) return false;
  var n = ('' + name).toLowerCase();
  return n.indexOf('corte') >= 0 || n.indexOf('cut') >= 0 || n.indexOf('vinco') >= 0 || n.indexOf('creas') >= 0 || n.indexOf('picot') >= 0 || n.indexOf('perf') >= 0 || n.indexOf('faca') >= 0 || n.indexOf('dieline') >= 0;
}

function _isInnerLayerName(name) {
  if (!name) return false;
  var n = ('' + name).toLowerCase();
  return n.indexOf('intern') >= 0 || n.indexOf('inner') >= 0 || n.indexOf('inside') >= 0 || n.indexOf('interior') >= 0 || n.indexOf('verso') >= 0;
}

function _ehCorFaca(it) {
  if (it.filled || !it.stroked) return false;
  if (it.strokeDashes && it.strokeDashes.length > 0) return true;
  if (it.strokeWidth > 2.2) return false;
  var sc = it.strokeColor;
  if (!sc) return false;
  var tn = sc.typename;
  if (tn === 'RGBColor') {
    var r = sc.red, g = sc.green, b = sc.blue;
    if (r > 150 && g < 110 && b < 130) return true;
    if (b > 150 && r < 110) return true;
    if (r > 180 && g > 80 && g < 170 && b < 80) return true;
  } else if (tn === 'CMYKColor') {
    var c = sc.cyan, m = sc.magenta, y = sc.yellow, k = sc.black;
    if (k < 25 && m > 40 && c < 40) return true;
    if (k < 25 && c > 40 && y < 40) return true;
  } else if (tn === 'SpotColor' && sc.spot && sc.spot.name) {
    return _isTechLayerName(sc.spot.name);
  }
  return false;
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

function alternarLadoArte(lado) {
  if (!app.documents.length) return '{"erro":"Nenhum documento aberto no Illustrator."}';
  var doc = app.activeDocument;
  var isInt = (lado === 'int');
  var tech = [], outer = [], inner = [], target = null;
  for (var i = 0; i < doc.layers.length; i++) {
    var l = doc.layers[i];
    if (_isTechLayerName(l.name)) tech.push(l);
    else if (_isInnerLayerName(l.name)) {
      inner.push(l);
      if (isInt && !target) target = l;
    } else {
      outer.push(l);
      if (!isInt && !target) target = l;
    }
  }
  if (isInt && !target) {
    target = doc.layers.add();
    target.name = 'ARTWORK_INTERNA';
    try { target.move(doc, ElementPlacement.PLACEATEND); } catch (e) {}
    inner.push(target);
  } else if (!isInt && !target) {
    target = doc.layers.add();
    target.name = 'ARTWORK_EXTERNA';
    try { target.move(doc, ElementPlacement.PLACEATEND); } catch (e) {}
    outer.push(target);
  }
  for (var o = 0; o < outer.length; o++) {
    try { outer[o].visible = !isInt; outer[o].locked = isInt; } catch (eo) {}
  }
  for (var n = 0; n < inner.length; n++) {
    try { inner[n].visible = isInt; inner[n].locked = !isInt; } catch (en) {}
  }
  for (var t = 0; t < tech.length; t++) {
    try { tech[t].visible = true; tech[t].locked = true; } catch (et) {}
  }
  if (target) {
    try { target.visible = true; target.locked = false; doc.activeLayer = target; } catch (ea) {}
  }
  return '{"ok":true,"lado":"' + (isInt ? 'int' : 'ext') + '"}';
}

function _getDocUid(doc) {
  try {
    var n = doc.artboards[0].name || '';
    var m = n.match(/\[PRIMACOR:([^\]]+)\]/);
    return m ? m[1] : '';
  } catch (e) { return ''; }
}

function _setDocUid(doc, uid, nome) {
  try {
    if (!uid) return;
    var clean = (nome || 'Peca').replace(/\[PRIMACOR:[^\]]+\]/g, '').replace(/^\s+|\s+$/g, '');
    doc.artboards[0].name = (clean || 'Peca') + ' [PRIMACOR:' + uid + ']';
  } catch (e) {}
}

function _findDocByUid(uid) {
  if (!uid) return null;
  for (var i = 0; i < app.documents.length; i++) {
    if (_getDocUid(app.documents[i]) === uid) return app.documents[i];
  }
  return null;
}

function marcarDocPeca(uid, nome) {
  if (!app.documents.length || !uid) return '';
  _setDocUid(app.activeDocument, uid, nome);
  return 'ok';
}

function _findLayer(doc, name) {
  for (var i = 0; i < doc.layers.length; i++) if (doc.layers[i].name === name) return doc.layers[i];
  return null;
}

function desenharFacaDocumento(jsonStr) {
  var d = eval('(' + jsonStr + ')');
  var uid = d.uid || '';
  var doc = uid ? _findDocByUid(uid) : null;
  if (doc) {
    try { doc.activate(); } catch (eAct) {}
    if (d.ativarSeAberta) {
      try { app.redraw(); } catch (erd) {}
      return 'Aba aberta: ' + (d.nome || uid);
    }
  } else {
    var ativa = app.documents.length ? app.activeDocument : null;
    var ativaUid = ativa ? _getDocUid(ativa) : '';
    var podeReusarVazio = ativa && !ativaUid && ativa.pageItems.length === 0;
    doc = podeReusarVazio ? ativa : app.documents.add(DocumentColorSpace.CMYK);
  }

  var bbox = d.bbox || { x: 0, y: 0, w: 200, h: 200 };
  var artW = (bbox.w + 40) * MM_TO_PT;
  var artH = (bbox.h + 40) * MM_TO_PT;
  doc.artboards[0].artboardRect = [0, artH, artW, 0];
  if (uid) _setDocUid(doc, uid, d.nome);

  var ox = (20 - (bbox.x || 0)) * MM_TO_PT;
  var oy = artH - (20 - (bbox.y || 0)) * MM_TO_PT;
  var desenharGrupo = function(lista, layerName, cor, dash) {
    var exist = _findLayer(doc, layerName);
    if (exist) {
      exist.locked = false;
      exist.visible = true;
      for (var ri = exist.pathItems.length - 1; ri >= 0; ri--) {
        try {
          var rp = exist.pathItems[ri];
          if (!rp.filled && rp.stroked) rp.remove();
        } catch (eRm) {}
      }
    }
    if (!lista || !lista.length) return;
    var lay = exist || _getLayer(doc, layerName);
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
    lay.locked = true;
  };
  desenharGrupo(d.cortes, 'CORTE', _rgb(225, 29, 72), null);
  desenharGrupo(d.vincos, 'VINCO', _rgb(37, 99, 235), [6, 4]);
  desenharGrupo(d.picotes, 'PICOTE', _rgb(217, 119, 6), [3, 3]);
  alternarLadoArte('ext');
  try { app.executeMenuCommand('fitall'); } catch (e) {}
  return 'Faca aberta isolada (' + (d.nome || 'Peça') + ')! Desenhe na camada ARTWORK_EXTERNA.';
}

function exportarArteDocumento(lado) {
  if (!app.documents.length) return '{"erro":"Nenhum documento aberto no Illustrator."}';
  var doc = app.activeDocument;
  var isInt = (lado === 'int');
  var hasDielineLayer = false;
  for (var li = 0; li < doc.layers.length; li++) {
    if (_isTechLayerName(doc.layers[li].name)) { hasDielineLayer = true; break; }
  }

  var dL = 1e9, dT = -1e9, dR = -1e9, dB = 1e9, foundD = false;
  var items = doc.pathItems;
  for (var pi = 0; pi < items.length; pi++) {
    var it = items[pi];
    if (it.hidden || !it.layer.visible || it.guides || it.filled || !it.stroked) continue;
    var iln = it.layer ? it.layer.name : '';
    if (hasDielineLayer) { if (!_isTechLayerName(iln)) continue; }
    else { if (!_ehCorFaca(it)) continue; }
    var b = it.geometricBounds;
    if (b[0] < dL) dL = b[0];
    if (b[1] > dT) dT = b[1];
    if (b[2] > dR) dR = b[2];
    if (b[3] < dB) dB = b[3];
    foundD = true;
  }

  /* Salva estado das camadas e garante que apenas o lado ativo fique visível para exportação */
  var layState = [];
  var artCount = 0;
  var hiddenItems = [];
  for (var i = 0; i < doc.layers.length; i++) {
    var l = doc.layers[i];
    layState.push({ layer: l, visible: l.visible, locked: l.locked });
    var ln = l.name || '';
    if (_isTechLayerName(ln)) {
      var estavaBloqueada = l.locked;
      if (l.locked) l.locked = false;
      /* Oculta traços da faca, preservando arte desenhada acidentalmente na camada */
      var pCount = 0, hiddenOnLayer = 0;
      for (var k = 0; k < l.pageItems.length; k++) {
        var pk = l.pageItems[k];
        pCount++;
        if (pk.typename === 'PathItem' && !pk.filled && pk.stroked && !pk.hidden && (estavaBloqueada || _ehCorFaca(pk))) {
          pk.hidden = true;
          hiddenItems.push(pk);
          hiddenOnLayer++;
        } else if (!pk.hidden) {
          artCount++;
        }
      }
      if (pCount > 0 && hiddenOnLayer === pCount) l.visible = false;
    } else if (_isInnerLayerName(ln)) {
      if (isInt) {
        l.visible = true;
        artCount += l.pageItems.length;
      } else {
        l.visible = false;
      }
    } else {
      if (!isInt) {
        l.visible = true;
        for (var m = 0; m < l.pageItems.length; m++) {
          var pm = l.pageItems[m];
          if (!hasDielineLayer && pm.typename === 'PathItem' && _ehCorFaca(pm) && !pm.hidden) {
            pm.hidden = true;
            hiddenItems.push(pm);
          } else if (!pm.hidden) {
            artCount++;
          }
        }
      } else {
        l.visible = false;
      }
    }
  }

  var ab = doc.artboards[doc.artboards.getActiveArtboardIndex()];
  var origRect = ab.artboardRect;
  var ts = (new Date()).getTime();
  var file = new File(Folder.temp + '/primacor_arte_' + (isInt ? 'int' : 'ext') + '_' + ts + '.png');
  var opts = new ExportOptionsPNG24();
  opts.artBoardClipping = true;
  opts.transparency = true;
  opts.antiAliasing = true;
  opts.horizontalScale = 200;
  opts.verticalScale = 200;
  var errMsg = '';
  try {
    if (foundD && dR > dL && dT > dB) ab.artboardRect = [dL, dT, dR, dB];
    doc.exportFile(file, ExportType.PNG24, opts);
  } catch (eExp) {
    errMsg = '' + eExp.message;
  } finally {
    ab.artboardRect = origRect;
    for (var r1 = 0; r1 < layState.length; r1++) {
      try {
        if (layState[r1].visible) {
          layState[r1].layer.visible = true;
          layState[r1].layer.locked = false;
        }
      } catch (er1) {}
    }
    for (var j = 0; j < hiddenItems.length; j++) {
      try { hiddenItems[j].hidden = false; } catch (eh) {}
    }
    for (var r2 = 0; r2 < layState.length; r2++) {
      try {
        layState[r2].layer.visible = layState[r2].visible;
        layState[r2].layer.locked = layState[r2].locked;
      } catch (er2) {}
    }
    try { app.redraw(); } catch (erd) {}
  }

  if (errMsg) return '{"erro":"Erro ao exportar PNG: ' + errMsg.replace(/"/g, '') + '"}';
  if (!file.exists || file.length <= 0) return '{"erro":"Arquivo PNG da arte não foi gerado."}';
  if (artCount === 0) return '{"erro":"Nenhuma arte encontrada na face ' + (isInt ? 'Interna' : 'Externa') + '. Desenhe algo primeiro."}';
  var mmW = foundD && dR > dL ? Math.round((dR - dL) * PT_TO_MM * 100) / 100 : Math.round(doc.width * PT_TO_MM * 100) / 100;
  var mmH = foundD && dT > dB ? Math.round((dT - dB) * PT_TO_MM * 100) / 100 : Math.round(doc.height * PT_TO_MM * 100) / 100;
  return '{"ok":true,"path":"' + file.fsName.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '","size":' + file.length + ',"artCount":' + artCount + ',"mm":{"w":' + mmW + ',"h":' + mmH + '}}';
}
