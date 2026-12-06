import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, readlinkSync, realpathSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as wait } from "node:timers/promises";
import { getAgentLink } from "../../dist/index.js";

const results = join(process.env.RUNNER_TEMP, "kimi-code-qa-results");
const [desktopFile, installed] = readFileSync(join(process.env.RUNNER_TEMP, "kimi-code-installed"), "utf8").trim().split("\n");
const cli = readFileSync(join(process.env.RUNNER_TEMP, "kimi-code-cli", "path.txt"), "utf8").trim();
const binary = realpathSync(installed);
const workspace = join(process.env.KIMI_QA_SCRATCH, "Empty Kimi QA Project");
const mime = "x-scheme-handler/kimi-code";
const fixtures = { north: "North Loom Session", quartz: "Quartz Hill Session" };
const shell = (command, args, timeout = 7000) => execFileSync(command, args, { timeout, encoding: "utf8" }).trim();
const proof = { platform: "Ubuntu 24.04 x64", desktop: "1.6.0", cli: "2.9.0", sessionStoreSeededWithVendorApi: true,
  signedIn: false, sent: false, fixtures: {}, screenshots: [], observations: {} };

function stockProcesses() {
  const matches = [];
  for (const pid of readdirSync("/proc").filter((name) => /^\d+$/.test(name))) {
    try {
      if (readlinkSync(join("/proc", pid, "exe")) !== binary) continue;
      const args = readFileSync(join("/proc", pid, "cmdline"), "utf8").split("\0").filter(Boolean);
      if (!args.some(arg => arg.startsWith("--type="))) matches.push({ pid: Number(pid), args });
    } catch {}
  }
  return matches;
}

async function poll(description, predicate, ms = 20000) {
  const until = Date.now() + ms;
  do {
    try {
      const result = await predicate();
      if (result) return result;
    } catch {}
    await wait(300);
  } while (Date.now() < until);
  throw new Error(description);
}

async function stopNative() {
  for (const { pid } of stockProcesses()) process.kill(pid, "SIGTERM");
  await poll("An installed Kimi Code process did not stop", () => stockProcesses().length === 0);
}

async function dispatchWithXdg(url) {
  const opener = spawn("xdg-open", [url], { stdio: "ignore" });
  return await Promise.race([
    new Promise((resolve, reject) => {
      opener.once("error", reject);
      opener.once("exit", (code, signal) => resolve({ code, signal }));
    }),
    wait(4000, null),
  ]);
}

function startCli() {
  const processHandle = spawn(cli, ["web", "--host", "127.0.0.1", "--port", "41761", "--json", "--no-open"],
    { cwd: workspace, env: process.env, stdio: ["ignore", "pipe", "ignore"] });
  let exited;
  const completion = new Promise(resolve => {
    processHandle.once("exit", (code, signal) => { exited = { code, signal }; resolve(exited); });
  });
  const ready = new Promise((resolve, reject) => {
    const lines = createInterface({ input: processHandle.stdout });
    lines.on("line", line => {
      try {
        const parsed = JSON.parse(line);
        if (parsed.origin === "http://127.0.0.1:41761" && typeof parsed.token === "string" && parsed.token.length > 16) {
          resolve(parsed);
        }
      } catch {}
    });
    processHandle.once("error", reject);
    processHandle.once("exit", () => reject(new Error("The official CLI exited before issuing a loopback token")));
  });
  return {
    ready,
    async close() {
      if (!exited) processHandle.kill("SIGTERM");
      const result = await Promise.race([completion, wait(7000, null)]);
      if (!result) processHandle.kill("SIGKILL");
      assert.ok(result, "The official CLI did not stop normally");
    },
  };
}

async function api(boot, route, body) {
  const response = await fetch(new URL(route, boot.origin), {
    headers: { Authorization: "Bearer " + boot.token, "Content-Type": "application/json" },
    ...body && { method: "POST", body: JSON.stringify(body) },
    signal: AbortSignal.timeout(10000),
  });
  const payload = await response.json();
  assert.ok(response.ok && payload.data, "The official CLI API did not succeed for " + route);
  return payload.data;
}

async function withCli(task) {
  const server = startCli();
  try {
    const boot = await Promise.race([server.ready, wait(28000, null)]);
    assert.ok(boot, "The official CLI did not start its documented local server");
    return await task(boot);
  } finally { await server.close(); }
}

async function emptyTurns(boot, id) {
  const data = await api(boot, "/api/v1/sessions/" + id + "/agents/main/turns");
  const turns = Array.isArray(data) ? data : data.turns;
  assert.ok(Array.isArray(turns), "Missing conversation turns array");
  assert.equal(turns.length, 0);
  return turns.length;
}

async function skipOnboarding(page) {
  for (const name of ["Reject", "Skip", "Skip for now"]) {
    const control = page.getByRole("button", { name, exact: true });
    if (await control.waitFor({ state: "visible", timeout: 2200 }).then(() => true, () => false)) {
      await control.click({ timeout: 4500 });
      (proof.skippedOnboarding ??= []).push(name);
    }
  }
}

