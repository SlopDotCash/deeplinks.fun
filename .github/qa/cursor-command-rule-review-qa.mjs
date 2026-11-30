import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { pathToFileURL } from "node:url";

const scratch = realpathSync(process.argv[2]);
const action = process.argv[3];
assert.ok(action === "command" || action === "rule");
const evidence = join(scratch, "evidence", action);
const bin = realpathSync("/usr/share/cursor/cursor");
const port = 14637;
const name = `qa-cursor-${action}`;
const marker = "Cursor QA exact + &fixture=proof %2F\ncafé ☃";
const reviewTitle = action === "command" ? "Create Custom Command" : "Create Custom Rule";
const escape = value => encodeURIComponent(encodeURIComponent(value));
const version = JSON.parse(readFileSync(join(scratch, "sdk", "package", "package.json"), "utf8")).version;
assert.equal(version, "0.1.80");
const { getAgentLink } = await import(pathToFileURL(join(scratch, "sdk", "package", "dist", "index.js")));
const uri = getAgentLink("cursor", "desktop", { action, target: name, content: marker });
assert.equal(uri, `cursor://anysphere.cursor-deeplink/${action}?name=${escape(name)}&text=${escape(marker)}`);
const choice = action === "command" ? "Decline" : "Add to Home";
const proof = { version, action, name, marker, uri, reviewTitle, choice, signedIn: false, reviewApproved: false,
  commandExecuted: false, promptSubmitted: false, review: [] };

function run(program, args, timeout = 6500) {
  const result = spawnSync(program, args, { encoding: "utf8", timeout });
  return { code: result.status, out: result.stdout?.trim() ?? "", err: result.stderr?.trim() ?? "" };
}

function processInfo() {
  const processes = [];
  for (const name of readdirSync("/proc").filter(name => /^\d+$/u.test(name))) {
    try {
      const directory = join("/proc", name);
      if (realpathSync(join(directory, "exe")) !== bin) continue;
      const argv = readFileSync(join(directory, "cmdline"), "utf8").split("\0").filter(Boolean);
      if (!argv.join(" ").includes(" --type=")) processes.push({ pid: Number(name), argv });
    } catch {}
  }
  return processes;
}

async function command(debuggerUrl, method, params) {
  const target = new URL(debuggerUrl);
  assert.equal(target.origin, `ws://127.0.0.1:${port}`);
  const socket = new WebSocket(target);
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      socket.close();
      reject(new Error("Timed out reading the renderer"));
    }, 1600);
    socket.addEventListener("open", () => socket.send(JSON.stringify({ id: 1, method, params })), { once: true });
    socket.addEventListener("message", event => {
      const response = JSON.parse(event.data);
      if (response.id !== 1) return;
      clearTimeout(timeout);
      socket.close();
      if (response.error) reject(new Error(response.error.message));
      else resolve(response.result);
    });
    socket.addEventListener("error", () => {
      clearTimeout(timeout);
      reject(new Error("Renderer websocket unavailable"));
    }, { once: true });
  });
}

async function renderers() {
  const sockets = run("ss", ["-ltnp", "sport", "=", ":" + port]).out;
  if (!sockets.includes("127.0.0.1:" + port) || sockets.includes("*:" + port)) return [];
  proof.debugListener = sockets;
  const targets = await fetch(`http://127.0.0.1:${port}/json/list`, {
    signal: AbortSignal.timeout(1300),
  }).then(response => response.json()).catch(() => []);
  return targets.filter(target => target.type === "page" && target.url.includes("workbench"));
}

async function snapshot(target) {
  const statement = `(() => {
    const text = document.body?.innerText ?? "";
    const marker = ${JSON.stringify(marker)};
    const reviewTitle = ${JSON.stringify(reviewTitle)};
    const visible = element => element.getClientRects().length > 0 &&
      getComputedStyle(element).visibility !== "hidden";
    const panels = Array.from(document.querySelectorAll(
      '[role="dialog"], [aria-modal="true"], .pretty-dialog-modal'))
      .filter(visible).map(element => ({
        text: element.innerText,
        marker: Array.from(element.querySelectorAll("*"))
          .some(child => visible(child) && child.textContent === marker),
      }));
    return {
      title: document.title,
      href: window.location.href,
      editor: !window.location.pathname.includes("glass") &&
        !!document.querySelector(".monaco-workbench"),
      signIn: text.includes("Log In") && text.includes("Sign Up"),
      review: panels.filter(panel => panel.text.includes(reviewTitle)),
      reviewVisibleInBody: text.includes(reviewTitle),
      markerInBody: text.includes(marker),
    };
  })()`;
  const reply = await command(target.webSocketDebuggerUrl, "Runtime.evaluate", {
    expression: statement, returnByValue: true,
  });
  return reply.result.value;
}

