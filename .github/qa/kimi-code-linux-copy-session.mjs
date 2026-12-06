import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, readdirSync, readlinkSync, realpathSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as wait } from "node:timers/promises";
import { pathToFileURL } from "node:url";

const installedSdk = join(process.env.RUNNER_TEMP, "kimi-code-library", "package", "dist", "index.js");
const { getAgentLink } = await import(pathToFileURL(installedSdk).href);

const results = join(process.env.RUNNER_TEMP, "kimi-code-qa-results");
const [desktopFile, installed] = readFileSync(join(process.env.RUNNER_TEMP, "kimi-code-installed"), "utf8").trim().split("\n");
const cli = readFileSync(join(process.env.RUNNER_TEMP, "kimi-code-cli", "path.txt"), "utf8").trim();
const binary = realpathSync(installed);
const workspace = join(process.env.KIMI_QA_SCRATCH, "Empty Kimi QA Project");
const mime = "x-scheme-handler/kimi-code";
const fixtures = { north: "North Loom Session", quartz: "Quartz Hill Session" };
const shell = (command, args, timeout = 7000) => execFileSync(command, args, { timeout, encoding: "utf8" }).trim();
const proof = { platform: "Ubuntu 24.04 x64", desktop: "1.6.0", cli: "2.9.0", library: "0.1.105", sessionStoreSeededWithVendorApi: true,
  signedIn: false, sent: false, actualAppCopyMenuActivated: false, fixtures: {}, screenshots: [], observations: {} };

function stockProcesses() {
  const matches = [];
  for (const pid of readdirSync("/proc").filter((name) => /^\d+$/.test(name))) {
    try {
      if (readlinkSync(join("/proc", pid, "exe")) !== binary) continue;
      const args = readFileSync(join("/proc", pid, "cmdline"), "utf8").split("\0").filter(Boolean);
      if (!args.some(arg => arg.startsWith("--type="))) matches.push({ pid: Number(pid), args });
    } catch {}
  }
  return matches;
}

async function poll(description, predicate, ms = 20000) {
  const until = Date.now() + ms;
  do {
    try {
      const result = await predicate();
      if (result) return result;
    } catch {}
    await wait(300);
  } while (Date.now() < until);
  throw new Error(description);
}

async function stopNative() {
  for (const { pid } of stockProcesses()) process.kill(pid, "SIGTERM");
  await poll("An installed Kimi Code process did not stop", () => stockProcesses().length === 0);
}

async function dispatchWithXdg(url) {
  const opener = spawn("xdg-open", [url], { stdio: "ignore" });
  return await Promise.race([
    new Promise((resolve, reject) => {
      opener.once("error", reject);
      opener.once("exit", (code, signal) => resolve({ code, signal }));
    }),
    wait(4000, null),
  ]);
}

function startCli() {
  const processHandle = spawn(cli, ["web", "--host", "127.0.0.1", "--port", "41761", "--json", "--no-open"],
    { cwd: workspace, env: process.env, stdio: ["ignore", "pipe", "ignore"] });
  let exited;
  const completion = new Promise(resolve => {
    processHandle.once("exit", (code, signal) => { exited = { code, signal }; resolve(exited); });
  });
  const ready = new Promise((resolve, reject) => {
    const lines = createInterface({ input: processHandle.stdout });
    lines.on("line", line => {
      try {
        const parsed = JSON.parse(line);
        if (parsed.origin === "http://127.0.0.1:41761" && typeof parsed.token === "string" && parsed.token.length > 16) {
          resolve(parsed);
        }
      } catch {}
    });
    processHandle.once("error", reject);
    processHandle.once("exit", () => reject(new Error("The official CLI exited before issuing a loopback token")));
  });
  return {
    ready,
    async close() {
      if (!exited) processHandle.kill("SIGTERM");
      const result = await Promise.race([completion, wait(7000, null)]);
      if (!result) processHandle.kill("SIGKILL");
      assert.ok(result, "The official CLI did not stop normally");
    },
  };
}

async function api(boot, route, body) {
  const response = await fetch(new URL(route, boot.origin), {
    headers: { Authorization: "Bearer " + boot.token, "Content-Type": "application/json" },
    ...body && { method: "POST", body: JSON.stringify(body) },
    signal: AbortSignal.timeout(10000),
  });
  const payload = await response.json();
  assert.ok(response.ok && payload.data, "The official CLI API did not succeed for " + route);
  return payload.data;
}

async function withCli(task) {
  const server = startCli();
  try {
    const boot = await Promise.race([server.ready, wait(28000, null)]);
    assert.ok(boot, "The official CLI did not start its documented local server");
    return await task(boot);
  } finally { await server.close(); }
}

