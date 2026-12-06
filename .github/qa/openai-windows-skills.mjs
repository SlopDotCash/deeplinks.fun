import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { getAgentLink } from "agent-deeplinks";

const scratch = process.argv[2];
const evidence = join(scratch, "evidence");
const app = process.env.OPENAI_QA_EXE;
const cli = process.env.OPENAI_QA_CLI;
const shell = process.env.OPENAI_QA_SHELL;
const uri = getAgentLink("codex", "desktop", { action: "skills" });
assert.equal(uri, "codex://skills");
assert.equal(getAgentLink("chatgpt", "desktop", { action: "skills" }), uri);
const proof = { packageVersion: "0.1.87", accountUsed: false, promptSubmitted: false,
  skillsClicked: false, installs: 0, gatewayRequests: [], startupActions: [], modeActions: [] };

const service = createServer((request, response) => {
  const metadata = request.method === "GET" && request.url === "/v1/models";
  proof.gatewayRequests.push({ method: request.method, metadata });
  response.writeHead(metadata ? 200 : 405, { "Content-Type": "application/json" });
  response.end(JSON.stringify(metadata
    ? { object: "list", data: [{ id: "gpt-6-sol", object: "model" }] }
    : { error: { message: "QA provider serves model metadata only" } }));
});
await new Promise(resolve => service.listen(0, "127.0.0.1", resolve));
writeFileSync(join(process.env.CODEX_HOME, "config.toml"),
  `model = "gpt-6-sol"
model_provider = "qa-local"
web_search = "disabled"
approval_policy = "never"
sandbox_mode = "read-only"
[model_providers.qa-local]
name = "QA loopback metadata only"
base_url = "http://127.0.0.1:${service.address().port}/v1"
wire_api = "responses"
requires_openai_auth = false
`);

let stage = "verify signed app setup";
function annotate(record) {
  console.log("::notice title=Windows Codex Skills::" + JSON.stringify(record).replaceAll("%", "%25"));
}

function observe(action, value, timeout = 9000) {
  const args = ["-NoProfile", "-NonInteractive", "-File", join(scratch, "observe.ps1"), action];
  if (value) args.push(value);
  const result = spawnSync(shell, args, { encoding: "utf8", timeout, windowsHide: true });
  return { ok: result.status === 0, data: result.stdout?.trim(), error: result.error?.code ?? result.stderr?.trim() };
}

function checked(action, value, timeout) {
  const result = observe(action, value, timeout);
  assert.ok(result.ok, action + ": " + (result.error || "native operation failed"));
  return result.data ? JSON.parse(result.data) : null;
}

function screenshot(name) {
  const result = observe("screenshot", join(evidence, name + ".png"), 24000);
  return result.ok ? JSON.parse(result.data) : { saved: false, error: result.error };
}

function dispatch(target) {
  const receipt = checked("dispatch", target, 16000);
  assert.equal(receipt.shellAccepted, true);
  if (receipt.image) assert.equal(receipt.image.toLowerCase(), app.toLowerCase());
  return { uri: target, ...receipt };
}

function ownedState() {
  const observed = observe("native", "", 14000);
  if (!observed.ok || !observed.data) return null;
  const windows = JSON.parse(observed.data);
  return windows.find(window => window.foreground) ?? null;
}

const accountOrTerms = ["Sign in", "Log in", "Continue with Google", "Continue with Apple",
  "Create an account", "Enter your email", "Enter your API key", "Accept terms", "I agree"];
function assertLocal(window) {
  const gate = accountOrTerms.find(label => window.labels.includes(label));
  assert.equal(gate, undefined, "Visible account or terms gate: " + gate);
}

