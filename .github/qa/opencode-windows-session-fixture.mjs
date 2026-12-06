import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile, realpath, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, isAbsolute, join, relative } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');
const [phase, fixtureFile] = process.argv.slice(2);
const project = process.env.OPENCODE_QA_PROJECT;
const ownedRoot = await realpath(process.env.OPENCODE_QA_OWNED_ROOT);
const { getAgentLink } = await import(pathToFileURL(process.env.OPENCODE_QA_SDK_ENTRY));

async function connectService() {
  const file = join(homedir(), '.local', 'state', 'opencode', 'service.json');
  let checkpoint = 'waiting for app-owned registration';
  for (let i = 0; i < 36; i++) {
    try {
      const data = JSON.parse(await readFile(file, 'utf8'));
      checkpoint = 'registration read, checking ownership';
      assert.ok(Number.isSafeInteger(data.pid) && data.pid > 0);
      const publishedPath = execFileSync('pwsh.exe', [
        '-NoProfile', '-NonInteractive', '-Command',
        `(Get-CimInstance Win32_Process -Filter 'ProcessId=${data.pid}').ExecutablePath`,
      ], { encoding: 'utf8', timeout: 4000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
      const executable = await realpath(publishedPath);
      const withinScratch = relative(ownedRoot, executable);
      assert.ok(withinScratch && !withinScratch.startsWith('..') && !isAbsolute(withinScratch));
      assert.equal(basename(executable).toLowerCase(), 'opencode-cli.exe');
      const endpoint = new URL(data.url);
      assert.equal(endpoint.protocol, 'http:');
      assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(endpoint.hostname));
      assert.ok(typeof data.password === 'string' && data.password.length > 8);
      checkpoint = 'owned loopback process verified, checking API health';
      const headers = { Authorization: `Basic ${Buffer.from(`opencode:${data.password}`).toString('base64')}`, 'Content-Type': 'application/json' };
      const request = async (path, payload) => {
        const response = await fetch(new URL(path, endpoint), { headers, redirect: 'error', signal: AbortSignal.timeout(3000),
          ...(payload && { method: 'POST', body: JSON.stringify(payload) }) });
        assert.ok(response.ok, `${path} returned ${response.status}`);
        const body = await response.json();
        return body.data ?? body;
      };
      await request('/api/info');
      console.log(`Authenticated scratch service verified on loopback, PID ${data.pid}.`);
      return request;
    } catch {
      if (i === 35) throw new Error(`The scratch loopback service did not become healthy: ${checkpoint}.`);
    }
    await wait(1500);
  }
}

const request = await connectService();
const fixtures = [];
if (phase === 'seed') {
  for (const [phase, title] of [['warm', 'Warm Cedar Session'], ['cold', 'Cold Violet Session']]) {
    const entry = await request('/api/session', { location: { directory: project }, title });
    assert.equal(entry.title, title);
    assert.match(entry.id, /^ses[A-Za-z0-9._-]+$/u);
    const expected = `opencode://session/${entry.id}`;
    const href = getAgentLink('opencode', 'desktop', { action: 'existing-chat', target: phase === 'warm' ? entry.id : expected });
    assert.equal(href, expected);
    fixtures.push({ phase, title, id: entry.id, href });
  }
} else {
  assert.equal(phase, 'verify');
  fixtures.push(...JSON.parse(await readFile(fixtureFile, 'utf8')));
  assert.equal(fixtures.length, 2);
}
for (const item of fixtures) {
  assert.deepEqual(await request(`/api/session/${item.id}/message`), []);
}
if (phase === 'seed') await writeFile(fixtureFile, JSON.stringify(fixtures, null, 2) + '\n');
console.log(`Both isolated sessions are idle after ${phase}.`);
