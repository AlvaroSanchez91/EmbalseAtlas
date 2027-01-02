const panelNames = {layers: 'Capas', photo: 'Fotos por nivel', history: 'Histórico de llenado', recent: 'Tiempo', level: 'Nivel', fish: 'Pesca', method: 'Cómo se hace'};
const panelButtons = [...document.querySelectorAll('.tabs button')];
let currentPanel = null;
let historyRequest;
let historyRender = 0;

function openPanel(name, focus = true) {
  const previous = currentPanel;
  currentPanel = name;
  $('panel').dataset.view = name || '';
  if (name === 'recent' || previous === 'recent') renderWeatherPeek();
  if (previous === 'photo' && name !== 'photo') stopPlayback();
  for (const button of panelButtons) {
    const key = button.dataset.panel;
    button.setAttribute('aria-expanded', String(key === name));
  }
  for (const key of Object.keys(panelNames)) $(key + 'Section').hidden = key !== name;
  $('levelButton').setAttribute('aria-expanded',String(name === 'level'));
  if (name && name !== 'layers' && name !== 'recent') document.dispatchEvent(new Event('closewind'));
  $('panel').hidden = !name;
  $('panelBody').scrollTop = 0;
  if (name) {
    $('panelTitle').textContent = panelNames[name];
    if (name === 'history') renderHistory();
    if (name === 'recent') renderRecent();
    if (name === 'level') renderLevel();
    if (name === 'fish') renderForage(r);
    if (name === 'method') loadMethod();
  }
  if (!focus) return;
  if (name) $('closePanel').focus({preventScroll: true});
  else (previous === 'level' ? $('levelButton') : previous === 'recent' ? $('weatherToggle') :
    panelButtons.find(button => button.dataset.panel === previous))?.focus({preventScroll: true});
}

for (const button of panelButtons) {
  button.onclick = () => openPanel(currentPanel === button.dataset.panel ? null : button.dataset.panel);
}
$('closePanel').onclick = () => openPanel(null);
$('levelButton').onclick = () => openPanel(currentPanel === 'level' ? null : 'level');
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && currentPanel) openPanel(null);
});
$('photoOnMap').onclick = () => {
  $('background').value = 'selected';
  back();
  openPanel(null);
};
document.addEventListener('reservoirchange', () => {
  if (currentPanel === 'history') renderHistory();
  if (currentPanel === 'recent') renderRecent();
  if (currentPanel === 'level') renderLevel();
  if (currentPanel === 'fish') renderForage(r);
});

function loadMethod() {
  for (const image of document.querySelectorAll('#comparison img[data-src]')) {
    image.src = image.dataset.src;
    delete image.dataset.src;
  }
  if (!$('methodResult').hasAttribute('src')) $('methodResult').src = 'assets/metodo/montoro-orillas.webp';
}
$('compareRange').oninput = event => $('comparison').style.setProperty('--reveal', event.target.value + '%');

function loadHistory() {
  if (!historyRequest) {
    historyRequest = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'assets/historicos.js';
      script.onload = async () => {
        const base=window.ATLAS_HISTORY||{};
        try{
          if(location.hostname==='alvarosanchez91.github.io'){
            const res=await fetch('https://raw.githubusercontent.com/AlvaroSanchez91/EmbalseAtlas/main/assets/historicos.js',{signal:AbortSignal.timeout(3500)});
            if(!res.ok)throw Error();
            const updates=JSON.parse((await res.text()).split('=').slice(1).join('=').trim().replace(/;$/,''));
            for(const id of Object.keys(base)){
              const data=updates[id],rows=data?.rows,old=base[id].rows;
              if(Array.isArray(rows)&&rows.length>old.length&&rows[old.length-1]?.[0]===old.at(-1)[0]&&rows.slice(old.length).every(([d,v],j)=>d>rows[old.length+j-1][0]&&Number.isFinite(v))){
                old.push(...rows.slice(old.length));
                base[id].latestVolume=data.latestVolume;
              }
            }
          }
        }catch{}
        resolve(base);
      };
      script.onerror = () => {
        script.remove();
        historyRequest = null;
        reject(new Error('Histórico no disponible'));
      };
      document.head.append(script);
    });
  }
  return historyRequest;
}

function addPhotoButtons(entries) {
  const destination = $('historyPhotos');
  if (!entries.length) return;
  const heading = document.createElement('h3');
  heading.textContent = 'Fotos de la serie';
  heading.style.flexBasis = '100%';
  destination.append(heading);
  for (const {item, index} of entries) {
    const button = document.createElement('button');
    button.textContent = observed(r) ? item.date : item.label + ' % · ' + item.date;
    button.onclick = () => { show(index); openPanel('photo'); };
    destination.append(button);
  }
}

