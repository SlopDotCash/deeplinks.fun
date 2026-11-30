import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { getAgentLink } from "agent-deeplinks";

const scratch = process.argv[2];
const evidence = join(scratch, "evidence");
const pidExe = "/usr/lib/chatgpt/ChatGPT";
const slug = "deeplink-qa-metadata";
const marketplace = "deeplink-qa-marketplace";
const label = "Deeplink QA Metadata";
const description = "A disposable documentation-only plugin fixture.";
const debugPort = 14637;
const proof = { packageBuiltFromCheckout: true, accountUsed: false, installClicked: false, turnStarted: false, gatewayRequests: [] };
const home = process.env.HOME;
const marketPath = join(home, ".agents", "plugins");
const marketplacePath = join(marketPath, "marketplace.json");
const manifestPath = join(home, "plugins", slug, ".codex-plugin");
mkdirSync(marketPath, { recursive: true });
mkdirSync(manifestPath, { recursive: true });
writeFileSync(join(manifestPath, "plugin.json"), JSON.stringify({
  name: slug, version: "1.0.0", description, interface: { displayName: label, shortDescription: description },
}));
writeFileSync(marketplacePath, JSON.stringify({
  name: marketplace, interface: { displayName: "Deeplink QA Marketplace" },
  plugins: [{ name: slug, source: { source: "local", path: "./plugins/" + slug },
    policy: { installation: "AVAILABLE", authentication: "ON_INSTALL" }, category: "Productivity" }],
}));

function command(binary, args, timeout = 4500) {
  const result = spawnSync(binary, args, { encoding: "utf8", timeout });
  return { status: result.status, out: result.stdout?.trim() ?? "", error: result.stderr?.trim() ?? "" };
}
function owned() {
  return readdirSync("/proc").flatMap(id => {
    if (!/^\d+$/u.test(id)) return [];
    try {
      if (realpathSync(join("/proc", id, "exe")) !== pidExe) return [];
      const argv = readFileSync(join("/proc", id, "cmdline"), "utf8").split("\0").filter(Boolean);
      return argv.join(" ").includes(" --type=") ? [] : [{ pid: Number(id), argv }];
    } catch { return []; }
  });
}
function snapshot(name) {
  const image = join(evidence, name + ".png");
  const capture = command("scrot", [image]);
  if (capture.status !== 0) return { capture };
  const recognized = command("tesseract", [image, "stdout", "--psm", "11"], 8500);
  return { screenshot: name + ".png", visibleText: recognized.out };
}
const service = createServer((request, response) => {
  const method = request.method;
  const route = request.url;
  const status = method === "GET" && route === "/v1/models" ? 200 : 405;
  proof.gatewayRequests.push({ method, route: route === "/v1/models" || route === "/v1/responses" ? route : "other", status });
  response.writeHead(status, { "Content-Type": "application/json" });
  response.end(JSON.stringify(status === 200
    ? { object: "list", data: [{ id: "gpt-6-sol", object: "model" }] }
    : { error: { message: "QA gateway serves model metadata only" } }));
});
await new Promise(resolve => service.listen(0, "127.0.0.1", resolve));
const port = service.address().port;
writeFileSync(join(process.env.CODEX_HOME, "config.toml"),
  `model = "gpt-6-sol"
model_provider = "qa-local"
web_search = "disabled"
approval_policy = "never"
sandbox_mode = "read-only"
[model_providers.qa-local]
name = "QA loopback metadata only"
base_url = "http://127.0.0.1:${port}/v1"
wire_api = "responses"
requires_openai_auth = false
`);
const manager = spawn("openbox", ["--sm-disable"], { stdio: "ignore" });
const bus = spawn("dbus-monitor", ["--session","type='signal',interface='org.gtk.gio.DesktopAppInfo',member='Launched'"], { stdio: ["ignore","pipe","ignore"] });
let gio = "";
bus.stdout.on("data", part => gio += part);

