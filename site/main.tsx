import { createRoot } from "react-dom/client";
import { Check, Copy, Download, Github, Terminal } from "lucide-react";
import { useEffect, useState } from "react";
import type { ChangeEvent } from "react";
import {
  agents, getAgentActions, getAgentIcon, getAgentLink, getAgentRoute,
} from "../src/index.js";
import type { AgentActionId, AgentId, LinkOptions, Platform } from "../src/index.js";
import { AgentIcon } from "../src/react.js";
import { Button } from "./components/ui/button.js";
import "./styles.css";

const REPOSITORY = "https://github.com/SlopDotCash/deeplinks.fun";
const RELEASE_ZIP = `${REPOSITORY}/releases/latest/download/agent-deeplinks.zip`;
const INSTALL_SOURCES = [
  { label: "GitHub release", specifier: `${REPOSITORY}/releases/latest/download/agent-deeplinks.tgz` },
  { label: "npm registry", specifier: "agent-deeplinks" },
] as const;
const LIVE_PROMPT = "tell me about deeplinks.fun";

const CODE_SNIPPET = `import { getAgentLink } from "agent-deeplinks"

const url = getAgentLink("claude", "desktop", {
  prompt: "tell me about deeplinks.fun",
})`;

type TabId = "desktop" | "web" | "mobile";
type MobileOs = "ios" | "android";
type ActivePlatform = "desktop" | "web" | "ios" | "android";

const TABS: readonly { id: TabId; label: string }[] = [
  { id: "desktop", label: "Desktop" },
  { id: "web", label: "Web" },
  { id: "mobile", label: "Mobile" },
];

const DESKTOP_CHAT_AGENTS = ["chatgpt", "codex"] as const;
type DesktopChatAgent = (typeof DESKTOP_CHAT_AGENTS)[number];

type DesktopToolField = "cwd" | "repo" | "session" | "workspace" | "path" | "originUrl" | "folders" | "files" | "target" | "marketplacePath" | "mode"
  | "imageUrl" | "description" | "spriteVersionNumber" | "server" | "gatewayName";

interface DesktopToolExample {
  agent: "claude" | "claude-code" | "github-copilot" | "codex" | "openclaw";
  platform: "cli" | "vscode" | "desktop";
  action?: AgentActionId;
  label: string;
  name: string;
  fields: readonly { key: DesktopToolField; label: string; placeholder: string }[];
  note: string;
  invalidInput: string;
}

const DESKTOP_TOOL_EXAMPLES: readonly DesktopToolExample[] = [
  {
    agent: "claude", platform: "desktop", action: "cowork", label: "Cowork draft", name: "Claude Cowork",
    fields: [
      { key: "folders", label: "Absolute folders (optional, one per line)", placeholder: "/absolute/path/to/folder" },
      { key: "files", label: "Absolute files (optional, one per line)", placeholder: "/absolute/path/to/notes.md" },
    ],
    note: "Review the linked files and folders in Claude before sending.",
    invalidInput: "Enter one absolute local path per line and check the draft length.",
  },
  {
    agent: "claude-code", platform: "cli", label: "Terminal", name: "Claude Code in Terminal",
    fields: [
      { key: "cwd", label: "Absolute working directory (optional)", placeholder: "/absolute/path/to/project" },
      { key: "repo", label: "Local GitHub repository (optional)", placeholder: "owner/repo" },
    ],
    note: "Requires Claude Code’s registered terminal handler. A working directory takes precedence over a repository.",
    invalidInput: "Check the absolute directory, repository slug, and prompt length.",
  },
  {
    agent: "claude-code", platform: "vscode", label: "VS Code", name: "Claude Code in VS Code",
    fields: [{ key: "session", label: "Claude Code session ID (optional)", placeholder: "Session ID from the open workspace" }],
    note: "Requires the Claude Code extension. A saved session uses the workspace open in VS Code.",
    invalidInput: "Enter a valid Claude Code session ID.",
  },
  {
    agent: "github-copilot", platform: "vscode", label: "VS Code Agents", name: "VS Code Agents",
    fields: [{ key: "workspace", label: "Workspace folder URI (optional)", placeholder: "file:///absolute/path/to/project" }],
    note: "Opens a draft in the VS Code Agents window.",
    invalidInput: "Enter a file or VS Code Remote folder URI.",
  },
  {
    agent: "codex", platform: "desktop", label: "Workspace draft", name: "Codex workspace draft",
    fields: [
      { key: "path", label: "Absolute workspace folder (optional)", placeholder: "/absolute/path/to/project" },
      { key: "originUrl", label: "Git remote URL (optional)", placeholder: "https://github.com/owner/repo.git" },
    ],
    note: "Codex checks the local folder first. If that folder is unavailable, it looks for a workspace with the Git remote.",
    invalidInput: "Enter an absolute local workspace folder.",
  },
  {
    agent: "codex", platform: "desktop", action: "local-plugin", label: "Local plugin", name: "Codex local plugin",
    fields: [
      { key: "target", label: "Plugin name", placeholder: "my-plugin" },
      { key: "marketplacePath", label: "Absolute local marketplace file", placeholder: "/absolute/path/.agents/plugins/marketplace.json" },
      { key: "mode", label: "Destination", placeholder: "" },
    ],
    note: "Use a marketplace.json file on the same computer as the desktop app.",
    invalidInput: "Enter a plugin name and an absolute path to marketplace.json.",
  },
  {
    agent: "codex", platform: "desktop", action: "pet-install", label: "Pet review", name: "Codex pet review",
    fields: [
      { key: "target", label: "Pet name", placeholder: "Dewey" },
      { key: "imageUrl", label: "HTTPS sprite-sheet URL", placeholder: "https://example.com/pets/spritesheet.webp" },
      { key: "description", label: "Description (optional)", placeholder: "" },
      { key: "spriteVersionNumber", label: "Sprite-sheet format", placeholder: "" },
    ],
    note: "Pets must be enabled in the desktop app.",
    invalidInput: "Enter a pet name and an HTTPS sprite-sheet URL.",
  },
  {
    agent: "openclaw", platform: "desktop", label: "Mac Gateway", name: "OpenClaw Mac Gateway",
    fields: [
      { key: "server", label: "Gateway HTTPS address", placeholder: "https://gateway.example.com/operator/" },
      { key: "gatewayName", label: "Gateway display name (optional)", placeholder: "Research" },
    ],
    note: "The Mac app opens Add Gateway. Choose Connect after reviewing the address.",
    invalidInput: "Enter a Gateway HTTPS address without credentials or query parameters.",
  },
];

const DISPLAY_ORDER: readonly string[] = [
  "chatgpt",
  "claude",
  "claude-duet",
  "grok-build",
  "claude-code",
  "codex",
  "github-copilot",
  "gemini",
  "perplexity",
  "grok",
  "grok-bot",
  "t3-code",
  "openclaw",
  "meta-ai",
  "antigravity",
  "opencode",
  "kimi",
  "kimi-code",
  "meta-muse",
  "zcode",
  "hermes",
];

interface ResolvedTile {
  id: AgentId;
  name: string;
  platform: Platform;
  href: string | null;
  hasPrompt: boolean;
  setupField?: "directory" | "server";
}

interface ActionExample {
  key: string;
  agent: AgentId;
  agentName: string;
  label: string;
  href: string;
}

interface ActionExampleSpec {
  label: string | ((platform: ActivePlatform) => string);
  options: (platform: ActivePlatform) => Omit<LinkOptions, "action">;
}

interface DestinationExample {
  agent: AgentId;
  label: string;
  inputLabel: string;
  linkLabel?: string;
  note?: string;
  placeholder?: string;
  action?: AgentActionId;
  field?: "session" | "directory" | "task";
  platform?: ActivePlatform;
}