async function readVisible() {
  const targets = await renderers();
  const results = await Promise.allSettled(targets.map(snapshot));
  return results.flatMap((result, index) => result.status === "fulfilled" && result.value
    ? [{ ...result.value, debuggerUrl: targets[index].webSocketDebuggerUrl }]
    : []);
}

function windowsFor(pid) {
  return run("wmctrl", ["-lp"]).out.split("\n").filter(line => {
    const fields = line.trim().split(/\s+/u);
    return Number(fields[2]) === pid && /Cursor/iu.test(line);
  });
}

async function captureOwned(name, pid) {
  const windows = windowsFor(pid);
  if (!windows.length) return { windows };
  const window = windows.at(-1).trim().split(/\s+/u)[0];
  const activated = run("wmctrl", ["-ia", window]).code;
  await wait(600);
  const active = run("xdotool", ["getactivewindow"]).out;
  const result = run("scrot", [join(evidence, name + ".png")]).code;
  return { windows, window, activated, active, frontmost: Number(window) === Number(active), capture: result };
}

function logActivation() {
  const folder = join(process.env.XDG_CONFIG_HOME, "Cursor", "logs");
  if (!existsSync(folder)) return [];
  return readdirSync(folder, { recursive: true }).filter(name => name.endsWith(".log")).flatMap(name => {
    return readFileSync(join(folder, name), "utf8").split("\n")
      .filter(line => /onUri:anysphere.cursor-deeplink|deeplink\.(command|rule)\.create/u.test(line))
      .slice(0, 5).map(line => ({ name, line }));
  });
}

