import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { getAgentLink } from "agent-deeplinks";

const scratch = process.argv[2];
const evidence = join(scratch, "evidence");
const pidExe = process.env.OPENAI_QA_EXE;
const shell = process.env.OPENAI_QA_SHELL;
const executable = process.env.OPENAI_QA_CLI;
const marketplace = "windows-qa-local-market";
const description = "A disposable Windows documentation-only plugin.";
const fixtures = [
  { slug: "windows-qa-note", title: "Windows plugin detail fixture", mode: undefined },
  { slug: "windows-qa-share", title: "Windows plugin share fixture", mode: "share" },
];
const home = process.env.USERPROFILE;
const marketplaceDirectory = join(home, ".agents", "plugins");
const marketplacePath = join(marketplaceDirectory, "marketplace.json");
const shareControls = ["Share plugin", "Publish plugin", "Share this plugin"];
const debugPort = 14637;
const proof = { publishedPackage: "agent-deeplinks@0.1.79", accountUsed: false, turnStarted: false,
  installClicked: false, shareClicked: false, gatewayRequests: [] };

assert.equal(existsSync(marketplaceDirectory), false);
mkdirSync(marketplaceDirectory, { recursive: true });
for (const { slug, title } of fixtures) {
  const folder = join(home, "qa-local-plugins", slug, ".codex-plugin");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "plugin.json"), JSON.stringify({
    name: slug, version: "1.0.0", description, interface: { displayName: title, shortDescription: description },
  }));
}
writeFileSync(marketplacePath, JSON.stringify({
  name: marketplace, interface: { displayName: "Windows QA Local Marketplace" },
  plugins: fixtures.map(({ slug }) => ({
    name: slug, source: { source: "local", path: "./qa-local-plugins/" + slug },
    policy: { installation: "AVAILABLE", authentication: "ON_INSTALL" }, category: "Productivity",
  })),
}));