const DESTINATION_EXAMPLES: readonly DestinationExample[] = [
  { agent: "grok-build", label: "Cloud Agent", inputLabel: "Cloud Agent ID or URL", placeholder: "https://cursor.com/agents/bc-…" },
  { agent: "grok-build", label: "Origin PR", inputLabel: "Origin pull request URL",
    placeholder: "https://cursor.com/codebase/acme/rocket/pull/1", action: "pull-request",
    note: "Paste a pull request link copied from Origin. For GitHub mirrors outside Cursor’s iOS association, use Web." },
  { agent: "grok-build", label: "Shared transcript", inputLabel: "Transcript ID or URL",
    placeholder: "https://cursor.com/s/abc123", action: "shared-chat" },
  { agent: "grok-build", label: "Shared Canvas", inputLabel: "Canvas share link or ID",
    placeholder: "https://cursor.com/c/abc123", action: "shared-canvas",
    note: "Viewing requires access to the Cursor team that published the canvas." },
  { agent: "chatgpt", label: "Shared chat", inputLabel: "ChatGPT share link or ID",
    placeholder: "https://chatgpt.com/share/…", action: "shared-chat" },
  { agent: "chatgpt", label: "project", inputLabel: "ChatGPT project link or ID",
    placeholder: "https://chatgpt.com/g/g-p-…/project", action: "project",
    note: "Sign in to a ChatGPT account with access to the project." },
  { agent: "chatgpt", label: "Shared scheduled task", inputLabel: "Copied ChatGPT scheduled task link or ID",
    placeholder: "https://chatgpt.com/s/task_…", action: "shared-task",
    linkLabel: "Open a shared ChatGPT task" },
  { agent: "codex", label: "Shared chat", inputLabel: "Codex share link or ID",
    placeholder: "https://chatgpt.com/s/cx_…", action: "shared-chat" },
  { agent: "codex", label: "Cloud task", inputLabel: "Cloud task ID or URL",
    placeholder: "task_… or https://chatgpt.com/codex/tasks/…", field: "task" },
  { agent: "codex", label: "Settings section", inputLabel: "Settings section", action: "settings" },
  { agent: "codex", label: "Add SSH host", inputLabel: "SSH host alias", placeholder: "build-box",
    action: "add-ssh-host", linkLabel: "Add SSH host to Codex",
    note: "Use an alias from your SSH config. Codex adds it with automatic connection disabled." },
  { agent: "claude", label: "Shared chat", inputLabel: "Claude share link or ID",
    placeholder: "https://claude.ai/share/…", action: "shared-chat" },
  { agent: "claude", label: "Artifact", inputLabel: "Copied Claude artifact URL",
    placeholder: "https://claude.ai/artifact/…", action: "artifact",
    linkLabel: "Open a Claude artifact" },
  { agent: "claude", label: "Scheduled task", inputLabel: "Copied Claude scheduled task link or ID",
    placeholder: "https://claude.ai/scheduled-task/trig_…", action: "scheduled-task",
    linkLabel: "Open a Claude scheduled task" },
  { agent: "claude-code", label: "Artifact", inputLabel: "Copied Claude Code artifact URL",
    placeholder: "https://claude.ai/code/artifact/…", action: "artifact",
    linkLabel: "Open a Claude Code artifact" },
  { agent: "claude", label: "Existing chat", inputLabel: "Claude chat ID or URL",
    placeholder: "https://claude.ai/chat/…", action: "existing-chat" },
  { agent: "claude", label: "Project", inputLabel: "Claude project ID or URL",
    placeholder: "https://claude.ai/project/…", action: "project" },
  { agent: "claude", label: "Cowork session", inputLabel: "Cowork session ID or URL",
    placeholder: "https://claude.ai/cowork/session_…", action: "cowork-session" },
  { agent: "claude-code", label: "Cloud session", inputLabel: "Cloud session ID or URL",
    placeholder: "https://claude.ai/code/session_…", field: "session" },
  { agent: "grok", label: "Shared chat", inputLabel: "Grok share link or ID",
    placeholder: "https://grok.com/share/…", action: "shared-chat" },
  { agent: "grok", label: "Explore", inputLabel: "Explore category", action: "explore" },
  { agent: "grok", label: "Imagine post", inputLabel: "Grok Imagine post link or ID",
    placeholder: "https://grok.com/imagine/post/…", action: "imagine-post" },
  { agent: "grok", label: "Published app", inputLabel: "Published Grok app link",
    placeholder: "https://tiny-city.grok.me/", action: "published-app" },
  { agent: "grok-bot", label: "Public Page", inputLabel: "Public Grok Bot Page link",
    placeholder: "https://bot-team-kanban-example-2ncd.pages.grok.bot/", action: "bot-page" },
  { agent: "grok-bot", label: "Marketplace", inputLabel: "Grok Bot Marketplace URL or path",
    placeholder: "https://grok.com/marketplace/bots/projects-manager", action: "bot-marketplace" },
  { agent: "grok-bot", label: "Team skill", inputLabel: "Copied Grok Bot team skill link",
    placeholder: "https://cursor.com/marketplace?pluginId=…", action: "skill",
    note: "Copy the link from the skill’s Published menu in Grok Bot. Sign in to Cursor with access to the team." },
  { agent: "grok-bot", label: "Settings", inputLabel: "Settings ID or copied Grok Bot link",
    placeholder: "appearance", action: "settings", platform: "desktop" },
  { agent: "antigravity", label: "Marketplace plugin", inputLabel: "Antigravity plugin name or copied link",
    placeholder: "firebase", action: "plugin", linkLabel: "Open an Antigravity Marketplace plugin" },
  { agent: "antigravity", label: "Marketplace skill", inputLabel: "Copied Antigravity skill link",
    placeholder: "antigravity://customizations/marketplaces/…/skills/…", action: "skill", platform: "desktop",
    linkLabel: "Open an Antigravity Marketplace skill", note: "Paste a standalone Marketplace skill link. For a bundled skill, open its plugin and choose Skills." },
  { agent: "kimi", label: "Shared chat", inputLabel: "Kimi share link or ID",
    placeholder: "https://www.kimi.ai/share/…", action: "shared-chat" },
  { agent: "kimi", label: "Kimi+ assistant", inputLabel: "Kimi+ assistant ID or URL",
    placeholder: "https://www.kimi.com/kimiplus/…", action: "assistant", linkLabel: "Open a Kimi+ assistant" },
  { agent: "kimi", label: "Published site", inputLabel: "Published Kimi site URL",
    placeholder: "https://afmckjglo24bk.ok.kimi.link/", action: "published-app" },
  { agent: "kimi-code", label: "Remote Control device or session", inputLabel: "Copied Kimi Code Remote Control link",
    placeholder: "https://code-rc.kimi.ai/devices/…/", action: "remote-computer",
    note: "Copy a Remote Control link from Kimi Code Desktop or the CLI. Sign in with the same Kimi account and region as the host." },
  { agent: "kimi-code", label: "Saved session", inputLabel: "Session ID or copied Kimi Code link",
    placeholder: "kimi-code://sessions/session-id", action: "existing-chat", platform: "desktop",
    note: "In Kimi Code Desktop 1.6.0 or later, choose Copy session link in the session menu." },
  { agent: "zcode", label: "Shared chat", inputLabel: "ZCode share link or code",
    placeholder: "https://zcode.z.ai/share/…", action: "shared-chat" },
  { agent: "zcode", label: "Manage shares", inputLabel: "Page language", action: "manage-shares",
    linkLabel: "Manage ZCode shares", note: "Sign in with the account you used to create the shares." },
  { agent: "zcode", label: "Local Web workspace", inputLabel: "Local ZCode Web URL",
    placeholder: "http://127.0.0.1:3030/", action: "local-web" },
  { agent: "zcode", label: "Remote Control computer", inputLabel: "Copied ZCode Remote Control link",
    placeholder: "https://zcode.z.ai/remote/v4?sid=…&app_version=4.0.0", action: "remote-computer",
    note: "Copy the link from ZCode’s Mobile remote control panel. Sign in with the same account and region as the computer." },
  { agent: "t3-code", label: "Pull request", inputLabel: "GitHub pull request URL or owner/repo#number",
    placeholder: "https://github.com/owner/repo/pull/1", action: "pull-request" },
  { agent: "t3-code", label: "Existing thread", inputLabel: "Copied T3 Code thread link",
    placeholder: "https://app.t3.codes/threads/environment/thread", field: "session" },
  { agent: "t3-code", label: "Server pairing", inputLabel: "T3 Code CLI pairing URL or app link",
    placeholder: "https://t3.example.com/pair#token=…", action: "server-pair", platform: "desktop",
    linkLabel: "Review T3 Code pairing", note: "T3 Code asks you to confirm the backend address before using the one-time token." },
  { agent: "t3-code", label: "Server pairing", inputLabel: "T3 Code CLI pairing URL or app link",
    placeholder: "https://t3.example.com/pair#token=…", action: "server-pair", platform: "web",
    linkLabel: "Pair T3 Code in the browser", note: "Opening the link in a signed-out browser uses the one-time token." },
  { agent: "t3-code", label: "Hosted pairing review", inputLabel: "T3 Code pairing URL or app link",
    placeholder: "https://t3.example.com/pair#token=…", action: "hosted-server-pair", platform: "web",
    linkLabel: "Review T3 Code pairing in the hosted app", note: "T3 Code shows the HTTPS address before using the one-time token." },
  { agent: "antigravity", label: "IDE file or folder", inputLabel: "Absolute local path",
    placeholder: "/absolute/path/to/project", action: "ide-open" },
  { agent: "openclaw", label: "Shared chat", inputLabel: "Copied OpenClaw public link",
    placeholder: "https://gateway.example.com/chat/main/session-01234567", action: "shared-chat",
    note: "Use Copy public link from a session with public access enabled." },
  { agent: "openclaw", label: "Session preview", inputLabel: "Copied OpenClaw preview link",
    placeholder: "https://gateway.example.com/share/chat/main/session-01234567", action: "session-preview",
    note: "Choose Advanced → Copy details → Preview link. The preview keeps the session’s access requirements." },
  { agent: "opencode", label: "project draft", inputLabel: "Absolute local folder",
    placeholder: "/absolute/path/to/project", field: "directory", platform: "desktop",
    note: "OpenCode 2.4.3 asks you to review the folder and optional draft before opening it." },
  { agent: "opencode", label: "project folder", inputLabel: "Absolute local folder",
    placeholder: "/absolute/path/to/project", action: "project", platform: "desktop" },
  { agent: "opencode", label: "saved session", inputLabel: "OpenCode session ID or desktop link",
    placeholder: "opencode://session/ses_…", action: "existing-chat", platform: "desktop",
    note: "Requires OpenCode Desktop 2.4.4 or later and a server that has the session." },
  { agent: "opencode", label: "server pairing", inputLabel: "OpenCode CLI or Copy/Share pairing URL",
    placeholder: "opencode-ios://pair?…", action: "server-pair", platform: "android", linkLabel: "Review OpenCode pairing" },
  { agent: "hermes", label: "saved session", inputLabel: "Session ID or copied Hermes URL",
    placeholder: "20261127_222101_a1b2c3", field: "session", platform: "web",
    note: "Use the tab already signed in to Hermes. A session ID uses the default local Gateway. For another Gateway, paste its saved-session URL." },
  { agent: "hermes", label: "saved session", inputLabel: "Hermes session ID",
    placeholder: "20261127_222101_a1b2c3", field: "session", platform: "desktop",
    note: "Connect Hermes Desktop to the Gateway that owns the saved session." },
];

