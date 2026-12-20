/* Fondos oficiales IGN, con Leaflet local. No requiere claves ni un servidor propio. */
const $ = id => document.getElementById(id);
const atlasMap = L.map('map', {
  zoomControl: false, minZoom: 5, maxZoom: 20, zoomSnap: 0.25,
  zoomDelta: 0.5, fadeAnimation: false, zoomAnimation: false,
  markerZoomAnimation: false
});
L.control.scale({imperial: false}).addTo(atlasMap);
atlasMap.createPane('placeLabels');
// IGNBaseOrto incluye superficies de agua: mantener los contornos por encima.
atlasMap.getPane('placeLabels').style.zIndex = 350;
atlasMap.getPane('placeLabels').style.pointerEvents = 'none';
const ignCredit = '© <a href="https://www.ign.es/" target="_blank" rel="noopener">IGN / CNIG</a>';
const wmts = (service, layer, format) => service + '?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0' +
  '&LAYER=' + layer + '&STYLE=default&TILEMATRIXSET=GoogleMapsCompatible' +
  '&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&FORMAT=' + format;
const providers = {
  pnoa: {name: 'Foto aérea PNOA', url: wmts('https://www.ign.es/wmts/pnoa-ma', 'OI.OrthoimageCoverage', 'image/jpeg'), credit: ignCredit + ' · PNOA', labels: true},
  topo: {name: 'Mapa topográfico IGN', url: wmts('https://www.ign.es/wmts/mapa-raster', 'MTN', 'image/jpeg'), credit: ignCredit, labels: false},
  relief: {name: 'Relieve sombreado IGN', url: wmts('https://servicios.idee.es/wmts/mdt', 'Relieve', 'image/jpeg'), credit: ignCredit, labels: true}
};
const labelsLayer = L.tileLayer(wmts('https://www.ign.es/wmts/ign-base', 'IGNBaseOrto', 'image/png'), {
  pane: 'placeLabels', attribution: ignCredit, maxNativeZoom: 20, maxZoom: 20
});
let r = null, i = 0, timer = null, baseLayer = null, activeBackground = null;
let levelGroups = [], loadTimer = null, health = {loaded: 0, errors: 0};
const isHistorical = value => value === 'low' || value === 'selected';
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
  if (r) atlasMap.fitBounds(boundsOf(r.items[0].bbox), {animate: false, padding: [0, 0]});
}
function stopPlayback() {
  if (timer) clearInterval(timer);
  timer = null; $('play').textContent = 'Reproducir';
}
function show(n) {
  i = Number(n);
  const o = r.items[i];
  $('slider').value = i;
  $('title').textContent = o.label + ' % · ' + o.date;
  $('detail').textContent = 'Llenado del ' + o.hydroDate + ' · desfase ' + o.offset +
    ' días · nubosidad de escena ' + o.cloud.toFixed(1) + ' %';
  $('photo').src = o.src;
  $('position').textContent = (i + 1) + ' / ' + r.items.length;
  if (isHistorical($('background').value)) back(true);
}
function loadStatus() {
  if (isHistorical(activeBackground)) return;
  const failed = health.errors > 0;
  $('mapmessage').hidden = !failed && health.loaded > 0;
  $('mapmessageText').textContent = failed ?
    (health.loaded ? 'Algunas partes del fondo no han cargado. Puedes reintentar o volver a las fotografías.' :
      'No se ha podido cargar el fondo del IGN. Comprueba la conexión o vuelve a las fotografías guardadas.') :
    'Cargando cartografía del IGN…';
  $('retryMap').hidden = $('useHistory').hidden = !failed;
}
function updateLabels() {
  const provider = providers[$('background').value];
  const available = Boolean(provider && provider.labels);
  $('labelsOption').hidden = !available;
  if (available && $('labelsToggle').checked) labelsLayer.addTo(atlasMap);
  else if (atlasMap.hasLayer(labelsLayer)) atlasMap.removeLayer(labelsLayer);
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
    const o = r.items[value === 'selected' ? i : 0];
    baseLayer = L.imageOverlay(o.src, boundsOf(o.bbox), {
      attribution: '© Unión Europea / <a href="https://browser.dataspace.copernicus.eu/" target="_blank" rel="noopener">Copernicus Sentinel</a>',
      alt: r.name + ' · ' + o.date, className: 'historic-image'
    }).addTo(atlasMap);
    atlasMap.setMaxBounds(boundsOf(o.bbox).pad(0.5));
    $('mapmessage').hidden = true;
    $('mapinfo').textContent = 'Fotografía del ' + o.date + ' · ' + o.label + ' % de llenado aproximado. Disponible sin conexión.';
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
  updateLabels();
}
function refreshContours() {
  const enabled = $('allContours').checked;
  const opacity = Number($('contourOpacity').value) / 100;
  for (const {group, input} of levelGroups) {
    group.eachLayer(line => line.setStyle({opacity}));
    if (enabled && input.checked) group.addTo(atlasMap);
    else atlasMap.removeLayer(group);
  }
}
function choose(n) {
  stopPlayback();
  for (const {group} of levelGroups) atlasMap.removeLayer(group);
  levelGroups = [];
  r = DATA[Number(n)]; i = 0;
  $('hydroNote').textContent = r.hydroNote || '';
  $('hydroNote').hidden = !r.hydroNote;
  $('nameSource').hidden = !r.nameSource;
  if (r.nameSource) $('nameSource').href = r.nameSource;
  $('slider').max = r.items.length - 1;
  $('legend').replaceChildren(); $('print').replaceChildren();
  const summary = document.createElement('article'), heading = document.createElement('h2'), overview = document.createElement('img');
  heading.textContent = r.name + ' · Superposición de contornos provisionales';
  overview.src = r.overview; summary.append(heading, overview); $('print').append(summary);
  for (const o of r.items) {
    const article = document.createElement('article'), h = document.createElement('h2'), p = document.createElement('p'), image = document.createElement('img');
    h.textContent = r.name + ' · ' + o.label + ' % · ' + o.date;
    p.textContent = 'Dato semanal ' + o.hydroDate + '. Desfase ' + o.offset + ' días. Serie provisional.';
    image.src = o.src; article.append(h, p, image); $('print').append(article);
    if (!o.contour) continue;
    const group = L.layerGroup();
    for (const line of o.contour.lines) {
      L.polyline(line.map(point => contourLatLng(point, o.contour.bbox || o.bbox)), {
        color: o.color, weight: 2, opacity: 1, interactive: false,
        smoothFactor: 0, className: 'level-line'
      }).addTo(group);
    }
    const label = document.createElement('label'), input = document.createElement('input'), swatch = document.createElement('span');
    input.type = 'checkbox'; input.checked = true; input.style.accentColor = o.color;
    input.onchange = refreshContours;
    swatch.className = 'level-swatch'; swatch.style.background = o.color;
    label.append(input, swatch, document.createTextNode(o.label + ' %')); $('legend').append(label);
    levelGroups.push({group, input});
  }
  $('mapstatus').textContent = (levelGroups.length ? 'Contornos automáticos provisionales: revisar sombras, vegetación y zonas estrechas.' : 'Todavía no hay contornos calculados.') + (r.frameNote ? ' ' + r.frameNote : '');
  // Quitar límites del embalse anterior antes de centrar el nuevo.
  atlasMap.setMaxBounds(null); reset();
  refreshContours(); show(0);
  if (!isHistorical($('background').value)) back(true);
}
DATA.forEach((reservoir, index) => {
  const option = document.createElement('option'); option.value = index; option.textContent = reservoir.name;
  $('reservoir').append(option);
});
$('reservoir').onchange = e => choose(e.target.value);
$('slider').oninput = e => show(e.target.value);
$('background').onchange = () => back();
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
const resizeObserver = new ResizeObserver(() => atlasMap.invalidateSize({pan: false}));
resizeObserver.observe($('map'));
if (DATA.length) choose(0);