const chartElement = (tag, attributes = {}) => {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  return node;
};
const shortDate = new Intl.DateTimeFormat('es', {dateStyle: 'medium', timeZone: 'UTC'});
const percentFormat = new Intl.NumberFormat('es', {maximumFractionDigits: 1});
const timeOf = date => Date.parse(date + 'T00:00:00Z');

function drawHistory(rows, photos) {
  const graph = chartElement('svg', {viewBox: '0 0 480 235', role: 'img', 'aria-label': 'Porcentaje semanal de llenado. Usa el control bajo la gráfica para consultar cada fecha.'});
  const left = 43, right = 455, top = 14, bottom = 202;
  const first = timeOf(rows[0][0]), last = timeOf(rows.at(-1)[0]);
  const highest = Math.max(100, Math.ceil(Math.max(...rows.map(row => row[1])) / 25) * 25);
  const x = time => left + (time - first) / (last - first || 1) * (right - left);
  const y = percent => bottom - percent / highest * (bottom - top);
  const label = (value, xPos, yPos, align) => {
    const text = chartElement('text', {x: xPos, y: yPos, 'text-anchor': align, fill: '#4f5c70', 'font-size': 12});
    text.textContent = value;
    graph.append(text);
  };
  for (let percent = 0; percent <= highest; percent += highest / 4) {
    graph.append(chartElement('line', {x1: left, x2: right, y1: y(percent), y2: y(percent), stroke: '#d8e0e8'}));
    label(percentFormat.format(percent) + '%', left - 6, y(percent) + 4, 'end');
  }
  const path = rows.map(([date, value], index) => (index ? 'L' : 'M') + x(timeOf(date)).toFixed(2) + ',' + y(value).toFixed(2)).join(' ');
  graph.append(chartElement('path', {d: path, fill: 'none', stroke: '#22708f', 'stroke-width': 2}));
  label(shortDate.format(first), left, 222, 'start');
  if (last !== first) label(shortDate.format(last), right, 222, 'end');
  const pointsByDate = new Map(rows);
  for (const {item, index} of photos) {
    if (!pointsByDate.has(item.hydroDate)) continue;
    const marker = chartElement('circle', {cx: x(timeOf(item.hydroDate)), cy: y(pointsByDate.get(item.hydroDate)), r: 4, fill: '#ba5620', stroke: 'white'});
    const title = chartElement('title');
    title.textContent = 'Foto del ' + shortDate.format(timeOf(item.date));
    marker.append(title);
    marker.style.cursor = 'pointer';
    marker.addEventListener('click', event => {
      event.stopPropagation();
      show(index);
      openPanel('photo');
    });
    graph.append(marker);
  }
  const cursor = chartElement('circle', {r: 5, fill: '#293346', stroke: 'white', 'stroke-width': 2});
  graph.append(cursor);
  const slider = document.createElement('input');
  slider.type = 'range'; slider.min = '0'; slider.max = String(rows.length - 1); slider.value = slider.max;
  slider.setAttribute('aria-label', 'Fecha del registro semanal');
  const selectRow = index => {
    const [date, value] = rows[index];
    cursor.setAttribute('cx', x(timeOf(date)));
    cursor.setAttribute('cy', y(value));
    const caption = shortDate.format(timeOf(date)) + ' · ' + percentFormat.format(value) + ' %';
    $('historyValue').textContent = caption;
    slider.setAttribute('aria-valuetext', caption);
  };
  slider.oninput = () => selectRow(Number(slider.value));
  graph.addEventListener('click', event => {
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(graph.getScreenCTM().inverse());
    const time = first + (point.x - left) / (right - left) * (last - first);
    const index = rows.reduce((best, row, n) => Math.abs(timeOf(row[0]) - time) < Math.abs(timeOf(rows[best][0]) - time) ? n : best, 0);
    slider.value = index;
    selectRow(index);
  });
  $('historyChart').append(graph, slider);
  selectRow(rows.length - 1);
}

async function renderHistory() {
  const render = ++historyRender;
  const reservoir = r;
  const photos = reservoir.items.map((item, index) => ({item, index}));
  $('historyChart').replaceChildren();
  $('historyPhotos').replaceChildren();
  $('historyValue').textContent = '';
  $('historyControls').hidden = true;
  if (observed(reservoir)) {
    $('historySummary').textContent = reservoir.hydroNote || 'Observaciones por fecha sin serie de volumen confirmada.';
    addPhotoButtons(photos);
    return;
  }
  const range = $('historyRange').value;
  $('historySummary').textContent = 'Cargando registros semanales…';
  try {
    const histories = await loadHistory();
    if (render !== historyRender || currentPanel !== 'history') return;
    const history = histories[reservoir.id];
    if (!history?.rows.length) throw new Error('Sin registros');
    const lastDate = new Date(timeOf(history.rows.at(-1)[0]));
    const cutoff = new Date(lastDate);
    if (range !== 'all') cutoff.setUTCFullYear(cutoff.getUTCFullYear() - Number(range));
    const rows = range === 'all' ? history.rows : history.rows.filter(row => timeOf(row[0]) >= cutoff);
    const visiblePhotos = photos.filter(({item}) => timeOf(item.hydroDate) >= timeOf(rows[0][0]) && timeOf(item.hydroDate) <= lastDate);
    $('historyControls').hidden = false;
    $('historySummary').textContent = 'Registros semanales MITECO hasta el ' + shortDate.format(lastDate) + '. Los puntos naranjas indican fechas con foto asociada.' + (history.note ? ' ' + history.note : '');
    drawHistory(rows, visiblePhotos);
    addPhotoButtons(visiblePhotos);
  } catch {
    if (render !== historyRender || currentPanel !== 'history') return;
    $('historySummary').textContent = 'No se ha podido cargar el histórico semanal. Puedes consultar las fotografías disponibles.';
    addPhotoButtons(photos);
  }
}
$('historyRange').onchange = renderHistory;

