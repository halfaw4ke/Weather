'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const zlib = require('node:zlib');
const { chromium } = require('playwright');

const project = path.join(__dirname, '../static/lab7');
const output = path.join(__dirname, 'results');
const assets = new Map([
  ['/', ['index.html', 'text/html']], ['/index.html', ['index.html', 'text/html']],
  ['/style.css', ['style.css', 'text/css']], ['/lab7.css', ['lab7.css', 'text/css']],
  ...['metrics.js', 'logger.js', 'protocol.js'].map(name => ['/' + name, [name, 'text/javascript']])
]);

async function serve() {
  const server = http.createServer(async (req, res) => {
    const asset = assets.get(new URL(req.url, 'http://127.0.0.1').pathname);
    if (!asset) return res.writeHead(204).end();
    const [name, type] = asset;
    try {
      res.writeHead(200, { 'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(await fs.readFile(path.join(project, name)));
    } catch (error) {
      res.destroy(error);
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return server;
}

function cls(entries) {
  let max = 0, sum = 0, first = -Infinity, last = -Infinity;
  for (const entry of entries.filter(item => !item.hadRecentInput)) {
    if (entry.startTime - last >= 1000 || entry.startTime - first > 5000) {
      first = entry.startTime;
      sum = 0;
    }
    last = entry.startTime;
    sum += entry.value;
    max = Math.max(max, sum);
  }
  return max;
}

function navigation(snapshot) {
  const paint = name => snapshot.entries.paint.find(entry => entry.name === name)?.startTime;
  const fcp = paint('first-contentful-paint');
  if (fcp === undefined) throw new Error('No FCP observation');
  const tasks = snapshot.entries.longtask;
  let quietFrom = fcp;
  let tbt = 0;
  for (const task of tasks) {
    const end = task.startTime + task.duration;
    if (end <= fcp) continue;
    if (task.startTime - quietFrom >= 5000) break;
    tbt += Math.max(0, end - Math.max(task.startTime, fcp) - 50);
    quietFrom = Math.max(quietFrom, end);
  }
  if (snapshot.now - quietFrom < 5000) throw new Error('TTI requires a complete quiet window');
  const lcp = snapshot.entries['largest-contentful-paint'].at(-1)?.startTime;
  return { fp: paint('first-paint'), fcp, lcp, cls: cls(snapshot.entries['layout-shift']),
    tti: quietFrom, tbt, longCount: tasks.length, longMs: tasks.reduce((sum, item) => sum + item.duration, 0) };
}

function percentile(values, p) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil(sorted.length * p) - 1] ?? null;
}

function eventTiming(snapshot) {
  const groups = new Map();
  for (const entry of snapshot.entries.event) {
    if (!entry.interactionId) continue;
    groups.set(entry.interactionId, Math.max(groups.get(entry.interactionId) ?? 0, entry.duration));
  }
  return { p75: percentile(groups.values(), .75), captured: groups.size,
    total: snapshot.interactionCount, values: [...groups.values()] };
}

// The prototype uses type, universal, ID, class, attribute and simple pseudo selectors.
// Reject newer functional selector syntax so it cannot produce a silent miscount.
function specificity(ruleLists) {
  const entries = ruleLists.flatMap(list => list.split(',').map(selector => {
    const tokens = selector.trim().match(/\[[^\]]+\]|::?[\w-]+|[.#][\w-]+|[\w-]+|[\s>+~*]+|./g);
    const score = [0, 0, 0];
    for (const token of tokens) {
      if (token.startsWith('#')) score[0]++;
      else if (token.startsWith('::') || /^:(before|after|first-line|first-letter)$/.test(token)) score[2]++;
      else if (/^[.[:]/.test(token)) score[1]++;
      else if (/^[\w-]+$/.test(token)) score[2]++;
      else if (!/^[\s>+~*]+$/.test(token)) throw new Error('Unsupported selector: ' + selector);
    }
    return { selector: selector.trim(), score };
  }));
  const rank = item => item.score.map(x => String(x).padStart(6, '0')).join('');
  entries.sort((a, b) => rank(b).localeCompare(rank(a)));
  return entries.filter(item => rank(item) === rank(entries[0]));
}

async function bundle() {
  const html = await fs.readFile(path.join(project, 'index.html'), 'utf8');
  const inline = /<script>([\s\S]*?)<\/script>/.exec(html)[1];
  const packages = [{ name: 'index.html (inline JS)', kind: 'JS', data: Buffer.from(inline) }];
  for (const name of ['logger.js', 'protocol.js', 'metrics.js', 'style.css', 'lab7.css']) {
    packages.push({ name, kind: name.endsWith('.css') ? 'CSS' : 'JS', data: await fs.readFile(path.join(project, name)) });
  }
  return packages.map(({ name, kind, data }) => ({ name, kind, bytes: data.length, gzip: zlib.gzipSync(data).length }));
}

async function forecast(page) {
  await page.locator('#forecast_city').selectOption({ value: 'ufa' });
  await page.locator('#forecast_date').selectOption({ value: '2026-11-04' });
  await page.locator('#forecast-submit').click();
  await page.locator('#forecast-output').waitFor();
}

async function frame(page) {
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function comparisonCycle(page) {
  await page.locator('#compare').click();
  await page.locator('#forecast-comparison').waitFor();
  await frame(page);
  await page.locator('#compare').click();
  await page.locator('#forecast-comparison').waitFor({ state: 'hidden' });
  await frame(page);
}

async function chromiumTrace(client, page) {
  await client.send('Tracing.start', { categories: 'devtools.timeline,blink.user_timing,disabled-by-default-devtools.timeline', transferMode: 'ReturnAsStream' });
  await page.evaluate(() => performance.mark('lab7-cycle-start'));
  await comparisonCycle(page);
  await page.evaluate(() => performance.mark('lab7-cycle-end'));
  await page.locator('#lab7-block').click();
  await page.waitForTimeout(500);
  const done = new Promise(resolve => client.once('Tracing.tracingComplete', resolve));
  await client.send('Tracing.end');
  const { stream } = await done;
  const chunks = [];
  for (;;) {
    const chunk = await client.send('IO.read', { handle: stream });
    chunks.push(Buffer.from(chunk.data, chunk.base64Encoded ? 'base64' : 'utf8'));
    if (chunk.eof) break;
  }
  await client.send('IO.close', { handle: stream });
  const raw = Buffer.concat(chunks);
  await fs.writeFile(path.join(output, 'performance-trace.json.gz'), zlib.gzipSync(raw));
  const { traceEvents } = JSON.parse(raw);
  const start = traceEvents.find(event => event.name === 'lab7-cycle-start');
  const end = traceEvents.find(event => event.name === 'lab7-cycle-end');
  if (!start || !end) throw new Error('Trace markers missing');
  const timings = traceEvents.filter(event => event.ph === 'X' && event.pid === start.pid
    && event.tid === start.tid && event.ts >= start.ts && event.ts < end.ts);
  const records = {};
  for (const name of ['Paint', 'Layout', 'UpdateLayoutTree']) {
    const events = timings.filter(event => event.name === name);
    records[name] = { count: events.length, durationMs: events.reduce((s, event) => s + event.dur, 0) / 1000 };
  }
  return { cycleMs: (end.ts - start.ts) / 1000, ...records };
}

async function auditCoverage(page) {
  await page.coverage.startCSSCoverage({ resetOnNavigation: true });
  await page.reload();
  await forecast(page);
  await comparisonCycle(page);
  await page.locator('#lab7-scroll').click();
  await page.locator('#lab7-scroll').waitFor();
  await page.waitForFunction(() => !document.querySelector('#lab7-scroll').disabled);
  const sheets = await page.coverage.stopCSSCoverage();
  return sheets.map(({ url, text, ranges }) => {
    const used = ranges.reduce((sum, { start, end }) => sum + Buffer.byteLength(text.slice(start, end)), 0);
    return { name: new URL(url).pathname.slice(1), bytes: Buffer.byteLength(text), used, ranges };
  });
}

async function checkTouch(browser, url) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 },
    isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const page = await context.newPage();
  const client = await context.newCDPSession(page);
  await page.goto(url);
  const zone = page.locator('#lab7-gesture');
  const x = 195;
  const samples = [];
  const points = { left: [-95, 4], right: [95, 4], short: [26, 2], vertical: [2, -95] };
  const dispatch = (type, x, y) => client.send('Input.dispatchTouchEvent', {
    type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }]
  });
  let previousCard = 0;
  for (let trial = 0; trial < 5; trial++) {
    for (const [kind, [dx, dy]] of Object.entries(points)) {
      await zone.evaluate(element => element.scrollIntoView({ block: 'center' }));
      const box = await zone.boundingBox();
      const y = Math.round(box.y + box.height / 2);
      const before = await page.evaluate(() => window.uiLab.snapshot().gestures.length);
      await dispatch('touchStart', x, y);
      for (let step = 1; step <= 5; step++) {
        await dispatch('touchMove', x + dx * step / 5, y + dy * step / 5);
      }
      await dispatch('touchEnd');
      await frame(page);
      const actual = await page.evaluate(index => window.uiLab.snapshot().gestures[index] ?? null, before);
      const expected = ['left', 'right'].includes(kind) ? kind : 'none';
      const expectedCard = (previousCard + (expected === 'left' ? 1 : expected === 'right' ? -1 : 0) + 3) % 3;
      samples.push({ kind, expected, expectedCard, actual,
        pass: actual?.direction === expected && actual.activeCard === expectedCard });
      previousCard = actual?.activeCard ?? previousCard;
    }
  }
  const zoom = await page.evaluate(() => ({
    viewport: document.querySelector('meta[name=viewport]').content,
    rootTouchAction: getComputedStyle(document.documentElement).touchAction,
    zoneTouchAction: getComputedStyle(document.querySelector('#lab7-gesture')).touchAction,
    before: visualViewport.scale
  }));
  await zone.evaluate(element => element.scrollIntoView({ block: 'center' }));
  const box = await zone.boundingBox();
  const y = Math.round(box.y + box.height / 2);
  for (let tap = 0; tap < 2; tap++) {
    await dispatch('touchStart', x, y);
    await dispatch('touchEnd');
    if (tap === 0) await page.waitForTimeout(85);
  }
  await page.waitForTimeout(450);
  zoom.after = await page.evaluate(() => visualViewport.scale);
  const animations = await page.evaluate(() => window.uiLab.snapshot().animations);
  await context.close();
  return { samples, zoom, animations };
}

async function run(browser, url) {
  const viewport = { width: 1280, height: 900 };
  const loads = [];
  for (let index = 0; index < 5; index++) {
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    await page.goto(url);
    await page.waitForFunction(() => performance.getEntriesByName('first-contentful-paint').length > 0);
    await page.waitForTimeout(5200);
    const raw = await page.evaluate(() => window.uiLab.snapshot());
    loads.push({ metrics: navigation(raw), raw });
    await context.close();
  }
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(url);
  await page.waitForFunction(() => performance.getEntriesByName('first-contentful-paint').length > 0);
  await page.evaluate(() => new Promise(resolve => setTimeout(() => {
    window.uiLab.blockMainThread();
    resolve();
  }, 0)));
  await page.waitForTimeout(5200);
  const earlyRaw = await page.evaluate(() => window.uiLab.snapshot());
  const early = { metrics: navigation(earlyRaw), raw: earlyRaw };
  await page.reload();
  await forecast(page);
  const domBefore = await page.evaluate(() => window.uiLab.snapshot().dom);
  const compare = page.locator('#compare');
  for (let i = 0; i < 10; i++) {
    await page.mouse.move(3, 3);
    await compare.hover();
    await frame(page);
    await compare.click();
    await frame(page);
  }
  const zone = page.locator('#lab7-gesture');
  await zone.scrollIntoViewIfNeeded();
  for (let i = 0; i < 10; i++) {
    const box = await zone.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await frame(page);
    await page.mouse.up();
    await frame(page);
  }
  await page.waitForTimeout(300);
  const ordinary = await page.evaluate(() => window.uiLab.snapshot());
  const scroll = { normal: [], stress: [] };
  for (let i = 0; i < 3; i++) {
    for (const [kind, stress] of [['normal', false], ['stress', true]]) {
      scroll[kind].push(await page.evaluate(flag => window.uiLab.scrollTrial(flag), stress));
    }
  }
  const client = await context.newCDPSession(page);
  const traced = await chromiumTrace(client, page);
  const afterTrace = await page.evaluate(() => window.uiLab.snapshot());
  const coverage = await auditCoverage(page);

  await page.reload();
  const memory = [];
  for (let i = 0; i <= 6; i++) {
    memory.push(await page.evaluate(() => ({
      time: performance.now(), bytes: performance.memory?.usedJSHeapSize ?? null
    })));
    if (i === 6) break;
    const remaining = await page.evaluate(target => target - performance.now(), memory[0].time + (i + 1) * 5000);
    if (i === 0) await forecast(page);
    await comparisonCycle(page);
    const wait = remaining - (await page.evaluate(() => performance.now()) - memory[i].time);
    if (wait > 0) await page.waitForTimeout(wait);
  }
  const touch = await checkTouch(browser, url);
  if (errors.length) throw new Error(errors.join('\n'));
  const result = {
    environment: { browser: browser.version(), os: os.version(), cpu: os.cpus()[0].model, viewport,
      when: new Date().toISOString(), node: process.version },
    loads, early, ordinary, scroll, trace: traced, coverage, memory, touch, domBefore,
    bundle: await bundle(), specificity: specificity(ordinary.cssSelectors), inp: eventTiming(ordinary),
    stressedTiming: eventTiming(afterTrace), afterTrace,
    latencyP75: Object.fromEntries(Object.entries(ordinary.latencies).map(([name, values]) =>
      [name, percentile(values.map(value => value.eventToFrameMs), .75)])),
    animationAudit: [...ordinary.animations, ...touch.animations.slice(1), ...afterTrace.animations.slice(1)]
  };
  await fs.writeFile(path.join(output, 'measurements.json'), JSON.stringify(result, null, 2));
  if (coverage.length !== 2 || result.animationAudit.length !== 3 || !result.loads.every(x => Number.isFinite(x.metrics.lcp))
    || early.metrics.tbt < 240 || result.inp.p75 === null || result.animationAudit.some(x => x.actualMs === null)
    || Object.values(ordinary.latencies).some(samples => samples.length !== 10)) throw new Error('Incomplete audit');
  await context.close();
}

async function main() {
  const server = await serve();
  try {
    const url = 'http://127.0.0.1:' + server.address().port + '/#forecast';
    if (process.argv.includes('--serve')) {
      console.log(url);
      return;
    }
    await fs.mkdir(output, { recursive: true });
    const options = { headless: true, args: ['--enable-precise-memory-info'] };
    if (process.env.LAB7_CHROME) options.executablePath = process.env.LAB7_CHROME;
    const browser = await chromium.launch(options);
    try {
      await run(browser, url);
      console.log('Saved results/measurements.json and results/performance-trace.json.gz');
    } finally { await browser.close(); }
  } finally { if (!process.argv.includes('--serve')) server.close(); }
}

if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { serve, forecast, comparisonCycle };

