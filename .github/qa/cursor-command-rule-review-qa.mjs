import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { pathToFileURL } from "node:url";

const scratch = realpathSync(process.argv[2]);
const action = process.argv[3];
assert.ok(action === "command" || action === "rule");
const evidence = join(scratch, "evidence", action);
const bin = realpathSync("/usr/share/cursor/cursor");
const name = "cursor-proof-" + action;
const marker = "Cursor QA exact + &fixture=proof %2F\ncafé ☃";
const reviewTitle = action === "command" ? "Create Custom Command" : "Create Custom Rule";
const choice = action === "command" ? "Decline" : "Add to Home";
const encodeTwice = value => encodeURIComponent(encodeURIComponent(value));
const sdk = join(scratch, "sdk", "package");
const version = JSON.parse(readFileSync(join(sdk, "package.json"), "utf8")).version;
assert.equal(version, "0.1.80");
const { getAgentLink } = await import(pathToFileURL(join(sdk, "dist", "index.js")));
const uri = getAgentLink("cursor", "desktop", { action, target: name, content: marker });
assert.equal(uri, "cursor://anysphere.cursor-deeplink/" + action + "?name=" + encodeTwice(name) + "&text=" + encodeTwice(marker));

const proof = { version, action, name, marker, uri, reviewTitle, choice,
  signedIn: false, reviewApproved: false, commandExecuted: false, promptSubmitted: false };

function run(program, args, timeout = 6000, input) {
  const result = spawnSync(program, args, { encoding: "utf8", timeout, input });
  return { code: result.status, out: result.stdout?.trim() ?? "", err: result.stderr?.trim() ?? "" };
}

function processInfo() {
  const processes = [];
  for (const name of readdirSync("/proc").filter(name => /^\d+$/u.test(name))) {
    try {
      const directory = join("/proc", name);
      if (realpathSync(join(directory, "exe")) !== bin) continue;
      const argv = readFileSync(join(directory, "cmdline"), "utf8").split("\0").filter(Boolean);
      if (!argv.some(argument => argument.startsWith("--type="))) processes.push({ pid: Number(name), argv });
    } catch {}
  }
  return processes;
}

function activeWindow() {
  return Number(run("xdotool", ["getactivewindow"]).out);
}

function windowOwner(window) {
  return Number(run("xdotool", ["getwindowpid", String(window)]).out);
}

function recognize(file, { x, y, width, height, scale, invert, segmentation }) {
  const args = [file];
  if (width) args.push("-crop", width + "x" + height + "+" + x + "+" + y, "+repage");
  if (scale > 1) args.push("-resize", Math.round(scale * 100) + "%");
  args.push("-colorspace", "Gray");
  if (invert) args.push("-negate");
  args.push("png:-");
  const raster = spawnSync("convert", args, { maxBuffer: 5000000, timeout: 7000 });
  assert.equal(raster.status, 0, "Unable to crop the owned desktop review");
  const ocr = run("tesseract", ["stdin", "stdout", "--psm", String(segmentation), "tsv"], 9000, raster.stdout);
  assert.equal(ocr.code, 0, "Unable to read the native screenshot");
  const lines = new Map();
  for (const row of ocr.out.split("\n").slice(1)) {
    const [level, page, block, para, line, , left, top, boxWidth, boxHeight, confidence, word] = row.split("\t");
    if (level !== "5" || !word || Number(confidence) < 25) continue;
    const key = [page, block, para, line].join("/");
    const words = lines.get(key) ?? [];
    words.push({ word, left: Number(left), top: Number(top), width: Number(boxWidth), height: Number(boxHeight) });
    lines.set(key, words);
  }
  const words = [...lines.values()].flat();
  const text = [...lines.values()].map(line => line.map(({ word }) => word).join(" ")).join("\n");
  return { words, text, x, y, scale };
}

