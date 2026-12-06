import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { readFileSync, readdirSync, readlinkSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { pathToFileURL } from "node:url";

const scratch = realpathSync(process.argv[2]);
const evidence = join(scratch, "evidence");
const profile = join(scratch, "profile");
const binary = realpathSync("/opt/OpenCode/ai.opencode");
const fixture = join(scratch, "Session Fixture");
const desktop = "ai.opencode.desktop.desktop";
const mime = "x-scheme-handler/opencode";
const { getAgentLink } = await import(pathToFileURL(join(scratch, "library/dist/index.js")));
const run = (file, args, timeout = 10_000) => execFileSync(file, args, { encoding: "utf8", timeout }).trim();
const proof = { stockPackage: "OpenCode Desktop 2.4.5 arm64", libraryVersion: "0.1.84", binary,
  accountUsed: false, submitted: false, fixture: [], dispatches: [] };

async function eventually(label, attempts, sample) {
  for (let attempt = 0; attempt < attempts; attempt++) {
    const found = await sample();
    if (found) return found;
    await wait(500);
  }
  throw new Error(label);
}

function appProcesses() {
  return readdirSync("/proc").filter(name => /^\d+$/u.test(name)).flatMap(name => {
    try {
      if (readlinkSync(`/proc/${name}/exe`) !== binary) return [];
      const args = readFileSync(`/proc/${name}/cmdline`, "utf8").split("\0").filter(Boolean);
      return [{ pid: Number(name), args, main: !args.some(value => value.startsWith("--type=")) }];
    } catch {
      return [];
    }
  });
}

function ownedWindow(pid) {
  try {
    const id = run("xdotool", ["getactivewindow"]);
    const visible = run("xdotool", ["search", "--onlyvisible", "--pid", String(pid)]).split("\n");
    if (!visible.includes(id)) return null;
    const properties = run("xprop", ["-id", id, "_NET_WM_PID", "WM_CLASS"]);
    if (!properties.includes(`_NET_WM_PID(CARDINAL) = ${pid}`)) return null;
    return { pid, id, title: run("xdotool", ["getwindowname", id]), active: true };
  } catch {
    return null;
  }
}

function parseGio(signalText, uri) {
  for (const signal of signalText.split(/\nsignal /u)) {
    if (!signal.includes("member=Launched") || !signal.includes(`/applications/${desktop}\" + \\0`) ||
      !signal.split("\n").some(line => line.trim() === `string "${uri}"`)) continue;
    const pid = /^\s*int64 (\d+)$/mu.exec(signal)?.[1];
    if (pid) return { pid: Number(pid), uri, desktop };
  }
  return null;
}

async function connectService() {
  return eventually("The isolated OpenCode service did not answer", 85, async () => {
    try {
      const info = JSON.parse(await readFile(join(profile, "state/opencode/service.json"), "utf8"));
      const endpoint = new URL(info.url);
      assert.equal(endpoint.protocol, "http:");
      assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(endpoint.hostname));
      assert.ok(typeof info.password === "string" && info.password.length > 8);
      const headers = { Authorization: `Basic ${Buffer.from(`opencode:${info.password}`).toString("base64")}`,
        "Content-Type": "application/json" };
      const request = async (path, payload) => {
        const response = await fetch(new URL(path, endpoint), { headers, redirect: "error", signal: AbortSignal.timeout(1750),
          ...(payload && { method: "POST", body: JSON.stringify(payload) }) });
        assert.ok(response.ok, `${path} returned ${response.status}`);
        const body = await response.json();
        return body.data ?? body;
      };
      await request("/api/info");
      return request;
    } catch {
      return null;
    }
  });
}

async function visibleSession(phase, pid, expected) {
  const latest = join(evidence, `${phase}-last-window.png`);
  const titleRegion = join(scratch, "session-title-region.png");
  const xwd = join(scratch, "opencode-owned.xwd");
  const folded = text => text.toLowerCase().replace(/[^a-z0-9]/gu, "");
  return eventually(`The ${phase} app window did not show the expected session header and empty composer`, 38, async () => {
    const window = ownedWindow(pid);
    if (!window) return null;
    try {
      run("xwd", ["-silent", "-id", window.id, "-out", xwd]);
      run("convert", [xwd, latest]);
      const [width, height] = run("identify", ["-format", "%w %h", latest]).split(" ").map(Number);
      run("convert", [latest, "-crop", `${width}x${Math.ceil(height * 0.18)}+0+0`, "+repage", "-resize", "150%", titleRegion]);
      const header = run("tesseract", [titleRegion, "stdout", "--psm", "11"]);
      const body = run("tesseract", [latest, "stdout", "--psm", "11"]);
      await writeFile(join(evidence, `${phase}-last-ocr.txt`), `${header}\n\n${body}\n`);
      if (!folded(header).includes(folded(expected)) || !folded(body).includes("askanything")) return null;
      const file = `${phase}.png`;
      await copyFile(latest, join(evidence, file));
      return { window, header, body, file, blankComposerPlaceholder: true };
    } catch {
      return null;
    }
  });
}

