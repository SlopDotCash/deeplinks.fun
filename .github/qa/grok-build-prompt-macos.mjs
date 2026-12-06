import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const [, , scratch, appPath, bundleID, executable, scenario] = process.argv;
assert.ok(['warm', 'cold'].includes(scenario));
const app = realpathSync(appPath);
const observer = join(scratch, 'observe');
const evidence = join(scratch, 'evidence');
const library = join(scratch, 'sdk', 'package');
const { getAgentLink } = await import(pathToFileURL(join(library, 'dist', 'index.js')));
const sdkVersion = JSON.parse(readFileSync(join(library, 'package.json'), 'utf8')).version;
assert.equal(sdkVersion, '0.1.81');
const marker = 'Synthetic prompt + & sample %2F\nExact draft review';
const uri = getAgentLink('grok-build', 'desktop', { prompt: marker });
assert.equal(uri, getAgentLink('cursor', 'desktop', { prompt: marker }));
assert.equal(uri, 'cursor://anysphere.cursor-deeplink/prompt?text=' + encodeURIComponent(encodeURIComponent(marker)));
const proof = { sdkVersion, app, bundleID, scenario, marker, uri, signedIn: false, reviewChoiceClicked: false, promptSubmitted: false, observations: [] };

function checked(command, args, timeout = 10000) {
  const result = spawnSync(command, args, { encoding: 'utf8', timeout });
  assert.equal(result.status, 0, command + ' failed: ' + String(result.stderr || result.error));
  return result.stdout.trim();
}
function state() {
  return JSON.parse(checked(observer, ['state', bundleID]));
}
function signIn(text) {
  return /log\s*in/i.test(text) && /sign\s*up/i.test(text);
}
function review(text, promptText) {
  const exactMarkerLines = promptText === marker;
  return { titleVisible: /Create\s+chat\s+with\s+prompt/i.test(text), exactMarkerLines,
    cancelVisible: /\bCancel\b/i.test(text), createChatVisible: /\bCreate\s+Chat\b/i.test(text) };
}
function inspect(label) {
  const snapshot = state();
  const owner = snapshot.frontmost;
  if (owner.path !== app || owner.bundleId !== bundleID) return { owner };
  const window = snapshot.frontmostOwnedVisibleWindows[0];
  if (!window) return { owner };
  const screen = join(evidence, label + '.png');
  checked('/usr/sbin/screencapture', ['-x', '-l', String(window.id), screen]);
  const verified = state();
  assert.equal(verified.frontmost.pid, owner.pid, 'Frontmost app changed during native capture');
  assert.ok(verified.frontmostOwnedVisibleWindows.some(item => item.id === window.id), 'Captured native window closed');
  const text = checked(observer, ['ocr', screen], 14000);
  const promptText = /Create\s+chat\s+with\s+prompt/i.test(text) ? checked(observer, ['ocr-prompt', screen], 14000) : '';
  return { owner, window, text, promptText, signInVisible: signIn(text), review: review(text, promptText) };
}
async function collect(label, timeout, predicate) {
  const until = Date.now() + timeout;
  let result;
  do {
    try { result = inspect(label); }
    catch (error) { result = { error: error.message }; }
    proof.observations.push({ stage: label, observation: result });
    if (predicate(result)) return result;
    await delay(1100);
  } while (Date.now() < until);
  return result;
}

let warmApp;
try {
  proof.stockResolver = checked(observer, ['resolve', uri]);
  assert.equal(proof.stockResolver, app, 'Default LaunchServices assigned the URI to the wrong app');
  proof.before = state();
  assert.deepEqual(proof.before.cursor, []);
  if (scenario === 'warm') {
    warmApp = spawn(join(app, 'Contents', 'MacOS', executable),
      ['--classic', '--skip-welcome', '--disable-updates', '--disable-telemetry'], { stdio: 'ignore' });
    assert.ok(warmApp.pid, 'Could not start the signed classic editor');
    proof.classicProcessPid = warmApp.pid;
    proof.baseline = await collect('baseline', 45000, sample => sample.signInVisible && !sample.review?.titleVisible);
    assert.ok(proof.baseline?.signInVisible, 'The warm signed-out classic window did not settle');
    assert.equal(proof.baseline.owner.pid, warmApp.pid);
    assert.equal(proof.baseline.review.titleVisible, false);
  }
  const dispatch = spawnSync('/usr/bin/open', [uri], { encoding: 'utf8', timeout: 10000 });
  proof.stockDispatch = { command: '/usr/bin/open', arguments: [uri], exitCode: dispatch.status, diagnostic: dispatch.stderr?.trim() };
  assert.equal(dispatch.status, 0);
  const fullReview = sample => sample.review?.titleVisible && sample.review.exactMarkerLines &&
    sample.review.cancelVisible && sample.review.createChatVisible;
  proof.destination = await collect('destination', 36000, fullReview);
  if (scenario === 'warm') {
    assert.ok(fullReview(proof.destination), 'The exact review did not become visible in the owned warm window');
    assert.equal(proof.destination.owner.pid, proof.baseline.owner.pid);
    assert.equal(proof.destination.window.id, proof.baseline.window.id);
  } else {
    assert.ok(fullReview(proof.destination) || proof.destination?.signInVisible, 'No cold review or sign-in checkpoint became visible');
    assert.equal(proof.destination.owner.path, app);
  }
  proof.stateAfter = state();
  proof.reviewVisible = fullReview(proof.destination);
  proof.visibleBoundary = proof.reviewVisible ? 'exact native review' : 'native sign-in';
} catch (error) {
  proof.error = error.stack;
  process.exitCode = 1;
} finally {
  writeFileSync(join(evidence, 'proof.json'), JSON.stringify(proof, null, 2) + '\n');
  console.log(JSON.stringify({ scenario, reviewVisible: proof.reviewVisible, boundary: proof.visibleBoundary, error: proof.error }));
  warmApp?.kill('SIGTERM');
}