const ACTION_EXAMPLES: Partial<Record<AgentId, Partial<Record<AgentActionId, ActionExampleSpec>>>> = {
  chatgpt: {
    install: { label: installExampleLabel, options: () => ({}) },
    "scheduled-tasks": {
      label: "Scheduled",
      options: () => ({}),
    },
    app: {
      label: "Plugin app",
      options: () => ({
        target: "plugin_asdk_app_6abadab6e7d881919e7491d52c7846e8",
        tool: "cad.browse",
        appPath: "/parts/part_joystick",
      }),
    },
    plugin: {
      label: "Plugin listing",
      options: (platform) =>
        platform === "desktop"
          ? { target: "openai-developers@openai-curated" }
          : { target: "plugin_asdk_app_6abadab6e7d881919e7491d52c7846e8" },
    },
    "plugin-install": {
      label: "Plugin install",
      options: (platform) =>
        platform === "desktop"
          ? { target: "openai-developers", marketplace: "openai-curated" }
          : { target: "Plugin_60db802073a48191b7256d1c268d7a47" },
    },
    "plugin-chat": {
      label: "Plugin chat",
      options: (platform) =>
        platform === "desktop"
          ? { target: "openai-developers@openai-curated", prompt: LIVE_PROMPT }
          : { target: "Plugin_60db802073a48191b7256d1c268d7a47", prompt: LIVE_PROMPT },
    },
    "custom-gpt": {
      label: "Custom GPT",
      options: () => ({ target: "g-1234-sample" }),
    },
  },
  codex: {
    plugin: {
      label: "Plugin details",
      options: () => ({ target: "openai-developers@openai-curated" }),
    },
    "plugin-install": {
      label: "Plugin install",
      options: () => ({ target: "openai-developers", marketplace: "openai-curated" }),
    },
    "plugin-chat": {
      label: "Plugin chat",
      options: () => ({ target: "openai-developers@openai-curated", prompt: LIVE_PROMPT }),
    },
    settings: {
      label: "Settings",
      options: () => ({}),
    },
    skills: {
      label: "Skills",
      options: () => ({}),
    },
    automations: {
      label: "Scheduled",
      options: () => ({}),
    },
  },
  claude: {
    "scheduled-tasks": {
      label: "Scheduled",
      options: () => ({}),
    },
    install: {
      label: installExampleLabel,
      options: () => ({}),
    },
    plugin: {
      label: "Plugin details",
      options: () => ({ target: "268ba6b9-a27c-4bc8-9dc2-2a0b5ab79bfb@anthropic-plugin-directory" }),
    },
    connector: {
      label: "Connector",
      options: () => ({ target: "ringcentral-chat" }),
    },
    "plugin-install": {
      label: "Cowork plugin",
      options: () => ({ target: "slack", marketplace: "anthropics/knowledge-work-plugins" }),
    },
  },
  "claude-duet": {
    waitlist: { label: "Waitlist", options: () => ({}) },
    install: { label: "Install", options: () => ({}) },
  },
  "claude-code": {
    projects: { label: "Projects", options: () => ({}) },
    "scheduled-tasks": { label: "Scheduled", options: () => ({}) },
  },
  "grok-build": {
    install: { label: installExampleLabel, options: () => ({}) },
    plugin: {
      label: "Marketplace plugin",
      options: () => ({ target: "cursor/google-drive" }),
    },
    "mcp-install": {
      label: "MCP install",
      options: () => ({
        target: "deeplinks",
        config: JSON.stringify({ url: "https://deeplinks.fun/mcp" }),
      }),
    },
    command: {
      label: "Command",
      options: () => ({ target: "review-command", content: LIVE_PROMPT }),
    },
    rule: {
      label: "Rule",
      options: () => ({ target: "review-rule", content: "Keep deeplinks verified and minimal." }),
    },
  },
  gemini: {
    gem: {
      label: "Gem",
      options: () => ({ target: "gem-id" }),
    },
    "launch-macos": {
      label: "Mac app",
      options: () => ({}),
    },
  },
  perplexity: {
    project: {
      label: "Shared project",
      options: () => ({ target: "https://www.perplexity.ai/collections/sample-Project.Id" }),
    },
  },
  grok: {
    install: {
      label: "Install",
      options: () => ({}),
    },
    "imagine-post": {
      label: "Public Imagine post",
      options: () => ({ target: "https://grok.com/imagine/post/8d29841d-c4d9-4029-88e0-341a1c7dc019" }),
    },
    "published-app": {
      label: "Tiny City example",
      options: () => ({ target: "https://tiny-city.grok.me/" }),
    },
  },
  "grok-bot": {
    install: {
      label: installExampleLabel,
      options: () => ({}),
    },
    settings: {
      label: "Appearance settings",
      options: () => ({ target: "appearance" }),
    },
    plugin: {
      label: "Marketplace plugin",
      options: () => ({ target: "https://x.ai/bot/plugin/674" }),
    },
    "team-plugin": {
      label: "Team plugin",
      options: () => ({ target: "456" }),
    },
    "team-bot": {
      label: "Team Bot",
      options: () => ({ target: "3f937d36-4777-4c7c-9139-a8a48a38c7fe" }),
    },
    "bot-template": {
      label: "Bot template",
      options: () => ({ target: "https://x.ai/bot/W4Z5pvEm6UgCml48Ig4dT/thoth" }),
    },
    "bot-marketplace": {
      label: "Bot Marketplace",
      options: () => ({}),
    },
    "bot-page": {
      label: "Public Page",
      options: () => ({ target: "https://bot-team-kanban-example-2ncd.pages.grok.bot/" }),
    },
  },
  "meta-muse": {
    install: { label: installExampleLabel, options: () => ({}) },
  },
  zcode: {
    install: { label: "Download desktop app", options: () => ({}) },
  },
  antigravity: {
    install: { label: "Download desktop app", options: () => ({}) },
    marketplace: {
      label: "Marketplace",
      options: () => ({}),
    },
    plugin: {
      label: "Marketplace plugin",
      options: (platform) =>
        platform === "desktop"
          ? { target: "antigravity://customizations/marketplaces/antigravity-plugins-partners/plugins/stripe" }
          : { target: "firebase" },
    },
    "remote-session": {
      label: "Remote session",
      options: () => ({ target: "https://antigravity.google.com/r/instance-id?p=c%2Fconversation-id" }),
    },
  },
  hermes: {
    install: {
      label: "Get desktop app",
      options: () => ({}),
    },
    "mcp-install": {
      label: "MCP review",
      options: () => ({ target: "example", config: JSON.stringify({ url: "https://example.com/mcp" }) }),
    },
    "skill-install": {
      label: "Skill install",
      options: () => ({ target: "official/security/1password" }),
    },
    "plugin-install": {
      label: "Marketplace plugin",
      options: () => ({ target: "hermes-workbench" }),
    },
  },
  openclaw: {
    install: {
      label: (platform) => platform === "desktop" || platform === "web" ? "Desktop setup" : "Install",
      options: () => ({}),
    },
    "plugin-install": {
      label: "ClawHub plugin",
      options: () => ({ target: "@openclaw/discord" }),
    },
    "skill-install": {
      label: "ClawHub skill",
      options: () => ({ target: "@steipete/weather" }),
    },
    "template-install": {
      label: "ClawHub template",
      options: () => ({ target: "@jjjhenriksen/travel-copilot" }),
    },
  },
  opencode: {
    install: {
      label: installExampleLabel,
      options: () => ({}),
    },
    "server-pair": {
      label: "Pair server",
      options: (platform) => platform === "android" ? {} : { target: "https://code.example.com/auth/connect/example_code" },
    },
  },
  "t3-code": {
    install: { label: installExampleLabel, options: () => ({}) },
    "add-environment": {
      label: "Add environment",
      options: () => ({}),
    },
  },
  kimi: {
    install: { label: installExampleLabel, options: () => ({}) },
    "agent-mode": {
      label: "General Agent",
      options: () => ({}),
    },
    "agent-swarm": {
      label: "Agent Swarm",
      options: () => ({}),
    },
    "website-builder": {
      label: "Build",
      options: () => ({}),
    },
    slides: { label: "Slides", options: () => ({}) },
    docs: { label: "Docs", options: () => ({}) },
    sheets: { label: "Sheets", options: () => ({}) },
    design: { label: "Design", options: () => ({}) },
    "deep-research": { label: "Deep Research", options: () => ({}) },
    "3d-make": { label: "3D Make", options: () => ({}) },
    marketplace: { label: "Plugins", options: () => ({}) },
    skills: { label: "Skill Store", options: () => ({}) },
    "assistant-gallery": { label: "Explore Kimi+", options: () => ({}) },
    assistant: { label: "Kimi+ assistant example", options: () => ({ target: "conphm0t7laghegf9jv0" }) },
    "published-app": {
      label: "Crewbench example",
      options: () => ({ target: "https://afmckjglo24bk.ok.kimi.link/" }),
    },
    "shared-chat": {
      label: "Public chat example",
      options: () => ({ target: "https://www.kimi.com/share/d1qvs6d96bk3t9j9ble0" }),
    },
  },
  "kimi-code": {
    install: { label: installExampleLabel, options: () => ({}) },
  },
};

