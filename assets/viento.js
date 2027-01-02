// Las coordenadas de las orillas están en Web Mercator, con Y creciente hacia el sur.
// Al recorrer el contorno ordenado, el agua queda a la derecha, también en las islas.
function windExposure(paths, width, height, bearing) {
  const edges = [];
  for (const path of paths) {
    const points = path.map(([x,y]) => [x * width,y * height]);
    const first = points[0], last = points.at(-1);
    // Nunca cerrar artificialmente un brazo que sale de la imagen.
    if (Math.hypot(first[0]-last[0],first[1]-last[1]) < 100) points.push(first);
    for (let j=1;j<points.length;j++) {
      const [x,y]=points[j-1], [xx,yy]=points[j];
      const length=Math.hypot(xx-x,yy-y);
      if (length>0) edges.push({x,y,xx,yy,length,score:0,part:j===1});
    }
  }
  // En cada dirección se proyecta el contorno sobre dos ejes, paralelo y transversal.
  // El primer corte aguas arriba limita el recorrido libre, incluso detrás de una isla.
  for (const offset of [-15,0,15]) {
    const angle=(bearing+offset)*Math.PI/180;
    const dx=Math.sin(angle), dy=-Math.cos(angle);
    const bins=new Map();
    for (const e of edges) {
      e.u=e.x*dx+e.y*dy;
      e.v=e.y*dx-e.x*dy;
      e.du=(e.xx-e.x)*dx+(e.yy-e.y)*dy;
      e.dv=(e.yy-e.y)*dx-(e.xx-e.x)*dy;
      if (e.dv>=0) continue;
      for (let bin=Math.floor((e.v+e.dv)/25);bin<=Math.floor(e.v/25);bin++) {
        if (!bins.has(bin)) bins.set(bin,[]);
        bins.get(bin).push(e);
      }
    }
    for (const e of edges) {
      if (e.dv<=0) continue;
      const v=e.v+e.dv/2, u=e.u+e.du/2;
      let distance=Infinity;
      for (const other of bins.get(Math.floor(v/25)) || []) {
        const t=(v-other.v)/other.dv;
        if (t<0 || t>=1) continue;
        const gap=u-other.u-other.du*t;
        if (gap>0) distance=Math.min(distance,gap);
      }
      if (Number.isFinite(distance)) {
        e.score+=distance*(e.dv/e.length)*(offset===0 ? .5 : .25);
        if (offset===0 && distance>160) {
          e.arrow=[(e.x+e.xx)/2-dx*distance/2,(e.y+e.yy)/2-dy*distance/2];
        }
      }
    }
  }
  return edges;
}

const fishingPilots = new Set(DATA.filter(owner =>
  owner.items.some(item => Number.isFinite(item.percent) && window.orderedShores?.[owner.id]?.[item.date]))
  .map(owner => owner.id));
