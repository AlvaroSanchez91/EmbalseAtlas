/* Selección de una coordenada, mediante clic derecho o pulsación larga. */
const mapSurface = $('map');
let pointMarker = null;
let holdTimer = null;
let holdStart = null;
let lastPointTime = 0;
const touchPointers = new Set();
const measuring = () => !$('measurement').hidden;

function cancelMapHold() {
  clearTimeout(holdTimer);
  holdTimer = null;
  holdStart = null;
}

function selectMapPoint(latlng) {
  const coordinates = latlng.lat.toFixed(6) + ', ' + latlng.lng.toFixed(6);
  const content = document.createElement('div');
  content.className = 'map-point';
  const caption = document.createElement('p');
  caption.textContent = coordinates;
  const link = document.createElement('a');
  const url = new URL('https://www.google.com/maps/search/');
  url.searchParams.set('api', '1');
  url.searchParams.set('query', coordinates);
  link.href = url.href;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.textContent = 'Abrir en Google Maps';
  content.append(caption, link);
  if (pointMarker) atlasMap.removeLayer(pointMarker);
  pointMarker = L.circleMarker(latlng, {
    radius: 8, color: '#293346', weight: 3,
    fillColor: '#ffa66a', fillOpacity: 1
  }).addTo(atlasMap).bindPopup(content).openPopup();
  lastPointTime = Date.now();
}

atlasMap.on('contextmenu', event => {
  L.DomEvent.preventDefault(event.originalEvent);
  cancelMapHold();
  if (!measuring() && Date.now() - lastPointTime > 900) selectMapPoint(event.latlng);
});

mapSurface.addEventListener('pointerdown', event => {
  if (event.pointerType !== 'touch' || measuring()) return;
  touchPointers.add(event.pointerId);
  cancelMapHold();
  if (touchPointers.size !== 1 || event.target.closest('.leaflet-control, .leaflet-popup')) return;
  holdStart = {x: event.clientX, y: event.clientY};
  const latlng = atlasMap.mouseEventToLatLng(event);
  holdTimer = setTimeout(() => {
    cancelMapHold();
    selectMapPoint(latlng);
  }, 650);
}, {passive: true});

window.addEventListener('pointermove', event => {
  if (holdStart && touchPointers.has(event.pointerId) &&
      Math.hypot(event.clientX - holdStart.x, event.clientY - holdStart.y) > 8) {
    cancelMapHold();
  }
}, {passive: true});
for (const name of ['pointerup', 'pointercancel']) {
  window.addEventListener(name, event => {
    if (touchPointers.delete(event.pointerId)) cancelMapHold();
  }, {passive: true});
}
atlasMap.on('movestart zoomstart', cancelMapHold);
document.addEventListener('visibilitychange', () => {
  cancelMapHold();
  touchPointers.clear();
});
document.addEventListener('reservoirchange', () => {
  cancelMapHold();
  if (pointMarker) atlasMap.removeLayer(pointMarker);
  pointMarker = null;
});

// Las herramientas se dibujan por encima de las orillas, incluso al cambiar de fondo.
atlasMap.createPane('mapTools').style.zIndex = 450;
const toolStyle = {pane:'mapTools', interactive:false};
const route = L.layerGroup().addTo(atlasMap);
const vertices = [];
let restoreDoubleClick = false;

function drawMeasurement() {
  route.clearLayers();
  let meters = 0;
  if (vertices.length > 1) {
    for (const [color, weight] of [['#293346', 7], ['#ffa66a', 4]]) {
      L.polyline(vertices, {...toolStyle, color, weight, opacity:1, smoothFactor:0}).addTo(route);
    }
  }
  vertices.forEach((point, index) => {
    if (index) meters += atlasMap.distance(vertices[index-1], point);
    L.circleMarker(point, {...toolStyle, radius:6, color:'#293346', weight:2,
      fillColor:'white', fillOpacity:1}).addTo(route);
  });
  const total = meters < 1000 ? Math.round(meters)+' m' :
    (meters/1000).toLocaleString('es-ES', {maximumFractionDigits:2})+' km';
  $('distance').textContent = vertices.length > 1 ? 'Total · '+total :
    vertices.length ? 'Marca el siguiente punto' : 'Marca el primer punto';
  $('undoPoint').disabled = $('clearPoints').disabled = !vertices.length;
}