function installExampleLabel(platform: ActivePlatform): string {
  return platform === "desktop" || platform === "web" ? "Download desktop app" : "Install";
}

function isHttpUrl(url: string): boolean {
  return url.startsWith("https://") || url.startsWith("http://");
}

function linkAttrs(href: string) {
  return isHttpUrl(href) ? { target: "_blank" as const, rel: "noopener noreferrer" } : {};
}

function displayRank(id: string): number {
  const index = DISPLAY_ORDER.indexOf(id);
  return index === -1 ? DISPLAY_ORDER.length : index;
}

function detectInitialEnvironment(): { tab: TabId; mobileOs: MobileOs; isMobileVisitor: boolean } {
  if (typeof navigator === "undefined") {
    return { tab: "desktop", mobileOs: "ios", isMobileVisitor: false };
  }
  const ua = navigator.userAgent || "";
  const uaData = (navigator as Navigator & {
    userAgentData?: { platform?: string; mobile?: boolean };
  }).userAgentData;

  const isAndroid = /Android/i.test(ua) || uaData?.platform === "Android";
  const isIos =
    /iPhone|iPad|iPod/i.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

  if (isIos) return { tab: "mobile", mobileOs: "ios", isMobileVisitor: true };
  if (isAndroid) return { tab: "mobile", mobileOs: "android", isMobileVisitor: true };
  if (uaData?.mobile) return { tab: "mobile", mobileOs: "ios", isMobileVisitor: true };
  return { tab: "desktop", mobileOs: "ios", isMobileVisitor: false };
}

function resolvePlatformTiles(platform: Platform): ResolvedTile[] {
  const tiles: ResolvedTile[] = [];

  for (const entry of Object.values(agents)) {
    if (entry.id === "cursor") continue; // Grok Build replaced Cursor; keep the legacy SDK ID.
    const route = getAgentRoute(entry.id, platform);
    if (!route) continue;

    if (entry.id === "openclaw" && (platform === "web" || platform === "android")) {
      tiles.push({ id: entry.id, name: entry.name, platform, href: null, hasPrompt: false, setupField: "server" });
      continue;
    }

    let href: string | null = null;
    let hasPrompt = false;

    if (route.fields?.prompt) {
      href = getAgentLink(entry.id, platform, {
        prompt: LIVE_PROMPT,
        allowExperimental: true,
        allowSend: true,
      });
      if (href) hasPrompt = true;
    }

    if (!href) {
      href = getAgentLink(entry.id, platform, {
        allowExperimental: true,
        allowSend: true,
      });
    }

    const required = route.required?.length === 1 ? route.required[0] : undefined;
    const setupField = !href && (required === "directory" || required === "server") ? required : undefined;
    if (!href && !setupField) continue;
    tiles.push({ id: entry.id, name: entry.name, platform, href, hasPrompt, setupField });
  }

  return tiles.sort((a, b) => {
    const promptDelta = Number(b.hasPrompt) - Number(a.hasPrompt);
    if (promptDelta !== 0) return promptDelta;
    return displayRank(a.id) - displayRank(b.id);
  });
}

