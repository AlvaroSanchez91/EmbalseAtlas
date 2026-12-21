/* Selección de una coordenada, mediante clic derecho o pulsación larga. */
const mapSurface = $('map');
let pointMarker = null;
let holdTimer = null;
let holdStart = null;
let lastPointTime = 0;
const touchPointers = new Set();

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
  if (Date.now() - lastPointTime > 900) selectMapPoint(event.latlng);
});

mapSurface.addEventListener('pointerdown', event => {
  if (event.pointerType !== 'touch') return;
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
