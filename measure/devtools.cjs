'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright');
const { serve, forecast, comparisonCycle } = require('./measure.cjs');

const output = path.join(__dirname, 'results');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

async function main() {
  const server = await serve();
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'lab7-chrome-'));
  const executable = process.env.LAB7_CHROME || chromium.executablePath();
  const processHandle = spawn(executable, ['--headless=new', '--remote-debugging-port=0',
    '--remote-allow-origins=devtools://devtools', '--user-data-dir=' + profile,
    '--no-first-run', '--no-sandbox', '--disable-gpu', 'about:blank'],
    { windowsHide: true, stdio: 'ignore' });
  let browser;
  try {
    let activePort;
    for (let attempt = 0; attempt < 50 && !activePort; attempt++) {
      activePort = await fs.readFile(path.join(profile, 'DevToolsActivePort'), 'utf8').catch(() => null);
      if (!activePort) await wait(200);
    }
    if (!activePort) throw new Error('Chrome debug port unavailable');
    const port = activePort.split(/\r?\n/)[0];
    const host = '127.0.0.1:' + port;
    await wait(500);
    const meta = await (await fetch('http://' + host + '/json/version')).json();
    browser = await chromium.connectOverCDP(meta.webSocketDebuggerUrl, { timeout: 5000 });
    const context = browser.contexts()[0];
    const [page] = context.pages();
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('http://127.0.0.1:' + server.address().port + '/#forecast');
    const targets = await (await fetch('http://' + host + '/json/list')).json();
    const target = targets.find(item => item.url === page.url());
    const devtools = await context.newPage();
    await devtools.setViewportSize({ width: 1280, height: 810 });
    devtools.on('pageerror', error => console.error(error.message));
    const frontend = 'devtools://devtools/bundled/inspector.html?ws=' + host + '/devtools/page/' + target.id;
    await devtools.goto(frontend);
    await devtools.getByRole('tab', { name: 'Elements', exact: true }).waitFor({ timeout: 12000 });
    await fs.mkdir(output, { recursive: true });

    async function showView(name) {
      await devtools.evaluate(async id => {
        const { ViewManager } = await import('devtools://devtools/bundled/ui/legacy/legacy.js');
        await ViewManager.ViewManager.instance().showView(id);
      }, name);
    }

    const languageNotice = devtools.getByRole('button', { name: 'Don’t show again' });
    if (await languageNotice.isVisible()) await languageNotice.click();
    await showView('coverage');
    await Promise.all([
      page.waitForEvent('load', { timeout: 10000 }),
      devtools.getByRole('button', { name: /instrumenting coverage.*reload/i }).click({ timeout: 5000 })
    ]);
    await forecast(page);
    await comparisonCycle(page);
    await page.locator('#lab7-scroll').click();
    await page.waitForFunction(() => !document.querySelector('#lab7-scroll').disabled);
    await devtools.getByRole('button', { name: /Stop instrumenting coverage/i }).click();
    await devtools.getByRole('combobox', { name: 'Filter coverage by type' }).selectOption({ label: 'CSS' });
    const screencast = devtools.getByRole('button', { name: 'Toggle screencast' });
    await screencast.click();
    const drawer = devtools.getByRole('complementary', { name: 'Drawer' });
    await drawer.screenshot({ path: path.join(output, 'devtools-coverage.png') });

    await screencast.click();
    await showView('rendering');
    await devtools.getByRole('checkbox', { name: /Paint flashing/i }).check();
    await devtools.getByRole('checkbox', { name: /Layout Shift Regions/i }).check();
    await devtools.screenshot({ path: path.join(output, 'devtools-rendering.png') });
    const client = await context.newCDPSession(page);
    await page.locator('#compare').scrollIntoViewIfNeeded();
    await client.send('Page.captureScreenshot', { format: 'png' });
    await page.locator('#compare').click();
    const flash = await client.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
    await fs.writeFile(path.join(output, 'paint-flashing.png'), Buffer.from(flash.data, 'base64'));
    await devtools.getByRole('checkbox', { name: /Paint flashing/i }).uncheck();
    await devtools.getByRole('checkbox', { name: /Layout Shift Regions/i }).uncheck();
    await page.locator('#compare').click();
    await page.locator('#forecast-comparison').waitFor({ state: 'hidden' });

    await devtools.keyboard.press('Escape');
    await screencast.click();
    await showView('timeline');
    await devtools.getByRole('button', { name: /^Record - /i }).click();
    await comparisonCycle(page);
    await page.locator('#lab7-block').click();
    await devtools.getByRole('button', { name: /^Stop\b/i }).filter({ visible: true }).first().click();
    await devtools.getByRole('button', { name: /Save trace/ }).waitFor({ timeout: 15000 });
    await wait(2200);
    if (await devtools.getByText('Keyboard shortcuts for flame chart', { exact: true }).isVisible()) {
      await devtools.mouse.click(1252, 77);
    }
    await devtools.screenshot({ path: path.join(output, 'devtools-performance.png') });
  } finally {
    if (browser) await browser.close().catch(() => {});
    processHandle.kill();
    server.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