function resolveActionExamples(platform: ActivePlatform): ActionExample[] {
  const examples: ActionExample[] = [];
  const seenHrefs = new Set<string>();
  const orderedAgents = Object.values(agents).sort((a, b) => displayRank(a.id) - displayRank(b.id));

  for (const agent of orderedAgents) {
    const actions = getAgentActions(agent.id, platform);
    for (const action of actions) {
      // Codex showcases the shared desktop plugin and utility routes.
      if (platform === "desktop" && agent.id === "chatgpt" && action.id !== "app" && action.id !== "install") continue;

      const spec = ACTION_EXAMPLES[agent.id]?.[action.id];
      if (!spec) continue;

      const href = getAgentLink(agent.id, platform, {
        action: action.id,
        ...spec.options(platform),
      });
      if (!href || seenHrefs.has(href)) continue;
      seenHrefs.add(href);

      examples.push({
        key: `${agent.id}-${platform}-${action.id}`,
        agent: agent.id,
        agentName: agent.name,
        label: typeof spec.label === "function" ? spec.label(platform) : spec.label,
        href,
      });
    }
  }

  return examples;
}

const tilesByPlatform: Record<ActivePlatform, ResolvedTile[]> = {
  desktop: resolvePlatformTiles("desktop"),
  web: resolvePlatformTiles("web"),
  ios: resolvePlatformTiles("ios"),
  android: resolvePlatformTiles("android"),
};

const examplesByPlatform: Record<ActivePlatform, ActionExample[]> = {
  desktop: resolveActionExamples("desktop"),
  web: resolveActionExamples("web"),
  ios: resolveActionExamples("ios"),
  android: resolveActionExamples("android"),
};

function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);

  return (
    <Button
      type="button"
      size="icon-sm"
      variant="ghost"
      aria-label={copied ? "Copied" : label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
        } catch {
          setCopied(false);
        }
      }}
    >
      {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
    </Button>
  );
}

function InstallCommand() {
  const [source, setSource] = useState<(typeof INSTALL_SOURCES)[number]>(INSTALL_SOURCES[0]);

  return (
    <>
      <div className="view-toggle install-source" role="group" aria-label="Install source">
        {INSTALL_SOURCES.map((option) => (
          <button
            key={option.specifier}
            type="button"
            className="view-option"
            aria-pressed={source === option}
            onClick={() => setSource(option)}
          >
            {option.label}
          </button>
        ))}
      </div>
      <div className="code-bar">
        <span className="code-prefix" aria-hidden="true">$</span>
        <code>
          <span className="tok-cmd">npm</span>{" "}
          <span className="tok-arg">install</span>{" "}
          <span className="tok-url">{source.specifier}</span>
        </code>
        <CopyButton key={source.specifier} value={`npm install ${source.specifier}`} label="Copy install command" />
      </div>
    </>
  );
}

function AgentLogo({ agent }: { agent: AgentId }) {
  const hasIcon = Boolean(getAgentIcon(agent));
  return (
    <span className="agent-icon-wrap" aria-hidden="true">
      {hasIcon ? <AgentIcon agent={agent} width={20} height={20} /> : <Terminal size={16} />}
    </span>
  );
}

function LinkSetup({ tile, iconOnly }: { tile: ResolvedTile; iconOnly: boolean }) {
  const [value, setValue] = useState("");
  const [session, setSession] = useState("");
  if (!tile.setupField) return null;
  const isDirectory = tile.setupField === "directory";
  const isHermes = tile.id === "hermes";
  const acceptsSession = (tile.id === "opencode" || isHermes) && tile.setupField === "server";
  const label = isDirectory ? "Local folder"
    : tile.id === "opencode" ? "OpenCode server origin"
      : isHermes ? "Hermes Web Access address" : "Gateway address";
  const example = isDirectory ? "/absolute/path/to/project"
    : tile.id === "opencode" ? "https://opencode.example.com" : "https://agent.example.com";
  const options = { [tile.setupField]: isDirectory ? value : value.trim() };
  const sessionLink = acceptsSession ? session.trim() : "";
  const href = getAgentLink(tile.id, tile.platform, { ...options, ...(sessionLink && { session: sessionLink }) });
  const needsSessionCorrection = sessionLink && !href && (isHermes || getAgentLink(tile.id, tile.platform, options));
  const sameTab = isHermes && Boolean(sessionLink);
  const sessionCorrection = isHermes ? "Enter a Web Access address with a session ID, or paste the full saved-session URL."
    : "Enter a session ID or copied link from this server.";

  return (
    <div role="region" aria-label={`Configure ${tile.name} link`} className="link-setup">
      <label>
        {label}
        <input
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder={example}
          inputMode={isDirectory ? "text" : "url"}
          autoComplete="off"
          spellCheck={false}
        />
      </label>
      {acceptsSession && (
        <label>
          Session ID or copied link (optional)
          <input value={session} onChange={(event) => setSession(event.target.value)}
            placeholder={isHermes ? "20261127_222101_a1b2c3 or a copied link" : "ses_… or a link from this server"}
            autoComplete="off" autoCapitalize="off" spellCheck={false}
            aria-invalid={Boolean(needsSessionCorrection)} />
        </label>
      )}
      {href ? (
        <Button asChild variant="ghost" className={iconOnly ? "agent-btn agent-btn-icon" : "agent-btn"}>
          <a href={href} {...(!sameTab && linkAttrs(href))} aria-label={`Open ${tile.name}`} title={tile.name}>
            <AgentLogo agent={tile.id} />
            {!iconOnly && <span className="agent-name">Open {tile.name}</span>}
          </a>
        </Button>
      ) : (value.trim() || sameTab) && <p role="status">
        {needsSessionCorrection ? sessionCorrection
          : isDirectory ? "Enter an absolute folder path." : "Enter a valid server address."}
      </p>}
      {isHermes && <p className="session-setup-note">Open saved sessions in the tab already signed in to Hermes.</p>}
    </div>
  );
}

function OpenClawLinkSetup({ platform, iconOnly }: { platform: Platform; iconOnly: boolean }) {
  const [address, setAddress] = useState("");
  const [copiedLink, setCopiedLink] = useState("");
  const [prompt, setPrompt] = useState("");
  const server = address.trim();
  const session = copiedLink.trim();
  const validServer = server && getAgentLink("openclaw", platform, { server });
  const validSession = !session || (validServer && getAgentLink("openclaw", platform, { server, session }));
  const href = validServer && validSession && getAgentLink("openclaw", platform, { server, session, prompt });
  const error = server && (!validServer ? "Enter a Gateway address without credentials."
    : !validSession ? "Paste a clean link from the same Gateway."
      : !href ? "Clear the draft to open this link." : "");

  return (
    <div role="region" aria-label="Configure OpenClaw link" className="link-setup openclaw-link-setup">
      <p>Sign in to your Gateway in this tab, then return here to open a session or draft.</p>
      <label>
        Gateway address
        <input value={address} onChange={(event) => setAddress(event.target.value)}
          placeholder="https://gateway.example.com/openclaw/" inputMode="url" autoComplete="off" spellCheck={false} />
      </label>
      <label>
        Session link (optional)
        <input value={copiedLink} onChange={(event) => setCopiedLink(event.target.value)}
          placeholder="Paste a link copied from OpenClaw" inputMode="url" autoComplete="off" spellCheck={false} />
      </label>
      <label>
        Draft prompt (optional)
        <textarea value={prompt} onChange={(event) => setPrompt(event.target.value)} rows={2} />
      </label>
      {href && (
        <Button asChild variant="ghost" className={iconOnly ? "agent-btn agent-btn-icon" : "agent-btn"}>
          <a href={href} referrerPolicy="no-referrer" aria-label="Open OpenClaw" title="Open OpenClaw">
            <AgentLogo agent="openclaw" />
            {!iconOnly && <span className="agent-name">Open OpenClaw</span>}
          </a>
        </Button>
      )}
      {error && <p role="status">{error}</p>}
    </div>
  );
}

