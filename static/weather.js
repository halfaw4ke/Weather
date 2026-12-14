function downloadFile(filename, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

const $ = id => document.getElementById(id);
const screenIds = new Set([...document.querySelectorAll('.screen')].map(screen => screen.id));
const cities = { ufa: 'Уфа', kazan: 'Казань' };

let currentScreen = 'home';
let forecastKey = '';
let report = null;

function writeEvent(action, target, value, outcome = 'success') {
  window.captureLab8?.({ action, target, value, outcome });
}

function openScreen(id, tracked = true) {
  currentScreen = screenIds.has(id) ? id : 'home';
  for (const screen of document.querySelectorAll('.screen')) screen.hidden = screen.id !== currentScreen;
  for (const link of document.querySelectorAll('nav a')) {
    if (link.hash === '#' + currentScreen) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  if (tracked) writeEvent('navigate', currentScreen, null);
}

function clearOutput(form, output) {
  $(form).reset();
  $(output).hidden = true;
}

function clearComparison() {
  $('compare').setAttribute('aria-expanded', 'false');
  $('forecast-comparison').hidden = true;
}

function appendRows(target, data) {
  $(target).replaceChildren();
  data.forEach(values => {
    const row = $(target).insertRow();
    values.forEach(value => { row.insertCell().textContent = value; });
  });
}

let currentRole = 'Внешний пользователь';
const sourceTimes = {station: '08:00', archive: '07:30', service: '08:15'};
const pausedSources = new Set(['archive']);
function showSource() {
  const id = $('station').value;
  $('source-card').hidden = !id;
  if (!id) return;
  const paused = pausedSources.has(id);
  $('source-name').textContent = $('station').selectedOptions[0].text;
  $('source-info').textContent = (paused ? 'Обмен приостановлен' : 'Обмен включён') + '. Последнее обновление в ' + sourceTimes[id] + '.';
  $('toggle-source').hidden = currentRole !== 'Администратор';
  $('toggle-source').textContent = paused ? 'Возобновить обмен' : 'Приостановить обмен';
}
$('toggle-source').onclick = () => {
  const id = $('station').value;
  if (!id || currentRole !== 'Администратор') return;
  if (pausedSources.has(id)) pausedSources.delete(id);
  else pausedSources.add(id);
  showSource();
  writeEvent('change', 'source_state', id + (pausedSources.has(id) ? ':off' : ':on'));
};
window.addEventListener('hashchange', () => {
  openScreen(location.hash.slice(1));
  window.scrollTo(0, 0);
});
openScreen(location.hash.slice(1), false);

document.querySelectorAll('main select').forEach(control => {
  control.addEventListener('change', () => {
    writeEvent('change', control.id, control.value);
    if (control.id === 'station') {
      showSource();
      writeEvent('result', 'source_card', control.value);
    }
    if (control.id.startsWith('forecast_')) {
      $('forecast-output').hidden = true;
      clearComparison();
      forecastKey = '';
    }
    if (['graph_city', 'metric'].includes(control.id)) $('graph-output').hidden = true;
    if (control.id === 'period') {
      $('report-output').hidden = true;
      report = null;
    }
  });
  control.addEventListener('invalid', () => writeEvent('validation', control.id, null, 'failure'));
});
document.querySelectorAll('main button[type="submit"], #forecast-submit, #graph-submit, #report-submit, #login-submit')
  .forEach(button => button.addEventListener('click', () => writeEvent('click', button.id, null)));

$('forecast-form').addEventListener('submit', event => {
  event.preventDefault();
  const city = $('forecast_city').value;
  const day = $('forecast_date').value;
  const temp = (city === 'ufa' ? 1 : 3) + (day === '2026-11-05' ? 1 : 0);
  const isSnow = city === 'ufa';
  const precipitation = isSnow ? 'снег' : 'дождь';
  const temperature = value => (value > 0 ? '+' : '') + value + ' °C';
  forecastKey = city + ':' + day;
  $('forecast-title').textContent = cities[city] + ' · ' + $('forecast_date').selectedOptions[0].text;
  $('forecast-summary').textContent = 'Сводный прогноз: ' + temperature(temp) + ', ' + precipitation + ', ЮЗ 4 м/с.';
  appendRows('forecast-rows', [
    ['Метеостанция «' + cities[city] + '»', temperature(temp), precipitation + ', 2 мм', 'ЮЗ, 4 м/с'],
    ['Региональный архив', temperature(temp - 1), precipitation + ', 1 мм', 'ЮЗ, 5 м/с'],
    ['Внешний сервис', temperature(temp + 1), precipitation + ', 2 мм', 'З, 3 м/с']
  ]);
  clearComparison();
  $('forecast-output').hidden = false;
  writeEvent('result', 'forecast_result', forecastKey);
});
$('compare').addEventListener('click', () => {
  const opened = $('forecast-comparison').hidden;
  $('forecast-comparison').hidden = !opened;
  $('compare').setAttribute('aria-expanded', String(opened));
  writeEvent('click', 'compare', opened ? forecastKey : 'closed');
});

$('graph-form').addEventListener('submit', event => {
  event.preventDefault();
  const city = $('graph_city').value;
  const metric = $('metric').value;
  const temperatures = metric === 'temperature';
  const unit = temperatures ? '°C' : 'мм';
  const values = temperatures ? [3, 2, 2, 1, 2, 4, 3] : [0, 1, 3, 2, 4, 1, 0];
  const data = values.map(value => value + (city === 'kazan' ? 2 : 0));
  const maximum = temperatures ? 6 : 7;
  $('graph-title').textContent = (temperatures ? 'Температура' : 'Осадки') + ' в ' + (city === 'ufa' ? 'Уфе' : 'Казани') + ', 1–7 ноября';
  $('graph-bars').replaceChildren(...data.map((value, index) => {
    const row = document.createElement('div');
    row.className = 'bar-row';
    const day = document.createElement('span');
    day.textContent = (index + 1) + ' нояб.';
    const track = document.createElement('span');
    track.className = 'bar-track';
    track.setAttribute('aria-hidden', 'true');
    const bar = document.createElement('span');
    bar.className = 'bar';
    bar.style.width = 100 * value / maximum + '%';
    const label = document.createElement('span');
    label.textContent = value + ' ' + unit;
    track.append(bar);
    row.append(day, track, label);
    return row;
  }));
  $('peak-result').textContent = '';
  $('peak').onclick = () => {
    const max = Math.max(...data);
    const days = data.flatMap((v, i) => v === max ? [i + 1] : []);
    $('peak-result').textContent = 'Максимум ' + max + ' ' + unit + ' — ' + days.join(', ') + ' ноября.';
    writeEvent('result', 'peak', city + ':' + metric);
  };
  $('graph-output').hidden = false;
  writeEvent('result', 'graph_result', city + ':' + metric);
});

$('report-form').addEventListener('submit', event => {
  event.preventDefault();
  const period = $('period').value;
  const october = period === '2026-10';
  const rows = october ? [['1–10', 14], ['11–20', 9], ['21–31', 17]] : [['1–10', 12], ['11–20', 8], ['21–30', 15]];
  rows.push(['Итого', rows.reduce((sum, row) => sum + row[1], 0)]);
  report = { period, rows };
  $('report-title').textContent = 'Уфа, ' + $('period').selectedOptions[0].text;
  $('csv-status').textContent = '';
  appendRows('report-rows', report.rows);
  $('report-output').hidden = false;
  writeEvent('result', 'report_result', period);
});
$('report_csv').addEventListener('click', () => {
  if (!report) return;
  const text = ['Дни месяца;Осадки (мм)', ...report.rows.map(row => row.join(';'))].join('\r\n');
  downloadFile('ufa-precipitation-' + report.period + '.csv', '\uFEFF' + text, 'text/csv;charset=utf-8');
  $('csv-status').textContent = 'Скачивание CSV начато.';
  writeEvent('download', 'report_csv', report.period);
});
$('login-form').addEventListener('submit', event => {
  event.preventDefault();
  currentRole = $('role').value;
  showSource();
  $('role-status').textContent = 'Текущая роль — ' + currentRole + '.';
  writeEvent('result', 'demo_login', currentRole);
});