const recentNumber = new Intl.NumberFormat('es-ES', {maximumFractionDigits: 1});
const forecastDay = new Intl.DateTimeFormat('es-ES', {weekday: 'short', day: 'numeric', timeZone: 'UTC'});
const forecastCache = new Map();
const weatherPastDays = 2;
let recentRender = 0;

function setShore(item) {
  if (item) document.dispatchEvent(new Event('closewind'));
  highlightedShore = item?.date ?? null;
  $('shoreBadge').hidden = !item;
  if (item) $('shoreBadge').textContent = 'Orilla aprox. · ' + item.label + ' %  ×';
  $('highlightShore').textContent = item ? 'Quitar resaltado' : 'Ver orilla aproximada';
  refreshContours();
}
$('shoreBadge').onclick = () => setShore(null);

async function loadRecentWater(reservoir, active) {
  if (observed(reservoir)) {
    $('recentLevel').textContent = 'Sin serie de volumen confirmada.';
    return;
  }
  try {
    const history = (await loadHistory())[reservoir.id];
    if (!active()) return;
    if (!history?.rows.length) throw new Error('Sin registros');
    const [date, percent] = history.rows.at(-1);
    const value = document.createElement('strong');
    value.textContent = recentNumber.format(percent) + ' %';
    const volume = Number.isFinite(history.latestVolume) ? ' · ' + recentNumber.format(history.latestVolume) + ' hm³' : '';
    const previous = history.rows.at(-2);
    const weekly = previous && Math.round((timeOf(date) - timeOf(previous[0])) / 86400000) === 7;
    const change = weekly ? Math.round((percent - previous[1]) * 10) / 10 : null;
    const trend = change === null ? '' : ' · ' + (change > 0 ? '+' : '') + recentNumber.format(change) + ' puntos en 7 días';
    $('recentLevel').replaceChildren(value, volume + trend);
    $('recentSource').textContent = 'MITECO · ' + date.split('-').reverse().join('/') + (history.note ? ' · ' + history.note : '');
    const closest = reservoir.items.filter(item => item.contour?.lines.length && Number.isFinite(item.percent))
      .reduce((best, item) => !best || Math.abs(item.percent - percent) < Math.abs(best.percent - percent) ? item : best, null);
    if (closest) {
      const button = $('highlightShore');
      button.hidden = false;
      button.textContent = highlightedShore ? 'Quitar resaltado' : 'Ver orilla aproximada · ' + closest.label + ' %';
      button.onclick = () => {
        setShore(highlightedShore ? null : closest);
        openPanel(null);
      };
    }
  } catch {
    if (active()) $('recentLevel').textContent = 'Registro de llenado no disponible.';
  }
}

function getForecast(reservoir) {
  const cached = forecastCache.get(reservoir.id);
  if (cached && Date.now() - cached.started < 30 * 60 * 1000) return cached.request;
  const [lat, lon] = reservoir.catalog?.point || [];
  const center = boundsOf(reservoir.items[0].bbox).getCenter();
  const params = new URLSearchParams({
    latitude: lat ?? center.lat, longitude: lon ?? center.lng, timezone: 'auto', forecast_days: '4', past_days: weatherPastDays,
    current: 'wind_speed_10m,wind_direction_10m',
    hourly: 'weather_code,is_day,temperature_2m,precipitation_probability,precipitation,sunshine_duration,wind_speed_10m,wind_direction_10m',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,wind_speed_10m_max,wind_gusts_10m_max,wind_direction_10m_dominant'
  });
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  const request = fetch('https://api.open-meteo.com/v1/forecast?' + params, {signal: controller.signal})
    .then(response => {
      if (!response.ok) throw new Error('Previsión no disponible');
      return response.json();
    }).then(data => {
      if (data.daily?.time?.length <= weatherPastDays || !data.daily?.time) throw new Error('Previsión vacía');
      return data;
    }).catch(error => {
      if (forecastCache.get(reservoir.id)?.request === request) forecastCache.delete(reservoir.id);
      throw error;
    }).finally(() => clearTimeout(timeout));
  forecastCache.set(reservoir.id, {started: Date.now(), request});
  return request;
}

