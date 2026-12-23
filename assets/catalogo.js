(() => {
  const normalize = value => value.toLocaleLowerCase('es').normalize('NFD')
    .replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const alphabetical = (a, b) => a.name.localeCompare(b.name, 'es');
  const entries = DATA.flatMap((owner, index) => {
    if (owner.id === 'tablillas' || owner.comparisonOf) return [];
    const meta = owner.catalog || {};
    const name = owner.name.replace(/^Embalse(?: del?\s+|\s+)/i, '');
    const [west, south, east, north] = owner.items[0].bbox;
    return [{
      ...meta, id: owner.id, index, name,
      point: meta.point || [(south + north) / 2, (west + east) / 2],
      searchText: normalize([name, ...(meta.aliases || []), meta.region, meta.province, meta.basin].join(' '))
    }];
  }).sort(alphabetical);

  const dialog = $('catalog');
  const query = $('catalogQuery');
  const list = $('catalogResults');
  const status = $('catalogStatus');
  const modeButtons = [...dialog.querySelectorAll('[data-catalog-mode]')];
  const filters = [
    ['region', $('catalogRegion'), 'Comunidad'],
    ['province', $('catalogProvince'), 'Provincia'],
    ['basin', $('catalogBasin'), 'Cuenca']
  ];
  let mode = '';
  let locationPoint;
  let locationMessage = '';
  let locationRequest = 0;
  let results = [];

  function readList(key) {
    try {
      const stored = JSON.parse(localStorage.getItem('embalse-atlas-' + key));
      return Array.isArray(stored) ? stored : [];
    } catch { return []; }
  }
  function saveList(key, values) {
    try { localStorage.setItem('embalse-atlas-' + key, JSON.stringify(values)); } catch {}
  }
  const favorites = new Set(readList('favorites'));
  let recent = readList('recent');

  function nearSpelling(a, b) {
    if (a.length < 4 || Math.abs(a.length - b.length) > 1) return false;
    let start = 0;
    while (start < a.length && a[start] === b[start]) start++;
    const left = a.slice(start), right = b.slice(start);
    if (left.length > right.length) return left.slice(1) === right;
    if (right.length > left.length) return right.slice(1) === left;
    return left.slice(1) === right.slice(1) ||
      (left[0] === right[1] && left[1] === right[0] && left.slice(2) === right.slice(2));
  }

  function updateFilters() {
    for (const [key, select, label] of filters) {
      const value = select.value;
      const values = entries
        .filter(entry => key !== 'province' || !$('catalogRegion').value ||
          entry.region === $('catalogRegion').value)
        .map(entry => entry[key]).filter(Boolean);
      select.replaceChildren(new Option(label, ''), ...[...new Set(values)]
        .sort((a, b) => a.localeCompare(b, 'es')).map(option => new Option(option, option)));
      select.value = values.includes(value) ? value : '';
    }
  }

  function openEntry(entry) {
    if (dialog.open) dialog.close();
    closeExplore();
    openPanel(null, false);
    choose(entry.index);
    $('openCatalog').focus({preventScroll: true});
  }

  function render() {
    const words = normalize(query.value).replace(/^embalse\b(?: de(?:l)?\b)?\s*/, '').split(' ').filter(Boolean);
    results = entries.filter(entry => {
      if (mode === 'favorites' && !favorites.has(entry.id)) return false;
      if (mode === 'recent' && !recent.includes(entry.id)) return false;
      return filters.every(([key, select]) => !select.value || entry[key] === select.value) &&
        words.every(word => entry.searchText.includes(word) ||
          entry.searchText.split(' ').some(part => nearSpelling(word, part)));
    });
    const distance = entry => locationPoint.distanceTo(entry.point);
    if (mode === 'near' && locationPoint) results.sort((a, b) => distance(a) - distance(b));
    if (mode === 'recent') results.sort((a, b) => recent.indexOf(a.id) - recent.indexOf(b.id));
    modeButtons.forEach(button => button.setAttribute('aria-pressed', String(mode === button.dataset.catalogMode)));
    const empty = mode === 'favorites' && !favorites.size ? 'Todavía no tienes favoritos.'
      : mode === 'recent' && !recent.length ? 'Todavía no has consultado ningún embalse.'
      : 'No hay embalses con estos filtros.';
    status.textContent = mode === 'near' && locationMessage ? locationMessage
      : results.length ? results.length + (results.length === 1 ? ' embalse' : ' embalses') : empty;
    list.replaceChildren(...results.map(entry => {
      const item = document.createElement('li');
      const select = document.createElement('button');
      const name = document.createElement('strong');
      const detail = document.createElement('small');
      const favorite = document.createElement('button');
      select.type = favorite.type = 'button';
      select.className = 'catalog-entry';
      name.textContent = entry.name;
      const details = [entry.province, entry.basin].filter(Boolean);
      if (mode === 'near' && locationPoint) {
        details.push(new Intl.NumberFormat('es', {maximumFractionDigits: 1}).format(distance(entry) / 1000) + ' km');
      }
      detail.textContent = details.join(' · ');
      select.append(name, detail);
      if (entry.id === r?.id) select.setAttribute('aria-current', 'true');
      select.onclick = () => openEntry(entry);
      favorite.className = 'catalog-star';
      favorite.id = 'favorite-' + entry.id;
      const saved = favorites.has(entry.id);
      favorite.textContent = saved ? '★' : '☆';
      favorite.setAttribute('aria-label', 'Favorito: ' + entry.name);
      favorite.setAttribute('aria-pressed', String(saved));
      favorite.onclick = () => {
        if (saved) favorites.delete(entry.id);
        else favorites.add(entry.id);
        saveList('favorites', [...favorites]);
        render();
        ($(favorite.id) || query).focus({preventScroll: true});
      };
      item.append(select, favorite);
      return item;
    }));
  }

  query.addEventListener('input', render);
  query.addEventListener('keydown', event => {
    if (event.key === 'Enter' && results.length) {
      event.preventDefault();
      openEntry(results[0]);
    }
  });
  for (const [, select] of filters) select.onchange = () => { updateFilters(); render(); };
  for (const button of modeButtons) button.onclick = () => {
    mode = mode === button.dataset.catalogMode ? '' : button.dataset.catalogMode;
    const request = ++locationRequest;
    if (mode === 'near' && !locationPoint) {
      locationMessage = 'Buscando tu ubicación…';
      const failure = () => {
        if (request !== locationRequest) return;
        locationMessage = 'Ubicación no disponible. Puedes buscar por provincia o por nombre.';
        render();
      };
      if (navigator.geolocation) navigator.geolocation.getCurrentPosition(({coords}) => {
        if (request !== locationRequest) return;
        locationPoint = L.latLng(coords.latitude, coords.longitude);
        locationMessage = '';
        render();
      }, failure, {timeout: 10000, maximumAge: 60000});
      else failure();
    }
    render();
  };
  function updateSelection() {
    $('catalogSelection').textContent = entries.find(entry => entry.id === r?.id)?.name || 'Buscar embalse';
    $('openCatalog').setAttribute('aria-label', 'Buscar embalse · ' + $('catalogSelection').textContent);
  }
  document.addEventListener('reservoirchange', () => {
    recent = [r.id, ...recent.filter(id => id !== r.id)].slice(0, 10);
    saveList('recent', recent);
    updateSelection();
  });
  $('openCatalog').onclick = () => {
    updateFilters();
    render();
    dialog.showModal();
    if (matchMedia('(pointer: fine)').matches) query.focus({preventScroll: true});
  };
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right ||
        event.clientY < box.top || event.clientY > box.bottom) dialog.close();
  });
  updateSelection();

  let exploreMap;
  let markers;
  const pin = L.icon({iconUrl: 'assets/embalse-atlas.svg', iconSize: [36, 36], iconAnchor: [18, 30], popupAnchor: [0, -26]});
  const spain = L.latLngBounds([35.7, -9.8], [44, 4.5]).extend([27.5, -18.3]);
  function drawMarkers() {
    markers.clearLayers();
    const cells = new Map();
    for (const entry of entries) {
      const point = exploreMap.project(entry.point);
      const key = Math.floor(point.x / 48) + '/' + Math.floor(point.y / 48);
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(entry);
    }
    for (const group of cells.values()) {
      const bounds = L.latLngBounds(group.map(entry => entry.point));
      if (group.length > 1 && exploreMap.getZoom() < exploreMap.getMaxZoom()) {
        const icon = L.divIcon({className: 'catalog-cluster', html: String(group.length), iconSize: [36, 36]});
        L.marker(bounds.getCenter(), {icon, alt: group.length + ' embalses'})
          .on('click', () => exploreMap.fitBounds(bounds, {padding: [44, 44],
            maxZoom: Math.min(20, exploreMap.getZoom() + 3)}))
          .addTo(markers);
        continue;
      }
      const popup = document.createElement('div');
      for (const entry of group) {
        const button = document.createElement('button');
        button.textContent = entry.name;
        button.onclick = () => openEntry(entry);
        popup.append(button);
      }
      const name = group.map(entry => entry.name).join(', ');
      L.marker(bounds.getCenter(), {icon: pin, alt: name, title: name}).bindPopup(popup).addTo(markers);
    }
  }
  function fitSpain() {
    exploreMap.fitBounds(spain, {padding: [12, 12]});
  }
  function openExplore() {
    dialog.close();
    openPanel(null, false);
    document.body.classList.add('exploring');
    $('exploreSection').hidden = false;
    if (!exploreMap) {
      exploreMap = L.map('exploreMap', {minZoom: 3, maxZoom: 20});
      L.tileLayer(providers.topo.url, {attribution: providers.topo.credit, minNativeZoom: 5, maxNativeZoom: 20}).addTo(exploreMap);
      markers = L.layerGroup().addTo(exploreMap);
      exploreMap.on('zoomend', drawMarkers);
    }
    exploreMap.invalidateSize({pan: false});
    fitSpain();
    drawMarkers();
    $('exitExplore').focus({preventScroll: true});
  }
  function closeExplore() {
    if ($('exploreSection').hidden) return;
    $('exploreSection').hidden = true;
    document.body.classList.remove('exploring');
    atlasMap.invalidateSize({pan: false});
    $('openCatalog').focus({preventScroll: true});
  }
  $('exploreCatalog').onclick = openExplore;
  $('exitExplore').onclick = closeExplore;
})();
