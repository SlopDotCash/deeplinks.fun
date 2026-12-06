import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, openSync, closeSync, readFileSync, readdirSync, realpathSync, unlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as wait } from "node:timers/promises";
import { pathToFileURL } from "node:url";

const scratch = process.argv[2];
const evidence = join(scratch, "evidence");
const fixture = join(scratch, "fixture");
const binary = realpathSync("/opt/T3 Code (Beta)/t3code");
const cli = join(scratch, "cli", "t3");
const database = join(process.env.T3CODE_HOME, "userdata", "statev2.sqlite");
const identity = join(process.env.T3CODE_HOME, "userdata", "environment-id");
const load = createRequire(join(scratch, "package.json"));
const { chromium } = load("playwright-core");
const { getAgentLink } = await import(pathToFileURL(join(scratch, "library/dist/index.js")));
const mime = "x-scheme-handler/t3code";
const marker = "LinuxProof8296 T3 saved thread + & %2F café ☃\nSecond line stays unsent";
const expectedCounts = { threads: 1, runs: 0, provider_sessions: 0, provider_turns: 0 };
const proof = { revision: "T3 Code 0.1.14 Linux arm64 DEB", libraryVersion: "0.1.83", binary,
  accountUsed: false, providerConnected: false, promptSubmitted: false };
const observerOrigin = "http://127.0.0.1:14637";

function run(file, args, options = {}) {
  const result = spawnSync(file, args, { encoding: "utf8", env: process.env, timeout: 6500, ...options });
  return { code: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}

function check(file, args, options) {
  const result = run(file, args, options);
  assert.equal(result.code, 0, file + " did not complete");
  return result.stdout;
}

function checkpoint(stage) {
  proof.lastStage = stage;
  writeFileSync(join(evidence, "proof.json"), JSON.stringify(proof, null, 2) + "\n");
  console.log("T3 scratch replay: " + stage);
}

function projection() {
  const db = new DatabaseSync(database, { readOnly: true });
  try {
    const prefix = "orchestration_v2_projection_";
    const counts = Object.fromEntries(Object.keys(expectedCounts).map(name => [
      name, db.prepare("SELECT count(*) AS n FROM " + prefix + name).get().n,
    ]));
    const thread = db.prepare("SELECT thread_id, project_id, title, active_provider_thread_id, created_at, updated_at, archived_at, deleted_at FROM " + prefix + "threads ORDER BY thread_id").all();
    const projects = db.prepare("SELECT project_id, workspace_root FROM projection_projects ORDER BY project_id").all();
    return { counts, thread, projects };
  } finally {
    db.close();
  }
}

function assertIdleFixture(state, seed) {
  assert.deepEqual(state.counts, expectedCounts);
  const thread = state.thread[0];
  assert.equal(thread.thread_id, seed.thread[0].thread_id);
  assert.equal(thread.project_id, seed.thread[0].project_id);
  assert.equal(thread.active_provider_thread_id, null);
  assert.equal(thread.created_at, seed.thread[0].created_at);
  assert.equal(thread.archived_at, null);
  assert.equal(thread.deleted_at, null);
  const project = state.projects.find(project => project.project_id === thread.project_id);
  assert.equal(project?.workspace_root, seed.projects[0].workspace_root);
}

function registration() {
  const selected = check("xdg-mime", ["query", "default", mime]).trim();
  assert.ok(["t3code.desktop", "com.t3tools.T3Code.desktop"].includes(selected), "No installed T3 XDG handler");
  const gio = check("gio", ["mime", mime]);
  assert.ok(gio.startsWith("Default application for “" + mime + "”: " + selected), "XDG and GIO disagreed");
  const userEntry = join(process.env.XDG_DATA_HOME, "applications", selected);
  const path = existsSync(userEntry) ? userEntry : join("/usr/share/applications", selected);
  const entry = readFileSync(path, "utf8");
  const selectedExec = entry.split("\n").find(line => line.startsWith("Exec="));
  assert.equal(selectedExec, 'Exec="' + binary + '" %U');
  assert.ok(entry.split("\n").some(line => line.startsWith("MimeType=") && line.includes(mime + ";")));
  writeFileSync(join(evidence, "selected-handler.desktop"), entry);
  return { selected, selectedExec };
}

function owned() {
  return readdirSync("/proc").filter(name => /^\d+$/u.test(name)).flatMap(pid => {
    try {
      const executable = realpathSync(join("/proc", pid, "exe"));
      if (!executable.startsWith(dirname(binary) + "/")) return [];
      const argv = readFileSync(join("/proc", pid, "cmdline"), "utf8").split("\0").filter(Boolean);
      return [{ pid: Number(pid), executable, argv }];
    } catch {
      return [];
    }
  });
}

function gioLaunch(signalText, exactUri, desktopEntry) {
  for (const signal of signalText.split(/\nsignal /u)) {
    if (!signal.includes("member=Launched") ||
        !signal.includes("/applications/" + desktopEntry + '" + \\0') ||
        !signal.split("\n").some(line => line.trim() === 'string "' + exactUri + '"')) continue;
    const pid = /^\s*int64 (\d+)$/mu.exec(signal)?.[1];
    if (pid) return { desktopEntry, exactUri, pid: Number(pid) };
  }
  return null;
}

function stopOwned() {
  for (const { pid } of owned()) {
    try { process.kill(pid, "SIGTERM"); }
    catch (error) { if (error.code !== "ESRCH") throw error; }
  }
}

async function eventually(description, ms, sample) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    const result = await sample();
    if (result) return result;
    await wait(400);
  }
  throw new Error(description);
}