const manager = spawn("openbox", [], { stdio: "ignore" });
const monitor = spawn("dbus-monitor", ["--session",
  "type='signal',interface='org.gtk.gio.DesktopAppInfo',member='Launched'"],
{ stdio: ["ignore", "pipe", "ignore"] });
let gio = "";
monitor.stdout.on("data", chunk => { gio = (gio + chunk.toString()).slice(-14000); });
let phase = "exact route URL and registered resolver";
let app;
try {
  const parsed = new URL(uri);
  assert.equal(parsed.pathname, `/${action}`);
  assert.equal(parsed.searchParams.get("name"), name);
  assert.equal(parsed.searchParams.get("text"), encodeURIComponent(marker));
  const mime = "x-scheme-handler/cursor";
  proof.resolver = { xdg: run("xdg-mime", ["query", "default", mime]), gio: run("gio", ["mime", mime]) };
  assert.equal(proof.resolver.xdg.out, "cursor-url-handler.desktop");
  assert.match(proof.resolver.gio.out, /Default application.*cursor-url-handler\.desktop/u);
  assert.deepEqual(processInfo(), []);
  phase = "warm classic editor";
  const classicArgs = ["--classic", "--skip-welcome", "--disable-updates", "--disable-telemetry",
    "--remote-debugging-address=127.0.0.1", "--remote-debugging-port=" + port];
  app = spawn(bin, classicArgs, { stdio: ["ignore", "pipe", "pipe"] });
  let appDiagnostic = "";
  for (const stream of [app.stdout, app.stderr]) stream.on("data", chunk => {
    appDiagnostic = (appDiagnostic + chunk.toString()).slice(-3500);
    proof.appDiagnostic = appDiagnostic;
  });
  const readyBy = Date.now() + 31000;
  while (Date.now() < readyBy) {
    proof.before = (await readVisible()).map(({ debuggerUrl, ...values }) => values);
    proof.processBefore = processInfo();
    if (proof.before.some(state => state.editor) && windowsFor(app.pid).length) break;
    await wait(800);
  }
  assert.ok(proof.processBefore.some(info => info.pid === app.pid), "Signed classic Cursor process never became observable");
  const pid = app.pid;
  proof.beforeScreen = await captureOwned("before", pid);
  assert.ok(proof.before.some(state => state.editor), "Classic Cursor workbench never became observable");
  assert.equal(proof.beforeScreen.frontmost, true);
  phase = "stock XDG handoff";
  const handoff = spawn("xdg-open", [uri], { stdio: "ignore" });
  proof.dispatch = { argv: ["xdg-open", uri], pid: handoff.pid };
  handoff.on("exit", (code, signal) => { Object.assign(proof.dispatch, { code, signal }); });

  phase = "native review observation";
  let reviewer;
  const reviewBy = Date.now() + 26000;
  while (Date.now() < reviewBy) {
    const states = await readVisible();
    proof.after = states.map(({ debuggerUrl, ...values }) => values);
    const target = states.find(state => state.reviewVisibleInBody);
    proof.processAfter = processInfo();
    if (target && !proof.review.length) {
      reviewer = target;
      proof.review = target.review;
      proof.markerInReview = target.review.some(panel => panel.marker || panel.text.includes(marker));
      proof.markerInBody = target.markerInBody;
      const ax = await command(target.debuggerUrl, "Accessibility.getFullAXTree", {}).catch(() => ({ nodes: [] }));
      proof.accessibleReview = (ax.nodes ?? []).flatMap(node => {
        const name = node.name?.value;
        return typeof name === "string" && (name.includes("Cursor QA exact") ||
          name === reviewTitle || name === "Add to Home" || name === "Decline") ? [{ role: node.role?.value, name }] : [];
      });
      proof.reviewScreen = await captureOwned("review", pid);
      const frame = await command(target.debuggerUrl, "Page.captureScreenshot", {
        format: "png", captureBeyondViewport: false,
      }).catch(() => ({}));
      if (frame.data) writeFileSync(join(evidence, "review-renderer.png"), Buffer.from(frame.data, "base64"));
      if (proof.markerInReview || proof.markerInBody) break;
    }
    await wait(850);
  }
  proof.afterScreen = await captureOwned("after", pid);
  proof.gioRecordedExact = gio.includes(uri);
  const extension = action === "command" ? "md" : "mdc";
  const directory = action === "command" ? "commands" : "rules";
  const fixture = join(process.env.HOME, ".cursor", directory, `${name}.${extension}`);
  proof.filePresentBeforeChoice = existsSync(fixture);
  assert.equal(proof.filePresentBeforeChoice, false);
  assert.ok(reviewer);
  assert.ok(proof.markerInReview, "Exact inert text was not visible in the native review");
  assert.ok(proof.review.some(panel => panel.text.includes(name) &&
    panel.text.includes("Decline") && panel.text.includes("Add to Home")), "Missing named review and confirmation controls");
  assert.equal(proof.reviewScreen.frontmost, true);
  assert.equal(proof.reviewScreen.capture, 0);
  assert.equal(proof.dispatch.code, 0);
  assert.equal(proof.gioRecordedExact, true);
  assert.ok(proof.processAfter.some(info => info.pid === app.pid));
  phase = "choose the visible native review control";
  const prepared = await command(reviewer.debuggerUrl, "Runtime.evaluate", {
    expression: `(() => {
      const label = ${JSON.stringify(choice)};
      for (const element of document.querySelectorAll('button, [role="button"], .monaco-button')) {
        const rect = element.getBoundingClientRect();
        if (element.innerText?.trim() === label && rect.width && rect.height &&
            !element.disabled && element.getAttribute("aria-disabled") !== "true") {
          return { label, x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
        }
      }
      return null;
    })()`, returnByValue: true,
  });
  proof.control = prepared.result.value;
  assert.ok(proof.control, "Could not locate the visible native control");
  assert.equal(proof.control.label, choice);
  const { x, y } = proof.control;
  for (const type of ["mousePressed", "mouseReleased"]) {
    await command(reviewer.debuggerUrl, "Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
  }
  const settledBy = Date.now() + 16000;
  while (Date.now() < settledBy) {
    const states = await readVisible();
    proof.reviewDismissed = states.length > 0 && !states.some(state => state.reviewVisibleInBody);
    proof.filePresentAfterChoice = existsSync(fixture);
    if (proof.reviewDismissed && proof.filePresentAfterChoice === (action === "rule")) break;
    await wait(550);
  }
  assert.equal(proof.reviewDismissed, true, "Native review stayed open");
  assert.equal(proof.filePresentAfterChoice, action === "rule");
  if (action === "rule") {
    proof.writtenRule = readFileSync(fixture, "utf8");
    assert.equal(proof.writtenRule, marker, "Approved rule did not save the exact text");
    writeFileSync(join(evidence, "approved-rule.mdc"), proof.writtenRule);
  }
  proof.reviewApproved = action === "rule";
  proof.resultScreen = await captureOwned("result", pid);
  assert.equal(proof.resultScreen.frontmost, true);
  assert.equal(proof.resultScreen.capture, 0);
  proof.result = action === "rule" ? "Stock confirmation wrote the exact inert rule in the disposable home"
    : "Stock decline closed the review and left the command absent";
} catch (error) {
  proof.blocker = { phase, name: error.name, message: error.message.split("\n")[0] };
  process.exitCode = 1;
} finally {
  proof.activation = logActivation();
  proof.gioRecordedExact = gio.includes(uri);
  if (gio) writeFileSync(join(evidence, "gio-launch.txt"), gio);
  writeFileSync(join(evidence, "proof.json"), JSON.stringify(proof, null, 2) + "\n");
  console.log(JSON.stringify(proof, null, 2));
  monitor.kill("SIGTERM");
  manager.kill("SIGTERM");
  for (const { pid } of processInfo().filter(info => info.pid === app?.pid || (app && proof.processBefore?.some(before => before.pid === info.pid)))) {
    try { process.kill(pid, "SIGTERM"); } catch (error) { if (error.code !== "ESRCH") throw error; }
  }
}
