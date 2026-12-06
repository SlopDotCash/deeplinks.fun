import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, open, readFile, readdir, writeFile } from 'node:fs/promises';
import { createServer as createHttpServer } from 'node:http';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const [scratch] = process.argv.slice(2);
const out = join(scratch, 'evidence');
const app = join(scratch, 'OpenClaw-2026.12.3-amd64.AppImage');
const openclaw = join(scratch, 'cli', 'node_modules', 'openclaw', 'openclaw.mjs');
const workspace = join(scratch, 'project');
const desktopState = join(process.env.HOME, '.openclaw');
const gatewayHome = join(scratch, 'gateway-home');
const state = join(gatewayHome, '.openclaw');
const stock = JSON.parse(await readFile(join(openclaw, '..', 'package.json'), 'utf8'));
assert.equal(stock.version, '2026.12.3');
const prefix = '/control-proof';
const checks = [
  {
    family: 'plugins', name: '@openclaw/discord', title: /\bDiscord\b/iu,
    path: '/plugins/ch_QG9wZW5jbGF3L2Rpc2NvcmQ',
    registry: '/api/v1/packages/%40openclaw%2Fdiscord/detail',
  },
  {
    family: 'skills', name: '@steipete/weather', title: /\bWeather\b/iu,
    path: '/skills?clawhub=%40steipete%2Fweather',
    registry: '/api/v1/skills/weather?ownerHandle=steipete',
  },
  {
    family: 'templates', name: '@jjjhenriksen/travel-copilot', title: /\bTravel\s+Copilot\b/iu,
    path: '/templates/packages/%40jjjhenriksen%2Ftravel-copilot',
    registry: '/api/v1/packages/%40jjjhenriksen%2Ftravel-copilot',
  },
];
const built = JSON.parse(await readFile(join(scratch, 'catalog-links.json'), 'utf8'));
const routes = checks.filter(({ family }) => family === 'skills').map((check) => {
  const uri = built[check.family];
  assert.equal(uri, `openclaw://${check.family}/install?name=${encodeURIComponent(check.name)}`);
  return { ...check, target: prefix + check.path, uri };
});
await mkdir(desktopState, { mode: 0o700 });
await mkdir(state, { mode: 0o700, recursive: true });

async function socketPort(listener) {
  await new Promise((resolve, reject) => listener.listen(0, '127.0.0.1', resolve).once('error', reject));
  return listener.address().port;
}

const report = {
  version: stock.version, appImageVersion: '2026.12.3', libraryVersion: '0.1.80',
  modelRequests: 0, observed: [], catalogWrites: 0,
};
const metadata = JSON.parse(await readFile(join(scratch, 'clawhub-metadata.json'), 'utf8'));
const registryReads = [];
// The stock Gateway's supported registry origin override points to an offline
// cache of public read-only metadata. No archive or mutation is served.
const catalog = createHttpServer((request, response) => {
  if (request.method !== 'GET') {
    ++report.catalogWrites;
    response.writeHead(405).end();
    return;
  }
  const route = new URL(request.url, 'http://127.0.0.1');
  route.searchParams.sort();
  const key = route.pathname + route.search;
  const cached = metadata[key];
  // Save only public API paths. The app has no account and no registry token.
  if (/^\/api\/v1\/(?:packages|skills|trending)(?:\/|\?|$)/u.test(request.url)) {
    registryReads.push({ key, cached: Boolean(cached && Object.hasOwn(metadata, key)) });
  }
  if (cached && Object.hasOwn(metadata, key)) {
    response.writeHead(200, { 'Content-Type': cached.contentType }).end(cached.body);
    return;
  }
  response.writeHead(404, { 'Content-Type': 'application/json' }).end('{"error":"not cached by read-only QA"}');
});
const catalogPort = await socketPort(catalog);
const fakeModel = createServer(socket => { report.modelRequests += 1; socket.destroy(); });
const modelPort = await socketPort(fakeModel);
const probe = createServer();
const port = await socketPort(probe);
await new Promise(resolve => probe.close(resolve));
const origin = `http://127.0.0.1:${port}`;
const token = randomBytes(32).toString('hex');
const configFile = join(state, 'openclaw.json');
const desktopEnv = {
  ...process.env,
  OPENCLAW_SKIP_CHANNELS: '1', OPENCLAW_SKIP_PROVIDERS: '1', OPENCLAW_NO_RESPAWN: '1',
  NODE_COMPILE_CACHE: join(scratch, 'node-compile-cache'),
};
const gatewayEnv = {
  ...desktopEnv, HOME: gatewayHome, OPENCLAW_STATE_DIR: state, OPENCLAW_CONFIG_PATH: configFile,
  OPENCLAW_CLAWHUB_URL: `http://127.0.0.1:${catalogPort}`,
};

