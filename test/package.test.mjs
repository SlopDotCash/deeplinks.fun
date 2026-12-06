import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { agents, getAgentActions, getAgentIcon, getAgentLink, getAgentRoute, getHermesSkillLink, getOpenCodeAndroidPairingLink, platforms } from "../dist/index.js";

import { AgentLink } from "../dist/react.js";

const special = "Keep A&B + café/🎉?\nNew line.";

test("opens Claude Duet’s browser, iOS handoff, public waitlist, and official stores", () => {
  const agent = "claude-duet";
  const waitlist = "https://claude.com/product/claude-duet#waitlist";
  const standaloneRoutes = {
    web: "https://claude.ai/duet#no_universal_links",
    ios: "https://claude.ai/duet",
    android: "https://claude.ai/duet",
  };
  const stores = {
    ios: "https://apps.apple.com/us/app/claude-duet-by-anthropic/id6803276000",
    android: "https://play.google.com/store/apps/details?id=com.anthropic.aibo",
  };
  assert.match(getAgentIcon(agent), /^data:image\/svg\+xml,/u);
  for (const [platform, href] of Object.entries(standaloneRoutes)) {
    assert.equal(getAgentLink(agent, platform), href);
    assert.equal(getAgentLink(agent, platform, { prompt: special }), null);
  }
  for (const platform of ["ios", "android"]) {
    assert.equal(getAgentRoute(agent, platform).behavior, "handoff");
    assert.equal(getAgentRoute(agent, platform).evidence, "source");
  }
  assert.equal(getAgentLink(agent, "desktop"), null);
  assert.equal(getAgentLink(agent, "web", { action: "install" }), null);
  for (const platform of ["web", "ios", "android"]) {
    const cases = [[{ action: "waitlist" }, waitlist]];
    if (standaloneRoutes[platform]) cases.push([{}, standaloneRoutes[platform]]);
    if (stores[platform]) cases.push([{ action: "install" }, stores[platform]]);
    for (const [options, href] of cases) {
      assert.equal(getAgentLink(agent, platform, options), href);
      assert.equal(getAgentLink(agent, platform, { ...options, target: "other" }), null);
      for (const iconOnly of [false, true]) {
        const markup = renderToStaticMarkup(createElement(AgentLink, { agent, platform, options, iconOnly }));
        assert.ok(markup.includes(`href="${href}"`));
        assert.match(markup, /<img /u);
      }
    }
  }
});

test("opens the blank mobile T3 Code environment setup form", () => {
  const options = { action: "add-environment" };
  const href = "t3code://settings/environment-new";
  for (const platform of ["ios", "android"]) {
    assert.equal(getAgentLink("t3-code", platform, options), href);
    assert.equal(getAgentLink("t3-code", platform, { ...options, target: "https://example.com/pair#token=value" }), null);
    assert.equal(getAgentLink("t3-code", platform, { ...options, prompt: special }), null);
    assert.deepEqual(getAgentRoute("t3-code", platform, options.action).required, []);
    assert.match(renderToStaticMarkup(createElement(AgentLink, { agent: "t3-code", platform, options })),
      /href="t3code:\/\/settings\/environment-new"/u);
  }
  assert.equal(getAgentLink("t3-code", "web", options), null);
  assert.equal(getAgentLink("t3-code", "desktop", options), null);
});

test("keeps issued T3 pairing credentials in a browser fragment or native wrapper", () => {
  const direct = "http://127.0.0.1:43981/pair#token=fixture-token_%2B%26%25";
  const desktop = "t3code://pair?pairingUrl=http%3A%2F%2F127.0.0.1%3A43981%2Fpair%23token%3Dfixture-token_%252B%2526%2525";
  const options = { action: "server-pair" };
  for (const target of [direct, desktop, direct.replace("#token=", "?token=")]) {
    assert.equal(getAgentLink("t3-code", "web", { ...options, target }), direct);
    assert.equal(getAgentLink("t3-code", "desktop", { ...options, target }), desktop);
    assert.equal(getAgentLink("t3-code", "ios", { ...options, target }), null);
    assert.equal(getAgentLink("t3-code", "android", { ...options, target }), null);
  }
  assert.equal(getAgentRoute("t3-code", "desktop", options.action).behavior, "confirm");
  assert.equal(getAgentRoute("t3-code", "web", options.action).behavior, "launch");
  assert.equal(getAgentLink("t3-code", "web", { ...options, target: direct, prompt: "Draft" }), null);
  assert.equal(getAgentLink("t3-code", "web", { ...options, target: "https://[fd00::1]:1234/pair#token=local-fixture" }),
    "https://[fd00::1]:1234/pair#token=local-fixture");
  for (const target of [
    "https://t3.example.com/pair", "https://t3.example.com/pair#token=", "https://t3.example.com/a/../pair#token=x",
    "https://user:password@t3.example.com/pair#token=x", "https://t3.example.com:0/pair#token=x",
    "https://t3.example.com\\@unexpected.example/pair#token=x", "https://t3.example.com/pair#token=%00",
    "https://t3.example.com/pair#token=%A8", "https://t3.example.com/pair#token=%ZZ",
    "https://t3.example.com/pair#token=x&token=y", "https://t3.example.com/pair?token=a#token=b",
    "https://app.t3.codes/pair?host=https%3A%2F%2Ft3.example.com#token=x",
    desktop + "&pairingUrl=duplicate", desktop + "#extra", "t3code://pair/path?pairingUrl=" + encodeURIComponent(direct),
  ]) {
    assert.equal(getAgentLink("t3-code", "web", { ...options, target }), null);
    assert.equal(getAgentLink("t3-code", "desktop", { ...options, target }), null);
  }
});

test("opens ChatGPT Scheduled and existing shared task previews for web and mobile", () => {
  const origin = "https://chatgpt.com";
  const id = "00112233445566778899aabbccddeeff";
  for (const platform of ["web", "ios", "android"]) {
    const suffix = platform === "ios" ? "" : "?no_universal_links=1";
    assert.equal(getAgentLink("chatgpt", platform, { action: "scheduled-tasks" }), origin + "/scheduled" + suffix);
    for (const prefix of ["task", "shareauto"]) {
      const target = prefix + "_" + id;
      const expected = origin + "/s/" + target;
      for (const reference of [target, expected, expected + "?utm_source=chatgpt.com"]) {
        assert.equal(getAgentLink("chatgpt", platform, { action: "shared-task", target: reference }), expected + suffix);
      }
    }
    assert.equal(getAgentRoute("chatgpt", platform, "shared-task").behavior, platform === "ios" ? "handoff" : "launch");
    for (const target of [id, "task_", "TASK_" + id, "cx_" + id, "http://chatgpt.com/s/task_" + id,
      origin + "/codex/tasks/task_" + id, origin + "/s/task_" + id + "/child",
      "https://chatgpt.com.example.org/s/task_" + id, "https://user@chatgpt.com/s/task_" + id]) {
      assert.equal(getAgentLink("chatgpt", platform, { action: "shared-task", target }), null);
    }
    assert.equal(getAgentLink("chatgpt", platform, { action: "shared-task", target: "task_" + id, prompt: "draft" }), null);
  }
  assert.equal(getAgentLink("chatgpt", "desktop", { action: "scheduled-tasks" }), null);
  assert.equal(getAgentLink("chatgpt", "desktop", { action: "shared-task", target: "task_" + id }), null);
});

test("opens the Claude Scheduled list and exact saved tasks and projects", () => {
  const origin = "https://claude.ai";
  const schedule = origin + "/scheduled-task";
  const id = "trig_agent_deeplinks_fixture_00000083";
  const project = origin + "/project/00000000-0000-4000-8000-000000000080";
  for (const platform of ["web", "ios", "android"]) {
    const suffix = platform === "web" ? "#no_universal_links" : "";
    assert.equal(getAgentLink("claude", platform, { action: "scheduled-tasks" }), schedule + "#no_universal_links");
    for (const target of [id, schedule + "/" + id, schedule + "/" + id + "#no_universal_links"]) {
      assert.equal(getAgentLink("claude", platform, { action: "scheduled-task", target }), schedule + "/" + id + suffix);
    }
    assert.equal(getAgentLink("claude", platform, { action: "project", target: project }), project + suffix);
    assert.equal(getAgentLink("claude", platform, { action: "scheduled-task", target: id, prompt: "Draft" }), null);
  }
  assert.equal(getAgentRoute("claude", "ios", "project").behavior, "handoff");
  assert.equal(getAgentRoute("claude", "ios", "scheduled-task").behavior, "handoff");
  assert.equal(getAgentRoute("claude", "ios", "scheduled-tasks").behavior, "launch");
  assert.equal(getAgentLink("claude", "desktop", { action: "project", target: project }),
    project.replace("https://", "claude://"));
  for (const target of [id.replace("trig_", "task_"), schedule + "/" + id + "/edit", schedule, project,
    "https://claude.ai.example.org/scheduled-task/" + id, "https://user@claude.ai/scheduled-task/" + id]) {
    assert.equal(getAgentLink("claude", "web", { action: "scheduled-task", target }), null);
  }
  assert.equal(getAgentLink("claude", "desktop", { action: "scheduled-task", target: id }), null);
});

test("opens the Claude Code Projects and Scheduled lists on their supported surfaces", () => {
  const destinations = {
    projects: "https://claude.ai/code/projects/browse",
    "scheduled-tasks": "https://claude.ai/code/routines",
  };
  for (const [action, url] of Object.entries(destinations)) {
    const options = { action };
    assert.equal(getAgentLink("claude-code", "desktop", options), null);
    for (const platform of ["web", "ios", "android"]) {
      const href = platform === "web" ? url + "#no_universal_links" : url;
      assert.equal(getAgentLink("claude-code", platform, options), href);
      assert.equal(getAgentLink("claude-code", platform, { ...options, prompt: "Leave this unsent" }), null);
      assert.equal(getAgentLink("claude-code", platform, { ...options, target: "trig_example" }), null);
      for (const iconOnly of [true, false]) {
        const markup = renderToStaticMarkup(createElement(AgentLink, { agent: "claude-code", platform, options, iconOnly }));
        assert.ok(markup.includes(`href="${href}"`));
      }
    }
  }
  assert.equal(getAgentLink("claude", "web", { action: "scheduled-tasks" }),
    "https://claude.ai/scheduled-task#no_universal_links");
});

test("opens Claude artifacts with their copied view and access parameters", () => {
  const legacy = "https://claude.ai/public/artifacts/2514cc6a-2e92-4fbf-9818-8077e2b45611";
  const live = "https://claude.ai/artifact/3TUgMcyvcf37jSPXLGq2UY";
  const code = "https://claude.ai/code/artifact/a00c4d4b-db67-4545-9dc4-49bcd80af129";
  const migrated = "https://claude.ai/artifact/LmH8e52HVrHcSSsVgHMmx4";
  for (const [agent, urls] of [["claude", [legacy, live]], ["claude-code", [code, migrated]]]) {
    for (const target of urls) {
      assert.equal(getAgentLink(agent, "web", { action: "artifact", target }), target + "#no_universal_links");
      assert.equal(getAgentLink(agent, "web", { action: "artifact", target: target + "?version=2#overview" }),
        target + "?version=2#overview");
      assert.equal(getAgentLink(agent, "ios", { action: "artifact", target: target + "#no_universal_links" }), target);
      assert.equal(getAgentLink(agent, "android", { action: "artifact", target }), target);
      assert.equal(getAgentLink(agent, "desktop", { action: "artifact", target }), null);
      assert.equal(getAgentLink(agent, "web", { action: "artifact", target, prompt: "Do this" }), null);
    }
    assert.equal(getAgentRoute(agent, "ios", "artifact").behavior, "handoff");
    assert.equal(getAgentRoute(agent, "android", "artifact").behavior, "handoff");
  }
  for (const target of [
    live.replace("https://", "http://"), live.replace("https://", "https://user@"),
    live.replace("claude.ai", "claude.ai.example.org"), live + "/child", "https://claude.ai/artifacts",
    code, "https://claude.ai/artifact/%2fescaped",
  ]) assert.equal(getAgentLink("claude", "web", { action: "artifact", target }), null);
  assert.equal(getAgentLink("claude-code", "web", { action: "artifact", target: legacy }), null);
});

test("opens a hosted T3 pairing review for the exact HTTPS backend and a fragment token", () => {
  const base = "https://app.t3.codes/pair";
  const target = "https://t3.example.com:8443/pair#token=fixture_%2B%26%25";
  const hosted = `${base}?host=https%3A%2F%2Ft3.example.com%3A8443#token=fixture_%2B%26%25`;
  const wrapper = `t3code://pair?${new URLSearchParams({ pairingUrl: target })}`;
  const options = { action: "hosted-server-pair" };
  for (const input of [target, wrapper, hosted, `${base}?host=t3.example.com%3A8443&token=fixture_%2B%26%25`]) {
    assert.equal(getAgentLink("t3-code", "web", { ...options, target: input }), hosted);
  }
  const label = "Pairing QA + café";
  const labeled = new URL(hosted);
  labeled.searchParams.set("label", label);
  assert.equal(getAgentLink("t3-code", "web", { ...options, target: labeled.href }), labeled.href);
  assert.equal(getAgentRoute("t3-code", "web", options.action).behavior, "confirm");
  assert.equal(getAgentLink("t3-code", "web", { ...options, target, prompt: "Draft" }), null);
  assert.equal(getAgentLink("t3-code", "web", { ...options, target: "https://[fd00::1]:8443/pair#token=fixture" }),
    `${base}?host=https%3A%2F%2F%5Bfd00%3A%3A1%5D%3A8443#token=fixture`);
  for (const platform of ["desktop", "ios", "android"]) {
    assert.equal(getAgentLink("t3-code", platform, { ...options, target }), null);
  }
  for (const invalid of [
    "http://t3.example.com/pair#token=fixture", `${base}#token=fixture`, `${base}?host=example.com`,
    `${base}?host=http%3A%2F%2Fexample.com#token=fixture`, `${base}?host=user%3Asecret%40example.com#token=fixture`,
    `${base}?host=example.com%2Fprefix#token=fixture`, `${base}?host=example.com%3A0#token=fixture`,
    `${base}?host=app.t3.codes#token=fixture`, `${base}?host=example.com&host=second.invalid#token=fixture`,
    `${base}?host=example.com&label=a&label=b#token=fixture`, `${base}?host=example.com&token=a#token=b`,
    `${base}?host=example.com#token=fixture&other=unexpected`, `${base}?host=example.com&label=%00#token=fixture`,
    `${base}?host=example.com#token=%A8`, `${base}?host=example.com#token=%ZZ`,
    "https://guest@app.t3.codes/pair?host=example.com#token=fixture",
    "https://app.t3.codes.example.invalid/pair?host=example.com#token=fixture",
  ]) assert.equal(getAgentLink("t3-code", "web", { ...options, target: invalid }), null);
});

test("opens an OpenCode pairing review from an issued connect link", () => {
  const source = "http://10.0.2.2:18443/auth/connect/qa_Code-123";
  const android = "opencode://pair?code=qa_Code-123&url=http%3A%2F%2F10.0.2.2%3A18443";
  assert.equal(getOpenCodeAndroidPairingLink(source), android);
  const options = { action: "server-pair", target: source };
  const expected = { web: source, ios: android.replace("opencode:", "opencode-ios:"), android };
  for (const [platform, href] of Object.entries(expected)) {
    assert.equal(getAgentLink("opencode", platform, options), href);
    assert.equal(getAgentLink("opencode", platform, { ...options, prompt: special }), null);
    for (const iconOnly of [true, false]) {
      const markup = renderToStaticMarkup(createElement(AgentLink, { agent: "opencode", platform, options, iconOnly }));
      assert.ok(markup.includes(`href="${href.replace(/&/gu, "&amp;")}"`));
    }
  }
  assert.equal(getAgentLink("opencode", "desktop", options), null);
  assert.equal(getAgentRoute("opencode", "ios", "server-pair").evidence, "source");
  const ipv6 = new URL(getOpenCodeAndroidPairingLink("https://[2001:db8::1]:8443/auth/connect/abc"));
  assert.equal(ipv6.searchParams.get("url"), "https://[2001:db8::1]:8443");
  assert.equal(getAgentLink("opencode", "android"), "opencode://");
  for (const invalid of [
    "https://example.com/auth/connect/",
    "https://example.com/auth/connect/a%2Fb",
    "https://example.com/auth/connect/abc=",
    "https://example.com/auth/connect/abc?",
    "https://example.com/auth/connect/abc#fragment",
    "https://example.com/auth/Connect/abc",
    "https://user:password@example.com/auth/connect/abc",
    "https://example.com:0/auth/connect/abc",
    "https://example.com:65536/auth/connect/abc",
    "https://example.com/prefix/../auth/connect/abc",
    "opencode://auth/connect/abc",
    "https://example.com/auth/connect/abc\u200b",
  ]) {
    assert.equal(getOpenCodeAndroidPairingLink(invalid), null, invalid);
    for (const platform of Object.keys(expected)) {
      assert.equal(getAgentLink("opencode", platform, { ...options, target: invalid }), null, invalid);
    }
  }
});

test("opens the official OpenCode mobile store listings as explicit install actions", () => {
  const options = { action: "install" };
  const cases = [
    ["ios", "https://apps.apple.com/us/app/opencode/id6788226734"],
    ["android", "https://play.google.com/store/apps/details?id=ai.opencode.mobilecode"],
  ];
  for (const [platform, href] of cases) {
    assert.equal(getAgentLink("opencode", platform, options), href);
    assert.equal(getAgentRoute("opencode", platform, options.action).behavior, "handoff");
    assert.equal(getAgentLink("opencode", platform, { ...options, target: "https://example.com/" }), null);
    assert.equal(getAgentLink("opencode", platform, { ...options, prompt: special }), null);
    for (const iconOnly of [true, false]) {
      const markup = renderToStaticMarkup(createElement(AgentLink, { agent: "opencode", platform, options, iconOnly }));
      assert.ok(markup.includes(`href="${href}"`));
    }
  }
});

test("opens the official T3 Code mobile store listings as explicit install actions", () => {
  const appStore = "https://apps.apple.com/us/app/t3-code-remote-claude-more/id6787819824";
  const googlePlay = "https://play.google.com/store/apps/details?id=com.t3tools.t3code";
  for (const [platform, url] of [["ios", appStore], ["android", googlePlay]]) {
    const options = { action: "install" };
    assert.equal(getAgentLink("t3-code", platform, options), url);
    assert.equal(getAgentRoute("t3-code", platform, "install").behavior, "handoff");
    assert.equal(getAgentLink("t3-code", platform, { ...options, target: "other" }), null);
    for (const iconOnly of [true, false]) {
      const markup = renderToStaticMarkup(createElement(AgentLink, { agent: "t3-code", platform, options, iconOnly }));
      assert.ok(markup.includes(`href="${url}"`));
    }
  }
});

test("opens the official OpenClaw mobile store listings as explicit install actions", () => {
  const options = { action: "install" };
  const stores = {
    ios: "https://apps.apple.com/us/app/openclaw/id6780396132",
    android: "https://play.google.com/store/apps/details?id=ai.openclaw.app",
  };
  for (const [platform, href] of Object.entries(stores)) {
    assert.equal(getAgentLink("openclaw", platform, options), href);
    assert.equal(getAgentRoute("openclaw", platform, options.action).behavior, "handoff");
    assert.notEqual(getAgentLink("openclaw", platform), href);
    assert.equal(getAgentLink("openclaw", platform, { ...options, prompt: special }), null);
    assert.equal(getAgentLink("openclaw", platform, { ...options, target: "https://example.com/" }), null);
    for (const iconOnly of [true, false]) {
      const markup = renderToStaticMarkup(createElement(AgentLink, { agent: "openclaw", platform, options, iconOnly }));
      assert.ok(markup.includes(`href="${href}"`));
    }
  }
});

test("preserves all server addresses from OpenCode Android Copy/Share pairing links", () => {
  const source = "opencode-ios://pair?code=qa_Code-123&url=https://remote.example.com" +
    "&url=http://192.168.0.20:4096&url=http://[fd12::2]:4096/&name=QA%20Lab%20%2B%20Caf%C3%A9";
  const options = { action: "server-pair", target: source };
  const href = getOpenCodeAndroidPairingLink(source);
  assert.equal(href, "opencode://pair?code=qa_Code-123&url=https%3A%2F%2Fremote.example.com" +
    "&url=http%3A%2F%2F192.168.0.20%3A4096&url=http%3A%2F%2F%5Bfd12%3A%3A2%5D%3A4096%2F&name=QA%20Lab%20%2B%20Caf%C3%A9");
  assert.equal(getOpenCodeAndroidPairingLink(href), href);
  assert.equal(getAgentLink("opencode", "android", options), href);
  assert.equal(getAgentLink("opencode", "ios", options), null);
  assert.equal(getAgentLink("opencode", "web", options), null);

  const origin = "https://example.com";
  const base = `opencode-ios://pair?code=example_Code&url=${origin}`;
  for (const suffix of [
    "&Code=other", "&name=&Name=duplicate", "&token=private", "&unknown=value",
    "&url=", "&url=https://name:pass@example.net", "&url=https://example.net:0",
    "&url=https://example.net:65536", "&url=https://example.net/extra/..",
    "&url=https://example.net%3F", "&url=https://example.net%23",
    "&url=file:///tmp", "&name=%", "&name=%0A", "&name=%E2%80%8B",
  ]) {
    assert.equal(getOpenCodeAndroidPairingLink(base + suffix), null, suffix);
  }
  assert.equal(getOpenCodeAndroidPairingLink("opencode-ios://pair?code=abc"), null);
  assert.equal(getOpenCodeAndroidPairingLink("opencode-ios://pair?code=bad%2Fcode&url=" + origin), null);
  assert.equal(getOpenCodeAndroidPairingLink("https://opencode.ai/pair#eyJjb2RlIjoiYWJjIn0"), null);
});

test("encodes and round trips special characters without changing the route", () => {
  const href = getAgentLink("codex", "desktop", { prompt: special });
  assert.equal(href, `codex://new?prompt=${encodeURIComponent(special)}`);
  assert.equal(new URL(href).searchParams.get("prompt"), special);
  assert.equal(getAgentLink("codex", "desktop"), "codex://threads/new");
  assert.doesNotThrow(() => getAgentLink("codex", "desktop", { prompt: "\udfff" }));
});

