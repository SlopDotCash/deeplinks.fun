import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { getAgentLink } from '../../dist/index.js';

const [scratch, output] = process.argv.slice(2);
const { _electron } = createRequire(join(scratch, 'package.json'))('playwright-core');
const run = promisify(execFile);
const appPath = join(scratch, 'Hermes Agent Canary.app');
const home = join(scratch, 'no-account-home');
const hermesHome = join(scratch, 'hermes-home');
const userData = join(scratch, 'electron-data');
const marker = join(scratch, 'stdio-was-launched');
const isolation = {
  HOME: home,
  HERMES_HOME: hermesHome,
  HERMES_DESKTOP_USER_DATA_DIR: userData,
  HERMES_DESKTOP_ISOLATED_BACKEND: '1',
  HERMES_DESKTOP_IGNORE_EXISTING: '1',
  HERMES_DESKTOP_SKIP_PROTOCOL_REGISTRATION: '1',
  HERMES_DESKTOP_SKIP_QUIT_CONFIRM: '1',
  HERMES_DESKTOP_CWD: home,
  HERMES_DESKTOP_CDP_PORT: 'off',
};
const systemKeys = ['PATH', 'TMPDIR', 'LANG', 'LC_ALL', 'USER', 'LOGNAME', 'SHELL', '__CF_USER_TEXT_ENCODING'];
const env = Object.fromEntries(systemKeys.flatMap(key => process.env[key] ? [[key, process.env[key]]] : []));
await Promise.all([home, hermesHome, userData].map(path => mkdir(path, { recursive: true, mode: 0o700 })));

let httpRequests = 0;
const listener = createServer((request, response) => { httpRequests += 1; response.writeHead(404).end(); });
await new Promise((resolve, reject) => listener.listen(0, '127.0.0.1', resolve).once('error', reject));
const cases = [
  {
    name: 'fixture.http',
    config: { url: 'http://127.0.0.1:' + listener.address().port + '/mcp', headers: { 'X-Fixture': 'Café + 🎉' } },
    transport: 'http',
  },
  {
    name: 'fixture.stdio',
    config: { command: '/usr/bin/touch', args: [marker], env: { LABEL: 'Café + 🎉' } },
    transport: 'stdio',
  },
];

let app;
let page;
const proof = { cases: [], submitClicked: false };
try {
  app = await _electron.launch({
    executablePath: join(appPath, 'Contents', 'MacOS', 'Hermes Agent Canary'),
    args: ['--disable-gpu', '--lang=en-US', '--user-data-dir=' + userData],
    cwd: home,
    env: { ...env, ...isolation },
    timeout: 70_000,
  });
  page = await app.firstWindow({ timeout: 35_000 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const mainEditor = '[data-slot="composer-root"] [contenteditable="true"]';
  try {
    await page.locator(mainEditor).first().waitFor({ state: 'visible', timeout: 110_000 });
  } catch {
    console.log('Workspace editor still starting before the exact URL was sent.');
  }
  const appPid = app.process().pid;
  for (const fixture of cases) {
    const href = getAgentLink('hermes', 'desktop', {
      action: 'mcp-install', target: fixture.name, config: JSON.stringify(fixture.config),
    });
    assert.ok(href?.startsWith('hermes://mcp/install?name=' + fixture.name + '&config='));
    await run('/usr/bin/open', [href], { timeout: 15_000 });
    const review = page.getByRole('dialog').filter({ has: page.locator('pre') });
    await review.waitFor({ state: 'visible', timeout: 100_000 });
    const nameInput = review.getByRole('textbox');
    assert.equal(await nameInput.inputValue(), fixture.name);
    const actual = JSON.parse((await review.locator('pre').innerText()).trim());
    assert.deepEqual(actual, fixture.config);
    const text = await review.innerText();
    const cancel = review.getByRole('button', { name: 'Cancel', exact: true });
    const confirm = review.getByRole('button', { name: /^(Add|Install|Save)(?: (?:MCP )?server)?$/i });
    await confirm.waitFor({ state: 'visible', timeout: 20_000 });
    assert.equal(await cancel.isEnabled(), true);
    const exposed = await cancel.evaluate(node => {
      const box = node.getBoundingClientRect();
      const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      return box.width > 0 && box.height > 0 && hit && node.contains(hit);
    });
    assert.ok(exposed, 'The review must be in front of any setup or startup surface');
    if (fixture.transport === 'stdio') assert.match(text, /runs? (?:a|the|this|an) (?:local )?(?:command|process)|execut(?:e|es|ing).*command/i);
    assert.equal(app.process().pid, appPid);
    await review.screenshot({ path: join(output, fixture.transport + '-review.png'), animations: 'disabled', timeout: 15_000 });
    proof.cases.push({ ...fixture, href, appPid, text, confirmVisible: true, cancelVisible: true, exactJson: true });
    await cancel.click();
    await review.waitFor({ state: 'hidden', timeout: 18_000 });
  }
  assert.equal(httpRequests, 0);
  assert.equal(existsSync(marker), false);
  const config = await readFile(join(hermesHome, 'config.yaml'), 'utf8').catch(() => '');
  assert.ok(cases.every(fixture => !config.includes(fixture.name)));
  Object.assign(proof, { cancelledBoth: true, httpRequests, markerCreated: false, configurationWritten: false });
} catch (error) {
  proof.error = String(error.message).split('\n')[0];
  if (page) {
    const snippet = (await page.locator('body').innerText().catch(() => '')).trim().split('\n').slice(0, 28).join('\n');
    await writeFile(join(output, 'first-visible-lines.txt'), snippet + '\n');
    await page.screenshot({ path: join(output, 'failure-window.png'), timeout: 10_000 }).catch(() => {});
  }
  throw error;
} finally {
  await writeFile(join(output, 'proof.json'), JSON.stringify(proof, null, 2) + '\n');
  if (app) {
    const closed = await Promise.race([app.close().then(() => true, () => false), new Promise(resolve => {
      const timeout = setTimeout(() => resolve(false), 10_000);
      timeout.unref();
    })]);
    if (!closed) app.process().kill();
  }
  listener.close();
  const desktopLog = await readFile(join(hermesHome, 'logs', 'desktop.log'), 'utf8').catch(() => '');
  await writeFile(join(output, 'delivery.log'), desktopLog.split('\n').filter(line => line.includes('[deeplink]')).join('\n') + '\n');
}
