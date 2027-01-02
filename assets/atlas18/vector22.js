// IGN/CNIG · Mapa Ciudadano del Sistema Cartográfico Nacional, estilo Topo.
// Leaflet controla los gestos. MapLibre dibuja en un panel sin eventos.
(() => {
  if (!window.maplibregl || !window.ignTopo || !r) return;
  const pane = atlasMap.createPane('ignVector');
  Object.assign(pane.style, {zIndex: 390, pointerEvents: 'none', visibility: 'hidden'});
  const container = L.DomUtil.create('div', '', pane);
  Object.assign(container.style, {position: 'absolute', overflow: 'hidden'});
  const style = window.ignTopo;
  const source = style.sources.mapaBaseXYZ;
  source.maxzoom = source.maxZoom;
  delete source.maxZoom;
  delete source.minZoom;
  const symbols = style.layers.filter(layer => layer.type === 'symbol');
  const terrain = style.layers.filter(layer => layer.type !== 'symbol');
  const roads = new Set(terrain.filter(layer => layer.type === 'line' &&
    /^(carr_|camino_|senda_lin|via_urbana_)/.test(layer.id)).map(layer => layer.id));
  // La ortofoto solo necesita vías y símbolos. Evitar la descarga inicial del relieve.
  if (activeBackground !== 'topo') {
    for (const layer of terrain) {
      if (roads.has(layer.id)) continue;
      layer.layout ||= {};
      layer.layout.visibility = 'none';
    }
  }
  for (const layer of symbols) {
    if (!layer.layout?.['text-field']) continue;
    layer.paint ||= {};
    layer.paint['text-halo-color'] ||= '#ffffff';
    layer.paint['text-halo-width'] ||= 1.6;
    if (layer.id === 'nom_lamagua_emb') {
      layer.paint['text-color'] = '#075373';
      layer.layout['text-size'] = 16;
    }
  }
  const lines = {id: 'orillas', type: 'line', source: 'orillas',
    layout: {'line-cap': 'round', 'line-join': 'round'},
    paint: {'line-color': ['get', 'color'], 'line-width': ['get', 'width'], 'line-opacity': ['get', 'opacity']}};
  const empty = {type: 'FeatureCollection', features: []};
  style.sources.orillas = {type: 'geojson', data: empty, tolerance: 0.05, maxzoom: 18};
  const lineHalo={...lines,id:'orillas-halo',paint:{
    'line-color':'#152238',
    'line-width':['+', ['get','width'], .8],
    'line-opacity':['*', ['get','opacity'], .32]
  }};
  // Mantener el orden del IGN e insertar las orillas entre el fondo y las
  // infraestructuras. Así se ven también los bordes de vías y presas.
  const firstInfrastructure = terrain.findIndex(layer => layer.id === 'aerodromo_pol');
  const shorePosition = firstInfrastructure < 0
    ? terrain.findIndex(layer => roads.has(layer.id)) : firstInfrastructure;
  const position = shorePosition < 0 ? terrain.length : shorePosition;
  style.layers = [...terrain.slice(0, position), lineHalo, lines, ...terrain.slice(position), ...symbols];
  // Los canales cartográficos pueden extenderse por el agua sin representar obras.
  const canal=style.layers.find(x=>x.id==='canal_nosub');
  if(canal){
    style.layers.splice(style.layers.indexOf(canal),1);
    style.layers.splice(style.layers.indexOf(lineHalo),0,canal);
  }
  let gl;
  let loaded = false;
  let failed = false;
  let mode;
  let frame;
  let timer;
  const geometries = new WeakMap();
  let coverage;
  let windRaster;
  function setWindRaster(raster) {
    windRaster = raster;
    if (!loaded || failed) return;
    const source = gl.getSource('wind-exposure');
    if (!raster) {
      if (source) gl.removeLayer('wind-exposure').removeSource('wind-exposure');
      return;
    }
    if (source) source.updateImage(raster);
    else {
      gl.addSource('wind-exposure', {type: 'image', ...raster});
      gl.addLayer({id:'wind-exposure', type:'raster', source:'wind-exposure',
        paint:{'raster-fade-duration':0}}, 'orillas-halo');
    }
    gl.setLayoutProperty('wind-exposure', 'visibility', activeBackground === 'topo' ? 'visible' : 'none');
  }
  let modelRaster;
  function setModelRaster(raster) {
    modelRaster = raster;
    if (!loaded || failed) return;
    const source = gl.getSource('model17');
    if (!raster) {
      if (source) gl.removeLayer('model17').removeSource('model17');
      return;
    }
    if (source) source.updateImage(raster);
    else {
      gl.addSource('model17', {type: 'image', ...raster});
      gl.addLayer({id:'model17', type:'raster', source:'model17',
        paint:{'raster-fade-duration':0}}, 'orillas-halo');
    }
    gl.setLayoutProperty('model17', 'visibility', activeBackground === 'topo' ? 'visible' : 'none');
  }
  let surface21;
  function redraw21(){
    const source=gl.getSource('fill21');
    if(!source||!loaded)return;
    source.play();
    gl.once('render',()=>{if(gl.getSource('fill21')===source)source.pause()});
  }
  function canvas21(canvas,coordinates){
    if(!loaded||failed)return;
    if(surface21===canvas&&canvas){redraw21();return}
    if(gl.getLayer('fill21'))gl.removeLayer('fill21');
    if(gl.getSource('fill21'))gl.removeSource('fill21');
    surface21=canvas;
    if(!canvas)return;
    gl.addSource('fill21',{type:'canvas',canvas,coordinates,animate:false});
    gl.addLayer({id:'fill21',type:'raster',source:'fill21',paint:{'raster-fade-duration':0}},'orillas-halo');
  }
  function resize() {
    const size = atlasMap.getSize();
    container.style.width = size.x + 'px';
    container.style.height = size.y + 'px';
    gl?.resize();
    sync();
  }
  function sync() {
    L.DomUtil.setPosition(container, atlasMap.containerPointToLayerPoint([0, 0]));
    const center = atlasMap.getCenter();
    gl?.jumpTo({center: [center.lng, center.lat], zoom: atlasMap.getZoom() - 1});
  }
  function fallback() {
    if (failed) return;
    failed = true;
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    atlasMap.off('move', sync).off('resize', resize);
    atlasMap.off('moveend', checkCoverage);
    pane.style.visibility = 'hidden';
    window.atlasVectors = null;window.paint17?.();
    updateLabels();
    gl?.remove();
    pane.remove();
  }
  function checkCoverage() {
    if (!coverage?.contains(atlasMap.getBounds())) refreshLines();
  }
  function refreshLines() {
    if (!loaded || failed || activeBackground !== 'topo') return;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      if (activeBackground !== 'topo' || failed) return;
      const features = [];
      coverage = atlasMap.getBounds().pad(0.75);
      for (const {group} of levelGroups) {
        if (!atlasMap.hasLayer(group)) continue;
        const segments = group.getLayers().filter(line => coverage.intersects(line.getBounds()));
        if (!segments.length) continue;
        const {color, weight, opacity} = segments[0].options;
        const coordinates = segments.flatMap(line => {
          if (!geometries.has(line)) {
            // Compartir el extremo entre tramos mantiene continuas las orillas largas.
            const points = line.getLatLngs().map(point => [point.lng, point.lat]);
            const chunks = [];
            for (let start = 0; start < points.length - 1; start += 2048) {
              chunks.push(points.slice(start, start + 2049));
            }
            geometries.set(line, chunks);
          }
          return geometries.get(line);
        });
        features.push({type: 'Feature', properties: {color, width: weight, opacity},
          geometry: {type: 'MultiLineString', coordinates}});
      }
      features.sort((a, b) => a.properties.width - b.properties.width);
      gl.getSource('orillas').setData({type: 'FeatureCollection', features});
    });
  }
  function visibility(layer, visible) {
    const value = visible ? 'visible' : 'none';
    if (gl.getLayoutProperty(layer.id, 'visibility') !== value) {
      gl.setLayoutProperty(layer.id, 'visibility', value);
    }
  }
  function update() {
    if (!loaded || failed) return;
    const topo = activeBackground === 'topo';
    const labels = $('labelsToggle').checked;
    const enabled = topo || (activeBackground === 'pnoa' && labels);
    pane.style.visibility = enabled ? 'visible' : 'hidden';
    const next = activeBackground + '/' + labels;
    if (mode === next) return;
    mode = next;
    for (const layer of terrain) visibility(layer, topo || (enabled && roads.has(layer.id)));
    for (const layer of symbols) visibility(layer, enabled && labels);
    visibility(lines, topo);
    visibility(lineHalo, topo);
    if (windRaster) gl.setLayoutProperty('wind-exposure', 'visibility', topo ? 'visible' : 'none');
    if (topo) refreshLines();
    else gl.getSource('orillas').setData(empty);
    if (enabled) sync();
  }
  try {
    resize();
    const center = atlasMap.getCenter();
    gl = new maplibregl.Map({
      container, style, center: [center.lng, center.lat], zoom: atlasMap.getZoom() - 1,
      attributionControl: false, interactive: false, trackResize: false, fadeDuration: 0,
      pixelRatio: Math.min(devicePixelRatio, 2)
    });
    gl.getCanvas().style.display = 'block';
    gl.getCanvas().addEventListener('webglcontextlost', fallback, {once: true});
    atlasMap.on('move', sync).on('resize', resize).on('moveend', checkCoverage);
    window.atlasVectors = {ready: false, update, refreshLines, setWindRaster,setModelRaster,canvas21,redraw21};
    timer = setTimeout(fallback, 15000);
    gl.on('error', event => {
      if (event.sourceId === 'mapaBaseXYZ' || !event.sourceId) {
        console.warn('IGN vectorial', event.error?.message);
        fallback();
      }
    });
    gl.once('load', () => {
      if (failed) return;
      clearTimeout(timer);
      loaded = true;
      if (window.windRaster) setWindRaster(window.windRaster);
      window.atlasVectors.ready = true;window.paint17?.();
      updateLabels();
    });
  } catch (error) {
    console.warn('Fondo clásico del IGN', error.message);
    fallback();
  }
})();
