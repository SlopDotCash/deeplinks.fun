import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import {mkdir, readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";
import {setTimeout as pause} from "node:timers/promises";
import {getAgentLink, getAgentRoute} from "../../dist/index.js";

assert.equal(process.env.RUNNER_ENVIRONMENT, "github-hosted");
const scratch = process.argv[2];
const output = join(scratch, "evidence");
const profile = join(scratch, "profile");
await mkdir(profile, {mode: 0o700});
const run = (file, args, timeout = 8000) => execFileSync(file, args, {encoding: "utf8", timeout, stdio: ["ignore", "pipe", "pipe"]}).trim();
const observer = join(scratch, "observe");
const uri = getAgentLink("grok-bot", "desktop", {action: "settings", target: "appearance"});
assert.equal(uri, "grokbot://app/v1/settings?id=appearance");
assert.equal(getAgentRoute("grok-bot", "desktop", "settings").evidence, "source");
const hash = data => createHash("sha256").update(data).digest("hex");
const proof = {
  sourceCommit: process.env.GITHUB_SHA,
  builtActionsSha256: hash(await readFile(new URL("../../dist/actions.js", import.meta.url))),
  uri,
  packageAction: "settings",
  signedBundle: "/Applications/Grok Bot.app",
  publisherVersion: "1.3.0",
  accountUsed: false,
  termsChanged: false,
  settingChanged: false,
  promptSubmitted: false,
};

async function callDevTools(page, method, params = {}) {
  assert.match(page.webSocketDebuggerUrl, /^ws:\/\/127\.0\.0\.1:\d+\/devtools\/page\//);
  const connection = new WebSocket(page.webSocketDebuggerUrl);
  let timer;
  try {
    return await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error("DevTools response timeout")), 2500);
      connection.addEventListener("open", () => connection.send(JSON.stringify({id: 7, method, params})), {once: true});
      connection.addEventListener("error", () => reject(new Error("DevTools connection error")), {once: true});
      connection.addEventListener("message", ({data}) => {
        const message = JSON.parse(data);
        if (message.id !== 7) return;
        if (message.error) reject(new Error("DevTools response error"));
        else resolve(message.result);
      });
    });
  } finally {
    clearTimeout(timer);
    connection.close();
  }
}

function visibleGrokBotSignIn() {
  const visible = node => {
    const bounds = node.getBoundingClientRect();
    return bounds.width > 0 && bounds.height > 0 && getComputedStyle(node).visibility !== "hidden";
  };
  const labels = [...document.querySelectorAll("button,a,[role=button]")].filter(visible)
    .map(item => (item.innerText || item.getAttribute("aria-label") || "").trim());
  return {
    signInVisible: labels.some(label => /^(sign|log)\s+in(?:\s+with\b.*)?$/i.test(label)),
    grokVisible: /Grok/i.test(document.title + " " + document.body?.innerText),
  };
}

async function readRenderer(port) {
  const pages = await fetch(`http://127.0.0.1:${port}/json/list`, {signal: AbortSignal.timeout(600)})
    .then(response => response.json()).catch(() => []);
  for (const page of pages.filter(entry => entry.type === "page" && entry.webSocketDebuggerUrl)) {
    try {
      const response = await callDevTools(page, "Runtime.evaluate", {expression: `(${visibleGrokBotSignIn})()`, returnByValue: true});
      const state = response.result.value;
      if (state?.signInVisible && state?.grokVisible) return {page, ...state};
    } catch {}
  }
  return {count: pages.length};
}

async function observe(pid) {
  const capture = join(output, "grok-bot-signed-out.png");
  let maxOwnedWindows = 0;
  let maxRendererTargets = 0;
  const deadline = Date.now() + 62_000;
  while (Date.now() < deadline) {
    try {
      process.kill(pid, 0);
    } catch {
      return {maxOwnedWindows, maxRendererTargets, outcome: "signed process exited during window observation"};
    }
    const devTools = await readFile(join(profile, "DevToolsActivePort"), "utf8").catch(() => "");
    const port = Number(devTools.split("\n")[0]);
    if (port) {
      const renderer = await readRenderer(port);
      maxRendererTargets = Math.max(maxRendererTargets, renderer.count ?? 1);
      if (renderer.page) {
        const screenshot = await callDevTools(renderer.page, "Page.captureScreenshot", {format: "png"}).catch(() => null);
        if (screenshot?.data) {
          const bytes = Buffer.from(screenshot.data, "base64");
          await writeFile(capture, bytes);
          return {outcome: "signed-out renderer", screenshotSha256: hash(bytes), maxOwnedWindows, maxRendererTargets};
        }
      }
    }
    const {count, windowId} = JSON.parse(run(observer, ["window", String(pid)]));
    maxOwnedWindows = Math.max(maxOwnedWindows, count);
    if (windowId) {
      try {
        run("/usr/sbin/screencapture", ["-x", "-l", String(windowId), capture]);
        const state = JSON.parse(run(observer, ["ocr", capture]));
        if (state.signInVisible && state.grokVisible) {
          return {outcome: "signed-out native window", screenshotSha256: hash(await readFile(capture)), maxOwnedWindows, maxRendererTargets};
        }
      } catch {}
      await rm(capture, {force: true});
    }
    await pause(1800);
  }
  return {maxOwnedWindows, maxRendererTargets, outcome: "no visible sign-in pane observed before deadline"};
}

try {
  const config = [
    "--disable-gpu", "--lang=en-US", "--remote-debugging-port=0",
    "--remote-debugging-address=127.0.0.1", "--disable-background-networking",
    "--password-store=basic", "--use-mock-keychain",
  ];
  try {
    proof.launchServices = JSON.parse(run(observer, ["open", uri, profile, ...config], 24000));
  } catch (error) {
    if (error.stdout) proof.launchServices = JSON.parse(error.stdout);
    throw error;
  }
  const started = proof.launchServices;
  assert.equal(started.uri, uri);
  assert.equal(started.bundleId, "com.anysphere.sand");
  assert.equal(started.bundlePath, proof.signedBundle);
  assert.equal(started.resolvedDefault, proof.signedBundle);
  assert(Number.isInteger(started.pid) && started.pid > 0);
  proof.boundary = "The OS accepted the exact URI and selected the signed app. Authenticated appearance settings remain unverified.";
  proof.window = await observe(started.pid);
} catch (error) {
  proof.error = String(error.message).split("\n")[0];
  throw error;
} finally {
  const pid = proof.launchServices?.pid;
  if (pid) {
    try { process.kill(pid, "SIGTERM"); } catch {}
  }
  await writeFile(join(output, "proof.json"), JSON.stringify(proof, null, 2) + "\n");
  console.log(JSON.stringify(proof, null, 2));
}
