import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { execFileSync } from 'node:child_process';

const [command, first, second] = process.argv.slice(2);
const emit = value => console.log(JSON.stringify(value).replace(/[^\x00-\x7F]/g, char => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`));

if (command === 'state') {
  const file = join(first, 'projects.json');
  const canonical = value => {
    try { return realpathSync.native(value).normalize('NFC'); } catch { return null; }
  };
  const expected = canonical(second);
  const projects = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).projects ?? {} : {};
  const entries = Object.values(projects);
  const target = entries.find(project => expected && canonical(project.root) === expected);
  const trustScope = join(first, 'workspace-trust');
  const trust = existsSync(trustScope) ? readdirSync(trustScope, { withFileTypes: true }).flatMap(entry => {
    if (!entry.isFile()) return [];
    try {
      const row = JSON.parse(readFileSync(join(trustScope, entry.name), 'utf8'));
      return typeof row.root === 'string' && typeof row.trustedAt === 'number' ? [row] : [];
    } catch { return []; }
  }) : [];
  emit({ projectsCount: entries.length, matchingRoot: target?.root ?? null, matchingName: target?.name ?? null, trustCount: trust.length, trustedRoot: trust.find(row => canonical(row.root) === expected)?.root ?? null });
} else if (command === 'ocr') {
  const prefix = join(process.env.RUNNER_TEMP, 'kimi-code-ocr');
  const require = createRequire(join(prefix, 'package.json'));
  const { createWorker, PSM } = require('tesseract.js');
  const language = join(dirname(require.resolve('@tesseract.js-data/eng/package.json')), '4.0.0_best_int');
  const image = join(prefix, 'screen-ocr.png');
  execFileSync(process.platform === 'win32' ? 'magick.exe' : 'magick', [first, '-resize', '150%', '-colorspace', 'gray', image], { timeout: 7000 });
  const worker = await createWorker('eng', 1, { langPath: language, cacheMethod: 'none' });
  try {
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT });
    const { data } = await worker.recognize(image, {}, { blocks: true });
    const lines = (data.blocks ?? []).flatMap(block => block.paragraphs.flatMap(paragraph => paragraph.lines));
    const locate = label => {
      for (const line of lines) {
        const words = line.words;
        const parts = label.split(' ');
        const at = words.findIndex((word, i) => word.text === parts[0] && parts.every((part, j) => words[i + j]?.text === part));
        if (at < 0) continue;
        const start = words[at].bbox;
        const end = words[at + parts.length - 1].bbox;
        return { x: Math.round((start.x0 + end.x1) / 3), y: Math.round((start.y0 + start.y1) / 3) };
      }
      return null;
    };
    emit({ text: data.text.trim(), trust: locate('Trust project'), skip: locate('Skip') });
  } finally { await worker.terminate(); }
} else throw Error('Expected ocr or state');