// Match the vendor's saved native reconnect fixture. The app uses an ordinary
// direct Gateway profile with a private file SecretRef, separate from the server.
await writeFile(join(desktopState, 'clawhub-qa-gateway-secret'), token + '\n', { mode: 0o600 });
await writeFile(join(desktopState, 'openclaw.json'), JSON.stringify({
  secrets: { providers: { fixture: { source: 'file', path: '~/.openclaw/clawhub-qa-gateway-secret', mode: 'singleValue' } } },
  gateway: { mode: 'remote', remote: {
    transport: 'direct',
    url: origin + prefix,
    token: { source: 'file', provider: 'fixture', id: 'value' },
  } },
  desktop: { host: { enabled: false } },
}), { mode: 0o600 });

await writeFile(configFile, JSON.stringify({
  gateway: {
    mode: 'local', bind: 'loopback', port, auth: { mode: 'token', token },
    controlUi: { enabled: true, basePath: prefix },
  },
  agents: {
    defaults: { workspace, skipBootstrap: true, model: 'ollama/qwen3:0.6b' },
    entries: { 'desktop-proof': { name: 'Desktop proof', workspace, model: 'ollama/qwen3:0.6b' } },
  },
  models: { providers: { ollama: {
    baseUrl: `http://127.0.0.1:${modelPort}`, api: 'ollama',
    models: [{ id: 'qwen3:0.6b', name: 'Qwen3 0.6B local fixture' }],
  } } },
  desktop: { host: { enabled: false } },
  plugins: { enabled: false }, cron: { enabled: false }, browser: { enabled: false },
  discovery: { mdns: { mode: 'off' } },
}), { mode: 0o600 });

function command(program, args, extra = {}) {
  return spawnSync(program, args, { cwd: workspace, env: desktopEnv, encoding: 'utf8', timeout: 12_000, ...extra });
}

function checked(program, args, extra) {
  const result = command(program, args, extra);
  assert.equal(result.status, 0, `${program} ${args[0]} failed: ${(result.stderr ?? '').replaceAll(token, '[redacted]')}`);
  return result.stdout;
}

async function logged(program, args, label, env = desktopEnv) {
  const file = await open(join(scratch, `${label}.raw.log`), 'w', 0o600);
  const child = spawn(program, args, { cwd: workspace, env, stdio: ['ignore', file.fd, file.fd] });
  await file.close();
  return child;
}

async function awaitValue(description, timeout, sample) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const value = await sample();
    if (value) return value;
    await delay(1000);
  }
  assert.fail(description);
}

async function ownedApp() {
  for (const name of await readdir('/proc')) {
    if (!/^\d+$/u.test(name)) continue;
    try {
      const processEnv = (await readFile(`/proc/${name}/environ`, 'utf8')).split('\0');
      if (!processEnv.includes(`APPIMAGE=${app}`)) continue;
      const argv = (await readFile(`/proc/${name}/cmdline`, 'utf8')).split('\0').filter(Boolean);
      if (argv[0] === 'openclaw-desktop' || argv[0]?.endsWith('/openclaw-desktop')) {
        return { pid: Number(name), argv };
      }
    } catch {}
  }
  return null;
}

function capture(label, paneLeft) {
  const png = join(scratch, `${label}.png`);
  checked('scrot', ['--overwrite', png]);
  const text = checked('tesseract', [png, 'stdout', '--psm', '11']);
  if (paneLeft === undefined) return { png, text };
  const pane = checked('tesseract', [png, 'stdout', '--psm', '11', 'tsv']).split('\n')
    .map(line => line.split('\t'))
    .filter(row => row[0] === '5' && Number(row[6]) >= paneLeft && row[11])
    .map(row => row[11]).join(' ');
  return { png, text, pane };
}