async function activeHeader(page, title) {
  const exact = page.locator(".chat-header .ch-ses").filter({ hasText: new RegExp("^" + title + "$") });
  await exact.waitFor({ state: "visible", timeout: 23000 });
  const input = page.locator('[contenteditable="true"], textarea').filter({ visible: true });
  const emptyEditable = (await input.evaluateAll(editors => editors.some(node =>
    !node.disabled && !node.readOnly && !(node.value ?? node.innerText ?? "").trim())));
  assert.ok(emptyEditable, "The active title lacked a visible blank editor");
  return { activeHeader: title, emptyEditable, signedOut: /Not signed in/.test(await page.locator("body").innerText()) };
}

async function trustFixtureIfAsked(page) {
  const trust = page.getByRole("dialog", { name: "Trust this project", exact: true });
  if (await trust.waitFor({ state: "visible", timeout: 4400 }).then(() => true, () => false)) {
    const text = await trust.innerText();
    assert.ok(text.includes(workspace) || text.includes(basename(workspace)), "Unexpected trust destination");
    assert.deepEqual(readdirSync(workspace), []);
    await trust.getByRole("button", { name: "Trust project", exact: true }).click();
    await trust.waitFor({ state: "hidden", timeout: 15000 });
    proof.trustedEmptyFixture = true;
  }
}

async function copyLink(page, app, id) {
  await page.locator(".chat-header").getByRole("button", { name: "Options", exact: true }).click();
  await page.getByText("Copy session link", { exact: true }).click({ timeout: 10000 });
  const expected = "kimi-code://sessions/" + id;
  return await poll("Native Copy session link did not put the exact route on the clipboard", async () => {
    const actual = await app.evaluate(({ clipboard }) => clipboard.readText());
    return actual === expected ? actual : null;
  }, 6000);
}

function nativeScreenshot(pid, filename) {
  const ownedIds = shell("xdotool", ["search", "--onlyvisible", "--pid", String(pid)], 5000).split("\n");
  for (const id of ownedIds) {
    if (!/^\d+$/.test(id)) continue;
    const title = shell("xdotool", ["getwindowname", id], 5000);
    if (!/kimi code/i.test(title)) continue;
    const file = join(results, filename);
    shell("scrot", ["--overwrite", "--window", id, file], 6500);
    return { id, file, title };
  }
  return null;
}

function link(target) {
  return getAgentLink("kimi-code", "desktop", { action: "existing-chat", target });
}