function weatherSymbol(code) {
  if (code === 0) return ['☀️', 'Despejado'];
  if (code === 1 || code === 2) return ['🌤️', 'Parcialmente nuboso'];
  if (code === 3) return ['☁️', 'Cubierto'];
  if (code === 45 || code === 48) return ['🌫️', 'Niebla'];
  if ([71, 73, 75, 77, 85, 86].includes(code)) return ['🌨️', 'Nieve'];
  if (code >= 95) return ['⛈️', 'Tormenta'];
  if (code >= 51 && code <= 82) return ['🌧️', 'Lluvia'];
  return ['—', 'Estado del cielo sin datos'];
}

function moonPhase(date) {
  // Luna nueva de referencia publicada por NASA y duración media del mes sinódico.
  const epoch = Date.UTC(2000, 0, 6, 18, 14);
  const cycles = (timeOf(date) + 43200000 - epoch) / (86400000 * 29.530588);
  const phase = Math.round((cycles - Math.floor(cycles)) * 8) % 8;
  return [
    ['🌑', 'Luna nueva'], ['🌒', 'Luna creciente'], ['🌓', 'Cuarto creciente'],
    ['🌔', 'Gibosa creciente'], ['🌕', 'Luna llena'], ['🌖', 'Gibosa menguante'],
    ['🌗', 'Cuarto menguante'], ['🌘', 'Luna menguante']
  ][phase];
}

function weatherMeasure(daily, index, key, unit) {
  const value = daily[key]?.[index];
  return Number.isFinite(value) ? recentNumber.format(value) + unit : '—';
}

function weatherIcon(code, daylight = true) {
  const [symbol, description] = !daylight && code <= 2 && Number.isFinite(code)
    ? ['🌙', code === 0 ? 'Noche despejada' : 'Noche con algunas nubes']
    : weatherSymbol(code);
  const icon = document.createElement('span');
  icon.className = 'weather-symbol';
  icon.setAttribute('role', 'img');
  icon.setAttribute('aria-label', description);
  icon.title = description;
  icon.textContent = symbol;
  return icon;
}

const compassName = angle => ['N','NE','E','SE','S','SO','O','NO'][Math.round(angle/45)%8];
function windStats(hourly,now,hours) {
  if (!now || !hourly?.time) return null;
  const end = hourly.time.findIndex(t => t >= now.slice(0,13)+':00');
  if (end < hours) return null;
  let east=0, north=0, sum=0, totalWeight=0;
  for (let j=end-hours;j<end;j++) {
    const speed=hourly.wind_speed_10m?.[j], from=hourly.wind_direction_10m?.[j];
    if (!Number.isFinite(speed) || speed<0 || (speed && !Number.isFinite(from))) return null;
    if (!speed) continue;
    const a=from*Math.PI/180;
    const age = end - j;
    const recency = age<=3 ? 1 : age<=6 ? .8 : age<=12 ? .6 : age<=24 ? .3 : .1;
    const weight = speed * speed * recency;
    east-=weight*Math.sin(a); north-=weight*Math.cos(a);
    totalWeight+=weight;
    sum+=speed;
  }
  const mean=sum/hours, persistence=totalWeight ? Math.hypot(east,north)/totalWeight : 0;
  const angle=(Math.atan2(east,north)*180/Math.PI+360)%360;
  return {mean,persistence,angle};
}
function renderWind(hourly,now) {
  const box=$('windSummary');
  const draw=hours=>{
    box.dataset.hours=hours;
    const stats=windStats(hourly,now,hours);
    box.replaceChildren();
    const head=document.createElement('header');
    head.innerHTML='<strong>Viento reciente</strong>';
    for (const n of [12,24,48]) {
      const b=document.createElement('button');
      b.type='button'; b.textContent=n+' h'; b.setAttribute('aria-pressed',String(n===hours));
      b.onclick=()=>{draw(n);box.querySelector('[aria-pressed=true]').focus({preventScroll:true});};
      head.append(b);
    }
    box.append(head);
    if (!stats) { box.append('Faltan datos horarios para este intervalo.'); return; }
    const {mean,persistence,angle}=stats;
    const calm=mean<2, variable=persistence<.55;
    const toward=compassName(angle);
    const row=document.createElement('div');
    row.className='wind-row';
    const rose=document.createElement('span');
    rose.className='wind-rose';rose.setAttribute('aria-hidden','true');
    rose.textContent=calm || variable ? '·' : '↑';
    if (!calm && !variable) rose.style.transform='rotate('+angle+'deg)';
    const info=document.createElement('div'), title=document.createElement('strong');
    title.textContent=calm ? 'Viento muy flojo' : variable ? 'Dirección variable' :
      'Del '+compassName((angle+180)%360)+' hacia el '+toward;
    info.append(title,document.createElement('br'),mean.toLocaleString('es-ES',{maximumFractionDigits:1})+
      ' km/h de media'+(calm || variable ? '' : ' · '+(persistence>=.8?'rumbo estable':'rumbo moderadamente estable')));
    row.append(rose,info);
    const tip=document.createElement('p');
    tip.textContent=calm || variable ? 'El viento da pocas pistas para elegir orilla.' :
      'Prueba a comparar una orilla expuesta hacia la que sopla el viento ('+toward+') con una recula resguardada. Busca actividad en superficie.';
    const more=document.createElement('details');
    more.innerHTML='<summary>Cómo leer la flecha</summary>Indica hacia dónde sopla el viento a 10 m. Usamos las horas completas anteriores y ponderamos el rumbo por la velocidad al cuadrado y la antigüedad. La velocidad mostrada es la media simple. La constancia mide cuánto coinciden los rumbos ponderados. La exposición combina el recorrido sobre el agua y la orientación de la orilla más cercana al llenado registrado. Se calcula en el rumbo medio y a 15° a ambos lados. El degradado representa una estimación relativa de la exposición. Si cambia mucho, ocultamos la flecha. El viento puede concentrar plancton en superficie, pero las corrientes y el relieve local influyen. Es una estimación del modelo en un punto del embalse. <a target="_blank" rel="noopener" href="https://doi.org/10.1002/lno.12158">Estudio sobre viento y plancton</a>';
    box.append(row,tip,more);
  };
  draw(Number($('windMap').dataset.hours || 24));
}

