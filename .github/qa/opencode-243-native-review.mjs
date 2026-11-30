import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, openSync, closeSync, readFileSync, readdirSync, readlinkSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";
import { setTimeout as wait } from "node:timers/promises";
import { getAgentLink } from "../../dist/index.js";

const scratch = process.env.OPENCODE_QA_SCRATCH;
const results = join(process.env.RUNNER_TEMP, "opencode-qa-results");
const publicPackage = pathToFileURL(join(process.env.RUNNER_TEMP, "opencode-qa-library/package/dist/index.js"));
const { getAgentLink: published } = await import(publicPackage.href);
const desktopFile = "ai.opencode.desktop.desktop";
const mime = "x-scheme-handler/opencode";
const draftProject = join(scratch, "Draft Project + & café");
const blankProject = join(scratch, "Blank Project + & café");
const prompt = "OpenCode 2.4.3 review QA + & café literal %2F";
const shell = (file, args, timeout = 8000) => execFileSync(file, args, { encoding: "utf8", timeout });
const draftUrl = getAgentLink("opencode", "desktop", { directory: draftProject, prompt });
const blankUrl = getAgentLink("opencode", "desktop", { action: "project", target: blankProject });
assert.equal(draftUrl, published("opencode", "desktop", { directory: draftProject, prompt }));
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
  app: "OpenCode Desktop 2.4.3 amd64", priorPublishedPackage: "0.1.77", draftUrl, blankUrl,
  noAccount: true, submitted: false, egress: "loopback only", cases: [],
};
let native;
let window;
let stage = "association";
const normalize = text => text.replace(/\s+/gu, " ").trim();
const compact = text => text.replace(/\s+/gu, "");
const dispatchLog = join(results, "xdg-open.log");

function findColdProcess() {
  for (const pid of readdirSync("/proc").filter((candidate) => /^\d+$/.test(candidate))) {
    try {
      const executable = readlinkSync("/proc/" + pid + "/exe");
      if (!executable.startsWith("/opt/") || !executable.toLowerCase().includes("opencode")) continue;
      const args = readFileSync("/proc/" + pid + "/cmdline", "utf8").split("\0");
      if (args.some((argument) => argument.startsWith("--type="))) continue;
      const argument = args.find((value) => value === draftUrl || value === draftUrl.replace("new-session?", "new-session/?"));
      proof.ownedLaunchCandidates ??= {};
      proof.ownedLaunchCandidates[pid] = {
        executable,
        safeArgs: args.filter(value => value === executable || value.startsWith("opencode://") || value.startsWith("--")),
      };
      if (argument) return { pid: Number(pid), executable, argument };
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

function controls(file) {
  const tsv = shell("tesseract", [join(results,file), "stdout", "--psm", "11", "tsv"], 6500);
  const words = tsv.split("\n").slice(1).map(line => line.split("\t")).filter(fields => fields[0] === "5").map(fields => ({
    text: fields[11], x: Number(fields[6]), y: Number(fields[7]), width: Number(fields[8]), height: Number(fields[9]),
  }));
  const matchWord = (text) => words.filter(word=>word.text?.toLowerCase()===text);
  for (const cancel of matchWord("cancel")) {
    const atButtonRow = (word) => Math.abs(word.y + word.height/2 - cancel.y - cancel.height/2) <= 12;
    const open = matchWord("open").find(word=>word.x > cancel.x && atButtonRow(word));
    const project = matchWord("project").find(word=>open && word.x > open.x && word.x-open.x < 70 && atButtonRow(word));
    if (open && project) return { cancel, accept: open };
  }
  return null;
}

async function review(project, expectedPrompt, file) {
  return await until(() => {
    const text = screen(file);
    const comparable = normalize(text);
    const hasReview = /as a project\?/i.test(comparable) && /asked OpenCode to open this folder/i.test(comparable);
    const hasFolder = comparable.includes(basename(project)) && compact(text).includes(compact(project));
    const hasExpectedPrompt = expectedPrompt ? comparable.includes(expectedPrompt) : !comparable.includes(prompt);
    const buttons = hasReview && controls(file);
    return hasReview && hasFolder && hasExpectedPrompt && buttons ? { text, buttons, screenshot: file } : null;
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
  assert.equal(findColdProcess(), null);
  await dispatch(draftUrl);
  native = await until(findColdProcess, 20_000, "No cold OpenCode process included the exact URI");
  proof.coldProcess = native;
  window = await until(() => shell("xdotool", ["search", "--onlyvisible", "--pid", String(native.pid)], 2000).trim().split("\n").at(-1),
    20_000, "No visible window belonging to the stock process");
  assert.equal(shell("xdotool", ["getwindowpid", window], 2000).trim(), String(native.pid));
  proof.window = { id: window, pid: native.pid, title: shell("xdotool", ["getwindowname", window], 2000).trim() };
  const cold = await review(draftProject, prompt, "cold-review.png");
  proof.cases.push({ phase:"cold preview", project:draftProject, exactPrompt:prompt, ...cold });

  stage = "cancel cold review";
  clickVisible(cold.buttons.cancel);
  const cancelled = await until(() => {
    const text = screen("cold-cancelled.png");
    return !text.includes("as a project?") && !text.includes(basename(draftProject)) && !text.includes(prompt) && text.trim() ? text : false;
  }, 20_000, "Cancel did not return to an unselected workbench");
  proof.cases.push({ phase:"cancel cold review", absentProject:true, absentDraft:true, screenshot:"cold-cancelled.png", text:cancelled });

  stage = "warm draft review";
  await dispatch(draftUrl);
  const warm = await review(draftProject, prompt, "warm-draft-review.png");
  proof.cases.push({ phase:"warm draft preview", project:draftProject, exactPrompt:prompt, ...warm });
  clickVisible(warm.buttons.accept);
  const draftReady = await until(async () => {
    const text = screen("warm-accepted-draft.png");
    if (text.includes("as a project?") || !normalize(text).includes(draftProject)) return false;
    if ((await readFocusedDraft()) !== prompt) return false;
    shell("xdotool", ["key", "--clearmodifiers", "Right"], 1500);
    return screen("warm-accepted-draft.png");
  }, 24_000, "Accept did not show the exact named Unicode project and unsent editable draft");
  proof.cases.push({ phase:"warm accepted draft", project:draftProject, exactFocusedComposer:prompt, screenshot:"warm-accepted-draft.png", text:draftReady });

  stage = "warm project-only review";
  await dispatch(blankUrl);
  const blank = await review(blankProject, null, "warm-project-review.png");
  proof.cases.push({ phase:"warm project-only preview", project:blankProject, noPromptPreview:true, ...blank });
  clickVisible(blank.buttons.accept);
  const blankReady = await until(() => {
    const text = screen("warm-accepted-project.png");
    return !text.includes("as a project?") && normalize(text).includes(blankProject) &&
      /ask anything/i.test(text) && !text.includes(prompt) && text;
  }, 24_000, "Accept did not show the exact second project and empty composer placeholder");
  proof.cases.push({ phase:"warm accepted project", project:blankProject, emptyComposerPlaceholder:true, screenshot:"warm-accepted-project.png", text:blankReady });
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
