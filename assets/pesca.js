(() => {
  const profiles = {
    bass: {name:'Black bass', hint:'Puntas junto a cambios de pendiente y reculas cercanas.', weights:[30,25,15,15,10]},
    lucio: {name:'Lucio', hint:'Bahías protegidas con transición hacia orillas más pronunciadas.', weights:[25,30,10,20,10]},
    barbo: {name:'Barbo', hint:'Tramos abiertos de pendiente suave cerca de un cambio de fondo.', weights:[15,20,10,20,15]},
    carpa: {name:'Carpa', hint:'Reculas de pendiente suave, especialmente si el nivel sube.', weights:[15,20,15,15,20]}
  };
  const layer = L.layerGroup().addTo(atlasMap);
  const toggle = $('fishZones');
  const info = $('fishZoneInfo');
  let species = 'bass';
  try {
    const saved = localStorage.getItem('atlasSpecies');
    if (Object.hasOwn(profiles, saved)) species = saved;
  } catch {}
  let active = false, revision = 0, cached;
  const clamp = value => Math.max(0, Math.min(1, value));
  const distance = (a,b) => Math.hypot(a.x-b.x, a.y-b.y);

  // Muestreo por longitud de arco. Los vértices del satélite tienen espaciado irregular.
  function sample(path, width, height, step) {
    const points = [];
    let remaining = 0;
    for (let j=1; j<path.length; j++) {
      const x = path[j-1][0]*width, y = path[j-1][1]*height;
      const dx = path[j][0]*width-x, dy = path[j][1]*height-y;
      const length = Math.hypot(dx,dy);
      if (!length) continue;
      while (remaining<length) {
        points.push({x:x+dx*remaining/length, y:y+dy*remaining/length});
        remaining += step;
      }
      remaining -= length;
    }
    return points;
  }

  function geometry(owner, percent) {
    const items = owner.items.filter(o => Number.isFinite(o.percent) && window.orderedShores?.[owner.id]?.[o.date]);
    const item = items.sort((a,b) => Math.abs(a.percent-percent)-Math.abs(b.percent-percent))[0];
    if (!item) throw new Error('Sin orilla');
    if (cached?.item===item) return cached;
    const bbox = item.contour.bbox || item.bbox;
    const bounds = boundsOf(bbox);
    const nw = L.CRS.EPSG3857.project(bounds.getNorthWest());
    const se = L.CRS.EPSG3857.project(bounds.getSouthEast());
    const scale = Math.cos(bounds.getCenter().lat*Math.PI/180);
    const width = (se.x-nw.x)*scale, height = (nw.y-se.y)*scale;
    const latlng = point => contourLatLng([point.x/width,point.y/height],bbox);
    const reference = items.filter(o => o.percent<item.percent && String(o.contour.bbox||o.bbox)===String(bbox))
      .sort((a,b) => Math.abs(item.percent-a.percent-15)-Math.abs(item.percent-b.percent-15))[0];
    // Índice de proximidad a una misma orilla inferior para todo el embalse.
    const key = (x,y) => x*100000+y;
    function indexShore(level) {
      const grid = new Map();
      if (!level) return grid;
      for (const path of shorePaths(owner,level,true)) {
        for (const p of sample(path,width,height,10)) {
          const cell = key(Math.floor(p.x/120),Math.floor(p.y/120));
          if (!grid.has(cell)) grid.set(cell,[]);
          grid.get(cell).push(p);
        }
      }
      return grid;
    }
    const grid=indexShore(reference);
    const lowest=items.filter(o=>o.percent<item.percent && String(o.contour.bbox||o.bbox)===String(bbox))
      .sort((a,b)=>a.percent-b.percent)[0];
    const lowGrid=lowest===reference ? grid : indexShore(lowest);
    function gap(point,normal,grid) {
      if (!grid.size) return null;
      let nearest = 360;
      const x = Math.floor(point.x/120), y = Math.floor(point.y/120);
      for (let i=x-3;i<=x+3;i++) for (let j=y-3;j<=y+3;j++) {
        for (const q of grid.get(key(i,j)) || []) {
          const d = distance(point,q);
          if (d<nearest && (q.x-point.x)*normal.x+(q.y-point.y)*normal.y>=d*.5) nearest=d;
        }
      }
      return nearest<360 ? nearest : null;
    }
    const paths = shorePaths(owner,item,true);
    const candidates = [];
    for (const path of paths) {
      const line = sample(path,width,height,30);
      if (line.length<20) continue;
      const closed = distance(line[0],line.at(-1))<65;
      const at = i => line[(i+line.length)%line.length];
      for (let i=0;i<line.length;i++) {
        if (!closed && (i<8 || i>=line.length-8)) continue;
        const p = line[i], a = at(i-3), b = at(i+3);
        const chord = distance(a,b);
        if (chord<32) continue;
        // En los contornos ordenados el agua queda a la derecha (Y hacia el sur).
        const normal = {x:(a.y-b.y)/chord, y:(b.x-a.x)/chord};
        const bend = n => ((2*p.x-at(i-n).x-at(i+n).x)*normal.x+
          (2*p.y-at(i-n).y-at(i+n).y)*normal.y)/(60*n);
        const shape = .6*bend(3)+.4*bend(7);
        const segment = Array.from({length:7},(_,k)=>at(i+k-3));
        candidates.push({p,segment,shape,gap:gap(p,normal,grid),lowGap:gap(p,normal,lowGrid),line,index:i});
      }
    }
    const gaps = candidates.map(c=>c.gap).filter(Number.isFinite).sort((a,b)=>a-b);
    const low = gaps[Math.floor(gaps.length*.15)], high = gaps[Math.floor(gaps.length*.85)];
    for (const c of candidates) {
      c.slope = c.gap===null || high-low<5 ? null : clamp((high-c.gap)/(high-low));
      c.p.slope = c.slope;
      c.p.shape = c.shape;
    }
    for (const c of candidates) {
      const nearby = [];
      for (let j=-6;j<=6;j++) {
        const q=c.line[(c.index+j+c.line.length)%c.line.length];
        if (distance(q,c.p)<=185 && Number.isFinite(q.slope)) nearby.push(q);
      }
      const slopes=nearby.map(q=>q.slope);
      c.transition=nearby.length>=5 ? clamp(Math.max(...slopes)-Math.min(...slopes)) : 0;
      c.shelter=nearby.some(q=>q.shape<-.22);
    }
    cached = {item,reference,lowest,candidates,paths,width,height,latlng};
    return cached;
  }

  function rank(geo,weather,change) {
    const stats = windStats(weather?.hourly,weather?.current?.time,12);
    const wind = stats?.mean>=2 && stats.persistence>=.55 ? stats : null;
    const month = new Date().getMonth();
    const cold = [10,11,0,1].includes(month);
    const warming = [2,3,4].includes(month);
    const temperatures = weather?.daily?.temperature_2m_max;
    const trend = temperatures?.[2]-temperatures?.[0];
    const season = cold ? .85 : warming ? .25 : .55;
    const target = clamp(season + (Number.isFinite(trend) ? Math.max(-.1,Math.min(.1,-trend/50)) : 0));
    const {width,height} = geo;
    const exposures = new Map();
    const cell = (x,y) => Math.floor(x/60)*100000+Math.floor(y/60);
    if (wind) {
      for (const e of windExposure(geo.paths,width,height,wind.angle)) {
        const k = cell((e.x+e.xx)/2,(e.y+e.yy)/2);
        const bin = exposures.get(k) || {sum:0,length:0};
        bin.sum+=e.score*e.length;
        bin.length+=e.length;
        exposures.set(k,bin);
      }
    }
    const profile = profiles[species];
    const winterBass = cold && species==='bass' && geo.lowest;
    const scored = geo.candidates.map(c=>{
      const point = clamp(c.shape*2.1), bay = clamp(-c.shape*2.1);
      const bin = exposures.get(cell(c.p.x,c.p.y));
      const exposure = bin ? clamp(bin.sum/bin.length/800) : null;
      const slope = c.slope;
      const shape = {
        bass:.65*point+.2*c.transition+.15*Number(c.shelter),
        lucio:.7*bay+.3*c.transition,
        barbo:.65*(1-Math.max(point,bay))+.35*c.transition,
        carpa:bay
      }[species];
      const preferred = {bass:.8,lucio:.52,barbo:.3,carpa:.1}[species];
      const seasonalTarget = clamp(preferred + (target-.5)*.55);
      const windTarget = {bass:.55,lucio:.1,barbo:.35,carpa:.45}[species];
      const factors = [shape,
        slope===null ? null : 1-Math.abs(slope-preferred),
        exposure===null ? null : 1-Math.abs(exposure-windTarget),
        slope===null ? null : 1-Math.abs(slope-seasonalTarget),
        slope===null || !Number.isFinite(change) || Math.abs(change)<.2 ? null : change>0 ? 1-slope : slope];
      let total=0, weight=0;
      factors.forEach((value,i)=>{
        if (value===null) return;
        const w = profile.weights[i]*(i===2 ? clamp(wind.mean/12)*wind.persistence : 1);
        total+=w*value;
        weight+=w;
      });
      if (winterBass) {
        const proximity=c.lowGap===null ? 0 : 1/(1+c.lowGap/75);
        total+=55*proximity;
        weight+=55;
      }
      const title = point>.35 ? 'Punta' : bay>.35 ? 'Recula' : 'Orilla abierta';
      const reasons = [];
      if (winterBass && c.lowGap!==null) {
        const metres=Math.max(10,Math.round(c.lowGap/10)*10);
        reasons.push('Orilla del '+geo.lowest.label+' % a ≈ '+metres+' m en horizontal');
      }
      if (slope!==null) reasons.push(slope>.68 ? 'Curvas próximas' : slope<.32 ? 'Pendiente suave' : 'Pendiente intermedia');
      if (c.transition>.65) reasons.push('Cambio de pendiente cercano');
      if (c.shelter && point>.35) reasons.push('Recula próxima');
      if (exposure!==null) reasons.push(exposure>.65 ? 'Orilla expuesta' : exposure<.2 ? 'Abrigo del viento' : 'Exposición moderada');
      if (change>=.2 && slope!==null && slope<.35) reasons.push('Nivel en ascenso');
      return {...c,title,reasons,score:total/weight};
    }).sort((a,b)=>b.score-a.score);
    const selected = [];
    for (const candidate of scored) {
      if (selected.every(other=>distance(other.p,candidate.p)>Math.max(350,Math.max(width,height)/9))) selected.push(candidate);
      if (selected.length===5) break;
    }
    return {selected,wind};
  }

  let stretches=[];
  // Leaflet conserva los gestos de desplazamiento y zoom en toda la superficie.
  atlasMap.on('click',event=>{
    if (!active || measuring()) return;
    let best=20, target;
    for (const stretch of stretches) {
      const points=stretch.line.map(p=>atlasMap.latLngToLayerPoint(p));
      for (let j=1;j<points.length;j++) {
        const d=L.LineUtil.pointToSegmentDistance(event.layerPoint,points[j-1],points[j]);
        if (d<best) {best=d;target=stretch;}
      }
    }
    if (target) target.open();
  });
  function clearZones() {
    for (const stretch of stretches) stretch.popup.remove();
    stretches=[];
    layer.clearLayers();
  }
  function draw(geo,selected) {
    clearZones();
    $('fishList').replaceChildren();
    selected.forEach((zone,index)=>{
      const pos = geo.latlng(zone.p);
      const line = zone.segment.map(geo.latlng);
      const color = index<2 ? '#ff6517' : '#8839ee';
      for (const [weight,opacity] of [[29,.12],[20,.22],[12,.42],[6,.94]]) {
        L.polyline(line,{weight,color,opacity,interactive:false,pane:'exposureArrows',smoothFactor:0}).addTo(layer);
      }
      const popup = document.createElement('div');
      popup.className='fish-popup';
      const heading = document.createElement('strong');
      heading.textContent=zone.title+' · '+profiles[species].name;
      const link = document.createElement('a');
      link.href='https://www.google.com/maps/search/?api=1&query='+pos.join(',');
      link.target='_blank';
      link.rel='noopener';
      link.textContent='Abrir en Google Maps ↗';
      popup.append(heading,zone.reasons.join(' · '),link);
      const card=L.popup({maxWidth:210,autoPanPaddingTopLeft:[12,85],autoPanPaddingBottomRight:[60,125]})
        .setLatLng(pos).setContent(popup);
      const open=()=>card.openOn(atlasMap);
      stretches.push({line,popup:card,open});
      const row = document.createElement('button');
      row.textContent=[(index+1)+' · '+zone.title,zone.reasons[0]].filter(Boolean).join(' — ');
      row.onclick=()=>{
        openPanel(null);
        atlasMap.panTo(pos,{animate:false});
        open();
      };
      $('fishList').append(row);
    });
  }

  function refresh() {
    const supported = fishingPilots.has(r.id);
    document.querySelector('.fish-explorer').hidden=!supported;
    for (const b of $('fishSpecies').children) b.setAttribute('aria-pressed',String(b.value===species));
    const winter=[10,11,0,1].includes(new Date().getMonth());
    $('fishHint').textContent=species==='bass' && winter ?
      'En invierno buscamos pendientes fuertes junto al agua que quedaba con el embalse al mínimo observado.' : profiles[species].hint;
    toggle.textContent=active ? 'Quitar zonas del mapa' : 'Mostrar zonas para explorar';
    toggle.setAttribute('aria-pressed',String(active));
    $('fishBar').hidden=!supported;
    $('fishStop').hidden=!active;
    $('fishEdit').textContent=active ? profiles[species].name+' · Cambiar especie ›' : '¿Dónde pescar? · '+profiles[species].name;
    $('fishEdit').disabled=false;
  }
  function stop() {
    revision++;
    clearZones();
    $('fishList').replaceChildren();
    info.textContent='';
    toggle.disabled=false;
    if (active) document.dispatchEvent(new CustomEvent('fishzoneschange',{detail:false}));
    active=false;
    refresh();
  }
  async function showZones(collapse) {
    const ticket=++revision, owner=r;
    info.textContent='Analizando la orilla…';
    toggle.disabled=true;
    $('fishEdit').disabled=true;
    $('fishEdit').textContent='Buscando zonas…';
    try {
      const history=await loadHistory();
      const rows=history[owner.id].rows;
      const [date,percent]=rows.at(-1);
      const weather=await Promise.race([getForecast(owner).catch(()=>null),new Promise(resolve=>setTimeout(resolve,1500,null))]);
      if (ticket!==revision) return;
      const geo=geometry(owner,percent);
      const {selected,wind}=rank(geo,weather,percent-rows.at(-2)?.[1]);
      if (!selected.length) throw new Error('Sin tramos');
      if (highlightedShore) setShore(null);
      active=true;
      document.dispatchEvent(new CustomEvent('fishzoneschange',{detail:true}));
      draw(geo,selected);
      info.textContent='Nivel del '+date.split('-').reverse().join('/')+' · Orilla aproximada '+geo.item.label+' % · '+
        (wind ? 'Viento de 12 h hacia el '+compassName(wind.angle) : 'Sin viento estable disponible');
      if (selected.some(zone=>zone.slope===null)) info.append(' · Pendiente sin estimar en algunos tramos');
      refresh();
      if (collapse && currentPanel==='fish') openPanel(null);
    } catch (error) {
      if (ticket!==revision) return;
      stop();
      info.textContent='Faltan datos para comparar las orillas.';
      openPanel('fish');
      console.warn('Zonas de pesca',error);
    } finally {
      if (ticket===revision) toggle.disabled=false;
    }
  }
  for (const b of $('fishSpecies').children) b.onclick=()=>{
    species=b.value;
    try {localStorage.setItem('atlasSpecies',species);} catch {}
    refresh();
    if (active) showZones(false);
  };
  toggle.onclick=()=>active ? stop() : showZones(true);
  $('fishEdit').onclick=()=>{
    if (active) openPanel('fish');
    else {
      if (currentPanel) openPanel(null);
      showZones(true);
    }
  };
  $('fishStop').onclick=stop;
  $('measure').addEventListener('click',stop);
  document.addEventListener('stopfishzones',stop);
  document.addEventListener('reservoirchange',()=>{cached=null;stop();});
  refresh();
})();