const foodRecords = {
  'cijara':['Alburno','Turismo La Siberia','https://turismolasiberia.juntaex.es/embalse-del-cijara'],
  'orellana':['Cangrejo rojo','Turismo La Siberia','https://turismolasiberia.juntaex.es/embalse-de-orellana'],
  'gasset':['Alburno','Hay Pesca · 2017','https://haypesca.blogspot.com/2017/01/embalse-de-gasset-ciudad-real.html'],
  'mequinenza-v2':['Alburno','Guía Repsol','https://www.guiarepsol.com/es/viajar/vamos-de-excursion/ribera-mana-mar-de-aragon/'],
  'penarroya':['Alburno','Sedal','https://sedal.app/pesca/embalse-de-penarroya-ciudad-real']
};
function renderForage(owner) {
  const region=$('forageInfo'), record=foodRecords[owner.id];
  region.textContent='Todavía no tenemos referencias locales suficientes sobre las presas de este embalse.';
  if (!record) return;
  const [species,source,url]=record;
  const fish=species==='Alburno';
  const local=document.createElement('a'), habitat=document.createElement('a');
  local.href=url; local.textContent=source;
  habitat.href=fish ? 'https://conocimientoabierto.carm.es/jspui/bitstream/20.500.11914/2285/1/Manual%20de%20especies%20Exoticas.pdf#page=52' :
    'https://www.miteco.gob.es/content/dam/miteco/es/biodiversidad/temas/conservacion-de-especies/procambarus_clarkii_2013_tcm30-69907.pdf';
  habitat.textContent='Hábitat';
  for (const a of [local,habitat]) {a.target='_blank'; a.rel='noopener';}
  region.textContent=species+' · '+(fish ? 'Suele formar bancos cerca de la superficie. Fíjate en destellos y pequeñas ondas agrupadas.' :
    'Suele refugiarse en fondos blandos donde puede excavar galerías. Busca indicios en los márgenes de barro.');
  region.append(document.createElement('p'),'Es una presa posible citada en la zona. Se desconoce su abundancia y ubicación actual.',document.createElement('br'),local,' · ',habitat);
}

async function loadRecentWeather(reservoir, active) {
  try {
    const {daily, hourly, current} = await getForecast(reservoir);
    if (!active()) return;
    renderWind(hourly,current?.time);
    const cards = daily.time.map((date, index) => {
      const card = document.createElement('div');
      card.className = 'weather-day';
      const day = document.createElement('strong');
      day.textContent = (index === weatherPastDays ? 'Hoy · ' : '') + forecastDay.format(new Date(timeOf(date)));
      const measure = (key, unit) => weatherMeasure(daily, index, key, unit);
      const degrees = daily.wind_direction_10m_dominant?.[index];
      const compass = Number.isFinite(degrees) ? ' · del ' + compassName(degrees) : '';
      card.append(day, weatherIcon(daily.weather_code?.[index]));
      for (const label of [
        measure('temperature_2m_max', '°') + ' / ' + measure('temperature_2m_min', '°'),
        (index < weatherPastDays ? 'Lluvia ' : 'Lluvia ' + measure('precipitation_probability_max', ' %') + ' · ') + measure('precipitation_sum', ' mm'),
        'Máx. ' + measure('wind_speed_10m_max', ' km/h') + compass,
        'Rachas ' + measure('wind_gusts_10m_max', ' km/h')
      ]) {
        const detail = document.createElement('span');
        detail.textContent = label;
        card.append(detail);
      }
      const moon = document.createElement('span');
      moon.className = 'moon-phase';
      moon.textContent = moonPhase(date).join(' ');
      card.append(moon);
      return card;
    });
    $('recentWeather').replaceChildren(
      ...(hourly?.time?.length ? [hourlyWeatherSection(daily, hourly)] : []),
      weatherSection('Días pasados', cards.slice(0, weatherPastDays), 'weather-past'),
      weatherSection('Previsión', cards.slice(weatherPastDays), 'weather-future')
    );
  } catch {
    if (active()) $('recentWeather').textContent = 'No se ha podido cargar la previsión. Vuelve a abrir el panel para reintentar.';
  }
}

