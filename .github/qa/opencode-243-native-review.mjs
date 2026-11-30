import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, openSync, closeSync, readFileSync, readdirSync, readlinkSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";
import { setTimeout as wait } from "node:timers/promises";

const scratch = process.env.OPENCODE_QA_SCRATCH;
const results = join(process.env.RUNNER_TEMP, "opencode-qa-results");
const publicPackage = pathToFileURL(join(process.env.RUNNER_TEMP, "opencode-qa-library/package/dist/index.js"));
const { getAgentLink } = await import(publicPackage.href);
const desktopFile = "ai.opencode.desktop.desktop";
const mime = "x-scheme-handler/opencode";
const draftProject = join(scratch, "Draft Project + & café");
const blankProject = join(scratch, "Blank Project + & café");
const prompt = "OpenCode 2.4.3 review QA + & café literal %2F";
const shell = (file, args, timeout = 8000) => execFileSync(file, args, { encoding: "utf8", timeout });
const draftUrl = getAgentLink("opencode", "desktop", { directory: draftProject, prompt });
const blankUrl = getAgentLink("opencode", "desktop", { action: "project", target: blankProject });
assert.equal(draftUrl, "opencode://new-session?prompt=" + encodeURIComponent(prompt) + "&directory=" + encodeURIComponent(draftProject));
assert.equal(new URL(draftUrl).searchParams.get("directory"), draftProject);
assert.equal(new URL(draftUrl).searchParams.get("prompt"), prompt);
assert.equal(blankUrl, "opencode://open-project?directory=" + encodeURIComponent(blankProject));

for (const directory of [draftProject, blankProject]) {
  mkdirSync(directory);
  shell("git", ["-C", directory, "init", "--quiet"]);
  shell("git", ["-C", directory, "-c", "user.name=OpenCode QA", "-c", "user.email=qa@example.invalid",
    "commit", "--allow-empty", "-qm", "Scratch project"]);
}

const proof = {
  app: "OpenCode Desktop 2.4.3 amd64", publishedPackage: "0.1.78", draftUrl, blankUrl,
  noAccount: true, submitted: false, egress: "loopback only", cases: [],
};
let native;
let window;
let stage = "association";
const normalize = text => text.replace(/\s+/gu, " ").trim();
const compact = text => text.replace(/\s+/gu, "");
const dispatchLog = join(results, "xdg-open.log");

function findInstalledProcesses() {
  const matches = [];
  for (const pid of readdirSync("/proc").filter((candidate) => /^\d+$/.test(candidate))) {
    try {
      const executable = readlinkSync("/proc/" + pid + "/exe");
      if (executable !== "/opt/OpenCode/ai.opencode") continue;
      matches.push({ pid: Number(pid), executable });
    } catch {}
  }
  return matches;
}

function findWindowOwner() {
  for (const owner of findInstalledProcesses()) {
    try {
      const result = shell("xdotool", ["search", "--onlyvisible", "--pid", String(owner.pid)], 1200).trim().split("\n").at(-1);
      if (result && shell("xdotool", ["getwindowpid", result], 1500).trim() === String(owner.pid)) {
        return { ...owner, window: result };
      }
    } catch {}
  }
  return null;
}

async function until(read, timeout, label) {
  const deadline = Date.now() + timeout;
  let latest;
  while (Date.now() < deadline) {
    try {
      const value = await read();
      if (value) return value;
    } catch (error) {
      latest = error.message;
    }
    await wait(275);
  }
  throw new Error(label + (latest ? " (" + latest + ")" : ""));
}

async function stopInstalledApp() {
  for (const {pid} of findInstalledProcesses()) {
    try { process.kill(pid, "SIGTERM"); } catch {}
  }
  await until(() => findInstalledProcesses().length===0, 14_000, "The previous test app did not exit");
}

async function coldOpen(url) {
  assert.deepEqual(findInstalledProcesses(), []);
  await dispatch(url);
  native = await until(findWindowOwner, 24_000, "No visible window belonging to the installed OpenCode executable");
  window = native.window;
  assert.equal(shell("xdotool", ["getwindowpid", window], 2000).trim(), String(native.pid));
  return { id:window, pid:native.pid, executable:native.executable, title:shell("xdotool", ["getwindowname", window], 2000).trim() };
}

