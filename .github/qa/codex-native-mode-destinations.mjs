import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { pathToFileURL } from "node:url";
const { getAgentLink } = await import(pathToFileURL(process.argv[3]).href);

const scratch = process.argv[2];
const evidence = join(scratch, "evidence");
const pidExe = "/usr/lib/chatgpt/ChatGPT";
const debugPort = 14637;
const proof = { appVersion: "26.1201.41126", packageVersion: "0.1.86", accountUsed: false, promptSubmitted: false, gatewayRequests: [] };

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
function ownsActiveWindow() {
  const active = Number(command("xdotool", ["getactivewindow"]).out);
  const processes = owned();
  return command("wmctrl", ["-lp"]).out.split("\n").some(line => {
    const [window, , pid] = line.trim().split(/\s+/u);
    return Number(window) === active && processes.some(app => app.pid === Number(pid));
  });
}
async function clickControl(state, control) {
  assert.equal(ownsActiveWindow(), true, "The expected window lost focus");
  const { x, y } = control;
  await callRenderer(state.debuggerUrl, "Input.dispatchMouseEvent",
    { type: "mousePressed", x, y, button: "left", clickCount: 1 });
  await callRenderer(state.debuggerUrl, "Input.dispatchMouseEvent",
    { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
}
function snapshot(name) {
  if (!ownsActiveWindow()) return { activeOwned: false };
  const image = join(evidence, name + ".png");
  const capture = command("scrot", [image]);
  if (capture.status !== 0) return { capture };
  const recognized = command("tesseract", [image, "stdout", "--psm", "11"], 8500);
  return { activeOwned: true, screenshot: name + ".png", visibleText: recognized.out };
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
  stage = "warm stock desktop with supported credential-free provider";
  const mime = "x-scheme-handler/codex";
  proof.gioBefore = command("gio", ["mime", mime]);
  assert.match(proof.gioBefore.out, /chatgpt\.desktop/u);
  proof.stockSelected = command("xdg-mime", ["default", "chatgpt.desktop", mime]);
  assert.equal(proof.stockSelected.status, 0);
  desktop = spawn("chatgpt", ["--remote-debugging-address=127.0.0.1", "--remote-debugging-port=" + debugPort], { stdio: "ignore" });
  const before = await inspectFor(23000, state => accountGate(state) || isCodex(state) || state.workModeControl || state.workPreferences);
  proof.before = before.map(truncate);
  proof.beforeWindow = snapshot("before");
  assert.ok(!before.some(accountGate), "Stock first launch requires an account");
  const onboarding = before.find(state => state.workPreferences);
  if (onboarding) {
    assert.ok(onboarding.engineering && onboarding.suggestions);
    if (onboarding.suggestions.checked) await clickControl(onboarding, onboarding.suggestions);
    await clickControl(onboarding, onboarding.engineering);
    const choices = await inspectFor(12000, state => state.workPreferences && state.suggestions?.checked === false && state.continueWork);
    const updated = choices.find(state => state.workPreferences && state.suggestions?.checked === false && state.continueWork);
    assert.ok(updated, "Optional preferences did not visibly show the synthetic Engineering choice and personalization off");
    await clickControl(updated, updated.continueWork);
    const offer = await inspectFor(17000, state => state.skipOptional || isCodex(state) || state.workModeControl || accountGate(state));
    proof.taskOffer = offer.map(truncate);
    proof.taskOfferWindow = snapshot("after-preference");
    assert.ok(!offer.some(accountGate));
    const skip = offer.find(state => state.skipOptional);
    if (skip) {
      await clickControl(skip, skip.skipOptional);
      const confirmation = await inspectFor(15000, state => state.confirmSkip || isCodex(state) || state.workModeControl || accountGate(state));
      proof.skipConfirmation = confirmation.map(truncate);
      assert.ok(!confirmation.some(accountGate));
      const confirm = confirmation.find(state => state.confirmSkip);
      if (confirm) await clickControl(confirm, confirm.confirmSkip);
    }
  }

  stage = "verify ready local workspace and exact mode control";
  const ready = await inspectFor(20000, state => isCodex(state) || state.workModeControl || accountGate(state));
  proof.ready = ready.map(truncate);
  proof.readyWindow = snapshot("ready-baseline");
  assert.ok(!ready.some(accountGate));
  if (!ready.some(isCodex)) {
    const baseline = ready.find(state => state.workModeControl);
    assert.ok(baseline, "The owned workspace lacks one visible hit-testable ChatGPT Work mode button");
    stage = "open stock mode switcher";
    await clickControl(baseline, baseline.workModeControl);
    const menu = await inspectFor(9000, state => state.codexModeChoice !== null);
    proof.modeMenu = menu.map(truncate);
    const picker = menu.find(state => state.modeMenu.length > 0 && state.codexModeChoice);
    assert.ok(picker, "The stock menu exposes no unique, visible, enabled and hit-testable Codex mode choice");
    stage = "select Codex through the stock mode switcher";
    await clickControl(picker, picker.codexModeChoice);
    proof.selectedStockCodex = true;
  }
  const selected = await inspectFor(17500, state => isCodex(state) || accountGate(state));
  proof.afterModeChoice = selected.map(truncate);
  proof.afterModeChoiceWindow = snapshot("after-codex-mode-choice");
  assert.ok(!selected.some(accountGate), "The genuine Codex workspace requires account sign-in or access");
  assert.ok(selected.some(isCodex), "The app did not show an active Codex-mode control and workspace");

  assert.ok(!selected.some(state => state.skillsSelected));
  stage = "dispatch exact Skills link in active Codex mode";
  const options = { action: "skills" };
  const uri = getAgentLink("codex", "desktop", options);
  assert.equal(uri, "codex://skills");
  assert.equal(getAgentLink("chatgpt", "desktop", options), uri);
  proof.dispatch = dispatch(uri);
  const destination = await inspectFor(18000, state => state.skillsSelected || accountGate(state));
  proof.destination = destination.map(truncate);
  proof.window = snapshot("skills-after-link");
  assert.equal(proof.dispatch.code, 0);
  assert.ok(gio.includes(uri), "Exact URL missing from the GIO launch signal");
  assert.ok(!destination.some(accountGate), "Skills requires account access");
  assert.ok(destination.some(state => state.skillsSelected), "Skills was not the active tab after the exact stock dispatch");
  proof.result = "Exact stock Skills tab activation";
} catch (error) {
  proof.blocker = { stage, message: error.message };
  process.exitCode = 1;
} finally {
  if (proof.gatewayRequests.some(request => request.method !== "GET" || request.route !== "/v1/models")) {
    proof.unexpectedGatewayRequest = true;
    process.exitCode = 1;
  }
  proof.exactGioDelivery = Boolean(proof.dispatch && gio.includes(proof.dispatch.uri));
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

function isCodex(state) {
  return state.codexModeCurrent && state.buttons.some(label => /^(?:New chat|New thread)$/iu.test(label)) && !state.modeMenu.length;
}
function accountGate(state) {
  return /^(?:(?:Welcome to ChatGPT[\s\S]*|)Sign in(?: to|$)|Continue to sign in)/iu.test(state.text.trim()) ||
    state.headings.some(word => /^(?:Sign in|Log in|Connect your account|Upgrade to use Codex|Codex is unavailable)/iu.test(word));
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
      const results = await Promise.allSettled(targets.filter(target => target.type === "page" && target.url === "app://-/index.html").map(inspect));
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
      const visible = element => element.getClientRects().length > 0 &&
        getComputedStyle(element).visibility === "visible";
      const label = element => element.getAttribute("aria-label") || element.innerText?.trim() || "";
      const firstLine = text => (text || "").split(String.fromCharCode(10))[0].trim();
      const exactText = element => firstLine(element.innerText) || firstLine(label(element));
      const buttonNodes = Array.from(document.querySelectorAll('button,[role="button"]')).filter(visible);
      const labels = query => Array.from(document.querySelectorAll(query)).filter(visible).map(label).filter(Boolean);
      const hitPoint = element => {
        const bounds = element.getBoundingClientRect();
        const x = bounds.x + bounds.width / 2, y = bounds.y + bounds.height / 2;
        if (element.matches('[aria-disabled="true"],:disabled') || !element.contains(document.elementFromPoint(x, y))) return null;
        return { x, y };
      };
      const uniquePoint = elements => elements.length === 1 ? hitPoint(elements[0]) : null;
      const button = word => uniquePoint(buttonNodes.filter(element => exactText(element) === word));
      const workPreferences = ["Welcome to the ChatGPT desktop app", "Which best describes your work?",
        "Engineering", "Suggest personalized tasks"].every(value => text.includes(value));
      const leafLabel = word => {
        const exact = Array.from(document.querySelectorAll("body *")).filter(element =>
          !element.childElementCount && visible(element) && element.innerText?.trim() === word);
        return exact.length === 1 ? exact[0] : null;
      };
      function choice(word, selector) {
        const caption = leafLabel(word);
        if (!caption) return null;
        let holder = caption;
        for (let i = 0; holder && i < 5; i++, holder = holder.parentElement) {
          const toggles = Array.from(holder.querySelectorAll(selector));
          if (toggles.length !== 1) continue;
          const control = toggles[0];
          const state = control.getAttribute("aria-checked");
          const checked = typeof control.checked === "boolean" ? control.checked :
            state === "true" ? true : state === "false" ? false : null;
          const point = hitPoint(caption);
          if (point && typeof checked === "boolean") return { ...point, checked };
        }
        return null;
      }
      const engineering = workPreferences ? choice("Engineering", 'input[type="radio"],[role="radio"]') : null;
      const suggestions = workPreferences ? choice("Suggest personalized tasks",
        'input[type="checkbox"],[role="checkbox"],[role="switch"]') : null;
      const continueWork = engineering?.checked === true && suggestions?.checked === false ? button("Continue") : null;
      const skipOptional = text.includes("Start with a simple task to see how it works:") &&
        text.includes("Leave a note on my") && text.includes("Turn this spreadsheet") ? button("Skip") : null;
      const confirmSkip = text.includes("Skip setup?") && text.includes("Keep setting up") ? button("Go to ChatGPT") : null;
      const workMode = buttonNodes.filter(element => exactText(element) === "ChatGPT Work" &&
        element.getAttribute("aria-label") === "Switch mode, current mode: ChatGPT Work");
      const codexMode = buttonNodes.filter(element =>
        (exactText(element) === "Codex" || element.getAttribute("aria-label") === "Switch mode, current mode: Codex") &&
        element.getBoundingClientRect().x < 400 && element.getBoundingClientRect().y < 150 &&
        !element.closest('[role="menu"],[role="listbox"]'));
      const popup = Array.from(document.querySelectorAll('[role="menu"],[role="listbox"],[data-slot="dropdown-menu-content"]')).filter(visible);
      const menuNodes = popup.flatMap(menu => Array.from(menu.querySelectorAll(
        '[role="menuitem"],[role="menuitemradio"],[role="option"],button'))).filter(visible);
      const modeMenu = [...new Set(menuNodes)].map(node => ({ role: node.getAttribute("role") || node.tagName,
        label: label(node), visibleLabel: exactText(node), disabled: node.matches('[aria-disabled="true"],:disabled') }));
      const codexMenuNodes = [...new Set(menuNodes.filter(node => exactText(node) === "Codex" || label(node) === "Switch to Codex"))];
      const codexModeChoice = uniquePoint(codexMenuNodes.filter(node =>
        !codexMenuNodes.some(other => other !== node && other.contains(node))));
      const headings = labels('h1,h2,h3,[role="heading"]');
      const buttons = buttonNodes.map(label).filter(Boolean);
      const tabNodes = Array.from(document.querySelectorAll('[role="tab"],button')).filter(visible);
      const tabs = tabNodes.filter(element => ["Skills", "Plugins"].includes(exactText(element))).map(element => ({
        name: exactText(element), role: element.getAttribute("role") || element.tagName,
        selected: element.getAttribute("aria-selected"), pressed: element.getAttribute("aria-pressed"),
        state: element.getAttribute("data-state"), current: element.getAttribute("aria-current"),
        className: element.getAttribute("class"), background: getComputedStyle(element).backgroundColor,
      }));
      const skillsSelected = tabs.some(tab => tab.name === "Skills" &&
        (tab.selected === "true" || tab.pressed === "true" || tab.state === "active" || tab.current === "page"));
      return { location: location.href, text, title: document.title, headings, buttons,
        workPreferences, engineering, suggestions, continueWork, skipOptional, confirmSkip,
        workModeControl: uniquePoint(workMode), codexModeCurrent: codexMode.length === 1,
        popupCount: popup.length, modeMenu, codexModeChoice, tabs, skillsSelected };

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
