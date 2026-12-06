import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as wait } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');
const scratch = realpathSync(join(process.env.RUNNER_TEMP, 'kimi-code-mac-qa'));
const evidence = join(scratch, 'evidence');
const workspace = join(scratch, 'Empty Kimi QA Project');
const profile = join(scratch, 'profile');
const cliHome = join(scratch, 'state');
const observer = join(scratch, 'observe');
const cli = realpathSync(readFileSync(join(scratch, 'cli-path.txt'), 'utf8').trim());
const app = realpathSync(readFileSync(join(scratch, 'app-path.txt'), 'utf8').trim());
const run = (file, args, timeout = 14000) => execFileSync(file, args, { encoding: 'utf8', timeout }).trim();
const binary = join(app, 'Contents', 'MacOS', run('/usr/bin/plutil', ['-extract', 'CFBundleExecutable', 'raw', join(app, 'Contents', 'Info.plist')]));
const sdk = join(scratch, 'package');
const libraryVersion = JSON.parse(readFileSync(join(sdk, 'package.json'), 'utf8')).version;
assert.equal(libraryVersion, '0.1.87');
const { getAgentLink } = await import(pathToFileURL(join(sdk, 'dist', 'index.js')));
const link = target => getAgentLink('kimi-code', 'desktop', { action: 'existing-chat', target });
const proof = { desktopVersion: '1.6.0', libraryVersion, accountUsed: false, promptSubmitted: false, sessions: [] };
for (const dir of [workspace, profile, cliHome]) mkdirSync(dir);

