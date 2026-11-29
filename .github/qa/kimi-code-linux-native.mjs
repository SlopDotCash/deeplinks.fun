import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, readlinkSync, realpathSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { pathToFileURL } from "node:url";

const results = join(process.env.RUNNER_TEMP, "kimi-code-qa-results");
const [desktopFile, installed] = readFileSync(join(process.env.RUNNER_TEMP, "kimi-code-installed"), "utf8").trim().split("\n");
const binary = realpathSync(installed);
const mime = "x-scheme-handler/kimi-code";
const coldDirectory = join(process.env.KIMI_QA_SCRATCH, "Kimi Cold Workspace + & café");
const freshDirectory = join(process.env.KIMI_QA_SCRATCH, "Kimi Fresh Workspace + & café");
const shell = (command, args, timeout = 7000) => execFileSync(command, args, { timeout, encoding: "utf8" });
const proof = { package: "Kimi Code Desktop 1.5.1 amd64", libraryVersion: "0.1.76", binary, signedIn: false, sent: false };
const modulePath = join(process.env.RUNNER_TEMP, "kimi-code-library", "package", "dist", "index.js");
const { getAgentLink } = await import(pathToFileURL(modulePath).href);

function buildWorkspaceLink(root) {
  const uri = getAgentLink("kimi-code", "desktop", { directory: root });
  assert.equal(uri, "kimi-code://open?root=" + encodeURIComponent(root) + "&new=1");
  return uri;
}

function nativeScreenshot(name) {
  const path = join(results, name);
  shell("scrot", ["--overwrite", path], 4500);
  return path;
}

function captureColdWindow(pid) {
  const ownedIds = shell("xdotool", ["search", "--onlyvisible", "--pid", String(pid)], 3500).trim().split("\n");
  assert.ok(ownedIds.every((id) => /^\d+$/.test(id)));
  for (const windowId of ownedIds) {
    const title = shell("xdotool", ["getwindowname", windowId], 3500).trim();
    if (!/kimi code/i.test(title)) continue;
    const screenshot = join(results, "cold.png");
    shell("scrot", ["--overwrite", "--window", windowId, screenshot], 4500);
    const text = shell("tesseract", [screenshot, "stdout", "--psm", "11"], 4500);
    return { windowId, title, screenshot: "cold.png", ocr: text.trim() };
  }
  return null;
}

async function skipOnboarding(page) {
  for (const name of ["Skip", "Skip for now"]) {
    const skip = page.getByRole("button", { name, exact: true });
    if (await skip.waitFor({ state: "visible", timeout: 3000 }).then(() => true, () => false)) {
      await skip.click({ timeout: 4000 });
      (proof.skippedOnboarding ??= []).push(name);
    }
  }
}

function installedProcesses() {
  const results = [];
  for (const pid of readdirSync("/proc").filter((name) => /^\d+$/.test(name))) {
    try {
      if (readlinkSync(join("/proc", pid, "exe")) !== binary) continue;
      const args = readFileSync(join("/proc", pid, "cmdline"), "utf8").split("\0");
      if (!args.some((arg) => arg.startsWith("--type="))) results.push({ pid: Number(pid), args });
    } catch {
      // A process can vanish between discovery and inspection.
    }
  }
  return results;
}

function observeStockDispatch(url) {
  const canonical = url.replace("open?", "open/?");
  return installedProcesses().find(({ args }) => args.includes(url) || args.includes(canonical));
}

function stopInstalledHosts() {
  for (const { pid } of installedProcesses()) {
    try { process.kill(pid, "SIGTERM"); } catch {}
  }
}

async function dispatchWithXdg(url) {
  const handoff = spawn("xdg-open", [url], { stdio: "inherit" });
  const result = new Promise((resolve, reject) => {
    handoff.once("error", reject);
    handoff.once("exit", (code, signal) => resolve({ code, signal }));
  });
  try {
    return await Promise.race([result, wait(3500, null)]);
  } finally {
    if (handoff.exitCode === null && handoff.signalCode === null) handoff.unref();
  }
}

for (const directory of [coldDirectory, freshDirectory]) mkdirSync(directory);