function capture(window, label) {
  const record = { window, owner: windowOwner(window), active: activeWindow() };
  if (record.owner !== app.pid || record.active !== window) return record;
  const file = join(evidence, label + ".png");
  assert.equal(run("scrot", ["-o", file]).code, 0, "Unable to capture the native desktop");
  if (label !== "review") {
    record.text = recognize(file, { x: 0, y: 0, scale: 1, segmentation: 11 }).text;
    return record;
  }
  // The signed app opens centered on this disposable emulator display. Require
  // the screenshot's title and body plus both button labels before any action.
  assert.equal(run("xdotool", ["getdisplaygeometry"]).out, "1440 1000");
  const body = recognize(file, { x: 450, y: 383, width: 540, height: 178, scale: 2.5, segmentation: 6 });
  const decline = recognize(file, { x: 765, y: 563, width: 92, height: 36, scale: 4, segmentation: 7 });
  const approve = recognize(file, { x: 862, y: 568, width: 102, height: 28, scale: 4, segmentation: 7, invert: true });
  record.text = [body.text, decline.text, approve.text].join("\n");
  if (/Decline/iu.test(decline.text) && /Add to Home/iu.test(approve.text)) {
    const match = action === "command" ? decline : approve;
    const first = match.words[0];
    const last = match.words.at(-1);
    record.control = {
      label: choice,
      x: Math.round(match.x + (first.left + last.left + last.width) / (2 * match.scale)),
      y: Math.round(match.y + (first.top + first.height / 2) / match.scale),
    };
  }
  return record;
}

function findAppWindow(pid) {
  const rows = run("wmctrl", ["-lp"]).out.split("\n");
  return rows.map(line => line.trim().split(/\s+/u))
    .filter(fields => Number(fields[2]) === pid).map(fields => Number(fields[0])).filter(Boolean).at(-1);
}

function logActivation() {
  const folder = join(process.env.XDG_CONFIG_HOME, "Cursor", "logs");
  if (!existsSync(folder)) return [];
  return readdirSync(folder, { recursive: true }).filter(name => name.endsWith(".log")).flatMap(name => {
    return readFileSync(join(folder, name), "utf8").split("\n")
      .filter(line => /onUri:anysphere.cursor-deeplink|deeplink\.(command|rule)\.create/u.test(line))
      .slice(0, 5).map(line => ({ name, line }));
  });
}

const manager = spawn("openbox", [], { stdio: "ignore" });
const monitor = spawn("dbus-monitor", ["--session",
  "type='signal',interface='org.gtk.gio.DesktopAppInfo',member='Launched'"],
{ stdio: ["ignore", "pipe", "ignore"] });
let gio = "";
monitor.stdout.on("data", chunk => { gio = (gio + chunk.toString()).slice(-16000); });