const cleanEnv = {
  ...process.env, KIMI_CODE_HOME: cliHome, KIMI_DISABLE_TELEMETRY: '1',
  KIMI_DESKTOP_NO_SHELL_ENV: '1', XDG_CONFIG_HOME: profile,
};
for (const key of ['KIMI_API_KEY', 'MOONSHOT_API_KEY', 'ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'GH_TOKEN', 'GITHUB_TOKEN']) {
  delete cleanEnv[key];
}

function appPid() {
  return run('/bin/ps', ['-axww', '-o', 'pid=,command=']).split('\n').flatMap(line => {
    const [, pid, command] = /^\s*(\d+)\s+(.*)$/u.exec(line) ?? [];
    if (command !== binary && !command?.startsWith(binary + ' ')) return [];
    return [Number(pid)];
  })[0];
}

async function withCli(task) {
  const child = spawn(cli, ['web', '--host', '127.0.0.1', '--port', '41761', '--json', '--no-open'],
    { cwd: workspace, env: cleanEnv, stdio: ['ignore', 'pipe', 'ignore'] });
  const exits = new Promise(resolve => child.once('exit', resolve));
  const origin = 'http://127.0.0.1:41761';
  const listening = new Promise((resolve, reject) => {
    const lines = createInterface({ input: child.stdout });
    lines.on('line', line => {
      let info;
      try { info = JSON.parse(line); } catch { return; }
      if (info.origin === origin && typeof info.token === 'string' && info.token.length > 16) resolve(info.token);
    });
    child.once('error', reject);
    child.once('exit', () => reject(new Error('The official CLI exited before its loopback API was ready')));
  });
  try {
    const token = await Promise.race([listening, wait(23000, null)]);
    assert.ok(token, 'The official CLI did not start its local server');
    const request = async (path, body) => {
      const response = await fetch(new URL(path, origin), {
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        redirect: 'error', signal: AbortSignal.timeout(8000),
        ...(body && { method: 'POST', body: JSON.stringify(body) }),
      });
      const envelope = await response.json();
      assert.ok(response.ok && envelope.data, 'The local CLI API failed for ' + path);
      return envelope.data;
    };
    return await task(request);
  } finally {
    if (child.exitCode === null) child.kill('SIGTERM');
    await Promise.race([exits, wait(4000)]);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
  }
}

async function assertNoTurns(request, id) {
  const data = await request('/api/v1/sessions/' + id + '/agents/main/turns');
  assert.deepEqual(Array.isArray(data) ? data : data.turns, []);
}

async function stopNative() {
  const pid = appPid();
  if (pid) process.kill(pid, 'SIGTERM');
  for (let attempt = 0; appPid() && attempt < 30; attempt++) await wait(400);
  assert.equal(appPid(), undefined);
}

const normalize = text => text.toLowerCase().replace(/[^a-z]/g, '');
async function awaitSession(saved, phase) {
  const file = join(evidence, phase + '-latest.png');
  for (let attempt = 0; attempt < 34; attempt++) {
    await wait(1200);
    const pid = appPid();
    if (!pid) continue;
    const windowId = run(observer, ['frontmost', String(pid)]);
    if (!windowId) continue;
    run('/usr/sbin/screencapture', ['-x', '-o', '-l', windowId, file]);
    const visible = run(observer, ['recognize', file]);
    writeFileSync(join(evidence, phase + '-latest-text.txt'), visible + '\n');
    if (phase === 'scratch-setup' && /Trust this project/i.test(visible) && /Reject/i.test(visible) && !proof.trustedScratchProject) {
      assert.deepEqual(readdirSync(workspace), []);
      if (run(observer, ['click', file, 'Trust project', windowId])) {
        proof.trustedScratchProject = true;
        copyFileSync(file, join(evidence, 'trust-empty-scratch.png'));
      }
      continue;
    }
    if (phase === 'scratch-setup' && /Welcome to Kimi Code/i.test(visible) && /Skip/i.test(visible) && !proof.skippedWelcome) {
      proof.skippedWelcome = Boolean(run(observer, ['click', file, 'Skip', windowId]));
      continue;
    }
    if ((saved && !normalize(visible).includes(normalize(saved.title))) || !/reference files/i.test(visible)
      || !/Empty Kimi QA Project/i.test(visible) || !/Not signed in/i.test(visible)) continue;
    copyFileSync(file, join(evidence, phase + '-session.png'));
    return { pid, windowId, visible, filename: phase + '-session.png' };
  }
  throw new Error('The ' + phase + ' window did not show the seeded session and blank composer');
}

try {
  proof.cliVersion = run(cli, ['--version']);
  assert.match(proof.cliVersion, /\b2\.9\.0\b/);
  run('/usr/bin/swiftc', ['.github/qa/kimi-code-macos-observe.swift', '-o', observer], 95000);
  proof.stage = 'seed two idle sessions in the official loopback API';
  await withCli(async request => {
    for (const title of ['North Loom Session', 'Quartz Hill Session']) {
      const entry = await request('/api/v1/sessions', { workspace_root: workspace, title });
      assert.equal(entry.title, title);
      assert.match(entry.id, /^[A-Za-z0-9_-]{1,128}$/u);
      await assertNoTurns(request, entry.id);
      proof.sessions.push({ id: entry.id, title, turnsBefore: 0 });
    }
  });
  const [north, quartz] = proof.sessions;
  assert.notEqual(north.id, quartz.id);
  proof.stage = 'prepare only the explicitly addressed empty scratch workspace';
  const coldUri = link(north.id);
  assert.equal(coldUri, 'kimi-code://sessions/' + north.id);
  proof.stockHandler = run(observer, ['resolve', coldUri]);
  assert.equal(realpathSync(proof.stockHandler), app);
  assert.equal(appPid(), undefined);
  const env = [
    '--env', 'KIMI_CODE_HOME=' + cliHome, '--env', 'KIMI_DISABLE_TELEMETRY=1',
    '--env', 'KIMI_DESKTOP_NO_SHELL_ENV=1', '--env', 'XDG_CONFIG_HOME=' + profile,
  ];
  const scratchUri = getAgentLink('kimi-code', 'desktop', { directory: workspace });
  assert.equal(new URL(scratchUri).searchParams.get('root'), workspace);
  proof.scratchSetup = { url: scratchUri };
  run('/usr/bin/open', [...env, scratchUri]);
  proof.scratchSetup.screen = await awaitSession(null, 'scratch-setup');
  const records = run('/usr/bin/find', [cliHome, '-path', '*/workspace-trust/*.json', '-type', 'f']).split('\n').filter(Boolean);
  proof.trustRoots = records.map(file => realpathSync(JSON.parse(readFileSync(file, 'utf8')).root));
  assert.deepEqual(proof.trustRoots, [workspace]);
  await stopNative();

  proof.stage = 'cold LaunchServices default-handler dispatch';
  proof.cold = { url: coldUri, processAbsentBeforeDispatch: true };
  run('/usr/bin/open', [...env, coldUri]);
  proof.cold.dispatchAccepted = true;
  proof.cold.screen = await awaitSession(north, 'cold');

  proof.stage = 'warm LaunchServices dispatch using a copied-format link';
  const warmUri = 'kimi-code://sessions/' + quartz.id;
  assert.equal(link(warmUri), warmUri);
  proof.warm = { url: warmUri, pidBeforeDispatch: appPid() };
  assert.equal(proof.warm.pidBeforeDispatch, proof.cold.screen.pid);
  run('/usr/bin/open', [warmUri]);
  proof.warm.dispatchAccepted = true;
  await wait(2400);
  proof.warm.screen = await awaitSession(quartz, 'warm');
  assert.equal(proof.warm.screen.pid, proof.cold.screen.pid);
  assert.equal(proof.warm.screen.windowId, proof.cold.screen.windowId);
  await stopNative();

  proof.stage = 'audit original sessions for zero turns';
  await withCli(async request => {
    for (const session of proof.sessions) {
      const current = await request('/api/v1/sessions/' + session.id);
      assert.equal(current.title, session.title);
      await assertNoTurns(request, session.id);
      session.turnsAfter = 0;
    }
  });
  assert.deepEqual(readdirSync(workspace), []);
  proof.workspaceStayedEmpty = true;
  proof.stage = 'complete';
} catch (error) {
  proof.error = error.message;
  try { run('/usr/sbin/screencapture', ['-x', join(evidence, 'failure-desktop.png')]); } catch {}
  throw error;
} finally {
  writeFileSync(join(evidence, 'runtime.json'), JSON.stringify(proof, null, 2) + '\n');
  await stopNative();
}
