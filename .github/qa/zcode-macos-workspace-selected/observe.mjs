import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

const root = realpathSync(process.argv[2]);
const output = join(root, 'evidence');
const fixture = realpathSync(readFileSync(join(root, 'fixture.txt'), 'utf8').trim());
const uri = readFileSync(join(output, 'url.txt'), 'utf8').trim();
const app = join(root, 'apps/ZCode.app');
const runner = join(root, 'observe');
const run = (path, argv, timeout = 14000) => execFileSync(path, argv, {encoding: 'utf8', timeout}).trim();
const bin = join(app, 'Contents/MacOS', run('/usr/bin/plutil', ['-extract', 'CFBundleExecutable', 'raw', join(app, 'Contents/Info.plist')]));
const profiles = {
  HOME: 'home',
  ZCODE_HOME: 'zcode-home',
  ZCODE_DATA_BASE_DIR: 'zcode-data',
  ZCODE_DESKTOP_HOME_DIR: 'desktop-home',
  ZCODE_DESKTOP_USER_DATA_DIR: 'desktop-user',
  ZCODE_DESKTOP_SESSION_DATA_DIR: 'desktop-session',
};
const appEnv = Object.entries(profiles).flatMap(([key, directory]) => ['--env', key + '=' + join(root, directory)]);
for (const key of ['ZAI_API_KEY', 'ZHIPUAI_API_KEY', 'ANTHROPIC_API_KEY', 'OPENAI_API_KEY']) appEnv.push('--env', key + '=');
const owned = () => run('/bin/ps', ['-axww', '-o', 'pid=,command=']).split('\n').flatMap(line => {
  const fields = line.match(/^\s*(\d+)\s+(.+)$/u);
  return fields && (fields[2] === bin || fields[2].startsWith(bin + ' ')) ? [Number(fields[1])] : [];
});

assert.equal(new URL(uri).searchParams.get('path'), fixture);
assert.equal(realpathSync(run(runner, ['resolve', uri])), app);
assert.deepEqual(owned(), []);
assert.deepEqual(readdirSync(fixture), ['qa-local-only.txt']);
const proof = { uri, target: fixture, app, captures: {}, activated: [], accountUsed: false, promptSubmitted: false };
function publish() {
  const proofText = JSON.stringify(proof, null, 2) + '\n';
  writeFileSync(join(output, 'proof.json'), proofText);
  console.log(proofText);
}

async function observe(name, recognize) {
  const screenshot = join(output, name + '.png');
  let recognitionTimeouts = 0;
  for (let attempt = 0; attempt < 16; attempt++) {
    await wait(attempt === 0 ? 6500 : 1500);
    run('/usr/sbin/screencapture', ['-x', screenshot]);
    let text;
    try { text = run(runner, ['recognize', screenshot], 35000).normalize('NFC'); }
    catch (error) {
      if (error.code !== 'ETIMEDOUT' || ++recognitionTimeouts >= 2) throw error;
      continue;
    }
    writeFileSync(join(output, name + '-ocr.txt'), text + '\n');
    if (recognize(text)) {
      proof.captures[name] = true;
      return screenshot;
    }
  }
  proof.captures[name] = false;
  throw new Error('The recorded screen did not show ' + name);
}

function click(label, screenshot) {
  try {
    run(runner, ['click', screenshot, label, String(proof.ownerPid)]);
    proof.activated.push(label);
  } catch (error) {
    proof.inputNote = error.stdout?.trim() ?? error.message;
    throw error;
  }
}
try {
  run('/usr/bin/open', [...appEnv, uri]);
  const review = await observe('review', text => text.includes('Open this folder in ZCode?') &&
    text.includes('Open folder') && text.includes('Cancel') && text.split('\n').includes(fixture.normalize('NFC')));
  const [pid] = owned();
  assert.ok(pid, 'The app with the verified path must own a running process');
  proof.ownerPid = pid;
  click('Open folder', review);
  const signIn = await observe('sign-in', text => /Login with Browser/iu.test(text) && /Use API key/iu.test(text));
  click('Use API key', signIn);
  const skip = await observe('api-key-skip', text => /API key/iu.test(text) && /^(?:Skip)$/imu.test(text));
  click('Skip', skip);
  await observe('selected-workspace', text => text.includes(basename(fixture).normalize('NFC')) && !/Login with Browser/iu.test(text));
  assert.deepEqual(readdirSync(fixture), ['qa-local-only.txt']);
} finally {
  publish();
  for (const pid of owned()) {
    try { process.kill(pid, 'SIGTERM'); }
    catch (error) { if (error.code !== 'ESRCH') throw error; }
  }
}
