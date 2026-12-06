import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { pathToFileURL } from "node:url";

assert.equal(process.env.RUNNER_ENVIRONMENT, "github-hosted");
const scratch = realpathSync(join(process.env.RUNNER_TEMP, "kimi-intel-mac-qa"));
const evidence = join(scratch, "evidence");
const app = realpathSync(readFileSync(join(scratch, "app-path.txt"), "utf8").trim());
const observer = join(scratch, "observe");
const sdk = join(scratch, "library", "package");
const { getAgentLink } = await import(pathToFileURL(join(sdk, "dist/index.js")));
const libraryVersion = JSON.parse(readFileSync(join(sdk, "package.json"), "utf8")).version;
const exact = getAgentLink("kimi", "desktop");
assert.equal(libraryVersion, "0.1.91");
assert.equal(exact, "kimi-work://home");
const run = (file, args, timeout = 12000) => execFileSync(file, args, { encoding: "utf8", timeout }).trim();
const plist = join(app, "Contents", "Info.plist");
const raw = field => run("/usr/bin/plutil", ["-extract", field, "raw", plist]);
const binary = join(app, "Contents", "MacOS", raw("CFBundleExecutable"));
const proof = {
  libraryVersion,
  exactLibraryUri: exact,
  appVersion: raw("CFBundleShortVersionString"),
  appBuild: raw("CFBundleVersion"),
  bundleId: raw("CFBundleIdentifier"),
  architecture: run("/usr/bin/lipo", ["-archs", binary]),
  accountUsed: false,
  agreementAccepted: false,
  promptSubmitted: false,
};
function ownAppPids() {
  return run("/bin/ps", ["-axww", "-o", "pid=,command="]).split("\n").flatMap(line => {
    const [, pid, command] = /^\s*(\d+)\s+(.+)$/u.exec(line) ?? [];
    return command === binary || command?.startsWith(binary + " ") ? [Number(pid)] : [];
  });
}
async function stopApp() {
  for (const pid of ownAppPids()) {
    try { process.kill(pid, "SIGTERM"); }
    catch (error) { if (error.code !== "ESRCH") throw error; }
  }
  for (let attempt = 0; attempt < 25 && ownAppPids().length; attempt++) await wait(300);
  assert.deepEqual(ownAppPids(), []);
}
function visibleWindowIds(pid) {
  const windows = JSON.parse(run(observer, ["windows", String(pid)]));
  return windows.filter(window => window.kCGWindowLayer === 0).map(window => window.kCGWindowNumber);
}
async function captureWork(name, requiredPid) {
  const file = join(evidence, name + "-latest.png");
  for (let attempt = 0; attempt < 32; attempt++) {
    await wait(1000);
    for (const pid of ownAppPids()) {
      if (requiredPid && pid !== requiredPid) continue;
      const window = run(observer, ["frontmost", String(pid)]);
      if (!window) continue;
      run("/usr/sbin/screencapture", ["-x", "-o", "-l", window, file]);
      const visible = run(observer, ["recognize", file], 16000);
      writeFileSync(join(evidence, name + "-ocr.txt"), visible + "\n");
      proof[name + "LastVisible"] = visible;
      const signIn = /\bLog in\b|\bSign in\b|登录/u.test(visible);
      const work = /Kimi\s+Work|\bWork\b|工作台/iu.test(visible);
      const workControls = /Dashboard|Projects|New task|Ask anything or start a task|仪表盘|项目|新建任务/iu.test(visible);
      if (!signIn || !work || !workControls) continue;
      const screenshot = name + ".png";
      copyFileSync(file, join(evidence, screenshot));
      return { pid, windowId: Number(window), visible, screenshot };
    }
  }
  throw new Error("The signed foreground app did not show Work and sign-in after " + name);
}
try {
  proof.stage = "verify installed vendor app and default handler";
  assert.equal(proof.bundleId, "com.moonshot.kimichat");
  assert.equal(proof.appVersion, "3.2.31");
  assert.match(proof.architecture, /\bx86_64\b/u);
  run("/usr/bin/codesign", ["--verify", "--deep", "--strict", app], 65000);
  const signature = run("/bin/sh", ["-c", 'exec /usr/bin/codesign -dv --verbose=4 "$1" 2>&1', "sign", app]);
  assert.match(signature, /^TeamIdentifier=2J9472RW75$/mu);
  writeFileSync(join(evidence, "client-signature.txt"), signature + "\n");
  const gatekeeper = run("/bin/sh", ["-c", 'exec /usr/sbin/spctl --assess --type execute --verbose=4 "$1" 2>&1', "gate", app], 50000);
  assert.match(gatekeeper, /^source=Notarized Developer ID$/mu);
  writeFileSync(join(evidence, "client-gatekeeper.txt"), gatekeeper + "\n");
  if (!existsSync(observer)) run("/usr/bin/swiftc", [".github/qa/kimi-intel-observe.swift", "-o", observer], 90000);
  const register = "/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister";
  run(register, ["-f", app]);
  proof.defaultHandler = realpathSync(run(observer, ["resolve", exact]));
  assert.equal(proof.defaultHandler, app);
  await stopApp();

  proof.stage = "cold LaunchServices launch";
  proof.cold = { processAbsentBeforeDispatch: true };
  run("/usr/bin/open", ["--env", "HOME=" + join(scratch, "home"), exact]);
  proof.cold.stockOpenAccepted = true;
  proof.cold.window = await captureWork("cold");
  const { pid, windowId } = proof.cold.window;

  proof.stage = "activate Finder and keep the original Kimi process running";
  assert.ok(visibleWindowIds(pid).includes(windowId));
  assert.equal(run(observer, ["foreground-bundle", "unused"]), proof.bundleId);
  run("/usr/bin/open", ["-a", "/System/Library/CoreServices/Finder.app"]);
  let activeBundle;
  for (let attempt = 0; attempt < 16; attempt++) {
    activeBundle = run(observer, ["foreground-bundle", "unused"]);
    if (activeBundle === "com.apple.finder") break;
    await wait(300);
  }
  proof.warm = {
    originalPid: pid,
    originalWindowId: windowId,
    foregroundBeforeReplay: activeBundle,
    originalProcessStillRunning: ownAppPids().includes(pid),
    originalWindowStillOnScreen: visibleWindowIds(pid).includes(windowId),
  };
  assert.equal(proof.warm.foregroundBeforeReplay, "com.apple.finder");
  assert.ok(proof.warm.originalProcessStillRunning && proof.warm.originalWindowStillOnScreen,
    "Kimi did not remain open in the background while Finder was active");

  proof.stage = "warm LaunchServices foreground reactivation";
  run("/usr/bin/open", [exact]);
  proof.warm.stockOpenAccepted = true;
  proof.warm.window = await captureWork("warm", pid);
  proof.warm.originalWindowReactivated = proof.warm.window.windowId === windowId && visibleWindowIds(pid).includes(windowId);
  assert.ok(proof.warm.originalWindowReactivated, "The original background native window did not return to foreground");
  proof.stage = "complete";
} catch (error) {
  proof.error = error.message;
  throw error;
} finally {
  writeFileSync(join(evidence, "intel-native-proof.json"), JSON.stringify(proof, null, 2) + "\n");
  await stopApp();
}