function DestinationLinkSetup({ example, platform, iconOnly }: {
  example: DestinationExample;
  platform: ActivePlatform;
  iconOnly: boolean;
}) {
  const [value, setValue] = useState("");
  const [prompt, setPrompt] = useState("");
  const isIdePath = example.action === "ide-open";
  const isLocalDirectory = example.field === "directory" || (example.agent === "opencode" && example.action === "project");
  const isPairing = example.action === "server-pair" || example.action === "hosted-server-pair";
  const target = isIdePath || isLocalDirectory ? value : value.trim();
  const actionRoute = example.action ? getAgentRoute(example.agent, platform, example.action) : null;
  const choices = actionRoute?.inputs.find(({ field }) => field === "target")?.choices;
  const route = getAgentRoute(example.agent, platform);
  const promptLimit = example.field === "session"
    ? route?.promptLimit : actionRoute?.promptLimit;
  const destinationOptions = example.action ? { action: example.action, target } : { [example.field ?? "cloudAgent"]: target };
  const browserOnly = platform === "web" && (example.field === "task" || Boolean(route?.browserOnlyFragment));
  const options = { ...destinationOptions, ...(prompt && { prompt }), ...(browserOnly && { browserOnly }) };
  const href = (target || choices) && getAgentLink(example.agent, platform, options);
  const destination = `${agents[example.agent].name} ${example.label}`;
  const label = example.linkLabel ?? `Open ${destination}`;

  return (
    <div role="region" aria-label={`${destination} link`} className="link-setup">
      <label>
        {example.inputLabel}
        {choices ? (
          <select value={value} onChange={(event) => setValue(event.target.value)}>
            {choices.map(({ value: choiceValue, label: choiceLabel }) => (
              <option key={choiceValue} value={choiceValue}>{choiceLabel}</option>
            ))}
          </select>
        ) : (
          <input type={isPairing ? "password" : "text"} value={value} onChange={(event) => setValue(event.target.value)}
            placeholder={example.placeholder} aria-invalid={Boolean(target && !href)}
            autoComplete="off" autoCapitalize="off" spellCheck={false} />
        )}
      </label>
      {(promptLimit !== undefined || example.field === "directory") && (
        <label>
          Draft prompt (optional)
          <textarea value={prompt} onChange={(event) => setPrompt(event.target.value)} rows={2} maxLength={promptLimit} />
        </label>
      )}
      {href ? (
        <Button asChild variant="ghost" className={iconOnly ? "agent-btn agent-btn-icon" : "agent-btn"}>
          <a href={href} {...(example.agent !== "hermes" && linkAttrs(href))} referrerPolicy={isPairing ? "no-referrer" : undefined}
            aria-label={label} title={label}>
            <AgentLogo agent={example.agent} />
            {!iconOnly && <span className="agent-name">{label}</span>}
          </a>
        </Button>
      ) : target && <p role="status">
        {example.agent === "t3-code" && example.field === "session" ? "Check the thread link and supply at most one draft prompt."
          : isIdePath || isLocalDirectory ? "Enter an absolute local path." : `Enter a valid ${example.inputLabel}.`}
      </p>}
      {example.note && <p className="session-setup-note">{example.note}</p>}
    </div>
  );
}

function ExistingDesktopChatLink({ agent, iconOnly }: { agent: DesktopChatAgent; iconOnly: boolean }) {
  const [value, setValue] = useState("");
  const name = agents[agent].name;
  const session = value.trim();
  const href = session && getAgentLink(agent, "desktop", { session });
  const action = `Open existing ${name} chat`;
  return (
    <div role="region" aria-label={`${name} existing chat link`}>
      <p className="session-setup-note">
        Use Copy chat deep link in the desktop app. SSH chats need their original connection.
      </p>
      <div className="link-setup">
        <label>
          Chat ID or copied link
          <input value={value} onChange={(event) => setValue(event.target.value)}
            placeholder="UUID or codex://threads/…"
            aria-invalid={Boolean(session && !href)}
            autoComplete="off" autoCapitalize="off" spellCheck={false} />
        </label>
        {href ? (
          <Button asChild variant="ghost" className={iconOnly ? "agent-btn agent-btn-icon" : "agent-btn"}>
            <a href={href} aria-label={action} title={action}>
              <AgentLogo agent={agent} />
              {!iconOnly && <span className="agent-name">{action}</span>}
            </a>
          </Button>
        ) : session && <p role="status">
          Enter a chat UUID or paste a link copied from the desktop app.
        </p>}
      </div>
    </div>
  );
}

function OpenCodeSessionLinks({ iconOnly }: { iconOnly: boolean }) {
  const [session, setSession] = useState("");
  const [project, setProject] = useState("");
  const links = [
    {
      label: "Saved session ID or link",
      placeholder: "ses_… or opencode://session/…",
      value: session,
      setValue: setSession,
      href: getAgentLink("opencode", "android", { session: session.trim() }),
      action: "Open saved session",
    },
    {
      label: "Project ID",
      placeholder: "Project ID from your OpenCode server",
      value: project,
      setValue: setProject,
      href: project.trim() && getAgentLink("opencode", "android", { mode: "new", project: project.trim() }),
      action: "Open new draft",
    },
  ];

  return (
    <div role="region" aria-label="OpenCode Android session links">
      <p className="session-setup-note">Pair the Android app with your OpenCode server first.</p>
      {links.map(({ label, placeholder, value, setValue, href, action }) => (
        <div key={label} className="link-setup">
          <label>
            {label}
            <input
              value={value}
              onChange={(event) => setValue(event.target.value)}
              placeholder={placeholder}
              autoComplete="off"
              spellCheck={false}
            />
          </label>
          {value.trim() && (href ? (
            <Button asChild variant="ghost" className={iconOnly ? "agent-btn agent-btn-icon" : "agent-btn"}>
              <a href={href} {...linkAttrs(href)} aria-label={action} title={action}>
                <AgentLogo agent="opencode" />
                {!iconOnly && <span className="agent-name">{action}</span>}
              </a>
            </Button>
          ) : <p role="status">Enter a valid {label.toLowerCase()}.</p>)}
        </div>
      ))}
    </div>
  );
}

function ClaudeCodeWorkspaceLink({ iconOnly }: { iconOnly: boolean }) {
  const [destination, setDestination] = useState<"folder" | "ssh">("folder");
  const [folder, setFolder] = useState("");
  const [sshHost, setSshHost] = useState("");
  const [sshPort, setSshPort] = useState("");
  const [sshFolder, setSshFolder] = useState("");
  const [prompt, setPrompt] = useState(LIVE_PROMPT);
  const ssh = destination === "ssh";
  const hasTarget = ssh ? Boolean(sshHost) : Boolean(folder);
  const options = ssh ? { sshHost, sshPort, sshFolder } : { folder };
  const href = hasTarget && getAgentLink("claude-code", "desktop", { ...options, prompt });

  return (
    <div role="region" aria-label="Claude Code Desktop workspace link" className="workspace-setup">
      <div className="view-toggle" role="group" aria-label="Workspace destination">
        <button type="button" className="view-option" aria-pressed={!ssh} onClick={() => setDestination("folder")}>
          Local folder
        </button>
        <button type="button" className="view-option" aria-pressed={ssh} onClick={() => setDestination("ssh")}>
          SSH
        </button>
      </div>
      <div className="link-setup">
        {ssh ? (
          <>
            <label>
              SSH host
              <input value={sshHost} onChange={(event) => setSshHost(event.target.value)}
                placeholder="user@host" autoComplete="off" spellCheck={false} />
            </label>
            <label>
              SSH port (optional)
              <input value={sshPort} onChange={(event) => setSshPort(event.target.value)}
                placeholder="22" inputMode="numeric" autoComplete="off" />
            </label>
            <label>
              Remote folder (optional)
              <input value={sshFolder} onChange={(event) => setSshFolder(event.target.value)}
                placeholder="~/project" autoComplete="off" spellCheck={false} />
            </label>
          </>
        ) : (
          <label>
            Absolute local folder
            <input value={folder} onChange={(event) => setFolder(event.target.value)}
              placeholder="/path/to/project" autoComplete="off" spellCheck={false} />
          </label>
        )}
        <label>
          Draft prompt (optional)
          <textarea value={prompt} onChange={(event) => setPrompt(event.target.value)} rows={2} />
        </label>
        {href ? (
          <Button asChild variant="ghost" className={iconOnly ? "agent-btn agent-btn-icon" : "agent-btn"}>
            <a href={href} aria-label="Open Claude Code workspace" title="Open Claude Code workspace">
              <AgentLogo agent="claude-code" />
              {!iconOnly && <span className="agent-name">Open workspace</span>}
            </a>
          </Button>
        ) : (hasTarget || (ssh && (sshPort || sshFolder))) && (
          <p role="status">{ssh ? "Check the SSH host and any port or folder you entered." : "Enter an absolute local folder."}</p>
        )}
      </div>
      <p className="session-setup-note">Claude Code asks you to confirm the destination. The prompt stays unsent.</p>
    </div>
  );
}

