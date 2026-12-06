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

const capture = (name) => {
  const photo = join(evidence, name + ".png");
  const result = command("scrot", ["--overwrite", photo]);
  if (result.status !== 0) return null;
  const active = command("xdotool", ["getactivewindow"]).out;
  const owner = command("xdotool", ["getwindowpid", active]).out;
  if (!owned().some(app => String(app.pid) === owner)) return null;
  const text = command("tesseract", [photo, "stdout", "--psm", "11"], 9000).out;
  const tsv = command("tesseract", [photo, "stdout", "--psm", "11", "tsv"], 9000).out;
  return { photo, text, owner, active, lines: tsv.split("\n").slice(1).map(line => line.split("\t")) };
};
async function untilFrame(name, expression, milliseconds = 24000) {
  const deadline = Date.now() + milliseconds;
  while (Date.now() < deadline) {
    const frame = capture(name);
    if (frame && expression.test(frame.text)) return frame;
    await wait(900);
  }
  return null;
}

let stage = "warm stock desktop with supported credential-free provider";
try {
  const mime = "x-scheme-handler/codex";
  proof.gioBefore = command("gio", ["mime", mime]);
  assert.match(proof.gioBefore.out, /chatgpt\.desktop/u);
  proof.stockSelected = command("xdg-mime", ["default", "chatgpt.desktop", mime]);
  assert.equal(proof.stockSelected.status, 0);
  await wait(1000);
  assert.equal(owned().length, 0, "The disposable stock app was already running");
  proof.coldLaunch = true;
  stage = "stock XDG dispatch of exact documented pet install link";
  const options = { action: "pet-install", target: label, imageUrl, description, spriteVersionNumber: "1" };
  const uri = getAgentLink("codex", "desktop", options);
  const expected = `codex://pets/install?name=${encodeURIComponent(label)}&imageUrl=${encodeURIComponent(imageUrl)}&description=${encodeURIComponent(description)}&spriteVersionNumber=1`;
  assert.equal(uri, expected);
  assert.equal(getAgentLink("chatgpt", "desktop", options), expected);
  const petsPath = join(process.env.CODEX_HOME, "pets");
  const petsBefore = existsSync(petsPath) ? readdirSync(petsPath).sort() : [];
  proof.dispatch = dispatch(uri);
  const observed = await untilFrame("after-pet-link", /Dewey Review|Which best describes your work|Sign in/iu, 42000) ??
    capture("after-pet-link");
  assert.ok(observed, "No signed stock process owned a native window after XDG dispatch");
  proof.after = { text: observed.text, owner: observed.owner, active: observed.active };
  proof.reviewVisible = /Dewey Review/iu.test(observed.text) && /Install|Add pet/iu.test(observed.text);
  const nativeOwner = owned().find(candidate => String(candidate.pid) === observed.owner);
  proof.ownedExactArgv = Boolean(nativeOwner?.argv.includes(uri));
  proof.publicFixtureUrl = imageUrl;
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
