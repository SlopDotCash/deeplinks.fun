import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFile, readFile, realpath, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { pathToFileURL } from "node:url";

assert.equal(process.env.RUNNER_ENVIRONMENT, "github-hosted");
const [scratch] = process.argv.slice(2);
const evidence = join(scratch, "evidence");
const observer = join(scratch, "observe");
const ide = "/Applications/Antigravity IDE.app";
const { getAgentLink } = await import(pathToFileURL(join(scratch, "library/package/dist/index.js")));
const fixture = join(await realpath(scratch), "QA exact Antigravity IDE position 7812.txt");
const cases = [
  { start: "cold", line: 12, column: 8, text: "Cold cursor target twelve" },
  { start: "warm", line: 20, column: 4, text: "Warm cursor target twenty" },
];

const fixtureLines = Array.from({ length: 27 }, (_, index) =>
  cases.find(({ line }) => line === index + 1)?.text ?? "Synthetic fixture line " + (index + 1));
await writeFile(fixture, fixtureLines.join("\n") + "\n", { flag: "wx", mode: 0o600 });

const run = (tool, args) => execFileSync(tool, args, { encoding: "utf8", timeout: 12000 }).trim();
const observe = (...args) => JSON.parse(run(observer, args));
const apps = () => observe("apps");
const screenshot = join(evidence, "current-screen.png");
const proof = {
  result: "running",
  productVersion: "2.10.0",
  npmVersion: "0.1.95",
  fixture,
  usedAccount: false,
  acceptedTerms: false,
  trustedWorkspace: false,
  changedPermanentConfirmation: false,
  cases,
};

try {
  const schemes = JSON.parse(await readFile(join(evidence, "ide-url-types.json"), "utf8"));
  assert.deepEqual(schemes.flatMap(({ CFBundleURLSchemes }) => CFBundleURLSchemes), ["antigravity-ide"]);
  assert.deepEqual(apps(), [], "The IDE was already running before cold dispatch");
  let primary;
  for (const item of cases) {
    const suffix = ":" + item.line + ":" + item.column;
    item.uri = getAgentLink("antigravity", "desktop", { action: "ide-open", target: fixture + suffix });
    assert.equal(item.uri, "antigravity-ide://file" + pathToFileURL(fixture).pathname + encodeURIComponent(suffix));
    item.resolved = observe("resolve", item.uri);
    assert.equal(item.resolved.defaultPath, ide);
    run("/usr/bin/open", [item.uri]);
    console.log("Dispatched exact " + item.start + " URL through default LaunchServices");

    const position = new RegExp("\\bLn\\s*" + item.line + "\\s*,?\\s*Col\\s*" + item.column + "\\b", "i");
    for (let attempt = 0; attempt < 36; attempt++) {
      await pause(1000);
      const owned = apps().find(({ path }) => path === ide);
      if (!owned) continue;
      primary ??= owned.pid;
      assert.equal(owned.id, "com.google.antigravity-ide");
      assert.equal(owned.pid, primary);
      item.primary = owned;
      run("/usr/sbin/screencapture", ["-x", "-D", "1", screenshot]);
      const printed = run(observer, ["ocr", screenshot]);
      const flat = printed.replace(/\s+/g, " ");
      item.lastVisibleText = printed;
      if (!item.confirmation?.clicked && flat.includes("An external application wants to open")) {
        item.confirmation = observe("confirm", screenshot, basename(fixture) + suffix);
        if (item.confirmation.clicked) {
          await copyFile(screenshot, join(evidence, item.start + "-file-review.png"));
          console.log("Approved one exact " + item.start + " native file review");
        }
        continue;
      }

      if (item.start === "cold" && !item.welcome?.clicked && flat.includes("Welcome to Antigravity IDE")) {
        item.welcome = observe("start", screenshot, basename(fixture) + suffix);
        await copyFile(screenshot, join(evidence, "cold-welcome.png"));
        if (item.welcome.clicked) console.log("Clicked only the ordinary Get Started button");
        continue;
      }

      if (owned.active === "true" && item.confirmation?.clicked &&
          flat.includes(basename(fixture)) && flat.includes(item.text) &&
          flat.includes("Restricted Mode") && position.test(flat)) {
        item.positionVisible = true;
        await copyFile(screenshot, join(evidence, item.start + "-editor.png"));
        await writeFile(join(evidence, item.start + "-editor.txt"), printed + "\n");
        break;
      }
    }
    assert.ok(item.confirmation?.clicked, "Expected exact focused " + item.start + " file review");
    assert.ok(item.positionVisible, "Expected " + item.start + " editor text, exact position and Restricted Mode");
  }
  proof.result = "verified-cold-and-warm-editor-positions";
} catch (error) {
  proof.result = "failed";
  proof.error = error.message;
  throw error;
} finally {
  await writeFile(join(evidence, "proof.json"), JSON.stringify(proof, null, 2) + "\n");
}