try {
  const bundled = spawnSync(cli, ["--version"], { encoding: "utf8", timeout: 12000 });
  assert.equal(bundled.status, 0);
  proof.bundledCliVersion = bundled.stdout.trim();
  const publication = checked("readiness", "", 20000);
  assert.equal(publication.package.expectedPublisher, true);
  assert.equal(publication.package.status, "Ok");

  stage = "open the signed normal local workspace through Windows Shell";
  assert.deepEqual(checked("owned"), []);
  proof.blankLaunch = dispatch("codex://threads/new");
  const startupDeadline = Date.now() + 210000;
  let baseline;
  while (Date.now() < startupDeadline) {
    const current = ownedState();
    if (current) {
      proof.lastStartup = current;
      assertLocal(current);
      if (current.hasWorkspace && !current.labels.includes("Finishing Windows setup")) {
        baseline = current;
        break;
      }
      if (current.safeAction && !proof.startupActions.includes(current.safeAction)) {
        proof.startupScreenshot = screenshot("before-" + current.safeAction);
        const action = checked("ui-action", current.safeAction, 24000);
        assert.equal(action.performed, true);
        proof.startupActions.push(current.safeAction);
        annotate({ stage: "stock local onboarding", action: current.safeAction, pid: current.pid });
      }
    }
    await wait(1100);
  }
  assert.ok(baseline, "The signed app did not show an idle local workspace");
  proof.workBaseline = baseline;
  proof.workBaselineScreenshot = screenshot("initialized-workspace");

  stage = "verify active Codex mode after Windows sandbox setup";
  const modeDeadline = Date.now() + 80000;
  let mode = baseline;
  while (Date.now() < modeDeadline) {
    assertLocal(mode);
    if (mode.hasWorkspace && mode.emptyComposer && mode.labels.includes("Switch mode, current mode: Codex")) break;
    if (mode.modeAction === "open-mode-switcher" && !proof.modeActions.includes("open-mode-switcher")) {
      const action = checked("ui-action", "open-mode-switcher", 24000);
      assert.equal(action.performed, true);
      proof.modeActions.push("open-mode-switcher");
      annotate({ stage, action: "open-mode-switcher", pid: mode.pid, handle: mode.windowHandle });
    } else if (proof.modeActions.includes("open-mode-switcher") && !proof.modeSelection &&
      mode.labels.includes("Switch mode, current mode: ChatGPT Work")) {
      stage = "select exact OCR-anchored Codex mode option";
      proof.modeSelection = checked("select-ocr-codex", "", 38000);
      assert.equal(proof.modeSelection.performed, true);
      assert.equal(proof.modeSelection.pid, baseline.pid);
      assert.equal(proof.modeSelection.windowHandle, baseline.windowHandle);
      annotate({ stage, ...proof.modeSelection });
      stage = "verify active Codex mode and empty composer";
    }
    await wait(750);
    mode = ownedState() ?? mode;
    proof.lastMode = mode;
  }
  proof.modeScreenshot = screenshot("after-mode-selection");
  assert.ok(mode.hasWorkspace && mode.emptyComposer && mode.labels.includes("Switch mode, current mode: Codex"),
    "The app did not show active Codex mode and an empty composer");
  assert.equal(mode.pid, baseline.pid);
  assert.equal(mode.windowHandle, baseline.windowHandle);
  baseline = mode;

  proof.baseline = baseline;
  proof.baselineScreenshot = screenshot("workspace-before-skills");
  assert.ok(!baseline.tabs.some(tab => tab.name === "Skills" && tab.selected === true));
  annotate({ stage: "local workspace visible", pid: baseline.pid, handle: baseline.windowHandle, labels: baseline.labels });

  stage = "warm stock Shell opens exact Skills URL";
  proof.dispatch = dispatch(uri);
  annotate({ stage, uri, pid: baseline.pid, handle: baseline.windowHandle });
  const deadline = Date.now() + 26000;
  while (Date.now() < deadline) {
    const window = ownedState();
    if (window) {
      proof.after = window;
      assertLocal(window);
      if (window.tabs.some(tab => tab.name === "Skills" && tab.selected === true)) break;
    }
    await wait(700);
  }
  proof.afterScreenshot = screenshot("after-skills-link");
  assert.equal(proof.after?.pid, baseline.pid);
  assert.equal(proof.after?.windowHandle, baseline.windowHandle);
  assert.equal(proof.after?.tabs.filter(tab => tab.name === "Skills" && tab.selected === true).length, 1,
    "The native Skills tab did not report selected");
  proof.exactSkillsTabSelected = true;
} catch (error) {
  proof.blocker = { stage, message: String(error.message).slice(0, 500) };
  process.exitCode = 1;
} finally {
  if (proof.gatewayRequests.some(request => request.method !== "GET" || !request.metadata)) process.exitCode = 1;
  writeFileSync(join(evidence, "proof.json"), JSON.stringify(proof, null, 2) + "\n");
  annotate({ stage: "terminal native result", result: proof.exactSkillsTabSelected ?? false,
    observed: proof.after ?? proof.lastMode ?? proof.lastStartup, blocker: proof.blocker, requests: proof.gatewayRequests.length });
  observe("close");
  service.closeAllConnections();
  service.close();
}