function hourlyWeatherCard(hourly, index, mode) {
  const stamp = hourly.time[index];
  const card = document.createElement('span');
  card.className = 'weather-hour';
  const time = document.createElement('strong');
  time.textContent = stamp.slice(11, 16);
  if (mode === 'peek') {
    time.textContent = stamp.slice(11, 13) + ' h';
    time.setAttribute('aria-label', stamp.slice(11, 16));
  }
  time.title = forecastDay.format(new Date(timeOf(stamp.slice(0, 10))));
  const temperature = weatherMeasure(hourly, index, 'temperature_2m', '°');
  const chance = weatherMeasure(hourly, index, 'precipitation_probability', ' %');
  const temperatureLabel = document.createElement('span');
  temperatureLabel.className = 'weather-hour-temp';
  temperatureLabel.textContent = temperature;
  card.append(time, weatherIcon(hourly.weather_code?.[index], hourly.is_day?.[index] !== 0), temperatureLabel);
  const rain = document.createElement('span');
  rain.className = 'weather-hour-rain';
  if (mode !== 'past') {
    const droplet = document.createElement('span');
    droplet.className = 'weather-droplet';
    droplet.setAttribute('aria-hidden', 'true');
    droplet.textContent = '💧 ';
    rain.append(droplet, chance);
    rain.title = 'Probabilidad de precipitación';
    card.append(rain);
  }
  if (mode !== 'peek') {
    const amount = weatherMeasure(hourly, index, 'precipitation', ' mm');
    const sunlight = hourly.sunshine_duration?.[index];
    const detail = document.createElement('span');
    detail.textContent = (mode === 'past' ? '💧 ' : '') + amount;
    detail.title = 'Precipitación acumulada en la hora anterior';
    const sun = document.createElement('span');
    sun.textContent = Number.isFinite(sunlight) ? '☀ ' + Math.round(sunlight / 60) + ' min' : '☀ —';
    sun.title = 'Minutos de sol en la hora anterior';
    card.append(detail, sun);
    const from=hourly.wind_direction_10m?.[index];
    if (Number.isFinite(from) && Number.isFinite(hourly.wind_speed_10m?.[index])) {
      const wind=document.createElement('span');
      wind.textContent=weatherMeasure(hourly,index,'wind_speed_10m',' km/h')+' → '+compassName((from+180)%360);
      wind.title='Velocidad y destino del viento';
      card.append(wind);
    }
  }
  return card;
}

function hourlyWeatherSection(daily, hourly) {
  const section = document.createElement('section');
  section.className = 'hourly-weather';
  const label = document.createElement('label');
  label.htmlFor = 'hourlyDate';
  label.textContent = 'Tiempo por horas';
  const picker = document.createElement('select');
  picker.id = 'hourlyDate';
  const grid = document.createElement('div');
  grid.className = 'hourly-grid';
  grid.tabIndex = 0;
  grid.setAttribute('role', 'group');
  grid.setAttribute('aria-label', 'Tiempo por horas, desliza para ver más');
  daily.time.forEach((date, index) => {
    const day = forecastDay.format(new Date(timeOf(date)));
    const prefix = index < weatherPastDays ? 'Pasado · ' : index === weatherPastDays ? 'Hoy · ' : '';
    picker.add(new Option(prefix + day, date));
  });
  picker.selectedIndex = weatherPastDays;
  const render = () => {
    const past = picker.selectedIndex < weatherPastDays;
    section.classList.toggle('weather-past', past);
    const hours = hourly.time.flatMap((stamp, index) => stamp.startsWith(picker.value + 'T')
      ? [hourlyWeatherCard(hourly, index, past ? 'past' : 'detail')] : []);
    grid.replaceChildren(...(hours.length ? hours : ['Sin datos para esta fecha.']));
    grid.scrollLeft = 0;
  };
  picker.onchange = render;
  render();
  const hint = document.createElement('p');
  hint.className = 'muted';
  hint.textContent = 'Desliza para ver todas las horas. 💧 Precipitación · ☀ Minutos de sol';
  section.append(label, picker, grid, hint);
  return section;
}