test("encodes provider-specific field names and honors local workspace precedence", () => {
  assert.equal(
    getAgentLink("claude-code", "cli", { prompt: special, cwd: "/local/path with space", repo: "owner/repo" }),
    `claude-cli://open?q=${encodeURIComponent(special)}&cwd=%2Flocal%2Fpath%20with%20space`,
  );
  assert.equal(
    getAgentLink("codex", "desktop", { path: "C:\\Dev\\repo", originUrl: "https://example.com/a/b.git" }),
    "codex://new?path=C%3A%5CDev%5Crepo&originUrl=https%3A%2F%2Fexample.com%2Fa%2Fb.git",
  );
  assert.equal(
    getAgentLink("claude-code", "desktop", { prompt: special, folder: "/tmp/Claude Code review + & café" }),
    `claude://code/new?q=${encodeURIComponent(special)}&folder=%2Ftmp%2FClaude%20Code%20review%20%2B%20%26%20caf%C3%A9`,
  );
  assert.equal(getAgentLink("claude-code", "cli", { cwd: "//host/share" }), null);
  assert.equal(getAgentLink("claude-code", "cli", { cwd: "/repo/../other" }), null);
  assert.equal(getAgentLink("claude-code", "cli", { repo: "owner/extra/repo" }), null);
  assert.equal(getAgentLink("opencode", "desktop", { prompt: special }), null);
  assert.equal(
    getAgentLink("zcode", "desktop", { directory: "/local/path with space" }),
    "zcode://workspace/open?path=%2Flocal%2Fpath%20with%20space",
  );
  assert.equal(getAgentLink("zcode", "desktop"), null);
  assert.equal(getAgentLink("hermes", "desktop", { prompt: special }), null);
});

test("preserves Cursor prompt text through both desktop decoders", () => {
  const prompt = "Review C++ &case=literal and %2F with café ☃.\nSecond line.";
  const native = "cursor://anysphere.cursor-deeplink/prompt?text=";
  const web = "https://cursor.com/link/prompt?text=";
  const encoded = encodeURIComponent(prompt);
  const desktop = getAgentLink("cursor", "desktop", { prompt });
  assert.equal(desktop, `${native}${encodeURIComponent(encoded)}`);
  const afterDispatch = new URLSearchParams(decodeURIComponent(new URL(desktop).search.slice(1)));
  assert.equal(afterDispatch.get("text"), prompt);
  assert.equal(getAgentLink("cursor", "web", { prompt }), `${web}${encoded}`);
  assert.equal(getAgentLink("cursor", "desktop", { prompt: "x".repeat(10_000 - native.length) }).length, 10_000);
  assert.equal(getAgentLink("cursor", "desktop", { prompt: "+".repeat(2_000) }), null);
});

test("opens Claude Code Desktop’s SSH session review", () => {
  const base = "claude://code/new";
  const sshHost = "dev@build.example.com";
  const sshFolder = "~/QA café + & code";
  assert.equal(getAgentLink("claude-code", "desktop", { sshHost }), `${base}?ssh_host=dev%40build.example.com`);
  assert.equal(
    getAgentLink("claude-code", "desktop", { prompt: special, sshHost, sshPort: "2222", sshFolder }),
    `${base}?q=${encodeURIComponent(special)}&ssh_host=dev%40build.example.com&ssh_port=2222&ssh_folder=${encodeURIComponent(sshFolder)}`,
  );
  assert.equal(
    getAgentLink("claude-code", "desktop", { sshHost: "dev@::1", sshPort: "65535", sshFolder: "~" }),
    `${base}?ssh_host=dev%40%3A%3A1&ssh_port=65535&ssh_folder=~`,
  );
  for (const options of [
    { sshPort: "2222" }, { sshFolder }, { sshHost, folder: "/tmp/work" },
    { sshHost: "-dev@build.example.com" }, { sshHost: "dev@@build.example.com" },
    { sshHost: "1e2" }, { sshHost: "build.example.com\n" },
    { sshHost: "build.example.com:2222", sshPort: "22" },
    ...["0", "022", "65536", "2e2"].map((sshPort) => ({ sshHost, sshPort })),
    ...["project", "//srv/project", "~someone/work", "~/../private", "~/quote'", "~/line\nbreak"].map((sshFolder) => ({ sshHost, sshFolder })),
  ]) {
    assert.equal(getAgentLink("claude-code", "desktop", options), null, JSON.stringify(options));
  }
  for (const platform of ["web", "ios", "android", "cli", "vscode"]) {
    assert.equal(getAgentLink("claude-code", platform, { sshHost }), null);
  }
});

test("returns null for undiscovered routes and handles documented size limits", () => {
  assert.equal(getAgentLink("hermes", "ios"), null);
  for (const platform of ["ios", "android"]) {
    assert.equal(getAgentLink("antigravity", platform), "https://antigravity.google.com/");
    assert.equal(getAgentLink("antigravity", platform, { prompt: special }), null);
  }
  assert.equal(getAgentLink("cursor", "android"), "https://cursor.com/agents");
  assert.equal(getAgentLink("cursor", "android", { prompt: special }), null);
  assert.equal(getAgentLink("cursor", "web"), "https://cursor.com/agents");
  const cursorBase = "https://cursor.com/link/prompt?text=";
  assert.equal(getAgentLink("cursor", "web", { prompt: "x".repeat(10_000 - cursorBase.length) }).length, 10_000);
  assert.equal(getAgentLink("cursor", "web", { prompt: "é".repeat(2_000) }), null);
  assert.equal(getAgentLink("claude-code", "cli", { prompt: "a".repeat(5_001) }), null);
  assert.equal(getAgentLink("t3-code", "desktop", { prompt: "hi", model: "model" }), null);
  assert.equal(getAgentLink("openclaw", "ios", { prompt: "🧪".repeat(241) }), null);
  assert.ok(getAgentLink("openclaw", "ios", { prompt: "🧪".repeat(240) }));
});

test("preserves draft safeguards and encodes self-hosted OpenCode workspace paths", () => {
  const chat = new URL(getAgentLink("chatgpt", "web", { prompt: special }));
  assert.equal(chat.searchParams.get("q"), special);
  assert.equal(chat.searchParams.get("disable_auto_send"), "1");
  assert.equal(chat.searchParams.get("no_universal_links"), "1");
  assert.equal(new URL(getAgentLink("chatgpt", "desktop")).searchParams.get("mode"), "chat");

  assert.equal(getAgentLink("grok", "android"), "https://grok.com/");
  assert.equal(getAgentLink("grok", "web"), "https://grok.com/?stay_in_browser=true");
  const grok = getAgentLink("grok", "web", { prompt: special });
  assert.equal(grok, `https://grok.com/?q=${encodeURIComponent(special)}&stay_in_browser=true`);
  assert.equal(getAgentRoute("grok", "web").behavior, "confirm");
  assert.equal(getAgentLink("grok", "web", { prompt: special, allowExperimental: true }), grok);
  for (const platform of ["ios", "android"]) {
    assert.equal(getAgentLink("grok", platform, { prompt: special }), null);
  }

  const directory = "/tmp/me & café";
  const server = "http://localhost:4096";
  const openCode = new URL(getAgentLink("opencode", "web", { server, directory }));
  assert.equal(openCode.origin, server);
  assert.equal(openCode.pathname, `/${Buffer.from(directory).toString("base64url")}/session`);
  assert.equal(openCode.search, "");
  assert.equal(getAgentLink("opencode", "web", { server, directory, prompt: special }), null);
  assert.equal(getAgentLink("opencode", "web", { server }), server);
  assert.equal(getAgentLink("opencode", "web", { server: "http://example.com", directory }), null);
  assert.equal(getAgentLink("opencode", "web", { server: "https://user:password@example.com", directory }), null);
});

test("opens an exact OpenCode 2.x session in desktop and iPhone browsers", () => {
  const server = "https://code.example.test:8443";
  const session = "ses_fixture-42";
  const expected = `${server}/server/aHR0cHM6Ly9jb2RlLmV4YW1wbGUudGVzdDo4NDQz/session/${session}`;
  for (const platform of ["web", "ios"]) {
    assert.equal(getAgentLink("opencode", platform, { server: `${server}/`, session }), expected);
    assert.equal(getAgentLink("opencode", platform, { server: `${server}/`, session: expected }), expected);
    assert.equal(getAgentLink("opencode", platform, { server }), server);
    assert.equal(getAgentLink("opencode", platform, { server: "http://localhost:4096", session }),
      `http://localhost:4096/server/aHR0cDovL2xvY2FsaG9zdDo0MDk2/session/${session}`);
    assert.equal(getAgentLink("opencode", platform, { session }), null);
    for (const invalidServer of ["https://user:password@code.example.test", "https://code.example.test/project", "http://code.example.test"]) {
      assert.equal(getAgentLink("opencode", platform, { server: invalidServer, session }), null);
    }
    for (const invalidSession of [
      "ses_bad/path", "ses_bad?query", " ses_fixture-42", "chat_example",
      expected.replace("code.example.test", "another.example.test"),
      expected.replace("/server/", "/other/../server/"),
      expected.replace("/server/aHR0cHM6", "/server/Zm9yZWln"),
      expected.replace("https://", "https://guest@"),
      expected.replace(session, "ses_a%2Fb"),
      expected + "/extra", expected + "?token=secret", expected + "#fragment",
    ]) {
      assert.equal(getAgentLink("opencode", platform, { server, session: invalidSession }), null);
    }
    assert.equal(getAgentLink("opencode", platform, { server, session, prompt: special }), null);
  }
  assert.equal(getAgentLink("opencode", "web", { server, session, directory: "/scratch/project" }), null);
  assert.equal(getAgentLink("opencode", "web", { server, session: expected, directory: "/scratch/project" }), null);
  assert.equal(getAgentLink("opencode", "desktop", { session }), null);
  assert.equal(getAgentLink("opencode", "android", { session }), `opencode://session/${session}`);
  assert.equal(getAgentLink("opencode", "android", { session: expected }), null);
});

test("every catalog route builds a parseable URL with its required fields", () => {
  const sample = {
    prompt: special,
    directory: "/local/project",
    server: "https://opencode.example",
    allowExperimental: true,
    allowSend: true,
  };
  for (const entry of Object.values(agents)) {
    assert.equal(new URL(entry.home).protocol, "https:");
    assert.match(getAgentIcon(entry.id), /^data:image\/svg\+xml,/u, entry.id);
    for (const platform of platforms) {
      const route = getAgentRoute(entry.id, platform);
      if (!route) continue;
      const options = Object.fromEntries(Object.entries(sample).filter(([field]) =>
        field.startsWith("allow") ||
        (Object.hasOwn(route.fields ?? {}, field) && (field !== "server" || route.url.startsWith("http")))));
      const href = getAgentLink(entry.id, platform, options);
      assert.ok(href, `${entry.id}/${platform}`);
      assert.equal(new URL(href).protocol, new URL(options.server ?? route.url).protocol);
      for (const source of route.sources) assert.equal(new URL(source).protocol, "https:");
      if (route.experimental || route.behavior === "send") {
        assert.equal(getAgentLink(entry.id, platform, { ...options, allowExperimental: false, allowSend: false }), null);
      }
    }
  }
});

test("opens configured self-hosted Web apps from another device", () => {
  assert.equal(getAgentLink("hermes", "web"), "http://127.0.0.1:9120/");
  assert.equal(getAgentLink("hermes", "web", { server: "http://192.168.1.20:9120" }), "http://192.168.1.20:9120/");
  assert.equal(getAgentLink("openclaw", "web", { server: "https://gateway.example/openclaw/" }), "https://gateway.example/openclaw/");
  assert.equal(getAgentLink("openclaw", "web", { server: "https://gateway.example/?token=private" }), null);
  assert.equal(getAgentLink("openclaw", "android"), null);
  assert.equal(getAgentLink("openclaw", "android", { server: "https://gateway.example/openclaw/" }), "https://gateway.example/openclaw/");
  assert.equal(
    getAgentLink("openclaw", "android", { server: "https://gateway.example/openclaw/", prompt: special }),
    `https://gateway.example/openclaw/chat?draft=${encodeURIComponent(special)}`,
  );
  assert.equal(getAgentLink("openclaw", "android", { server: "https://gateway.example/?token=private" }), null);
  assert.equal(getAgentLink("hermes", "web", { server: "javascript:alert(1)" }), null);
  for (const platform of ["ios", "android"]) {
    assert.equal(getAgentLink("hermes", platform), null);
    assert.equal(getAgentLink("hermes", platform, { server: "https://home.example/hermes/" }), "https://home.example/hermes/");
    assert.equal(getAgentLink("hermes", platform, { server: "https://home.example/hermes/?token=private" }), null);
  }
  assert.equal(getAgentLink("opencode", "ios"), null);
  assert.equal(getAgentLink("opencode", "ios", { server: "https://open.example/" }), "https://open.example");
  assert.equal(getAgentLink("opencode", "ios", { server: "https://open.example/", directory: "/tmp/project" }), null);
});

test("opens saved Hermes sessions in a signed-in browser without including sign-in credentials", () => {
  const session = "20261127_222101_a1b2c3";
  const server = "https://gateway.example/hermes";
  const copied = `${server}/#/${session}`;
  assert.equal(getAgentLink("hermes", "web", { session }), `http://127.0.0.1:9120/#/${session}`);
  for (const platform of ["web", "ios", "android"]) {
    assert.equal(getAgentLink("hermes", platform, { server, session }), copied);
    assert.equal(getAgentLink("hermes", platform, { session: copied }), copied);
    assert.equal(getAgentLink("hermes", platform, { server, session: copied }), copied);
    assert.equal(getAgentLink("hermes", platform, { server, session: "20261127_222101_a1b2c3d4" }),
      `${server}/#/20261127_222101_a1b2c3d4`);
    assert.equal(getAgentLink("hermes", platform, { server, session: "20261127_222101_a1b2c3d4e5f6" }),
      `${server}/#/20261127_222101_a1b2c3d4e5f6`);
    assert.equal(getAgentLink("hermes", platform, { server: "https://other.example/hermes", session: copied }), null);
    assert.equal(getAgentLink("hermes", platform, { server: "https://gateway.example/other", session: copied }), null);
    assert.equal(getAgentLink("hermes", platform, { server: `${server}?key=private`, session }), null);
    for (const invalid of [
      "settings", "../session", "20261127_222101_a1b2c3\n",
      `https://user:password@gateway.example/hermes/#/${session}`,
      `${server}/?key=private#/${session}`, `${copied}?token=private`, `${copied}%2fextra`,
      `${server}/webapp/launch#ticket=private`,
    ]) {
      assert.equal(getAgentLink("hermes", platform, { session: invalid }), null);
    }
    for (const iconOnly of [true, false]) {
      const markup = renderToStaticMarkup(createElement(AgentLink, {
        agent: "hermes", platform, options: { session: copied }, iconOnly,
      }));
      assert.ok(markup.includes(`href="${copied}"`));
      assert.match(markup, /<img /u);
      assert.equal(markup.includes(">Hermes Agent</a>"), !iconOnly);
    }
  }
  assert.equal(getAgentLink("hermes", "ios", { session }), null);
  assert.equal(getAgentLink("hermes", "android", { session }), null);
});

test("opens a saved Hermes Desktop transcript by session ID", () => {
  const session = "20261129_145401_a1b2c3";
  const href = `hermes://open/${session}`;
  assert.equal(getAgentLink("hermes", "desktop"), "hermes://launch");
  assert.equal(getAgentLink("hermes", "desktop", { session }), href);
  for (const invalid of ["settings", "../session", `${session}\n`, `${session}?prompt=text`, `https://hermes.example/#/${session}`]) {
    assert.equal(getAgentLink("hermes", "desktop", { session: invalid }), null);
  }
  assert.equal(getAgentLink("hermes", "desktop", { session, server: "https://hermes.example" }), null);
  assert.equal(getAgentLink("hermes", "desktop", { session, prompt: special }), null);
  for (const iconOnly of [true, false]) {
    const markup = renderToStaticMarkup(createElement(AgentLink, {
      agent: "hermes", platform: "desktop", options: { session }, iconOnly,
    }));
    assert.ok(markup.includes(`href="${href}"`));
    assert.match(markup, /<img /u);
    assert.equal(markup.includes(">Hermes Agent</a>"), !iconOnly);
  }
});

test("builds T3 Code hosted and previously paired self-hosted Web drafts", () => {
  const hosted = new URL(getAgentLink("t3-code", "web", { prompt: special }));
  assert.equal(hosted.origin, "https://app.t3.codes");
  assert.equal(hosted.pathname, "/new");
  assert.equal(hosted.searchParams.get("prompt"), special);
  const server = "http://127.0.0.1:43943";
  const loopback = new URL(getAgentLink("t3-code", "web", { prompt: special, server, repo: "owner/project" }));
  assert.equal(loopback.origin, server);
  assert.equal(loopback.pathname, "/new");
  assert.equal(loopback.searchParams.get("prompt"), special);
  assert.equal(loopback.searchParams.get("repo"), "owner/project");
  assert.equal(getAgentLink("t3-code", "web", { prompt: special, server: "https://t3.example/base" }), null);
  assert.equal(getAgentRoute("t3-code", "web").serverBehavior, "draft");
});

test("builds T3 Code links to a thread with exact scoped ID encoding", () => {
  const environment = "env.1";
  const session = "thread:delegated/mcp%3A1.";
  const path = "env%2E1/thread%3Adelegated%2Fmcp%253A1%2E";
  const prompt = "Review + & café ✓";
  for (const platform of ["web", "desktop", "ios", "android"]) {
    const base = platform === "web" ? "https://app.t3.codes/threads" : "t3code://threads";
    assert.equal(getAgentLink("t3-code", platform, { environment, session }), `${base}/${path}`);
    assert.equal(getAgentLink("t3-code", platform, { environment, session, prompt: "  " }), `${base}/${path}`);
    assert.equal(getAgentLink("t3-code", platform, { environment, session, prompt }),
      `${base}/${path}?prompt=${encodeURIComponent(prompt)}`);
  }
  assert.equal(getAgentLink("t3-code", "web", { environment, prompt }), null);
  assert.equal(getAgentLink("t3-code", "android", { session, prompt }), null);
  assert.equal(getAgentLink("t3-code", "web", { environment, session, server: "https://t3.example/" }), null);
  assert.equal(getAgentLink("t3-code", "desktop", { environment, session, repo: "example/workspace" }), null);
  assert.equal(getAgentLink("t3-code", "android", { environment, session, prompt: "a".repeat(8001) }), null);
  for (const invalid of [".", "..", " \n", "env\u0000id", "\ud800"]) {
    assert.equal(getAgentLink("t3-code", "web", { environment: invalid, session }), null, invalid);
    assert.equal(getAgentLink("t3-code", "ios", { environment, session: invalid }), null, invalid);
  }
});

test("accepts copied T3 Code thread links on web and native platforms", () => {
  const hosted = "https://app.t3.codes/threads/env%2E1/thread%3Adelegated%2Fmcp%253A1%2E";
  const native = "t3code://threads/env%2E1/thread%3Adelegated%2Fmcp%253A1%2E";
  const draft = `?prompt=${encodeURIComponent(special)}`;
  for (const platform of ["web", "desktop", "ios", "android"]) {
    const expected = platform === "web" ? hosted : native;
    for (const session of [hosted, native]) {
      assert.equal(getAgentLink("t3-code", platform, { session }), expected);
      assert.equal(getAgentLink("t3-code", platform, { session: session + "/" }), expected);
      assert.equal(getAgentLink("t3-code", platform, { session, prompt: special }), expected + draft);
      assert.equal(getAgentLink("t3-code", platform, { session: session + draft }), expected + draft);
      assert.equal(getAgentLink("t3-code", platform, { session: session + "?prompt=a+b%2Bc" }),
        expected + "?prompt=a%20b%2Bc");
      assert.equal(getAgentLink("t3-code", platform, { session: session + draft, prompt: special }), null);
    }
    for (const invalid of [
      hosted + "#fragment", hosted + "?token=secret", hosted + "?prompt=x&prompt=y",
      hosted + "?prompt=%ZZ", hosted + "?prompt=" + "x".repeat(8001),
      hosted + "/extra", hosted + "\n", "https://app.t3.codes.evil.test/threads/e/t",
      "https://guest@app.t3.codes/threads/e/t", "https://app.t3.codes/threads/%2E./t",
      "https://app.t3.codes/threads/e/%00", "t3code://threads/e/%ZZ", "t3code://threads/e",
    ]) {
      assert.equal(getAgentLink("t3-code", platform, { session: invalid }), null, invalid);
    }
    const spaces = platform === "web" ? "https://app.t3.codes/threads/%20e%20/%20t%20" : "t3code://threads/%20e%20/%20t%20";
    assert.equal(getAgentLink("t3-code", platform, { session: spaces }), spaces);
    assert.equal(getAgentLink("t3-code", platform, { environment: " env.1 ", session: " thread:delegated/mcp%3A1. " }), expected);
    assert.equal(getAgentLink("t3-code", platform, { session: hosted, server: "https://t3.example/" }), null);
    assert.equal(getAgentLink("t3-code", platform, { session: hosted, repo: "example/workspace" }), null);
  }
});