let messages = "";
const wm = spawn("openbox", [], { stdio: "ignore" });
const dbus = spawn("dbus-monitor", ["--session", "type='signal',interface='org.gtk.gio.DesktopAppInfo',member='Launched'"],
  { stdio: ["ignore", "pipe", "ignore"] });
dbus.stdout.on("data", chunk => { messages += chunk.toString(); });
try {
  const links = JSON.parse(await readFile(join(evidence, "links.json"), "utf8"));
  assert.deepEqual(links.map(item => item.ifname), ["lo"]);
  assert.deepEqual(JSON.parse(await readFile(join(evidence, "routes.json"), "utf8")), []);
  proof.loopbackOnly = true;
  await mkdir(fixture);
  run("git", ["-C", fixture, "init", "-q"]);
  run("git", ["-C", fixture, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "--allow-empty", "-qm", "Create idle session fixture"]);
  run("xdg-mime", ["default", desktop, mime]);
  assert.equal(run("xdg-mime", ["query", "default", mime]), desktop);
  assert.ok(run("gio", ["mime", mime]).startsWith(`Default application for “${mime}”: ${desktop}`));
  proof.association = desktop;
  assert.deepEqual(appProcesses(), []);
  spawn(binary, [], { cwd: fixture, stdio: "ignore" }).on("error", error => { proof.appError = error.message; });
  let request = await connectService();
  const processInfo = await eventually("The installed app did not start", 40, () => appProcesses().find(item => item.main));
  const originalWindow = await eventually("The installed app did not own its original X11 window", 45, () => ownedWindow(processInfo.pid));
  proof.initialWindow = originalWindow;
  for (const title of ["Warm Cedar Session", "Cold Violet Session"]) {
    const session = await request("/api/session", { location: { directory: fixture }, title });
    assert.equal(session.title, title);
    assert.match(session.id, /^ses[A-Za-z0-9._-]+$/u);
    proof.fixture.push({ title, id: session.id });
    assert.deepEqual(await request(`/api/session/${session.id}/message`), []);
  }
  for (const [index, phase] of ["warm", "cold"].entries()) {
    const item = proof.fixture[index];
    const expected = `opencode://session/${item.id}`;
    const href = getAgentLink("opencode", "desktop", { action: "existing-chat", target: index ? expected : item.id });
    assert.equal(href, expected);
    if (phase === "cold") {
      process.kill(processInfo.pid, "SIGTERM");
      await eventually("The desktop app still ran before cold dispatch", 50, () => appProcesses().length === 0);
    }
    const before = appProcesses().find(process => process.main)?.pid ?? null;
    const step = { phase, href, beforeDispatchPid: before };
    proof.dispatches.push(step);
    if (phase === "warm") assert.equal(before, processInfo.pid);
    else assert.equal(before, null);
    // A cold desktop inherits the opener's pipes and keeps them open after xdg-open exits.
    const opener = spawn("xdg-open", [href], { stdio: "ignore" });
    opener.on("error", error => { step.openerError = error.code; });
    opener.on("exit", (code, signal) => { step.openerExit = { code, signal }; });
    step.gioLaunch = await eventually("GIO did not relay the exact desktop link", 32, () => parseGio(messages, href));
    const pid = phase === "warm" ? before : step.gioLaunch.pid;
    if (phase === "cold") assert.notEqual(pid, processInfo.pid);
    await eventually("The installed app did not own the receiving process", 35, () => appProcesses().some(item => item.pid === pid && item.main));
    step.screen = await visibleSession(phase, pid, item.title);
    if (phase === "warm") assert.equal(step.screen.window.id, originalWindow.id);
  }
  request = await connectService();
  for (const item of proof.fixture) assert.deepEqual(await request(`/api/session/${item.id}/message`), []);
  proof.messageCounts = [0, 0];
  proof.passed = true;
} catch (error) {
  proof.error = error.message;
  throw error;
} finally {
  await writeFile(join(evidence, "proof.json"), JSON.stringify(proof, null, 2) + "\n");
  await writeFile(join(evidence, "gio-launch.txt"), messages);
  for (const item of appProcesses().filter(item => item.main)) process.kill(item.pid, "SIGTERM");
  dbus.kill("SIGTERM");
  wm.kill("SIGTERM");
}