function command(binary, args, timeout = 4500) {
  const result = spawnSync(binary, args, { encoding: "utf8", timeout });
  return { status: result.status, out: result.stdout?.trim() ?? "", error: result.stderr?.trim() ?? "" };
}
function observe(action, value = "", timeout = 7000) {
  const args = ["-NoProfile", "-NonInteractive", "-File", join(scratch, "observe.ps1"), action];
  if (value) args.push(value);
  return command(shell, args, timeout);
}
async function snapshot(name, states = []) {
  const path = join(evidence, name + ".png");
  if (states.length) {
    try {
      const image = await callRenderer(states[0].debuggerUrl, "Page.captureScreenshot", { format: "png", fromSurface: true });
      if (image.data) {
        writeFileSync(path, Buffer.from(image.data, "base64"));
        return { screenshot: name + ".png", source: "Signed app renderer on loopback" };
      }
    } catch { /* Native-window observation remains available after a renderer capture miss. */ }
  }
  const capture = observe("screenshot", path);
  if (capture.status !== 0) return { capture };
  return { screenshot: name + ".png", ...JSON.parse(capture.out) };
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

let stage = "official bundled CLI";
try {
  proof.bundledCli = { path: executable, version: command(executable, ["--version"]) };
  assert.equal(proof.bundledCli.version.status, 0);
  stage = "read local documentation-only marketplace";
  const markets = command(executable, ["plugin", "marketplace", "list"], 10000);
  const available = command(executable, ["plugin", "list", "--available", "--json"], 10000);
  proof.fixtureMarketplace = {
    listed: markets.status === 0 && markets.out.includes(marketplace),
    bothPluginsListed: available.status === 0 && fixtures.every(({ slug }) => available.out.includes(slug)),
    marketplaceExitCode: markets.status,
    pluginsExitCode: available.status,
    marketplaceDiagnostic: markets.error.slice(0, 450),
    pluginDiagnostic: available.error.slice(0, 450),
  };
  stage = "warm stock desktop with supported credential-free provider";
  proof.stockAliasLaunch = observe("warm", String(debugPort));
  assert.equal(proof.stockAliasLaunch.status, 0, "The packaged ChatGPT startup alias failed");
  const before = await inspectFor(22000, state => state.text.includes("Sign in") || state.text.includes("New chat") || state.skipWorkSetup);
  proof.before = before.map(truncate);
  proof.beforeWindow = await snapshot("before", before);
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
    proof.afterSetupWindow = await snapshot("after-optional-setup", afterSetup);
    assert.ok(afterSetup.some(state => !state.skipWorkSetup && state.text.trim()),
      "The native preference screen remained visible");
    assert.ok(!afterSetup.some(state => /^(Welcome to ChatGPT[\s\S]*Sign in|Sign in to ChatGPT|Sign in to continue|Continue to sign in)/iu.test(state.text.trim())),
      "The stock desktop stopped at account sign-in after skipping optional preferences");
  } else {
    assert.ok(before.length, "No renderer observed from the stock packaged execution alias");
    assert.ok(!before.some(state => /^(Welcome to ChatGPT[\s\S]*Sign in|Sign in to ChatGPT|Sign in to continue|Continue to sign in)/iu.test(state.text.trim())),
      "The stock Windows desktop stopped at account sign-in with the isolated custom provider configured");
  }

  stage = "wait for stock Windows app sandbox and AppX activation readiness";
  const ready = await waitForWindowsReadiness();
  proof.readinessWindow = await snapshot("windows-readiness", ready.states);
  assert.ok(ready.passed, "Stock app sandbox and signed AppX registration did not both settle within the bounded wait");

  stage = "start a normal stock Shell workspace after setup";
  assert.equal(observe("close").status, 0);
  const closeDeadline = Date.now() + 20000;
  let remaining = [];
  do {
    const processes = observe("owned");
    assert.equal(processes.status, 0);
    remaining = JSON.parse(processes.out);
    if (remaining.length) await wait(800);
  } while (remaining.length && Date.now() < closeDeadline);
  assert.equal(remaining.length, 0, "Setup executable did not terminate");
  proof.stockBlankLaunch = dispatch("codex://threads/new");
  stage = "capture visible original Windows workspace";
  const baseline = await waitForNative(fixtures[0].title, windows => windows.length === 1 &&
    windows[0].foreground && windows[0].visibleLabels.includes("New chat") && !windows[0].fixtureTitleInContent);
  assert.ok(baseline.matches, "A stock signed app window with an empty workspace was required");
  const original = baseline.windows[0];
  proof.baseline = original;
  proof.baselineWindow = await snapshot("baseline");
  proof.results = {};
  for (const fixture of fixtures) {
    stage = "stock Shell dispatch for " + fixture.slug;
    const options = { action: "local-plugin", target: fixture.slug, marketplacePath, mode: fixture.mode };
    const uri = getAgentLink("codex", "desktop", options);
    const expected = "codex://plugins/" + fixture.slug + "?marketplacePath=" + encodeURIComponent(marketplacePath) +
      (fixture.mode ? "&mode=share" : "");
    assert.equal(uri, expected);
    assert.equal(getAgentLink("chatgpt", "desktop", options), expected);
    const before = observe("native", fixture.title);
    const windowBefore = before.status === 0 ? JSON.parse(before.out) : [];
    assert.ok(windowBefore.some(window => window.foreground));
    assert.ok(windowBefore.every(window => !window.fixtureTitleInContent), "Fixture already appeared before dispatch");
    const result = { title: fixture.title, mode: fixture.mode ?? "detail", dispatch: dispatch(uri), baseline: windowBefore };
    proof.results[result.mode] = result;
    saveProgress();
    if (result.dispatch.image) assert.equal(result.dispatch.image.toLowerCase(), pidExe.toLowerCase());
    const exactDetails = window => window.foreground &&
      window.fixtureTitleInContent && window.visibleLabels.includes(description) && window.visibleLabels.includes("Install plugin");
    const shareDialog = window => window.foreground &&
      window.visibleLabels.some(control => shareControls.includes(control));
    const observation = await waitForNative(fixture.title, windows => windows.some(fixture.mode ? shareDialog : exactDetails),
      fixture.mode ? 17000 : 26000);
    result.windows = observation.windows;
    result.exactDetailsVisible = observation.windows.some(exactDetails);
    result.reusedOriginalWindow = observation.windows.some(window => exactDetails(window) &&
      window.pid === original.pid && window.windowHandle === original.windowHandle);
    result.shareControlVisible = observation.windows.some(shareDialog);
    result.window = await snapshot(result.mode);
    assert.equal(result.window.saved, true, "Expected the owned foreground destination screenshot");
    saveProgress();
  }
  stage = "audit fixture outcomes";
  proof.pluginCacheWritten = fixtures.some(({ slug }) =>
    existsSync(join(process.env.CODEX_HOME, "plugins", "cache", marketplace, slug)));
  assert.equal(proof.pluginCacheWritten, false);
  assert.deepEqual(proof.gatewayRequests, []);
  assert.equal(proof.results.detail.exactDetailsVisible, true, "Exact local plugin details were unavailable");
  assert.ok(proof.results.share.exactDetailsVisible || proof.results.share.shareControlVisible,
    "Share URL did not resolve even to its separate local plugin");
} catch (error) {
  proof.blocker = { stage, message: error.message };
  process.exitCode = 1;
} finally {
  writeFileSync(join(evidence, "proof.json"), JSON.stringify(proof, null, 2) + "\n");
  console.log(JSON.stringify(proof, null, 2));
  observe("close");
  service.close();
}

