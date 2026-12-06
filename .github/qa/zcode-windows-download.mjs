import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

const scratch = process.argv[2];
const base = "https://cdn-zcode.z.ai/zcode/electron/releases/4.1.2/windows-x64/";
const installer = "ZCode-4.1.2-win-x64.exe";
const expected = "Ex4biyO+U9WYwkbRhJu8l/d0Hl6cXn/WtHbzEj/2vG4nuoT9+7V6qIua02OMaBWfNMPw+1RYadpCDHvrOyeDmA==";

async function fetchReleaseFile(filename, limit, timeout) {
  const url = new URL(filename, base);
  const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(timeout) });
  assert.equal(response.status, 200, "The exact first-party release file was unavailable");
  const hash = createHash("sha512");
  let size = 0;
  const counter = new Transform({
    transform(chunk, encoding, done) {
      size += chunk.length;
      if (size > limit) return done(new Error("The release file exceeded its verified size limit"));
      hash.update(chunk);
      return done(null, chunk);
    },
  });
  await pipeline(Readable.fromWeb(response.body), counter, createWriteStream(join(scratch, filename), { flags: "wx" }));
  return { size, digest: hash.digest("base64") };
}

await fetchReleaseFile("latest.yml", 30_000, 30_000);
const manifest = await readFile(join(scratch, "latest.yml"), "utf8");
assert.match(manifest, /^version: 4\.1\.2\s*$/m);
assert.match(manifest, /^\s*- url: ZCode-4\.1\.2-win-x64\.exe\s*$/m);
assert.ok(manifest.includes(expected));
const download = await fetchReleaseFile(installer, 238_663_304, 125_000);
assert.equal(download.size, 238_663_304);
assert.equal(download.digest, expected);
