const logEvents = [];
let logSession = null;
let startedAt = 0;
let startedTick = 0;

function startLog(participant, scenario, screen) {
  logEvents.length = 0;
  startedAt = Date.now();
  startedTick = performance.now();
  const session = globalThis.crypto?.randomUUID?.() ??
    startedAt + '-' + Math.random().toString(36).slice(2);
  logSession = { session, participant, scenario, source: 'browser' };
  writeLog(screen, 'start', 'session');
}

function writeLog(screen, action, target, value = null, outcome = 'success') {
  if (!logSession) return null;

  const elapsed = Math.round(performance.now() - startedTick);
  const event = {
    timestamp: new Date(startedAt + elapsed).toISOString(),
    ...logSession, screen, action, target, value, outcome
  };
  logEvents.push(event);
  return event;
}

function finishLog(lastEvent) {
  logEvents.push({ ...lastEvent, action: 'finish', target: 'session', value: null });
}

function takeLog() {
  logSession = null;
  return logEvents.slice();
}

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