function dispatch(uri) {
  const called = observe("dispatch", uri, 14000);
  assert.equal(called.status, 0, "Stock Windows Shell dispatch failed: " + JSON.stringify(called));
  const receipt = JSON.parse(called.out);
  assert.equal(receipt.shellAccepted, true);
  return { uri, ...receipt };
}
function saveProgress() {
  writeFileSync(join(evidence, "plugin-progress.json"), JSON.stringify(proof.results, null, 2) + "\n");
}
async function waitForNative(expected, match, ms = 27000) {
  const deadline = Date.now() + ms;
  let windows = [];
  while (Date.now() < deadline) {
    const result = observe("native", expected, 7000);
    if (result.status === 0 && result.out) {
      windows = JSON.parse(result.out);
      if (match(windows)) return { matches: true, windows };
    }
    await wait(800);
  }
  return { matches: false, windows };
}
async function waitForWindowsReadiness() {
  const deadline = Date.now() + 235000;
  let states = [];
  let stable = 0;
  proof.readinessSamples = [];
  while (Date.now() < deadline) {
    states = await inspectFor(2600, state => Boolean(state.text.trim()));
    const windows = observe("readiness", "", 12500);
    const installed = windows.status === 0 && windows.out ? JSON.parse(windows.out) : { observerError: windows };
    const signedPackageReady = installed.package?.expectedPublisher && installed.package?.status === "Ok";
    const visibleUiReady = states.some(state => state.text.includes("New chat") && state.text.includes("QA loopback metadata only") &&
      !/Finishing Windows setup|creating a sandbox|app(?:lication)? is updating/iu.test(state.text));
    const sample = { elapsedSeconds: Math.round((235000 - deadline + Date.now()) / 1000), signedPackageReady, visibleUiReady, installed,
      native: states.map(truncate) };
    proof.readinessSamples.push(sample);
    writeFileSync(join(evidence, "readiness-progress.json"), JSON.stringify(proof.readinessSamples, null, 2) + "\n");
    console.log("Windows readiness", JSON.stringify({ seconds: sample.elapsedSeconds, signedPackageReady, visibleUiReady, service: installed.installedService?.state ?? null }));
    stable = signedPackageReady && visibleUiReady ? stable + 1 : 0;
    if (stable >= 2) return { passed: true, states };
    await wait(7100);
  }
  return { passed: false, states };
}
function truncate({ debuggerUrl, ...state }) { return { ...state, text: state.text.slice(0, 2000) }; }
async function inspectFor(ms, success) {
  const deadline = Date.now() + ms;
  let states = [];
  while (Date.now() < deadline) {
    if (!proof.rendererListener) {
      const observed = observe("listen", String(debugPort), 4500);
      if (observed.status === 0 && observed.out) {
        const listening = JSON.parse(observed.out);
        if (listening.length) {
          proof.rendererListener = listening;
          assert.ok(listening.every(listener => listener.address === "127.0.0.1" &&
            listener.image?.toLowerCase() === pidExe.toLowerCase()), "Renderer observer was not the signed app on loopback only");
        }
      }
    }
    if (proof.rendererListener) {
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
      return { location: location.href, text, title: document.title, skipWorkSetup };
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