async function emptyTurns(boot, id) {
  const data = await api(boot, "/api/v1/sessions/" + id + "/agents/main/turns");
  const turns = Array.isArray(data) ? data : data.turns;
  assert.ok(Array.isArray(turns), "Missing conversation turns array");
  assert.equal(turns.length, 0);
  return turns.length;
}

function nativeScreenshot(pid, filename) {
  const ownedIds = shell("xdotool", ["search", "--onlyvisible", "--pid", String(pid)], 5000).split("\n");
  for (const id of ownedIds) {
    if (!/^\d+$/.test(id)) continue;
    const title = shell("xdotool", ["getwindowname", id], 5000);
    if (!/kimi code/i.test(title)) continue;
    const file = join(results, filename);
    shell("scrot", ["--overwrite", "--window", id, file], 6500);
    return { id, file, title };
  }
  return null;
}

function link(target) {
  return getAgentLink("kimi-code", "desktop", { action: "existing-chat", target });
}

function ocrLines(file) {
  const lines = new Map();
  const geometry = shell("tesseract", [file, "stdout", "--psm", "11", "tsv"], 6500);
  for (const row of geometry.split("\n").slice(1)) {
    const cells = row.split("\t");
    if (cells[0] !== "5" || !cells[11]?.trim()) continue;
    const key = cells.slice(1, 5).join("/");
    const line = lines.get(key) ?? [];
    line.push({ word: cells[11], left: Number(cells[6]), top: Number(cells[7]),
      width: Number(cells[8]), height: Number(cells[9]) });
    lines.set(key, line);
  }
  return [...lines.values()];
}

function clickOwnedWindow(frame, point, button = "1") {
  shell("xdotool", ["windowactivate", "--sync", frame.id], 6500);
  assert.equal(shell("xdotool", ["getactivewindow"]), frame.id, "The verified package window is not foreground");
  shell("xdotool", ["mousemove", "--window", frame.id, String(point.x), String(point.y), "click", button]);
}

function wordCenter(word, scale = 1) {
  return {
    x: Math.round((word.left + word.width / 2) / scale),
    y: Math.round((word.top + word.height / 2) / scale),
  };
}

function tapStockControl(frame, label) {
  const matches = ocrLines(frame.file).filter(line => label.test(line.map(entry => entry.word).join(" ")));
  if (matches.length !== 1) return false;
  const word = matches[0].find(entry => /^[a-z]{3,}$/iu.test(entry.word));
  if (!word) return false;
  clickOwnedWindow(frame, wordCenter(word));
  return true;
}

function tapCopyLink(frame) {
  const menuCrop = join(process.env.KIMI_QA_SCRATCH, "visible-copy-menu-ocr.png");
  shell("convert", [frame.file, "-gravity", "West", "-crop", "45%x100%+0+0", "+repage", "-resize", "200%", menuCrop], 6500);
  const matches = [];
  for (const line of ocrLines(menuCrop)) {
    for (let index = 0; index <= line.length - 3; index++) {
      const label = line.slice(index, index + 3).map(entry => entry.word).join(" ");
      if (label.toLowerCase() === "copy session link") matches.push(line[index]);
    }
  }
  if (matches.length !== 1) return false;
  clickOwnedWindow(frame, wordCenter(matches[0], 2));
  return true;
}

function sidebarRows(frame, label) {
  const crop = join(process.env.KIMI_QA_SCRATCH, label + "-sidebar.png");
  shell("convert", [frame.file, "-gravity", "West", "-crop", "23%x100%+0+0", "+repage", "-resize", "200%", crop], 6500);
  return ocrLines(crop);
}

function findSessionRow(frame, lines, title) {
  const words = title.toLowerCase().split(" ");
  const matches = lines.filter(line => words.every((word, index) => line[index]?.word.toLowerCase() === word));
  if (matches.length !== 1) return null;

  const firstWord = matches[0][0];
  const point = wordCenter(firstWord, 2);
  // Compare the row's left fill with the sidebar just outside the rounded row.
  const fillX = Math.max(12, Math.floor(firstWord.left / 4));
  const format = `%[fx:255*abs(p{${fillX},${point.y}}.r-p{4,${point.y}}.r)]`;
  const redContrast = Number(shell("convert", [frame.file, "-format", format, "info:"], 6500));
  assert.ok(Number.isFinite(redContrast));
  return { point, redContrast, selected: redContrast >= 5 };
}