test("opens a GitHub pull request in T3 Code with an optional draft", () => {
  const target = "https://github.com/lalalune/agent-deeplinks/pull/1";
  const options = { action: "pull-request", target };
  const variants = [target, target + "/files?ref=fixture#diff", "lalalune/agent-deeplinks#1",
    "lalalune/agent-deeplinks.git/001", "http://www.github.com/lalalune/agent-deeplinks/pull/1"];
  for (const [platform, behavior] of [["web", "handoff"], ["desktop", "confirm"], ["ios", "draft"], ["android", "draft"]]) {
    const base = platform === "web" ? "https://app.t3.codes/new" : "t3code://new";
    const href = `${base}?pr=${encodeURIComponent(target)}`;
    assert.equal(getAgentRoute("t3-code", platform, "pull-request").behavior, behavior);
    for (const variant of variants) {
      assert.equal(getAgentLink("t3-code", platform, { ...options, target: variant }), href);
    }
    const draftLink = `${href}&prompt=${encodeURIComponent(special)}`;
    assert.equal(getAgentLink("t3-code", platform, { ...options, prompt: special }), draftLink);
    assert.equal(getAgentLink("t3-code", platform, { ...options, prompt: "a".repeat(8000) })?.length, href.length + 8008);
    assert.equal(getAgentLink("t3-code", platform, { ...options, prompt: "a".repeat(8001) }), null);
    assert.equal(getAgentLink("t3-code", platform, { ...options, repo: "owner/another" }), null);
    assert.equal(getAgentLink("t3-code", platform, { ...options, environment: "abc", session: "def" }), null);
    assert.equal(getAgentLink("t3-code", platform, { ...options, provider: "codex" }), null);
    for (const invalid of ["", "owner/repo#0", "owner/repo#-1", "-team/repo#1", "owner/...#1",
      "owner/repo#9007199254740992", "owner/repo#1\u0000", "https://github.com.evil.test/owner/repo/pull/1",
      "https://github.com@evil.test/owner/repo/pull/1", "https://github.com/owner/repo/issues/1",
      "https://github.com/owner/repo/pull/1extra", "owner/repo#1#2"]) {
      assert.equal(getAgentLink("t3-code", platform, { ...options, target: invalid }), null, invalid);
    }
    for (const iconOnly of [true, false]) {
      const html = renderToStaticMarkup(createElement(AgentLink, { agent: "t3-code", platform, options, iconOnly }));
      assert.ok(html.includes(`href="${href}"`));
      assert.ok(html.includes("data:image/svg+xml"));
      assert.equal(html.includes(">T3 Code<"), !iconOnly);
    }
  }
});

test("requires opt-in before opening web links with submission or unknown behavior", () => {
  assert.equal(getAgentLink("perplexity", "web"), "https://www.perplexity.ai/");
  for (const platform of ["web", "ios"]) {
    assert.equal(getAgentLink("perplexity", platform, { prompt: special }), null);
    const link = new URL(getAgentLink("perplexity", platform, { prompt: special, allowSend: true }));
    assert.equal(link.pathname, "/search");
    assert.equal(link.searchParams.get("s"), "o");
    assert.equal(link.searchParams.get("q"), special);
  }
  assert.equal(getAgentLink("gemini", "web"), "https://gemini.google.com/app");
  assert.equal(getAgentLink("gemini", "web", { prompt: special }), null);
  assert.equal(new URL(getAgentLink("gemini", "web", { prompt: special, allowExperimental: true })).searchParams.get("q"), special);
  assert.equal(getAgentLink("gemini", "ios"), "https://gemini.google.com/app/download/ios");
  assert.equal(getAgentLink("gemini", "android"), "https://gemini.google.com/gemini/download/mobile");
  assert.equal(getAgentLink("gemini", "android", { prompt: special, allowExperimental: true }), null);
  for (const platform of ["ios", "android"]) {
    assert.equal(getAgentLink("kimi", platform), "https://kimi.onelink.me/BZg1/");
    assert.equal(getAgentLink("kimi", platform, { prompt: special }), null);
  }
  const kimi = new URL(getAgentLink("kimi", "android", { prompt: special, allowExperimental: true }));
  assert.equal(kimi.protocol, "kimi:");
  assert.equal(kimi.hostname, "page");
  assert.equal(kimi.pathname, "/chat");
  assert.equal(kimi.searchParams.get("prompt"), special);
  assert.equal(kimi.searchParams.get("create_new"), "true");
  assert.equal(kimi.searchParams.get("auto_send"), "false");
  assert.equal(getAgentLink("meta-muse", "web"), "https://muse.ai/chat?nr=1");
  assert.equal(getAgentLink("meta-muse", "web", { prompt: special }), null);
  assert.equal(getAgentLink("meta-muse", "ios"), "https://applink.muse.ai/");
  assert.equal(getAgentLink("meta-muse", "android"), "https://agent.meta.ai/chat");
  assert.equal(getAgentRoute("meta-muse", "android").behavior, "launch");
  assert.equal(getAgentRoute("meta-muse", "android").evidence, "verified");
  assert.equal(getAgentLink("meta-muse", "android", { prompt: special, allowExperimental: true }), null);
  assert.equal(getAgentLink("claude", "android"), "https://claude.ai/new");
  assert.equal(getAgentRoute("claude", "android").behavior, "handoff");
  assert.equal(getAgentLink("claude", "android", { prompt: special, allowExperimental: true }), null);
  for (const platform of ["ios", "android"]) {
    assert.equal(getAgentLink("codex", platform), "https://chatgpt.com/app/codex");
    assert.equal(getAgentLink("codex", platform, { prompt: special }), null);
  }
  assert.equal(getAgentLink("opencode", "desktop"), "opencode://");
  assert.equal(getAgentLink("opencode", "android"), "opencode://");
  assert.equal(getAgentLink("opencode", "android", { prompt: special }), null);
  const openCodeDraft = new URL(getAgentLink("opencode", "desktop", { directory: "/tmp/project", prompt: special }));
  assert.equal(openCodeDraft.searchParams.get("directory"), "/tmp/project");
  assert.equal(openCodeDraft.searchParams.get("prompt"), special);
});

test("builds a project-only desktop review without changing existing OpenCode draft links", () => {
  const project = { action: "project" };
  const routes = [
    ["/tmp/Scratch + & café", "%2Ftmp%2FScratch%20%2B%20%26%20caf%C3%A9"],
    ["C:\\Scratch + & café", "C%3A%5CScratch%20%2B%20%26%20caf%C3%A9"],
  ];
  for (const [directory, encoded] of routes) {
    assert.equal(getAgentLink("opencode", "desktop", { ...project, target: directory }), `opencode://open-project?directory=${encoded}`);
    assert.equal(getAgentLink("opencode", "desktop", { directory, prompt: "only + %2F" }),
      `opencode://new-session?prompt=only%20%2B%20%252F&directory=${encoded}`);
  }
  assert.equal(getAgentRoute("opencode", "desktop").behavior, "confirm");
  assert.equal(getAgentRoute("opencode", "desktop", project.action).behavior, "confirm");
  assert.equal(getAgentLink("opencode", "desktop"), "opencode://");
  assert.equal(getAgentLink("opencode", "desktop", { ...project, target: "/tmp/scratch", prompt: "not a project option" }), null);
  for (const platform of ["web", "ios", "android"]) {
    assert.equal(getAgentLink("opencode", platform, { ...project, target: "/tmp/scratch" }), null);
  }
  for (const directory of ["./scratch", "/tmp/./scratch", "/tmp/../scratch", "/net/mount/project", "//server/share", "/\\server/share", "C:\\tmp\\.\\scratch", "/tmp/a\u202eb"]) {
    assert.equal(getAgentLink("opencode", "desktop", { directory }), null);
    assert.equal(getAgentLink("opencode", "desktop", { ...project, target: directory }), null);
  }
});

test("opens a copied OpenClaw public transcript without carrying credentials or drafts", () => {
  const action = "shared-chat";
  const target = "https://gateway.example:18443/openclaw/chat/research/topic/with%20spaces";
  for (const platform of ["web", "ios", "android"]) {
    assert.equal(getAgentLink("openclaw", platform, { action, target }), target);
    assert.equal(getAgentLink("openclaw", platform, { action, target: "http://127.0.0.1:18789/chat/main" }), "http://127.0.0.1:18789/chat/main");
    assert.equal(getAgentLink("openclaw", platform, { action, target, prompt: "Only a draft" }), null);
    for (const invalid of [
      "https://gateway.example/control/dashboard/main/check",
      "https://gateway.example/control/chat", "http://gateway.example/chat/main/check",
      "https://person:password@gateway.example/chat/main/check", "https://gateway.example:0/chat/main/check",
      "https://gateway.example/chat/main/../other", "https://gateway.example/chat/main/%2e%2E/other",
      `${target}?token=private`, `${target}#draft=private`, `${target}\n`,
    ]) assert.equal(getAgentLink("openclaw", platform, { action, target: invalid }), null, invalid);
  }
  assert.equal(getAgentLink("openclaw", "desktop", { action, target }), null);
});

test("opens copied OpenClaw social previews and preserves catalog routing", () => {
  const action = "session-preview";
  const base = "https://gateway.example:18443/openclaw/share/";
  const chat = `${base}chat/main/saved-01234567`;
  const dashboard = `${base}dashboard/research/topic/with%20spaces`;
  const catalog = `${base}chat/main?catalog=local&host=fixture%20host&thread=the%2Fthread`;
  for (const platform of ["web", "ios", "android"]) {
    for (const target of [chat, dashboard, catalog, "http://127.0.0.1:18789/share/chat/main"]) {
      assert.equal(getAgentLink("openclaw", platform, { action, target }), target);
    }
    assert.equal(getAgentRoute("openclaw", platform, action).behavior, "launch");
    assert.equal(getAgentLink("openclaw", platform, { action, target: chat, prompt: "A draft" }), null);
    for (const target of [
      `${base}card.png`, `${base}chat`, `${base}dashboard/main/%2e%2e/private`,
      `${base}dashboard/main/%C0%80`, `${base}dashboard/main/%0A`,
      chat.replace("/share", ""), chat.replace("https", "http"), chat.replace("gateway", "user:key@gateway"),
      `${chat}?token=scratch`, `${chat}#token=scratch`, `${chat}?catalog=local`,
      `${catalog}&thread=duplicate`, `${catalog}&token=scratch`, catalog.replace("the%2Fthread", "%00"),
    ]) assert.equal(getAgentLink("openclaw", platform, { action, target }), null, target);
    for (const iconOnly of [true, false]) {
      const markup = renderToStaticMarkup(createElement(AgentLink, { agent: "openclaw", platform, options: { action, target: chat }, iconOnly }));
      assert.ok(markup.includes(`href="${chat}"`));
    }
  }
  assert.equal(getAgentLink("openclaw", "desktop", { action, target: chat }), null);
});

test("opens OpenCode Desktop saved sessions from an ID or an unscoped native link", () => {
  const action = "existing-chat";
  const id = "ses_fixture-34.test";
  const href = `opencode://session/${id}`;
  assert.equal(getAgentLink("opencode", "desktop", { action, target: id }), href);
  assert.equal(getAgentLink("opencode", "desktop", { action, target: ` ${href} ` }), href);
  const longest = `ses${"x".repeat(253)}`;
  assert.equal(getAgentLink("opencode", "desktop", { action, target: longest }), `opencode://session/${longest}`);
  for (const target of ["ses", `${longest}x`, "ses_..", "ses_`bad`", "ses_ç", `${href}?server=676517cbf8eb`,
    `${href}#details`, `${href}/`, `${href}%2Ftwo`, "opencode://session/folder/../ses_fixture", "https://code.example/session/ses_fixture"]) {
    assert.equal(getAgentLink("opencode", "desktop", { action, target }), null, target);
  }
  assert.equal(getAgentLink("opencode", "desktop", { action, target: id, prompt: "Draft" }), null);
  for (const platform of ["web", "ios", "android"]) {
    assert.equal(getAgentLink("opencode", platform, { action, target: id }), null);
  }
  assert.equal(getAgentRoute("opencode", "desktop", action).behavior, "launch");
});

test("opens an exact, new, or last OpenCode session on the current paired Android server", () => {
  const session = "ses_def5b4057ffeE4y13yx0KVfUlG";
  assert.equal(getAgentLink("opencode", "android"), "opencode://");
  assert.equal(getAgentLink("opencode", "android", { session }), `opencode://session/${session}`);
  assert.equal(getAgentLink("opencode", "android", { mode: "new" }), "opencode://new-session");
  assert.equal(getAgentLink("opencode", "android", { mode: "last" }), "opencode://last-session");
  assert.equal(getAgentLink("opencode", "android", { session, mode: "new" }), null);
  assert.equal(getAgentLink("opencode", "android", { mode: "something-else" }), null);
  assert.equal(getAgentLink("opencode", "android", { session, server: "https://agent.example/" }), null);
  for (const badSession of ["not_a_session", "../last", "ses_x?server=wrong", "ses_x%2Ftail", "x y", "ses_x\n", "\n", "ses_K"]) {
    assert.equal(getAgentLink("opencode", "android", { session: badSession }), null, badSession);
  }
});

test("preserves the Android AppSearch URL for an OpenCode session on a saved server", () => {
  const session = "opencode://session/ses_fixture?server=676517cbf8eb";
  assert.equal(getAgentLink("opencode", "android", { session }), session);
  assert.equal(getAgentLink("opencode", "android", { session: "ses_fixture" }), "opencode://session/ses_fixture");
  assert.equal(getAgentLink("opencode", "android", { session, mode: "new" }), null);
  assert.equal(getAgentLink("opencode", "android", { session, project: "prj_fixture" }), null);
  assert.equal(getAgentLink("opencode", "android", { session, server: "https://saved.invalid" }), null);
  assert.equal(getAgentLink("opencode", "web", { session, server: "https://saved.invalid" }), null);
  for (const invalid of [
    session.replace("//session/", "//server/"),
    session.replace("//session/", "//other@session/"),
    session.replace("//session/", "//session:443/"),
    session.replace("opencode:", "https:"),
    session.replace("ses_fixture", "ses_café"),
    session.replace("ses_fixture", "ses_%63af%C3%A9"),
    session.replace("ses_fixture", "ses_x%2Ftail"),
    session.replace("ses_fixture", "ses_x/../ses_y"),
    session.replace("676517cbf8eb", "https%3A%2F%2Fsaved.invalid"),
    session.replace("676517cbf8eb", "676517CBF8EB"),
    session.replace("676517cbf8eb", "676517cbf8e"),
    `${session}&prompt=send`,
    `${session}&server=123456789abc`,
    `${session}#fragment`,
    `${session}\n`,
  ]) {
    assert.equal(getAgentLink("opencode", "android", { session: invalid }), null, invalid);
  }
});

test("opens a blank Android OpenCode draft in a project on the current paired server", () => {
  const project = "folder:/scratch/space + café & ☃ 🚀 #1";
  const link = getAgentLink("opencode", "android", { mode: "new", project });
  assert.equal(link, "opencode://new-session?project=folder%3A%2Fscratch%2Fspace%20%2B%20caf%C3%A9%20%26%20%E2%98%83%20%F0%9F%9A%80%20%231");
  assert.deepEqual([...new URL(link).searchParams], [["project", project]]);
  assert.equal(getAgentLink("opencode", "android", { mode: "new", project: "prj_fixture" }), "opencode://new-session?project=prj_fixture");
  assert.equal(getAgentLink("opencode", "android", { mode: "new", project: "" }), "opencode://new-session");
  assert.equal(getAgentLink("opencode", "android", { project }), null);
  assert.equal(getAgentLink("opencode", "android", { mode: "last", project }), null);
  assert.equal(getAgentLink("opencode", "android", { mode: "new", project, session: "ses_fixture" }), null);
  assert.equal(getAgentLink("opencode", "android", { mode: "new", project, prompt: "Send this" }), null);
  assert.equal(getAgentLink("opencode", "android", { mode: "new", project, server: "https://saved.invalid" }), null);
  assert.equal(getAgentLink("opencode", "desktop", { project, directory: "/scratch" }), null);
  for (const invalid of ["   ", "project\0", "project\n", "project\u202E", "project\uD800"]) {
    assert.equal(getAgentLink("opencode", "android", { mode: "new", project: invalid }), null, invalid);
  }
});

test("builds documented Claude Code mobile drafts and their HTTPS equivalents", () => {
  const options = { prompt: special, mode: "plan", repo: "owner/repo", branch: "feature/café" };
  const ios = new URL(getAgentLink("claude-code", "ios", options));
  assert.equal(ios.protocol, "claude:");
  assert.equal(ios.hostname, "code");
  assert.equal(ios.pathname, "/new");
  assert.deepEqual(Object.fromEntries(ios.searchParams), {
    q: special, mode: options.mode, repo: options.repo, branch: options.branch,
  });
  assert.equal(getAgentLink("claude-code", "android", options), ios.href);
  const web = new URL(getAgentLink("claude-code", "web", options));
  assert.equal(web.origin, "https://claude.ai");
  assert.equal(web.pathname, "/code/new");
  assert.equal(web.search, ios.search);
  assert.equal(web.hash, "");
  const browserOnly = new URL(getAgentLink("claude-code", "web", { ...options, browserOnly: true }));
  assert.equal(browserOnly.search, ios.search);
  assert.equal(browserOnly.hash, "#no_universal_links");
  assert.equal(getAgentLink("claude-code", "ios"), "claude://code");
  assert.equal(getAgentLink("claude-code", "web"), "https://claude.ai/code");
  assert.equal(getAgentLink("claude-code", "web", { browserOnly: true }), "https://claude.ai/code#no_universal_links");
  assert.equal(getAgentLink("claude", "web", { prompt: special, browserOnly: true }), null);
  assert.equal(getAgentLink("claude", "web", { browserOnly: true }), "https://claude.ai/new#no_universal_links");
  const chat = new URL(getAgentLink("claude", "web", { prompt: special, browserOnly: true, allowExperimental: true }));
  assert.equal(chat.searchParams.get("q"), special);
  assert.equal(chat.hash, "#no_universal_links");
  assert.equal(getAgentLink("claude-code", "android", { mode: "other" }), null);
  assert.equal(getAgentLink("claude-code", "android", { branch: "main" }), null);
  assert.equal(getAgentLink("claude-code", "ios", { folder: "/tmp/project" }), null);
});

test("opens documented Claude Code cloud session IDs and copied URLs on web and mobile", () => {
  const bases = { web: "https://claude.ai/code", ios: "claude://code", android: "claude://code" };
  for (const [platform, base] of Object.entries(bases)) {
    for (const session of ["session_01HJKLMNOPQRSTUVWXYZ", "cse_test-0123_"]) {
      assert.equal(getAgentLink("claude-code", platform, { session }), `${base}/${session}`);
      assert.equal(getAgentLink("claude-code", platform, { session, browserOnly: true }),
        `${base}/${session}${platform === "web" ? "#no_universal_links" : ""}`);
      const copiedLinks = [
        `https://claude.ai/code/${session}`,
        `https://claude.ai/code/${session}?from=cli&m=0`,
        `https://claude.ai/code/${session}#no_universal_links`,
        `claude://code/${session}`,
      ];
      for (const copied of copiedLinks) {
        assert.equal(getAgentLink("claude-code", platform, { session: copied }), `${base}/${session}`);
        assert.equal(getAgentLink("claude-code", platform, { session: copied, browserOnly: true }),
          `${base}/${session}${platform === "web" ? "#no_universal_links" : ""}`);
        assert.equal(getAgentLink("claude-code", platform, { session: copied, prompt: special }), null);
      }
      for (const draft of [{ prompt: special }, { mode: "plan" }, { repo: "owner/repo", branch: "main" }]) {
        assert.equal(getAgentLink("claude-code", platform, { session, ...draft }), null);
      }
    }
    for (const invalid of [
      "new", "sessions", "session_", "cse_", "session_./path", "session_x%2Fy", "cse_x?mode=code", "session_x#hash", "session_x\n", "cse_…",
      "http://claude.ai/code/session_x", "https://claude.ai.example/code/session_x",
      "https://claude.ai/code/session_x?token=discarded", "https://claude.ai/code/session_x#access",
      "https://claude.ai/code/%73ession_x", "https://claude.ai/code/session_x\n", "claude://code/session_x?from=cli&m=0",
    ]) {
      assert.equal(getAgentLink("claude-code", platform, { session: invalid }), null, invalid);
    }
  }
  assert.equal(getAgentLink("claude-code", "desktop", { session: "session_01HJKLMNOPQRSTUVWXYZ" }), null);
});

test("opens the OpenClaw dashboard without a prompt and encodes Hermes skill reviews", () => {
  assert.equal(getAgentLink("openclaw", "desktop"), "openclaw://dashboard");
  assert.equal(getAgentLink("openclaw", "ios"), "openclaw://dashboard");
  assert.equal(
    getAgentLink("openclaw", "ios", { prompt: "iOS link verification only." }),
    "openclaw://agent?message=iOS%20link%20verification%20only.",
  );
  assert.equal(new URL(getAgentLink("openclaw", "desktop", { prompt: special })).searchParams.get("message"), special);
  for (const skill of ["official/security/1password", "clawhub/sample-skill", "https://example.com/skill.md"]) {
    assert.equal(new URL(getHermesSkillLink(skill)).searchParams.get("identifier"), skill);
  }
  assert.equal(getHermesSkillLink("bare-name"), null);
  assert.equal(getHermesSkillLink("official/../skill"), null);
  assert.equal(getHermesSkillLink("file:///tmp/skill.md"), null);
});

test("opens the Hermes Desktop review for a curated Marketplace plugin", () => {
  const action = "plugin-install";
  const target = "hermes-workbench";
  const url = "hermes://plugin/install?catalog=hermes-workbench";
  assert.equal(getAgentLink("hermes", "desktop", { action, target }), url);
  assert.equal(getAgentRoute("hermes", "desktop", action).behavior, "confirm");
  assert.equal(getAgentLink("hermes", "desktop", { action, target: "github_app" }), "hermes://plugin/install?catalog=github_app");
  for (const invalid of ["", "open claw", "owner/repo", "https://example.com/repo", "hermes-workbench&force=true", "-hermes"]) {
    assert.equal(getAgentLink("hermes", "desktop", { action, target: invalid }), null);
  }
  assert.equal(getAgentLink("hermes", "desktop", { action, target, prompt: special }), null);
  assert.equal(getAgentLink("hermes", "web", { action, target }), null);
  for (const iconOnly of [true, false]) {
    const markup = renderToStaticMarkup(createElement(AgentLink, { agent: "hermes", platform: "desktop", options: { action, target }, iconOnly }));
    assert.ok(markup.includes(`href="${url}"`));
  }
});

