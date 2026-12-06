import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, realpathSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

assert.equal(process.env.RUNNER_ENVIRONMENT, "github-hosted");
const scratch = realpathSync(join(process.env.RUNNER_TEMP, "kimi-intel-mac-qa"));
const evidence = join(scratch, "evidence");
const wrapper = join(scratch, "mount", "Kimi Installer.app");
const observer = join(scratch, "observe");
const applicationId = "com.moonshot.kimichat";
const signer = /(^|\n)TeamIdentifier=2J9472RW75(\n|$)/u;
const run = (file, args, timeout = 8000) => execFileSync(file, args, { encoding: "utf8", timeout }).trim();
const bundleField = (app, field) => run("/usr/bin/plutil", ["-extract", field, "raw", join(app, "Contents", "Info.plist")]);
const wrapperBinary = join(wrapper, "Contents", "MacOS", bundleField(wrapper, "CFBundleExecutable"));
const proof = { wrapper, signedIn: false, termsAccepted: false, promptSubmitted: false, captures: [] };

function signedAppProcesses(binary) {
  return run("/bin/ps", ["-axww", "-o", "pid=,command="]).split("\n").flatMap((line) => {
    const found = line.match(/^\s*(\d+)\s+(.+)$/u);
    if (!found || (found[2] !== binary && !found[2].startsWith(binary + " "))) return [];
    return [{ pid: Number(found[1]), command: found[2] }];
  });
}

function stop(binary) {
  for (const { pid } of signedAppProcesses(binary)) {
    try { process.kill(pid, "SIGTERM"); }
    catch (error) { if (error.code !== "ESRCH") throw error; }
  }
}

function snapshot(name, pid) {
  const path = join(evidence, name + ".png");
  const record = { name, pid };
  proof.captures.push(record);
  run("/usr/sbin/screencapture", ["-x", path]);
  const ocr = run(observer, ["recognize", path], 18000);
  writeFileSync(join(evidence, name + "-ocr.txt"), ocr + "\n");
  record.windows = pid ? JSON.parse(run(observer, ["windows", String(pid)])) : [];
  return path;
}

function findInstalledApp() {
  const registered = run(observer, ["application", applicationId]);
  const candidates = [
    registered,
    "/Applications/Kimi.app",
    join(process.env.HOME, "Applications", "Kimi.app"),
  ];
  for (const app of candidates.filter(Boolean)) {
    if (!existsSync(join(app, "Contents", "Info.plist"))) continue;
    const path = realpathSync(app);
    if (!path.startsWith("/Applications/") && !path.startsWith(join(process.env.HOME, "Applications") + "/")) continue;
    if (bundleField(path, "CFBundleIdentifier") === applicationId) return path;
  }
  return "";
}

try {
  run("/usr/bin/swiftc", [".github/qa/kimi-intel-observe.swift", "-o", observer], 90000);
  for (const uri of ["kimi-work://home", "kimi://"]) {
    assert.equal(run(observer, ["resolve", uri]), "", "Kimi URL handler unexpectedly existed before setup");
  }
  assert.equal(findInstalledApp(), "", "Kimi was already installed");
  run("/usr/bin/open", [wrapper]);
  proof.stockInstallerStarted = true;

  let installed;
  let wrapperProcess;
  let clickIssued = false;
  for (let attempt = 0; attempt < 12 && !installed; attempt++) {
    await wait(3000);
    installed = findInstalledApp();
    if (installed) break;
    wrapperProcess ||= signedAppProcesses(wrapperBinary)[0];
    if (!wrapperProcess || !signedAppProcesses(wrapperBinary).length) continue;
    const pid = wrapperProcess.pid;
    if (attempt >= 5 && attempt !== 8 && attempt !== 11) continue;
    const path = snapshot("installer-" + (attempt + 1), pid);
    const decision = run(observer, ["review-install", String(pid), path], 18000);
    proof.captures.at(-1).decision = decision;
    if (decision.includes("Agreement, consent, or sign-in language detected")) {
      proof.installationGate = decision;
      break;
    }
    if (!clickIssued && decision.startsWith("Unconditional Install control:")) {
      const actual = run(observer, ["click-install", String(pid), path], 18000);
      proof.captures.at(-1).click = actual;
      clickIssued = actual.includes("Issued one stock Install click");
    }
  }
  proof.wrapperProcess = wrapperProcess;
  proof.stockInstallClicked = clickIssued;
  proof.installedApp = installed || null;
  if (!installed) {
    proof.installationOutcome = proof.installationGate || "No signed client installation observed within the bounded stock setup.";
    throw new Error(proof.installationOutcome);
  } else {
    await wait(4500);
    run("/usr/bin/codesign", ["--verify", "--deep", "--strict", installed], 45000);
    const signature = run("/bin/sh", ["-c", 'exec /usr/bin/codesign -dv --verbose=4 "$1" 2>&1', "verify", installed]);
    writeFileSync(join(evidence, "application-signature.txt"), signature + "\n");
    assert.match(signature, signer);
    const gatekeeper = run("/bin/sh", ["-c", 'exec /usr/sbin/spctl --assess --type execute --verbose=4 "$1" 2>&1', "verify", installed], 45000);
    writeFileSync(join(evidence, "application-gatekeeper.txt"), gatekeeper + "\n");
    assert.match(gatekeeper, /source=Notarized Developer ID/u);
    proof.installedBuild = bundleField(installed, "CFBundleVersion");
    const bundleName = basename(installed);
    const binary = join(installed, "Contents", "MacOS", bundleField(installed, "CFBundleExecutable"));
    const resolver = run(observer, ["resolve", "kimi-work://home"]);
    proof.installedStockHandler = resolver;
    if (resolver) assert.equal(realpathSync(resolver), installed);
    const initialProcess = signedAppProcesses(binary)[0];
    if (initialProcess) {
      proof.installerAutoLaunched = true;
      snapshot("installed-automatic-first-run", initialProcess.pid);
      stop(binary);
      for (let attempt = 0; attempt < 20 && signedAppProcesses(binary).length; attempt++) await wait(300);
    }
    assert.deepEqual(signedAppProcesses(binary), [], `${bundleName} did not close for a cold stock launch`);
    writeFileSync(join(scratch, "app-path.txt"), installed + "\n");
    appendFileSync(process.env.GITHUB_OUTPUT, "ready=true\n");
  }
} finally {
  writeFileSync(join(evidence, "installer-runtime.json"), JSON.stringify(proof, null, 2) + "\n");
  console.log(JSON.stringify(proof, null, 2));
  stop(wrapperBinary);
}