let phase = "exact route URL and registered resolver";
let app;
try {
  const mime = "x-scheme-handler/cursor";
  proof.resolver = { xdg: run("xdg-mime", ["query", "default", mime]), gio: run("gio", ["mime", mime]) };
  assert.equal(proof.resolver.xdg.out, "cursor-url-handler.desktop");
  assert.match(proof.resolver.gio.out, /Default application.*cursor-url-handler\.desktop/u);
  assert.deepEqual(processInfo(), []);
  phase = "warm signed-out classic editor";
  app = spawn(bin, ["--classic", "--skip-welcome", "--disable-updates", "--disable-telemetry"],
    { stdio: ["ignore", "pipe", "pipe"] });
  let diagnostic = "";
  for (const stream of [app.stdout, app.stderr]) stream.on("data", chunk => {
    diagnostic = (diagnostic + chunk.toString()).slice(-3000);
    proof.appDiagnostic = diagnostic;
  });
  let window;
  const readyBy = Date.now() + 38000;
  while (Date.now() < readyBy) {
    window = findAppWindow(app.pid);
    if (window) {
      if (activeWindow() !== window) run("wmctrl", ["-ia", "0x" + window.toString(16)]);
      proof.before = capture(window, "before");
      if (/Log\s*In|Sign\s*Up|Cursor.s AI features require you to be logged in/iu.test(proof.before.text ?? "")) break;
    }
    await wait(700);
  }
  assert.ok(window && processInfo().some(info => info.pid === app.pid), "Signed Cursor never became observable");
  assert.ok(/Log\s*In|Sign\s*Up|Cursor.s AI features require you to be logged in/iu.test(proof.before?.text ?? ""),
    "Native signed-out baseline never became visible");
  assert.doesNotMatch(proof.before.text, /Create Custom (Command|Rule)/u);

  phase = "stock XDG handoff";
  const handoff = spawn("xdg-open", [uri], { stdio: "ignore" });
  proof.dispatch = { argv: ["xdg-open", uri], pid: handoff.pid };
  handoff.on("exit", (code, signal) => { Object.assign(proof.dispatch, { code, signal }); });
  phase = "native review observation";
  const reviewBy = Date.now() + 35000;
  while (Date.now() < reviewBy) {
    proof.review = capture(window, "review");
    const seen = proof.review.text ?? "";
    if (seen.includes(reviewTitle) && /cursor-proof-(?:command|rule)/iu.test(seen) &&
        /Cursor QA exact/iu.test(seen) && /fixture\s*=\s*proof/iu.test(seen) && /%2F/iu.test(seen) &&
        /Decline/iu.test(seen) && /Add to Home/iu.test(seen) && proof.review.control) break;
    await wait(800);
  }
  const seen = proof.review?.text ?? "";
  assert.ok(seen.includes(reviewTitle) && /cursor-proof-(?:command|rule)/iu.test(seen) && /Cursor QA exact/iu.test(seen) &&
    /fixture\s*=\s*proof/iu.test(seen) && /%2F/iu.test(seen) && /Decline/iu.test(seen) && /Add to Home/iu.test(seen),
  "Native pixels did not show the named review, content, and both choices");
  assert.ok(proof.review.control, "Could not read the expected choice's position");
  assert.equal(proof.dispatch.code, 0);
  assert.ok(gio.includes(uri), "Stock GIO did not record the exact URI");

  const folder = action === "command" ? "commands" : "rules";
  const extension = action === "command" ? "md" : "mdc";
  const file = join(process.env.HOME, ".cursor", folder, name + "." + extension);
  proof.filePresentBeforeChoice = existsSync(file);
  assert.equal(proof.filePresentBeforeChoice, false);

  phase = "choose the observed native control";
  assert.equal(activeWindow(), window);
  assert.equal(windowOwner(window), app.pid);
  const { x, y } = proof.review.control;
  assert.equal(run("xdotool", ["mousemove", "--sync", String(x), String(y), "click", "1"]).code, 0);

  const settledBy = Date.now() + 17000;
  while (Date.now() < settledBy) {
    proof.resultScreen = capture(window, "result");
    proof.reviewDismissed = Boolean(proof.resultScreen.text) && !proof.resultScreen.text.includes(reviewTitle);
    proof.filePresentAfterChoice = existsSync(file);
    if (proof.reviewDismissed && proof.filePresentAfterChoice === (action === "rule")) break;
    await wait(550);
  }
  assert.equal(proof.reviewDismissed, true, "The review stayed open");
  assert.equal(proof.filePresentAfterChoice, action === "rule", "Unexpected scratch home file outcome");
  if (action === "rule") {
    proof.writtenRule = readFileSync(file, "utf8");
    const expectedRule = "---\nalwaysApply: true\n---\n\n" + marker + "\n";
    assert.equal(proof.writtenRule, expectedRule, "Approved rule body or always-apply frontmatter differed");
    proof.ruleUsesAlwaysApplyFrontmatter = true;
    writeFileSync(join(evidence, "approved-rule.mdc"), proof.writtenRule);
    proof.reviewApproved = true;
  }
} catch (error) {
  proof.blocker = { phase, name: error.name, message: error.message.split("\n")[0] };
  process.exitCode = 1;
} finally {
  proof.activation = logActivation();
  proof.gioRecordedExact = gio.includes(uri);
  if (gio) writeFileSync(join(evidence, "gio-launch.txt"), gio);
  writeFileSync(join(evidence, "proof.json"), JSON.stringify(proof, null, 2) + "\n");
  console.log(JSON.stringify(proof, null, 2));
  monitor.kill("SIGTERM");
  manager.kill("SIGTERM");
  app?.kill("SIGTERM");
}