let stage = "official bundled CLI";
let desktop;
try {
  const list = readFileSync(join(scratch, "bundled-codex-paths.txt"), "utf8").trim().split("\n").filter(Boolean);
  const executable = list.find(path => path === "/usr/lib/chatgpt/resources/codex") ?? list.find(path => path.startsWith("/usr/lib/chatgpt/resources/"));
  assert.ok(executable, "The signed desktop package did not provide a named Codex CLI executable");
  proof.bundledCli = { path: executable, version: command(executable, ["--version"]) };
  assert.equal(proof.bundledCli.version.status, 0);
  stage = "read supported fixture marketplace with the bundled CLI";
  const marketplaces = command(executable, ["plugin", "marketplace", "list"], 10000);
  const available = command(executable, ["plugin", "list", "--available", "--json"], 10000);
  proof.fixtureMarketplace = { listed: marketplaces.out.includes(marketplace), status: marketplaces.status,
    pluginListed: available.out.includes(slug), pluginStatus: available.status };
  stage = "warm stock desktop with supported credential-free provider";
  const mime = "x-scheme-handler/codex";
  proof.gioBefore = command("gio", ["mime", mime]);
  assert.match(proof.gioBefore.out, /chatgpt\.desktop/u);
  proof.stockSelected = command("xdg-mime", ["default", "chatgpt.desktop", mime]);
  assert.equal(proof.stockSelected.status, 0);
  desktop = spawn("chatgpt", ["--remote-debugging-address=127.0.0.1", "--remote-debugging-port=" + debugPort], { stdio: "ignore" });
  const before = await inspectFor(15000, state => state.text.includes("Sign in") || state.text.includes("New chat") || state.skipWorkSetup);
  proof.before = before.map(truncate);
  proof.beforeWindow = snapshot("before");
  const onboarding = before.find(state => state.skipWorkSetup);
  if (onboarding) {
    const { x, y } = onboarding.skipWorkSetup;
    proof.skippedExactWorkPreference = true;
    await callRenderer(onboarding.debuggerUrl, "Input.dispatchMouseEvent",
      { type: "mousePressed", x, y, button: "left", clickCount: 1 });
    await callRenderer(onboarding.debuggerUrl, "Input.dispatchMouseEvent",
      { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
    const afterSetup = await inspectFor(18000, state => !state.skipWorkSetup && state.text.trim());
    proof.afterSetup = afterSetup.map(truncate);
    proof.afterSetupWindow = snapshot("after-optional-setup");
    assert.ok(afterSetup.some(state => !state.skipWorkSetup && state.text.trim()),
      "The native preference screen remained visible");
    assert.ok(!afterSetup.some(state => /^(Welcome to ChatGPT[\s\S]*Sign in|Sign in to ChatGPT|Sign in to continue|Continue to sign in)/iu.test(state.text.trim())),
      "The stock desktop stopped at account sign-in after skipping optional preferences");
  }

  stage = "verify ready local workspace";
  const ready = await inspectFor(14000, state => state.text.includes("New chat") && state.text.includes("QA loopback metadata only"));
  proof.ready = ready.map(truncate);
  assert.ok(ready.some(state => state.text.includes("New chat") && !state.pluginHeading), "The cold-owned app never reached the expected blank local workspace");
  proof.results = {};
  const base = "codex://plugins/" + slug + "?marketplacePath=" + encodeURIComponent(marketplacePath);
  for (const [name, mode, expected] of [["detail", undefined, base], ["share", "share", base + "&mode=share"]]) {
    stage = "stock XDG dispatch for " + name;
    const options = { action: "local-plugin", target: slug, marketplacePath, mode };
    const uri = getAgentLink("codex", "desktop", options);
    assert.equal(uri, expected);
    assert.equal(getAgentLink("chatgpt", "desktop", options), expected);
    const baseline = await inspectFor(1000, state => Boolean(state.text));
    const result = { baseline: baseline.map(truncate), dispatch: dispatch(uri) };
    proof.results[name] = result;
    const destination = await inspectFor(14000, state => name === "detail"
      ? state.pluginHeading && state.description
      : state.shareControl && state.pluginHeading);
    result.observed = destination.map(truncate);
    result.pluginDetail = destination.some(state => state.pluginHeading && state.description);
    result.shareControl = destination.some(state => state.shareControl && state.pluginHeading);
    result.window = snapshot(name);
  }
  stage = "verify read-only outcomes";
  proof.pluginCacheWritten = existsSync(join(process.env.CODEX_HOME, "plugins", "cache", marketplace, slug));
  assert.equal(proof.pluginCacheWritten, false, "The fixture plugin was unexpectedly installed");
  assert.ok(proof.gatewayRequests.every(r => r.method === "GET" && r.route === "/v1/models"));
  for (const result of Object.values(proof.results)) assert.equal(result.dispatch.code, 0);
  assert.ok(Object.values(proof.results).every(result => gio.includes(result.dispatch.uri)), "GIO did not record both exact URL handoffs");
} catch (error) {
  proof.blocker = { stage, message: error.message };
  process.exitCode = 1;
} finally {
  for (const result of Object.values(proof.results ?? {})) {
    result.exactGioDelivery = gio.includes(result.dispatch.uri);
  }
  if (gio) writeFileSync(join(evidence, "gio-launch.txt"), gio);
  writeFileSync(join(evidence, "proof.json"), JSON.stringify(proof, null, 2) + "\n");
  console.log(JSON.stringify(proof, null, 2));
  for (const app of owned()) {
    try { process.kill(app.pid, "SIGTERM"); } catch (error) { if (error.code !== "ESRCH") throw error; }
  }
  if (desktop) desktop.kill("SIGTERM");
  bus.kill("SIGTERM");
  manager.kill("SIGTERM");
  service.close();
}

function dispatch(uri) {
  const child = spawn("xdg-open", [uri], { stdio: "ignore" });
  const result = { uri };
  child.on("exit", (code, signal) => { Object.assign(result, { code, signal }); });
  return result;
}
function truncate({ debuggerUrl, ...state }) { return { ...state, text: state.text.slice(0, 2000) }; }
async function inspectFor(ms, success) {
  const deadline = Date.now() + ms;
  let states = [];
  while (Date.now() < deadline) {
    const sockets = command("ss", ["-ltnp", "sport", "=", ":" + debugPort]).out;
    const socketOwner = sockets.match(/pid=(\d+)/u);
    if (sockets.includes("127.0.0.1:" + debugPort) && !sockets.includes("*:" + debugPort) &&
      socketOwner && owned().some(app => app.pid === Number(socketOwner[1]))) {
      const targets = await fetch("http://127.0.0.1:" + debugPort + "/json/list", { signal: AbortSignal.timeout(900) })
        .then(response => response.json()).catch(() => []);
      const results = await Promise.allSettled(targets.filter(target => target.type === "page").map(inspect));
      states = results.flatMap(result => result.status === "fulfilled" ? [result.value] : []);
      if (states.some(success)) break;
    }
    await wait(650);
  }
  return states;
}
async function inspect(target) {
  const response = await callRenderer(target.webSocketDebuggerUrl, "Runtime.evaluate", {
    expression: `(() => {
      const text = document.body?.innerText ?? "";
      const expected = ["What type of work do you do?", "Customize ChatGPT to fit the way you work", "Suggest personalized tasks"];
      let skipWorkSetup = null;
      if (expected.every(value => text.includes(value))) {
        const skips = Array.from(document.querySelectorAll("button,[role=button]"))
          .filter(button => button.innerText.trim() === "Skip" && button.getClientRects().length);
        if (skips.length === 1) {
          const bounds = skips[0].getBoundingClientRect();
          skipWorkSetup = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
        }
      }
      const visible = element => element.getClientRects().length > 0 &&
        getComputedStyle(element).visibility !== "hidden";
      const findExact = (query, word) => Array.from(document.querySelectorAll(query))
        .some(element => visible(element) && element.innerText?.trim() === word);
      const pluginHeading = findExact('h1,h2,h3,[role="heading"]', ${JSON.stringify(label)});
      const description = text.includes(${JSON.stringify(description)});
      const installControl = ['Install', 'Add', 'Add plugin', 'Install plugin'].some(word =>
        findExact('button,[role="button"]', word));
      const shareControl = ['Share plugin', 'Publish plugin', 'Share this plugin'].some(word =>
        findExact('h1,h2,h3,[role="heading"],[role="dialog"] button', word));
      return { location: location.href, text, title: document.title, skipWorkSetup, pluginHeading, description, installControl, shareControl };
    })()`, returnByValue: true,
  });
  return { ...response.result.value, debuggerUrl: target.webSocketDebuggerUrl };
}
async function callRenderer(debuggerUrl, method, params) {
  const url = new URL(debuggerUrl);
  assert.equal(url.origin, "ws://127.0.0.1:" + debugPort);
  const socket = new WebSocket(url);
  return await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => { socket.close(); reject(new Error("renderer timeout")); }, 1800);
    socket.addEventListener("open", () => socket.send(JSON.stringify({ id: 1, method, params })), { once: true });
    socket.addEventListener("message", event => {
      const message = JSON.parse(event.data);
      if (message.id !== 1) return;
      clearTimeout(timeout);
      socket.close();
      if (message.result) resolve(message.result);
      else reject(new Error("renderer operation unavailable"));
    });
    socket.addEventListener("error", () => { clearTimeout(timeout); reject(new Error("renderer socket unavailable")); }, { once: true });
  });
}
