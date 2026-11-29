import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { getAgentLink } from '../../dist/index.js';

const temp = process.env.RUNNER_TEMP;
const evidence = join(temp, 'kimi-code-windows-qa', 'evidence');
const boot = JSON.parse(new TextDecoder('utf-16le').decode(readFileSync(join(evidence, 'runtime.json'))));
const binary = boot.exactProcess.ExecutablePath;
const lab = join(temp, 'kimi-code-warm-renderer');
const project = join(lab, 'Windows Kimi Code fresh project + & café ☃');
mkdirSync(project, {recursive: true});
assert.deepEqual(readdirSync(project), []);
const url = getAgentLink('kimi-code', 'desktop', {directory: project});
assert.equal(new URL(url).searchParams.get('root'), project);
const require = createRequire(join(temp, 'kimi-code-playwright', 'package.json'));
const { _electron: electron } = require('playwright-core');
const proof = { url, project, sent: false, signedIn: false };
let app;
try {
  app = await electron.launch({executablePath: binary, env: {...process.env, KIMI_CODE_HOME: join(lab, 'state')}, timeout: 30000});
  let page;
  for (let attempt = 0; attempt < 60 && !page; attempt++) {
    page = app.windows().find((candidate) => candidate.url().startsWith('app://renderer'));
    if (!page) await sleep(400);
  }
  assert.ok(page, 'Published app renderer did not become available');
  await page.waitForLoadState('domcontentloaded');
  const welcome = page.getByText('Welcome to Kimi Code', {exact: true});
  if (await welcome.isVisible()) await page.getByText('Skip', {exact: true}).click({timeout: 8000});
  const shell = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Start-Process -FilePath $env:KIMI_QA_WORKSPACE_URI -ErrorAction Stop'], {
    env: {...process.env, KIMI_QA_WORKSPACE_URI: url}, encoding: 'utf8', timeout: 10000,
  });
  proof.shellStatus = shell.status;
  const trust = page.getByText('Trust this project', {exact: true});
  await trust.waitFor({timeout: 22000});
  await page.screenshot({path: join(evidence, 'warm-workspace-trust.png')});
  assert.deepEqual(readdirSync(project), []);
  const button = page.getByRole('button', {name: /\bTrust project\b/i});
  await button.click({timeout: 7000});
  proof.trustedScratchFolder = true;
  await trust.waitFor({state: 'hidden', timeout: 12000});
  const target = basename(project);
  const matches = await page.waitForFunction((label) => {
    return [...document.querySelectorAll('button, [role=button], [title], [aria-label]')]
      .some((node) => node.getClientRects().length && [node.innerText?.trim(), node.title, node.getAttribute('aria-label')].includes(label));
  }, target, {timeout: 16000}).catch(() => null);
  const editor = page.locator('textarea, [contenteditable="true"], [role="textbox"]').filter({visible: true}).first();
  proof.targetVisible = Boolean(matches);
  proof.emptyComposer = await editor.evaluate((node) => !(node.value ?? node.innerText).trim(), {timeout: 8000}).catch(() => false);
  proof.visible = (await page.locator('body').innerText()).slice(0, 1450);
  await page.screenshot({path: join(evidence, 'warm-workspace-ready.png')});
  assert.ok(proof.targetVisible && proof.emptyComposer, 'Could not verify both the exact workspace and empty composer');
} finally {
  writeFileSync(join(evidence, 'warm-workspace-flow.json'), JSON.stringify(proof, null, 2));
  console.log(JSON.stringify(proof, null, 2));
  if (app) { const process = app.process(); await Promise.race([app.close().catch(() => {}), sleep(3000)]); process.kill(); }
}