let app;
let page;
let wm;
try {
  mkdirSync(workspace);
  proof.cliVersion = shell(cli, ["--version"]);
  assert.match(proof.cliVersion, /\b2\.9\.0\b/);

  proof.stage = "seed two named idle sessions through Moonshot's local CLI API";
  await withCli(async (boot) => {
    for (const [key, title] of Object.entries(fixtures)) {
      const saved = await api(boot, "/api/v1/sessions", { workspace_root: workspace, title });
      assert.equal(saved.title, title);
      assert.match(saved.id, /^[A-Za-z0-9_-]{1,128}$/u);
      assert.equal(await emptyTurns(boot, saved.id), 0);
      proof.fixtures[key] = { id: saved.id, title, beforeTurns: 0 };
    }
  });
  const north = proof.fixtures.north;
  const quartz = proof.fixtures.quartz;
  assert.notEqual(north.id, quartz.id);

  proof.stage = "start the installed desktop and select its XDG protocol entry";
  assert.deepEqual(stockProcesses(), []);
  proof.stockGio = shell("gio", ["mime", mime]);
  assert.ok(proof.stockGio.includes(basename(desktopFile)));
  if (shell("xdg-mime", ["query", "default", mime]) !== basename(desktopFile)) {
    shell("xdg-mime", ["default", basename(desktopFile), mime]);
  }
  proof.effectiveDefault = shell("xdg-mime", ["query", "default", mime]);
  assert.equal(proof.effectiveDefault, basename(desktopFile));
  wm = spawn("openbox", ["--sm-disable"], { stdio: "ignore" });
  const require = createRequire(join(process.env.RUNNER_TEMP, "kimi-code-probe", "package.json"));
  const { _electron, chromium } = require("playwright-core");
  app = await _electron.launch({ executablePath: binary,
    args: ["--no-sandbox", "--remote-debugging-address=127.0.0.1", "--remote-debugging-port=14637"],
    env: process.env, timeout: 30000 });
  const warmPid = app.process().pid;
  await poll("The installed binary did not own its loopback renderer observer", () => {
    const listener = shell("ss", ["-H", "-ltnp", "sport", "=", ":14637"]);
    return listener.includes("127.0.0.1:14637") && listener.includes("pid=" + warmPid + ",");
  }, 17000);
  const observer = await chromium.connectOverCDP("http://127.0.0.1:14637");
  page = await poll("The installed app did not expose its main WebContentsView renderer", () =>
    observer.contexts().flatMap(context => context.pages()).find(candidate =>
      candidate.url().startsWith("app://renderer/")), 22000);
  proof.observedPackagedRenderer = "app://renderer/";
  await page.waitForFunction(() => document.body?.innerText?.trim(), undefined, { timeout: 18000 });
  await skipOnboarding(page);
  await app.evaluate(({ app: application }) => {
    globalThis.__kimiSavedSessionEvents = [];
    application.on("second-instance", (_event, args) => {
      globalThis.__kimiSavedSessionEvents.push(...args.filter(arg => arg.startsWith("kimi-code://sessions/")));
    });
  });

  proof.stage = "verify native warm navigation and copy both session URIs";
  const qaNorth = link(north.id);
  const qaQuartz = link(quartz.id);
  assert.equal(qaNorth, "kimi-code://sessions/" + north.id);
  assert.equal(qaQuartz, "kimi-code://sessions/" + quartz.id);
  await dispatchWithXdg(qaNorth);
  await trustFixtureIfAsked(page);
  await skipOnboarding(page);
  proof.observations.initialNorth = await activeHeader(page, north.title);
  const copiedNorth = await copyLink(page, app, north.id);
  assert.equal(link(copiedNorth), qaNorth);
  await page.keyboard.press("Escape");
  await dispatchWithXdg(qaQuartz);
  proof.observations.beforeWarm = await activeHeader(page, quartz.title);
  const copiedQuartz = await copyLink(page, app, quartz.id);
  assert.equal(link(copiedQuartz), qaQuartz);
  proof.copied = { north: copiedNorth, quartz: copiedQuartz };
  await page.keyboard.press("Escape");
  await dispatchWithXdg(link(copiedNorth));
  proof.observations.afterWarm = await activeHeader(page, north.title);
  proof.warm = { pid: warmPid, requests: await app.evaluate(() => globalThis.__kimiSavedSessionEvents) };
  assert.deepEqual(proof.warm.requests, [qaNorth, qaQuartz, qaNorth]);
  assert.equal(app.process().pid, warmPid);
  assert.ok(proof.observations.afterWarm.signedOut);
  const warm = nativeScreenshot(warmPid, "warm-saved-session.png");
  assert.ok(warm, "Expected the installed package's owned native window");
  proof.screenshots.push(basename(warm.file));

  proof.stage = "cold-open the other copied session through stock XDG";
  await app.close();
  app = undefined;
  page = undefined;
  await stopNative();
  const coldUri = link(copiedQuartz);
  proof.cold = { processAbsent: true, uri: coldUri, shell: await dispatchWithXdg(coldUri) };
  const cold = await poll("Stock XDG did not put the exact URI on a new installed process", () =>
    stockProcesses().find(item => item.args.includes(coldUri)), 16000);
  assert.notEqual(cold.pid, warmPid);
  proof.cold.pid = cold.pid;
  proof.cold.exactArguments = true;
  proof.observations.afterCold = await poll("The cold native main pane did not render the requested session", () => {
    const frame = nativeScreenshot(cold.pid, "cold-saved-session.png");
    if (!frame) return null;
    const crop = join(process.env.KIMI_QA_SCRATCH, "cold-main-pane.png");
    shell("convert", [frame.file, "-gravity", "East", "-crop", "70%x100%+0+0", "+repage", crop], 6500);
    const mainPane = shell("tesseract", [crop, "stdout", "--psm", "11"], 6500);
    return mainPane.includes(quartz.title) && !mainPane.includes(north.title)
      ? { windowId: frame.id, activeMainPane: quartz.title, screenshot: basename(frame.file), mainPane } : null;
  }, 32000);
  proof.screenshots.push(proof.observations.afterCold.screenshot);
  await stopNative();

  proof.stage = "audit both original idle sessions";
  await withCli(async (boot) => {
    for (const saved of [north, quartz]) {
      const current = await api(boot, "/api/v1/sessions/" + saved.id);
      assert.equal(current.id, saved.id);
      assert.equal(current.title, saved.title);
      saved.afterTurns = await emptyTurns(boot, saved.id);
    }
  });
  assert.deepEqual(readdirSync(workspace), []);
  proof.workspaceRemainedEmpty = true;
  proof.stage = "complete";
} catch (error) {
  proof.error = error.message;
  if (page) {
    proof.lastUi = await page.locator("body").innerText({ timeout: 3000 }).catch(() => null);
    await page.screenshot({ path: join(results, "failure-renderer.png"), timeout: 5000 }).catch(() => {});
  }
  throw error;
} finally {
  writeFileSync(join(results, "proof.json"), JSON.stringify(proof, null, 2) + "\n");
  console.log(JSON.stringify(proof, null, 2));
  if (app) {
    const ref = app.process();
    await Promise.race([app.close().catch(() => {}), wait(3500)]);
    ref.kill();
  }
  for (const { pid } of stockProcesses()) {
    try { process.kill(pid, "SIGTERM"); } catch {}
  }
  wm?.kill("SIGTERM");
}
