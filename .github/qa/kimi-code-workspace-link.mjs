import assert from "node:assert/strict";
import { getAgentLink } from "../../dist/index.js";

const directory = process.argv[2];
const url = getAgentLink("kimi-code", "desktop", { directory });
const parsed = new URL(url);
assert.equal(parsed.searchParams.get("root"), directory);
assert.equal(parsed.searchParams.get("new"), "1");
console.log(url);