test("builds OpenClaw desktop ClawHub review links for valid package names", () => {
  const actions = [
    ["plugin-install", "plugins"],
    ["skill-install", "skills"],
    ["template-install", "templates"],
  ];
  assert.deepEqual(getAgentActions("openclaw", "desktop").map(({ id }) => id), [...actions.map(([id]) => id), "install"]);
  for (const [action, family] of actions) {
    const route = getAgentRoute("openclaw", "desktop", action);
    assert.equal(route.behavior, "confirm");
    assert.equal(route.evidence, "verified");
    assert.deepEqual(route.fields, { target: "name" });
    const base = `openclaw://${family}/install?name=`;
    for (const [target, encoded] of [
      ["0", "0"],
      ["tool_1.2-3", "tool_1.2-3"],
      ["@owner.name/tool_1.2-3", "%40owner.name%2Ftool_1.2-3"],
      ["a".repeat(214), "a".repeat(214)],
      [`@a/${"b".repeat(211)}`, `%40a%2F${"b".repeat(211)}`],
    ]) {
      assert.equal(getAgentLink("openclaw", "desktop", { action, target }), base + encoded);
    }
    const options = { action, target: "@fixture/agent-link-review" };
    const href = base + "%40fixture%2Fagent-link-review";
    for (const platform of platforms.filter((platform) => platform !== "desktop")) {
      assert.equal(getAgentRoute("openclaw", platform, action), null);
      assert.equal(getAgentLink("openclaw", platform, options), null);
    }
    for (const iconOnly of [true, false]) {
      const markup = renderToStaticMarkup(createElement(AgentLink, { agent: "openclaw", platform: "desktop", options, iconOnly }));
      assert.ok(markup.includes(`href="${href}"`));
    }
    for (const target of [
      "", " tool", "tool ", "tool\n", "tool\u2028", "café", "Tool", "@Owner/tool", "@owner/Tool",
      "a/b", "@owner", "@/tool", "@owner/", "@owner/a/b", "@.owner/tool", "@owner/_tool",
      "./tool", "..", "%40owner%2Ftool", "tool@latest", "tool&name=other", "tool#fragment",
      "https://clawhub.ai/owner/plugins/tool", href, "a".repeat(215), `@a/${"b".repeat(212)}`,
    ]) {
      assert.equal(getAgentLink("openclaw", "desktop", { action, target }), null, target);
    }
    assert.equal(getAgentLink("openclaw", "desktop", { ...options, server: "https://gateway.example" }), null);
    assert.equal(getAgentLink("openclaw", "desktop", { ...options, prompt: special }), null);
  }
});

test("opens an authenticated OpenClaw browser draft in the last or specified chat", () => {
  const server = "https://gateway.example:18443/team/openclaw/";
  const session = "https://gateway.example:18443/team/openclaw/chat/link-fixture/draft/proof";
  const prompt = "Draft + & %2B 100% café ☃\nSecond line — 東京";
  const query = `?draft=${encodeURIComponent(prompt)}`;
  assert.equal(getAgentLink("openclaw", "web"), "http://127.0.0.1:18789/");
  assert.equal(getAgentLink("openclaw", "web", { prompt }), `http://127.0.0.1:18789/chat${query}`);
  assert.equal(getAgentLink("openclaw", "web", { server, prompt }), `${server}chat${query}`);
  assert.equal(getAgentLink("openclaw", "web", { server, session }), session);
  assert.equal(getAgentLink("openclaw", "web", { server, session, prompt }), `${session}${query}`);
  assert.equal(getAgentLink("openclaw", "android", { server, session, prompt }), `${session}${query}`);
  assert.equal(getAgentLink("openclaw", "android", { prompt }), null);
  for (const invalid of [
    "https://gateway.example:18443/team/other/chat/main",
    "https://other.example:18443/team/openclaw/chat/main",
    "https://gateway.example:18443/team/openclaw/chat/",
    `${session}?token=private`, `${session}#token=private`, "openclaw://dashboard",
    "/team/openclaw/chat/main",
  ]) assert.equal(getAgentLink("openclaw", "web", { server, session: invalid, prompt }), null, invalid);
});

test("preserves OpenClaw dashboard, focus, and gallery links on the configured Gateway", () => {
  const server = "https://gateway.example:18443/team/openclaw/";
  const sessionId = "link-fixture/draft/proof";
  const dashboard = server + "dashboard/" + sessionId;
  const focus = server + "focus/dashboard/" + sessionId;
  const gallery = server + "chat/" + sessionId + "?dashboard=expanded";
  for (const platform of ["web", "android"]) {
    for (const session of [dashboard, focus, gallery, server + "dashboard/link-fixture"]) {
      const options = { server, session };
      assert.equal(getAgentLink("openclaw", platform, options), session);
      for (const iconOnly of [true, false]) {
        const markup = renderToStaticMarkup(createElement(AgentLink, { agent: "openclaw", platform, options, iconOnly }));
        assert.ok(markup.includes(`href="${session}"`));
      }
    }
    assert.equal(getAgentLink("openclaw", platform, { server, session: ` ${gallery} ` }), gallery);
    const draft = encodeURIComponent(special);
    assert.equal(getAgentLink("openclaw", platform, { server, session: dashboard, prompt: special }), dashboard + "?draft=" + draft);
    assert.equal(getAgentLink("openclaw", platform, { server, session: gallery, prompt: special }), dashboard + "?draft=" + draft);
    assert.equal(getAgentLink("openclaw", platform, { server, session: focus, prompt: special }), null);
    for (const session of [
      dashboard.replace("/team/openclaw/", "/team/openclaw-other/"),
      focus.replace("gateway.example", "untrusted.example"),
      server + "focus/dashboard", server + "focus/chat/" + sessionId, server + "dashboards/" + sessionId,
      dashboard + "?dashboard=expanded", gallery + "&token=private", gallery + "#credential",
      gallery.replace("dashboard=expanded", "dashboard=collapsed"),
      gallery.replace("dashboard=expanded", "token=private&dashboard=expanded"),
    ]) assert.equal(getAgentLink("openclaw", platform, { server, session }), null, session);
  }
});

test("opens read-only OpenClaw Beam transcripts on the configured Gateway", () => {
  const server = "https://gateway.example.com/openclaw/";
  const beamId = "0123456789abcdef02468ace13579bdf";
  for (const platform of ["web", "android"]) {
    for (const target of [beamId, `fixture-title-${beamId.slice(0, 12)}`, `old-title-${beamId.slice(0, 16)}`]) {
      const session = `${server}beam/${target}`;
      assert.equal(getAgentLink("openclaw", platform, { server, session }), session);
      assert.equal(getAgentLink("openclaw", platform, { server, session, prompt: "" }), session);
      assert.equal(getAgentLink("openclaw", platform, { server, session, prompt: special }), null);
    }
    for (const invalid of [
      `${server}beam/${beamId.slice(0, 11)}`, `${server}beam/${beamId.toUpperCase()}`, `${server}beam/${beamId}a`,
      `${server}beam/${beamId}/extra`, `${server}beam/${beamId}?dashboard=expanded`, `${server}beam/${beamId}?token=secret`,
      `${server}beam/${beamId}#extra`, `${server}beam/${"z".repeat(49)}-${beamId}`,
      `https://gateway.example.com/beam/${beamId}`, `https://another.example/openclaw/beam/${beamId}`,
    ]) {
      assert.equal(getAgentLink("openclaw", platform, { server, session: invalid }), null);
    }
  }
});

test("opens the OpenClaw macOS Gateway review with an uncredentialed HTTPS address", () => {
  const server = "https://gateway.example:18443/a+b/%25/openclaw/";
  const href = getAgentLink("openclaw", "desktop", { server });
  const gateway = new URL(href);
  assert.equal(gateway.protocol, "openclaw:");
  assert.equal(gateway.host, "gateway");
  assert.equal(gateway.pathname, "/add");
  assert.deepEqual([...gateway.searchParams], [["url", server]]);
  const gatewayName = "Research + équipe & name=west";
  const namedGateway = new URL(getAgentLink("openclaw", "desktop", { server, gatewayName: `  ${gatewayName}  ` }));
  assert.deepEqual([...namedGateway.searchParams], [["url", server], ["name", gatewayName]]);
  assert.equal(getAgentLink("openclaw", "desktop", { server, gatewayName: " " }), href);
  assert.equal(getAgentLink("openclaw", "desktop", { gatewayName }), null);
  assert.equal(getAgentLink("openclaw", "ios", { server, gatewayName }), null);
  assert.equal(getAgentLink("openclaw", "desktop", { server, gatewayName, prompt: special }), null);
  assert.equal(getAgentRoute("openclaw", "desktop").serverBehavior, "confirm");
  assert.equal(getAgentLink("openclaw", "desktop", { server, prompt: special }), null);
  for (const invalid of [
    "http://gateway.example/",
    "https:/gateway.example/",
    "https:///gateway.example/",
    "https://gateway.example:0/",
    "https://gateway.example:65536/",
    "https://person:token@gateway.example/",
    "https://@gateway.example/",
    "https://gateway.example/?",
    "https://gateway.example/?token=secret",
    "https://gateway.example/#",
    "https://gateway.example/#secret",
    "https://gate\nway.example/",
    "https://gateway.example\\path",
  ]) {
    assert.equal(getAgentLink("openclaw", "desktop", { server: invalid }), null, invalid);
  }
});

test("stages OpenClaw iOS Gateway setup with a host, explicit port, and TLS setting", () => {
  const gateway = "openclaw://gateway";
  assert.equal(
    getAgentLink("openclaw", "ios", { server: "https://gateway.example.invalid:18443/" }),
    `${gateway}?host=gateway.example.invalid&port=18443&tls=1`,
  );
  assert.equal(
    getAgentLink("openclaw", "ios", { server: "wss://gateway.example.invalid" }),
    `${gateway}?host=gateway.example.invalid&port=443&tls=1`,
  );
  assert.equal(
    getAgentLink("openclaw", "ios", { server: "https://[2001:db8::1]:65535" }),
    `${gateway}?host=2001%3Adb8%3A%3A1&port=65535&tls=1`,
  );
  assert.equal(
    getAgentLink("openclaw", "ios", { server: "http://localhost:80" }),
    `${gateway}?host=localhost&port=80&tls=0`,
  );
  assert.equal(
    getAgentLink("openclaw", "ios", { server: "ws://studio.local" }),
    `${gateway}?host=studio.local&port=18789&tls=0`,
  );
  for (const server of [
    "ws://10.12.0.2:18789", "http://172.31.0.1", "ws://192.168.0.10", "ws://169.254.20.1",
    "ws://127.2.3.4", "ws://[::1]", "ws://[::ffff:127.0.0.1]", "ws://[fd00::5]", "ws://[feb0::2]",
  ]) {
    assert.equal(new URL(getAgentLink("openclaw", "ios", { server })).searchParams.get("tls"), "0", server);
  }
  for (const server of [
    "https://gateway.example.invalid:0/", "https://gateway.example.invalid:65536/",
    "http://gateway.example.invalid/", "ws://100.64.0.1/", "ws://172.32.0.1/",
    "http://10.0.example/", "http://127.0.0.1.example/", "ws://[2001:db8::1]/",
    "https://gateway.example.invalid/openclaw/", "https://gateway.example.invalid/path/..",
    "https://person:secret@gateway.example.invalid/", "https://@gateway.example.invalid/",
    "https://gateway.example.invalid/?", "https://gateway.example.invalid/#",
    "https://gateway.example.invalid/?token=secret", "https://gateway.example.invalid/#secret",
  ]) {
    assert.equal(getAgentLink("openclaw", "ios", { server }), null, server);
  }
  assert.equal(getAgentLink("openclaw", "ios", { server: "https://gateway.example.invalid", prompt: special }), null);
  assert.equal(getAgentLink("openclaw", "desktop", { server: "wss://gateway.example.invalid" }), null);
});

test("opens Claude Code in VS Code with an optional draft and session", () => {
  const base = "vscode://anthropic.claude-code/open";
  const session = "12345678-1234-4234-9234-123456789abc";
  const prompt = `${special} Keep %2B and 100%.`;
  assert.equal(getAgentLink("claude-code", "vscode"), base);
  assert.equal(getAgentLink("claude-code", "vscode", { session }), `${base}?session=${session}`);
  const uri = getAgentLink("claude-code", "vscode", { prompt, session });
  assert.equal(uri, `${base}?prompt=${encodeURIComponent(encodeURIComponent(prompt))}&session=${session}`);
  const parameters = new URLSearchParams(decodeURIComponent(new URL(uri).search.slice(1)));
  assert.equal(parameters.get("prompt"), prompt);
  assert.equal(parameters.get("session"), session);
  assert.equal(getAgentLink("claude-code", "vscode", { cwd: "/tmp/project" }), null);
  for (const invalid of ["./a", "a\\b", "a..b", "a\u0000b"]) {
    assert.equal(getAgentLink("claude-code", "vscode", { session: invalid }), null);
  }
});

test("opens existing desktop chats with the provider's session UUID route", () => {
  const session = "12345678-1234-4234-9234-123456789abc";
  const bases = {
    claude: "claude://claude.ai/chat",
    chatgpt: "codex://threads",
    codex: "codex://threads",
  };
  for (const [agent, base] of Object.entries(bases)) {
    assert.equal(getAgentLink(agent, "desktop", { session }), `${base}/${session}`);
    assert.equal(getAgentRoute(agent, "desktop").sessionUrl, base);
    assert.equal(getAgentLink(agent, "desktop", { session, prompt: special }), null);
    assert.equal(getAgentLink(agent, "ios", { session }), null);
    for (const invalid of ["new", "wake", "local_chat-1", "/", "session?mode=chat", "id#fragment", "%2F", `${session}\n`, "…"]) {
      assert.equal(getAgentLink(agent, "desktop", { session: invalid }), null);
    }
  }
  assert.equal(getAgentLink("codex", "desktop", { session, path: "/tmp/project" }), null);
  assert.equal(getAgentLink("codex", "desktop", { session, originUrl: "https://github.com/owner/repo" }), null);
  assert.equal(getAgentLink("codex", "desktop", { prompt: "Existing new-chat behavior" }), "codex://new?prompt=Existing%20new-chat%20behavior");
});

test("opens saved Claude chats and projects without changing their destination", () => {
  const id = "00000000-0000-4000-8000-000000000081";
  for (const [action, path] of [["existing-chat", "chat"], ["project", "project"]]) {
    const web = `https://claude.ai/${path}/${id}`;
    const desktop = `claude://claude.ai/${path}/${id}`;
    for (const platform of ["web", "desktop", "ios", "android"]) {
      const expected = platform === "desktop" ? desktop : web + (platform === "web" ? "#no_universal_links" : "");
      for (const target of [id, web, desktop, web + "/", web + "#no_universal_links"]) {
        assert.equal(getAgentLink("claude", platform, { action, target }), expected);
      }
      for (const iconOnly of [true, false]) {
        const options = { action, target: web };
        const markup = renderToStaticMarkup(createElement(AgentLink, { agent: "claude", platform, options, iconOnly }));
        assert.ok(markup.includes(`href="${expected}"`));
      }
      for (const target of [
        "", "wrong-id", web.replace("https://", "http://"), web.replace("claude.ai", "claude.ai.example"),
        web.replace("https://", "https://name@"), web.replace(`/${path}/`, `/extra/../${path}/`),
        web + "?token=test", web + "#other", web + "/extra", `https://claude.ai/share/${id}`,
      ]) assert.equal(getAgentLink("claude", platform, { action, target }), null, target);
      assert.equal(getAgentLink("claude", platform, { action, target: id, prompt: special }), null);
    }
  }
  assert.equal(getAgentLink("claude", "desktop", { session: id }), `claude://claude.ai/chat/${id}`);
});

test("keeps the Cowork session ID and preserves browser-only routing", () => {
  const action = "cowork-session";
  for (const id of ["session_agent_deeplinks_fixture_00000082", "cse_agent_deeplinks_fixture_00000083"]) {
    const target = `https://claude.ai/cowork/${id}`;
    for (const platform of ["web", "ios", "android"]) {
      const href = target + (platform === "web" ? "#no_universal_links" : "");
      assert.equal(getAgentLink("claude", platform, { action, target: id }), href);
      assert.equal(getAgentLink("claude", platform, { action, target }), href);
      for (const invalid of ["session_", "new", `https://claude.ai/code/${id}`, `claude://cowork/${id}`, target + "?q=send"]) {
        assert.equal(getAgentLink("claude", platform, { action, target: invalid }), null);
      }
    }
    assert.equal(getAgentLink("claude", "desktop", { action, target }), null);
  }
});

test("preserves copied local and remote thread links on ChatGPT and Codex Desktop", () => {
  const session = "12345678-1234-4234-9234-123456789abc";
  const local = `codex://threads/${session}`;
  const hostId = "remote-ssh-discovered:fixture-host";
  const remote = `${local}?${new URLSearchParams({ hostId })}`;
  const opaque = `${local}?${new URLSearchParams({ hostId: "remote-ssh-codex-managed:a~b%3Aname*" })}`;
  const rejected = [
    `${local}/`,
    `${local}\n`,
    `${local}#fragment`,
    `${local}?mode=chat`,
    "codex://threads/new",
    `${local}?hostId=local`,
    `${local}?hostId=`,
    `${local}?hostId=first&hostId=second`,
    `${remote}&threadAccess=shared`,
    `${remote}&prompt=ignored`,
    `${remote}#fragment`,
    `${remote}/extra`,
    `${local}?hostId=one%2Ftwo`,
    `${local}?hostId=one+two`,
    `${local}?hostId=one%ZZ`,
    `${local}?hostId=remote-ssh-discovered:fixture-host`,
    `${local}?hostId=%09`,
    `${local}?hostId=someone%40another-host`,
    `${remote}\n`,
    remote.replace("/threads/", "/threads/extra/"),
    remote.replace("codex://", "https://chatgpt.com/"),
  ];
  for (const agent of ["codex", "chatgpt"]) {
    assert.equal(getAgentLink(agent, "desktop", { session }), local);
    assert.equal(getAgentLink(agent, "desktop", { session: local }), local);
    assert.equal(getAgentLink(agent, "desktop", { session: remote }), remote);
    assert.equal(getAgentLink(agent, "desktop", { session: opaque }), opaque);
    assert.equal(new URL(remote).searchParams.get("hostId"), hostId);
    assert.equal(getAgentLink(agent, "desktop", { session: remote, prompt: special }), null);
    assert.equal(getAgentLink(agent, "desktop", { session: remote, path: "/tmp/project" }), null);
    for (const value of rejected) {
      assert.equal(getAgentLink(agent, "desktop", { session: value }), null, value);
    }
    for (const platform of ["web", "ios", "android", "cli", "vscode"]) {
      assert.equal(getAgentLink(agent, platform, { session: local }), null);
      assert.equal(getAgentLink(agent, platform, { session: remote }), null);
    }
  }
  assert.equal(getAgentLink("claude", "desktop", { session: remote }), null);
  assert.equal(getAgentLink("codex", "desktop", { prompt: special }), `codex://new?prompt=${encodeURIComponent(special)}`);
});

test("opens an existing Cursor Cloud Agent and preserves team URLs", () => {
  const cloudAgent = "bc-8da7657c-0caf-49d1-8a21-81e0761b0eb0";
  const agentUrl = `https://cursor.com/agents/${cloudAgent}`;
  const teamUrl = `https://cursor.com/t/team-qa/agents/${cloudAgent}`;
  const native = `cursor://anysphere.cursor-deeplink/background-agent?bcId=${cloudAgent}`;
  for (const platform of ["web", "desktop", "ios", "android"]) {
    for (const [input, output] of [[cloudAgent, agentUrl], [agentUrl, agentUrl], [teamUrl + "/?s=test#tracking", teamUrl]]) {
      assert.equal(getAgentLink("cursor", platform, { cloudAgent: input }), platform === "desktop" ? native : output);
      assert.equal(getAgentLink("cursor", platform, { cloudAgent: input, prompt: special }), null);
    }
    for (const input of ["bc-", "bc-1234", `${cloudAgent}\n`, `https://cursor.com.evil.test/agents/${cloudAgent}`,
      `https://cursor.com@evil.test/agents/${cloudAgent}`, `https://cursor.com/t/../agents/${cloudAgent}`, `${agentUrl}/extra`]) {
      assert.equal(getAgentLink("cursor", platform, { cloudAgent: input }), null, input);
    }
  }
  assert.equal(getAgentLink("cursor", "desktop"), null);
  assert.equal(getAgentLink("cursor", "web"), "https://cursor.com/agents");
  assert.equal(getAgentLink("cursor", "ios"), "https://cursor.com/agents");
  assert.equal(getAgentLink("cursor", "android"), "https://cursor.com/agents");
});

test("opens Codex cloud tasks from CLI IDs and first-party URLs", () => {
  const id = "task_i_05c25d340000445599000123abc9d001";
  const legacy = `https://chatgpt.com/codex/tasks/${id}`;
  const current = "https://chatgpt.com/codex/cloud/tasks/34b77f4f-f3a9-4866-bf9b-31fcd282d693";
  for (const platform of ["web", "ios", "android"]) {
    for (const [task, expected] of [
      [id, legacy], [legacy, legacy], [current + "?ref=source#context", current],
      ["https://chatgpt.com/app/codex/tasks/" + id, legacy],
    ]) {
      assert.equal(getAgentLink("codex", platform, { task }), expected);
      assert.equal(getAgentLink("codex", platform, { task, browserOnly: true }),
        expected + (platform === "web" ? "#no_universal_links" : ""));
      assert.equal(getAgentLink("codex", platform, { task, prompt: special }), null);
    }
    for (const task of ["task_", "new", "task_bad/path", "task_x%2Fy", "task_x\n", "https://chatgpt.com.evil.test/codex/tasks/" + id,
      "https://chatgpt.com@evil.test/codex/tasks/" + id, "https://chatgpt.com/codex/tasks/../" + id,
      "https://chatgpt.com/codex/tasks/" + id + "/extra"]) {
      assert.equal(getAgentLink("codex", platform, { task }), null, task);
    }
  }
  assert.equal(getAgentLink("codex", "desktop", { task: id }), null);
  assert.equal(getAgentLink("codex", "web"), "https://chatgpt.com/codex");
  assert.equal(getAgentLink("codex", "ios"), "https://chatgpt.com/app/codex");
  assert.equal(getAgentLink("codex", "android"), "https://chatgpt.com/app/codex");
});