function weatherSection(label, cards, className) {
  const section = document.createElement('section');
  section.className = className;
  const heading = document.createElement('h4');
  heading.textContent = label;
  const days = document.createElement('div');
  days.className = 'weather-days';
  days.append(...cards);
  section.append(heading, days);
  return section;
}

function renderRecent() {
  const generation = ++recentRender;
  const reservoir = r;
  const active = () => generation === recentRender && currentPanel === 'recent' && r === reservoir;
  $('recentWeather').textContent = 'Cargando previsión…';
  $('windSummary').replaceChildren();
  loadRecentWeather(reservoir, active);
}

function renderLevel() {
  const generation = ++recentRender;
  const reservoir = r;
  $('recentLevel').textContent = 'Cargando registro…';
  $('recentSource').textContent = '';
  $('highlightShore').hidden = true;
  loadRecentWater(reservoir, () => generation === recentRender && currentPanel === 'level' && r === reservoir);
}

function summaryCard(button, label, icon, value, title) {
  const badge=document.createElement('span');
  badge.className='summary-icon';
  badge.setAttribute('aria-hidden','true');
  badge.append(icon);
  const body=document.createElement('span');
  body.className='summary-content';
  const name=document.createElement('strong');
  name.textContent=label;
  const detail=document.createElement('span');
  detail.append(value);
  body.append(name,detail);
  const chevron=document.createElement('span');
  chevron.className='summary-chevron';
  chevron.setAttribute('aria-hidden','true');
  button.replaceChildren(badge,body,chevron);
  if (title) button.title=title;
}

async function updateLevelButton() {
  const owner=r, button=$('levelButton');
  latestShoreDate=null;
  refreshContours();
  summaryCard(button,'Nivel','💧','Consultando…');
  try {
    const rows=(await loadHistory())[owner.id]?.rows;
    if (owner!==r) return;
    const percent=rows?.at(-1)?.[1];
    if (Number.isFinite(percent)) {
      latestShoreDate=owner.items.filter(item=>item.contour?.lines.length && Number.isFinite(item.percent))
        .reduce((best,item)=>!best || Math.abs(item.percent-percent)<Math.abs(best.percent-percent) ? item : best,null)?.date;
      refreshContours();
    }
    const previous=rows?.at(-2)?.[1];
    const change=Number.isFinite(previous) ? Math.round((percent-previous)*10)/10 : 0;
    const trend=change ? ' · '+(change>0?'↑ +':'↓ ')+recentNumber.format(change)+' pts' : '';
    summaryCard(button,'Nivel','💧',Number.isFinite(percent) ? recentNumber.format(percent)+' %'+trend : 'Sin serie');
  } catch {
    if (owner===r) summaryCard(button,'Nivel','💧','Ver datos');
  }
}
document.addEventListener('reservoirchange',updateLevelButton);
updateLevelButton();

let weatherVisible = false;
let weatherPeekRender = 0;

async function renderWeatherPeek() {
  const render = ++weatherPeekRender;
  const detailOpen = currentPanel === 'recent';
  $('weatherStrip').hidden = detailOpen;
  $('weatherPeek').hidden = !weatherVisible || detailOpen;
  if (weatherVisible) $('weatherToggle').textContent = '×';
  else renderWeatherButton();
  const label = weatherVisible ? 'Ocultar tiempo' : 'Mostrar tiempo';
  $('weatherToggle').title = label;
  $('weatherToggle').setAttribute('aria-label', label);
  $('weatherToggle').setAttribute('aria-expanded', String(weatherVisible));
  if (!weatherVisible || detailOpen || !r) return;
  const reservoir = r;
  const peek = $('weatherPeek');
  peek.textContent = 'Cargando tiempo…';
  try {
    const {daily, hourly} = await getForecast(reservoir);
    if (render !== weatherPeekRender) return;
    const today = weatherPastDays;
    const summaries = ['Hoy', 'Mañana'].map((day, offset) => {
      const index = today + offset;
      const summary = document.createElement('span');
      if (offset) summary.className = 'weather-next';
      summary.append(weatherIcon(daily.weather_code?.[index]), day + ' ' +
        weatherMeasure(daily, index, 'temperature_2m_max', '°') + ' / ' +
        weatherMeasure(daily, index, 'temperature_2m_min', '°'));
      return summary;
    });
    const moon = document.createElement('span');
    const [symbol, phase] = moonPhase(daily.time[today]);
    moon.className = 'weather-peek-moon';
    const moonIcon = document.createElement('span');
    moonIcon.className = 'weather-moon-icon';
    moonIcon.setAttribute('aria-hidden', 'true');
    moonIcon.textContent = symbol;
    moon.title = 'Fase lunar aproximada de hoy';
    moon.append(moonIcon, 'Luna hoy · ' + phase.replace(/^Luna /, ''));
    if (hourly?.time?.length) {
      const strip = document.createElement('span');
      strip.className = 'weather-peek-days';
      for (const [offset, day] of ['Hoy', 'Mañana', 'Pasado mañana'].entries()) {
        const date = daily.time[today + offset];
        if (!date) continue;
        const group = document.createElement('span');
        group.className = 'weather-peek-day';
        const title = document.createElement('strong');
        title.textContent = day;
        const hours = document.createElement('span');
        hours.className = 'weather-peek-hours';
        hourly.time.forEach((stamp, index) => {
          if (stamp.slice(0, 10) !== date) return;
          const hour = Number(stamp.slice(11, 13));
          if (![9, 12, 15, 18].includes(hour)) return;
          const card = hourlyWeatherCard(hourly, index, 'peek');
          hours.append(card);
        });
        group.append(title, hours);
        strip.append(group);
      }
      const footer = document.createElement('span');
      footer.className = 'weather-peek-footer';
      const legend = document.createElement('span');
      legend.textContent = '% lluvia';
      footer.append(moon, legend);
      peek.replaceChildren(strip, footer);
    } else {
      peek.replaceChildren(...summaries, moon);
    }
  } catch {
    if (render === weatherPeekRender) peek.textContent = 'Tiempo no disponible · Ver detalle';
  }
}

