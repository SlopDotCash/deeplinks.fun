import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { copyFile, mkdir, readFile, readdir, readlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { inspectEditor } from "./antigravity-ide-onboarding.mjs";

assert.equal(process.env.RUNNER_ENVIRONMENT, "github-hosted");
const scratch = process.env.IDE_QA_SCRATCH;
const exe = process.env.IDE_QA_EXE;
const output = join(scratch, "evidence");
const product = JSON.parse(await readFile(join(dirname(exe), "resources/app/product.json"), "utf8"));
const { getAgentLink } = await import(pathToFileURL(join(scratch, "library/package/dist/index.js")));
const fileName = "QA exact IDE file opener 7812.txt";
const fixture = join(scratch, fileName);
const cases = [
  { name: "cold", line: 12, column: 8, marker: "Cold cursor target, twelve" },
  { name: "warm", line: 20, column: 4, marker: "Warm cursor target, twenty" },
];
const fixtureLines = Array.from({ length: 27 }, (_, index) =>
  cases.find(({ line }) => index + 1 === line)?.marker ?? `Synthetic fixture line ${index + 1}`);
await writeFile(fixture, fixtureLines.join("\n") + "\n", { flag: "wx", mode: 0o600 });
for (const check of cases) {
  const { line, column } = check;
  check.uri = getAgentLink("antigravity", "desktop", { action: "ide-open", target: `${fixture}:${line}:${column}` });
  assert.equal(check.uri, `antigravity-ide://file${pathToFileURL(fixture).pathname}%3A${line}%3A${column}`);
}
assert.equal(product.urlProtocol, "antigravity-ide");
assert.equal(product.ideVersion, "2.8.0");

const proof = {
  result: "running",
  npmVersion: "0.1.77",
  productVersion: product.ideVersion,
  productCommit: product.commit,
  fixture,
  fixtureLines,
  didUseAccount: false,
  didAcceptTerms: false,
  changedConfirmationSettings: false,
  trustGranted: false,
  cases,
};
const mime = "x-scheme-handler/antigravity-ide";
const debuggerPort = 9337;
const desktopId = "antigravity-ide-qa.desktop";
const desktopDir = join(process.env.XDG_DATA_HOME, "applications");
const manager = spawn("openbox", ["--sm-disable"], { stdio: "ignore" });
const screenshot = join(output, "native-checkpoint.png");
const log = (message) => console.log(message);

function command(file, args, { attempt = false } = {}) {
  const result = spawnSync(file, args, { encoding: "utf8", timeout: 18000, maxBuffer: 2_000_000 });
  if (!attempt && (result.status !== 0 || result.error)) {
    throw new Error(`${file} failed: ${result.error?.message ?? result.stderr}`);
  }
  return { status: result.status, stdout: result.stdout?.trim() ?? "", stderr: result.stderr?.trim() ?? "" };
}

async function processes() {
  const entries = (await readdir("/proc")).filter((entry) => /^\d+$/.test(entry));
  const inspected = await Promise.all(entries.map(async (pid) => {
    try {
      if (await readlink(`/proc/${pid}/exe`) !== exe) return null;
      const argv = (await readFile(`/proc/${pid}/cmdline`, "utf8")).split("\0").filter(Boolean);
      return { pid: Number(pid), argv };
    } catch {
      return null;
    }
  }));
  return inspected.filter(Boolean);
}

function windowList() {
  return command("wmctrl", ["-lp"], { attempt: true }).stdout
    .split("\n").filter(Boolean).map((line) => {
      const [id, , pid] = line.trim().split(/\s+/);
      return { id, pid: Number(pid), line };
    });
}

function scanImage(path) {
  const result = command("tesseract", [path, "stdout", "--psm", "6", "--dpi", "200", "tsv"]);
  const words = result.stdout.split("\n").slice(1).map((line) => line.split("\t"))
    .filter((fields) => fields[0] === "5" && fields[11])
    .map((fields) => ({
      text: fields[11],
      x: Number(fields[6]) + Number(fields[8]) / 2,
      y: Number(fields[7]) + Number(fields[9]) / 2,
    }));
  return { words, text: words.map((word) => word.text).join(" ") };
}

function scanScreen() {
  command("import", ["-window", "root", screenshot]);
  return scanImage(screenshot);
}

try {
  assert.deepEqual(await processes(), []);
  await mkdir(desktopDir, { recursive: true });
  proof.stockXdg = command("xdg-mime", ["query", "default", mime], { attempt: true }).stdout;
  proof.stockGio = command("gio", ["mime", mime], { attempt: true }).stdout;
  assert.equal(proof.stockXdg, "");
  assert.match(proof.stockGio, /No default applications/i);

  const desktopEntry = join(desktopDir, desktopId);
  await writeFile(desktopEntry,
    `[Desktop Entry]\nType=Application\nName=Antigravity IDE QA\nExec="${exe}" "--user-data-dir=${join(scratch, "profile/ide")}" "--extensions-dir=${join(scratch, "profile/extensions")}" --disable-gpu --remote-debugging-address=127.0.0.1 --remote-debugging-port=${debuggerPort} --open-url -- %u\nMimeType=${mime};\nTerminal=false\n`);
  command("desktop-file-validate", [desktopEntry]);
  await copyFile(desktopEntry, join(output, "registered-handler.desktop"));
  command("update-desktop-database", [desktopDir]);
  command("xdg-mime", ["default", desktopId, mime]);
  proof.configuredXdg = command("xdg-mime", ["query", "default", mime]).stdout;
  proof.configuredGio = command("gio", ["mime", mime]).stdout;
  assert.equal(proof.configuredXdg, desktopId);
  assert.ok(proof.configuredGio.includes(desktopId));

  for (let attempt = 0; attempt < 30; attempt++) {
    if (command("wmctrl", ["-m"], { attempt: true }).status === 0) break;
    await pause(200);
  }
  proof.windowManager = command("wmctrl", ["-m"]).stdout;
  let coldReceiver;
  for (const check of cases) {
    log(`Running the exact ${check.name} npm link via GIO and xdg-open`);
    const dispatchLog = join(output, `${check.name}-xdg-open.log`);
    const launch = spawn("xdg-open", [check.uri], { stdio: ["ignore", "pipe", "pipe"] });
    const launchOutput = [];
    launch.stdout.on("data", (data) => launchOutput.push(data));
    launch.stderr.on("data", (data) => launchOutput.push(data));
    let launchError;
    launch.on("error", (error) => { launchError = error.message; });
    launch.on("exit", (status) => { check.shell = { status, error: launchError }; });
    try {
      for (let attempt = 0; attempt < 25; attempt++) {
        await pause(1000);
        const candidates = await processes();
        if (check.name === "cold") coldReceiver ??= candidates.find((entry) => entry.argv.includes(check.uri));
        if (!coldReceiver) continue;
        const owners = new Set(candidates.map(({ pid }) => pid));
        check.ownedWindows = windowList().filter(({ pid }) => owners.has(pid));
        const review = check.ownedWindows.find(({ line }) => line.endsWith(" Antigravity IDE"));
        if (!review) continue;
        const focus = command("xdotool", ["getwindowfocus"], { attempt: true });
        if (focus.status !== 0 || Number(focus.stdout) !== Number(review.id)) continue;

        const modal = join(output, `${check.name}-focused-file-review.png`);
        command("import", ["-window", review.id, "-resize", "200%", modal]);
        const { text, words } = scanImage(modal);
        check.lastObserved = text;
        const wording = /external application wants to open/i.test(text) && /open this file or folder/i.test(text);
        const exactPath = `${fileName}:${check.line}:${check.column}`;
        const yes = words.filter((word) => word.text === "Yes");
        const no = words.filter((word) => word.text === "No");
        const showsPersistentChoice = /Allow opening local paths without asking/i.test(text);
        if (!wording || !text.includes(exactPath) || yes.length !== 1 || no.length !== 1 || !showsPersistentChoice) continue;

        scanScreen();
        await copyFile(screenshot, join(output, `${check.name}-native-file-review.png`));
        const click = yes[0];
        command("xdotool", ["mousemove", "--window", review.id, "--sync",
          String(Math.round(click.x / 2)), String(Math.round(click.y / 2)), "click", "1"]);
        check.oneTimeConsentClicked = true;
        break;
      }
      assert.ok(coldReceiver, "Expected exact cold URI in the Linux IDE process arguments");
      proof.coldReceiver = coldReceiver;
      assert.ok(check.oneTimeConsentClicked, `Expected ${check.name} one-time file review`);
      log(`Observe ${check.name} editor at line ${check.line}, column ${check.column}`);
      check.editor = await inspectEditor({
        port: debuggerPort,
        pathRoot: dirname(exe),
        marker: check.marker,
        position: `Ln ${check.line}, Col ${check.column}`,
        allowGetStarted: check.name === "cold",
      });
      const screen = scanScreen();
      check.editorScreenshotText = screen.text;
      await copyFile(screenshot, join(output, `${check.name}-editor.png`));
      assert.ok(check.editor.matched, `Expected visible ${check.name} editor marker, cursor and Restricted Mode`);
      assert.ok(check.editor.final.title.includes(fileName));
      const { pid, argv } = (await processes()).find(({ pid }) => pid === coldReceiver.pid) ?? {};
      assert.equal(pid, coldReceiver.pid);
      assert.deepEqual(argv, coldReceiver.argv);
      check.primaryProcess = pid;
    } finally {
      await writeFile(dispatchLog, Buffer.concat(launchOutput));
    }
  }
  proof.result = "verified-cold-and-warm-editor-positions";

} catch (error) {
  proof.result = "attempt-failed";
  proof.error = error.message;
  throw error;
} finally {
  await writeFile(join(output, "proof.json"), JSON.stringify(proof, null, 2) + "\n");
  for (const { pid } of await processes()) {
    try { process.kill(pid, "SIGTERM"); } catch { /* already exited */ }
  }
  manager.kill();
}