test("builds GitHub Copilot draft links and validates their session context", () => {
  const options = { prompt: special, repo: "owner/repo", pr: "123", mode: "interactive" };
  const native = `ghapp://session/new?prompt=${encodeURIComponent(special)}&repo=owner%2Frepo&pr=123&mode=interactive`;
  assert.equal(getAgentLink("github-copilot", "desktop", options), native);
  assert.equal(getAgentLink("github-copilot", "web", options),
    `https://github.com/copilot/app/launch?open=${encodeURIComponent(native)}`);
  assert.equal(getAgentLink("github-copilot", "web"), "https://github.com/copilot");
  assert.equal(getAgentLink("github-copilot", "desktop"), null);
  assert.equal(getAgentLink("github-copilot", "desktop", { repo: "owner/repo", branch: "topic/launch" }),
    "ghapp://session/new?repo=owner%2Frepo&branch=topic%2Flaunch");
  assert.equal(getAgentLink("github-copilot", "desktop", { customAgent: "Review agent" }),
    "ghapp://session/new?agent=Review%20agent");
  for (const invalid of [
    { ...options, branch: "main" },
    { prompt: special, branch: "main" },
    { prompt: special, pr: "123" },
    { ...options, pr: "0" },
    { ...options, pr: "9".repeat(25) },
    { ...options, customAgent: "Reviewer" },
    { ...options, mode: "code" },
    { mode: "plan", customAgent: " " },
  ]) {
    assert.equal(getAgentLink("github-copilot", "desktop", invalid), null);
    assert.equal(getAgentLink("github-copilot", "web", invalid), null);
  }
  const decodeVSCodeQuery = (url) => new URLSearchParams(decodeURIComponent(new URL(url).search.slice(1)));
  for (const workspace of ["file:///tmp/QA%20folder", "file://server/share/a", "vscode-remote://ssh-remote+host/work"]) {
    const uri = getAgentLink("github-copilot", "vscode", { prompt: special, workspace });
    assert.equal(uri, `vscode://agents/new?prompt=${encodeURIComponent(encodeURIComponent(special))}&workspace=${encodeURIComponent(encodeURIComponent(workspace))}`);
    const decoded = decodeVSCodeQuery(uri);
    assert.equal(decoded.get("prompt"), special);
    assert.equal(decoded.get("workspace"), workspace);
  }
  assert.equal(getAgentLink("github-copilot", "vscode"), null);
  assert.equal(getAgentLink("github-copilot", "vscode", { workspace: "file:///tmp/QA" }), null);
  assert.equal(getAgentLink("github-copilot", "vscode", { prompt: special, workspace: " file:///tmp/QA" }), null);
  assert.equal(getAgentLink("github-copilot", "vscode", { prompt: special, workspace: "file:relative" }), null);
  assert.equal(getAgentLink("github-copilot", "vscode", { prompt: special, workspace: "https://example.com/project" }), null);
  assert.equal(getAgentLink("github-copilot", "vscode", { prompt: special, workspace: "file:///tmp/QA?query=1" }), null);
  const unescapedWorkspace = getAgentLink("github-copilot", "vscode", { prompt: special, workspace: "file:///tmp/QA folder" });
  assert.equal(decodeVSCodeQuery(unescapedWorkspace).get("workspace"), "file:///tmp/QA%20folder");
  assert.equal(getAgentLink("claude-code", "ios", { prompt: special, mode: "autopilot" }), null);
});

test("opens the versioned ZCode Remote Control viewer on browser surfaces", () => {
  for (const platform of ["web", "ios", "android"]) {
    assert.equal(getAgentLink("zcode", platform), "https://zcode.z.ai/remote/v4?app_version=4.0.0");
    assert.equal(getAgentLink("zcode", platform, { prompt: special }), null);
  }
});

test("opens Kimi Code workspaces and configured browser clients", () => {
  const directory = "/tmp/Workspace + & café #%";
  const href = getAgentLink("kimi-code", "desktop", { directory });
  assert.equal(href, `kimi-code://open?root=${encodeURIComponent(directory)}&new=1`);
  const windows = "C:\\Workspace + & café";
  assert.equal(new URL(getAgentLink("kimi-code", "desktop", { directory: windows })).searchParams.get("root"), windows);
  assert.equal(getAgentLink("kimi-code", "desktop", { directory: "relative" }), null);
  assert.equal(getAgentLink("kimi-code", "desktop", { directory, prompt: special }), null);
  assert.equal(getAgentLink("kimi-code", "desktop"), null);
  const server = "https://code-rc.kimi.ai/devices/qa-device/";
  for (const platform of ["web", "ios", "android"]) {
    assert.equal(getAgentLink("kimi-code", platform), "https://code-rc.kimi.ai/");
    assert.equal(getAgentLink("kimi-code", platform, { server: "http://127.0.0.1:58627" }), "http://127.0.0.1:58627/");
    assert.equal(getAgentLink("kimi-code", platform, { server }), server);
    assert.equal(getAgentLink("kimi-code", platform, { server: `${server}#token=private` }), null);
    assert.equal(getAgentLink("kimi-code", platform, { server: `${server}?token=private` }), null);
  }
});

test("opens an existing local Kimi Code Desktop session from an ID or copied link", () => {
  const action = "existing-chat";
  const id = "QA_session-0123";
  const href = `kimi-code://sessions/${id}`;
  for (const target of [id, href, `KIMI-CODE://SESSIONS/${id}`, "A".repeat(128)]) {
    const expected = target.length === 128 ? `kimi-code://sessions/${target}` : href;
    assert.equal(getAgentLink("kimi-code", "desktop", { action, target }), expected);
  }
  for (const target of [
    "", "A".repeat(129), "session id", "séance", "../session", "id\n", "id\u200b",
    href + "/", href + "?extra=1", href + "?", href + "#", href + "#extra",
    "kimi-code://sessions/%51A", "kimi-code://other/" + id, "kimi-code://user@sessions/" + id,
    "https://code-rc.kimi.ai/sessions/" + id,
  ]) assert.equal(getAgentLink("kimi-code", "desktop", { action, target }), null, target);
  for (const platform of ["web", "ios", "android"]) {
    assert.equal(getAgentLink("kimi-code", platform, { action, target: id }), null);
  }
  assert.equal(getAgentLink("kimi-code", "desktop", { action, target: id, prompt: special }), null);
  assert.equal(getAgentLink("kimi-code", "desktop", { action, target: id, directory: "/tmp/project" }), null);
});

test("builds ChatGPT sidebar app links for the documented surfaces", () => {
  const id = "plugin_asdk_app_6abadab6e7d881919e7491d52c7846e8";
  const target = `https://chatgpt.com/plugins/${id}?open_in_app`;
  const appPath = "/parts/part_joystick?label=café + A&B";
  const options = { action: "app", target, tool: "cad.browse", appPath };
  for (const [platform, base] of [
    ["web", "https://chatgpt.com/plugins/"],
    ["desktop", "codex://plugins/"],
    ["ios", "chatgpt://plugins/"],
  ]) {
    const href = getAgentLink("chatgpt", platform, options);
    assert.equal(href, `${base}${id}/app/cad.browse?path=${encodeURIComponent(appPath)}`);
    assert.equal(new URL(href).searchParams.get("path"), appPath);
    assert.equal(getAgentRoute("chatgpt", platform, "app").behavior, "launch");
  }
  assert.equal(getAgentLink("chatgpt", "desktop", { action: "app", target: "my-plugin", tool: "parts/library", marketplace: "my-market" }),
    "codex://plugins/my-plugin@my-market/app/parts%2Flibrary");
  assert.equal(getAgentLink("chatgpt", "web", { ...options, marketplace: "my-market" }), null);
  assert.equal(getAgentLink("chatgpt", "android", options), null);
  assert.equal(getAgentLink("chatgpt", "web", { action: "app", target }), null);
  assert.equal(getAgentLink("chatgpt", "web", { ...options, prompt: special }), null);
  assert.equal(getAgentLink("chatgpt", "web", { ...options, target: "https://chatgpt.com.example/plugins/example" }), null);
  assert.equal(getAgentLink("chatgpt", "web", { ...options, target: "plugin%2Fid" }), null);
  assert.equal(getAgentLink("chatgpt", "web", { ...options, tool: ".." }), null);
  for (const invalid of ["https://example.com", "//example.com", "/\\example.com", "/path#fragment", "/\npath"]) {
    assert.equal(getAgentLink("chatgpt", "web", { ...options, appPath: invalid }), null);
  }
  assert.equal(getAgentLink("chatgpt", "web", { action: "plugin", target }), `https://chatgpt.com/plugins/${id}`);
});

test("prefills a Codex plugin mention in an unsent message and opens explicit install routes", () => {
  const target = "openai-developers@openai-curated";
  const detail = `codex://plugins/${target}`;
  for (const agent of ["codex", "chatgpt"]) {
    const href = getAgentLink(agent, "desktop", { action: "plugin-chat", target: `${detail}?source=manage`, prompt: special });
    assert.equal(new URL(href).searchParams.get("prompt"), `[@openai-developers](plugin://${target}) ${special}`);
    assert.match(href, /^codex:\/\/new\?prompt=/u);
    assert.equal(getAgentLink(agent, "desktop", { action: "plugin-chat", target }), null);
    assert.equal(getAgentLink(agent, "desktop", { action: "plugin", target }), detail);
    assert.equal(getAgentLink(agent, "desktop", { action: "plugin-install", target: "openai-developers", marketplace: "openai-curated" }),
      "codex://plugins/install/openai-developers?marketplace=openai-curated");
  }
  assert.equal(getAgentLink("codex", "web", { action: "plugin-chat", target, prompt: special }), null);
  assert.equal(getAgentLink("codex", "desktop", { action: "plugin-chat", target: "bad](https://example.com)", prompt: special }), null);
});

test("opens a local Codex plugin’s detail or share flow from an absolute marketplace path", () => {
  const options = { action: "local-plugin", target: "my-plugin", marketplacePath: "/Users/example/Market é & #%2F/.agents/plugins/marketplace.json" };
  const expected = `codex://plugins/${options.target}?marketplacePath=${encodeURIComponent(options.marketplacePath)}`;
  for (const agent of ["codex", "chatgpt"]) {
    assert.equal(getAgentLink(agent, "desktop", options), expected);
    assert.equal(getAgentLink(agent, "desktop", { ...options, mode: "share" }), `${expected}&mode=share`);
    const marketplacePath = String.raw`C:\Local Market\marketplace.json`;
    assert.equal(new URL(getAgentLink(agent, "desktop", { ...options, marketplacePath })).searchParams.get("marketplacePath"), marketplacePath);
    assert.equal(getAgentLink(agent, "web", options), null);
    assert.equal(getAgentLink(agent, "ios", options), null);
  }
  for (const marketplacePath of [undefined, "marketplace.json", "C:marketplace.json", "//server/share/marketplace.json",
    "https://example.com/marketplace.json", "/repo/../marketplace.json", "/repo/other.json", "/bad\npath/marketplace.json"]) {
    assert.equal(getAgentLink("codex", "desktop", { ...options, marketplacePath }), null);
  }
  for (const target of ["", "foo@marketplace", "../plugin", "my%2Fplugin"]) {
    assert.equal(getAgentLink("codex", "desktop", { ...options, target }), null);
  }
  assert.equal(getAgentLink("codex", "desktop", { ...options, mode: "install" }), null);
});

test("opens a Codex desktop pet install review with an HTTPS sprite sheet", () => {
  const imageUrl = "https://example.com/pet%20cat.webp?theme=dark&variant=2";
  const target = "Review Cat + café";
  const options = { action: "pet-install", target, imageUrl };
  const uri = `codex://pets/install?name=${encodeURIComponent(target)}&imageUrl=${encodeURIComponent(imageUrl)}`;
  for (const agent of ["codex", "chatgpt"]) {
    assert.equal(getAgentLink(agent, "desktop", options), uri);
    assert.equal(getAgentRoute(agent, "desktop", "pet-install").behavior, "confirm");
    for (const spriteVersionNumber of ["1", "2"]) {
      assert.equal(getAgentLink(agent, "desktop", { ...options, description: special, spriteVersionNumber }),
        `${uri}&description=${encodeURIComponent(special)}&spriteVersionNumber=${spriteVersionNumber}`);
    }
    for (const platform of ["web", "ios", "android", "cli"]) assert.equal(getAgentLink(agent, platform, options), null);
  }
  for (const bad of [undefined, "http://example.com/pet.webp", "https:/example.com/pet.webp", "https:///example.com/pet.webp",
    "https://name@example.com/pet.webp", "https://example.com/a b.webp", "https://example.com/\npet.webp",
    "https://example.com\\a.webp", "data:image/webp;base64,QQ=="]) {
    assert.equal(getAgentLink("codex", "desktop", { ...options, imageUrl: bad }), null);
  }
  assert.equal(getAgentLink("codex", "desktop", { ...options, target: " " }), null);
  assert.equal(getAgentLink("codex", "desktop", { ...options, spriteVersionNumber: "3" }), null);
});

test("builds a ChatGPT Work plugin draft and a separate install review", () => {
  const id = "Plugin_60db802073a48191b7256d1c268d7a47";
  const target = `https://chatgpt.com/plugins/${id}`;
  const options = { action: "plugin-chat", target, prompt: special };
  const href = getAgentLink("chatgpt", "web", options);
  assert.equal(href, `${target}?install&prompt=${encodeURIComponent(special)}&surface=work`);
  assert.equal(getAgentRoute("chatgpt", "web", "plugin-chat").behavior, "draft");
  assert.equal(getAgentLink("chatgpt", "web", { action: "plugin-chat", target }), null);
  assert.equal(getAgentLink("chatgpt", "web", { action: "plugin-install", target }), `${target}?install`);
  assert.equal(getAgentLink("chatgpt", "web", { action: "plugin-install", target, prompt: special }), null);
});

test("builds provider-specific plugin, skill and shared-assistant destinations", () => {
  const cases = [
    ["grok-bot", "web", { action: "plugin", target: "9007199254740993" }, "https://x.ai/bot/plugin/9007199254740993"],
    ["grok-bot", "ios", { action: "team-plugin", target: "grokbot://app/v1/plugin/add?id=456" }, "grokbot://app/v1/plugin/add?id=456"],
    ["antigravity", "web", { action: "marketplace" }, "https://antigravity.google/docs/marketplace/#browse-marketplace-plugins"],
    ["antigravity", "desktop", { action: "marketplace" }, "antigravity://customizations/marketplaces"],
    ["antigravity", "web", { action: "plugin", target: "firebase" }, "https://antigravity.google/docs/marketplace/?plugin=firebase#browse-marketplace-plugins"],
    ["antigravity", "desktop", { action: "plugin", target: "stripe", marketplace: "antigravity-plugins-partners" }, "antigravity://plugin/stripe?marketplace=antigravity-plugins-partners"],
    ["antigravity", "desktop", { action: "skill", target: "sample", marketplace: "antigravity-plugins-partners" }, "antigravity://customizations/marketplaces/antigravity-plugins-partners/skills/sample"],
    ["claude", "desktop", { action: "plugin-install", target: "slack", marketplace: "anthropics/knowledge-work-plugins" }, "https://claude.ai/desktop/customize/plugins/new?marketplace=anthropics%2Fknowledge-work-plugins&plugin=slack"],
    ["claude", "web", { action: "plugin", target: "268ba6b9-a27c-4bc8-9dc2-2a0b5ab79bfb@anthropic-plugin-directory" }, "https://claude.ai/customize/plugins/id/268ba6b9-a27c-4bc8-9dc2-2a0b5ab79bfb%40anthropic-plugin-directory"],
    ["claude", "web", { action: "connector", target: "https://claude.ai/directory/ringcentral-chat" }, "https://claude.ai/directory/ringcentral-chat"],
    ["cursor", "web", { action: "plugin", target: "cursor/google-drive" }, "https://cursor.com/marketplace/cursor/google-drive"],
    ["hermes", "desktop", { action: "skill-install", target: "official/security/1password" }, getHermesSkillLink("official/security/1password")],
    ["chatgpt", "web", { action: "custom-gpt", target: "https://chatgpt.com/g/g-1234-sample" }, "https://chatgpt.com/g/g-1234-sample"],
    ["gemini", "web", { action: "gem", target: "gem-id" }, "https://gemini.google.com/gem/gem-id"],
    ["perplexity", "ios", { action: "project", target: "https://www.perplexity.ai/collections/sample-Project.Id" }, "https://www.perplexity.ai/collections/sample-Project.Id"],
  ];
  for (const [agent, platform, options, url] of cases) {
    assert.equal(getAgentLink(agent, platform, options), url, `${agent}/${platform}/${options.action}`);
  }
  assert.equal(getAgentLink("grok-bot", "desktop", { action: "team-plugin", target: "grokbot://other/v1/plugin/add?id=456" }), null);
  assert.equal(getAgentLink("cursor", "web", { action: "plugin", target: "cursor/../x" }), null);
  assert.equal(getAgentLink("gemini", "web", { action: "gem", target: "https://elsewhere.example/gem/id" }), null);
  assert.equal(getAgentLink("perplexity", "web", { action: "project", target: "https://www.perplexity.ai/search/anything" }), null);
});

test("opens Grok Bot Marketplace pages without invoking template import", () => {
  const base = "https://grok.com/marketplace";
  const legacy = "https://x.ai/bot/marketplace";
  const query = "?stay_in_browser=true";
  const action = "bot-marketplace";
  for (const platform of ["web", "ios", "android"]) {
    assert.equal(getAgentLink("grok-bot", platform, { action }), `${base}${query}`);
    for (const origin of [base, legacy]) {
      assert.equal(getAgentLink("grok-bot", platform, { action, target: `${origin}/?ref=inert#drop` }), `${base}${query}`);
    }
    for (const page of ["engineering", "bots/projects-manager"]) {
      const expected = `${base}/${page}${query}`;
      for (const target of [page, `${base}/${page}/?ref=inert#drop`, `${legacy}/${page}?stay_in_browser=false`]) {
        const options = { action, target };
        assert.equal(getAgentLink("grok-bot", platform, options), expected);
        for (const iconOnly of [true, false]) {
          const markup = renderToStaticMarkup(createElement(AgentLink, { agent: "grok-bot", platform, options, iconOnly }));
          assert.ok(markup.includes(`href="${expected}"`));
        }
        assert.equal(getAgentLink("grok-bot", platform, { ...options, prompt: special }), null);
      }
    }
    for (const target of ["bots", "bots/../engineering", "bots/has%2Fslash", "https://x.ai/bot/AZKaQOsjrAa51Nb4xvTur",
      "https://unrelated@example.com/bot/marketplace/engineering", "https://x.ai.example/bot/marketplace/engineering",
      "https://grok.com/bot/marketplace/engineering", "https://grok.com.example/marketplace/engineering",
      "https://elsewhere@grok.com/marketplace/engineering", `${base}/bots/has%2Fslash`]) {
      assert.equal(getAgentLink("grok-bot", platform, { action, target }), null);
    }
  }
  assert.equal(getAgentRoute("grok-bot", "desktop", action), null);
});

test("opens the official Hermes Desktop download page from web and desktop", () => {
  const options = { action: "install" };
  const href = "https://hermes-agent.nousresearch.com/desktop";
  for (const platform of ["web", "desktop"]) {
    assert.equal(getAgentLink("hermes", platform, options), href);
    assert.equal(getAgentRoute("hermes", platform, options.action).behavior, "launch");
    assert.notEqual(getAgentLink("hermes", platform), href);
    assert.equal(getAgentLink("hermes", platform, { ...options, target: "https://example.invalid" }), null);
    assert.equal(getAgentLink("hermes", platform, { ...options, prompt: special }), null);
    for (const iconOnly of [true, false]) {
      const markup = renderToStaticMarkup(createElement(AgentLink, { agent: "hermes", platform, options, iconOnly }));
      assert.ok(markup.includes(`href="${href}"`));
      assert.ok(markup.includes("<img"));
      assert.equal(markup.includes('aria-label="Open Hermes Agent on '), iconOnly);
    }
  }
  for (const platform of ["ios", "android"]) {
    assert.equal(getAgentLink("hermes", platform, options), null);
  }
});

test("opens official mobile store listings through explicit install actions", () => {
  const options = { action: "install" };
  const grokBuildStore = "https://apps.apple.com/us/app/grok-build/id6767085653";
  const cases = [
    ...["chatgpt", "codex"].flatMap((agent) => [
      [agent, "ios", "https://apps.apple.com/us/app/chatgpt/id6448311069"],
      [agent, "android", "https://play.google.com/store/apps/details?id=com.openai.chatgpt"],
    ]),
    ...["claude", "claude-code"].flatMap((agent) => [
      [agent, "ios", "https://apps.apple.com/us/app/claude-by-anthropic/id6473753684"],
      [agent, "android", "https://play.google.com/store/apps/details?id=com.anthropic.claude"],
    ]),
    ["grok-build", "ios", grokBuildStore],
    ["cursor", "ios", grokBuildStore],
    ["grok", "ios", "https://apps.apple.com/us/app/grok/id6670324846"],
    ["grok-bot", "ios", "https://apps.apple.com/us/app/grok-bot/id6794501026"],
    ["meta-muse", "ios", "https://apps.apple.com/us/app/muse-from-meta/id6760173601"],
    ["meta-muse", "android", "https://play.google.com/store/apps/details?id=com.facebook.aura"],
    ["kimi", "ios", "https://apps.apple.com/us/app/kimi-your-personal-ai-agent/id6474233312"],
    ["kimi", "android", "https://play.google.com/store/apps/details?id=com.moonshot.kimichat"],
  ];
  for (const [agent, platform, href] of cases) {
    assert.equal(getAgentLink(agent, platform, options), href);
    assert.equal(getAgentRoute(agent, platform, options.action).behavior, "handoff");
    assert.notEqual(getAgentLink(agent, platform), href);
    assert.equal(getAgentLink(agent, platform, { ...options, target: "other" }), null);
    assert.equal(getAgentLink(agent, platform, { ...options, prompt: special }), null);
    for (const iconOnly of [true, false]) {
      const markup = renderToStaticMarkup(createElement(AgentLink, { agent, platform, options, iconOnly }));
      assert.ok(markup.includes(`href="${href}"`));
    }
  }
  assert.equal(getAgentLink("grok-build", "android", options), null);
  assert.equal(getAgentLink("grok-build", "android"), "https://cursor.com/agents");
});