const authGate = /pairing\s*link\s*is\s*no longer valid|pairing required|token mismatch|no access to this gateway|connect to a gateway/iu;
const admittedNative = (event) =>
  event.client === 'openclaw-linux' && event.mode === 'ui' && event.role === 'operator' && event.auth === 'token';
const admissions = async () => (await readFile(join(scratch, 'gateway.raw.log'), 'utf8'))
  .split('\n').filter((line) => /\bclient connected\s/u.test(line))
  .map((line) => Object.fromEntries([...line.matchAll(/\b(client|mode|role|auth)=([a-z0-9._-]+)/gu)]
    .map(([, key, value]) => [key, value])));

async function keepScreenshot(captured, label) {
  assert.ok(!captured.text.includes(token), 'Gateway secret appeared in the native frame');
  await writeFile(join(out, `${label}.png`), await readFile(captured.png));
}

let gateway;
let windowManager;
let appProcess;
try {
  const validation = command(process.execPath, [openclaw, 'config', 'validate'], { env: gatewayEnv, timeout: 95_000 });
  assert.equal(validation.status, 0, (validation.stdout + validation.stderr).replaceAll(token, '[redacted]'));
  assert.equal(command('xdg-mime', ['query', 'default', 'x-scheme-handler/openclaw']).stdout.trim(), '');
  windowManager = await logged('openbox', [], 'wm');
  const keyring = command('gnome-keyring-daemon', ['--unlock', '--components=secrets'], { input: 'temporary-hosted-fixture\n' });
  report.secretServiceExit = keyring.status;
  gateway = await logged(process.execPath, [
    openclaw, 'gateway', 'run', '--bind', 'loopback', '--port', String(port), '--verbose', '--ws-log', 'compact',
  ], 'gateway', gatewayEnv);
  report.gatewayReady = await awaitValue('The stock Gateway did not become ready', 165_000, async () => {
    const response = await fetch(`${origin}/readyz`, { signal: AbortSignal.timeout(1200) }).catch(() => null);
    return response?.ok && { http: response.status, ready: (await response.json()).ready };
  });
  const servedIndex = await fetch(origin + prefix + '/', { signal: AbortSignal.timeout(12000) });
  const uiHtml = await servedIndex.text();
  report.bundledControlUi = {
    status: servedIndex.status, sourceBuildOverride: false, indexSha256: createHash('sha256').update(uiHtml).digest('hex'),
  };
  assert.ok(servedIndex.ok && /<html[ >]/iu.test(uiHtml), 'The published Gateway did not serve its bundled Control UI');

  appProcess = await logged(app, [], 'desktop');
  report.app = await awaitValue('No stock AppImage inner desktop process appeared', 55_000, ownedApp);
  const entry = await awaitValue('AppImage did not register its own handler', 35_000, () =>
    command('xdg-mime', ['query', 'default', 'x-scheme-handler/openclaw']).stdout.trim());
  assert.match(entry, /^[A-Za-z0-9._-]+\.desktop$/u);
  const desktop = await readFile(join(process.env.XDG_DATA_HOME, 'applications', entry), 'utf8');
  assert.ok(desktop.includes(app) && desktop.includes('%u') && desktop.includes('x-scheme-handler/openclaw'));
  await writeFile(join(out, 'native-entry.txt'), desktop.split('\n').filter(line => /^(Exec|Name|MimeType)=/u.test(line)).join('\n'));

  const initial = await awaitValue('AppImage did not visibly attach to the live Control UI', 120_000, () => {
    const window = command('xdotool', ['search', '--onlyvisible', '--pid', String(report.app.pid)]);
    if (window.status !== 0) return null;
    const captured = capture('initial');
    return /main session|desktop proof|session status|chat session/iu.test(captured.text)
      ? { window: window.stdout.trim().split('\n')[0], text: captured.text } : null;
  });
  report.initial = { window: initial.window, ocr: initial.text.replaceAll(token, '[redacted]') };
  const xprops = checked('xprop', ['-id', initial.window, '_NET_WM_PID']);
  assert.match(xprops, new RegExp(`= ${report.app.pid}\\b`));
  const dimensions = checked('xdotool', ['getwindowgeometry', '--shell', initial.window]);
  const x = Number(dimensions.match(/^X=(\d+)$/mu)?.[1]);
  assert.ok(Number.isFinite(x), 'Could not measure the owned native window');
  const initialFrame = capture('initial');
  await keepScreenshot(initialFrame, 'initial');
  report.initial.gatewayAdmissions = await admissions();
  const routeLog = join(out, 'observed-http-paths.txt');
  for (const { family, target, uri, title, registry } of routes) {
    const before = await readFile(routeLog, 'utf8').catch(() => '');
    assert.ok(!before.split('\n').includes(target), `unexpected prior request for ${target}`);
    const beforeAuth = (await admissions()).length;
    const beforeRegistry = registryReads.length;
    checked('gio', ['open', uri]);
    await awaitValue(`No exact gateway request after GIO dispatched ${uri}`, 50_000, async () => {
      const observed = await readFile(routeLog, 'utf8').catch(() => '');
      return observed.split('\n').includes(target);
    });
    const observation = { family, target, uri, exactGatewayPath: true, sameApp: (await ownedApp())?.pid === report.app.pid };
    report.observed.push(observation);
    assert.equal(observation.sameApp, true);
    const label = `review-${family}`;
    const deadline = Date.now() + 42_000;
    do {
      const frame = capture(label, x + 325);
      observation.gatewayAdmissions = (await admissions()).slice(beforeAuth);
      observation.nativeGatewayAuth = observation.gatewayAdmissions.some(admittedNative);
      observation.exactRegistryRead = registryReads.slice(beforeRegistry)
        .some((event) => event.cached && event.key === registry);
      observation.authGate = authGate.test(frame.text);
      observation.visibleTitle = title.test(frame.pane);
      observation.visibleExactAuthor = /steipete/iu.test(frame.pane);
      // The old review run showed a small white Add label that sparse whole-window OCR missed.
      // Capture the signed app-owned window itself and read the enlarged right-hand action area.
      if (observation.visibleTitle && observation.visibleExactAuthor) {
        const crop = join(scratch, "owned-action-area.png");
        checked("scrot", ["--overwrite", "--window", initial.window, crop]);
        checked("convert", [crop, "-gravity", "NorthEast", "-crop", "300x245+0+0", "+repage", "-resize", "300%",
          "-colorspace", "Gray", "-auto-level", crop]);
        observation.actionAreaText = checked("tesseract", [crop, "stdout", "--psm", "11"]).replaceAll(token,"[redacted]");
      }
      observation.visibleAdd = /\bAdd\b/iu.test(frame.pane + " " + (observation.actionAreaText ?? ""));
      observation.pane = frame.pane.replaceAll(token, '[redacted]');
      await keepScreenshot(frame, label);
      if (observation.authGate || (observation.nativeGatewayAuth && observation.exactRegistryRead && observation.visibleTitle && observation.visibleExactAuthor)) break;
      await delay(1500);
    } while (Date.now() < deadline);
    assert.equal((await ownedApp())?.pid, report.app.pid, 'the embedded app changed unexpectedly');
    assert.ok(!observation.authGate, 'Catalog navigation hit an explicit Gateway authentication gate');
  }
  assert.equal(report.modelRequests, 0);
  assert.equal(report.catalogWrites, 0);
  assert.equal(report.observed.length, 1);
  assert.ok(report.observed.every((result) => result.nativeGatewayAuth && result.exactRegistryRead && result.visibleTitle && result.visibleExactAuthor),
    'The published Gateway Skills page did not visibly render the exact Weather item');
  console.log('Stock GIO opened the exact Weather review in the native AppImage using the published stable Gateway’s bundled Control UI.');

} finally {
  fakeModel.close();
  catalog.close();
  const remaining = await ownedApp();
  if (remaining) {
    try { process.kill(remaining.pid, 'SIGTERM'); } catch {}
  }
  for (const child of [appProcess, gateway, windowManager]) child?.kill('SIGTERM');
  report.gatewayAdmissions = await admissions().catch(() => []);
  report.registryReads = registryReads;
  await writeFile(join(out, 'proof.json'), JSON.stringify(report, null, 2));
}