function setMeasurement(active) {
  if (active === measuring()) return;
  cancelMapHold();
  if (active) {
    if (pointMarker) pointMarker.remove();
    pointMarker = null;
    restoreDoubleClick = atlasMap.doubleClickZoom.enabled();
    atlasMap.doubleClickZoom.disable();
  } else if (restoreDoubleClick) atlasMap.doubleClickZoom.enable();
  vertices.length = 0;
  drawMeasurement();
  $('measurement').hidden = !active;
  $('measure').setAttribute('aria-pressed', String(active));
  mapSurface.classList.toggle('measuring', active);
}
atlasMap.on('click', event => {
  if (!measuring() || event.originalEvent.detail > 1) return;
  vertices.push(event.latlng);
  drawMeasurement();
});
$('measure').onclick = () => setMeasurement(!measuring());
$('undoPoint').onclick = () => { vertices.pop(); drawMeasurement(); };
$('clearPoints').onclick = () => { vertices.length = 0; drawMeasurement(); };
$('finishMeasure').onclick = () => setMeasurement(false);
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') setMeasurement(false);
});

const positionLayers = L.layerGroup().addTo(atlasMap);
let watchId = null, statusTimer;
function locationMessage(text, timeout = 0) {
  clearTimeout(statusTimer);
  $('locationStatus').textContent = text;
  $('locationStatus').hidden = !text;
  if (timeout) statusTimer = setTimeout(() => locationMessage(''), timeout);
}
function stopLocation() {
  if (watchId !== null) navigator.geolocation.clearWatch(watchId);
  watchId = null;
  positionLayers.clearLayers();
  $('locate').setAttribute('aria-pressed','false');
  $('locate').title = $('locate').ariaLabel = 'Mi ubicación';
  locationMessage('');
}
$('locate').onclick = () => {
  if (watchId !== null) return stopLocation();
  if (!navigator.geolocation) return locationMessage('Ubicación no disponible en este navegador.', 6000);
  locationMessage('Buscando tu ubicación…');
  $('locate').setAttribute('aria-pressed','true');
  $('locate').title = $('locate').ariaLabel = 'Desactivar ubicación';
  let first = true;
  const id = navigator.geolocation.watchPosition(({coords}) => {
    if (watchId !== id) return;
    const here = L.latLng(coords.latitude, coords.longitude);
    positionLayers.clearLayers();
    L.circle(here, {...toolStyle, radius:coords.accuracy, color:'#166aff',
      weight:1, fillOpacity:.13}).addTo(positionLayers);
    L.circleMarker(here, {...toolStyle, radius:9, color:'white', weight:3,
      fillOpacity:1, fillColor:'#1265eb'}).addTo(positionLayers);
    if (!first) {
      if ($('locationStatus').dataset.lost) {
        delete $('locationStatus').dataset.lost;
        locationMessage('');
      }
      return;
    }
    first = false;
    if (isHistorical(activeBackground) && !boundsOf(mapBase().items[0].bbox).contains(here)) {
      $('background').value = 'pnoa';
      back();
    }
    atlasMap.setView(here, Math.max(atlasMap.getZoom(), 16), {animate:false});
    locationMessage('Precisión aproximada ±'+Math.ceil(coords.accuracy)+' m. Pulsa de nuevo para desactivar.', 5000);
  }, error => {
    if (watchId !== id) return;
    if (!first && error.code !== 1) {
      positionLayers.clearLayers();
      $('locationStatus').dataset.lost = 'true';
      locationMessage('Sin señal de ubicación. Buscando de nuevo…');
      return;
    }
    stopLocation();
    locationMessage(error.code === 1 ? 'Permite el acceso a la ubicación en tu navegador.' :
      'No se pudo obtener tu ubicación. Comprueba el GPS y vuelve a intentarlo.', 7000);
  }, {enableHighAccuracy:true, timeout:20000, maximumAge:5000});
  watchId = id;
};
document.addEventListener('reservoirchange', () => { setMeasurement(false); stopLocation(); });
window.addEventListener('pagehide', stopLocation);