function foreground(pid) {
  const id = run("xdotool", ["getactivewindow"]).stdout.trim();
  const visible = run("xdotool", ["search", "--onlyvisible", "--pid", String(pid)]).stdout.trim().split("\n");
  if (!visible.includes(id) || !id) return null;
  const title = run("xdotool", ["getwindowname", id]).stdout.trim();
  return /T3 Code/u.test(title) ? { id, title, pid } : null;
}

function ownedX11Windows(processes) {
  const active = run("xdotool", ["getactivewindow"]).stdout.trim();
  const clients = run("xprop", ["-root", "_NET_CLIENT_LIST"]).stdout;
  const pids = new Set(processes.map(process => process.pid));
  return [...clients.matchAll(/0x[\da-f]+/giu)].flatMap(([id]) => {
    const properties = run("xprop", ["-id", id, "_NET_WM_PID", "WM_CLASS", "_NET_WM_NAME"]).stdout;
    const pid = Number(/^_NET_WM_PID\(CARDINAL\) = (\d+)$/mu.exec(properties)?.[1]);
    if (!pids.has(pid)) return [];
    const mapState = /Map State: (\w+)/u.exec(run("xwininfo", ["-id", id]).stdout)?.[1] ?? "unknown";
    return [{ id, pid, active: Number(id) === Number(active), mapState,
      title: /^_NET_WM_NAME\(.*?\) = "(.*)"$/mu.exec(properties)?.[1] ?? null,
      windowClass: /^WM_CLASS\(.*?\) = (.+)$/mu.exec(properties)?.[1] ?? null }];
  });
}

function captureX11Window(id, png) {
  const xwd = join(scratch, "owned-window.xwd");
  try {
    return run("xwd", ["-silent", "-id", id, "-out", xwd]).code === 0 &&
      run("convert", [xwd, png]).code === 0;
  } finally {
    if (existsSync(xwd)) unlinkSync(xwd);
  }
}

function findMarker(png) {
  const words = run("tesseract", [png, "stdout", "--psm", "11", "tsv"], { timeout: 15000 }).stdout;
  for (const row of words.split("\n")) {
    const [level, , , , , , left, top, width, height, , label] = row.split("\t");
    if (level === "5" && /^linuxproof8296$/iu.test(label ?? "")) {
      return { x: Math.round(Number(left) + Number(width) / 2), y: Math.round(Number(top) + Number(height) / 2) };
    }
  }
  return null;
}