function DesktopToolLinkSetup({ example, iconOnly }: { example: DesktopToolExample; iconOnly: boolean }) {
  const [fields, setFields] = useState<Partial<Record<DesktopToolField, string>>>({});
  const [prompt, setPrompt] = useState(LIVE_PROMPT);
  const route = example.action ? getAgentRoute(example.agent, example.platform, example.action)
    : getAgentRoute(example.agent, example.platform);
  const isGatewayReview = example.agent === "openclaw";
  const supportsPrompt = !isGatewayReview && Boolean(route?.fields?.prompt);
  const needsPrompt = supportsPrompt && Boolean(route?.required?.includes("prompt"));
  const { folders, files, ...singleFields } = fields;
  const href = isGatewayReview && !singleFields.server ? null : getAgentLink(example.agent, example.platform, {
    ...singleFields, prompt: supportsPrompt ? prompt : undefined, action: example.action,
    folders: folders?.split("\n").filter(Boolean),
    files: files?.split("\n").filter(Boolean),
  });
  const label = `Open ${example.name}`;

  return (
    <div role="region" aria-label={`${example.name} link`} className="workspace-setup">
      <div className="link-setup">
        {example.fields.map(({ key, label: fieldLabel, placeholder }) => {
          const choices = route && "inputs" in route ? route.inputs.find(({ field }) => field === key)?.choices : undefined;
          const props = {
            value: fields[key] ?? "", placeholder, autoComplete: "off", spellCheck: false,
            onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
              setFields({ ...fields, [key]: event.target.value || undefined }),
          };
          return (
            <label key={key}>
              {fieldLabel}
              {choices ? <select value={props.value} onChange={props.onChange}>
                {choices.map(({ value, label: choiceLabel }) => <option key={value} value={value}>{choiceLabel}</option>)}
              </select> : key === "folders" || key === "files" ? <textarea {...props} rows={2} /> : <input {...props} />}
            </label>
          );
        })}
        {supportsPrompt && <label>
          {needsPrompt ? "Draft prompt" : "Draft prompt (optional)"}
          <textarea value={prompt} onChange={(event) => setPrompt(event.target.value)} rows={2} maxLength={route?.promptLimit} />
        </label>}
        {href ? (
          <Button asChild variant="ghost" className={iconOnly ? "agent-btn agent-btn-icon" : "agent-btn"}>
            <a href={href} aria-label={label} title={label}>
              <AgentLogo agent={example.agent} />
              {!iconOnly && <span className="agent-name">{label}</span>}
            </a>
          </Button>
        ) : (
          <p role="status">{needsPrompt && !prompt.trim() ? "Enter a draft prompt." : example.invalidInput}</p>
        )}
      </div>
      <p className="session-setup-note">{example.note}</p>
    </div>
  );
}