function watchWindow(pid, expected, other, label, requireOther = false) {
  return poll("The native window did not show the expected selected session and empty signed-out composer", () => {
    const frame = nativeScreenshot(pid, label + ".png");
    if (!frame) return null;
    const crop = join(process.env.KIMI_QA_SCRATCH, label + "-main-pane.png");
    shell("convert", [frame.file, "-gravity", "East", "-crop", "70%x100%+0+0", "+repage", crop], 6500);
    const mainPane = shell("tesseract", [crop, "stdout", "--psm", "11"], 6500);
    proof.observations[label + "LastCapture"] = { windowId: frame.id, windowTitle: frame.title, mainPane };
    if (!proof.trustedEmptyFixture && /Trust this project/i.test(mainPane) && /Until trusted/i.test(mainPane) &&
      /Reject/i.test(mainPane)) {
      assert.deepEqual(readdirSync(workspace), []);
      if (tapStockControl(frame, /^(?:[A-Z]\.\s+)?Trust project(?:\b.*)?$/iu)) {
        proof.trustedEmptyFixture = true;
        copyFileSync(frame.file, join(results, "trust-empty-fixture.png"));
      }
      return null;
    }
    if (!proof.skippedWelcome && /Welcome to Kimi Code/i.test(mainPane) && /Language/i.test(mainPane) &&
      !/Trust this project/i.test(mainPane)) {
      if (tapStockControl(frame, /^Skip$/iu)) proof.skippedWelcome = true;
      return null;
    }
    if (!/Empty Kimi QA Project/i.test(mainPane) || !/reference files/i.test(mainPane)) return null;
    const sidebar = sidebarRows(frame, label);
    const sidebarText = sidebar.map(line => line.map(entry => entry.word).join(" ")).join("\n");
    const selectedRow = findSessionRow(frame, sidebar, expected);
    const otherRow = findSessionRow(frame, sidebar, other);
    const signedOut = /notsignedin/i.test(sidebarText.replace(/[^a-z]/giu, ""));
    proof.observations[label + "LastCapture"] = {
      windowId: frame.id, windowTitle: frame.title, mainPane, sidebarText, selectedRow, otherRow, signedOut,
    };
    if (!selectedRow?.selected || otherRow?.selected || (requireOther && !otherRow) || !signedOut) return null;
    return {
      windowId: frame.id, selectedTitle: expected, selectedRow, otherTitle: other, otherRow,
      signedOut, emptyComposer: true, screenshot: basename(frame.file),
    };
  }, 45000);
}

function readClipboard() {
  return execFileSync("xclip", ["-selection", "clipboard", "-out"], { encoding: "utf8", timeout: 3000 });
}

async function copySessionLink(pid, session, initial) {
  const sentinel = "scratch clipboard sentinel before Kimi Code menu action";
  execFileSync("xclip", ["-selection", "clipboard", "-in"], {
    input: sentinel, stdio: ["pipe", "ignore", "ignore"], timeout: 5000,
  });
  await poll("Could not initialize the isolated clipboard", () => readClipboard() === sentinel, 5000);

  const frame = nativeScreenshot(pid, initial.screenshot);
  assert.ok(frame);
  assert.equal(frame.id, initial.windowId);
  const row = findSessionRow(frame, sidebarRows(frame, "before-copy"), session.title);
  assert.ok(row?.selected, "The stock sidebar did not show the expected selected fixture");
  clickOwnedWindow(frame, row.point, "3");

  const menuCapture = "visible-copy-session-link-menu.png";
  await poll("The selected session sidebar menu did not expose Copy session link", () => {
    const menu = nativeScreenshot(pid, menuCapture);
    return menu?.id === frame.id && tapCopyLink(menu);
  }, 12000);
  proof.screenshots.push(menuCapture);
  proof.actualAppCopyMenuActivated = true;

  const uri = await poll("The stock menu did not replace the scratch clipboard with the exact fixture URL", () => {
    const value = readClipboard();
    return value === `kimi-code://sessions/${session.id}` ? value : null;
  }, 10000);
  const copiedCapture = nativeScreenshot(pid, "after-menu-copy.png");
  if (copiedCapture) proof.screenshots.push(basename(copiedCapture.file));
  assert.equal(shell("xdotool", ["getactivewindow"]), frame.id);
  shell("xdotool", ["key", "Escape"]);
  shell("xdotool", ["mousemove", "--window", frame.id, "330", "100"]);
  return { uri, sessionTitle: session.title, windowId: frame.id, pid, sentinelReadBack: true };
}

