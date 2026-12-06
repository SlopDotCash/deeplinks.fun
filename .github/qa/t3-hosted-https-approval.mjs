import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { request as upstreamRequest } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import { connect } from "node:net";
import { createRequire } from "node:module";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as wait } from "node:timers/promises";
import { getAgentLink } from "../../dist/index.js";

const scratch = process.argv[2];
const evidence = join(scratch, "evidence");
const cli = join(scratch, "cli/t3");
const backend = join(scratch, "backend");
const dbPath = join(backend, "userdata/statev2.sqlite");
const load = createRequire(join(scratch, "package.json"));
const { chromium } = load("playwright-core");
const hosted = "https://app.t3.codes";
const fixtureHost = "t3-pairing.qa.test";
const fixtureOrigin = `https://${fixtureHost}:9443`;
const label = "hosted-https-review";
const proof = { vendorRelease: "0.1.14", backendOrigin: fixtureOrigin, hostedClient: hosted,
  publisherGrantUsed: true, realUserDataUsed: false, allBackendPortsBoundToLoopback: true,
  caStoredOnlyInDisposableBrowserHome: true, browserTlsErrorsIgnored: false,
  requestPaths: [], backendRequestFailures: [], webSockets: [], proxyUpgrades: [] };
let credential;
let browser;
let page;
let stage = "Start the official local CLI and HTTPS proxy";
let clicked = false;
let leaked = false;

const serverProcess = spawn(cli, ["serve", "--host", "127.0.0.1", "--port", "43981", "--no-browser", "--base-dir", backend],
  { env: { ...process.env, T3CODE_DEV_ALLOWED_ORIGINS: hosted }, stdio: "ignore" });
serverProcess.on("error", () => {});

function issuedBrowserLink() {
  const result = spawnSync(cli, ["pair", "--base-dir", backend, "--label", label, "--ttl", "2 minutes"],
    { encoding: "utf8", timeout: 15_000, stdio: ["ignore", "pipe", "ignore"] });
  if (result.status !== 0) return null;
  const browserUrl = /^Pairing URL: (\S+)$/mu.exec(result.stdout)?.[1];
  if (!browserUrl) return null;
  const link = new URL(browserUrl);
  const token = new URLSearchParams(link.hash.slice(1)).get("token");
  if (!token || link.origin !== "http://127.0.0.1:43981" || link.pathname !== "/pair") return null;
  credential = token;
  return new URL(`/pair${link.hash}`, fixtureOrigin).href;
}

function grantConsumed() {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const row = db.prepare("SELECT consumed_at IS NOT NULL AS consumed, revoked_at IS NOT NULL AS revoked FROM auth_pairing_links WHERE label = ?").get(label);
    if (!row || row.revoked !== 0) throw new Error("Fixture grant was missing or revoked");
    return row.consumed === 1;
  } finally { db.close(); }
}

const https = createHttpsServer({ key: await readFile(join(scratch,"leaf.key")), cert: await readFile(join(scratch,"leaf.pem")) }, (request, response) => {
  const path = safePath(new URL(request.url, fixtureOrigin));
  const event = { method: request.method, path, happenedAfterConfirmation: clicked };
  proof.requestPaths.push(event);
  const headers = { ...request.headers, "x-forwarded-proto": "https" };
  const upstream = upstreamRequest({ hostname: "127.0.0.1", port: 43981, method: request.method, path: request.url, headers }, result => {
    event.status = result.statusCode;
    response.writeHead(result.statusCode, result.headers);
    result.pipe(response);
  });
  upstream.on("error", () => response.writeHead(502).end());
  request.pipe(upstream);
});
https.on("upgrade", (request, client, head) => {
  const event = { path: safePath(new URL(request.url, fixtureOrigin)), afterConfirmation: clicked };
  proof.proxyUpgrades.push(event);
  const upstream = connect(43981,"127.0.0.1");
  upstream.on("connect", () => {
    const lines = [...Array(request.rawHeaders.length / 2)].map((_, i) => `${request.rawHeaders[2*i]}: ${request.rawHeaders[2*i+1]}`);
    lines.push("X-Forwarded-Proto: https");
    upstream.write(`${request.method} ${request.url} HTTP/${request.httpVersion}\r\n${lines.join("\r\n")}\r\n\r\n`);
    upstream.write(head);
    upstream.once("data", chunk => { event.upstreamStatus = /^HTTP\/1\.[01] (\d{3})/u.exec(chunk.toString())?.[1] ?? "unread"; });
    client.pipe(upstream).pipe(client);
  });
  upstream.on("error", error => { event.tunnelError = error.code; client.destroy(); });
  client.on("error", () => upstream.destroy());
});
await new Promise((resolve, reject) => https.once("error", reject).listen(9443,"127.0.0.1",resolve));

