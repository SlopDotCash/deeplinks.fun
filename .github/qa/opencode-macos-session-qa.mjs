import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { getAgentLink } from '../../dist/index.js';

assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');
const scratch = await realpath(join(process.env.RUNNER_TEMP, 'opencode-macos-session'));
const profile = join(scratch, 'profile');
const evidence = join(scratch, 'evidence');
const app = join(scratch, 'OpenCode.app');
const observer = join(scratch, 'observe');
const run = (file, args, timeout = 15000) => execFileSync(file, args, { encoding: 'utf8', timeout }).trim();
const executable = run('/usr/bin/plutil', ['-extract', 'CFBundleExecutable', 'raw', join(app, 'Contents/Info.plist')]);
const binary = join(app, 'Contents/MacOS', executable);
const appPid = () => run('/bin/ps', ['-axww', '-o', 'pid=,command=']).split('\n').flatMap(line => {
  const [, pid, command] = /^\s*(\d+)\s+(.*)$/u.exec(line) ?? [];
  return command === binary || command?.startsWith(binary + ' ') ? [Number(pid)] : [];
})[0];
const environment = ['--env', `OPENCODE_DESKTOP_TEST_ROOT=${profile}`];
for (const name of ['OPENCODE_DISABLE_AUTOUPDATE', 'OPENCODE_DISABLE_MODELS_FETCH', 'OPENCODE_DISABLE_FREE_MODELS', 'OPENCODE_DISABLE_DEFAULT_PLUGINS']) {
  environment.push('--env', `${name}=1`);
}
for (const name of ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'GOOGLE_API_KEY', 'OPENCODE_API_KEY']) {
  environment.push('--env', `${name}=`);
}
const proof = { deployments: [], fixture: [], providerInvoked: false, accountUsed: false };
const strip = value => value.normalize('NFC').replace(/\s+/gu, '');
const fixtureDir = join(scratch, 'Session Fixture');
await mkdir(fixtureDir);
run('/usr/bin/git', ['-C', fixtureDir, 'init', '-q']);
run('/usr/bin/git', ['-C', fixtureDir, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--allow-empty', '-qm', 'Initialize idle session fixture']);

async function connectService() {
  const file = join(profile, 'state/opencode/service.json');
  for (let attempt = 0; attempt < 40; attempt++) {
    try {
      const data = JSON.parse(await readFile(file, 'utf8'));
      const endpoint = new URL(data.url);
      assert.equal(endpoint.protocol, 'http:');
      assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(endpoint.hostname));
      const password = data.password;
      assert.ok(typeof password === 'string' && password.length > 8);
      const headers = { Authorization: `Basic ${Buffer.from(`opencode:${password}`).toString('base64')}`, 'Content-Type': 'application/json' };
      const request = async (path, payload) => {
        const response = await fetch(new URL(path, endpoint), { headers, redirect: 'error', signal: AbortSignal.timeout(4000),
          ...(payload && { method: 'POST', body: JSON.stringify(payload) }) });
        assert.ok(response.ok, `${path} returned ${response.status}`);
        const body = await response.json();
        return body.data ?? body;
      };
      await request('/api/info');
      return request;
    } catch (error) {
      if (attempt === 39) { proof.serviceCheckError = String(error).slice(0, 300); throw new Error('Isolated loopback service unavailable'); }
    }
    await wait(1500);
  }
}

async function waitForNative(title, name) {
  const screenshot = join(evidence, `${name}.png`);
  for (let attempt = 0; attempt < 35; attempt++) {
    await wait(1500);
    const pid = appPid();
    if (!pid) continue;
    const window = run(observer, ['frontmost', String(pid)]);
    if (!window) continue;
    const latest = join(evidence, 'latest.png');
    run('/usr/sbin/screencapture', ['-x', '-o', '-l', window, latest]);
    const visible = run(observer, ['recognize', latest], 20000);
    await writeFile(join(evidence, 'latest-ocr.txt'), visible + '\n');
    const text = strip(visible).toLowerCase();
    if (!text.includes(strip(title).toLowerCase()) || !text.includes('askanything')) continue;
    await copyFile(latest, screenshot);
    return { pid, window, visible, file: `${name}.png` };
  }
  throw new Error(`The native ${name} window did not show the expected saved session and empty composer`);
}

try {
  run('/usr/bin/swiftc', ['.github/qa/opencode-observe.swift', '-o', observer], 90000);
  const sample = getAgentLink('opencode', 'desktop', { action: 'existing-chat', target: 'ses_fixture' });
  proof.handler = run(observer, ['resolve', sample]);
  assert.equal(await realpath(proof.handler), app);
  assert.equal(appPid(), undefined);
  run('/usr/bin/open', ['-a', app, ...environment]);
  let request = await connectService();
  for (const title of ['Warm Cedar Session', 'Cold Violet Session']) {
    const item = await request('/api/session', { location: { directory: fixtureDir }, title });
    assert.equal(item.title, title);
    assert.match(item.id, /^ses[A-Za-z0-9._-]+$/u);
    proof.fixture.push({ title, id: item.id });
    assert.deepEqual(await request(`/api/session/${item.id}/message`), []);
  }
  for (const [index, phase] of ['warm', 'cold'].entries()) {
    const item = proof.fixture[index];
    const expected = `opencode://session/${item.id}`;
    const href = getAgentLink('opencode', 'desktop', { action: 'existing-chat', target: index ? expected : item.id });
    assert.equal(href, expected);
    const previous = appPid();
    assert.ok(previous, 'The installed app was absent before the phase');
    if (phase === 'cold') {
      process.kill(previous, 'SIGTERM');
      for (let attempt = 0; appPid() && attempt < 40; attempt++) await wait(500);
      assert.equal(appPid(), undefined, 'The app still ran before cold dispatch');
    }
    const beforeDispatch = appPid() ?? null;
    const step = { phase, href, beforeDispatch };
    proof.deployments.push(step);
    run('/usr/bin/open', [...environment, href]);
    step.screen = await waitForNative(item.title, phase);
    if (phase === 'cold') assert.notEqual(step.screen.pid, previous);
    else assert.equal(step.screen.pid, beforeDispatch);
  }
  request = await connectService();
  for (const item of proof.fixture) assert.deepEqual(await request(`/api/session/${item.id}/message`), []);
  proof.messageCounts = [0, 0];
  proof.passed = true;
} catch (error) {
  proof.error = error.message;
  throw error;
} finally {
  await writeFile(join(evidence, 'sessions-native.json'), JSON.stringify(proof, null, 2) + '\n');
  const pid = appPid();
  if (pid) process.kill(pid, 'SIGTERM');
}
