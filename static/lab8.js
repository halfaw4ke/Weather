(() => {
  const scenarios = {
    S1: {
      title: 'Сравнение прогнозов',
      prompt: 'Узнайте, какая погода ожидается в Уфе 4 ноября 2026 года по разным источникам. Откройте таблицу сравнения.',
      screen: 'forecast',
      inputs: { forecast_city: 'ufa', forecast_date: '2026-11-04' },
      controls: ['forecast-submit', 'compare'],
      partial: ['result', 'forecast_result', 'ufa:2026-11-04'],
      success: ['click', 'compare', 'ufa:2026-11-04']
    },
    S2: {
      title: 'Максимум температуры',
      prompt: 'Найдите максимальную температуру в Казани за 1–7 ноября 2026 года. Выведите значение максимума в интерфейсе.',
      screen: 'visualization',
      inputs: { graph_city: 'kazan', metric: 'temperature' },
      controls: ['graph-submit', 'peak'],
      partial: ['result', 'graph_result', 'kazan:temperature'],
      success: ['result', 'peak', 'kazan:temperature']
    },
    S3: {
      title: 'Экспорт отчёта',
      prompt: 'Подготовьте отчёт по осадкам в Уфе за октябрь 2026 года и скачайте его в CSV.',
      screen: 'reports',
      inputs: { period: '2026-10' },
      controls: ['report-submit', 'report_csv'],
      partial: ['result', 'report_result', '2026-10'],
      success: ['download', 'report_csv', '2026-10']
    },
    S4: {
      title: 'Обновление метеостанции',
      prompt: 'Откройте карточку метеостанции «Уфа» и найдите время её последнего обновления.',
      screen: 'sources',
      inputs: { station: 'station' },
      controls: [],
      partial: ['navigate', 'sources', null],
      success: ['result', 'source_card', 'station']
    }
  };
  const sequence = [
    { id: 'S1', attempt: 1 }, { id: 'S2', attempt: 1 },
    { id: 'S1', attempt: 2 }, { id: 'S3', attempt: 1 },
    { id: 'S1', attempt: 3 }, { id: 'S4', attempt: 1 }
  ];
  const sus = [
    'Я хотел(а) бы часто пользоваться этой системой.',
    'Система показалась мне неоправданно сложной.',
    'Я считаю, что системой легко пользоваться.',
    'Мне понадобилась бы помощь технического специалиста, чтобы пользоваться этой системой.',
    'Мне показалось, что функции системы хорошо согласованы между собой.',
    'Я заметил(а) в системе слишком много несогласованности.',
    'Думаю, большинство людей быстро научатся пользоваться этой системой.',
    'Пользоваться системой было неудобно.',
    'Я чувствовал(а) себя уверенно при работе с системой.',
    'Прежде чем начать пользоваться системой, мне пришлось бы многому научиться.'
  ];
  const agree = ['1 — совсем не согласен', '5 — полностью согласен'];
  const questions = [
    ...sus.map((text, i) => ['sus' + (i + 1), text, 1, 5, ...agree]),
    ['umux1', 'Возможности этой системы соответствуют моим требованиям.', 1, 7, '1 — совсем не согласен', '7 — полностью согласен'],
    ['umux2', 'Этой системой легко пользоваться.', 1, 7, '1 — совсем не согласен', '7 — полностью согласен'],
    ['nps', 'Насколько вероятно, что вы порекомендуете этот интерфейс знакомому, которому нужен такой сервис?', 0, 10, '0 — совсем маловероятно', '10 — очень вероятно'],
    ['csat', 'Насколько вы удовлетворены работой с интерфейсом?', 1, 5, '1 — совсем не удовлетворён', '5 — полностью удовлетворён'],
    ['ces', 'Сколько усилий потребовалось для выполнения заданий?', 1, 7, '1 — очень мало', '7 — очень много']
  ];
  const outcomeLabel = { success: 'Задание выполнено.', partial: 'Задание выполнено частично.', failure: 'Задание не выполнено.', abandoned: 'Попытка прервана.' };
  const prototype = $('prototype');
  const weatherRegions = prototype.querySelectorAll(':scope > header, :scope > nav, :scope > main');

  function setWeatherEnabled(enabled) {
    for (const region of weatherRegions) region.inert = !enabled;
  }
  const rows = [];
  let participant;
  let mode;
  let active;
  let finished;
  let timer;
  let survey;

  function populateSelect(select, min, max, low, high) {
    select.add(new Option('Выберите оценку', ''));
    for (let value = min; value <= max; value++) {
      select.add(new Option(value === min ? low : value === max ? high : String(value), String(value)));
    }
  }

  populateSelect($('study-seq'), 1, 7, '1 — очень трудно', '7 — очень легко');
  for (const [key, text, min, max, low, high] of questions) {
    const label = document.createElement('label');
    const select = document.createElement('select');
    label.className = 'study-question';
    label.textContent = text;
    select.name = key;
    select.required = true;
    populateSelect(select, min, max, low, high);
    label.append(select);
    $('study-questions').append(label);
  }

  function showBrief() {
    const { id, attempt } = sequence[rows.length];
    const scenario = scenarios[id];
    $('study-task').hidden = false;
    $('study-task-title').textContent = 'Попытка ' + (rows.length + 1) + ' из ' + sequence.length + ' — ' + scenario.title;
    $('study-prompt').textContent = scenario.prompt + (id === 'S1' ? ' Повтор ' + attempt + ' из 3.' : '');
    $('study-start').hidden = false;
    $('study-running').hidden = true;
    $('study-review').hidden = true;
    setWeatherEnabled(false);
    $('study-task-title').focus();
  }

  function resetPrototype() {
    clearOutput('forecast-form', 'forecast-output');
    clearOutput('graph-form', 'graph-output');
    clearOutput('report-form', 'report-output');
    clearComparison();
    $('station').value = '';
    $('role').value = '';
    $('role-status').textContent = '';
    currentRole = 'Внешний пользователь';
    pausedSources.clear();
    pausedSources.add('archive');
    showSource();
    forecastKey = '';
    report = null;
    history.replaceState(null, '', '#home');
    openScreen('home', false);
  }

  $('study-setup').addEventListener('submit', event => {
    event.preventDefault();
    participant = $('study-code').value.trim().toUpperCase();
    mode = $('study-mode').value;
    $('study-setup').hidden = true;
    $('study-observer').hidden = mode === 'self';
    showBrief();
  });

  $('study-start').onclick = () => {
    resetPrototype();
    const spec = sequence[rows.length];
    $('study-start').hidden = true;
    $('study-running').hidden = false;
    $('study-help').disabled = false;
    $('study-help').textContent = 'Отметить помощь';
    setWeatherEnabled(true);
    active = { ...spec, start: performance.now(), errors: 0, clicks: 0, misclicks: 0, types: {}, assisted: false, partial: false };
    timer = setTimeout(() => finish(active.partial ? 'partial' : 'failure', 'timeout'), 180000);
    prototype.querySelector('nav a').focus();
  };

  prototype.addEventListener('click', event => {
    if (!active || event.detail < 1 || event.target.closest('.study')) return;
    const scenario = scenarios[active.id];
    const control = event.target.closest('a[href], button, select, label');
    active.clicks++;
    // Clicks on a label use the associated form control for classification.
    const target = control?.matches('label') ? control.control : control;
    const isExpected = target?.matches('a[href]')
      ? target.hash === '#' + scenario.screen
      : target && (Object.hasOwn(scenario.inputs, target.id) || scenario.controls.includes(target.id));
    if (target && !isExpected) active.misclicks++;
  }, { capture: true });

  function matches(event, [action, target, value]) {
    return event.action === action && event.target === target && event.value === value;
  }

  function getError(event, scenario) {
    if (event.action === 'validation') return 'проверка формы: ' + event.target;
    if (event.action === 'navigate' && event.target !== scenario.screen) return 'переход в другой раздел: ' + event.target;
    if (event.action === 'change' && scenario.inputs[event.target] !== event.value) return 'неверный выбор: ' + event.target;
    if (event.action === 'click' && !scenario.controls.includes(event.target)) return 'лишняя команда: ' + event.target;
    return '';
  }

  window.captureLab8 = event => {
    if (!active) return;
    const scenario = scenarios[active.id];
    if (matches(event, scenario.partial)) active.partial = true;
    const error = getError(event, scenario);
    if (error) {
      active.errors++;
      active.types[error] = (active.types[error] || 0) + 1;
    }
    if (matches(event, scenario.success)) finish('success', 'goal');
  };

  $('study-help').onclick = () => {
    if (!active) return;
    active.assisted = true;
    $('study-help').disabled = true;
    $('study-help').textContent = 'Помощь отмечена';
  };
  $('study-stop').onclick = () => {
    if (active) finish('abandoned', 'stop');
  };

  function finish(outcome, reason) {
    clearTimeout(timer);
    finished = {
      ...active, outcome, reason,
      seconds: ((performance.now() - active.start) / 1000).toFixed(2)
    };
    active = null;
    setWeatherEnabled(false);
    $('study-running').hidden = true;
    $('study-review').reset();
    $('study-review').hidden = false;
    $('study-observer').open = false;
    $('study-outcome').textContent = outcomeLabel[outcome] + (reason === 'timeout' ? ' Время истекло.' : '');
    $('study-errors').value = finished.errors;
    $('study-misclicks').value = finished.misclicks;
    $('study-misclicks').max = finished.clicks;
    $('study-assisted').checked = finished.assisted;
    $('study-seq').focus();
  }

  $('study-review').addEventListener('submit', event => {
    event.preventDefault();
    if (!finished) return;
    rows.push({
      ...finished, seq: $('study-seq').value, finalErrors: $('study-errors').value,
      finalMisclicks: $('study-misclicks').value, finalAssisted: Number($('study-assisted').checked),
      notes: $('study-notes').value.trim()
    });
    finished = null;
    if (rows.length < sequence.length) {
      showBrief();
      return;
    }
    setWeatherEnabled(true);
    $('study-task').hidden = true;
    $('study-survey').hidden = false;
    $('study-survey').querySelector('h2').focus();
  });

  $('study-survey').addEventListener('submit', event => {
    event.preventDefault();
    survey = Object.fromEntries(new FormData(event.currentTarget));
    $('study-survey').hidden = true;
    $('study-done').hidden = false;
    $('study-done').querySelector('h2').focus();
  });

  function quoteCsv(value) {
    const text = String(value ?? '');
    const safeText = typeof value === 'string' && /^[\s]*[=+@-]/.test(text) ? "'" + text : text;
    return '"' + safeText.replaceAll('"', '""') + '"';
  }

  $('study-export').onclick = () => {
    const questionKeys = questions.map(([key]) => key);
    const header = [
      'participant', 'mode', 'scenario', 'attempt', 'outcome', 'end_reason', 'seconds',
      'clicks', 'errors', 'misclicks', 'assisted', 'seq', 'auto_errors', 'auto_misclicks',
      'auto_error_types', 'observer_notes', ...questionKeys
    ];
    const data = rows.map((row, i) => [
      participant, mode, row.id, row.attempt, row.outcome, row.reason, row.seconds.replace('.', ','),
      row.clicks, row.finalErrors, row.finalMisclicks, row.finalAssisted, row.seq, row.errors, row.misclicks,
      Object.entries(row.types).map(([label, count]) => label + ' × ' + count).join(' / '),
      row.notes, ...questionKeys.map(key => i === 0 ? survey[key] : '')
    ]);
    const csv = [header, ...data].map(line => line.map(quoteCsv).join(';')).join('\r\n') + '\r\n';
    downloadFile('lr8-' + participant + '.csv', '\uFEFF' + csv, 'text/csv;charset=utf-8');
  };
})();