function saveShot(file) {
  shell("scrot", ["--overwrite", "--window", window, join(results, file)], 4000);
}

function screen(file) {
  saveShot(file);
  const filename = join(results, file);
  const text = shell("tesseract", [filename, "stdout", "--psm", "11"], 6500).trim();
  proof.lastScreen = { file, text };
  return text;
}

function dialogOcr(file) {
  const cropPrefix = join(scratch, "review");
  const bounds = JSON.parse(shell("/usr/bin/python3", ["-c", String.raw`
from PIL import Image
import json, sys
source, out = sys.argv[1:]
im = Image.open(source).convert("RGB")
w, h = im.size
x, y = w//2, h//2
bright = [i for i in range(y + 45, min(y + 205, h)) if all(c > 228 for c in im.getpixel((x-221, i)))]
if not bright:
    print("null")
    sys.exit()
bottom = max(bright)
captures = {
    "body": (x-244,y-168,x+244,y+162),
    "cancel": (x+45,bottom-49,x+119,bottom-11),
    "accept": (x+119,bottom-49,x+226,bottom-11),
}
for name, rect in captures.items():
    box=im.crop(rect)
    box.resize((box.width*3,box.height*3),Image.Resampling.LANCZOS).save(out+"-"+name+".png")
print(json.dumps(captures))
`, join(results,file), cropPrefix], 5000));
  if (!bounds) return null;
  const read = (name, mode) => shell("tesseract", [cropPrefix+"-"+name+".png", "stdout", "--psm", mode], 6000).trim();
  const text = read("body", "6");
  const labels = { cancel: read("cancel", "7"), accept: read("accept", "7") };
  if (!/\bcancel\b/i.test(labels.cancel) || !/\bopen project\b/i.test(labels.accept)) return null;
  const center = ([left, top, right, bottom]) => ({ x: left, y: top, width: right-left, height: bottom-top });
  return { text, labels, buttons: { cancel: center(bounds.cancel), accept: center(bounds.accept) } };
}

async function review(project, expectedPrompt, file) {
  return await until(() => {
    saveShot(file);
    const inspected = dialogOcr(file);
    if (!inspected) return null;
    const comparable = normalize(inspected.text);
    const hasReview = /as a project\?/i.test(comparable) && /asked OpenCode to open this folder/i.test(comparable);
    const hasFolder = comparable.includes(basename(project)) && compact(inspected.text).includes(compact(project));
    const hasExpectedPrompt = expectedPrompt ? comparable.includes(expectedPrompt) : !comparable.includes(prompt) && !/\bPrompt\b/.test(inspected.text);
    proof.lastScreen = { file, text: inspected.text, labels: inspected.labels };
    return hasReview && hasFolder && hasExpectedPrompt ? { ...inspected, screenshot: file } : null;
  }, 45_000, "The native confirmation did not visibly match its folder, prompt and controls");
}

function clickVisible(button) {
  const x = String(Math.round(button.x + button.width/2));
  const y = String(Math.round(button.y + button.height/2));
  shell("xdotool", ["windowfocus", "--sync", window], 2000);
  shell("xdotool", ["mousemove", "--window", window, x, y, "click", "1"], 2000);
}

function dispatch(url) {
  const log = openSync(dispatchLog, "a");
  const handoff = spawn("xdg-open", [url], { stdio: ["ignore", log, log] });
  closeSync(log);
  handoff.once("exit", (code, signal) => {
    (proof.xdgExit ??= []).push({ url, code, signal });
  });
  return new Promise((resolve, reject) => {
    handoff.once("error", reject);
    handoff.once("spawn", () => {
      handoff.unref();
      resolve();
    });
  });
}

function readFocusedDraft() {
  shell("xdotool", ["windowfocus", "--sync", window], 1000);
  shell("xdotool", ["key", "--clearmodifiers", "ctrl+a", "ctrl+c"], 1500);
  return wait(140).then(() => shell("xclip", ["-selection", "clipboard", "-o"], 1500));
}

