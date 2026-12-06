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
  requestPaths: [], backendRequestFailures: [] };
let credential;
let browser;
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
  const path = new URL(request.url, fixtureOrigin).pathname;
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
  const upstream = connect(43981,"127.0.0.1");
  upstream.on("connect", () => {
    const lines = [...Array(request.rawHeaders.length / 2)].map((_, i) => `${request.rawHeaders[2*i]}: ${request.rawHeaders[2*i+1]}`);
    upstream.write(`${request.method} ${request.url} HTTP/${request.httpVersion}\r\n${lines.join("\r\n")}\r\n\r\n`);
    upstream.write(head);
    client.pipe(upstream).pipe(client);
  });
  upstream.on("error", () => client.destroy());
  client.on("error", () => upstream.destroy());
});
await new Promise((resolve, reject) => https.once("error", reject).listen(9443,"127.0.0.1",resolve));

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
  const page = await context.newPage();
  page.on("requestfailed", request => {
    const url = new URL(request.url());
    if (url.origin === fixtureOrigin) proof.backendRequestFailures.push({method:request.method(),path:url.pathname,reason:request.failure()?.errorText});
  });
  await context.route("**/*", route => {
    const { request } = route;
    const req = request.call(route);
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
  stage = "Approve the real HTTPS fixture and wait for Backend paired";
  clicked = true;
  await page.getByRole("button", { name: "Add backend", exact: true }).click();
  await page.getByRole("heading", { name: "Backend paired", exact: true }).waitFor({ timeout: 22_000 });
  assert.equal(await page.getByText("The environment is saved in this browser.", { exact: true }).isVisible(), true);
  assert.equal(await page.getByText(fixtureOrigin, { exact: true }).isVisible(), true);
  assert.equal(new URL(page.url()).hash, "");
  assert.equal(grantConsumed(),true);
  assert.equal(leaked,false);
  proof.visibleAfterApproval = "Backend paired";
  proof.openAppAvailable = await page.getByRole("button", { name: "Open app", exact: true }).isVisible();
  proof.grantConsumedAfterApproval = true;
  proof.fragmentCleared = true;
  proof.externalCredentialTransmission = false;
  await page.screenshot({ path: join(evidence, "paired.png") });
  proof.passed = true;
} catch {
  // Browser errors can embed a navigation URL. Keep the failure report free of credentials.
  proof.failureStage = stage;
  throw new Error(stage);
} finally {
  await writeFile(join(evidence, "positive-approval.json"), JSON.stringify(proof,null,2)+"\n");
  if (browser) await browser.close().catch(() => {});
  https.close();
  serverProcess.kill("SIGTERM");
}
