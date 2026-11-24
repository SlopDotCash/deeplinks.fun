import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { getAgentLink } from "agent-deeplinks";

const evidence = process.argv[2];
const lock = JSON.parse(readFileSync(new URL("./package-lock.json", import.meta.url), "utf8"));
const release = lock.packages["node_modules/agent-deeplinks"];
assert.equal(release.version, "0.1.27");
const links = {
  claude: getAgentLink("claude", "android"),
  chatgpt: getAgentLink("chatgpt", "android"),
};
const claude = new URL(links.claude);
assert.equal(claude.origin, "https://play.google.com");
assert.equal(claude.pathname, "/store/apps/details");
assert.equal(claude.searchParams.get("id"), "com.anthropic.claude");
assert.equal(new URL(links.chatgpt).origin, "https://chatgpt.com");
for (const [name, link] of Object.entries(links)) writeFileSync(join(evidence, name + ".url"), link + "\n");
writeFileSync(join(evidence, "package.json"), JSON.stringify({ version: release.version, integrity: release.integrity, links }, null, 2) + "\n");