let wm;
try {
  mkdirSync(workspace);
  proof.cliVersion = shell(cli, ["--version"]);
  assert.match(proof.cliVersion, /\b2\.9\.0\b/);
  proof.stage = "seed two named idle sessions through Moonshot's local CLI API";
  await withCli(async (boot) => {
    for (const [key, title] of Object.entries(fixtures)) {
      const saved = await api(boot, "/api/v1/sessions", { workspace_root: workspace, title });
      assert.equal(saved.title, title);
      assert.match(saved.id, /^[A-Za-z0-9_-]{1,128}$/u);
      assert.equal(await emptyTurns(boot, saved.id), 0);
      proof.fixtures[key] = { id: saved.id, title, beforeTurns: 0 };
    }
  });
  const north = proof.fixtures.north;
  const quartz = proof.fixtures.quartz;
  assert.notEqual(north.id, quartz.id);
  proof.stage = "select the installed package's XDG protocol entry";
  assert.deepEqual(stockProcesses(), []);
  proof.stockGio = shell("gio", ["mime", mime]);
  assert.ok(proof.stockGio.includes(basename(desktopFile)));
  proof.initialDefault = shell("xdg-mime", ["query", "default", mime]);
  proof.scratchDefaultAssigned = proof.initialDefault !== basename(desktopFile);
  if (proof.scratchDefaultAssigned) {
    shell("xdg-mime", ["default", basename(desktopFile), mime]);
  }
  proof.effectiveDefault = shell("xdg-mime", ["query", "default", mime]);
  assert.equal(proof.effectiveDefault, basename(desktopFile));
  wm = spawn("openbox", ["--sm-disable"], { stdio: "ignore" });

  proof.stage = "stock cold XDG launch from an empty desktop process list";
  const coldUri = link(north.id);
  assert.equal(coldUri, "kimi-code://sessions/" + north.id);
  proof.cold = { processAbsent: true, uri: coldUri, shell: await dispatchWithXdg(coldUri) };
  const cold = await poll("Stock XDG did not put the exact URI on a new installed process", () =>
    stockProcesses().find(item => item.args.includes(coldUri)), 18000);
  proof.cold.pid = cold.pid;
  proof.cold.exactArguments = true;
  proof.observations.cold = await watchWindow(cold.pid, north.title, quartz.title, "cold-saved-session");
  proof.screenshots.push(proof.observations.cold.screenshot);

  proof.stage = "use the stock sidebar Copy session link menu";
  proof.clipboard = await copySessionLink(cold.pid, north, proof.observations.cold);
  assert.equal(link(proof.clipboard.uri), proof.clipboard.uri);

  proof.stage = "stock warm XDG dispatch to the different saved session";
  const secondUri = link(quartz.id);
  assert.equal(secondUri, `kimi-code://sessions/${quartz.id}`);
  proof.warm = { pid: cold.pid, uri: secondUri, shell: await dispatchWithXdg(secondUri) };
  proof.observations.warm = await watchWindow(cold.pid, quartz.title, north.title, "warm-other-session", true);
  proof.screenshots.push(proof.observations.warm.screenshot);
  assert.equal(proof.observations.warm.windowId, proof.observations.cold.windowId);

  proof.stage = "stock warm XDG replay of the exact clipboard URL through the SDK";
  const replayUri = link(proof.clipboard.uri);
  proof.replay = { pid: cold.pid, uri: replayUri, shell: await dispatchWithXdg(replayUri) };
  proof.observations.replay = await watchWindow(cold.pid, north.title, quartz.title, "clipboard-session-reopened", true);
  proof.screenshots.push(proof.observations.replay.screenshot);
  assert.equal(proof.observations.replay.windowId, proof.observations.cold.windowId);
  await stopNative();

  proof.stage = "audit both original idle sessions";
  await withCli(async (boot) => {
    for (const saved of [north, quartz]) {
      const current = await api(boot, "/api/v1/sessions/" + saved.id);
      assert.equal(current.id, saved.id);
      assert.equal(current.title, saved.title);
      saved.afterTurns = await emptyTurns(boot, saved.id);
    }
  });
  assert.deepEqual(readdirSync(workspace), []);
  proof.workspaceRemainedEmpty = true;
  proof.stage = "complete";
} catch (error) {
  proof.error = error.message;
  try { shell("scrot", ["--overwrite", join(results, "failure-native-desktop.png")], 6500); } catch {}
  throw error;
} finally {
  writeFileSync(join(results, "proof.json"), JSON.stringify(proof, null, 2) + "\n");
  console.log(JSON.stringify(proof, null, 2));
  for (const { pid } of stockProcesses()) {
    try { process.kill(pid, "SIGTERM"); } catch {}
  }
  wm?.kill("SIGTERM");
}
