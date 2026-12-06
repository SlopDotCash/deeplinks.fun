import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = join(process.argv[2], 'package');
const { getAgentLink } = await import(pathToFileURL(join(root, 'dist', 'index.js')));
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
const marker = 'Synthetic prompt + & sample %2F\nExact draft review';
const uri = getAgentLink('grok-build', 'desktop', { prompt: marker });
assert.equal(version, '0.1.82');
assert.equal(uri, getAgentLink('cursor', 'desktop', { prompt: marker }));
assert.equal(uri, 'cursor://anysphere.cursor-deeplink/prompt?text=' + encodeURIComponent(encodeURIComponent(marker)));
console.log(JSON.stringify({ library: 'agent-deeplinks@' + version, uri, marker }));