function HighlightedSnippet() {
  return (
    <pre>
      <code>
        <span className="tok-kw">import</span>{" "}
        <span className="tok-punc">{"{"}</span>{" "}
        <span className="tok-fn">getAgentLink</span>{" "}
        <span className="tok-punc">{"}"}</span>{" "}
        <span className="tok-kw">from</span>{" "}
        <span className="tok-str">&quot;agent-deeplinks&quot;</span>
        {"\n\n"}
        <span className="tok-kw">const</span>{" "}
        <span className="tok-var">url</span>{" "}
        <span className="tok-punc">=</span>{" "}
        <span className="tok-fn">getAgentLink</span>
        <span className="tok-punc">(</span>
        <span className="tok-str">&quot;claude&quot;</span>
        <span className="tok-punc">,</span>{" "}
        <span className="tok-str">&quot;desktop&quot;</span>
        <span className="tok-punc">,</span>{" "}
        <span className="tok-punc">{"{"}</span>
        {"\n  "}
        <span className="tok-prop">prompt</span>
        <span className="tok-punc">:</span>{" "}
        <span className="tok-str">&quot;tell me about deeplinks.fun&quot;</span>
        <span className="tok-punc">,</span>
        {"\n"}
        <span className="tok-punc">{"})"}</span>
      </code>
    </pre>
  );
}

function App() {
  const [initial] = useState(detectInitialEnvironment);
  const [activeTab, setActiveTab] = useState<TabId>(initial.tab);
  const [mobileOs, setMobileOs] = useState<MobileOs>(initial.mobileOs);
  const [iconOnly, setIconOnly] = useState(false);
  const [setup, setSetup] = useState<{ agent: AgentId; platform: ActivePlatform }>();
  const [showOpenCodeSessions, setShowOpenCodeSessions] = useState(false);
  const [showClaudeWorkspace, setShowClaudeWorkspace] = useState(false);
  const [desktopChatAgent, setDesktopChatAgent] = useState<DesktopChatAgent>();
  const [desktopToolExample, setDesktopToolExample] = useState<DesktopToolExample>();
  const [destination, setDestination] = useState<{ example: DestinationExample; platform: ActivePlatform }>();

  const activePlatform: ActivePlatform = activeTab === "mobile" ? mobileOs : activeTab;
  const visibleTiles = tilesByPlatform[activePlatform];
  const actionExamples = examplesByPlatform[activePlatform];
  const destinationExamples = DESTINATION_EXAMPLES.filter((example) => {
    if (example.platform && example.platform !== activePlatform) return false;
    return example.action ? Boolean(getAgentRoute(example.agent, activePlatform, example.action))
      : getAgentRoute(example.agent, activePlatform)?.fields?.[example.field ?? "cloudAgent"] !== undefined;
  });
  const destinationExample = destination?.platform === activePlatform ? destination.example : undefined;
  const setupTile = setup?.platform === activePlatform ? visibleTiles.find((tile) => tile.id === setup.agent) : undefined;
  const agentButtonClass = iconOnly ? "agent-btn agent-btn-icon" : "agent-btn";

  return (
    <>
      <header className="site-header">
        <div className="page-frame header-inner">
          <a className="brand" href="/">
            <img src="/mark.svg?v=2" width={24} height={24} alt="" />
            <span>deeplinks.fun</span>
          </a>
          <a className="header-link" href={REPOSITORY} target="_blank" rel="noopener noreferrer">
            <Github size={15} aria-hidden="true" />
            <span>GitHub</span>
          </a>
        </div>
      </header>

      <main className="page-frame">
        <section className="hero" aria-labelledby="page-title">
          <h1 id="page-title">Agents are the new frontend.</h1>
          <p className="hero-lead">
            Open your app directly inside ChatGPT, Claude, Cursor, Codex, and more with a single deep link.
          </p>
        </section>

        <section aria-label="Agent deep links">
          <div className="controls-row">
            <div className="platform-tabs" role="group" aria-label="Target platform">
              {TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  className="platform-tab"
                  aria-pressed={activeTab === tab.id}
                  onClick={() => setActiveTab(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="view-options">
              {activeTab === "mobile" && !initial.isMobileVisitor && (
                <div className="view-toggle" role="group" aria-label="Mobile OS">
                  <button type="button" className="view-option" aria-pressed={mobileOs === "ios"} onClick={() => setMobileOs("ios")}>
                    iOS
                  </button>
                  <button type="button" className="view-option" aria-pressed={mobileOs === "android"} onClick={() => setMobileOs("android")}>
                    Android
                  </button>
                </div>
              )}
              <div className="view-toggle" role="group" aria-label="Button style">
                <button
                  type="button"
                  className="view-option"
                  aria-pressed={!iconOnly}
                  onClick={() => setIconOnly(false)}
                >
                  Icons + names
                </button>
                <button
                  type="button"
                  className="view-option"
                  aria-pressed={iconOnly}
                  onClick={() => setIconOnly(true)}
                >
                  Icons only
                </button>
              </div>
            </div>
          </div>

          <div className="agent-row">
            {visibleTiles.map((tile) => tile.href ? (
              <Button key={tile.id} asChild variant="ghost" className={agentButtonClass}>
                <a href={tile.href} {...linkAttrs(tile.href)} aria-label={`Open ${tile.name}`} title={tile.name}>
                  <AgentLogo agent={tile.id} />
                  {!iconOnly && <span className="agent-name">{tile.name}</span>}
                </a>
              </Button>
            ) : (
              <Button
                key={tile.id}
                type="button"
                variant="ghost"
                className={agentButtonClass}
                aria-label={`Configure ${tile.name}`}
                aria-expanded={setupTile?.id === tile.id}
                title={`Configure ${tile.name}`}
                onClick={() => setSetup(setupTile?.id === tile.id ? undefined : { agent: tile.id, platform: activePlatform })}
              >
                <AgentLogo agent={tile.id} />
                {!iconOnly && <span className="action-btn-text">
                  <span className="agent-name">{tile.name}</span>
                  <span className="action-btn-kind">Configure link</span>
                </span>}
              </Button>
            ))}
          </div>
          {setupTile && (setupTile.id === "openclaw"
            ? <OpenClawLinkSetup key={activePlatform} platform={activePlatform} iconOnly={iconOnly} />
            : <LinkSetup key={`${activePlatform}-${setupTile.id}`} tile={setupTile} iconOnly={iconOnly} />)}
        </section>

        {actionExamples.length > 0 && (
          <section className="action-section" aria-labelledby="action-heading">
            <h2 id="action-heading">Apps and plugins</h2>
            <div className="agent-row action-row">
              {actionExamples.map((example) => (
                <Button key={example.key} asChild variant="ghost" className={agentButtonClass}>
                  <a
                    href={example.href}
                    {...linkAttrs(example.href)}
                    aria-label={`${example.agentName}: ${example.label}`}
                    title={`${example.agentName}: ${example.label}`}
                  >
                    <AgentLogo agent={example.agent} />
                    {!iconOnly && <span className="action-btn-text">
                      <span className="agent-name">{example.agentName}</span>
                      <span className="action-btn-kind">{example.label}</span>
                    </span>}
                  </a>
                </Button>
              ))}
              {destinationExamples.map((example) => {
                const name = agents[example.agent].name;
                const label = `Configure ${name} ${example.label}`;
                return (
                  <Button key={label} type="button" variant="ghost" className={agentButtonClass}
                    aria-label={label} aria-expanded={destinationExample === example} title={label}
                    onClick={() => setDestination(destinationExample === example ? undefined : { example, platform: activePlatform })}>
                    <AgentLogo agent={example.agent} />
                    {!iconOnly && <span className="action-btn-text">
                      <span className="agent-name">{name}</span>
                      <span className="action-btn-kind">{example.label}</span>
                    </span>}
                  </Button>
                );
              })}
              {activePlatform === "desktop" && DESKTOP_CHAT_AGENTS.map((agent) => {
                const name = agents[agent].name;
                const label = `Configure existing ${name} chat link`;
                return (
                  <Button key={agent} type="button" variant="ghost" className={agentButtonClass}
                    aria-label={label} aria-expanded={desktopChatAgent === agent} title={label}
                    onClick={() => setDesktopChatAgent((current) => current === agent ? undefined : agent)}>
                    <AgentLogo agent={agent} />
                    {!iconOnly && <span className="action-btn-text">
                      <span className="agent-name">{name}</span>
                      <span className="action-btn-kind">Existing chat</span>
                    </span>}
                  </Button>
                );
              })}
              {activePlatform === "desktop" && (
                <Button
                  type="button"
                  variant="ghost"
                  className={agentButtonClass}
                  aria-label="Configure Claude Code workspace link"
                  aria-expanded={showClaudeWorkspace}
                  title="Configure Claude Code workspace link"
                  onClick={() => setShowClaudeWorkspace((visible) => !visible)}
                >
                  <AgentLogo agent="claude-code" />
                  {!iconOnly && <span className="action-btn-text">
                    <span className="agent-name">Claude Code</span>
                    <span className="action-btn-kind">Workspace link</span>
                  </span>}
                </Button>
              )}
              {activePlatform === "desktop" && DESKTOP_TOOL_EXAMPLES.map((example) => {
                const label = `Configure ${example.name} link`;
                return (
                  <Button key={example.name} type="button" variant="ghost" className={agentButtonClass}
                    aria-label={label} aria-expanded={desktopToolExample === example} title={label}
                    onClick={() => setDesktopToolExample((current) => current === example ? undefined : example)}>
                    <AgentLogo agent={example.agent} />
                    {!iconOnly && <span className="action-btn-text">
                      <span className="agent-name">{agents[example.agent].name}</span>
                      <span className="action-btn-kind">{example.label}</span>
                    </span>}
                  </Button>
                );
              })}
              {activePlatform === "android" && (
                <Button
                  type="button"
                  variant="ghost"
                  className={agentButtonClass}
                  aria-label="Configure OpenCode Android session links"
                  aria-expanded={showOpenCodeSessions}
                  title="OpenCode Android session links"
                  onClick={() => setShowOpenCodeSessions((visible) => !visible)}
                >
                  <AgentLogo agent="opencode" />
                  {!iconOnly && <span className="action-btn-text">
                    <span className="agent-name">OpenCode</span>
                    <span className="action-btn-kind">Session links</span>
                  </span>}
                </Button>
              )}
            </div>
            {destinationExample && (
              <DestinationLinkSetup key={`${activePlatform}-${destinationExample.agent}-${destinationExample.label}`}
                example={destinationExample} platform={activePlatform} iconOnly={iconOnly} />
            )}
            {activePlatform === "desktop" && desktopChatAgent && (
              <ExistingDesktopChatLink key={desktopChatAgent} agent={desktopChatAgent} iconOnly={iconOnly} />
            )}
            {activePlatform === "desktop" && showClaudeWorkspace && <ClaudeCodeWorkspaceLink iconOnly={iconOnly} />}
            {activePlatform === "desktop" && desktopToolExample && (
              <DesktopToolLinkSetup key={desktopToolExample.name} example={desktopToolExample} iconOnly={iconOnly} />
            )}
            {activePlatform === "android" && showOpenCodeSessions && <OpenCodeSessionLinks iconOnly={iconOnly} />}
          </section>
        )}

        <section className="dev-section" aria-label="Install and usage">
          <InstallCommand />

          <div className="code-card">
            <HighlightedSnippet />
            <div className="code-card-copy">
              <CopyButton value={CODE_SNIPPET} label="Copy usage snippet" />
            </div>
          </div>
        </section>
      </main>

      <footer className="site-footer">
        <div className="page-frame footer-inner">
          <span>deeplinks.fun · MIT</span>
          <span className="footer-credit">
            Made by{" "}
            <a href="https://x.com/shawmakesmagic" target="_blank" rel="noopener noreferrer">
              Shaw
            </a>
          </span>
          <div className="footer-links">
            <a href={REPOSITORY} target="_blank" rel="noopener noreferrer">GitHub</a>
            <a href={RELEASE_ZIP}><Download size={14} aria-hidden="true" /> Download ZIP</a>
          </div>
        </div>
      </footer>
    </>
  );
}

const root = document.getElementById("root");
if (root) createRoot(root).render(<App />);