function safePath(url) {
  return credential ? url.pathname.replaceAll(credential, "[redacted]").replaceAll(encodeURIComponent(credential), "[redacted]") : url.pathname;
}

try {
  let fixtureUrl;
  for (let retries = 0; retries < 55; retries++) {
    try {
      const health = await fetch("http://127.0.0.1:43981/.well-known/t3/environment", { signal: AbortSignal.timeout(1500) });
      if (health.ok) {
        fixtureUrl = issuedBrowserLink();
        if (fixtureUrl) break;
      }
    } catch {}
    await wait(500);
  }
  assert.ok(fixtureUrl && credential, "The stock CLI did not issue a fixture grant");
  assert.equal(grantConsumed(),false);
  const link = getAgentLink("t3-code", "web", { action: "hosted-server-pair", target: fixtureUrl });
  assert.ok(link && new URL(link).searchParams.get("host") === fixtureOrigin, "The SDK did not target the exact HTTPS fixture");
  stage = "Launch Chromium with isolated browser trust and loopback permission";
  browser = await chromium.launch({ headless: true,
    args: [`--host-resolver-rules=MAP ${fixtureHost} 127.0.0.1`],
  });
  proof.browserVersion = browser.version();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "en-US" });
  await context.grantPermissions(["local-network-access"], { origin: hosted });
  proof.approvedLoopbackPermissionForOrigin = hosted;
  page = await context.newPage();
  page.on("requestfailed", request => {
    const url = new URL(request.url());
    if (url.origin === fixtureOrigin) proof.backendRequestFailures.push({method:request.method(),path:safePath(url),reason:request.failure()?.errorText});
  });
  page.on("websocket", socket => {
    const url = new URL(socket.url());
    const diagnostic = { origin: url.origin, path: safePath(url), framesSent: 0, framesReceived: 0, afterConfirmation: clicked };
    proof.webSockets.push(diagnostic);
    socket.on("framesent", () => diagnostic.framesSent++);
    socket.on("framereceived", () => diagnostic.framesReceived++);
    socket.on("socketerror", error => { diagnostic.error = /(?:net::\w+|Unexpected response code: \d{3})/u.exec(error)?.[0] ?? "WebSocket connection error"; });
  });
  await context.route("**/*", route => {
    const req = route.request();
    const target = new URL(req.url());
    if ((req.url().includes(credential) || req.postData()?.includes(credential)) && target.origin !== fixtureOrigin) {
      leaked = true;
      return route.abort();
    }
    return route.continue();
  });
  stage = "Open the candidate hosted link and inspect the confirmation";
  await page.goto(link, { waitUntil: "domcontentloaded", timeout: 22_000 });
  await page.getByRole("heading", { name: "Add this backend?", exact: true }).waitFor({ timeout: 22_000 });
  assert.equal(await page.getByText(fixtureOrigin, { exact: true }).isVisible(), true);
  assert.equal(proof.requestPaths.length, 0);
  assert.equal(grantConsumed(),false);
  proof.visibleReview = "Add this backend?";
  proof.grantUnconsumedBeforeApproval = true;
  await page.screenshot({ path: join(evidence, "review.png") });
  stage = "Approve the real HTTPS fixture and verify token redemption";
  clicked = true;
  await page.getByRole("button", { name: "Add backend", exact: true }).click();
  for (let attempt = 0; attempt < 22 && !grantConsumed(); attempt++) await wait(500);
  assert.equal(grantConsumed(),true);
  proof.grantConsumedAfterApproval = true;
  stage = "Wait for the authenticated workspace after grant redemption";
  const start = page.getByRole("button", { name: "Start without a project", exact: true });
  const openApp = page.getByRole("button", { name: "Open app", exact: true });
  await Promise.any([start.waitFor({ timeout: 22_000 }), openApp.waitFor({ timeout: 22_000 })]);
  if (await openApp.isVisible()) await openApp.click();
  await start.waitFor({ timeout: 15_000 });
  assert.equal(await page.getByRole("button", { name: "Add project", exact: true }).isVisible(), true);
  assert.equal(await page.getByText("What should we work on?", { exact: true }).isVisible(), true);
  assert.equal(page.url(), `${hosted}/`);
  assert.equal(grantConsumed(),true);
  assert.equal(leaked,false);
  proof.visibleAfterApproval = "What should we work on?";
  proof.workspaceUrl = page.url();
  proof.grantConsumedAfterApproval = true;
  proof.fragmentCleared = true;
  proof.externalCredentialTransmission = false;
  await page.screenshot({ path: join(evidence, "paired-workspace.png") });
  stage = "Read the connected HTTPS route from Settings after full navigation";
  await page.goto(`${hosted}/settings/connections`, { waitUntil: "domcontentloaded", timeout: 22_000 });
  const routes = page.getByRole("button", { name: "Routes", exact: true });
  await routes.waitFor({ timeout: 22_000 });
  if (await routes.getAttribute("aria-expanded") === "false") await routes.click();
  const usedRoute = page.getByRole("listitem").filter({ hasText: fixtureOrigin }).filter({ has: page.getByText("In use", { exact: true }) });
  await usedRoute.waitFor({ timeout: 22_000 });
  assert.ok(proof.proxyUpgrades.some(event => event.afterConfirmation && event.upstreamStatus === "101"));
  assert.ok(proof.webSockets.some(event => event.origin === fixtureOrigin.replace("https:", "wss:") && event.framesSent > 0 && event.framesReceived > 0));
  assert.ok(proof.requestPaths.every(event => event.happenedAfterConfirmation));
  assert.ok(proof.requestPaths.some(event => event.path === "/api/auth/session" && event.status === 200));
  proof.settings = { url: page.url(), backendOrigin: fixtureOrigin, indicatedInUse: true, retainedAfterFullNavigation: true };
  // Crop to the fixture route, omitting workspace metadata and controls elsewhere in Settings.
  await usedRoute.screenshot({ path: join(evidence, "route-in-use.png") });
  proof.passed = true;
} catch {
  // Browser errors can embed a navigation URL. Keep the failure report free of credentials.
  proof.failureStage = stage;
  proof.externalCredentialTransmission = leaked;
  if (page && credential) {
    const body = await page.locator("body").innerText({timeout: 2000}).catch(() => "");
    if (body && !body.includes(credential) && !body.includes(encodeURIComponent(credential))) {
      proof.visiblePairingState = ["Backend paired", "Pairing failed", "Pairing backend", "Add this backend?"].find(state => body.includes(state)) ?? "unknown";
      await page.screenshot({path:join(evidence,"approval-boundary.png"),timeout:5000}).catch(() => {});
    }
  }
  throw new Error(stage);
} finally {
  await writeFile(join(evidence, "positive-approval.json"), JSON.stringify(proof,null,2)+"\n");
  if (browser) await browser.close().catch(() => {});
  https.close();
  serverProcess.kill("SIGTERM");
}