async function attachPackagedRenderer(pid) {
  const listener = await eventually("The stock app did not expose a matching loopback renderer observer", 38000, () => {
    const rows = run("ss", ["-H", "-ltnp", "sport = :14637"]).stdout.trim().split("\n").filter(Boolean);
    return rows.length === 1 && rows[0].includes("127.0.0.1:14637") && rows[0].includes("pid=" + pid + ",");
  });
  assert.equal(listener, true);
  const browser = await chromium.connectOverCDP(observerOrigin, { timeout: 12000 });
  try {
    const page = await eventually("The packaged app had no renderer target", 20000, () =>
      browser.contexts().flatMap(context => context.pages()).find(page => page.url().startsWith("t3code://app/")));
    return { browser, page };
  } catch (error) {
    await browser.close().catch(() => {});
    throw error;
  }
}

const manager = spawn("openbox", [], { stdio: "ignore" });
let browser;
let cliProcess;
let gioEvents;
let startupSampler;
let xdgOpener;
let launchedMessages = "";
try {
  const activeLinks = JSON.parse(readFileSync(join(evidence, "links.json"), "utf8")).map(link => link.ifname);
  assert.deepEqual(activeLinks, ["lo"]);
  assert.deepEqual(JSON.parse(readFileSync(join(evidence, "routes.json"), "utf8")), []);
  proof.loopbackOnly = true;
  checkpoint("seed one idle thread using the published CLI");
  check("git", ["init", "-q", "-b", "main"], { cwd: fixture });
  check("git", ["-c", "user.name=T3 QA", "-c", "user.email=qa@example.invalid",
    "commit", "--allow-empty", "-qm", "Disposable Linux fixture"], { cwd: fixture });
  const log = openSync(join(scratch, "private-cli.log"), "wx", 0o600);
  cliProcess = spawn(cli, ["--mode", "web", "--host", "127.0.0.1", "--port", "43981", "--no-browser",
    "--base-dir", process.env.T3CODE_HOME, "--auto-bootstrap-project-from-cwd", fixture,],
    { cwd: fixture, env: process.env, stdio: ["ignore", log, log] });
  closeSync(log);
  const cliExit = new Promise((resolve, reject) => {
    cliProcess.once("error", reject);
    cliProcess.once("exit", (code, signal) => resolve({ code, signal }));
  });
  cliExit.catch(() => {});
  const seed = await eventually("Stock CLI did not seed one idle project and thread", 55000, () => {
    if (!existsSync(database) || !existsSync(identity)) return null;
    try {
      const state = projection();
      return state.thread.length === 1 && state.projects.length === 1 ? state : null;
    } catch {
      return null;
    }
  });
  proof.seedProjection = seed;
  assertIdleFixture(seed, seed);
  assert.equal(realpathSync(seed.projects[0].workspace_root), realpathSync(fixture));
  const environmentId = readFileSync(identity, "utf8").trim();
  const threadId = seed.thread[0].thread_id;
  const threadPath = [environmentId, threadId].map(encodeURIComponent).join("/");
  const blank = getAgentLink("t3-code", "desktop", { environment: environmentId, session: threadId });
  const draft = getAgentLink("t3-code", "desktop", {
    session: "https://app.t3.codes/threads/" + threadPath, prompt: marker,
  });
  assert.equal(blank, "t3code://threads/" + threadPath);
  assert.equal(draft, blank + "?prompt=" + encodeURIComponent(marker));
  proof.fixture = { environmentId, threadId, blank, draft, marker, initialCounts: seed.counts };
  cliProcess.kill("SIGTERM");
  proof.cliStopped = await Promise.race([cliExit, wait(8000).then(() => null)]);
  assert.ok(proof.cliStopped);

  gioEvents = spawn("dbus-monitor", ["--session",
    "type='signal',interface='org.gtk.gio.DesktopAppInfo',member='Launched'"], { stdio: ["ignore", "pipe", "ignore"] });
  gioEvents.stdout.on("data", data => { launchedMessages = (launchedMessages + data.toString()).slice(-8000); });
  await wait(300);

  checkpoint("start the stock package directly with a loopback renderer observer");
  const desktopLog = openSync(join(scratch, "private-desktop.log"), "wx", 0o600);
  const desktop = spawn(binary, [
    "--no-sandbox", "--remote-debugging-address=127.0.0.1", "--remote-debugging-port=14637",
  ], { env: process.env, cwd: fixture, stdio: ["ignore", desktopLog, desktopLog] });
  closeSync(desktopLog);
  desktop.once("error", error => { proof.warmSpawnError = error.code; });
  proof.warmPid = desktop.pid ?? null;
  try {
    proof.warmWindow = await eventually("The packaged app did not own a foreground setup window", 30000,
      () => foreground(desktop.pid));
    check("scrot", ["--overwrite", join(evidence, "ordinary-startup.png")]);
    const connected = await attachPackagedRenderer(desktop.pid);
    browser = connected.browser;
    proof.warmObserverMatchedAppPid = true;
    const page = connected.page;
    await page.waitForFunction(() => document.body?.innerText?.trim(), undefined, { timeout: 25000 })
      .catch(async () => {
        proof.packagedRootBootstrap = true;
        await page.goto("t3code://app/#/", { waitUntil: "domcontentloaded", timeout: 12000 });
      });
    const skip = page.getByRole("button", { name: "Start without an agent", exact: true });
    if (await skip.waitFor({ timeout: 9000 }).then(() => true, () => false)) {
      await skip.click({ timeout: 8000 });
      await page.waitForFunction(() => !location.hash.includes("/welcome"), undefined, { timeout: 15000 });
      proof.onboardedWithoutAgent = true;
    }
    checkpoint("finish ordinary startup and register the stock handler");
    proof.registration = registration();
    proof.warmBaseline = page.url().split("#")[1] ?? "";
    check("scrot", ["--overwrite", join(evidence, "ordinary-ready.png")]);
    checkpoint("open a separate blank draft before the warm saved-thread dispatch");
    const baselineMarker = "ARM64 baseline draft stays unsent";
    const baseline = getAgentLink("t3-code", "desktop", { prompt: baselineMarker });
    check("xdg-open", [baseline]);
    await page.getByText(baselineMarker, { exact: true }).waitFor({ state: "visible", timeout: 22000 });
    assert.match(new URL(page.url()).hash, /^#\/draft\//u);
    const warmWindow = await eventually("The installed app did not own its warm foreground window", 12000,
      () => ownedX11Windows(owned()).find(window => window.pid === desktop.pid && window.active &&
        window.mapState === "IsViewable"));
    assert.ok(captureX11Window(warmWindow.id, join(evidence, "warm-before-saved-thread.png")));
    proof.warmFixtureBefore = projection();
    assertIdleFixture(proof.warmFixtureBefore, seed);

    checkpoint("warm-dispatch the exact saved-thread link through stock XDG and GIO");
    check("xdg-open", [blank]);
    const warmLaunch = await eventually("GIO did not record the exact plain saved-thread URI", 12000,
      () => gioLaunch(launchedMessages, blank, proof.registration.selected));
    await page.waitForFunction(({ environmentId, threadId }) => {
      const parts = new URL(location.href).hash.slice(1).split("?")[0].split("/").filter(Boolean).map(decodeURIComponent);
      return parts[0] === environmentId && parts[1] === threadId;
    }, { environmentId, threadId }, { timeout: 35000 });
    const value = await page.evaluate(() => {
      const editor = [...document.querySelectorAll("[contenteditable=true],textarea")].find(node =>
        node.getClientRects().length && getComputedStyle(node).visibility !== "hidden" &&
        (node.isContentEditable || (node.tagName === "TEXTAREA" && !node.disabled && !node.readOnly)));
      return editor ? (editor.value ?? editor.innerText).trimEnd() : null;
    });
    assert.equal(value, "", "The saved thread's warm composer must remain an empty editable control");
    proof.warmRenderer = { launch: warmLaunch, exactSavedThread: true, composerText: value, baselineRoute: baseline,
      landingRoute: page.url(), beforeWindow: warmWindow };
    const landedWindow = await eventually("The saved thread is not visible in its original owned X11 window", 10000,
      () => ownedX11Windows(owned()).find(window => window.pid === desktop.pid &&
        Number(window.id) === Number(warmWindow.id) && window.active && window.mapState === "IsViewable"));
    assert.ok(captureX11Window(landedWindow.id, join(evidence, "warm-existing-thread-blank.png")));
    proof.warmFixtureAfter = projection();
    assertIdleFixture(proof.warmFixtureAfter, seed);
    proof.warmSavedThread = { ...proof.warmRenderer, unchangedOwner: landedWindow };

  } catch (error) {
    proof.warmObserverFailure = error.message.replaceAll(scratch, "<scratch>").slice(0, 1400);
    proof.warmCheckpoint = proof.lastStage;
    if (foreground(desktop.pid)) check("scrot", ["--overwrite", join(evidence, "warm-last-visible.png")]);
  }
  if (browser) await browser.close().catch(() => {});
  browser = undefined;
  stopOwned();
  await eventually("An installed T3 process remained before cold dispatch", 19000, () => owned().length === 0);
  proof.processAbsentBeforeCold = true;
  proof.registration = registration();

  checkpoint("cold-dispatch the exact saved-thread draft URL through stock XDG and GIO");
  const seenProcesses = new Map();
  const startTime = Date.now();
  const sampleArguments = () => {
    for (const info of owned()) {
      if (info.executable !== binary) continue;
      const before = seenProcesses.get(info.pid);
      const uriValues = new Set([...(before?.uriValues ?? []),
        ...info.argv.filter(arg => arg.startsWith("t3code://"))]);
      seenProcesses.set(info.pid, { pid: info.pid, firstReadMs: before?.firstReadMs ?? Date.now() - startTime,
        uriValues: [...uriValues], containedExactUri: uriValues.has(draft) });
    }
  };
  startupSampler = setInterval(sampleArguments, 25);
  const xdgLogPath = join(scratch, "private-xdg.log");
  const xdgLog = openSync(xdgLogPath, "wx", 0o600);
  xdgOpener = spawn("xdg-open", [draft], { stdio: ["ignore", xdgLog, xdgLog] });
  closeSync(xdgLog);
  xdgOpener.on("error", error => { proof.xdgError = error.code; });
  xdgOpener.on("exit", (code, signal) => { proof.xdgExit = { code, signal }; });
  proof.gioLaunch = await eventually("The selected GIO handler did not report the exact URI", 9000, () =>
    gioLaunch(launchedMessages, draft, proof.registration.selected));
  assert.notEqual(proof.gioLaunch.pid, proof.warmPid);
  await wait(5000);
  clearInterval(startupSampler);

  checkpoint("enumerate all cold T3 windows and inspect the mapped windows");
  const windows = new Map();
  let lastCapture = 0;
  const screen = join(evidence, "stock-xdg-root.png");
  const candidate = await eventually("No stock XDG window showed the unique draft marker", 52000, () => {
    sampleArguments();
    proof.coldArgv = [...seenProcesses.values()];
    const ownedWindows = ownedX11Windows(owned());
    for (const window of ownedWindows) windows.set(window.id, window);
    proof.stockXdgWindows = [...windows.values()];
    if (Date.now() - lastCapture < 4500) return null;
    lastCapture = Date.now();
    check("scrot", ["--overwrite", screen]);
    for (const window of ownedWindows.filter(frame => frame.mapState === "IsViewable")) {
      const png = join(evidence, "stock-xdg-window-" + window.id + ".png");
      if (!captureX11Window(window.id, png)) continue;
      const position = findMarker(png);
      if (position) return { window, position, png };
    }
    return null;
  }).catch(error => {
    proof.stockXdgVisualCheckpoint = error.message;
    return null;
  });
  if (candidate) {
    const { window, position, png } = candidate;
    check("xdotool", ["windowactivate", "--sync", window.id]);
    check("xdotool", ["mousemove", "--window", window.id, String(position.x), String(position.y), "click", "1"]);
    check("xdotool", ["key", "--clearmodifiers", "ctrl+a", "ctrl+c"]);
    const copied = await eventually("The native editor did not copy the exact multiline draft", 9000, () => {
      const clip = run("xclip", ["-selection", "clipboard", "-o"]);
      return clip.code === 0 && clip.stdout === marker ? clip.stdout : null;
    });
    proof.stockXdgVisible = { window, exactEditorText: copied,
      linkNotice: /prompt added from a link/iu.test(run("tesseract", [png, "stdout", "--psm", "11"]).stdout) };
  } else {
    stopOwned();
    await eventually("T3 process survived before direct packaged control", 19000, () => owned().length === 0);
    checkpoint("try direct cold startup through the same installed binary with a renderer observer");
    const controlLog = openSync(join(scratch, "private-direct.log"), "wx", 0o600);
    const direct = spawn(binary, [
      "--no-sandbox", "--remote-debugging-address=127.0.0.1", "--remote-debugging-port=14637", draft,
    ], { env: process.env, cwd: fixture, stdio: ["ignore", controlLog, controlLog] });
    closeSync(controlLog);
    direct.on("error", error => { proof.directSpawnError = error.code; });
    direct.on("exit", (code, signal) => { proof.directExit = { code, signal }; });
    proof.directControl = { pid: direct.pid, invokedWithExactUri: draft };
    try {
      const connected = await attachPackagedRenderer(direct.pid);
      browser = connected.browser;
      proof.directControl.observerMatchedAppPid = true;
      const page = connected.page;
      const routeMatches = ({ environmentId, threadId }) => {
        const parts = new URL(location.href).hash.slice(1).split("?")[0].split("/").filter(Boolean).map(decodeURIComponent);
        return parts[0] === environmentId && parts[1] === threadId;
      };
      proof.directControl.exactSavedThreadRoute = await page.waitForFunction(routeMatches,
        { environmentId, threadId }, { timeout: 28000 }).then(() => true, () => false);
      proof.directControl.finalUrl = page.url();
      const edit = page.locator("[contenteditable=true][data-lexical-editor=true]").filter({ visible: true }).first();
      proof.directControl.text = await edit.evaluate(node => node.innerText, { timeout: 6000 }).catch(() => null);
      proof.directControl.exactVisibleDraft = proof.directControl.exactSavedThreadRoute &&
        proof.directControl.text === marker;
      await page.screenshot({ path: join(evidence, "direct-control-renderer.png"), timeout: 8000 });
      proof.directControl.windows = ownedX11Windows(owned());
    } catch (error) {
      proof.directControl.observerFailure = error.message.split("\n")[0];
      proof.directControl.windows = ownedX11Windows(owned());
    }
  }
  proof.stockXdgStartupErrorKinds = [...new Set(readFileSync(xdgLogPath, "utf8").match(
    /failed to move to new namespace|no usable sandbox|running as root without --no-sandbox|failed to connect to .*?bus|gpu process isn't usable/giu) ?? [])];
  assert.ok(proof.stockXdgVisible, "Stock XDG did not verify a visible saved-thread draft; inspect the packaged control");
  assert.equal(proof.stockXdgVisible.window.pid, proof.gioLaunch.pid);
  assert.equal(proof.stockXdgVisible.linkNotice, true);
  proof.coldFixture = projection();
  assertIdleFixture(proof.coldFixture, seed);
  assert.ok(proof.warmSavedThread, "Stock XDG did not verify the warm saved thread with an empty composer");
  checkpoint("complete");
} finally {
  if (startupSampler) clearInterval(startupSampler);
  if (xdgOpener?.exitCode === null && xdgOpener.signalCode === null) xdgOpener.kill("SIGTERM");
  if (gioEvents) gioEvents.kill("SIGTERM");
  if (launchedMessages) writeFileSync(join(evidence, "gio-launch.txt"), launchedMessages);
  if (browser) await browser.close().catch(() => {});
  if (cliProcess?.exitCode === null) cliProcess.kill("SIGTERM");
  stopOwned();
  manager.kill("SIGTERM");
  if (existsSync(database)) proof.finalProjection = projection().counts;
  writeFileSync(join(evidence, "proof.json"), JSON.stringify(proof, null, 2) + "\n");
  if (proof.finalProjection) assert.deepEqual(proof.finalProjection, expectedCounts);
}