let app;
let page;
try {
  proof.stockGio = shell("gio", ["mime", mime]).trim();
  proof.stockDefault = shell("xdg-mime", ["query", "default", mime]).trim();
  if (proof.stockDefault !== basename(desktopFile)) {
    assert.ok(proof.stockGio.includes(basename(desktopFile)), "Installed vendor entry unavailable in the GIO protocol registry");
    shell("xdg-mime", ["default", basename(desktopFile), mime]);
  }
  proof.effectiveDefault = shell("xdg-mime", ["query", "default", mime]).trim();
  assert.equal(proof.effectiveDefault, basename(desktopFile));

  proof.coldUri = buildWorkspaceLink(coldDirectory);
  assert.equal(new URL(proof.coldUri).searchParams.get("root"), coldDirectory);
  assert.deepEqual(installedProcesses(), []);
  proof.coldShell = await dispatchWithXdg(proof.coldUri);
  for (let attempt = 0; attempt < 45 && !proof.coldProcess; attempt++) {
    proof.coldProcess = observeStockDispatch(proof.coldUri);
    if (!proof.coldProcess) await wait(250);
  }
  assert.ok(proof.coldProcess, "The stock XDG handler did not put the exact encoded query on the package executable");
  console.log("Stock XDG dispatch delivered the exact workspace query to PID " + proof.coldProcess.pid);
  for (let attempt = 0; attempt < 18 && !proof.coldWindow?.ocr; attempt++) {
    try { proof.coldWindow = captureColdWindow(proof.coldProcess.pid); } catch {}
    if (!proof.coldWindow?.ocr) await wait(350);
  }
  assert.ok(proof.coldWindow, "The stock XDG cold process did not present an owned visible app window");
  stopInstalledHosts();
  for (let attempt = 0; attempt < 25 && installedProcesses().length; attempt++) await wait(250);
  assert.deepEqual(installedProcesses(), []);

  const require = createRequire(join(process.env.RUNNER_TEMP, "kimi-code-probe", "package.json"));
  const { _electron } = require("playwright-core");
  app = await _electron.launch({ executablePath: binary, args: ["--no-sandbox"], env: process.env, timeout: 30_000 });
  page = await app.firstWindow({ timeout: 30_000 });
  await page.waitForFunction(() => document.body?.innerText?.trim(), undefined, { timeout: 14_000 });
  // The cold XDG launch can leave its selected scratch folder pending trust.
  // Handle that modal before the onboarding layer, which otherwise intercepts clicks.
  const bootTrust = page.getByRole("dialog", { name: "Trust this project", exact: true });
  if (await bootTrust.waitFor({ state: "visible", timeout: 8000 }).then(() => true, () => false)) {
    const remembered = page.locator(".ws-chip-name").filter({ hasText: basename(coldDirectory) });
    if (await remembered.isVisible().catch(() => false)) {
      assert.equal((await remembered.innerText()).trim(), basename(coldDirectory));
      assert.deepEqual(readdirSync(coldDirectory), []);
      await page.screenshot({ path: join(results, "cold-workspace-remembered.png"), timeout: 7000 });
      await bootTrust.getByRole("button", { name: /\bTrust project\b/i }).click({ timeout: 5000 });
      proof.trustedRememberedEmptyColdWorkspace = true;
    } else {
      await bootTrust.getByRole("button", { name: /\bReject\b/i }).click({ timeout: 5000 });
      proof.rejectedBootDefault = true;
    }
    await bootTrust.waitFor({ state: "hidden", timeout: 14000 });
  }
  await skipOnboarding(page);

  proof.warmUri = buildWorkspaceLink(freshDirectory);
  const warmPrimaryPid = app.process().pid;
  await app.evaluate(({ app }, expected) => {
    globalThis.__kimiExactXdgArg = null;
    const normalized = expected.replace("open?", "open/?");
    app.on("second-instance", (_event, args) => {
      const seen = args.find((arg) => arg === expected || arg === normalized);
      if (seen) globalThis.__kimiExactXdgArg = seen;
    });
  }, proof.warmUri);
  proof.warmShell = await dispatchWithXdg(proof.warmUri);
  const rendererProof = await page.waitForFunction(({ folder, root }) => {
    const visible = (node) => node.getClientRects().length > 0;
    const controls = [...document.querySelectorAll("button, [role=button], [title], [aria-label], h1, h2")].filter(visible);
    const matches = controls.filter((node) =>
      [node.innerText?.trim(), node.title, node.getAttribute("aria-label")].some((value) => value === folder || value === root));
    const editors = [...document.querySelectorAll('textarea, [contenteditable="true"], [role="textbox"]')]
      .filter((node) => !node.disabled && !node.readOnly && visible(node));
    const emptyEditors = editors.filter((node) => !(node.value ?? node.innerText ?? node.textContent ?? "").trim());
    if (matches.length && emptyEditors.length) {
      return {
        workspace: folder,
        workspaceControls: matches.slice(0, 4).map((node) => ({ tag: node.tagName, role: node.getAttribute("role"), text: node.innerText?.trim(), title: node.title })),
        emptyEditors: emptyEditors.slice(0, 4).map((node) => ({ tag: node.tagName, placeholder: node.getAttribute("placeholder"), label: node.getAttribute("aria-label") })),
      };
    }
    return false;
  }, { folder: basename(freshDirectory), root: freshDirectory }, { timeout: 25_000, polling: 700 }).catch(() => null);
  if (rendererProof) proof.selectedWorkspace = await rendererProof.jsonValue();
  proof.warmGioArg = await app.evaluate(() => globalThis.__kimiExactXdgArg);
  assert.ok(proof.warmGioArg, "The running installer-owned process did not receive the exact second-instance XDG argument");
  assert.ok(proof.selectedWorkspace?.workspaceControls.length, "The exact scratch workspace did not become visible");
  assert.equal(app.process().pid, warmPrimaryPid);
  proof.warmPrimaryPid = warmPrimaryPid;
  proof.workspaceScreenshots = {};
  await page.screenshot({ path: join(results, "workspace-trust-renderer.png"), timeout: 7000 });
  proof.workspaceScreenshots.trustRenderer = "workspace-trust-renderer.png";
  assert.deepEqual(readdirSync(freshDirectory), []);
  const trust = page.getByRole("dialog", { name: "Trust this project", exact: true });
  const accept = trust.getByRole("button", { name: /\bTrust project\b/i });
  await accept.waitFor({ state: "visible", timeout: 10000 });
  await accept.click({ timeout: 5000 });
  proof.trustedEmptyScratchWorkspace = true;
  await trust.waitFor({ state: "hidden", timeout: 14000 });
  await skipOnboarding(page);
  const ready = await page.waitForFunction((folder) => {
    const visible = (node) => node.getClientRects().length > 0;
    const selected = [...document.querySelectorAll(".ws-chip-name")].some((node) => visible(node) && node.innerText.trim() === folder);
    const composer = [...document.querySelectorAll('[contenteditable="true"], textarea')].find((node) => {
      if (!visible(node) || node.disabled || node.readOnly || (node.value ?? node.innerText ?? "").trim()) return false;
      const box = node.getBoundingClientRect();
      return node.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
    });
    const body = document.body.innerText;
    return selected && composer && /No conversations yet/.test(body) && /Not signed in/.test(body)
      ? { workspace: folder, blankComposer: true, hitTestableComposer: true, noConversations: true, signedOut: true }
      : false;
  }, basename(freshDirectory), { timeout: 20000, polling: 400 });
  proof.warmReady = await ready.jsonValue();
  await page.screenshot({ path: join(results, "workspace-ready-renderer.png"), timeout: 7000 });
  proof.workspaceScreenshots.readyRenderer = "workspace-ready-renderer.png";
  nativeScreenshot("workspace-ready-native.png");
  proof.workspaceScreenshots.readyNative = "workspace-ready-native.png";
  assert.deepEqual(readdirSync(freshDirectory), []);
} catch (error) {
  proof.error = error.message;
  if (page) {
    proof.lastUi = await page.locator("body").innerText({ timeout: 4000 }).catch(() => null);
    await page.screenshot({ path: join(results, "failure-renderer.png"), timeout: 6500 }).catch(() => {});
  }
  try { nativeScreenshot("failure-desktop.png"); } catch {}
  throw error;
} finally {
  writeFileSync(join(results, "proof.json"), JSON.stringify(proof, null, 2));
  console.log(JSON.stringify(proof, null, 2));
  if (app) {
    const child = app.process();
    await Promise.race([app.close().catch(() => {}), wait(3500)]);
    child.kill();
  }
  stopInstalledHosts();
}
