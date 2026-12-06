import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { getAgentLink } from "agent-deeplinks";

const scratch = process.argv[2];
const evidence = join(scratch, "evidence");
const pidExe = "/usr/lib/chatgpt/ChatGPT";
const label = "Dewey Review + Café";
const description = "An official sprite in a review-only fixture.";
const imageUrl = "https://persistent.oaistatic.com/codex/pets/v1/dewey-spritesheet-v4.webp";
const debugPort = 14637;
const proof = { packageBuiltFromCheckout: true, appVersion: "26.1201.41126", accountUsed: false,
  installClicked: false, turnStarted: false, gatewayRequests: [] };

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

let stage = "warm stock desktop with supported credential-free provider";
let desktop;
try {
  const mime = "x-scheme-handler/codex";
  proof.gioBefore = command("gio", ["mime", mime]);
  assert.match(proof.gioBefore.out, /chatgpt\.desktop/u);
  proof.stockSelected = command("xdg-mime", ["default", "chatgpt.desktop", mime]);
  assert.equal(proof.stockSelected.status, 0);
  desktop = spawn("chatgpt", ["--remote-debugging-address=127.0.0.1", "--remote-debugging-port=" + debugPort], { stdio: "ignore" });
  async function clickSafe(state, control) {
    const { x, y } = control;
    await callRenderer(state.debuggerUrl, "Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
    await callRenderer(state.debuggerUrl, "Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
  }
  const before = await inspectFor(23000, state => state.workPreferences || state.text.includes("New chat"));
  proof.before = before.map(truncate);
  proof.beforeWindow = snapshot("before");
  const onboarding = before.find(state => state.workPreferences);
  if (onboarding) {
    assert.ok(onboarding.engineering && onboarding.suggestions && typeof onboarding.suggestions.checked === "boolean");
    if (onboarding.suggestions.checked) await clickSafe(onboarding, onboarding.suggestions);
    await clickSafe(onboarding, onboarding.engineering);
    const choices = await inspectFor(12000, state => state.workPreferences && state.suggestions?.checked === false && state.continueWork);
    const updated = choices.find(state => state.workPreferences && state.suggestions?.checked === false && state.continueWork);
    proof.firstRunChoices = choices.map(truncate);
    proof.firstRunChoicesWindow = snapshot("work-preferences");
    assert.ok(updated, "Synthetic Engineering choice and suggestions-off verification failed");
    await clickSafe(updated, updated.continueWork);
    const offer = await inspectFor(17000, state => state.skipOptional || state.text.includes("New chat"));
    proof.taskOffer = offer.map(truncate);
    proof.taskOfferWindow = snapshot("after-preference");
    const skip = offer.find(state => state.skipOptional);
    if (skip) {
      await clickSafe(skip, skip.skipOptional);
      const confirmation = await inspectFor(15000, state => state.confirmSkip || state.text.includes("New chat"));
      proof.skipConfirmation = confirmation.map(truncate);
      const confirm = confirmation.find(state => state.confirmSkip);
      if (confirm) await clickSafe(confirm, confirm.confirmSkip);
    }
  }

  stage = "verify ready local workspace";
  const ready = await inspectFor(14000, state => state.text.includes("New chat") && state.text.includes("QA loopback metadata only"));
  proof.ready = ready.map(truncate);
  assert.ok(ready.some(state => state.text.includes("New chat") && !state.petNameVisible), "The cold-owned app never reached the expected blank local workspace");
  stage = "stock XDG dispatch of exact documented pet install link";
  const options = { action: "pet-install", target: label, imageUrl, description, spriteVersionNumber: "1" };
  const uri = getAgentLink("codex", "desktop", options);
  const expected = `codex://pets/install?name=${encodeURIComponent(label)}&imageUrl=${encodeURIComponent(imageUrl)}&description=${encodeURIComponent(description)}&spriteVersionNumber=1`;
  assert.equal(uri, expected);
  assert.equal(getAgentLink("chatgpt", "desktop", options), expected);
  assert.ok(!ready.some(state => state.petNameVisible));
  const petsPath = join(process.env.CODEX_HOME, "pets");
  const petsBefore = existsSync(petsPath) ? readdirSync(petsPath).sort() : [];
  proof.dispatch = dispatch(uri);
  const observed = await inspectFor(24000, state => state.petNameVisible && state.petReviewControl);
  proof.after = observed.map(truncate);
  proof.reviewVisible = observed.some(state => state.petNameVisible && state.petReviewControl);
  proof.window = snapshot("after-pet-link");
  stage = "verify read-only outcomes";
  proof.localPetsUnchanged = JSON.stringify(existsSync(petsPath) ? readdirSync(petsPath).sort() : []) === JSON.stringify(petsBefore);
  assert.equal(proof.localPetsUnchanged, true, "The fixture was unexpectedly installed");
  assert.ok(proof.gatewayRequests.every(r => r.method === "GET" && r.route === "/v1/models"));
  assert.equal(proof.dispatch.code, 0);
  assert.ok(gio.includes(uri), "GIO did not record the exact URL");
} catch (error) {
  proof.blocker = { stage, message: error.message };
  process.exitCode = 1;
} finally {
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
      const visible = node => node.getClientRects().length > 0 && getComputedStyle(node).visibility !== "hidden";
      const coordinate = node => {
        if (!node) return null;
        const {x,y,width,height} = node.getBoundingClientRect();
        return {x:x+width/2,y:y+height/2};
      };
      const button = (word) => {
        const matches = [...document.querySelectorAll("button,[role=button]")].filter(node =>
          visible(node) && node.innerText.trim() === word && !node.disabled && node.getAttribute("aria-disabled") !== "true");
        return matches.length === 1 ? coordinate(matches[0]) : null;
      };
      const labelNode = (word) => {
        const matches = [...document.querySelectorAll("body *")].filter(node =>
          !node.childElementCount && visible(node) && node.innerText?.trim() === word);
        return matches.length === 1 ? matches[0] : null;
      };
      const workPreferences = ["Welcome to the ChatGPT desktop app", "Engineering", "Suggest personalized tasks"].every(w => text.includes(w)) &&
        (/Which best describes your work|What type of work do you do/i.test(text));
      const engineering = workPreferences ? coordinate(labelNode("Engineering")) : null;
      let suggestions = null;
      if (workPreferences) {
        const textLabel = labelNode("Suggest personalized tasks");
        let holder = textLabel;
        for (let i = 0; holder && i < 5 && !suggestions; i++, holder = holder.parentElement) {
          const toggles = [...holder.querySelectorAll("input[type=checkbox],[role=checkbox],[role=switch]")];
          if (toggles.length !== 1) continue;
          const control = toggles[0];
          const aria = control.getAttribute("aria-checked");
          const checked = typeof control.checked === "boolean" ? control.checked : aria === "true" ? true : aria === "false" ? false : null;
          if (typeof checked === "boolean") suggestions = {...coordinate(textLabel),checked};
        }
      }
      const continueWork = workPreferences ? button("Continue") : null;
      const skipOptional = !workPreferences && /first task|try a task|suggested task|let's start by|ChatGPT can help/i.test(text) ? button("Skip") : null;
      const confirmSkip = /Skip setup/i.test(text) ? button("Go to ChatGPT") : null;
      const findExact = (query, word) => Array.from(document.querySelectorAll(query))
        .some(element => visible(element) && element.innerText?.trim() === word);
      const petNameVisible = text.includes(${JSON.stringify(label)});
      const petDescription = text.includes(${JSON.stringify(description)});
      const petReviewControl = ['Install', 'Add pet', 'Install pet', 'Add'].some(word =>
        findExact('button,[role="button"]', word));
      return { location: location.href, text, title: document.title, workPreferences, engineering, suggestions, continueWork, skipOptional, confirmSkip, petNameVisible, petDescription, petReviewControl };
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
