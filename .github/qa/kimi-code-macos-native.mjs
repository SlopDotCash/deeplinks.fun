import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const scratch = realpathSync(join(process.env.RUNNER_TEMP, 'kimi-code-mac-qa'));
const evidence = join(scratch, 'evidence');
const packagePath = join(scratch, 'package');
const { version: libraryVersion } = JSON.parse(readFileSync(join(packagePath, 'package.json'), 'utf8'));
assert.equal(libraryVersion, '0.1.75');
const { getAgentLink } = await import(pathToFileURL(join(packagePath, 'dist/index.js')));
const appPath = realpathSync(readFileSync(join(scratch, 'app-path.txt'), 'utf8').trim());
const shell = (file, args, timeout = 9000) => execFileSync(file, args, { encoding: 'utf8', timeout }).trim();
const binary = join(appPath, 'Contents', 'MacOS', shell('/usr/bin/plutil', ['-extract', 'CFBundleExecutable', 'raw', join(appPath, 'Contents', 'Info.plist')]));
const bundleId = shell('/usr/bin/plutil', ['-extract', 'CFBundleIdentifier', 'raw', join(appPath, 'Contents', 'Info.plist')]);
const proof = { package: 'Kimi Code Desktop 1.5.1 arm64', libraryVersion, appPath, bundleId, binary, signedIn: false, sent: false };

function fixture(label) {
  const dir = join(scratch, label);
  mkdirSync(dir);
  return realpathSync(dir);
}
function link(directory) {
  const url = getAgentLink('kimi-code', 'desktop', { directory });
  assert.ok(url);
  assert.equal(new URL(url).searchParams.get('root'), directory);
  assert.equal(new URL(url).searchParams.get('new'), '1');
  return url;
}
function ownedProcesses() {
  return shell('/bin/ps', ['-axww', '-o', 'pid=,command=']).split('\n').flatMap(line => {
    const match = line.match(/^\s*(\d+)\s+(.+)$/);
    if (!match || (match[2] !== binary && !match[2].startsWith(binary + ' '))) return [];
    return [{ pid: Number(match[1]), command: match[2] }];
  });
}
function stopOwned() {
  for (const processInfo of ownedProcesses()) {
    try { process.kill(processInfo.pid, 'SIGTERM'); }
    catch (error) { if (error.code !== 'ESRCH') throw error; }
  }
}
function screen(name) {
  try { shell('/usr/sbin/screencapture', ['-x', join(evidence, name)], 4000); return true; }
  catch { return false; }
}

const coldFolder = fixture('Kimi Cold Workspace + & café');
const warmFolder = fixture('Kimi Warm Workspace + & café');
proof.coldUri = link(coldFolder);
proof.warmUri = link(warmFolder);
writeFileSync(join(scratch, 'resolve.swift'), 'import AppKit\nlet url = URL(string: CommandLine.arguments[1])!\nif let app = NSWorkspace.shared.urlForApplication(toOpen: url) { print(app.path) }\n');