try {
  proof.defaultBefore = shell("xdg-mime", ["query", "default", mime]).trim();
  proof.gioBefore = shell("gio", ["mime", mime]).trim();
  if (proof.defaultBefore !== desktopFile) {
    assert.ok(proof.gioBefore.includes(desktopFile));
    shell("xdg-mime", ["default", desktopFile, mime]);
  }
  proof.stockAssociation = shell("xdg-mime", ["query", "default", mime]).trim();
  assert.equal(proof.stockAssociation, desktopFile);

  stage = "cold review";
  proof.cancelWindow = await coldOpen(draftUrl);
  const cold = await review(draftProject, prompt, "cold-review.png");
  proof.cases.push({ phase:"cold preview", project:draftProject, exactPrompt:prompt, ...cold });

  stage = "cancel cold review";
  clickVisible(cold.buttons.cancel);
  const cancelled = await until(() => {
    const text = screen("cold-cancelled.png");
    return !text.includes("as a project?") && !text.includes(basename(draftProject)) && !text.includes(prompt) && text.trim() ? text : false;
  }, 20_000, "Cancel did not return to an unselected workbench");
  proof.cases.push({ phase:"cancel cold review", absentProject:true, absentDraft:true, screenshot:"cold-cancelled.png", text:cancelled });

  stage = "cold draft approval review";
  await stopInstalledApp();
  proof.draftApprovalWindow = await coldOpen(draftUrl);
  assert.notEqual(proof.draftApprovalWindow.pid, proof.cancelWindow.pid);
  const draftReview = await review(draftProject, prompt, "draft-approval-review.png");
  proof.cases.push({ phase:"cold draft preview for approval", project:draftProject, exactPrompt:prompt, ...draftReview });
  clickVisible(draftReview.buttons.accept);
  const draftReady = await until(async () => {
    const text = screen("accepted-draft.png");
    if (text.includes("as a project?") || !normalize(text).includes(basename(draftProject))) return false;
    if ((await readFocusedDraft()) !== prompt) return false;
    shell("xdotool", ["key", "--clearmodifiers", "Right"], 1500);
    return screen("accepted-draft.png");
  }, 24_000, "Accept did not show the exact named Unicode project and unsent editable draft");
  proof.cases.push({ phase:"cold accepted draft", project:draftProject, exactFocusedComposer:prompt, screenshot:"accepted-draft.png", text:draftReady });

  stage = "cold project-only approval review";
  await stopInstalledApp();
  proof.folderApprovalWindow = await coldOpen(blankUrl);
  assert.notEqual(proof.folderApprovalWindow.pid, proof.draftApprovalWindow.pid);
  const blank = await review(blankProject, null, "project-approval-review.png");
  proof.cases.push({ phase:"cold project-only preview", project:blankProject, noPromptPreview:true, ...blank });
  clickVisible(blank.buttons.accept);
  const blankReady = await until(() => {
    const text = screen("accepted-project.png");
    return !text.includes("as a project?") && normalize(text).includes(basename(blankProject)) &&
      /ask anything/i.test(text) && !text.includes(prompt) && text;
  }, 24_000, "Accept did not show the exact second project and empty composer placeholder");
  proof.cases.push({ phase:"cold accepted project", project:blankProject, emptyComposerPlaceholder:true, screenshot:"accepted-project.png", text:blankReady });
  for (const directory of [draftProject,blankProject]) {
    assert.equal(shell("git", ["-C", directory, "status", "--porcelain"]).trim(), "");
  }
  assert.equal(shell("xdotool", ["getwindowpid", window], 2000).trim(), String(native.pid));
  proof.finalProjectTreesUnchanged = true;
  stage = "verified";
} catch (error) {
  proof.error = error.message;
  try {
    if (window) saveShot("failure-native.png");
    else shell("scrot", ["--overwrite", join(results, "failure-native.png")], 4000);
  } catch {}
  throw error;
} finally {
  proof.stage = stage;
  writeFileSync(join(results, "proof.json"), JSON.stringify(proof, null, 2)+"\n");
  console.log(JSON.stringify({stage, cases:proof.cases.length, error:proof.error, screen:proof.lastScreen}));
  if (native) try { process.kill(native.pid, "SIGTERM"); } catch {}
}
