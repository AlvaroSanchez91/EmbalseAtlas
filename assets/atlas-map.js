/* Fondos oficiales IGN, con Leaflet local. No requiere claves ni un servidor propio. */
const $ = id => document.getElementById(id);
const atlasMap = L.map('map', {
  zoomControl: false, minZoom: 5, maxZoom: 20, zoomSnap: 0.25,
  zoomDelta: 0.5, fadeAnimation: false, zoomAnimation: false,
  markerZoomAnimation: false, tapHold: false
});
L.control.scale({imperial: false}).addTo(atlasMap);
atlasMap.createPane('placeLabels');
// Fondo de reserva para dispositivos sin representación vectorial.
atlasMap.getPane('placeLabels').style.zIndex = 350;
atlasMap.getPane('placeLabels').style.pointerEvents = 'none';
atlasMap.createPane('shorelines').style.zIndex = 380;
atlasMap.getPane('shorelines').style.pointerEvents = 'none';
const ignCredit = '© <a href="https://www.ign.es/" target="_blank" rel="noopener">IGN / CNIG</a>';
const wmts = (service, layer, format) => service + '?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0' +
  '&LAYER=' + layer + '&STYLE=default&TILEMATRIXSET=GoogleMapsCompatible' +
  '&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&FORMAT=' + format;
