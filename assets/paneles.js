const panelNames = {layers: 'Capas', photo: 'Fotos por nivel', history: 'Histórico de llenado', method: 'Cómo se hace'};
const panelButtons = [...document.querySelectorAll('.tabs button')];
let currentPanel = null;
let historyRequest;
let historyRender = 0;

function openPanel(name, focus = true) {
  const previous = currentPanel;
  currentPanel = name;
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
      script.src = 'assets/historicos.js?v=catalogo';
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
