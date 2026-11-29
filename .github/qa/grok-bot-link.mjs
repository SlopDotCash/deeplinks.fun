import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const { getAgentLink } = await import(pathToFileURL(process.env.GROK_BOT_QA_SDK_ENTRY));
const url = getAgentLink("grok-bot", "desktop", { action: "settings", target: "appearance" });
assert.equal(url, "grokbot://app/v1/settings?id=appearance");
console.log(url);
