import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { createServer as createTcpServer } from 'node:net';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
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
const payload = join(appPath, 'Contents', 'Resources', 'agent-payload');
const sessionToken = randomBytes(40).toString('base64url');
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
  PYTHONPATH: join(payload, 'hermes-agent'),
  PYTHONNOUSERSITE: '1',
  PYTHONDONTWRITEBYTECODE: '1',
};
const systemKeys = ['PATH', 'TMPDIR', 'LANG', 'LC_ALL', 'USER', 'LOGNAME', 'SHELL', '__CF_USER_TEXT_ENCODING'];
const env = Object.fromEntries(systemKeys.flatMap(key => process.env[key] ? [[key, process.env[key]]] : []));
await Promise.all([home, hermesHome, userData].map(path => mkdir(path, { recursive: true, mode: 0o700 })));

const mcpRequests = [];
const modelRequests = [];
const listener = createServer((request, response) => {
  mcpRequests.push({ method: request.method, path: request.url });
  response.writeHead(404).end();
});
const modelListener = createServer((request, response) => {
  modelRequests.push({ method: request.method, path: request.url });
  if (request.method === 'GET' && request.url === '/v1/models') {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ object: 'list', data: [{ id: 'hermes-link-fixture', object: 'model' }] }));
    return;
  }
  response.writeHead(404).end();
});
await Promise.all([listener, modelListener].map(server => new Promise((resolve, reject) =>
  server.listen(0, '127.0.0.1', resolve).once('error', reject))));
const freeGatewayPort = createTcpServer();
await new Promise((resolve, reject) => freeGatewayPort.listen(0, '127.0.0.1', resolve).once('error', reject));
const gatewayPort = freeGatewayPort.address().port;
await new Promise(resolve => freeGatewayPort.close(resolve));
const gatewayOrigin = 'http://127.0.0.1:' + gatewayPort;
const modelOrigin = 'http://127.0.0.1:' + modelListener.address().port;
await writeFile(join(hermesHome, 'config.yaml'), [
  'model:', '  provider: custom', '  default: hermes-link-fixture', '  base_url: ' + modelOrigin + '/v1', '  context_length: 4096', '',
].join('\n'), { mode: 0o600 });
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
let gateway;
const proof = { cases: [], submitClicked: false };
try {
  const sandbox = '(version 1) (allow default) (deny network*) (allow network-bind (local ip "localhost:*")) (allow network-inbound (local ip "localhost:*")) (allow network-outbound (remote ip "localhost:*")) (allow network* (local unix-socket))';
  gateway = spawn('/usr/bin/sandbox-exec', ['-p', sandbox, join(payload, 'bin', 'hermes'), 'serve', '--host', '127.0.0.1', '--port', String(gatewayPort)], {
    cwd: home,
    env: { ...env, ...isolation, HERMES_DESKTOP: '1', HERMES_DASHBOARD_SESSION_TOKEN: sessionToken },
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let startupLog = '';
  for (const stream of [gateway.stdout, gateway.stderr]) {
    stream.on('data', chunk => { startupLog = (startupLog + chunk).slice(-5000); });
  }
  const gatewayReady = Date.now() + 150_000;
  while (!proof.gatewayAuth && Date.now() < gatewayReady && gateway.exitCode === null) {
    const url = gatewayOrigin + '/api/profiles';
    const headers = { 'X-Hermes-Session-Token': sessionToken };
    const authorized = await fetch(url, { headers, signal: AbortSignal.timeout(2000) }).catch(() => null);
    if (authorized?.ok) {
      await authorized.body?.cancel();
      const anonymous = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(2000) });
      await anonymous.body?.cancel();
      assert.equal(anonymous.status, 401);
      proof.gatewayAuth = { authorized: authorized.status, anonymous: anonymous.status };
      break;
    }
    await authorized?.body?.cancel();
    await delay(500);
  }
  assert.ok(proof.gatewayAuth, startupLog.replaceAll(sessionToken, '[redacted]').slice(-1600));

  app = await _electron.launch({
    executablePath: join(appPath, 'Contents', 'MacOS', 'Hermes Agent Canary'),
    args: ['--disable-gpu', '--lang=en-US', '--user-data-dir=' + userData],
    cwd: home,
    env: { ...env, ...isolation, HERMES_DESKTOP_REMOTE_URL: gatewayOrigin, HERMES_DESKTOP_REMOTE_TOKEN: sessionToken },
    timeout: 70_000,
  });
  page = await app.firstWindow({ timeout: 35_000 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const mainEditor = '[data-slot="composer-root"] [contenteditable="true"]';
  const noStartupOverlay = () => page.waitForFunction(() => ![...document.querySelectorAll('div,span')].some(node => {
    if (node.children.length || !/^connecting(?:…|\.{3})?$/i.test(node.textContent?.trim() ?? '')) return false;
    const box = node.getBoundingClientRect();
    const style = getComputedStyle(node);
    return box.width > 0 && box.height > 0 && style.visibility === 'visible' && style.opacity !== '0';
  }), null, { timeout: 60_000 });
  await noStartupOverlay();
  const skip = page.getByRole('button', { name: "I'll choose a provider later", exact: true }).first();
  if (await skip.isVisible()) {
    await skip.click();
    proof.dismissedOptionalProviderSetup = true;
  }
  await page.locator(mainEditor).first().waitFor({ state: 'visible', timeout: 40_000 });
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
    await noStartupOverlay();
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
  assert.deepEqual(mcpRequests, []);
  assert.equal(existsSync(marker), false);
  const config = await readFile(join(hermesHome, 'config.yaml'), 'utf8').catch(() => '');
  assert.ok(cases.every(fixture => !config.includes(fixture.name)));
  Object.assign(proof, { cancelledBoth: true, markerCreated: false, configurationWritten: false });
} catch (error) {
  proof.error = String(error.message).replaceAll(sessionToken, '[redacted]').split('\n')[0];
  if (page) {
    const snippet = (await page.locator('body').innerText().catch(() => '')).trim().split('\n').slice(0, 28).join('\n');
    await writeFile(join(output, 'first-visible-lines.txt'), snippet + '\n');
    await page.screenshot({ path: join(output, 'failure-window.png'), timeout: 10_000 }).catch(() => {});
  }
  throw error;
} finally {
  Object.assign(proof, { mcpRequests, modelRequests });
  await writeFile(join(output, 'proof.json'), JSON.stringify(proof, null, 2) + '\n');
  if (app) {
    const closed = await Promise.race([app.close().then(() => true, () => false), new Promise(resolve => {
      const timeout = setTimeout(() => resolve(false), 10_000);
      timeout.unref();
    })]);
    if (!closed) app.process().kill();
  }
  if (gateway && gateway.exitCode === null && gateway.signalCode === null) {
    try { process.kill(-gateway.pid, 'SIGTERM'); } catch {}
  }
  listener.close();
  modelListener.close();
  const desktopLog = await readFile(join(hermesHome, 'logs', 'desktop.log'), 'utf8').catch(() => '');
  await writeFile(join(output, 'delivery.log'), desktopLog.split('\n').filter(line => line.includes('[deeplink]')).join('\n') + '\n');
}