test("opens first-party desktop download and setup pages from Web and Desktop", () => {
  const options = { action: "install" };
  const destinations = {
    chatgpt: "https://chatgpt.com/download/",
    codex: "https://chatgpt.com/download/",
    claude: "https://claude.com/download",
    "claude-code": "https://claude.com/download",
    "grok-build": "https://cursor.com/download#downloads",
    cursor: "https://cursor.com/download#downloads",
    "grok-bot": "https://grok.com/bot/download",
    "t3-code": "https://t3.codes/download",
    opencode: "https://opencode.ai/desktop#download",
    openclaw: "https://docs.openclaw.ai/platforms",
    "meta-muse": "https://ai.meta.com/muse/download/",
    kimi: "https://www.kimi.com/en/products/kimi-work#download",
    "kimi-code": "https://www.kimi.com/code/docs/en/kimi-code-desktop/help.html#which-installer-should-i-download",
    zcode: "https://zcode.z.ai/en/docs/install#download",
  };
  for (const [agent, href] of Object.entries(destinations)) {
    for (const platform of ["web", "desktop"]) {
      const route = getAgentRoute(agent, platform, options.action);
      assert.equal(getAgentLink(agent, platform, options), href);
      assert.equal(route.behavior, "launch");
      assert.equal(route.evidence, "verified");
      assert.equal(getAgentLink(agent, platform, { ...options, target: "somewhere" }), null);
      for (const iconOnly of [false, true]) {
        const markup = renderToStaticMarkup(createElement(AgentLink, { agent, platform, options, iconOnly }));
        assert.ok(markup.includes(`href="${href}"`));
        assert.match(markup, /<img /u);
      }
    }
  }
  assert.equal(getAgentLink("meta-muse", "desktop"), "https://agent.meta.ai/chat");
  assert.equal(getAgentLink("kimi", "desktop"), "kimi-work://home");
  assert.equal(getAgentLink("codex", "desktop"), "codex://threads/new");
  assert.equal(getAgentLink("openclaw", "desktop"), "openclaw://dashboard");
  assert.equal(getAgentLink("opencode", "desktop"), "opencode://");
  assert.equal(getAgentLink("grok", "desktop", options), null);
  assert.equal(getAgentLink("grok", "web", options), null);
  assert.equal(getAgentLink("zcode", "desktop", { directory: "/tmp/zcode" }), "zcode://workspace/open?path=%2Ftmp%2Fzcode");
  for (const platform of ["ios", "android"]) {
    assert.equal(getAgentLink("zcode", platform, options), null);
    assert.equal(getAgentLink("kimi-code", platform, options), null);
  }
});

test("opens copied Grok Bot team skills in the browser on each platform", () => {
  const base = "https://cursor.com/marketplace";
  const href = `${base}?pluginId=00000000-0000-4000-8000-000000000000`;
  const action = "skill";
  const options = { action, target: href };
  for (const platform of ["web", "desktop", "ios", "android"]) {
    assert.equal(getAgentLink("grok-bot", platform, options), href);
    const route = getAgentRoute("grok-bot", platform, action);
    assert.equal(route.evidence, "source");
    assert.equal(route.behavior, "launch");
    assert.equal(getAgentLink("grok-bot", platform, { ...options, prompt: special }), null);
    assert.equal(getAgentLink("grok-bot", platform, { action, target: `${base}/?pluginId=fixture%2Bvalue` }),
      `${base}?pluginId=fixture%2Bvalue`);
    for (const target of [base, `${base}?pluginId=`, `${base}?pluginId=%0D`, `${href}\n`,
      `${href}&pluginId=duplicate`, `${href}&token=unrelated`, `${href}#fragment`,
      href.replace("/marketplace?", "/marketplace/package?"),
      href.replace("cursor.com", "cursor.com.example"), href.replace("cursor.com", "test@cursor.com"),
      "grokbot://app/v1/plugin/add?id=fixture"]) {
      assert.equal(getAgentLink("grok-bot", platform, { action, target }), null);
    }
    for (const iconOnly of [true, false]) {
      const markup = renderToStaticMarkup(createElement(AgentLink, { agent: "grok-bot", platform, options, iconOnly }));
      assert.ok(markup.includes(`href="${href}"`));
      assert.match(markup, /<img /u);
    }
  }
});

test("opens the Kimi+ gallery and copied assistant links in desktop and mobile browsers", () => {
  const gallery = "https://www.kimi.com/kimiplus-square/";
  const id = "conphm0t7laghegf9jv0";
  const canonical = `https://www.kimi.com/kimiplus/${id}`;
  for (const platform of ["web", "ios", "android"]) {
    assert.equal(getAgentLink("kimi", platform, { action: "assistant-gallery" }), `${gallery}en`);
    assert.equal(getAgentLink("kimi", platform, { action: "assistant-gallery", target: "zh" }), `${gallery}zh`);
    assert.equal(getAgentLink("kimi", platform, { action: "assistant-gallery", target: "fr" }), null);
    for (const target of [id, canonical, `https://www.kimi.ai/kimiplus/${id}?ref=example`, `https://kimi.moonshot.cn/kimiplus/${id}`]) {
      const options = { action: "assistant", target };
      assert.equal(getAgentLink("kimi", platform, options), canonical);
      for (const iconOnly of [true, false]) {
        const markup = renderToStaticMarkup(createElement(AgentLink, { agent: "kimi", platform, options, iconOnly }));
        assert.ok(markup.includes(`href="${canonical}"`));
      }
      assert.equal(getAgentLink("kimi", platform, { ...options, prompt: special }), null);
    }
    for (const target of [gallery, `https://www.kimi.com/share/${id}`, `https://www.kimi.com.example/kimiplus/${id}`,
      `https://person@www.kimi.com/kimiplus/${id}`, `${canonical}/nested`, "bad-id"]) {
      assert.equal(getAgentLink("kimi", platform, { action: "assistant", target }), null);
    }
  }
  assert.equal(getAgentLink("kimi", "desktop", { action: "assistant", target: id }), null);
});

test("opens copied Antigravity Marketplace links on the selected surface", () => {
  const browse = "https://antigravity.google/docs/marketplace/";
  const native = "antigravity://customizations/marketplaces";
  const official = "antigravity-plugins-official";
  const partners = "antigravity-plugins-partners";
  const short = `antigravity://plugin/stripe?marketplace=${partners}`;
  const partner = `${native}/${partners}/plugins/stripe`;
  const firebase = `${native}/${official}/plugins/firebase`;
  const skill = `${native}/${official}/skills/firebase-basics`;

  for (const platform of ["web", "ios", "android"]) {
    assert.equal(getAgentLink("antigravity", platform, { action: "marketplace" }), `${browse}#browse-marketplace-plugins`);
    for (const target of ["stripe", short, partner, `${browse}?plugin=stripe&utm_source=example#original`]) {
      const options = { action: "plugin", target };
      const href = `${browse}?plugin=stripe#browse-marketplace-plugins`;
      assert.equal(getAgentLink("antigravity", platform, options), href);
      for (const iconOnly of [true, false]) {
        const markup = renderToStaticMarkup(createElement(AgentLink, { agent: "antigravity", platform, options, iconOnly }));
        assert.ok(markup.includes(`href="${href}"`));
      }
    }
    for (const target of [skill, `${browse}?plugin=stripe&plugin=firebase`, `${browse}?plugin=sl%2Fash`,
      "https://antigravity.google.example/docs/marketplace/?plugin=stripe",
      "https://someone@antigravity.google/docs/marketplace/?plugin=stripe"]) {
      assert.equal(getAgentLink("antigravity", platform, { action: "plugin", target }), null);
    }
    assert.equal(getAgentLink("antigravity", platform, { action: "skill", target: skill }), null);
  }
  for (const target of [short, partner, firebase, "antigravity://plugin/firebase"]) {
    assert.equal(getAgentLink("antigravity", "desktop", { action: "plugin", target }), target);
  }
  assert.equal(getAgentLink("antigravity", "desktop", { action: "plugin", target: partner, marketplace: partners }), partner);
  assert.equal(getAgentLink("antigravity", "desktop", { action: "plugin", target: partner, marketplace: official }), null);
  assert.equal(getAgentLink("antigravity", "desktop", { action: "plugin", target: "stripe", marketplace: partners }), short);
  assert.equal(getAgentLink("antigravity", "desktop", { action: "skill", target: skill }), skill);
  assert.equal(getAgentLink("antigravity", "desktop", { action: "skill", target: "firebase-basics", marketplace: official }), skill);
  assert.equal(getAgentLink("antigravity", "desktop", { action: "skill", target: "firebase-basics" }), null);
  assert.equal(getAgentLink("antigravity", "desktop", { action: "skill", target: partner }), null);
  for (const target of [skill, `${short}&marketplace=${official}`, `${partner}#fragment`, `${native}/${partners}/plugins/../stripe`,
    "antigravity://plugin/-stripe", "antigravity://name@plugin/stripe", "antigravity://plugin/stripe\n"]) {
    assert.equal(getAgentLink("antigravity", "desktop", { action: "plugin", target }), null);
  }
});

test("opens Google's Antigravity desktop download section", () => {
  const options = { action: "install" };
  const expected = "https://antigravity.google/download/#antigravity-2";
  for (const platform of ["web", "desktop"]) {
    assert.equal(getAgentLink("antigravity", platform, options), expected);
    for (const iconOnly of [false, true]) {
      const markup = renderToStaticMarkup(createElement(AgentLink, { agent: "antigravity", platform, options, iconOnly }));
      assert.ok(markup.includes(`href="${expected}"`));
    }
  }
  for (const platform of ["ios", "android"]) {
    assert.equal(getAgentLink("antigravity", platform, options), null);
    assert.equal(getAgentLink("antigravity", platform), "https://antigravity.google.com/");
  }
});

test("opens the official Antigravity Google Maps Platform Marketplace item", () => {
  const target = "google_maps_platform";
  const short = `antigravity://plugin/${target}`;
  const native = `antigravity://customizations/marketplaces/antigravity-plugins-official/plugins/${target}`;
  const web = `https://antigravity.google/docs/marketplace/?plugin=${target}#browse-marketplace-plugins`;
  const plugin = (platform, value) => getAgentLink("antigravity", platform, { action: "plugin", target: value });

  assert.equal(plugin("desktop", target), short);
  assert.equal(plugin("desktop", short), short);
  assert.equal(plugin("desktop", native), native);
  for (const platform of ["web", "ios", "android"]) {
    for (const value of [target, short, native, web]) assert.equal(plugin(platform, value), web);
  }

  for (const value of ["_google_maps_platform", "google__maps", "google_maps_", "google_maps/platform"]) {
    assert.equal(plugin("desktop", value), null);
    assert.equal(plugin("web", value), null);
  }
});

test("opens Codex snapshots in the browser without treating them as local threads", () => {
  const target = "cx_00000000000080008000000000000000";
  const url = `https://chatgpt.com/s/${target}`;
  for (const platform of ["web", "ios", "android"]) {
    const options = { action: "shared-chat", target: `${url}/?ref=inert#drop` };
    assert.equal(getAgentLink("codex", platform, options), url);
    assert.equal(getAgentLink("codex", platform, { ...options, target }), url);
    for (const iconOnly of [true, false]) {
      const markup = renderToStaticMarkup(createElement(AgentLink, { agent: "codex", platform, options, iconOnly }));
      assert.ok(markup.includes(`href="${url}"`));
    }
    for (const invalid of ["", target.slice(0, -1), target.replace("cx_", "cd_"),
      `https://chatgpt.com/share/${target}`, `https://chatgpt.com.example/s/${target}`,
      `https://user@chatgpt.com/s/${target}`, `codex://shared-thread/${target}`]) {
      assert.equal(getAgentLink("codex", platform, { ...options, target: invalid }), null);
    }
    assert.equal(getAgentLink("codex", platform, { ...options, prompt: special }), null);
  }
  assert.equal(getAgentRoute("codex", "desktop", "shared-chat"), null);
});

test("encodes Cursor MCP configurations as UTF-8 base64 in review links", () => {
  const config = { url: "https://example.com/mcp", headers: { "X-Label": "Café + 🎉" } };
  const options = { action: "mcp-install", target: "MCP café", config: JSON.stringify(config) };
  for (const [platform, base] of [
    ["desktop", "cursor://anysphere.cursor-deeplink/mcp/install"],
    ["web", "https://cursor.com/install-mcp"],
  ]) {
    const href = getAgentLink("cursor", platform, options);
    assert.equal(href.split("?")[0], base);
    const params = new URL(href).searchParams;
    assert.equal(params.get("name"), options.target);
    assert.deepEqual(JSON.parse(Buffer.from(params.get("config"), "base64").toString("utf8")), config);
    assert.equal(getAgentLink("cursor", platform, { ...options, config: "{}" }), null);
    assert.equal(getAgentLink("cursor", platform, { ...options, config: "{" }), null);
  }
});