const providers = {
  pnoa: {name: 'Foto aérea PNOA', url: wmts('https://www.ign.es/wmts/pnoa-ma', 'OI.OrthoimageCoverage', 'image/jpeg'), credit: ignCredit + ' · PNOA', labels: true},
  topo: {name: 'Mapa topográfico IGN', url: wmts('https://www.ign.es/wmts/mapa-raster', 'MTN', 'image/jpeg'), credit: ignCredit, labels: false}
};
const labelsLayer = L.tileLayer(wmts('https://www.ign.es/wmts/ign-base', 'IGNBaseOrto', 'image/png'), {
  pane: 'placeLabels', attribution: ignCredit, maxNativeZoom: 20, maxZoom: 20
});
let r = null, i = 0, timer = null, baseLayer = null, activeBackground = null;
let levelGroups = [], loadTimer = null, health = {loaded: 0, errors: 0};
const isHistorical = value => value === 'low' || value === 'selected';
const observed = owner => owner.kind === 'observaciones';
const mapBase = () => DATA.find(owner => owner.id === r.mapBaseId) || r;
const photoLabel = (owner, item) => observed(owner) ? item.date + (item.waterPixels === 0 ? ' · sin agua detectada' : ' · superficie observada') : item.label + ' % · ' + item.date;
const contourPreferences = new Map();
let highlightedShore = null;
function boundsOf(bbox) {
  const [west, south, east, north] = bbox;
  return L.latLngBounds([south, west], [north, east]);
}
// Los píxeles de los PNG corresponden a una vista Web Mercator.
// Interpolar latitud directamente desplazaría los puntos respecto del mapa.
function contourLatLng(point, bbox) {
  const [west, south, east, north] = bbox;
  const merc = lat => Math.asinh(Math.tan(lat * Math.PI / 180));
  return [Math.atan(Math.sinh(merc(north) - point[1] * (merc(north) - merc(south)))) * 180 / Math.PI,
    west + point[0] * (east - west)];
}
function reset() {
  if (r) atlasMap.fitBounds(boundsOf(mapBase().items[0].bbox), {animate: false, padding: [0, 0]});
}
function stopPlayback() {
  if (timer) clearInterval(timer);
  timer = null; $('play').textContent = '▶ Ver secuencia';
}
function show(n) {
  i = Number(n);
  const o = r.items[i];
  $('slider').value = i;
  $('title').textContent = photoLabel(r, o);
  $('detail').textContent = observed(r) ? 'Sin dato confirmado de volumen o porcentaje de llenado · nubosidad de escena ' + o.cloud.toFixed(1) + ' %' :
    'Llenado del ' + o.hydroDate + ' · desfase ' + o.offset + ' días · nubosidad de escena ' + o.cloud.toFixed(1) + ' %';
  $('photo').src = o.src;
  $('position').textContent = (i + 1) + ' / ' + r.items.length;
  if (isHistorical($('background').value)) back(true);
}
function loadStatus() {
  if (isHistorical(activeBackground)) return;
  const failed = health.errors > 0;
  $('mapmessage').hidden = !failed;
  $('mapmessageText').textContent = failed ?
    (health.loaded ? 'Algunas partes del fondo no han cargado. Puedes reintentar o volver a las fotografías.' :
      'No se ha podido cargar el fondo del IGN. Comprueba la conexión o vuelve a las fotografías guardadas.') :
    'Cargando cartografía del IGN…';
  $('retryMap').hidden = $('useHistory').hidden = !failed;
}
function updateLabels() {
  const provider = providers[$('background').value];
  const available = Boolean(provider && (provider.labels || window.atlasVectors?.ready));
  $('labelsOption').hidden = !available;
  if (provider?.labels && $('labelsToggle').checked && !window.atlasVectors?.ready) labelsLayer.addTo(atlasMap);
  else if (atlasMap.hasLayer(labelsLayer)) atlasMap.removeLayer(labelsLayer);
  window.atlasVectors?.update();
  const exposure = atlasMap.getPane('exposure');
  if (exposure) exposure.style.visibility = activeBackground === 'topo' && window.atlasVectors?.ready ? 'hidden' : '';
}
function back(force = false) {
  if (!r) return;
  const value = $('background').value;
  if (!force && activeBackground === value) {updateLabels(); return;}
  clearTimeout(loadTimer);
  if (baseLayer) atlasMap.removeLayer(baseLayer);
  activeBackground = value;
  health = {loaded: 0, errors: 0};
  if (isHistorical(value)) {
    const owner = value === 'selected' ? r : mapBase();
    const o = owner.items[value === 'selected' ? i : 0];
    baseLayer = L.imageOverlay(o.src, boundsOf(o.bbox), {
      attribution: '© Unión Europea / <a href="https://browser.dataspace.copernicus.eu/" target="_blank" rel="noopener">Copernicus Sentinel</a>',
      alt: owner.name + ' · ' + o.date, className: 'historic-image'
    }).addTo(atlasMap);
    atlasMap.setMaxBounds(boundsOf(o.bbox).pad(0.5));
    $('mapmessage').hidden = true;
    $('mapinfo').textContent = owner.name + ' · Fotografía del ' + o.date + ' · ' +
      (observed(owner) ? (o.waterPixels === 0 ? 'sin agua detectada; sin dato de volumen.' : 'superficie observada, sin porcentaje de volumen.') : o.label + ' % de llenado aproximado.') + ' Disponible sin conexión.';
  } else {
    atlasMap.setMaxBounds(null);
    const provider = providers[value];
    baseLayer = L.tileLayer(provider.url, {attribution: provider.credit, maxNativeZoom: 20, maxZoom: 20});
    baseLayer.on('tileload', () => {
      if (activeBackground !== value) return;
      health.loaded++; loadStatus();
    });
    baseLayer.on('tileerror', () => {
      if (activeBackground !== value) return;
      health.errors++; loadStatus();
    });
    baseLayer.addTo(atlasMap);
    $('mapinfo').textContent = provider.name + ' · Requiere conexión. Es un fondo de referencia de otra fecha. La alineación de los contornos históricos es aproximada.';
    loadStatus();
    loadTimer = setTimeout(() => {
      if (activeBackground === value && !health.loaded) {health.errors++; loadStatus();}
    }, 15000);
  }
  for (const {group} of levelGroups) atlasMap.removeLayer(group);
  levelGroups = []; $('legend').replaceChildren();
  buildContourLegend(); refreshContours();
  document.querySelectorAll('[data-base]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.base === value)));
  updateLabels();
}
let latestShoreDate = null;
function refreshContours() {
  // Las fotografías históricas están en overlayPane (400).
  // En topografía vectorial, MapLibre vuelve a dibujar las orillas bajo los textos.
  atlasMap.getPane('shorelines').style.zIndex = isHistorical(activeBackground) ? 450 : 380;
  const enabled = $('allContours').checked;
  const opacity = Number($('contourOpacity').value) / 100;
  const exposure = atlasMap.getPane('exposure');
  if (exposure) exposure.style.zIndex = isHistorical(activeBackground) ? 440 : 365;
  const width = Math.min(2.2, Math.max(1, 1 + (atlasMap.getZoom()-12)*.24));
  for (const {group, input, ownerId, date} of levelGroups) {
    const highlighted = ownerId === r.id && date === highlightedShore;
    group.eachLayer(line => line.setStyle({
      opacity: highlighted ? 1 : opacity * (highlightedShore ? 0.18 : 1),
      weight: highlighted ? 4 : width + (ownerId === r.id && date === latestShoreDate ? .45 : 0)
    }));
    if (highlighted || (enabled && (!input || input.checked))) group.addTo(atlasMap);
    else atlasMap.removeLayer(group);
  }
  levelGroups.find(level => level.ownerId === r.id && level.date === highlightedShore)
    ?.group.eachLayer(line => line.bringToFront());
  window.atlasVectors?.refreshLines();
}
function shorePaths(owner, item, ordered = $('ordered').checked) {
  const encoded = ordered && window.orderedShores?.[owner.id]?.[item.date];
  if (!encoded) return item.contour.lines;
  return encoded.map(line => {
    const bytes = atob(line), points = [];
    const read = j => (bytes.charCodeAt(j)*65536 + bytes.charCodeAt(j+1)*256 + bytes.charCodeAt(j+2))/1e7;
    for (let j=0; j<bytes.length; j+=6) points.push([read(j),read(j+3)]);
    return points;
  });
}
function buildContourLegend() {
  const owners = isHistorical($('background').value) ? (r.mapReservoirs || [r.id]).map(id => DATA.find(owner => owner.id === id)) :
    DATA.filter(owner => owner.comparisonOf ? owner.id === r.id : owner.id !== r.comparisonOf);
  $('scale').hidden = false;
  $('shoreMode').hidden = !window.orderedShores?.[r.id];
  $('levelPresets').hidden = observed(r) || r.items.length<=3;
  const scaleLabels = $('scale').querySelectorAll('span');
  scaleLabels[0].textContent = observed(r) ? 'Menor superficie observada' : '0 % · Menor llenado';
  scaleLabels[1].textContent = observed(r) ? 'Mayor superficie observada' : '100 % · Mayor llenado';
  for (const owner of owners) {
    const container = $('legend');
    for (const o of owner.items) {
      if (!o.contour) continue;
      const group = L.layerGroup();
      for (const line of shorePaths(owner,o)) {
        L.polyline(line.map(point => contourLatLng(point, o.contour.bbox || o.bbox)), {
          color: o.color, weight: 2, opacity: 1, interactive: false,
          smoothFactor: 0, className: 'level-line', pane: 'shorelines'
        }).addTo(group);
      }
      if (owner.id !== r.id) {
        levelGroups.push({group, input: null, ownerId: owner.id, date: o.date});
        continue;
      }
      const key = owner.id + '/' + o.date;
      const empty = observed(owner) && o.waterPixels === 0;
      const label = document.createElement('label'), input = document.createElement('input'), swatch = document.createElement('span');
      input.type = 'checkbox'; input.checked = !empty && contourPreferences.get(key) !== false; input.disabled = empty; input.style.accentColor = o.color;
      input.onchange = () => {contourPreferences.set(key, input.checked); refreshContours();};
      swatch.className = 'level-swatch'; swatch.style.background = empty ? '#b2bcc0' : o.color;
      label.append(input, swatch, document.createTextNode(observed(owner) ? o.date + (empty ? ' · sin agua detectada' : '') : o.label + ' %')); container.append(label);
      levelGroups.push({group, input, ownerId: owner.id, date: o.date});
    }
  }
}
function choose(n) {
  stopPlayback();
  for (const {group} of levelGroups) atlasMap.removeLayer(group);
  levelGroups = [];
  const nextReservoir = DATA[Number(n)];
  const keepView = r && (r.comparisonOf || r.id) === (nextReservoir.comparisonOf || nextReservoir.id);
  const previousDate = r?.items[i]?.date;
  r = nextReservoir; i = 0;
  highlightedShore = null;
  $('shoreBadge').hidden = true;
  $('hydroNote').textContent = r.hydroNote || '';
  $('hydroNote').hidden = !r.hydroNote;
  $('nameSource').hidden = !r.nameSource;
  if (r.nameSource) $('nameSource').href = r.nameSource;
  $('slider').max = r.items.length - 1;
  $('slider').setAttribute('aria-label', observed(r) ? 'Observaciones por superficie de agua' : 'Nivel de llenado');
  $('photoOrder').textContent = observed(r) ? 'Fotografías ordenadas por superficie de agua detectada en las fechas revisadas. No equivale al volumen almacenado.' : 'Fotografías ordenadas por llenado; cada una conserva su fecha real. No se interpolan niveles.';
  $('legend').replaceChildren(); $('print').replaceChildren();
  const summary = document.createElement('article'), heading = document.createElement('h2'), overview = document.createElement('img');
  heading.textContent = r.name + ' · Superposición de contornos provisionales';
  overview.src = r.overview; overview.loading = 'lazy'; summary.append(heading, overview); $('print').append(summary);
  for (const o of r.items) {
    const article = document.createElement('article'), h = document.createElement('h2'), p = document.createElement('p'), image = document.createElement('img');
    h.textContent = r.name + ' · ' + photoLabel(r, o);
    p.textContent = observed(r) ? 'Observación satelital por fecha. Sin porcentaje de volumen confirmado.' : 'Dato semanal ' + o.hydroDate + '. Desfase ' + o.offset + ' días. Serie provisional.';
    image.src = o.src; image.loading = 'lazy'; article.append(h, p, image); $('print').append(article);
  }
  $('mapstatus').textContent = (r.items.some(item => item.contour) ? 'Contornos automáticos provisionales. Revisar sombras, vegetación y zonas estrechas.' : 'Todavía no hay contornos calculados.') + (r.frameNote ? ' ' + r.frameNote : '');
  // Quitar límites del embalse anterior antes de centrar el nuevo.
  atlasMap.setMaxBounds(null);
  if (!keepView) reset();
  refreshContours(); show(keepView ? Math.max(0, r.items.findIndex(item => item.date === previousDate)) : 0);
  if (!isHistorical($('background').value)) back(true);
  document.dispatchEvent(new Event('reservoirchange'));
}
$('slider').oninput = e => show(e.target.value);
$('background').onchange = () => back();
$('ordered').onchange = () => {
  for (const {group} of levelGroups) atlasMap.removeLayer(group);
  levelGroups = []; $('legend').replaceChildren();
  buildContourLegend(); refreshContours();
};
function showLevelPreset(sparse) {
  const available = levelGroups.filter(level => level.input && !level.input.disabled);
  const last = available.length - 1;
  for (const [index, level] of available.entries()) {
    const show = !sparse || [0, Math.round(last / 2), last].includes(index);
    level.input.checked = show;
    contourPreferences.set(level.ownerId + '/' + level.date, show);
  }
  $('allContours').checked = true;
  refreshContours();
}
$('sparseLevels').onclick = () => showLevelPreset(true);
$('fullLevels').onclick = () => showLevelPreset(false);
atlasMap.on('zoomend', () => {if (r) refreshContours();});
$('labelsToggle').onchange = updateLabels;
$('allContours').onchange = $('contourOpacity').oninput = refreshContours;
$('in').onclick = () => atlasMap.zoomIn();
$('out').onclick = () => atlasMap.zoomOut();
$('reset').onclick = reset;
$('play').onclick = () => {
  if (timer) stopPlayback();
  else {timer = setInterval(() => show((i + 1) % r.items.length), 1500); $('play').textContent = 'Pausar';}
};
$('retryMap').onclick = () => back(true);
$('useHistory').onclick = () => {$('background').value = 'low'; back();};
if (typeof ResizeObserver === 'function') {
  new ResizeObserver(() => atlasMap.invalidateSize({debounceMoveend: true})).observe($('map'));
}
const publicReservoirId = id => id === 'mequinenza-v2' ? 'mequinenza' : id;
const publicAtlas = 'https://alvarosanchez91.github.io/EmbalseAtlas/';
function restoreMapLink() {
  const params = new URLSearchParams(location.search);
  const id = params.get('embalse');
  const index = DATA.findIndex(owner => owner.id !== 'tablillas' && !owner.comparisonOf &&
    (owner.id === id || publicReservoirId(owner.id) === id));
  const owner = DATA[Math.max(0, index)];
  const background = params.get('fondo');
  if (isHistorical(background) || Object.prototype.hasOwnProperty.call(providers, background)) $('background').value = background;
  $('labelsToggle').checked = params.get('nombres') !== '0';
  $('allContours').checked = params.get('contornos') !== '0';
  $('ordered').checked = params.get('ordenar') !== '0';
  if (params.has('intensidad') && /^(?:[0-9]|[1-9][0-9]|100)$/.test(params.get('intensidad'))) {
    $('contourOpacity').value = params.get('intensidad');
  }
  for (const date of params.getAll('ocultar')) {
    if (owner.items.some(item => item.date === date)) contourPreferences.set(owner.id + '/' + date, false);
  }
  choose(Math.max(0, index));
  const photo = owner.items.findIndex(item => item.date === params.get('fecha'));
  if (photo > 0) show(photo);
  const coordinates = ['lat', 'lon', 'zoom'].map(key => params.get(key));
  if (index >= 0 && coordinates.every(value => value && value.trim())) {
    const [lat, lon, zoom] = coordinates.map(Number);
    if (Math.abs(lat) < 85 && Math.abs(lon) <= 180 && zoom >= 5 && zoom <= 20) {
      atlasMap.setView([lat, lon], zoom, {animate: false});
    }
  }
}
if (DATA.length) restoreMapLink();

$('shareMap').onclick = () => {
  if (!r) return;
  const id = publicReservoirId(r.id);
  const url = new URL(publicAtlas);
  const center = atlasMap.getCenter().wrap();
  url.search = new URLSearchParams({
    embalse: id, lat: center.lat.toFixed(5), lon: center.lng.toFixed(5),
    zoom: atlasMap.getZoom(), fondo: $('background').value, fecha: r.items[i].date
  });
  if (!$('labelsToggle').checked) url.searchParams.set('nombres', '0');
  if (!$('allContours').checked) url.searchParams.set('contornos', '0');
  if (!$('ordered').checked) url.searchParams.set('ordenar', '0');
  if ($('contourOpacity').value !== '100') url.searchParams.set('intensidad', $('contourOpacity').value);
  for (const item of r.items) {
    if (contourPreferences.get(r.id + '/' + item.date) === false) url.searchParams.append('ocultar', item.date);
  }
  $('shareLink').value = url.href;
  $('shareStatus').textContent = '';
  $('shareWhatsApp').href = 'https://wa.me/?text=' + encodeURIComponent(r.name + ' · Embalse Atlas\n' + url.href);
  $('shareSheet').href = 'embalses/' + encodeURIComponent(id) + '/index.html';
  $('shareDialog').showModal();
};
$('copyMap').onclick = async () => {
  const field = $('shareLink');
  try {
    await navigator.clipboard.writeText(field.value);
    $('shareStatus').textContent = 'Enlace copiado.';
  } catch {
    field.select();
    $('shareStatus').textContent = 'Enlace seleccionado. Puedes copiarlo desde el campo.';
  }
};

$('layerPicker').onclick = () => {
  const expanded = $('layerChoices').hidden;
  $('layerChoices').hidden = !expanded;
  $('layerPicker').setAttribute('aria-expanded', String(expanded));
};
document.querySelectorAll('[data-base]').forEach(button => {
  button.onclick = () => {
    if (button.dataset.base === 'options') openPanel('layers');
    else { $('background').value = button.dataset.base; back(); }
    $('layerChoices').hidden = true;
    $('layerPicker').setAttribute('aria-expanded', 'false');
  };
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    $('layerChoices').hidden = true;
    $('layerPicker').setAttribute('aria-expanded', 'false');
  }
});
