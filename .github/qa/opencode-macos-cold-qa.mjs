import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { pathToFileURL } from "node:url";

assert.equal(process.env.GITHUB_ACTIONS, "true");
const scratch = realpathSync(join(process.env.RUNNER_TEMP, "opencode-macos-cold"));
const consumer = join(scratch, "consumer", "node_modules", "agent-deeplinks");
const packageVersion = JSON.parse(await (await import("node:fs/promises")).readFile(join(consumer,"package.json"),"utf8")).version;
assert.equal(packageVersion, "0.1.96");
const { getAgentLink } = await import(pathToFileURL(join(consumer, "dist", "index.js")));
const evidence = join(scratch, "evidence");
const application = join(scratch, "OpenCode.app");
const doc = join(application, "Contents", "Info.plist");
const run = (file, args, timeout = 10000) =>
  execFileSync(file, args, { encoding: "utf8", timeout }).trim();
const binaryName = run("/usr/bin/plutil", ["-extract", "CFBundleExecutable", "raw", doc]);
const binary = join(application, "Contents", "MacOS", binaryName);
const project = join(scratch, "Review Project + & café");
mkdirSync(project);
run("/usr/bin/git", ["-C", project, "init", "-q"]);
run("/usr/bin/git", [
  "-C", project, "-c", "user.name=OpenCode QA", "-c", "user.email=qa@example.test",
  "commit", "-qm", "Create an empty scratch project", "--allow-empty",
]);
const directory = realpathSync(project);
const firstLine = "OpenCode 2.4.5 review QA + & café literal %2F";
const secondLine = "Second line stays unsent.";
const prompt = firstLine + "\n" + secondLine;
const headBefore = run("/usr/bin/git", ["-C", directory, "rev-parse", "HEAD"]);
const uri = getAgentLink("opencode", "desktop", { directory, prompt });
assert.equal(uri, "opencode://new-session?prompt=" + encodeURIComponent(prompt) + "&directory=" + encodeURIComponent(directory));
assert.equal(new URL(uri).searchParams.get("directory"), directory);
assert.equal(new URL(uri).searchParams.get("prompt"), prompt);

const environment = [];
for (const [key, name] of Object.entries({
  XDG_DATA_HOME: "data",
  XDG_CONFIG_HOME: "config",
  XDG_CACHE_HOME: "cache",
  XDG_STATE_HOME: "state",
})) {
  const path = join(scratch, name);
  mkdirSync(path, { mode: 0o700 });
  environment.push("--env", key + "=" + path);
}
for (const key of ["ANTHROPIC_API_KEY", "OPENAI_API_KEY", "GOOGLE_API_KEY", "OPENCODE_API_KEY"]) {
  environment.push("--env", key + "=");
}

function mainProcess() {
  return run("/bin/ps", ["-axww", "-o", "pid=,command="]).split("\n").flatMap((row) => {
    const match = row.match(/^\s*(\d+)\s+(.+)$/u);
    return match && (match[2] === binary || match[2].startsWith(binary + " "))
      ? [Number(match[1])]
      : [];
  })[0];
}

const proof = { appVersion: "2.4.5", packageVersion, uri, directory, prompt, application, accountUsed: false, submitted: false, captures: [] };
const observe = join(scratch, "observe");
try {
  run("/usr/bin/swiftc", [".github/qa/opencode-macos-cold-observe.swift", "-o", observe], 90000);
  proof.stockHandler = run(observe, ["resolve", uri]);
  assert.ok(proof.stockHandler, "No registered application for the OpenCode URL");
  assert.equal(realpathSync(proof.stockHandler), application);
  assert.equal(mainProcess(), undefined, "OpenCode must be stopped before cold dispatch");
  run("/usr/bin/open", [...environment, uri]);
  proof.stockOpenAccepted = true;

  const compact = (value) => value.normalize("NFC").replace(/\s+/gu, "");
  const markers = [firstLine, secondLine].map(compact);
  const folder = compact(directory);
  const label = "Open project";
  const reviewed = join(evidence, "preview.png");
  const capture = () => {
    proof.pid = mainProcess();
    if (!proof.pid) return null;
    const windowID = run(observe, ["frontmost", String(proof.pid)]);
    if (!windowID) return null;
    const screenshot = join(evidence, "latest.png");
    run("/usr/sbin/screencapture", ["-x", "-o", "-l", windowID, screenshot]);
    const visible = run(observe, ["recognize", screenshot], 20000);
    writeFileSync(join(evidence, "latest-ocr.txt"), visible + "\n");
    return { windowID, screenshot, visible, text: compact(visible) };
  };
  const projectLabel = compact(basename(directory));
  for (let attempt = 1; attempt <= 20; attempt++) {
    await wait(3000);
    const screen = capture();
    if (!screen) continue;
    const { windowID, screenshot, visible, text } = screen;
    const review = markers.every(marker => text.includes(marker)) && text.includes(folder) && text.includes("asaproject?") &&
      text.includes("AlinkaskedOpenCodetoopenthisfolder") && text.includes("Openproject") && text.includes("Cancel");
    proof.captures.push({ attempt, windowID, review });
    if (!review) continue;
    cpSync(screenshot, reviewed);
    proof.preview = { screenshot: "preview.png", visible };
    proof.clicked = run(observe, ["click", reviewed, label, windowID], 20000);
    assert.equal(proof.clicked, label);
    break;
  }
  assert.ok(proof.pid, "The stock handler did not leave its OpenCode main process running");
  assert.ok(proof.preview, "Expected the exact draft and project in the foreground review window");
  for (let attempt = 1; attempt <= 12; attempt++) {
    await wait(1500);
    const screen = capture();
    if (!screen || screen.text.includes("asaproject?")) continue;
    const { screenshot, visible, text } = screen;
    if (markers.every(marker => text.includes(marker)) && text.includes(projectLabel)) {
      cpSync(screenshot, join(evidence, "result.png"));
      proof.result = { screenshot: "result.png", visible, windowID: screen.windowID };
      break;
    }
  }
  assert.ok(proof.result, "The stock button did not produce the expected native composer");
  const focused = run(observe, ["click", join(evidence, "result.png"), secondLine, proof.result.windowID], 20000);
  assert.equal(focused, secondLine, "The exact composer line was not a safe focus target");
  proof.exactCopiedDraft = execFileSync(observe, ["copy", String(proof.pid)], { encoding: "utf8", timeout: 6000 });
  assert.equal(proof.exactCopiedDraft, prompt, "The native composer did not copy the exact two-line draft");
  proof.scratchFiles = readdirSync(directory).sort();
  assert.deepEqual(proof.scratchFiles, [".git"]);
  proof.gitHeadUnchanged = run("/usr/bin/git", ["-C", directory, "rev-parse", "HEAD"]) === headBefore;
  assert.equal(proof.gitHeadUnchanged, true);
} finally {
  writeFileSync(join(evidence, "proof.json"), JSON.stringify(proof, null, 2) + "\n");
  console.log(JSON.stringify(proof, null, 2));
}
