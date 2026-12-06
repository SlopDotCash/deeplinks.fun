import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as wait } from "node:timers/promises";
import { getAgentLink } from "../../dist/index.js";

const scratch = process.argv[2];
const evidence = join(scratch, "evidence");
const remote = join(scratch, "remote");
const dbPath = join(remote, "userdata/statev2.sqlite");
const cli = join(scratch, "cli/t3");
const app = "/opt/T3 Code (Beta)/t3code";
const load = createRequire(join(scratch, "package.json"));
const { chromium } = load("playwright-core");
const proof = { desktopVersion: "0.1.14", loopbackOnly: false, realUserAccountUsed: false };
const processes = [];
let renderer;
let webBrowser;

function start(file, args) {
  const process = spawn(file, args, { stdio: "ignore" });
  processes.push(process);
  process.on("error", () => {});
  return process;
}

function run(file, args) {
  const result = spawnSync(file, args, { encoding: "utf8", timeout: 15_000, stdio: ["ignore", "pipe", "ignore"] });
  assert.ok(result.status === 0, `${file} did not complete`);
  return result.stdout.trim();
}

async function eventually(label, attempts, sample) {
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      const result = await sample();
      if (result) return result;
    } catch {}
    await wait(500);
  }
  throw new Error(label);
}

function issuePairing(label) {
  const output = run(cli, ["pair", "--base-dir", remote, "--label", label]);
  const browser = /^Pairing URL: (\S+)$/mu.exec(output)?.[1];
  const desktop = /^App link: (\S+)$/mu.exec(output)?.[1];
  assert.ok(browser && desktop, "The release CLI did not issue both pairing links");
  const direct = new URL(browser);
  const appLink = new URL(desktop);
  assert.ok(direct.origin === "http://127.0.0.1:43981" && direct.pathname === "/pair", "The issued endpoint was not the intended fixture");
  assert.ok(appLink.protocol === "t3code:" && appLink.hostname === "pair" && appLink.searchParams.get("pairingUrl") === browser, "The vendor app link did not wrap the direct link exactly");
  return { browser, desktop, origin: direct.origin };
}

function grant(label) {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const rows = db.prepare("SELECT consumed_at IS NOT NULL AS consumed, revoked_at IS NOT NULL AS revoked FROM auth_pairing_links WHERE label = ?").all(label);
    assert.equal(rows.length, 1);
    return { consumed: rows[0].consumed === 1, revoked: rows[0].revoked === 1 };
  } finally {
    db.close();
  }
}

