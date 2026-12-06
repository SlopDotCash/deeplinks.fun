import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as wait } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const [mode, scratch, workspace] = process.argv.slice(2);
const sdk = join(scratch, 'package');
assert.equal(JSON.parse(readFileSync(join(sdk, 'package.json'), 'utf8')).version, '0.1.88');
const { getAgentLink } = await import(pathToFileURL(join(sdk, 'dist', 'index.js')));
const sessionLink = target => getAgentLink('kimi-code', 'desktop', { action: 'existing-chat', target });

if (mode === 'workspace-link') {
  const url = getAgentLink('kimi-code', 'desktop', { directory: workspace });
  assert.equal(new URL(url).searchParams.get('root'), workspace);
  console.log(JSON.stringify({ url }));
  process.exit(0);
}

const cli = readFileSync(join(scratch, 'cli-path.txt'), 'utf8').trim();
const fixturesFile = join(scratch, 'fixtures.json');
const origin = 'http://127.0.0.1:41761';
const child = spawn(cli, ['web', '--host', '127.0.0.1', '--port', '41761', '--json', '--no-open'],
  { cwd: workspace, env: process.env, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
const closed = new Promise(resolve => child.once('close', resolve));
const ready = new Promise((resolve, reject) => {
  const lines = createInterface({ input: child.stdout });
  lines.on('line', line => {
    let info;
    try { info = JSON.parse(line); } catch { return; }
    if (info.origin === origin && typeof info.token === 'string' && info.token.length > 16) resolve(info.token);
  });
  child.once('error', reject);
  child.once('exit', () => reject(new Error('The official CLI exited before starting its loopback API')));
});

try {
  const token = await Promise.race([ready, wait(24000, null, { ref: false })]);
  assert.ok(token, 'The official CLI did not issue a local API token');
  async function request(path, body) {
    const response = await fetch(new URL(path, origin), {
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      redirect: 'error', signal: AbortSignal.timeout(8000),
      ...(body && { method: 'POST', body: JSON.stringify(body) }),
    });
    const payload = await response.json();
    assert.ok(response.ok && payload.data, 'The official local CLI API did not succeed for ' + path);
    return payload.data;
  }
  async function assertNoTurns(id) {
    const data = await request('/api/v1/sessions/' + id + '/agents/main/turns');
    assert.deepEqual(Array.isArray(data) ? data : data.turns, []);
  }

  if (mode === 'seed') {
    const result = [];
    for (const title of ['North Loom Session', 'Quartz Hill Session']) {
      const entry = await request('/api/v1/sessions', { workspace_root: workspace, title });
      assert.equal(entry.title, title);
      assert.match(entry.id, /^[A-Za-z0-9_-]{1,128}$/u);
      await assertNoTurns(entry.id);
      const expected = 'kimi-code://sessions/' + entry.id;
      const url = sessionLink(result.length === 0 ? entry.id : expected);
      assert.equal(url, expected);
      result.push({ id: entry.id, title, url, turnsBefore: 0 });
    }
    assert.notEqual(result[0].id, result[1].id);
    writeFileSync(fixturesFile, JSON.stringify(result));
    console.log(JSON.stringify({ sessions: result }));
  } else {
    assert.equal(mode, 'audit');
    const saved = JSON.parse(readFileSync(fixturesFile, 'utf8'));
    for (const row of saved) {
      const entry = await request('/api/v1/sessions/' + row.id);
      assert.equal(entry.title, row.title);
      await assertNoTurns(row.id);
      row.turnsAfter = 0;
    }
    console.log(JSON.stringify({ sessions: saved }));
  }
} finally {
  child.kill();
  await Promise.race([closed, wait(5000, null, { ref: false })]);
}