let app;
try {
  const configured = shell('/usr/bin/swift', [join(scratch, 'resolve.swift'), proof.coldUri], 50000);
  proof.stockHandler = configured;
  assert.ok(configured, 'LaunchServices did not resolve a default handler');
  assert.equal(realpathSync(configured), appPath);
  assert.deepEqual(ownedProcesses(), []);
  shell('/usr/bin/open', [proof.coldUri]);
  proof.coldOpenAccepted = true;
  for (let attempt = 0; attempt < 30 && !proof.coldProcess; attempt++) {
    proof.coldProcess = ownedProcesses()[0];
    if (!proof.coldProcess) await wait(450);
  }
  assert.ok(proof.coldProcess, 'LaunchServices accepted the URL but did not cold-start the signed application');
  await wait(10000);
  proof.coldScreenshot = screen('cold-window.png');
  stopOwned();
  for (let attempt = 0; attempt < 20 && ownedProcesses().length; attempt++) await wait(400);
  assert.deepEqual(ownedProcesses(), []);

  const require = createRequire(join(scratch, 'package.json'));
  const { _electron } = require('playwright-core');
  const env = { ...process.env };
  for (const key of ['KIMI_API_KEY', 'MOONSHOT_API_KEY', 'ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'GH_TOKEN', 'GITHUB_TOKEN']) delete env[key];
  const warmHome = fixture('warm-kimi-home');
  env.KIMI_CODE_HOME = warmHome;
  env.KIMI_DISABLE_TELEMETRY = '1';
  env.KIMI_DESKTOP_NO_SHELL_ENV = '1';
  app = await _electron.launch({ executablePath: binary, args: [`--user-data-dir=${join(scratch, 'warm-profile')}`], cwd: warmHome, env, timeout: 26000 });
  let page;
  const authenticRenderer = url => url.startsWith('app://renderer/') && !/^app:\/\/renderer\/(browser-overlay|browser-control|screenshot|pin|capture-host)\b/.test(url);
  for (let attempt = 0; attempt < 52 && !page; attempt++) {
    page = app.windows().find(window => !window.isClosed() && authenticRenderer(window.url()));
    if (!page) await wait(450);
  }
  proof.rendererPages = app.windows().map(window => window.url()).filter(url => url.startsWith('app:') || url === 'about:blank');
  assert.ok(page, 'Moonshot’s primary app://renderer window was unavailable');
  await page.waitForLoadState('domcontentloaded', { timeout: 11000 });
  await page.waitForFunction(() => document.body?.innerText?.trim(), undefined, { timeout: 17000, polling: 350 });
  proof.initialUi = (await page.locator('body').innerText({ timeout: 5000 })).slice(0, 1600);
  const reject = page.getByRole('button', { name: /\bReject\b/i });
  if (proof.initialUi.includes('Trust this project') && await reject.isVisible().catch(() => false)) {
    await reject.click({ timeout: 4000 });
    proof.rejectedBootDefault = true;
  }
  for (const name of ['Skip', 'Skip for now']) {
    const skip = page.getByRole('button', { name, exact: true });
    if (await skip.waitFor({ state: 'visible', timeout: 3400 }).then(() => true, () => false)) {
      await skip.click({ timeout: 3500 });
      (proof.skippedOnboarding ??= []).push(name);
    }
  }
  proof.preWarmUi = (await page.locator('body').innerText({ timeout: 4500 })).slice(0, 1200);
  await app.evaluate(({ app }, expected) => {
    globalThis.__qaObservedLink = false;
    app.on('open-url', (_event, url) => { if (url === expected) globalThis.__qaObservedLink = true; });
  }, proof.warmUri);
  shell('/usr/bin/open', [proof.warmUri]);
  proof.warmOpenAccepted = true;
  const target = await page.waitForFunction(({ folder, root }) => {
    const same = (x, y) => x?.trim().normalize('NFC') === y.normalize('NFC');
    const visible = (element) => element.getClientRects().length > 0;
    const controls = [...document.querySelectorAll('button, [role=button], [title], [aria-label], h1, h2')].filter(visible);
    const matched = controls.filter(node => [node.innerText, node.title, node.getAttribute('aria-label')].some(text => same(text, folder) || same(text, root)));
    const editors = [...document.querySelectorAll('textarea, [contenteditable=true], [role=textbox]')].filter(node => visible(node) && !node.disabled && !node.readOnly);
    const empty = editors.filter(node => !(node.value ?? node.innerText ?? node.textContent ?? '').trim());
    const dialogs = [...document.querySelectorAll('[role=dialog], [role=alertdialog]')].filter(visible).map(node => node.innerText);
    const targetDialog = dialogs.find(text => /trust|open/i.test(text) && (text.normalize('NFC').includes(folder.normalize('NFC')) || text.normalize('NFC').includes(root.normalize('NFC'))));
    if (!targetDialog && !matched.length) return false;
    return {
      workspaceControls: matched.slice(0, 5).map(node => ({ text: node.innerText?.trim(), title: node.title, label: node.getAttribute('aria-label') })),
      exactTargetDialog: targetDialog,
      emptyEditors: empty.slice(0, 5).map(node => ({ label: node.getAttribute('aria-label'), placeholder: node.getAttribute('placeholder') })),
    };
  }, { folder: basename(warmFolder), root: warmFolder }, { timeout: 19000, polling: 500 }).catch(() => null);
  if (target) proof.warmTargetUi = await target.jsonValue();
  proof.exactAppleEvent = await app.evaluate(() => globalThis.__qaObservedLink === true);
  proof.finalUi = (await page.locator('body').innerText({ timeout: 5000 }).catch(() => '')).slice(0, 2000);
  proof.warmHomeHasState = readdirSync(warmHome).length > 0;
  await page.screenshot({ path: join(evidence, 'warm-renderer.png'), timeout: 6000 }).catch(() => {});
  assert.equal(proof.exactAppleEvent, true);
  assert.ok(proof.warmTargetUi?.workspaceControls.length, 'The exact workspace selection was not visible');
  const activeProject = page.locator('.ws-chip-name').filter({ hasText: basename(warmFolder).normalize('NFC') });
  await activeProject.waitFor({ state: 'visible', timeout: 7000 });
  assert.deepEqual(readdirSync(warmFolder), []);
  const trust = page.getByRole('dialog', { name: 'Trust this project', exact: true });
  const trustProject = trust.getByRole('button', { name: /\bTrust project\b/i });
  await trustProject.waitFor({ state: 'visible', timeout: 10000 });
  await trustProject.click({ timeout: 5000 });
  proof.trustedEmptyScratchWorkspace = true;
  await trust.waitFor({ state: 'hidden', timeout: 14000 });
  for (const name of ['Skip', 'Skip for now']) {
    const skip = page.getByRole('button', { name, exact: true });
    if (await skip.waitFor({ state: 'visible', timeout: 3000 }).then(() => true, () => false)) {
      await skip.click({ timeout: 4000 });
      (proof.skippedOnboarding ??= []).push(name);
    }
  }
  const ready = await page.waitForFunction((folder) => {
    const same = (value) => value?.trim().normalize('NFC') === folder.normalize('NFC');
    const visible = (node) => node.getClientRects().length > 0;
    const matching = [...document.querySelectorAll('.ws-chip-name')].filter(node => visible(node) && same(node.innerText));
    const editor = [...document.querySelectorAll('[contenteditable=true], textarea')].find(node => {
      if (!visible(node) || node.disabled || node.readOnly) return false;
      if ((node.value ?? node.innerText ?? '').trim()) return false;
      const rect = node.getBoundingClientRect();
      return node.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
    });
    const text = document.body.innerText;
    if (!matching.length || !editor || !/No conversations yet/.test(text) || !/Not signed in/.test(text)) return false;
    return { workspace: folder, emptyComposer: true, hitTestableComposer: true, noConversations: true, signedOut: true };
  }, basename(warmFolder), { timeout: 20000, polling: 400 });
  proof.warmReady = await ready.jsonValue();
  await page.screenshot({ path: join(evidence, 'warm-workspace-ready.png'), timeout: 6000 });
  assert.deepEqual(readdirSync(warmFolder), []);
} catch (error) {
  proof.error = error.message;
  screen('failure-window.png');
  throw error;
} finally {
  writeFileSync(join(evidence, 'runtime.json'), JSON.stringify(proof, null, 2));
  console.log(JSON.stringify(proof, null, 2));
  if (app) await Promise.race([app.close().catch(() => {}), wait(3500)]);
  stopOwned();
}