test("builds Hermes MCP review links for one HTTP or stdio server", () => {
  const options = { action: "mcp-install", target: "fixture.server_01" };
  const route = getAgentRoute("hermes", "desktop", options.action);
  assert.equal(route.behavior, "confirm");
  for (const config of [
    { url: "http://127.0.0.1:47831/mcp", headers: { "X-Fixture": "Café + 🎉" } },
    { command: "fixture-mcp", args: ["--label", "Café + 🎉"] },
  ]) {
    const href = getAgentLink("hermes", "desktop", { ...options, config: JSON.stringify(config) });
    const parsed = new URL(href);
    assert.equal(href.split("?")[0], "hermes://mcp/install");
    assert.equal(parsed.searchParams.get("name"), options.target);
    const encoded = parsed.searchParams.get("config");
    assert.match(encoded, /^[A-Za-z0-9_-]+$/u);
    assert.deepEqual(JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")), config);
    for (const iconOnly of [true, false]) {
      const markup = renderToStaticMarkup(createElement(AgentLink, {
        agent: "hermes", platform: "desktop", iconOnly, options: { ...options, config: JSON.stringify(config) },
      }));
      assert.ok(markup.includes(`href="${href.replaceAll("&", "&amp;")}"`));
    }
  }
  for (const config of [
    "{", "null", "true", "[]", "{}", '{"url":"ftp://example.com/mcp"}', '{"url":"invalid"}',
    '{"command":" "}', '{"url":"https://example.com/mcp","command":"fixture-mcp"}',
    '{"url":"https://example.com/mcp","command":null}',
  ]) {
    assert.equal(getAgentLink("hermes", "desktop", { ...options, config }), null);
  }
  const url = "https://example.com/mcp";
  const jsonOverhead = Buffer.byteLength(JSON.stringify({ url, label: "" }));
  const maxLabelBytes = 32 * 1024 - jsonOverhead;
  const maxLabel = "é".repeat(Math.floor(maxLabelBytes / 2)) + "a".repeat(maxLabelBytes % 2);
  const config = JSON.stringify({ url, label: maxLabel });
  assert.equal(Buffer.byteLength(config), 32 * 1024);
  assert.ok(getAgentLink("hermes", "desktop", { ...options, target: "a".repeat(64), config }));
  assert.equal(getAgentLink("hermes", "desktop", { ...options, config: JSON.stringify({ url, label: maxLabel + "a" }) }), null);
  for (const target of ["bad name", "café", "a".repeat(65)]) {
    assert.equal(getAgentLink("hermes", "desktop", { ...options, target, config }), null);
  }
  for (const platform of ["web", "ios", "android"]) {
    assert.equal(getAgentLink("hermes", platform, { ...options, config }), null);
  }
});

test("opens Grok Bot Team Bots and templates with the vendor's share and native URLs", () => {
  const team = "3f937d36-4777-4c7c-9139-a8a48a38c7fe";
  const template = "W4Z5pvEm6UgCml48Ig4dT";
  const cases = [
    ["team-bot", team, "https://x.ai/bot/agent/" + team, "grokbot://app/v1/agent?id=" + team],
    ["bot-template", template, "https://x.ai/bot/" + template, "grokbot://app/v1/bot-template?id=" + template],
  ];
  for (const [action, id, web, desktop] of cases) {
    const shared = action === "bot-template" ? web + "/thoth" : web;
    for (const platform of ["web", "desktop", "ios", "android"]) {
      const href = platform === "desktop" ? desktop : shared;
      assert.equal(getAgentLink("grok-bot", platform, { action, target: shared + "/?ref=inert#drop" }), href);
      for (const target of [id, desktop]) {
        assert.equal(getAgentLink("grok-bot", platform, { action, target }), platform === "desktop" ? desktop : web);
      }
      assert.equal(getAgentLink("grok-bot", platform, { action, target: shared, prompt: special }), null);
      assert.equal(getAgentLink("grok-bot", platform, { action, target: "https://x.ai.example/bot/" + id }), null);
      assert.equal(getAgentLink("grok-bot", platform, { action, target: desktop + "&id=" + id }), null);
    }
    assert.equal(getAgentLink("grok-bot", "cli", { action, target: id }), null);
  }
  assert.equal(getAgentRoute("grok-bot", "desktop", "bot-template").behavior, "confirm");
  assert.equal(getAgentLink("grok-bot", "desktop", { action: "team-bot", target: "qa_bot_123" }), null);
  assert.equal(getAgentLink("grok-bot", "ios", { action: "team-bot", target: `https://x.ai/bot/agent/${team}/invite#inert` }), null);
  assert.equal(getAgentLink("grok-bot", "web", { action: "bot-template", target: template.slice(1) }), null);
  assert.equal(getAgentLink("grok-bot", "web", { action: "bot-template", target: `https://x.ai/bot/${template}/one/two` }), null);
});

test("opens public Grok Bot Pages in the supported browsers", () => {
  const url = "https://bot-team-kanban-example-2ncd.pages.grok.bot/";
  const action = "bot-page";
  for (const platform of ["web", "ios", "android"]) {
    assert.equal(getAgentLink("grok-bot", platform, { action, target: url }), url);
    assert.equal(getAgentLink("grok-bot", platform, { action, target: "  " + url.toUpperCase() + "?ref=inert#drop  " }), url);
    assert.equal(getAgentRoute("grok-bot", platform, action).behavior, "launch");
    for (const target of [
      "",
      "https://pages.grok.bot/",
      "https://pages.grok.bot/example",
      "https://a.b.pages.grok.bot/",
      "https://a.pages.grok.bot.example/",
      "https://a.pages.grok.bot@elsewhere.example/",
      "https://owner@a.pages.grok.bot/",
      "https://a.pages.grok.bot:443/",
      "https://a.pages.grok.bot/__cursor/frame",
      "https://-a.pages.grok.bot/",
      "https://" + "a".repeat(64) + ".pages.grok.bot/",
      "http://a.pages.grok.bot/",
      url + "\n#inert",
    ]) {
      assert.equal(getAgentLink("grok-bot", platform, { action, target }), null);
    }
    assert.equal(getAgentLink("grok-bot", platform, { action, target: url, prompt: special }), null);
  }
  assert.equal(getAgentLink("grok-bot", "desktop", { action, target: url }), null);
});

test("opens shared chat snapshots with platform-specific browser exclusions", () => {
  const id = "68ec50da-cf00-8005-b5f6-b683506e5853";
  for (const [agent, host, exclusion] of [
    ["chatgpt", "chatgpt.com", "?no_universal_links=1"],
    ["claude", "claude.ai", "#no_universal_links"],
  ]) {
    const url = `https://${host}/share/${id}`;
    const variants = [["web", url + exclusion], ["ios", url], ["android", url]];
    for (const [platform, href] of variants) {
      const options = { action: "shared-chat", target: `${url}/?ref=tracking#discard` };
      assert.equal(getAgentLink(agent, platform, options), href);
      assert.equal(getAgentLink(agent, platform, { ...options, target: id }), href);
      assert.equal(getAgentLink(agent, platform, { ...options, prompt: special }), null);
      for (const iconOnly of [true, false]) {
        const markup = renderToStaticMarkup(createElement(AgentLink, { agent, platform, options, iconOnly }));
        assert.ok(markup.includes(`href="${href}"`));
      }
      for (const target of [
        `https://${host}.example/share/${id}`, `https://example.com@${host}/share/${id}`,
        `http://${host}/share/${id}`, `https://${host}/c/${id}`, `${url}/extra`, `${url}%2F`,
        `https://${host}/share/success`, `${url}\t`,
      ]) assert.equal(getAgentLink(agent, platform, { ...options, target }), null, target);
    }
    assert.equal(getAgentLink(agent, "desktop", { action: "shared-chat", target: url }), null);
  }
});

test("opens public Grok conversations from both share ID forms", () => {
  const legacyId = "bGVnYWN5_b5ff0ac4-5283-424e-b722-b42379c923f5";
  const paddedId = "c2hhcmQtMg==_6b35134f-22ba-4646-8c8a-6e4dacd7dc9e";
  for (const [platform, suffix] of [["web", "?stay_in_browser=true"], ["ios", ""], ["android", ""]]) {
    for (const id of [legacyId, paddedId]) {
      const url = "https://grok.com/share/" + encodeURIComponent(id);
      const options = { action: "shared-chat", target: url + "/?tracker=inert#discard" };
      assert.equal(getAgentLink("grok", platform, options), url + suffix);
      assert.equal(getAgentLink("grok", platform, { ...options, target: id }), url + suffix);
      for (const iconOnly of [true, false]) {
        const markup = renderToStaticMarkup(createElement(AgentLink, { agent: "grok", platform, options, iconOnly }));
        assert.ok(markup.includes(`href="${url}${suffix}"`));
      }
    }
    for (const target of [legacyId.slice(9), `https://grok.com.example/share/${legacyId}`, `https://grok.com/c/${legacyId}`, `https://grok.com/share/${legacyId}%2F`]) {
      assert.equal(getAgentLink("grok", platform, { action: "shared-chat", target }), null);
    }
  }
  assert.equal(getAgentLink("grok", "desktop", { action: "shared-chat", target: legacyId }), null);
});

test("opens current and legacy Cursor Canvas shares in a browser", () => {
  const action = "shared-canvas";
  const id = "qa-canvas_20261127";
  const href = `https://cursor.com/c/${id}`;
  const legacy = `https://cursor.com/dashboard/shared-canvases?shareId=${id}`;
  for (const platform of ["web", "ios", "android"]) {
    for (const target of [id, href, `${href}/?source=copy#discard`, legacy]) {
      assert.equal(getAgentLink("cursor", platform, { action, target }), href);
    }
    for (const target of [
      "", ".", "..", `${href}%2Fother`, `${href}/other`, `${legacy}&shareId=another`,
      "https://cursor.com/dashboard/shared-canvases", `https://cursor.com.example/c/${id}`,
      `https://elsewhere.example@cursor.com/c/${id}`, `http://cursor.com/c/${id}`,
      `https://cursor.com/s/${id}`, `https://cursor.com/dashboard/shared-canvases?shareId=a%2Fb`,
    ]) {
      assert.equal(getAgentLink("cursor", platform, { action, target }), null, target);
    }
    for (const iconOnly of [true, false]) {
      const options = { action, target: legacy };
      const markup = renderToStaticMarkup(createElement(AgentLink, { agent: "cursor", platform, options, iconOnly }));
      assert.ok(markup.includes(`href="${href}"`));
    }
  }
  assert.equal(getAgentLink("cursor", "desktop", { action, target: id }), null);
});

test("opens published Grok app addresses on desktop and mobile browsers", () => {
  const action = "published-app";
  const url = "https://tiny-city.grok.me/";
  for (const platform of ["web", "ios", "android"]) {
    assert.equal(getAgentLink("grok", platform, { action, target: url }), url);
    const options = { action, target: "  https://Tiny-City.grok.me?ref=inert#drop  " };
    assert.equal(getAgentLink("grok", platform, options), url);
    for (const target of [
      "", "tiny-city", "https://grok.me/", "https://www.grok.me/", "https://tiny-city.grok.me.example/",
      "https://a.b.grok.me/", "http://tiny-city.grok.me/", "https://other@example.grok.me/",
      "https://tiny-city.grok.me:443/", "https://tiny-city.grok.me/another", "https://tiny-city.grok.me/x/..",
      "https://tiny-city.pages.grok.bot/", url + "\n",
    ]) {
      assert.equal(getAgentLink("grok", platform, { action, target }), null, target);
    }
    assert.equal(getAgentLink("grok", platform, { ...options, prompt: special }), null);
    for (const iconOnly of [true, false]) {
      const markup = renderToStaticMarkup(createElement(AgentLink, { agent: "grok", platform, options, iconOnly }));
      assert.ok(markup.includes(`href="${url}"`));
    }
  }
  assert.equal(getAgentLink("grok", "desktop", { action, target: url }), null);
});

test("opens Grok Imagine posts by ID or copied share link", () => {
  const action = "imagine-post";
  const id = "8d29841d-c4d9-4029-88e0-341a1c7dc019";
  const url = `https://grok.com/imagine/post/${id}`;
  const href = url + "?stay_in_browser=true";
  for (const [platform, expected] of [["web", href], ["ios", url], ["android", url]]) {
    for (const target of [id, url, href, url + "/?source=grok_copy_link&platform=ios#discard"]) {
      assert.equal(getAgentLink("grok", platform, { action, target }), expected);
    }
    for (const target of [
      "", "imagine", `https://grok.com/share/${id}`, `https://grok.com.example/imagine/post/${id}`,
      `https://other.example@grok.com/imagine/post/${id}`, `http://grok.com/imagine/post/${id}`,
      `https://grok.com:8443/imagine/post/${id}`, url + "%2F", url + "/image", url + "\n",
    ]) {
      assert.equal(getAgentLink("grok", platform, { action, target }), null, target);
    }
    assert.equal(getAgentLink("grok", platform, { action, target: id, prompt: special }), null);
    for (const iconOnly of [true, false]) {
      const markup = renderToStaticMarkup(createElement(AgentLink, { agent: "grok", platform, options: { action, target: id }, iconOnly }));
      assert.ok(markup.includes(`href="${expected}"`));
    }
  }
  assert.equal(getAgentLink("grok", "desktop", { action, target: id }), null);
});

test("opens supported Grok Bot desktop settings IDs and copied links", () => {
  const action = "settings";
  const base = "grokbot://app/v1/settings";
  for (const id of [
    "general", "appearance", "notifications", "system", "bot",
    "computer", "vault", "usage-and-billing", "updates", "update-status",
  ]) {
    const href = `${base}?id=${id}`;
    assert.equal(getAgentLink("grok-bot", "desktop", { action, target: id }), href);
    assert.equal(getAgentLink("grok-bot", "desktop", { action, target: href }), href);
  }
  const href = `${base}?id=appearance`;
  for (const target of [
    "", "unknown", "reset-computer", base, href + "#drop", href + "&id=updates",
    href + "&tracking=inert", href + "\n", "grokbot://other/v1/settings?id=appearance",
    "grokbot://other@app/v1/settings?id=appearance", "grokbot://app/v1/open?id=appearance",
    "https://cursor.com/grok-bot/link/v1/settings?id=appearance",
  ]) {
    assert.equal(getAgentLink("grok-bot", "desktop", { action, target }), null, target);
  }
  assert.equal(getAgentLink("grok-bot", "desktop", { action, target: href, prompt: special }), null);
  for (const platform of ["web", "ios", "android"]) {
    assert.equal(getAgentLink("grok-bot", platform, { action, target: href }), null);
  }
  for (const iconOnly of [true, false]) {
    const markup = renderToStaticMarkup(createElement(AgentLink, {
      agent: "grok-bot", platform: "desktop", options: { action, target: href }, iconOnly,
    }));
    assert.ok(markup.includes(`href="${href}"`));
  }
});

test("opens the exact loopback URL printed by ZCode Web", () => {
  const action = "local-web";
  for (const [target, href] of [
    ["http://127.0.0.1:3030", "http://127.0.0.1:3030/"],
    ["  http://localhost:59422/  ", "http://localhost:59422/"],
    ["http://[::1]:65535/", "http://[::1]:65535/"],
  ]) {
    assert.equal(getAgentLink("zcode", "web", { action, target }), href);
  }
  for (const target of [
    "",
    "http://127.0.0.1/",
    "http://127.0.0.1:0/",
    "http://127.0.0.1:65536/",
    "http://127.0.0.1:3030/?token=private",
    "http://127.0.0.1:3030/#private",
    "http://127.0.0.1:3030/other",
    "http://127.0.0.1:3030/\n",
    "http://127.0.0.1.example:3030/",
    "http://127.0.0.1:3030@elsewhere.example/",
    "https://example.com:3030/",
    "http://192.168.1.10:3030/",
  ]) {
    assert.equal(getAgentLink("zcode", "web", { action, target }), null);
  }
  assert.equal(getAgentLink("zcode", "desktop", { action, target: "http://127.0.0.1:3030/" }), null);
});

test("preserves copied Kimi Code Remote Control device and session links", () => {
  const action = "remote-computer";
  const device = "/devices/00000000-0000-4000-8000-000000000077";
  const session = "/sessions/session_00000000-0000-4000-8000-000000000078";
  for (const origin of ["https://code-rc.kimi.ai", "https://code-rc.kimi.com"]) {
    const deviceLink = origin + device + "/?rc=1&from=kimi_code_desktop";
    const sessionLink = origin + device + session + "?rc=1&from=kimi_code_cli";
    for (const platform of ["web", "ios", "android"]) {
      for (const target of [origin + device + "/", deviceLink, sessionLink]) {
        const options = { action, target };
        assert.equal(getAgentLink("kimi-code", platform, options), target);
        for (const iconOnly of [true, false]) {
          const markup = renderToStaticMarkup(createElement(AgentLink, { agent: "kimi-code", platform, options, iconOnly }));
          assert.ok(markup.includes(`href="${target.replaceAll("&", "&amp;")}"`));
        }
      }
    }
    assert.equal(getAgentLink("kimi-code", "desktop", { action, target: deviceLink }), null);
    for (const target of [
      origin, origin + "/login?redirect_uri=" + encodeURIComponent(sessionLink),
      deviceLink + "#", deviceLink + "#token=secret", deviceLink + "&token=secret", deviceLink + "&rc=1",
      origin + device + "/?rc=0", origin + device + "/?from=other", origin + device + "/?from=kimi_code_cli&",
      origin + "/before/.." + device, origin + device + "/sessions/%2e%2e", origin + "/devices/a%2Fb",
      origin.replace("https://", "http://") + device, origin + ".example" + device,
      origin.replace("https://", "https://name@") + device, origin + ":443" + device,
    ]) assert.equal(getAgentLink("kimi-code", "web", { action, target }), null, target);
  }
});

test("preserves credential-free ZCode Remote Control computer links in browsers", () => {
  const action = "remote-computer";
  const base = "https://zcode.z.ai/remote/v4";
  const target = base + "?sid=agent-deeplinks-fixture-sid&mid=00000000-0000-4000-8000-000000000075&name=Deeplinks+QA+%2B+%26+caf%C3%A9&app_version=4.0.0";
  for (const platform of ["web", "ios", "android"]) {
    const options = { action, target };
    assert.equal(getAgentLink("zcode", platform, options), target);
    for (const iconOnly of [true, false]) {
      const markup = renderToStaticMarkup(createElement(AgentLink, { agent: "zcode", platform, options, iconOnly }));
      assert.ok(markup.includes(`href="${target.replaceAll("&", "&amp;")}"`));
    }
  }
  const minimal = base + "/?sid=computer-123&app_version=4.0.0";
  assert.equal(getAgentLink("zcode", "web", { action, target: `  ${minimal}  ` }), minimal);
  assert.equal(getAgentLink("zcode", "desktop", { action, target }), null);
  for (const invalid of [
    base, base + "?app_version=4.0.0", base + "?sid=computer",
    base + "?sid=+&app_version=4.0.0", base + "?sid=computer&app_version=latest",
    base + "?sid=" + "é".repeat(65) + "&app_version=4.0.0",
    target.replace("00000000-0000-4000-8000-000000000075", "x".repeat(129)), target + "&%73id=other",
    target + "&name=other", target + "&app_version=4.0.1", target + "&hash=legacy",
    target + "&t=legacy", target + "&token=secret", target + "&state=redirect",
    target + "&task=unsupported", target + "#", target + "#token=secret",
    target.replace("caf%C3%A9", "bad%80"), target.replace("caf%C3%A9", "bad%"),
    target.replace("caf%C3%A9", "bad%0A"), target.replace("https:", "http:"),
    target.replace("zcode.z.ai", "zcode.z.ai.example"), target.replace("https://", "https://owner@"),
    target.replace("/remote/v4", "/remote/v4/inbox"), target.replace("/remote/v4", "/elsewhere/../remote/v4"),
  ]) {
    assert.equal(getAgentLink("zcode", "web", { action, target: invalid }), null, invalid);
  }
});

test("opens the official ZCode share management pages by language", () => {
  const action = "manage-shares";
  const english = "https://zcode.z.ai/share/manage";
  const chinese = "https://zcode.z.ai/cn/share/manage";
  for (const platform of ["web", "ios", "android"]) {
    assert.equal(getAgentLink("zcode", platform, { action }), english);
    assert.equal(getAgentLink("zcode", platform, { action, target: "en-US" }), english);
    assert.equal(getAgentLink("zcode", platform, { action, target: "zh-CN" }), chinese);
    assert.equal(getAgentLink("zcode", platform, { action, target: "zh-CN", prompt: "fixture" }), null);
    assert.equal(getAgentLink("zcode", platform, { action, target: chinese + "?token=fixture" }), null);
    for (const iconOnly of [true, false]) {
      const options = { action, target: "zh-CN" };
      const markup = renderToStaticMarkup(createElement(AgentLink, { agent: "zcode", platform, options, iconOnly }));
      assert.ok(markup.includes(`href="${chinese}"`));
    }
  }
  assert.equal(getAgentLink("zcode", "desktop", { action }), null);
});

test("builds ZCode share viewers on web and mobile", () => {
  const action = "shared-chat";
  const code = "Demo_42~hello.test";
  const base = "https://zcode.z.ai/";
  for (const platform of ["web", "ios", "android"]) {
    assert.equal(getAgentLink("zcode", platform, { action, target: code }), base + "share/" + code);
    for (const region of ["", "cn/"]) {
      const url = base + region + "share/" + code;
      const options = { action, target: url + "/?source=discard#drop" };
      assert.equal(getAgentLink("zcode", platform, options), url);
      for (const iconOnly of [true, false]) {
        const markup = renderToStaticMarkup(createElement(AgentLink, { agent: "zcode", platform, options, iconOnly }));
        assert.ok(markup.includes(`href="${url}"`));
      }
    }
    for (const target of [
      ".", "..", "manage", "callback", "x".repeat(513), code + "%2F",
      base + "share/manage", base + "cn/share/callback", base + "en/share/" + code, base + "share/" + code + "/subpage",
      "https://zcode.z.ai.example/share/" + code, "https://other.example@zcode.z.ai/share/" + code,
      "zcode://share/import?code=" + code,
    ]) assert.equal(getAgentLink("zcode", platform, { action, target }), null, target);
  }
  assert.equal(getAgentLink("zcode", "desktop", { action, target: code }), null);
});

test("opens Kimi web Agent modes and dedicated tools with empty composers", () => {
  const destinations = {
    "agent-mode": "https://www.kimi.ai/?agent=1",
    "agent-swarm": "https://www.kimi.ai/?agent=1&swarm=1",
    "website-builder": "https://www.kimi.ai/build",
    slides: "https://www.kimi.ai/slides",
    docs: "https://www.kimi.ai/docs",
    sheets: "https://www.kimi.ai/sheets",
    design: "https://www.kimi.ai/design",
    "deep-research": "https://www.kimi.ai/deep-research",
    "3d-make": "https://www.kimi.ai/en/make3d",
  };
  assert.equal(getAgentLink("kimi", "web"), "https://www.kimi.ai/");
  for (const [action, url] of Object.entries(destinations)) {
    const options = { action };
    assert.equal(getAgentLink("kimi", "web", options), url);
    assert.equal(getAgentRoute("kimi", "web", action).behavior, "launch");
    assert.equal(getAgentLink("kimi", "web", { ...options, prompt: "Unsent example" }), null);
    for (const platform of ["desktop", "ios", "android"]) {
      assert.equal(getAgentLink("kimi", platform, options), null);
    }
    for (const iconOnly of [true, false]) {
      const markup = renderToStaticMarkup(createElement(AgentLink, { agent: "kimi", platform: "web", options, iconOnly }));
      assert.ok(markup.includes(`href="${url.replaceAll("&", "&amp;")}"`));
    }
  }
});

test("opens Kimi Plugins and Skill Store in desktop and mobile browsers", () => {
  const destinations = {
    marketplace: "https://www.kimi.ai/plugins",
    skills: "https://www.kimi.ai/skills",
  };
  for (const [action, url] of Object.entries(destinations)) {
    const options = { action };
    assert.equal(getAgentLink("kimi", "desktop", options), null);
    for (const platform of ["web", "ios", "android"]) {
      assert.equal(getAgentLink("kimi", platform, options), url);
      assert.equal(getAgentRoute("kimi", platform, action).behavior, "launch");
      assert.equal(getAgentLink("kimi", platform, { ...options, prompt: "Unsent example" }), null);
      for (const iconOnly of [true, false]) {
        const markup = renderToStaticMarkup(createElement(AgentLink, { agent: "kimi", platform, options, iconOnly }));
        assert.ok(markup.includes(`href="${url}"`));
      }
    }
  }
});

test("offers a separate native Gemini launch for macOS", () => {
  const action = "launch-macos";
  const options = { action };
  const url = "googlegemini://";
  assert.equal(getAgentLink("gemini", "desktop", options), url);
  assert.equal(getAgentRoute("gemini", "desktop", action).behavior, "launch");
  assert.equal(getAgentLink("gemini", "desktop", { ...options, prompt: "Unsent example" }), null);
  assert.equal(getAgentLink("gemini", "desktop"), null);
  for (const platform of ["web", "ios", "android"]) {
    assert.equal(getAgentLink("gemini", platform, options), null);
  }
  for (const iconOnly of [true, false]) {
    const markup = renderToStaticMarkup(createElement(AgentLink, { agent: "gemini", platform: "desktop", options, iconOnly }));
    assert.ok(markup.includes(`href="${url}"`));
  }
});

test("opens copied Kimi Build sites in desktop and mobile browsers", () => {
  const action = "published-app";
  const target = "https://afmckjglo24bk.ok.kimi.link/";
  const second = "https://sd5xj6umgmf2w.ok.kimi.link/";
  const options = { action, target };
  for (const platform of ["web", "ios", "android"]) {
    assert.equal(getAgentLink("kimi", platform, options), target);
    assert.equal(getAgentLink("kimi", platform, { action, target: second }), second);
    assert.equal(getAgentLink("kimi", platform, { action, target: " https://AFMCKJGLO24BK.OK.KIMI.LINK?ref=copy#preview " }), target);
    assert.equal(getAgentLink("kimi", platform, { ...options, prompt: "Unsent sample" }), null);
    for (const invalid of [
      "https://ok.kimi.link/", "https://afmckjglo24bk.kimi.link/", "https://example.ok.kimi.link.example.org/",
      "https://nested.afmckjglo24bk.ok.kimi.link/", "http://afmckjglo24bk.ok.kimi.link/",
      "https://user@afmckjglo24bk.ok.kimi.link/", "https://afmckjglo24bk.ok.kimi.link:443/",
      "https://afmckjglo24bk.ok.kimi.link/account", "https://afmckjglo24bk.ok.kimi.link/\u0000",
    ]) {
      assert.equal(getAgentLink("kimi", platform, { action, target: invalid }), null, invalid);
    }
    for (const iconOnly of [true, false]) {
      const markup = renderToStaticMarkup(createElement(AgentLink, { agent: "kimi", platform, options, iconOnly }));
      assert.ok(markup.includes(`href="${target}"`));
    }
  }
  assert.equal(getAgentLink("kimi", "desktop", options), null);
});

test("opens Kimi shares in both official regional browsers", () => {
  const action = "shared-chat";
  const ids = ["d1qvs6d96bk3t9j9ble0", "1a1c897b-3812-8e72-8000-0000e51328e4"];
  for (const id of ids) {
    assert.equal(getAgentLink("kimi", "web", { action, target: id }), `https://www.kimi.ai/share/${id}`);
    for (const host of ["www.kimi.ai", "www.kimi.com"]) {
      const url = `https://${host}/share/${id}`;
      const options = { action, target: url + "/?source=inert#drop" };
      assert.equal(getAgentLink("kimi", "web", options), url);
      for (const iconOnly of [true, false]) {
        const markup = renderToStaticMarkup(createElement(AgentLink, { agent: "kimi", platform: "web", options, iconOnly }));
        assert.ok(markup.includes(`href="${url}"`));
      }
    }
  }
  for (const [host, locale] of [["www.kimi.ai", "en"], ["www.kimi.ai", "zh-hans"], ["www.kimi.com", "en"], ["www.kimi.com", "zh"]]) {
    const href = `https://${host}/share/${locale}/${ids[1]}`;
    assert.equal(getAgentLink("kimi", "web", { action, target: href + "?source=inert" }), href);
  }
  for (const target of [
    `https://www.kimi.com/share/zh-hans/${ids[0]}`, `https://www.kimi.ai/share/zh/${ids[0]}`,
    `https://www.kimi.ai.example/share/${ids[0]}`, `https://example.com@www.kimi.ai/share/${ids[0]}`,
    `http://www.kimi.com/share/${ids[0]}`, `https://www.kimi.ai/chat/${ids[0]}`, `https://www.kimi.ai/share/${ids[0]}/extra`,
  ]) assert.equal(getAgentLink("kimi", "web", { action, target }), null);
  for (const platform of ["ios", "android"]) {
    assert.equal(getAgentLink("kimi", platform, { action, target: ids[0] }), `https://www.kimi.ai/share/${ids[0]}`);
    const regional = `https://www.kimi.com/share/en/${ids[1]}`;
    assert.equal(getAgentLink("kimi", platform, { action, target: regional + "?source=inert" }), regional);
    assert.equal(getAgentLink("kimi", platform, { action, target: regional.replace("www.kimi.com", "www.kimi.com.example") }), null);
  }
  assert.equal(getAgentLink("kimi", "desktop", { action, target: ids[0] }), null);
});

test("opens Codex and ChatGPT desktop pages without changing their settings", () => {
  for (const agent of ["codex", "chatgpt"]) {
    for (const action of ["settings", "skills", "automations"]) {
      const options = { action };
      const href = `codex://${action}`;
      assert.equal(getAgentLink(agent, "desktop", options), href);
      assert.equal(getAgentLink(agent, "desktop", { ...options, prompt: special }), null);
      assert.equal(getAgentLink(agent, "web", options), null);
      for (const iconOnly of [true, false]) {
        const markup = renderToStaticMarkup(createElement(AgentLink, { agent, platform: "desktop", options, iconOnly }));
        assert.ok(markup.includes(`href="${href}"`));
      }
    }
    for (const target of ["browser-use", "computer-use/google-chrome", "connections", "connections/computer", "connections/devices", "connections/ssh"]) {
      assert.equal(getAgentLink(agent, "desktop", { action: "settings", target }), `codex://settings/${target}`);
    }
    for (const target of ["unknown", "../skills", "connections/ssh/add?name=test", "codex://settings/connections"]) {
      assert.equal(getAgentLink(agent, "desktop", { action: "settings", target }), null);
    }
    assert.equal(getAgentRoute(agent, "desktop", "automations").behavior, "launch");
  }
});

test("adds a configured SSH host using a separate desktop action", () => {
  const action = "add-ssh-host";
  for (const agent of ["codex", "chatgpt"]) {
    const route = getAgentRoute(agent, "desktop", action);
    assert.equal(route.behavior, "configure");
    assert.deepEqual(route.required, ["target"]);
    for (const target of ["Build.qa-01", "_lab", "café", "::1"]) {
      const options = { action, target };
      const href = `codex://settings/connections/ssh/add?name=${encodeURIComponent(target)}`;
      assert.equal(getAgentLink(agent, "desktop", options), href);
      for (const iconOnly of [false, true]) {
        const markup = renderToStaticMarkup(createElement(AgentLink, { agent, platform: "desktop", options, iconOnly }));
        assert.ok(markup.includes(`href="${href}"`));
      }
    }
    for (const target of [undefined, "", "build box", "-F", "?", "*", "git@server", "server&autoConnect=true", "a%2Fb", "server\nHost other"]) {
      assert.equal(getAgentLink(agent, "desktop", { action, target }), null);
    }
    for (const platform of ["web", "ios", "android", "cli", "vscode"]) {
      assert.equal(getAgentLink(agent, platform, { action, target: "build-box" }), null);
    }
    assert.equal(getAgentLink(agent, "desktop", { action, target: "build-box", prompt: special }), null);
  }
});

test("builds Cursor command and rule reviews with the hosted length limit", () => {
  const target = "Review-Tests_1.md";
  const content = "# Review café ☃\nKeep literal + % and &.";
  for (const [platform, base] of [["web", "https://cursor.com/link/"], ["desktop", "cursor://anysphere.cursor-deeplink/"]]) {
    for (const action of ["command", "rule"]) {
      const options = { action, target, content };
      const prefix = `${base}${action}?name=${target}&text=`;
      const encoded = encodeURIComponent(content);
      const href = prefix + (platform === "desktop" ? encodeURIComponent(encoded) : encoded);
      assert.equal(getAgentLink("cursor", platform, options), href);
      assert.equal(getAgentLink("cursor", platform, { ...options, content: "a".repeat(10_000 - prefix.length) })?.length, 10_000);
      assert.equal(getAgentLink("cursor", platform, { ...options, content: "a".repeat(10_001 - prefix.length) }), null);
      for (const iconOnly of [true, false]) {
        const markup = renderToStaticMarkup(createElement(AgentLink, { agent: "cursor", platform, options, iconOnly }));
        assert.ok(markup.includes(`href="${href.replace("&", "&amp;")}"`));
      }
      for (const invalidTarget of ["", ".", "..", "sub/child", "nested\\file", "nested%2Ffile", "nested..file", "space name", "qa&tool=extra", "CoM1", "x".repeat(101)]) {
        assert.equal(getAgentLink("cursor", platform, { ...options, target: invalidTarget }), null);
      }
      assert.equal(getAgentLink("cursor", platform, { ...options, content: "   " }), null);
      assert.equal(getAgentLink("cursor", platform, { ...options, prompt: special }), null);
      assert.equal(getAgentLink("cursor", "ios", options), null);
    }
  }
});

test("opens a read-only Cursor shared transcript on web, iOS, and Android", () => {
  const url = "https://cursor.com/s/abc123";
  const options = { action: "shared-chat", target: url };
  for (const platform of ["web", "ios", "android"]) {
    assert.equal(getAgentLink("cursor", platform, options), url);
    assert.equal(getAgentLink("cursor", platform, { ...options, target: "abc123" }), url);
    assert.equal(getAgentLink("cursor", platform, { ...options, target: url + "/?ref=fixture#ignored" }), url);
    assert.equal(getAgentRoute("cursor", platform, options.action).evidence, "documented");
    assert.equal(getAgentRoute("cursor", platform, options.action).behavior, "launch");
    assert.equal(getAgentLink("cursor", platform, { ...options, prompt: special }), null);
    for (const target of [
      "", "https://cursor.com/s/", "http://cursor.com/s/abc123", "https://cursor.com.evil.test/s/abc123",
      "https://cursor.com@evil.test/s/abc123", "https://guest@cursor.com/s/abc123", url + "/other",
      "https://cursor.com/s/a%2Fb", "https://cursor.com/s/a%0Ab", "https://cursor.com/agents/abc123",
      "../abc123", "a".repeat(129),
    ]) {
      assert.equal(getAgentLink("cursor", platform, { ...options, target }), null, target);
    }
    for (const iconOnly of [true, false]) {
      const html = renderToStaticMarkup(createElement(AgentLink, { agent: "cursor", platform, options, iconOnly }));
      assert.ok(html.includes(`href="${url}"`));
      assert.ok(html.includes("data:image/svg+xml"));
      assert.equal(html.includes(">Cursor<"), !iconOnly);
    }
  }
  assert.equal(getAgentLink("cursor", "desktop", options), null);
});

test("opens a Cursor Origin pull request on web, iOS, and Android", () => {
  const target = "https://cursor.com/codebase/acme/rocket/pull/1";
  const options = { action: "pull-request", target };
  for (const platform of ["web", "ios", "android"]) {
    assert.equal(getAgentLink("cursor", platform, options), target);
    assert.equal(getAgentLink("cursor", platform, { ...options, target: target + "/" }), target);
    const largeNumber = "https://cursor.com/codebase/Team-02/Repo.name_v2/pull/9007199254740993";
    assert.equal(getAgentLink("cursor", platform, { ...options, target: largeNumber }), largeNumber);
    assert.equal(getAgentRoute("cursor", platform, options.action).evidence, platform === "ios" ? "source" : "observed");
    assert.equal(getAgentRoute("cursor", platform, options.action).behavior, platform === "ios" ? "handoff" : "launch");
    assert.equal(getAgentLink("cursor", platform, { ...options, prompt: special }), null);
    const markup = renderToStaticMarkup(createElement(AgentLink, { agent: "cursor", platform, options }));
    assert.ok(markup.includes(`href="${target}"`));
  }
  for (const invalidTarget of [
    "acme/rocket/pull/1", "https://github.com/acme/rocket/pull/1",
    target.replace("https:", "http:"), target.replace("cursor.com", "cursor.com.invalid"),
    target.replace("cursor.com", "user@cursor.com"), target.replace("/pull/", "/Pull/"),
    target.replace("/pull/", "/pulls/"),
    target.replace("/rocket/", "/../rocket/"), target.replace("/rocket/", "/%2e%2e/"),
    target.replace("acme/rocket", "acme%2Frocket"), target.replace("/1", "/0"),
    target.replace("/1", "/-1"), target.replace("/1", "/01"),
    target + "//", target + "/files", target + "?tab=files", target + "#review", target + "\n",
  ]) {
    assert.equal(getAgentLink("cursor", "web", { ...options, target: invalidTarget }), null, invalidTarget);
  }
  assert.equal(getAgentLink("cursor", "desktop", options), null);
  assert.equal(getAgentLink("cursor", "web"), "https://cursor.com/agents");
  assert.equal(getAgentLink("cursor", "ios"), "https://cursor.com/agents");
  assert.equal(getAgentLink("cursor", "android"), "https://cursor.com/agents");
});

test("opens copied Cursor GitHub mirror pull requests on their supported surfaces", () => {
  const action = "pull-request";
  const onMap = "https://cursor.com/codebase/anysphere/everysphere/github/pull/345678901";
  const offMap = "https://cursor.com/codebase/acme/rocket/github/pull/345678901";
  for (const platform of ["web", "ios", "android"]) {
    assert.equal(getAgentLink("cursor", platform, { action, target: onMap }), onMap);
    assert.equal(getAgentLink("cursor", platform, { action, target: onMap + "/" }), onMap);
    assert.equal(getAgentLink("cursor", platform, { action, target: offMap }), platform === "ios" ? null : offMap);
    assert.equal(getAgentLink("cursor", platform, { action, target: onMap, prompt: special }), null);
    for (const invalid of [
      onMap.replace("cursor.com", "cursor.com.invalid"), onMap.replace("cursor.com", "user@cursor.com"),
      onMap.replace("/github/", "/%67ithub/"), onMap.replace("/github/", "/github/../git/"),
      onMap.replace("/345678901", "/-1"), onMap + "?tab=changes", onMap + "#review",
    ]) {
      assert.equal(getAgentLink("cursor", platform, { action, target: invalid }), null, invalid);
    }
  }
  assert.equal(getAgentLink("cursor", "ios", { action, target: onMap.replace("everysphere", "Everysphere") }), null);
  assert.equal(getAgentLink("cursor", "desktop", { action, target: onMap }), null);
});

test("opens a Claude Cowork draft with ordered local folder and file attachments", () => {
  const action = "cowork";
  const base = "claude://cowork/new";
  const prompt = "Review only + & café ☃ %2F\nKeep this unsent.";
  const folders = ["/tmp/QA café + one", "C:\\QA & two"];
  const files = ["/tmp/QA café + one/a%2Fb.md", "C:\\QA & two\\b.txt"];
  const options = { action, prompt, folders, files };
  const expected = `${base}?q=${encodeURIComponent(prompt)}` +
    folders.map((path) => `&folder=${encodeURIComponent(path)}`).join("") +
    files.map((path) => `&file=${encodeURIComponent(path)}`).join("");
  assert.equal(getAgentLink("claude", "desktop", options), expected);
  assert.equal(getAgentLink("claude", "desktop", { action }), base);
  assert.equal(getAgentLink("claude", "desktop", { action, folders: [], files: [] }), base);
  assert.equal(getAgentLink("claude", "desktop", { action, prompt: "x".repeat(14_001) }), null);
  for (const invalid of ["relative", "https://example.invalid/a.md", "/tmp/../other", "/tmp/a\nb", ""]) {
    assert.equal(getAgentLink("claude", "desktop", { action, folders: [folders[0], invalid] }), null);
    assert.equal(getAgentLink("claude", "desktop", { action, files: [invalid] }), null);
  }
  for (const invalid of [null, "/tmp/a.md", [42], Array(1)]) {
    assert.equal(getAgentLink("claude", "desktop", { action, files: invalid }), null);
  }
  for (const platform of ["web", "ios", "android", "cli", "vscode"]) {
    assert.equal(getAgentLink("claude", platform, options), null);
  }
  assert.equal(getAgentLink("claude", "desktop", { folders }), null);
  assert.equal(getAgentLink("claude-code", "desktop", options), null);
  for (const iconOnly of [false, true]) {
    const markup = renderToStaticMarkup(createElement(AgentLink, { agent: "claude", platform: "desktop", options, iconOnly }));
    assert.ok(markup.includes(`href="${expected.replaceAll("&", "&amp;")}"`));
  }
});

test("opens the correct Google Play listing for Grok and Grok Bot", () => {
  const options = { action: "install" };
  for (const [agent, packageId] of [["grok", "ai.x.grok"], ["grok-bot", "ai.x.grok.bot"]]) {
    const href = `https://play.google.com/store/apps/details?id=${packageId}`;
    assert.equal(getAgentLink(agent, "android", options), href);
    assert.equal(getAgentRoute(agent, "android", options.action).behavior, "handoff");
    assert.notEqual(getAgentLink(agent, "android"), href);
    assert.equal(getAgentLink(agent, "android", { ...options, prompt: special }), null);
    assert.equal(getAgentLink(agent, "android", { ...options, target: "com.anthropic.claude" }), null);
    for (const iconOnly of [true, false]) {
      const markup = renderToStaticMarkup(createElement(AgentLink, { agent, platform: "android", options, iconOnly }));
      assert.ok(markup.includes(`href="${href}"`));
    }
  }
});

test("discovers supported actions without replacing default routes and uses them through React", () => {
  assert.deepEqual(getAgentActions("chatgpt", "android").map(({ id }) => id), ["project", "scheduled-tasks", "shared-task", "shared-chat", "install"]);
  assert.equal(getAgentLink("chatgpt", "android"), "https://chatgpt.com/open-app");
  assert.deepEqual(getAgentActions("claude", "android").map(({ id }) => id), ["artifact", "scheduled-tasks", "scheduled-task", "install", "existing-chat", "project", "cowork-session", "shared-chat"]);
  assert.equal(getAgentLink("claude", "android"), "https://claude.ai/new");
  assert.equal(getAgentLink("claude", "android", { action: "install" }),
    "https://play.google.com/store/apps/details?id=com.anthropic.claude");
  assert.deepEqual(getAgentActions("does-not-exist", "web"), []);
  assert.equal(getAgentRoute("chatgpt", "android", "app"), null);
  assert.equal(getAgentRoute("chatgpt", "web").url, "https://chatgpt.com/");
  for (const { id } of Object.values(agents)) {
    for (const platform of platforms) {
      const actions = getAgentActions(id, platform);
      assert.equal(new Set(actions.map((action) => action.id)).size, actions.length);
      for (const action of actions) {
        assert.equal(getAgentRoute(id, platform, action.id), action);
        for (const { field } of action.inputs) assert.ok(Object.hasOwn(action.fields, field));
        for (const field of action.required) assert.ok(action.inputs.some((input) => input.field === field));
        for (const source of action.sources) assert.equal(new URL(source).protocol, "https:");
        if (action.required.length) assert.equal(getAgentLink(id, platform, { action: action.id }), null);
      }
    }
  }

  const markup = renderToStaticMarkup(createElement(AgentLink, {
    agent: "chatgpt",
    platform: "web",
    options: { action: "app", target: "sample-plugin", tool: "cad.browse" },
    children: "Open CAD",
  }));
  assert.match(markup, /href="https:\/\/chatgpt\.com\/plugins\/sample-plugin\/app\/cad\.browse"/u);
});

test("builds a single-encoded Antigravity desktop draft and preserves blank launch", () => {
  const prompt = "Agent Deeplinks QA + & café %2F\nReview only";
  const url = "antigravity://open?prompt=Agent%20Deeplinks%20QA%20%2B%20%26%20caf%C3%A9%20%252F%0AReview%20only";
  assert.equal(getAgentLink("antigravity", "desktop", { prompt }), url);
  assert.equal(new URL(url).searchParams.get("prompt"), prompt);
  assert.equal(getAgentLink("antigravity", "desktop"), "antigravity://");
  assert.equal(getAgentLink("antigravity", "desktop", { prompt: "" }), "antigravity://");
  assert.equal(getAgentRoute("antigravity", "desktop").behavior, "draft");
  for (const platform of ["web", "ios", "android"]) {
    assert.equal(getAgentLink("antigravity", platform, { prompt }), null);
  }
  for (const iconOnly of [true, false]) {
    const markup = renderToStaticMarkup(createElement(AgentLink, {
      agent: "antigravity", platform: "desktop", options: { prompt }, iconOnly,
    }));
    assert.ok(markup.includes(`href="${url}"`));
  }
});

test("opens copied ChatGPT project links on web and mobile", () => {
  const id = "g-p-12345678123442349234123456789abc";
  const uuid = "g-p-12345678-1234-4234-9234-123456789abc";
  const link = `https://chatgpt.com/g/${id}-caf%C3%A9/project`;
  const route = (platform, target) => getAgentLink("chatgpt", platform, { action: "project", target });

  assert.equal(route("web", id), `https://chatgpt.com/g/${id}/project?no_universal_links=1`);
  assert.equal(route("web", link + "?utm_source=chatgpt"), link + "?no_universal_links=1");
  assert.equal(route("ios", link + "?no_universal_links=1"), link);
  assert.equal(route("ios", link.replace("chatgpt.com", "www.chatgpt.com")), link);
  assert.equal(route("ios", link.replace("chatgpt.com", "chat.openai.com")), link);
  assert.equal(route("android", uuid), `https://chatgpt.com/g/${uuid}/project`);
  assert.equal(getAgentRoute("chatgpt", "ios", "project").behavior, "handoff");
  assert.equal(getAgentRoute("chatgpt", "desktop", "project"), null);
  for (const target of [
    "g-12345678123442349234123456789abc", "g-p-1234", `${id}--%ZZ`, `${id}\n`,
    `https://chatgpt.com/g/${id}/shared/c/1234`, `https://chatgpt.com/g/${id}/project/extra`,
    `https://chatgpt.com/g/${id}-%2F/project`, `https://example.com/g/${id}/project`,
    `https://username@chatgpt.com/g/${id}/project`, `http://chatgpt.com/g/${id}/project`,
    `https://chat.openai.com:8443/g/${id}/project`,
  ]) assert.equal(route("web", target), null);
  for (const iconOnly of [true, false]) {
    const options = { action: "project", target: link };
    const html = renderToStaticMarkup(createElement(AgentLink, { agent: "chatgpt", platform: "ios", options, iconOnly }));
    assert.ok(html.includes(`href="${link}"`));
  }
});

test("opens Grok Explore and its public categories in the browser", () => {
  const origin = "https://grok.com/explore";
  const flag = "?stay_in_browser=true";
  const route = (platform, target) => getAgentLink("grok", platform, { action: "explore", target });
  for (const platform of ["web", "ios", "android"]) {
    assert.equal(route(platform), origin + flag);
    for (const category of ["imagine", "apps", "docs", "slides", "sheets", "pdf", "bots", "plugins"]) {
      assert.equal(route(platform, category), `${origin}/${category}${flag}`);
    }
    assert.equal(route(platform, "../settings"), null);
    assert.equal(route(platform, "apps?foo=bar"), null);
    assert.equal(getAgentRoute("grok", platform, "explore").behavior, "launch");
  }
  assert.equal(route("desktop", "apps"), null);
  for (const iconOnly of [true, false]) {
    const options = { action: "explore", target: "apps" };
    const html = renderToStaticMarkup(createElement(AgentLink, { agent: "grok", platform: "web", options, iconOnly }));
    assert.ok(html.includes(`href="${origin}/apps${flag}"`));
  }
});

test("opens local files and folders in the separate Antigravity IDE", () => {
  const action = "ide-open";
  for (const [target, encoded] of [
    ["/tmp/Example + & café/a#b?c%2F.txt", "/tmp/Example%20%2B%20%26%20caf%C3%A9/a%23b%3Fc%252F.txt"],
    ["/Users/example/Project.code-workspace", "/Users/example/Project.code-workspace"],
    ["/tmp/Example folder/", "/tmp/Example%20folder/"],
    ["C:\\Projects\\File + café.txt", "/C:/Projects/File%20%2B%20caf%C3%A9.txt"],
    ["d:/Work/", "/d:/Work/"],
  ]) {
    const options = { action, target };
    const expected = "antigravity-ide://file" + encoded;
    assert.equal(getAgentLink("antigravity", "desktop", options), expected);
    for (const iconOnly of [true, false]) {
      const markup = renderToStaticMarkup(createElement(AgentLink, {
        agent: "antigravity", platform: "desktop", options, iconOnly,
      }));
      assert.ok(markup.includes(`href="${expected}"`));
    }
  }
  for (const target of [
    "relative/file.txt", "C:relative.txt", "https://example.net/file", "file:///tmp/file",
    "//host/share/file", "\\\\host\\share\\file", "/tmp/../file", "/tmp/./file", "/tmp/\nfile", "/tmp/\ud800",
  ]) assert.equal(getAgentLink("antigravity", "desktop", { action, target }), null);
  for (const platform of ["web", "ios", "android"]) {
    assert.equal(getAgentLink("antigravity", platform, { action, target: "/tmp/file" }), null);
  }
  assert.equal(getAgentRoute("antigravity", "desktop", action).behavior, "confirm");
  assert.equal(getAgentLink("antigravity", "desktop", { action, target: "/tmp/file", prompt: special }), null);
});

test("copies Antigravity Remote Control conversations across browser surfaces", () => {
  const url = "https://antigravity.google.com/r/Instance_01?p=c%2Fconversation-02";
  const options = { action: "remote-session", target: url };
  for (const platform of ["web", "ios", "android"]) {
    assert.equal(getAgentLink("antigravity", platform, options), url);
    assert.equal(getAgentLink("antigravity", platform, { ...options, target: url + "&source=inert#drop" }), url);
    assert.equal(getAgentLink("antigravity", platform, { ...options, target: url.replace("%2F", "/") }), url);
    assert.equal(getAgentLink("antigravity", platform, { ...options, prompt: special }), null);
    assert.equal(getAgentRoute("antigravity", platform, options.action).evidence, "documented");
  }
  for (const target of [
    "https://antigravity.google.com/remote",
    url.replace("/r/", "/R/"),
    "https://antigravity.google.com/r/Instance_01",
    "https://antigravity.google.com/r/Instance_01?p=files%2Fa",
    "https://antigravity.google.com/r/Instance_01?p=c%2F",
    "https://antigravity.google.com/r/Instance_01?p=c%2Fconversation%2Fextra",
    "https://antigravity.google.com/r/Instance_01?p=c%252Fconversation",
    "https://antigravity.google.com/r/Instance_01?p=c%2Fconversation&p=",
    url.replace("google.com", "google.com.example"),
    url.replace("https://", "https://someone@"),
    url + "\n",
  ]) assert.equal(getAgentLink("antigravity", "web", { ...options, target }), null, target);
  assert.equal(getAgentLink("antigravity", "desktop", options), null);
  assert.equal(getAgentLink("antigravity", "desktop"), "antigravity://");
});

test("opens the renamed Grok Build editor and preserves current Cloud Agent destinations", () => {
  const home = "https://grok.com/build";
  const id = "bc-d5c6aa40-acce-44e4-b67c-ceadf3a53d05";
  const personal = `${home}/${id}`;
  const team = `${home}/t/deeplinks-qa-example/${id}`;
  const inbox = "https://cursor.com/agents";
  const currentPersonal = `${inbox}/${id}`;
  const currentTeam = `https://cursor.com/t/deeplinks-qa-example/agents/${id}`;
  for (const platform of ["web", "ios", "android"]) {
    assert.equal(getAgentLink("grok-build", platform), inbox);
    assert.equal(getAgentLink("grok-build", platform, { cloudAgent: id }), currentPersonal);
    assert.equal(getAgentLink("grok-build", platform, { cloudAgent: personal }), currentPersonal);
    assert.equal(getAgentLink("grok-build", platform, { cloudAgent: team }), currentTeam);
    assert.equal(getAgentLink("grok-build", platform, { cloudAgent: currentTeam }), currentTeam);
    assert.equal(getAgentLink("grok-build", platform, { cloudAgent: id, prompt: special }), null);
  }
  for (const platform of ["desktop", "web"]) {
    assert.equal(getAgentLink("grok-build", platform, { prompt: special }), getAgentLink("cursor", platform, { prompt: special }));
    for (const action of ["command", "rule"]) {
      const options = { action, target: "review-rules", content: special };
      assert.equal(getAgentLink("grok-build", platform, options), getAgentLink("cursor", platform, options));
    }
  }
  for (const cloudAgent of [id, team, currentTeam]) {
    const href = `cursor://anysphere.cursor-deeplink/background-agent?bcId=${id}`;
    assert.equal(getAgentLink("grok-build", "desktop", { cloudAgent }), href);
  }
  assert.equal(getAgentLink("grok-build", "web", { session: id.slice(3) }), null);
  assert.equal(getAgentLink("grok-build", "ios", { cloudAgent: `${team}/?ref=fixture#ignored` }), currentTeam);
  assert.equal(getAgentRoute("grok-build", "android").behavior, "launch");
  for (const cloudAgent of [
    id.slice(3),
    "bc-invalid",
    `${home}/share/${id}`,
    `${home}/t/team/extra/${id}`,
    `${home}/t/%2e%2e/${id}`,
    `https://grok.com.example/build/${id}`,
    `https://grok.com@other.example/build/${id}`,
    `https://grok.com:443/build/${id}`,
    `https://grok.com/BUILD/${id}`,
    `${personal}\n`,
  ]) {
    assert.equal(getAgentLink("grok-build", "ios", { cloudAgent }), null, cloudAgent);
  }
  for (const platform of ["desktop", "cli", "vscode"]) {
    assert.equal(getAgentLink("grok-build", platform), null);
  }
  assert.equal(getAgentRoute("grok-build", "ios").behavior, "handoff");
  assert.equal(getAgentIcon("grok-build"), getAgentIcon("cursor"));
  const markup = renderToStaticMarkup(createElement(AgentLink, {
    agent: "grok-build", platform: "ios", options: { cloudAgent: team }, iconOnly: true,
  }));
  assert.ok(markup.includes(`href="${currentTeam}"`));
  assert.ok(markup.includes('aria-label="Open Grok Build on iOS"'));
});