(() => {
  const holder=$('windMap'), button=$('windButton'), options=$('windOptions');
  const periods=[...$('windPeriods').children];
  const ramp=[[27,190,195],[245,216,85],[255,146,69],[249,73,100]];
  const stops=[0,220,500,1100];
  const colors=Array.from({length:25},(_,index)=>{
    const position=index/8, lower=Math.min(2,Math.floor(position));
    const amount=position-lower;
    return ramp[lower].map((channel,j)=>Math.round(channel+(ramp[lower+1][j]-channel)*amount)).join(',');
  });
  function colorBin(score) {
    const stop=stops.findIndex(value=>score<value);
    if (stop<0) return colors.length-1;
    return Math.round(8*(stop-1+(score-stops[stop-1])/(stops[stop]-stops[stop-1])));
  }
  const pane=atlasMap.createPane('exposure');
  Object.assign(pane.style,{zIndex:455,pointerEvents:'none'});
  const arrowPane=atlasMap.createPane('exposureArrows');
  Object.assign(arrowPane.style,{zIndex:455,pointerEvents:'none'});
  const layer=L.layerGroup().addTo(atlasMap);
  let forecast, hours=24, version=0, forecastVersion=0, manual=false, fishing=false;
  let automatic=true;
  try {automatic=localStorage.getItem('atlasWind')!=='off';} catch {}

  let drawGrid25;
  atlasMap.on('moveend',()=>drawGrid25?.());
  document.addEventListener('waterready25',()=>drawGrid25?.());
  function clearLayer() {
    drawGrid25=null;
    layer.clearLayers();
    button.dataset.windActive='false';
    if (window.windRaster) {
      window.windRaster=null;
      window.atlasVectors?.setWindRaster(null);
    }
    $('windKey').hidden=true;
  }

  function addWaterGlow(paths,width,height,bounds,groups) {
    // Los contornos abiertos se dibujan como líneas. Cerrarlos podría teñir tierra.
    const rings=paths.filter(path=>{
      const [x,y]=path[0], [xx,yy]=path.at(-1);
      return Math.hypot((xx-x)*width,(yy-y)*height)<100;
    });
    if (!rings.length) return;
    const canvas=document.createElement('canvas'), size=1000/Math.max(width,height);
    canvas.width=Math.ceil(width*size);
    canvas.height=Math.ceil(height*size);
    const ctx=canvas.getContext('2d');
    const pathOnCanvas=lines=>{
      ctx.beginPath();
      for (const line of lines) {
        ctx.moveTo(line[0][0]*canvas.width,line[0][1]*canvas.height);
        for (const [x,y] of line.slice(1)) ctx.lineTo(x*canvas.width,y*canvas.height);
      }
    };
    pathOnCanvas(rings);
    ctx.clip('evenodd');
    ctx.lineJoin='round';
    ctx.lineCap='round';
    // Pintar de ancho a estrecho concentra el color en la orilla.
    for (const [width,alpha] of [[22,.04],[15,.07],[9,.13],[4,.20]]) {
      ctx.lineWidth=width;
      groups.forEach((lines,index)=>{
        if (!lines.length) return;
        ctx.strokeStyle='rgba('+colors[index]+','+alpha+')';
        pathOnCanvas(lines);
        ctx.stroke();
      });
    }
    const url=canvas.toDataURL();
    window.windRaster={url,coordinates:[bounds.getNorthWest(),bounds.getNorthEast(),bounds.getSouthEast(),bounds.getSouthWest()]
      .map(point=>[point.lng,point.lat])};
    window.atlasVectors?.setWindRaster(window.windRaster);
    L.imageOverlay(url,bounds,{pane:'exposure',interactive:false,alt:''}).addTo(layer);
    pane.style.visibility=activeBackground==='topo' && window.atlasVectors?.ready ? 'hidden' : '';
    pane.style.zIndex=isHistorical(activeBackground) ? 440 : 365;
  }

  function paint(item,angle,showLegend,stats) {
    const bbox=item.contour.bbox || item.bbox;
    const bounds=boundsOf(bbox);
    const nw=L.CRS.EPSG3857.project(bounds.getNorthWest());
    const se=L.CRS.EPSG3857.project(bounds.getSouthEast());
    const factor=Math.cos(bounds.getCenter().lat*Math.PI/180);
    const width=(se.x-nw.x)*factor, height=(nw.y-se.y)*factor;
    const shores=shorePaths(r,item,true);
    const edges=windExposure(shores,width,height,angle);
    // Atenuar los cambios de orientación de uno o dos píxeles de la orilla.
    // Promediar 50 m hacia cada lado, sin saltar de un contorno a otro.
    for (const [j,edge] of edges.entries()) {
      let total=edge.length, sum=edge.score*total;
      for (const step of [-1,1]) {
        let remaining=50;
        for (let k=j+step;remaining>0 && edges[k];k+=step) {
          if (edges[Math.max(k,k-step)].part) break;
          const length=Math.min(remaining,edges[k].length);
          sum+=length*edges[k].score;
          total+=length;
          remaining-=length;
        }
      }
      edge.smoothed=sum/total;
    }
    const groups=colors.map(()=>[]);
    let previous=-1, line;
    for (const edge of edges) {
      const grade=colorBin(edge.smoothed);
      if (edge.part || grade!==previous) {
        line=[[edge.x/width,edge.y/height]];
        groups[grade].push(line);
      }
      line.push([edge.xx/width,edge.yy/height]);
      previous=grade;
    }
    if (groups.some(paths=>paths.length)) addWaterGlow(shores,width,height,bounds,groups);
    const mask=new Path2D(),ctx=document.createElement('canvas').getContext('2d');
    for(const ring of shores){
      const [x,y]=ring[0],[u,v]=ring.at(-1);
      if(Math.hypot((u-x)*width,(v-y)*height)>100)continue;
      mask.moveTo(x*4096,y*4096);
      for(const [a,b] of ring)mask.lineTo(a*4096,b*4096);
      mask.closePath();
    }
    const arrows=L.layerGroup().addTo(layer);
    drawGrid25=()=>{
      arrows.clearLayers();
      const p=atlasMap.latLngToContainerPoint(bounds.getNorthWest()),q=atlasMap.latLngToContainerPoint(bounds.getSouthEast());
      const size=atlasMap.getSize(),step=Math.max(42,Math.min(76,45+(atlasMap.getZoom()-11)*5,Math.sqrt(size.x*size.y/100)+23));
      const len=Math.min(32,13+stats.mean*.83),opacity=.45+.55*stats.persistence;
      const html='<svg width="36" height="36" style="opacity:'+opacity+';filter:drop-shadow(0 1px 2px #142130);transform:rotate('+angle+'deg)"><path d="M18 '+(18+len/2)+'V'+(18-len/2)+'l-4 5m4-5 4 5" fill="none" stroke="white" stroke-width="2.4" stroke-linecap="round"/></svg>';
      const icon=L.divIcon({className:'windGrid25',html,iconSize:[36,36]});
      ctx.canvas.width=size.x;ctx.canvas.height=size.y;
      ctx.setTransform((q.x-p.x)/4096,0,0,(q.y-p.y)/4096,p.x,p.y);
      const water=window.waterMask25?.(r,item);
      if(water){
        const area=boundsOf(water.box),nw=atlasMap.latLngToContainerPoint(area.getNorthWest()),se=atlasMap.latLngToContainerPoint(area.getSouthEast());
        ctx.resetTransform();ctx.drawImage(water.img,nw.x,nw.y,se.x-nw.x,se.y-nw.y);
      }else ctx.fill(mask,'evenodd');
      if(!size.x||!size.y)return;
      const pixels=ctx.getImageData(0,0,size.x,size.y).data,placed=[];
      for(let x=step/2;x<size.x;x+=step)for(let y=step/2;y<size.y;y+=step){
        let bx,by,best=Infinity;
        const radius=Math.ceil(step*.5);
        for(let u=Math.max(0,Math.floor(x)-radius);u<Math.min(size.x,x+radius);u+=2){
          for(let v=Math.max(0,Math.floor(y)-radius);v<Math.min(size.y,y+radius);v+=2){
            const score=(u-x)**2+(v-y)**2;
            if(score<best&&pixels[(v*size.x+u)*4+3]>170){bx=u;by=v;best=score}
          }
        }
        if(bx===undefined||placed.some(([u,v])=>(bx-u)**2+(by-v)**2<(step*.8)**2))continue;
        placed.push([bx,by]);
        L.marker(atlasMap.containerPointToLatLng([bx,by]),{pane:'exposureArrows',icon,interactive:false,keyboard:false}).addTo(arrows);
      }
    };
    drawGrid25();
    $('windKey').hidden=!showLegend;
    button.dataset.windActive=String(Boolean(window.windRaster || arrows.getLayers().length));
  }

  function renderButton(stats) {
    const open=!options.hidden;
    button.setAttribute('aria-expanded',String(open));
    const arrow=document.createElement('span');
    const stable=stats && stats.mean>=2 && stats.persistence>=.55;
    arrow.textContent=stable ? '↑' : '≈';
    if (stable) arrow.style.transform='rotate('+stats.angle+'deg)';
    const desc=stats ? (stable ? compassName(stats.angle) : stats.mean<2 ? 'Calma' : 'Variable')+
      ' · '+recentNumber.format(stats.mean)+' km/h · '+hours+' h' : 'Ver exposición';
    summaryCard(button,'Viento',arrow,desc,'Viento medio de las últimas '+hours+' horas. La flecha apunta hacia donde sopla.');
    return stable;
  }

  async function render() {
    const ticket=++version;
    clearLayer();
    holder.dataset.hours=hours;
    periods.forEach((b,j)=>b.setAttribute('aria-pressed',String([12,24,48][j]===hours)));
    const info=$('windInfo');
    info.textContent='Calculando…';
    const stats=windStats(forecast?.hourly,forecast?.current?.time,hours);
    const stable=renderButton(stats);
    if (fishing || (!manual && (!automatic || !fishingPilots.has(r.id)))) return;
    if (!stats) {info.textContent='Faltan datos de viento. Vuelve a abrir para reintentar.';return;}
    if (!stable) {info.textContent='Viento flojo o cambiante. Prueba otro intervalo.';return;}
    if (!window.orderedShores?.[r.id]) {info.textContent='Falta una orilla asociada al llenado.';return;}
    try {
      const history=(await loadHistory())[r.id];
      if (ticket!==version) return;
      const [date,percent]=history.rows.at(-1);
      const item=r.items.filter(o=>Number.isFinite(o.percent) && o.contour?.lines.length)
        .sort((a,b)=>Math.abs(a.percent-percent)-Math.abs(b.percent-percent))[0];
      if (!item || !Number.isFinite(percent)) throw new Error('Sin volumen');
      paint(item,stats.angle,manual,stats);
      info.textContent='Hacia el '+compassName(stats.angle)+' · constancia '+Math.round(100*stats.persistence)+' %';
      info.append(document.createElement('br'),'Orilla ≈ '+item.label+' % · '+date.split('-').reverse().join('/'));
    } catch {
      if (ticket===version) info.textContent='Orilla de referencia no disponible.';
    }
  }

  async function update() {
    const ticket=++forecastVersion;
    const owner=r;
    try {
      const data=await getForecast(owner);
      if (ticket===forecastVersion) {forecast=data;renderWeatherButton(data.daily);render();}
    } catch {
      if (ticket===forecastVersion) {forecast=null;render();}
    }
  }

  function close() {
    if (!manual && options.hidden) return;
    manual=false;
    options.hidden=true;
    render();
  }
  button.onclick=()=>{
    if (!options.hidden) {
      options.hidden=true;
      renderButton(windStats(forecast?.hourly,forecast?.current?.time,hours));
      return;
    }
    if (currentPanel) openPanel(null);
    if (highlightedShore) setShore(null);
    options.hidden=false;
    if (fishing) document.dispatchEvent(new Event('stopfishzones'));
    automatic=true;
    try {localStorage.removeItem('atlasWind');} catch {}
    manual=true;
    render();
    if (!forecast || Date.now()-forecastCache.get(r.id)?.started>=1800000) update();
  };
  periods.forEach((b,j)=>b.onclick=()=>{hours=[12,24,48][j];render();});
  $('windOff').onclick=()=>{
    automatic=false;
    try {localStorage.setItem('atlasWind','off');} catch {}
    close();
    button.focus();
  };
  $('windDetails').onclick=()=>{
    options.hidden=true;
    openPanel('recent');
    getForecast(r).then(()=>{
      if (currentPanel!=='recent') return;
      $('windSummary').querySelector('details')?.setAttribute('open','');
      $('windSummary').scrollIntoView({block:'start'});
    }).catch(()=>{});
  };
  $('fishWind').onclick=()=>button.click();
  document.addEventListener('closewind',close);
  document.addEventListener('reservoirchange',()=>{
    forecast=null;
    manual=false;
    options.hidden=true;
    render();
    update();
  });
  document.addEventListener('keydown',e=>{if(e.key==='Escape') close();});
  $('weatherToggle').addEventListener('click',()=>{options.hidden=true;renderButton(windStats(forecast?.hourly,forecast?.current?.time,hours));});
  $('measure').addEventListener('click',close);
  document.addEventListener('fishzoneschange',event=>{
    fishing=event.detail;
    if (fishing) {manual=false;options.hidden=true;}
    render();
  });
  document.addEventListener('visibilitychange',()=>{if (!document.hidden) update();});
  setInterval(()=>{if (!document.hidden) update();},30*60*1000);
  update();
})();
