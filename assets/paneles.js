const panelNames = {layers: 'Capas', photo: 'Fotos por nivel', history: 'Histórico de llenado', recent: 'Nivel y tiempo', method: 'Cómo se hace'};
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
    $(key + 'Section').hidden = key !== name;
    button.setAttribute('aria-expanded', String(key === name));
  }
  $('panel').hidden = !name;
  $('panelBody').scrollTop = 0;
  if (name) {
    $('panelTitle').textContent = panelNames[name];
    if (name === 'history') renderHistory();
    if (name === 'recent') renderRecent();
    if (name === 'method') loadMethod();
  }
  if (!focus) return;
  if (name) $('closePanel').focus({preventScroll: true});
  else panelButtons.find(button => button.dataset.panel === previous)?.focus({preventScroll: true});
}

for (const button of panelButtons) {
  button.onclick = () => openPanel(currentPanel === button.dataset.panel ? null : button.dataset.panel);
}
$('closePanel').onclick = () => openPanel(null);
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
      script.onload = () => resolve(window.ATLAS_HISTORY || {});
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
    hourly: 'weather_code,is_day,temperature_2m,precipitation_probability,precipitation,sunshine_duration',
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

async function loadRecentWeather(reservoir, active) {
  try {
    const {daily, hourly} = await getForecast(reservoir);
    if (!active()) return;
    const cards = daily.time.map((date, index) => {
      const card = document.createElement('div');
      card.className = 'weather-day';
      const day = document.createElement('strong');
      day.textContent = (index === weatherPastDays ? 'Hoy · ' : '') + forecastDay.format(new Date(timeOf(date)));
      const measure = (key, unit) => weatherMeasure(daily, index, key, unit);
      const degrees = daily.wind_direction_10m_dominant?.[index];
      const compass = Number.isFinite(degrees) ? ' ' + ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'][Math.round(degrees / 45) % 8] : '';
      card.append(day, weatherIcon(daily.weather_code?.[index]));
      for (const label of [
        measure('temperature_2m_max', '°') + ' / ' + measure('temperature_2m_min', '°'),
        (index < weatherPastDays ? 'Lluvia ' : 'Lluvia ' + measure('precipitation_probability_max', ' %') + ' · ') + measure('precipitation_sum', ' mm'),
        'Viento ' + measure('wind_speed_10m_max', ' km/h') + compass,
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
  $('recentLevel').textContent = 'Cargando registro…';
  $('recentSource').textContent = '';
  $('highlightShore').hidden = true;
  $('recentWeather').textContent = 'Cargando previsión…';
  loadRecentWater(reservoir, active);
  loadRecentWeather(reservoir, active);
}

let weatherVisible = false;
let weatherPeekRender = 0;

async function renderWeatherPeek() {
  const render = ++weatherPeekRender;
  const detailOpen = currentPanel === 'recent';
  $('weatherStrip').hidden = detailOpen;
  $('weatherPeek').hidden = !weatherVisible || detailOpen;
  $('weatherToggle').textContent = weatherVisible ? '×' : '⛅ Tiempo';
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

$('weatherPeek').onclick = () => openPanel(currentPanel === 'recent' ? null : 'recent');
$('weatherToggle').onclick = () => {
  weatherVisible = !weatherVisible;
  renderWeatherPeek();
};
document.addEventListener('reservoirchange', renderWeatherPeek);
if (typeof ResizeObserver === 'function') {
  const mapSection = $('mapSection');
  const strip = $('weatherStrip');
  const stripSize = new ResizeObserver(() => {
    mapSection.style.setProperty('--weather-bar', Math.ceil(strip.getBoundingClientRect().height) + 'px');
  });
  stripSize.observe(strip);
}
renderWeatherPeek();
