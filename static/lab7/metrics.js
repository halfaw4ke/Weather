'use strict';

const entries = {};
const observers = new Map();
for (const type of ['paint', 'largest-contentful-paint', 'layout-shift', 'longtask', 'event']) {
  entries[type] = [];
  if (!PerformanceObserver.supportedEntryTypes.includes(type)) continue;
  const observer = new PerformanceObserver(list => {
    entries[type].push(...list.getEntries());
  });
  observer.observe({ type, buffered: true, ...(type === 'event' && { durationThreshold: 16 }) });
  observers.set(type, observer);
}

const latencies = { pointer: [], click: [], hover: [] };
const gestures = [];
const animationAudit = new Map();
const motion = new Map();
const mount = document.querySelector('#lab7-template');
mount.before(mount.content.cloneNode(true));
const find = selector => document.querySelector(selector);
const button = find('#compare');
const card = find('#lab7-card');
const gesture = find('#lab7-gesture');
const status = find('#lab7-status');
const feed = find('.lab7-feed');
const names = ['Метеостанция «Уфа»', 'Региональный архив', 'Внешний сервис'];
let activeCard = 0;
let touchStart;

function frameLatency(element, eventType, category) {
  element.addEventListener(eventType, event => {
    if (!event.isTrusted) return;
    const handlerAt = performance.now();
    requestAnimationFrame(() => {
      const frameAt = performance.now();
      latencies[category].push({
        eventToFrameMs: frameAt - event.timeStamp,
        handlerToFrameMs: frameAt - handlerAt
      });
    });
  });
}

button.classList.add('lab7-animated-control');
frameLatency(gesture, 'pointerdown', 'pointer');
frameLatency(button, 'click', 'click');
frameLatency(button, 'pointerenter', 'hover');

function animate(element, className, name, expectedMs) {
  element.classList.add(className);
  const animation = motion.get(element)
    ?? element.getAnimations().find(item => item.animationName === name);
  animationAudit.set(name, { expectedMs, actualMs: animation?.effect.getTiming().duration ?? null });
  // Reset the current animation without forcing a layout read.
  if (animation) {
    animation.currentTime = 0;
    animation.play();
    motion.set(element, animation);
    animation.onfinish = () => {
      motion.delete(element);
      element.classList.remove(className);
    };
  }
}

gesture.addEventListener('pointerdown', event => {
  if (event.pointerType !== 'touch' || !event.isPrimary) return;
  touchStart = { id: event.pointerId, x: event.clientX, y: event.clientY };
  gesture.setPointerCapture(event.pointerId);
});
function finishGesture(event) {
  if (event.pointerId !== touchStart?.id) return;
  const dx = event.clientX - touchStart.x;
  const dy = event.clientY - touchStart.y;
  touchStart = undefined;
  const swipe = event.type === 'pointerup' && Math.abs(dx) >= 55 && Math.abs(dx) > 1.4 * Math.abs(dy);
  const direction = swipe ? (dx < 0 ? 'left' : 'right') : 'none';
  if (swipe) {
    activeCard = (activeCard + (direction === 'left' ? 1 : -1) + names.length) % names.length;
    card.textContent = names[activeCard];
    animate(card, 'lab7-card-change', 'lab7-card-in', 250);
  }
  gestures.push({ direction, activeCard, cancelled: event.type === 'pointercancel' });
}
gesture.addEventListener('pointerup', finishGesture);
gesture.addEventListener('pointercancel', finishGesture);

function blockMainThread() {
  performance.mark('lab7-block-start');
  const stop = performance.now() + 300;
  while (performance.now() < stop) { /* Контрольная нагрузка */ }
  performance.mark('lab7-block-end');
  performance.measure('lab7-block-300ms', 'lab7-block-start', 'lab7-block-end');
}

function scrollTrial(stress = false) {
  feed.scrollTop = 0;
  return new Promise(resolve => {
    const intervals = [];
    const durationMs = 1800;
    const distance = Math.min(650, feed.scrollHeight - feed.clientHeight);
    let start;
    let previous;
    let blocked = false;
    function frame(time) {
      start ??= time;
      if (previous !== undefined) intervals.push(time - previous);
      previous = time;
      const elapsedMs = time - start;
      feed.scrollTop = distance * Math.min(elapsedMs / durationMs, 1);
      if (stress && !blocked && elapsedMs >= 550) {
        blocked = true;
        blockMainThread();
      }
      if (elapsedMs < durationMs) return void requestAnimationFrame(frame);
      resolve({
        elapsedMs, distance, intervals, fps: 1000 * intervals.length / elapsedMs,
        jankPct: 100 * intervals.filter(value => value > 16.7 + 1e-8).length / intervals.length,
        over20: intervals.filter(value => value > 20).length,
        maxMs: Math.max(...intervals)
      });
    }
    requestAnimationFrame(frame);
  });
}

function showStatus(message) {
  status.textContent = message;
  animate(status, 'lab7-status-change', 'lab7-status-in', 400);
}
find('#lab7-block').onclick = () => {
  blockMainThread();
  showStatus('Контрольная блокировка завершена.');
};
for (const [selector, stress] of [['#lab7-scroll', false], ['#lab7-stress', true]]) {
  find(selector).onclick = async () => {
    const controls = [...document.querySelectorAll('.lab7-actions button')];
    controls.forEach(control => { control.disabled = true; });
    try {
      const result = await scrollTrial(stress);
      showStatus(`${result.fps.toFixed(1)} кадр/с, jank ${result.jankPct.toFixed(1)} %, максимум ${result.maxMs.toFixed(1)} мс.`);
    } finally {
      controls.forEach(control => { control.disabled = false; });
    }
  };
}

function domStats() {
  const walk = (node, level) => {
    let nodes = 1;
    let elements = Number(node.nodeType === Node.ELEMENT_NODE);
    let depth = level;
    for (const child of node.childNodes) {
      const sub = walk(child, level + 1);
      nodes += sub.nodes;
      elements += sub.elements;
      depth = Math.max(depth, sub.depth);
    }
    return { nodes, elements, depth };
  };
  return walk(document.documentElement, 1);
}

function cssSelectors() {
  function collect(rules) {
    return [...rules].flatMap(rule => rule.selectorText ? [rule.selectorText]
      : rule.cssRules && rule.type !== CSSRule.KEYFRAMES_RULE ? collect(rule.cssRules) : []);
  }
  return [...document.styleSheets].flatMap(sheet => collect(sheet.cssRules));
}

function snapshot() {
  for (const [type, observer] of observers) entries[type].push(...observer.takeRecords());
  const clean = Object.fromEntries(Object.entries(entries).map(([key, values]) => [key,
    values.map(item => ({
      name: item.name, startTime: item.startTime, duration: item.duration, value: item.value,
      hadRecentInput: item.hadRecentInput, interactionId: item.interactionId, size: item.size
    }))
  ]));
  const transition = parseFloat(getComputedStyle(button).transitionDuration) * 1000;
  return {
    entries: clean, latencies, gestures, supported: [...observers.keys()], dom: domStats(),
    cssSelectors: cssSelectors(), now: performance.now(), interactionCount: performance.interactionCount,
    animations: [{ expectedMs: 150, actualMs: transition }, ...animationAudit.values()]
  };
}

window.uiLab = { snapshot, scrollTrial, blockMainThread };