function renderWeatherButton(daily) {
  const button=$('weatherToggle');
  if (daily) button.forecastSummary=daily;
  if (weatherVisible) return;
  daily=button.forecastSummary;
  if (daily?.time?.[weatherPastDays]) {
    const idx=weatherPastDays;
    const [icon]=weatherSymbol(daily.weather_code?.[idx]);
    const [phaseIcon,phaseName]=moonPhase(daily.time[idx]);
    const summary=document.createDocumentFragment(), moon=document.createElement('span');
    moon.setAttribute('role','img');
    moon.setAttribute('aria-label',phaseName);
    moon.title=phaseName;
    moon.textContent=phaseIcon;
    summary.append(weatherMeasure(daily,idx,'temperature_2m_max','°')+' · 💧'+
      weatherMeasure(daily,idx,'precipitation_probability_max',' %')+' · ',moon);
    summaryCard(button,'Tiempo',icon,summary,'Abrir tiempo · máxima de hoy, lluvia y '+phaseName.toLowerCase());
  } else {
    summaryCard(button,'Tiempo','⛅','Ver previsión');
  }
}
document.addEventListener('reservoirchange',()=>{delete $('weatherToggle').forecastSummary;renderWeatherButton();});
$('weatherPeek').onclick = () => {
  weatherVisible = false;
  openPanel('recent');
};
$('weatherToggle').onclick = () => {
  weatherVisible = !weatherVisible;
  renderWeatherPeek();
};
document.addEventListener('reservoirchange', renderWeatherPeek);
if (typeof ResizeObserver === 'function') {
  const mapSection = $('mapSection');
  const strip = $('weatherStrip');
  const stripSize = new ResizeObserver(() => {
    const peek=$('weatherPeek');
    const bottom=peek.hidden ? strip.getBoundingClientRect().bottom : peek.getBoundingClientRect().bottom;
    mapSection.style.setProperty('--weather-bar', Math.ceil(bottom-mapSection.getBoundingClientRect().top) + 'px');
  });
  stripSize.observe(strip);
  stripSize.observe($('weatherPeek'));
}
renderWeatherPeek();

function foldMapPopovers() {
  if (weatherVisible) {
    weatherVisible=false;
    renderWeatherPeek();
  }
  if (!$('windOptions').hidden) $('windButton').click();
  if (!$('layerChoices').hidden) $('layerPicker').click();
  if (currentPanel) openPanel(null,false);
}

$('toggleSummaries').onclick=()=>{
  const hidden = $('mapSection').classList.toggle('summaries-folded');
  if (hidden) foldMapPopovers();
  const label=hidden ? 'Mostrar resumen' : 'Ocultar resumen';
  $('toggleSummaries').setAttribute('aria-pressed',String(hidden));
  $('toggleSummaries').setAttribute('aria-label',label);
  $('toggleSummaries').title=label;
};

function setMapFocus(active) {
  if (active) foldMapPopovers();
  document.body.classList.toggle('map-focus',active);
  $('exitFocusMap').hidden=!active;
  (active ? $('exitFocusMap') : $('focusMap')).focus({preventScroll:true});
}
$('focusMap').onclick=()=>setMapFocus(true);
$('exitFocusMap').onclick=()=>setMapFocus(false);
document.addEventListener('keydown',event=>{
  if (event.key==='Escape' && document.body.classList.contains('map-focus')) setMapFocus(false);
});