try {
  const interfaces = JSON.parse(await readFile(join(evidence, "links.json"), "utf8"));
  assert.deepEqual(interfaces.map(item => item.ifname), ["lo"]);
  assert.deepEqual(JSON.parse(await readFile(join(evidence, "routes.json"), "utf8")), []);
  proof.loopbackOnly = true;
  start("openbox", []);
  start(cli, ["serve", "--host", "127.0.0.1", "--port", "43981", "--no-browser", "--base-dir", remote]);
  await eventually("The release CLI did not start its loopback server", 80,
    async () => (await fetch("http://127.0.0.1:43981/.well-known/t3/environment", { signal: AbortSignal.timeout(1500) })).ok);
  const desktopPairing = await eventually("The official CLI did not issue an isolated pairing link", 10, () => issuePairing("desktop-review"));
  assert.deepEqual(grant("desktop-review"), { consumed: false, revoked: false });
  proof.cliIssuedBothLinkForms = true;
  const desktopLink = getAgentLink("t3-code", "desktop", { action: "server-pair", target: desktopPairing.browser });
  assert.ok(desktopLink === desktopPairing.desktop, "The SDK desktop link differed from the official CLI output");

  let exactArrival = false;
  const signals = spawn("dbus-monitor", ["--session", "type='signal',interface='org.gtk.gio.DesktopAppInfo',member='Launched'"], { stdio: ["ignore", "pipe", "ignore"] });
  processes.push(signals);
  let buffer = "";
  signals.stdout.on("data", chunk => {
    // Check the grant-bearing argument in memory, and never write the D-Bus text.
    buffer = (buffer + chunk.toString()).slice(-16_000);
    exactArrival ||= buffer.split(/\nsignal /u).some(signal => signal.includes("/applications/com.t3tools.T3Code.desktop") &&
      signal.split("\n").some(line => line.trim() === `string "${desktopPairing.desktop}"`));
  });
  const desktop = start(app, ["--no-sandbox", "--remote-debugging-address=127.0.0.1", "--remote-debugging-port=14637"]);
  await eventually("The installed desktop process did not own the observer", 85, () => {
    const record = run("ss", ["-H", "-ltnp", "sport = :14637"]);
    return record.includes("127.0.0.1:14637") && record.includes(`pid=${desktop.pid},`);
  });
  renderer = await chromium.connectOverCDP("http://127.0.0.1:14637", { timeout: 10_000 });
  const page = await eventually("The desktop renderer did not start", 65,
    () => renderer.contexts().flatMap(context => context.pages()).find(page => page.url().startsWith("t3code://app/")));
  await page.waitForFunction(() => document.body?.innerText?.trim(), undefined, { timeout: 25_000 });
  const skip = page.getByRole("button", { name: "Start without an agent", exact: true });
  if (await skip.waitFor({ timeout: 6_000 }).then(() => true, () => false)) {
    await skip.click();
    await page.waitForFunction(() => !location.hash.includes("/welcome"), undefined, { timeout: 15_000 });
  }
  const handler = run("xdg-mime", ["query", "default", "x-scheme-handler/t3code"]);
  assert.equal(handler, "com.t3tools.T3Code.desktop");
  const ownedWindow = () => {
    const id = run("xdotool", ["getactivewindow"]);
    return run("xprop", ["-id", id, "_NET_WM_PID"]).includes(`_NET_WM_PID(CARDINAL) = ${desktop.pid}`) ? id : null;
  };
  const originalWindow = await eventually("The installed app did not own its visible window", 25, ownedWindow);
  start("xdg-open", [desktopLink]);
  await eventually("Stock GIO did not record the exact CLI-issued native link", 30, () => exactArrival);
  const question = `Add the backend at ${desktopPairing.origin}?`;
  await page.getByText(question, { exact: true }).waitFor({ timeout: 22_000 });
  assert.equal(await eventually("The original app did not own the foreground pairing review", 20, ownedWindow), originalWindow);
  assert.deepEqual(grant("desktop-review"), { consumed: false, revoked: false });
  await page.screenshot({ path: join(evidence, "desktop-review.png") });
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByText(question, { exact: true }).waitFor({ state: "hidden", timeout: 5_000 });
  assert.deepEqual(grant("desktop-review"), { consumed: false, revoked: false });
  proof.desktop = { handler, sdkMatchedIssuer: true, exactIssuerLinkArrived: true, appPid: desktop.pid, window: originalWindow,
    confirmationText: question, canceled: true, grantConsumed: false, screenshot: "desktop-review.png" };
  await writeFile(join(evidence, "proof.json"), JSON.stringify(proof, null, 2) + "\n");

  const browserPairing = issuePairing("browser-direct");
  const browserLink = getAgentLink("t3-code", "web", { action: "server-pair", target: browserPairing.desktop });
  assert.ok(browserLink === browserPairing.browser, "The SDK browser link differed from the official CLI output");
  assert.deepEqual(grant("browser-direct"), { consumed: false, revoked: false });
  webBrowser = await chromium.launch({ headless: true });
  const browserPage = await webBrowser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  // Navigation errors can include the private fragment, so keep the exception payload out of the artifact.
  try {
    await browserPage.goto(browserLink, { waitUntil: "domcontentloaded", timeout: 20_000 });
  } catch {
    throw new Error("The browser did not load the private fixture pairing link");
  }
  await eventually("T3 did not redeem the browser pairing token on navigation", 55, () => grant("browser-direct").consumed);
  await browserPage.waitForFunction(() => !location.hash && location.pathname === "/", undefined,
    { timeout: 20_000 }).catch(() => { throw new Error("T3 did not leave the token-bearing route after pairing"); });
  await browserPage.waitForFunction(() => document.body?.innerText?.trim().length > 30, undefined,
    { timeout: 20_000 }).catch(() => { throw new Error("T3 did not render its paired browser viewport"); });
  assert.deepEqual(grant("desktop-review"), { consumed: false, revoked: false });
  await browserPage.screenshot({ path: join(evidence, "browser-paired.png") });
  proof.browser = { profile: "fresh Chromium, 390×844, touch emulation", directOrigin: browserPairing.origin,
    sdkMatchedIssuer: true, exactIssuerLinkNavigated: true, grantRedeemedOnOpen: true, sameOriginRootAfterAuthentication: true,
    fragmentRemoved: true, screenshot: "browser-paired.png" };
  proof.passed = true;
} catch (error) {
  proof.errorStage = error.message.includes("token") ? "credential flow" : error.message.split("\n")[0].slice(0, 220);
  throw new Error(proof.errorStage);
} finally {
  await writeFile(join(evidence, "proof.json"), JSON.stringify(proof, null, 2) + "\n");
  if (renderer) await renderer.close().catch(() => {});
  if (webBrowser) await webBrowser.close().catch(() => {});
  for (const process of processes.reverse()) process.kill("SIGTERM");
}
