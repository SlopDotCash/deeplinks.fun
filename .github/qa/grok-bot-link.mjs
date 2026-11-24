import assert from "node:assert/strict";
import { getAgentLink } from "../../dist/index.js";

export const prompt = "Agent Deeplinks Grok Bot native check + & café ☃";
export const url = getAgentLink("grok-bot", "desktop", { prompt });
assert.equal(new URL(url).searchParams.get("text"), prompt);
if (process.argv[2] === "print") console.log(url);
