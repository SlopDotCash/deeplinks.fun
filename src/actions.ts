import type { AgentId, AgentRoute, Platform } from "./catalog.js";

export type AgentActionId =
  | "app" | "plugin" | "plugin-install" | "plugin-chat" | "team-plugin"
  | "skill" | "skill-install" | "template-install" | "connector" | "mcp-install"
  | "custom-gpt" | "gem" | "project" | "shared-chat" | "team-bot" | "bot-template" | "bot-marketplace" | "bot-page" | "remote-session" | "server-pair" | "hosted-server-pair"
  | "settings" | "add-ssh-host" | "skills" | "automations" | "command" | "rule" | "pull-request" | "marketplace" | "install" | "ide-open"
  | "cowork" | "add-environment" | "local-web" | "shared-canvas" | "imagine-post" | "published-app" | "remote-computer" | "manage-shares"
  | "existing-chat" | "cowork-session" | "local-plugin" | "pet-install" | "agent-mode" | "agent-swarm" | "website-builder"
  | "slides" | "docs" | "sheets" | "design" | "deep-research" | "3d-make" | "launch-macos"
  | "projects" | "scheduled-tasks" | "scheduled-task" | "shared-task" | "artifact" | "session-preview"
  | "assistant-gallery" | "assistant" | "explore" | "waitlist";

export type AgentActionField =
  | "target" | "tool" | "appPath" | "marketplace" | "marketplacePath" | "mode" | "config" | "prompt" | "content" | "folders" | "files"
  | "imageUrl" | "description" | "spriteVersionNumber";

export interface AgentActionInput {
  readonly field: AgentActionField;
  readonly label: string;
  readonly placeholder?: string;
  readonly choices?: readonly { readonly label: string; readonly value: string }[];
}

export interface AgentActionRoute extends Omit<AgentRoute, "fields" | "required"> {
  readonly id: AgentActionId;
  readonly label: string;
  readonly inputs: readonly AgentActionInput[];
  readonly fields: Readonly<Partial<Record<AgentActionField, string>>>;
  readonly required: readonly AgentActionField[];
}

type Fields = Partial<Record<Exclude<AgentActionField, "folders" | "files">, string>>;
type ActionDefinition = AgentActionRoute & {
  readonly prepare: (fields: Fields, url: string) => string | null;
};

const simpleId = /^[a-z0-9][a-z0-9_-]*$/iu;
const uuidShareFormat = {
  id: /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu,
  example: "12345678-1234-4234-9234-123456789abc",
};
const grokShareFormat = {
  id: /^[a-z0-9_-]{1,128}={0,2}_[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu,
  example: "bGVnYWN5_b5ff0ac4-5283-424e-b722-b42379c923f5",
};
const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;
const qualifiedPlugin = /^[a-z0-9][a-z0-9_.-]*@[a-z0-9][a-z0-9_.-]*$/iu;
const pluginName = /^[a-z0-9][a-z0-9_.-]*$/iu;
const numericId = /^\d+$/u;
const unsafeCharacters = /[\p{Cc}\p{Cf}\ud800-\udfff]/u;
const chatgptPlugins = "https://chatgpt.com/plugins/";
const appSpec = "https://github.com/openai/mcp-extensions/blob/main/docs/spec.md#deep-links";
const desktopPlugins = "https://learn.chatgpt.com/docs/reference/commands";
const grokPlugins = "https://docs.x.ai/grok-bot/deep-links#add-a-plugin";
const grokAndroidPluginCheck = "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/grok-bot-android-plugin/proof.json";
const grokIosPluginCheck = "https://github.com/SlopDotCash/deeplinks.fun/blob/main/research/evidence/ios-muse-grok-kimi-launches/proof.json";
const grokMobileAssociation = "https://app-site-association.cdn-apple.com/a/v1/x.ai";
const grokMarketplaceLegacy = "https://x.ai/bot/marketplace";
const grokMarketplaceProof = "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/grok-bot-marketplace-cutover/proof.json";
const antigravityPlugins = "https://antigravity.google/docs/build-plugins#share-deep-links-to-your-plugin";
const antigravityMarketplaceDocs = "https://antigravity.google/docs/marketplace/#open-plugins-with-deep-links";
const antigravityMarketplaceProof = "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/antigravity-copied-marketplace/proof.json";
const antigravityDesktopMarketplaceProof = "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/antigravity-2380-signed-in/proof.json";
const antigravityItemId = /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/u;
const antigravityNativeEntry = /^antigravity:\/\/(?:plugin\/([a-z0-9_-]+)(?:\?marketplace=([a-z0-9-]+))?|customizations\/marketplaces\/([a-z0-9-]+)\/(plugins|skills)\/([a-z0-9_-]+))$/u;
const antigravitySessionDocs = "https://antigravity.google/docs/remote-control/#enable-remote-control-in-an-active-session-remote-control";
const cursorCustomizationName = /^(?!(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$)(?!.*\.\.)[a-z0-9_.-]{1,100}$/iu;
const cursorDeeplinkDocs = "https://docs.grok.com/build/agents-window/reference/deeplinks";
const mobileStoreProof = "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/mobile-store-links/proof.json";
const cursorMcpDocs = "https://cursor.com/docs/mcp/install-links";
const cursorOriginDocs = "https://cursor.com/docs/origin/pull-requests";
const cursorOriginPullRequestPath = /^([A-Za-z0-9][A-Za-z0-9_-]*\/(?!\.{1,2}\/)[A-Za-z0-9_.-]+)\/(github\/)?pull\/[1-9][0-9]*$/u;
const cursorIosMirror = "anysphere/everysphere";
const cursorMirroredPullRequestChecks = "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/cursor-mirrored-pull-request/proof.json";
const cursorOriginPullRequestChecks = "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/cursor-origin-pull-request/proof.json";
const t3PullRequestSource = "https://github.com/pingdotgg/t3code/blob/v0.1.13/packages/shared/src/promptLinks.ts";
const t3AddEnvironmentSource = "https://github.com/pingdotgg/t3code/blob/7deb51b5503c172eb3abddc6f0efec701e685cd4/apps/mobile/src/Stack.tsx#L313-L317";
const t3Download = "https://t3.codes/download";
const t3IosStore = "https://apps.apple.com/us/app/t3-code-remote-claude-more/id6787819824";
const t3PairingDocs = "https://github.com/pingdotgg/t3code/blob/v0.1.14/docs/user/remote-access.md#pair-over-a-lan-or-private-network";
const t3PairingReview = "https://github.com/pingdotgg/t3code/blob/v0.1.14/apps/web/src/components/desktop/DesktopWebLinkCoordinator.tsx#L126-L149";
const t3PairingBrowser = "https://github.com/pingdotgg/t3code/blob/v0.1.14/apps/web/src/components/auth/PairingRouteSurface.tsx#L42-L81";
const t3PairingProof = "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/t3-pairing-links/proof.json";
const t3PairingUrl = /^https?:\/\/[^/@?#\\\s]+\/pair[?#]token=[^&#\\\s]+$/u;
const t3PairingAppUrl = "t3code://pair";
const t3HostedPairingUrl = "https://app.t3.codes/pair";
const t3HostedPairingSource = "https://github.com/pingdotgg/t3code/blob/v0.1.14/apps/web/src/hostedPairing.ts#L71-L84";
const t3HostedPairingReview = "https://github.com/pingdotgg/t3code/blob/v0.1.14/apps/web/src/components/auth/PairingRouteSurface.tsx#L147-L274";
const t3HostedPairingProof = "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/t3-hosted-pairing-review/proof.json";
const t3HostedBackend = /^(?:https:\/\/)?[^/@?#\\\s]+\/?$/u;
const t3PullRequestUrl = /^https?:\/\/(?:www\.)?github\.com\/([^/?#]+)\/([^/?#]+)\/pull\/(\d+)(?:[/?#].*)?$/iu;
const t3PullRequestShorthand = /^([^/\s#]+)\/([^/\s#]+)(?:\/|#)(\d+)$/u;
const t3PullRequestOwner = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/u;
const t3PullRequestRepository = /^(?!\.+$)[A-Za-z0-9._-]{1,100}$/u;
const t3PromptLimit = 8_000;
const chatgptShareDocs = "https://help.openai.com/en/articles/7925741-sharing-conversations-and-scheduled-tasks-in-chatgpt";
const chatgptScheduledDocs = "https://help.openai.com/en/articles/10291617-scheduled-tasks-in-chatgpt";
const chatgptScheduledApple = "https://chatgpt.com/.well-known/apple-app-site-association";
const chatgptScheduledProof = "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/chatgpt-scheduled-tasks/proof.json";
const chatgptSharedTaskId = /^(?:task|shareauto)_[a-zA-Z0-9_-]+$/u;
const claudeShareDocs = "https://support.claude.com/en/articles/16762437-public-links-for-shared-chats";
const claudeArtifactDocs = "https://support.claude.com/en/articles/9547008-share-artifacts";
const claudeCodeArtifactDocs = "https://code.claude.com/docs/en/artifacts#share-an-artifact";
const claudeAppleAssociation = "https://claude.ai/.well-known/apple-app-site-association";
const claudeArtifactProof = "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/claude-artifacts/proof.json";
const claudeAndroidArtifactProof = "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/claude-android-artifacts/proof.json";
const publicIosClaudeCodexProof = "https://github.com/SlopDotCash/deeplinks.fun/blob/main/research/evidence/claude-codex-public-physical-ios/proof.json";
const claudeScheduledDocs = "https://support.claude.com/en/articles/13854387-schedule-recurring-tasks-in-claude-cowork";
const claudeScheduledAndProjectProof = "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/claude-scheduled-and-projects/proof.json";
const claudeArtifactPath = /^\/(?:artifact|public\/artifacts)\/[A-Za-z0-9_-]+\/?$/u;
const claudeCodeArtifactPath = /^\/(?:code\/)?artifact\/[A-Za-z0-9_-]+\/?$/u;
const claudeDesktopLinkDocs = "https://support.claude.com/en/articles/14729294-open-claude-desktop-with-a-link";
const claudeCoworkPromptLimit = 14_000;
const sharedChatBrowserChecks = "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/shared-chat-browser/proof.json";
const sharedChatAppleChecks = "https://github.com/lalalune/agent-deeplinks/actions/runs/45687467247/artifacts/15056787932";
const grokShareDocs = "https://x.ai/legal/faq";
const grokShareAndroidChecks = "https://github.com/lalalune/agent-deeplinks/actions/runs/45693298941/artifacts/15058854516";
const grokShareAndroid14Checks = "https://github.com/lalalune/agent-deeplinks/actions/runs/46086846186/artifacts/15238959705";
const grokShareChecks = "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/grok-public-share/proof.json";
const openCodeDesktopReviewSource = "https://github.com/anomalyco/opencode/blob/v2.4.3/packages/app/src/shell/deep-links/machine.ts";
const openCodeDesktopReviewProof = "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/opencode-linux-243-project-review/proof.json";
const openCodePairDocs = "https://opencode.ai/docs/cli/commands#pair";
const openCodeMobilePage = "https://opencode.ai/mobile";
const openCodeIosStore = "https://apps.apple.com/us/app/opencode/id6788226734";
const openCodePairSource = "https://github.com/anomalyco/opencode-android/blob/v0.8.9/server/src/main/kotlin/ai/opencode/server/OpenCodePairingLink.kt";
const openCodePairingUrl = /^([A-Za-z]+:\/\/[^/@\\?#]+)\/auth\/connect\/([A-Za-z0-9_-]+)$/u;
const openCodePairingCode = /^[A-Za-z0-9_-]+$/u;
const openCodeNativePairingUrl = /^opencode(?:-ios)?:\/\/pair\?([^#]+)$/iu;
const openCodePairingOrigin = /^https?:\/\/[^/@\\?#%\s]+\/?$/iu;
const openClawIosStore = "https://apps.apple.com/us/app/openclaw/id6780396132";
const openClawMobileStoreProof = "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/openclaw-mobile-stores/proof.json";
const clawHubPackageName = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/u;
const openClawCatalogSources = [
  "https://github.com/openclaw/openclaw/blob/v2026.11.10/apps/linux/src-tauri/src/deep_links.rs",
  "https://github.com/openclaw/openclaw/blob/v2026.11.10/apps/macos/Sources/OpenClaw/CatalogInstallDeepLink.swift",
  "https://github.com/lalalune/agent-deeplinks/actions/runs/45679828095/artifacts/15053761927",
  "https://github.com/lalalune/agent-deeplinks/actions/runs/45687863971/artifacts/15057671869",
];

function input(field: AgentActionField, label: string, placeholder?: string): AgentActionInput {
  return { field, label, placeholder };
}

function parseUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

function readLink(value: string, base: string): URL | null {
  const link = parseUrl(value);
  const expected = new URL(base);
  if (!link || link.protocol !== expected.protocol || link.host !== expected.host ||
    link.username || link.password || unsafeCharacters.test(value)) return null;
  return link;
}

function readId(value: string | undefined, pattern: RegExp, base?: string): string | null {
  if (!value || unsafeCharacters.test(value)) return null;
  const trimmed = value.trim();
  if (pattern.test(trimmed)) return trimmed;
  if (!base) return null;
  const prefix = new URL(base).pathname;
  const pathname = readLink(trimmed, base)?.pathname;
  if (!pathname?.startsWith(prefix)) return null;
  try {
    const id = decodeURIComponent(pathname.slice(prefix.length).replace(/\/$/u, ""));
    return pattern.test(id) ? id : null;
  } catch {
    return null;
  }
}

function pathAction(
  route: Omit<ActionDefinition, "fields" | "required" | "prepare">,
  pattern: RegExp,
): ActionDefinition {
  return {
    ...route,
    fields: { target: "" },
    required: ["target"],
    prepare: ({ target }) => {
      const id = readId(target, pattern, route.url);
      return id ? `${route.url}${id}` : null;
    },
  };
}

const chatgptPlugin = pathAction({
  id: "plugin", label: "Open plugin listing", url: chatgptPlugins,
  behavior: "launch", evidence: "documented", sources: [appSpec],
  inputs: [input("target", "Plugin ID or listing link")],
  note: "Opens the plugin’s listing. Installation and access depend on the recipient’s account.",
}, simpleId);

const chatgptWorkSources = [
  "https://openai.com/business/plugins/mercury/",
  "https://chatgpt.com/cdn/assets/async/317100.20bb7d7ddb.js",
];

function prepareChatgptPluginInstall({ target }: Fields, url: string): string | null {
  const id = readId(target, simpleId, url);
  return id ? `${url}${id}?install` : null;
}

const chatgptPluginInstall: ActionDefinition = {
  id: "plugin-install", label: "Open plugin install", url: chatgptPlugins,
  behavior: "confirm", evidence: "source", sources: chatgptWorkSources,
  fields: { target: "" }, required: ["target"],
  inputs: [input("target", "Plugin ID or listing link")],
  note: "Opens the install flow for an available plugin. An installed plugin opens its listing.",
  prepare: prepareChatgptPluginInstall,
};

const chatgptPluginChat: ActionDefinition = {
  id: "plugin-chat", label: "Draft Work chat with plugin", url: chatgptPlugins,
  behavior: "draft", evidence: "source", sources: chatgptWorkSources,
  fields: { target: "", prompt: "prompt" }, required: ["target", "prompt"],
  query: { surface: "work" },
  inputs: [input("target", "Plugin ID or listing link"), input("prompt", "Draft message")],
  note: "Prefills an unsent Work chat. If needed, ChatGPT opens the plugin’s install flow before showing the draft.",
  prepare: prepareChatgptPluginInstall,
};

function chatgptApp(url: string, native: boolean): ActionDefinition {
  return {
    id: "app", label: "Open plugin app", url,
    behavior: "launch", evidence: "documented", sources: [appSpec],
    fields: { target: "", tool: "", appPath: "path", ...(native ? { marketplace: "" } : {}) },
    required: ["target", "tool"],
    inputs: [
      input("target", "Plugin ID or listing link"),
      input("tool", "App entrypoint tool", "cad.browse"),
      input("appPath", "App-relative path", "/parts/part_joystick"),
      ...(native ? [input("marketplace", "Local marketplace name")] : []),
    ],
    note: native
      ? "Opens a plugin’s global app entrypoint in the installed client. Leave marketplace blank for plugins published to ChatGPT."
      : "Opens a plugin’s global app entrypoint in ChatGPT Work. The plugin must expose a global entrypoint.",
    prepare: ({ target, tool, appPath, marketplace }) => {
      const id = readId(target, simpleId, chatgptPlugins);
      if (!id || !tool || unsafeCharacters.test(tool) || [".", ".."].includes(tool)) return null;
      if (appPath && (
        !appPath.startsWith("/") || appPath.startsWith("//") || appPath.includes("#") ||
        /^\/[^?]*\\/u.test(appPath) || unsafeCharacters.test(appPath)
      )) return null;
      if (marketplace && !pluginName.test(marketplace)) return null;
      const suffix = marketplace ? `@${encodeURIComponent(marketplace)}` : "";
      return `${url}${encodeURIComponent(id)}${suffix}/app/${encodeURIComponent(tool)}`;
    },
  };
}

const chatgptDesktopApp = chatgptApp("codex://plugins/", true);
const codexPlugin = pathAction({
  id: "plugin", label: "Open plugin details", url: "codex://plugins/",
  behavior: "launch", evidence: "documented", sources: [`${desktopPlugins}#plugin-detail`],
  inputs: [input("target", "Plugin ID or detail link", "openai-developers@openai-curated")],
}, /^[a-z0-9][a-z0-9_.-]*(?:@[a-z0-9][a-z0-9_.-]*)?$/iu);

const codexLocalPlugin: ActionDefinition = {
  id: "local-plugin", label: "Open a local plugin", url: codexPlugin.url,
  behavior: "launch", evidence: "documented", sources: [`${desktopPlugins}#local-plugin`],
  fields: { target: "", marketplacePath: "marketplacePath", mode: "mode" }, required: ["target", "marketplacePath"],
  inputs: [
    input("target", "Plugin name", "my-plugin"),
    input("marketplacePath", "Absolute local marketplace file", "/absolute/path/.agents/plugins/marketplace.json"),
    { field: "mode", label: "Destination", choices: [{ value: "", label: "Plugin details" }, { value: "share", label: "Share flow" }] },
  ],
  note: "The marketplace file must exist on the recipient’s computer. Choose Share flow to open the desktop app’s sharing UI.",
  prepare: ({ target, marketplacePath, mode }, url) => {
    if (!target || !pluginName.test(target) || (mode && mode !== "share") || !marketplacePath ||
      !/^(?:\/(?![\\/])|[a-z]:[\\/])/iu.test(marketplacePath) || unsafeCharacters.test(marketplacePath)) return null;
    const segments = marketplacePath.split(/[\\/]/u);
    if (segments.includes("..") || segments.at(-1) !== "marketplace.json") return null;
    return `${url}${target}`;
  },
};

const codexInstall: ActionDefinition = {
  id: "plugin-install", label: "Open plugin install", url: "codex://plugins/install/",
  behavior: "confirm", evidence: "documented", sources: [`${desktopPlugins}#plugin-install`],
  fields: { target: "", marketplace: "marketplace" }, required: ["target", "marketplace"],
  inputs: [input("target", "Plugin name", "openai-developers"), input("marketplace", "Marketplace", "openai-curated")],
  note: "Opens the install flow for a plugin from a marketplace already known to the desktop app.",
  prepare: ({ target, marketplace }, url) =>
    target && marketplace && pluginName.test(target) && pluginName.test(marketplace)
      ? `${url}${target}` : null,
};

const codexPluginChat: ActionDefinition = {
  id: "plugin-chat", label: "Draft Codex chat with plugin", url: "codex://new",
  behavior: "draft", evidence: "documented", sources: [`${desktopPlugins}#start-a-chat-with-a-plugin`],
  fields: { target: "", prompt: "prompt" }, required: ["target", "prompt"],
  inputs: [input("target", "Plugin ID or detail link", "openai-developers@openai-curated"), input("prompt", "Draft message")],
  note: "Prefills an unsent Codex chat. The app can ask the recipient to install the plugin when they send the draft.",
  prepare: (fields, url) => {
    const id = readId(fields.target, qualifiedPlugin, codexPlugin.url);
    if (!id) return null;
    fields.prompt = `[@${id.split("@")[0]}](plugin://${id}) ${fields.prompt}`;
    return url;
  },
};

const grokPlugin = pathAction({
  id: "plugin", label: "Open marketplace plugin", url: "https://x.ai/bot/plugin/",
  behavior: "handoff", evidence: "documented", sources: [grokPlugins, grokMobileAssociation],
  inputs: [input("target", "Plugin ID or marketplace link")],
  note: "Opens the plugin with an Add or Authorize step. A browser listing is available as a fallback.",
}, numericId);

const grokTeamPlugin: ActionDefinition = {
  id: "team-plugin", label: "Open team plugin", url: "grokbot://app/v1/plugin/add",
  behavior: "confirm", evidence: "documented", sources: [grokPlugins],
  fields: { target: "id" }, required: ["target"],
  inputs: [input("target", "Team plugin ID or app link")],
  note: "Requires the installed app, sign-in, and access to the team’s plugin.",
  prepare: (fields, url) => {
    const link = readLink(fields.target?.trim() ?? "", url);
    const id = readId(link?.pathname === "/v1/plugin/add" ? link.searchParams.get("id") ?? "" : fields.target, simpleId);
    if (!id) return null;
    fields.target = id;
    return url;
  },
};

const grokBotTeamSkill: ActionDefinition = {
  id: "skill", label: "Open a published team skill", url: "https://cursor.com/marketplace",
  behavior: "launch", evidence: "source",
  sources: [
    "https://docs.grok.com/grok-bot/skills-routines-and-automations#share-a-skill-with-your-team",
    "https://github.com/SlopDotCash/deeplinks.fun/blob/main/research/evidence/grok-bot-copied-team-skill/proof.json",
  ],
  fields: { target: "" }, required: ["target"],
  inputs: [input("target", "Copied team skill link", "https://cursor.com/marketplace?pluginId=…")],
  note: "Opens the copied skill’s Marketplace page in a browser. Viewing the skill requires access to the publishing team.",
  prepare: ({ target }, url) => {
    if (!target || unsafeCharacters.test(target)) return null;
    const link = readLink(target.trim(), url);
    if (!link || link.pathname.replace(/\/$/u, "") !== "/marketplace" || link.hash || link.searchParams.size !== 1) return null;
    const id = link.searchParams.get("pluginId");
    if (!id?.trim() || unsafeCharacters.test(id)) return null;
    const destination = new URL(url);
    destination.searchParams.set("pluginId", id);
    return destination.toString();
  },
};

function grokBotShare(
  route: Pick<ActionDefinition, "id" | "label" | "url" | "note" | "sources" | "inputs">,
  appUrl: string,
  idPattern: RegExp,
  desktopBehavior: "launch" | "confirm",
) {
  const appPath = new URL(appUrl).pathname;
  function variant(platform: "web" | "desktop" | "mobile"): ActionDefinition {
    const desktop = platform === "desktop";
    return {
      ...route,
      url: desktop ? appUrl : route.url,
      behavior: desktop ? desktopBehavior : "handoff",
      evidence: platform === "web" ? "verified" : "source",
      fields: { target: desktop ? "id" : "" },
      required: ["target"],
      prepare: (fields, url) => {
        if (!fields.target || unsafeCharacters.test(fields.target)) return null;
        const appLink = readLink(fields.target.trim(), appUrl);
        const appIds = appLink?.searchParams.getAll("id") ?? [];
        const inputValue = appLink?.pathname === appPath && appIds.length === 1 ? appIds[0] : fields.target;
        const path = readId(inputValue, idPattern, route.url);
        if (!path) return null;
        if (!desktop) return url + path;
        fields.target = path.split("/")[0];
        return url;
      },
    };
  }
  return { web: variant("web"), desktop: variant("desktop"), mobile: variant("mobile") };
}

const grokTeamBot = grokBotShare({
  id: "team-bot", label: "Open Team Bot", url: "https://x.ai/bot/agent/",
  inputs: [input("target", "Team Bot ID or share link", "3f937d36-4777-4c7c-9139-a8a48a38c7fe")],
  note: "The browser offers to open the same Bot in the app. The destination requires access to the shared Bot.",
  sources: ["https://docs.x.ai/grok-bot/create-a-team-bot#share-it", grokMobileAssociation],
}, "grokbot://app/v1/agent", /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu, "launch");

const grokBotTemplate = grokBotShare({
  id: "bot-template", label: "Review Bot template", url: "https://x.ai/bot/",
  inputs: [input("target", "Template ID or share link", "https://x.ai/bot/W4Z5pvEm6UgCml48Ig4dT/thoth")],
  note: "Opens a template preview. The recipient can review the template and choose whether to add their own copy.",
  sources: ["https://docs.x.ai/grok-bot/bots#share-a-bot", "https://x.ai/bot/W4Z5pvEm6UgCml48Ig4dT/thoth", grokMobileAssociation],
}, "grokbot://app/v1/bot-template", /^[a-z0-9_-]{21}(?:\/[a-z0-9_-]+)?$/iu, "confirm");

const grokBotMarketplace: ActionDefinition = {
  id: "bot-marketplace", label: "Open Bot Marketplace", url: "https://grok.com/marketplace",
  behavior: "launch", evidence: "verified",
  sources: [
    "https://docs.grok.com/grok-bot/get-started",
    "https://grok.com/marketplace",
    "https://grok.com/.well-known/assetlinks.json",
    grokMarketplaceProof,
  ],
  fields: { target: "" }, required: [],
  inputs: [input("target", "Marketplace URL or path (optional)", "bots/projects-manager")],
  query: { stay_in_browser: "true" },
  note: "Opens the public gallery, a category, or a template preview. Accepts copied Grok.com links and older x.ai Marketplace links.",
  prepare: ({ target }, url) => {
    if (unsafeCharacters.test(target ?? "")) return null;
    const value = target?.trim();
    if (!value) return url;
    const current = readLink(value, url);
    const legacy = current ? null : readLink(value, grokMarketplaceLegacy);
    const pathname = (current ?? legacy)?.pathname.replace(/\/$/u, "");
    const basePath = legacy ? "/bot/marketplace" : "/marketplace";
    if (pathname === basePath) return url;
    if (pathname !== undefined && !pathname.startsWith(`${basePath}/`)) return null;
    const path = pathname === undefined ? value.replace(/\/$/u, "") : pathname.slice(basePath.length + 1);
    return (path !== "bots" && slug.test(path)) || (path.startsWith("bots/") && slug.test(path.slice(5)))
      ? `${url}/${path}` : null;
  },
};

function prepareHostedPage({ target }: Fields, url: string): string | null {
  if (!target || unsafeCharacters.test(target)) return null;
  const [, label, suffix] = /^https:\/\/([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)\.([a-z.]+)\/?(?:[?#][^\s\\]*)?$/i.exec(target.trim()) ?? [];
  const domain = new URL(url).hostname;
  return label && suffix?.toLowerCase() === domain ? `https://${label.toLowerCase()}.${domain}/` : null;
}

const grokBotPage: ActionDefinition = {
  id: "bot-page", label: "Open shared Bot Page", url: "https://pages.grok.bot/",
  behavior: "launch", evidence: "verified",
  sources: [
    "https://docs.x.ai/grok-bot/files-and-results#share-a-page",
    "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/grok-bot-public-page/proof.json",
  ],
  fields: { target: "" }, required: ["target"],
  inputs: [input("target", "Public Grok Bot Page link", "https://bot-team-kanban-example-2ncd.pages.grok.bot/")],
  note: "Opens the public Page in a browser without sign-in. Use the address copied from Grok Bot’s share menu.",
  prepare: prepareHostedPage,
};

const grokBotSettingsUrl = "grokbot://app/v1/settings";
const grokBotSettingsIds = new Set([
  "general", "appearance", "notifications", "system", "bot",
  "computer", "vault", "usage-and-billing", "updates", "update-status",
]);
const grokBotSettings: ActionDefinition = {
  id: "settings", label: "Open Grok Bot Settings", url: grokBotSettingsUrl,
  behavior: "launch", evidence: "source",
  sources: [
    "https://x.ai/changelog/bot",
    "https://docs.x.ai/grok-bot/settings-and-notifications",
    "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/grok-bot-settings/proof.json",
  ],
  fields: { target: "" }, required: ["target"],
  inputs: [input("target", "Settings ID or copied Grok Bot link", "appearance")],
  note: "Opens a Settings pane or section in the installed desktop app. Access depends on the current account and rollout.",
  prepare: ({ target }, url) => {
    if (!target || unsafeCharacters.test(target)) return null;
    const value = target.trim();
    const copied = readLink(value, url);
    const id = copied && copied.pathname === "/v1/settings" && !copied.hash && copied.searchParams.size === 1
      ? copied.searchParams.get("id") : value;
    return id && grokBotSettingsIds.has(id) ? `${url}?id=${id}` : null;
  },
};

const cursorPlugin = pathAction({
  id: "plugin", label: "Open marketplace plugin", url: "https://cursor.com/marketplace/",
  behavior: "launch", evidence: "observed", sources: ["https://cursor.com/docs/plugins", "https://cursor.com/marketplace/cursor/google-drive"],
  inputs: [input("target", "Plugin slug or marketplace link", "cursor/google-drive")],
  note: "Opens the marketplace listing and its Add to Cursor flow.",
}, /^[a-z0-9][a-z0-9_-]*(?:\/[a-z0-9][a-z0-9_-]*)?$/iu);

function cursorPullRequest(platform: "web" | "ios" | "android"): ActionDefinition {
  const isIos = platform === "ios";
  return {
    id: "pull-request", label: "Open Origin pull request", url: "https://cursor.com/codebase/",
    behavior: isIos ? "handoff" : "launch",
    evidence: isIos ? "source" : "observed",
    sources: [
      cursorOriginDocs,
      cursorOriginPullRequestChecks,
      cursorMirroredPullRequestChecks,
      ...(isIos ? ["https://app-site-association.cdn-apple.com/a/v1/cursor.com"] : []),
      ...(platform === "android" ? ["https://cursor.com/.well-known/assetlinks.json"] : []),
    ],
    fields: { target: "" }, required: ["target"],
    inputs: [input("target", "Origin pull request URL", "https://cursor.com/codebase/acme/rocket/pull/1")],
    note: isIos
      ? "Cursor's iOS association claims Origin pull requests and the anysphere/everysphere GitHub mirror. Use the web link for other mirrors. Native review requires repository access."
      : "Opens an Origin or mirrored GitHub pull request in the Cursor browser. Cursor keeps the exact destination through sign-in. Review requires repository access.",
    prepare: ({ target }, url) => {
      if (!target || unsafeCharacters.test(target)) return null;
      const link = target.trim().replace(/\/$/u, "");
      if (!link.startsWith(url)) return null;
      const match = cursorOriginPullRequestPath.exec(link.slice(url.length));
      if (!match) return null;
      const [, repository, githubMirror] = match;
      return githubMirror && isIos && repository !== cursorIosMirror ? null : link;
    },
  };
}

function cursorCustomization(kind: "command" | "rule", platform: "web" | "desktop"): ActionDefinition {
  const base = platform === "web" ? "https://cursor.com/link/" : "cursor://anysphere.cursor-deeplink/";
  return {
    id: kind, label: `Review Cursor ${kind}`, url: base + kind,
    encodeQueryValuesTwice: platform === "desktop",
    behavior: platform === "web" ? "handoff" : "confirm",
    evidence: "verified",
    sources: [
      `${cursorDeeplinkDocs}#${kind}s`,
      "https://github.com/lalalune/agent-deeplinks/actions/runs/45698623799/artifacts/15061468954",
    ],
    fields: { target: "name", content: "text" }, required: ["target", "content"],
    inputs: [input("target", `${kind === "command" ? "Command" : "Rule"} name`, `review-${kind}`), input("content", "Content")],
    urlLimit: 10_000,
    note: platform === "web"
      ? "Cursor displays a browser preview. Its handoff can change literal plus signs and percent escapes. Use the desktop link to preserve those characters."
      : `Review the content before adding this file to .cursor/${kind}s/. Cursor adds the file extension.`,
    prepare: ({ target }, url) => target && target !== "." && cursorCustomizationName.test(target) ? url : null,
  };
}

function t3PullRequest(platform: "web" | "desktop" | "ios" | "android"): ActionDefinition {
  return {
    id: "pull-request", label: "Open GitHub pull request",
    url: platform === "web" ? "https://app.t3.codes/new" : "t3code://new",
    behavior: platform === "web" ? "handoff" : platform === "desktop" ? "confirm" : "draft",
    evidence: "source",
    sources: [
      t3PullRequestSource,
      platform === "ios" || platform === "android"
        ? "https://github.com/pingdotgg/t3code/blob/v0.1.13/apps/mobile/src/features/prompt-links/newTaskPromptLink.ts"
        : "https://github.com/pingdotgg/t3code/blob/v0.1.13/apps/web/src/components/promptLinks/NewThreadLinkView.tsx",
    ],
    fields: { target: "", prompt: "prompt" }, required: ["target"], promptLimit: t3PromptLimit,
    inputs: [
      input("target", "GitHub pull request URL or owner/repo#number", "https://github.com/owner/repo/pull/1"),
      input("prompt", "Draft prompt (optional)"),
    ],
    note: "T3 Code opens a linked thread if it finds one. A connected project can open a new review or draft. Checkout and prompt submission require user action.",
    prepare: ({ target, prompt }, url) => {
      if (!target || unsafeCharacters.test(target) || (prompt?.length ?? 0) > t3PromptLimit) return null;
      const value = target.trim();
      const match = t3PullRequestUrl.exec(value) ?? t3PullRequestShorthand.exec(value);
      const [, owner = "", rawRepository = "", rawNumber] = match ?? [];
      const repository = rawRepository.replace(/\.git$/iu, "");
      const number = Number(rawNumber);
      if (!t3PullRequestOwner.test(owner) || !t3PullRequestRepository.test(repository) ||
        !Number.isSafeInteger(number) || number < 1) return null;
      const pullRequest = `https://github.com/${owner}/${repository}/pull/${number}`;
      return `${url}?pr=${encodeURIComponent(pullRequest)}`;
    },
  };
}

function encodeBase64(bytes: Uint8Array): string {
  return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""));
}

function cursorMcp(url: string, behavior: "confirm" | "handoff"): ActionDefinition {
  return {
    id: "mcp-install", label: "Open MCP install", url, behavior,
    evidence: behavior === "confirm" ? "verified" : "source",
    sources: behavior === "confirm"
      ? [cursorMcpDocs, "https://github.com/lalalune/agent-deeplinks/actions/runs/45567533202/artifacts/15000164240"]
      : [cursorMcpDocs, "https://cursor.com/_next/static/immutable/chunks/1ut_-yqa47rub.js"],
    fields: { target: "name", config: "config" }, required: ["target", "config"],
    inputs: [
      input("target", "MCP server name", "my-server"),
      input("config", "MCP server configuration (JSON)", '{"url":"https://example.com/mcp"}'),
    ],
    note: behavior === "confirm"
      ? "Cursor 3.32.4 on Ubuntu displayed the exact server name and URL in its install review. Configuration is visible to anyone with the link."
      : "Opens Cursor’s install prompt for one MCP server. Configuration is visible to anyone with the link.",
    prepare: (fields) => {
      if (unsafeCharacters.test(fields.target ?? "")) return null;
      try {
        const config: { url?: unknown; command?: unknown } | null = JSON.parse(fields.config ?? "");
        if (!config || ![config.url, config.command].some((value) => typeof value === "string" && value.trim())) return null;
        const bytes = new TextEncoder().encode(JSON.stringify(config));
        fields.config = encodeBase64(bytes);
        return url;
      } catch {
        return null;
      }
    },
  };
}

const hermesMcp: ActionDefinition = {
  id: "mcp-install", label: "Review MCP server", url: "hermes://mcp/install",
  behavior: "confirm", evidence: "verified",
  sources: [
    "https://hermes-agent.nousresearch.com/docs/reference/mcp-config-reference#add-to-hermes-link",
    "https://github.com/NousResearch/hermes-agent/blob/v0.23.6/apps/desktop/src/lib/mcp-deeplink.ts",
    "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/hermes-mcp-review-macos/proof.json",
  ],
  fields: { target: "name", config: "config" }, required: ["target", "config"],
  inputs: [
    input("target", "MCP server name", "example"),
    input("config", "MCP server configuration (JSON)", '{"url":"https://example.com/mcp"}'),
  ],
  note: "The signed macOS 0.23.6 canary displayed the exact HTTP and stdio configurations for review. The configuration is visible to anyone who receives the link.",
  prepare: (fields, url) => {
    if (!fields.target || !/^[A-Za-z0-9._-]{1,64}$/u.test(fields.target)) return null;
    try {
      const config = JSON.parse(fields.config ?? "") as Record<string, unknown> | null;
      if (!config || typeof config !== "object" || Array.isArray(config)) return null;
      if (typeof config.url === "string") {
        const server = parseUrl(config.url);
        if ("command" in config || !server || !["http:", "https:"].includes(server.protocol)) return null;
      } else if (typeof config.command !== "string" || !config.command.trim()) {
        return null;
      }
      const bytes = new TextEncoder().encode(JSON.stringify(config));
      if (bytes.length > 32 * 1024) return null;
      fields.config = encodeBase64(bytes).replace(/\+/gu, "-").replace(/\//gu, "_").replace(/=+$/u, "");
      return url;
    } catch {
      return null;
    }
  },
};

export function isOpenCodeDesktopDirectory(path: string): boolean {
  return (/^\/(?![\\/])|^[a-z]:[\\/]/iu.test(path)) && !unsafeCharacters.test(path) &&
    !path.split(/[\\/]/u).some((segment) => segment === "." || segment === "..") &&
    !/^\/net(?:[\\/]|$)/iu.test(path);
}

const openCodeOpenProject: ActionDefinition = {
  id: "project", label: "Open an OpenCode desktop project", url: "opencode://open-project",
  behavior: "confirm", evidence: "verified",
  sources: [openCodeDesktopReviewSource, openCodeDesktopReviewProof],
  fields: { target: "directory" }, required: ["target"],
  inputs: [input("target", "Absolute local folder", "/absolute/path/to/project")],
  note: "OpenCode 2.4.3 asks for confirmation before opening the local folder in a blank draft.",
  prepare: ({ target }, url) => target && isOpenCodeDesktopDirectory(target) ? url : null,
};

const openCodeDesktopSession: ActionDefinition = {
  id: "existing-chat", label: "Open an OpenCode Desktop saved session", url: "opencode://session/",
  behavior: "launch", evidence: "verified",
  sources: ["https://github.com/anomalyco/opencode/blob/v2.4.4/packages/app/src/shell/deep-links/machine.ts",
    "https://github.com/anomalyco/opencode/blob/v2.4.4/packages/app/src/shell/deep-links/deep-links.tsx",
    "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/opencode-macos-245-saved-session/proof.json"],
  fields: { target: "" }, required: ["target"],
  inputs: [input("target", "OpenCode session ID or desktop link", "opencode://session/ses_…")],
  note: "Requires OpenCode Desktop 2.4.4 or later. The app looks for the session on its own server first, then on its other connected servers.",
  prepare: ({ target }, url) => {
    if (!target || unsafeCharacters.test(target)) return null;
    const value = target.trim();
    const session = value.startsWith(url) ? value.slice(url.length) : value;
    return /^ses(?!.*\.\.)[A-Za-z0-9._-]{1,253}$/u.test(session) ? url + session : null;
  },
};

const antigravityIdeOpen: ActionDefinition = {
  id: "ide-open", label: "Open a file or folder in Antigravity IDE", url: "antigravity-ide://file",
  behavior: "confirm", evidence: "verified",
  sources: ["https://antigravity.google/download?app=antigravity-ide",
    "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/antigravity-ide-local-file/macos-review.json",
    "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/antigravity-ide-local-file/windows-review.json",
    "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/antigravity-ide-local-file/linux-review.json",
    "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/antigravity-ide-local-file/linux-file-render.json"],
  fields: { target: "" }, required: ["target"],
  inputs: [input("target", "Absolute local path", "/absolute/path/to/project")],
  note: "The standalone IDE showed the exact file confirmation on macOS, Windows, and Ubuntu. After confirmation, the Ubuntu tarball displayed the file in Restricted Mode. Register its URL handler for desktop dispatch.",
  prepare: ({ target }, url) => {
    if (!target || unsafeCharacters.test(target)) return null;
    const drive = /^([a-z]:)[/\\]/iu.exec(target)?.[1];
    if (!drive && (!target.startsWith("/") || target.startsWith("//"))) return null;

    const path = drive ? target.slice(2).replaceAll("\\", "/") : target;
    const segments = path.split("/");
    if (segments.some((segment) => segment === "." || segment === "..")) return null;
    const encodedPath = segments.map(encodeURIComponent).join("/");
    return drive ? `${url}/${drive}${encodedPath}` : url + encodedPath;
  },
};

const antigravityDesktopInstall: ActionDefinition = {
  id: "install", label: "Download Antigravity for desktop",
  url: "https://antigravity.google/download/#antigravity-2",
  behavior: "launch", evidence: "verified",
  sources: ["https://antigravity.google/download/#antigravity-2", "https://antigravity.google/docs/getting-started#install-antigravity-app",
    "https://github.com/SlopDotCash/deeplinks.fun/blob/main/research/evidence/antigravity-desktop-download/proof.json"],
  fields: {}, required: [], inputs: [],
  note: "Opens Google’s Antigravity App download section for macOS, Windows, and Linux.",
  prepare: (_fields, url) => url,
};

const antigravityMarketplace: ActionDefinition = {
  id: "marketplace", label: "Browse Antigravity Marketplace", url: "antigravity://customizations/marketplaces",
  behavior: "launch", evidence: "verified",
  sources: [antigravityMarketplaceDocs, antigravityPlugins,
    antigravityDesktopMarketplaceProof],
  fields: {}, required: [], inputs: [],
  note: "Opened Customizations → Marketplace in the signed-in macOS app. Marketplace requires sign-in.",
  prepare: (_fields, url) => url,
};

const antigravityWebMarketplace: ActionDefinition = {
  ...antigravityMarketplace,
  url: "https://antigravity.google/docs/marketplace/#browse-marketplace-plugins",
  evidence: "verified",
  sources: [antigravityMarketplaceDocs,
    "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/antigravity-marketplace-browse/proof.json"],
  note: "Opens Google's public Marketplace catalog in a browser.",
};

function readAntigravityNativeEntry(href: string, kind: "plugins" | "skills") {
  const [, shortName, shortMarketplace, detailMarketplace, detailKind, detailName] = antigravityNativeEntry.exec(href) ?? [];
  const name = shortName ?? detailName;
  const marketplace = shortMarketplace ?? detailMarketplace;
  if (!name || !antigravityItemId.test(name) || (marketplace && !slug.test(marketplace)) || (detailKind ?? "plugins") !== kind) return null;
  return { name, marketplace, href };
}

const antigravityWebPlugin: ActionDefinition = {
  id: "plugin", label: "Open marketplace plugin", url: "https://antigravity.google/docs/marketplace/",
  behavior: "launch", evidence: "verified", sources: [antigravityPlugins, antigravityMarketplaceProof],
  fields: { target: "" }, required: ["target"],
  inputs: [input("target", "Plugin name or copied Antigravity link", "firebase")],
  note: "Opens the selected card in Google’s public browser catalog.",
  prepare: ({ target }, url) => {
    if (!target || unsafeCharacters.test(target)) return null;
    const value = target.trim();
    let name = antigravityItemId.test(value) ? value : readAntigravityNativeEntry(value, "plugins")?.name;
    if (!name) {
      const link = readLink(value, url);
      if (!link || link.pathname.replace(/\/$/u, "") !== "/docs/marketplace") return null;
      const [plugin, duplicate] = link.searchParams.getAll("plugin");
      if (!plugin || duplicate !== undefined || !antigravityItemId.test(plugin)) return null;
      name = plugin;
    }
    return `${url}?plugin=${name}#browse-marketplace-plugins`;
  },
};

const antigravityPlugin: ActionDefinition = {
  id: "plugin", label: "Open marketplace plugin", url: "antigravity://plugin/",
  behavior: "launch", evidence: "verified", sources: [antigravityPlugins, antigravityDesktopMarketplaceProof],
  fields: { target: "", marketplace: "" }, required: ["target"],
  inputs: [input("target", "Plugin name or copied native link", "firebase"), input("marketplace", "Marketplace", "antigravity-plugins-partners")],
  note: "Opened the exact Firebase and Stripe details in the signed-in macOS app. Leave marketplace blank for Google’s catalog.",
  prepare: ({ target, marketplace }, url) => {
    if (!target || unsafeCharacters.test(target) || (marketplace && !slug.test(marketplace))) return null;
    const value = target.trim();
    if (antigravityItemId.test(value)) return `${url}${value}${marketplace ? `?marketplace=${marketplace}` : ""}`;
    const entry = readAntigravityNativeEntry(value, "plugins");
    return entry && (!marketplace || marketplace === entry.marketplace) ? entry.href : null;
  },
};

const antigravitySkill: ActionDefinition = {
  id: "skill", label: "Open marketplace skill", url: "antigravity://customizations/marketplaces/",
  behavior: "launch", evidence: "documented", sources: [antigravityPlugins, antigravityDesktopMarketplaceProof],
  fields: { target: "", marketplace: "" }, required: ["target"],
  inputs: [input("target", "Standalone skill name or native link"), input("marketplace", "Marketplace", "antigravity-plugins-official")],
  note: "Use a standalone Marketplace skill link. For a skill bundled in a plugin, open the plugin’s Skills tab.",
  prepare: ({ target, marketplace }, url) => {
    if (!target || unsafeCharacters.test(target) || (marketplace && !slug.test(marketplace))) return null;
    const value = target.trim();
    if (marketplace && antigravityItemId.test(value)) return `${url}${marketplace}/skills/${value}`;
    const entry = readAntigravityNativeEntry(value, "skills");
    return entry && (!marketplace || marketplace === entry.marketplace) ? entry.href : null;
  },
};

const antigravityRemoteSession: ActionDefinition = {
  id: "remote-session", label: "Open remote conversation", url: "https://antigravity.google.com/r/",
  behavior: "launch", evidence: "documented", sources: [antigravitySessionDocs],
  fields: { target: "" }, required: ["target"],
  inputs: [input("target", "Remote Control conversation URL", "https://antigravity.google.com/r/instance-id?p=c%2Fconversation-id")],
  note: "Use the URL printed by Antigravity CLI. The interactive session must still be running and the browser needs the same Google account.",
  prepare: ({ target }, url) => {
    if (!target || unsafeCharacters.test(target)) return null;
    const link = readLink(target.trim(), url);
    if (!link || !/^\/r\/[A-Za-z0-9_-]+$/u.test(link.pathname)) return null;
    const [conversation, duplicate] = link.searchParams.getAll("p");
    if (!conversation || duplicate !== undefined || !/^c\/[A-Za-z0-9_-]+$/u.test(conversation)) return null;
    return `${link.origin}${link.pathname}?p=${encodeURIComponent(conversation)}`;
  },
};

const hermesDesktopDownload = desktopDownload(
  "Get Hermes Desktop", "https://hermes-agent.nousresearch.com/desktop",
  "Opens Nous Research's download page with macOS, Windows, and Linux installation options.",
  "https://github.com/SlopDotCash/deeplinks.fun/blob/main/research/evidence/hermes-desktop-download/proof.json",
);

const hermesCatalogPlugin: ActionDefinition = {
  id: "plugin-install", label: "Review Marketplace plugin", url: "hermes://plugin/install",
  behavior: "confirm", evidence: "verified",
  sources: [
    "https://hermes-agent.nousresearch.com/marketplace/hermes-workbench",
    "https://github.com/NousResearch/hermes-agent/blob/v0.23.4/apps/desktop/src/store/plugin-catalog-install.ts",
    "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/hermes-catalog-review/native-review-proof.json",
  ],
  fields: { target: "catalog" }, required: ["target"],
  inputs: [input("target", "Marketplace plugin name", "hermes-workbench")],
  note: "The signed macOS canary opened the exact Marketplace plugin review for the active profile. Installation waits for confirmation.",
  prepare: ({ target }, url) => target && /^[a-z0-9][a-z0-9_-]*$/u.test(target) ? url : null,
};

const hermesSkill: ActionDefinition = {
  id: "skill-install", label: "Open skill install", url: "hermes://skill/install",
  behavior: "confirm", evidence: "verified", sources: [
    "https://hermes-agent.nousresearch.com/docs/user-guide/desktop",
    "https://github.com/lalalune/agent-deeplinks/actions/runs/45462459410/artifacts/14952364573",
  ],
  fields: { target: "identifier" }, required: ["target"],
  inputs: [input("target", "Skill ID or URL", "official/security/1password")],
  note: "On the signed Hermes macOS canary, the exact link displayed the 1Password skill review. Installation waits for confirmation.",
  prepare: (fields, baseUrl) => {
    if (!fields.target || /[\p{Cc}\p{Cf}]/u.test(fields.target)) return null;
    const skill = fields.target.trim().replace(/[\ud800-\udfff]/gu, "\ufffd");
    const reference = skill.startsWith("well-known:") ? skill.slice("well-known:".length) : skill;
    const qualified = /^[\w.@-]+(?:\/[\w.@-]+)+$/u.test(skill) &&
      !skill.split("/").some((part) => part === "." || part === "..");
    if (!qualified) {
      const url = parseUrl(reference);
      if (!url || !["http:", "https:"].includes(url.protocol) || url.username || url.password) return null;
    }
    fields.target = skill;
    return baseUrl;
  },
};

const openClawCatalogChecks = {
  plugin: [],
  skill: [
    "https://github.com/lalalune/agent-deeplinks/actions/runs/45697986978/job/139500313326",
    "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/openclaw-macos-weather-2026-12-3/proof.json",
  ],
  template: [
    "https://docs.clawhub.ai/jjjhenriksen/templates/travel-copilot",
    "https://github.com/lalalune/agent-deeplinks/actions/runs/45695622934/artifacts/15060241920",
    "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/openclaw-macos-travel-template-2026-12-3/proof.json",
  ],
};

const openClawCatalogNotes = {
  plugin: "The signed Linux AppImage opened the exact Discord plugin review in a connected Gateway using public ClawHub metadata. Installation is a separate action.",
  skill: "The signed macOS app opened the named Weather review. On Linux, the named review needs a Gateway UI with OpenClaw’s skill-page change.",
  template: "Signed macOS and Linux clients opened Travel Copilot with workspace templates enabled in the Gateway and its published archive available. Adding the template is a separate action.",
} as const;

const openClawSharedChat: ActionDefinition = {
  id: "shared-chat", label: "Open an OpenClaw shared chat", url: "https://gateway.example.com/chat/",
  behavior: "launch", evidence: "verified",
  sources: ["https://docs.openclaw.ai/web/urls#public-session-transcripts",
    "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/openclaw-public-transcript/proof.json"],
  fields: { target: "" }, required: ["target"],
  inputs: [input("target", "Copied OpenClaw public link", "https://gateway.example.com/chat/main/session-01234567")],
  note: "Use Copy public link in OpenClaw. The transcript is readable while public access is enabled for that session.",
  prepare: ({ target }) => {
    if (!target || unsafeCharacters.test(target)) return null;
    const value = target.trim();
    if (/[\\?#]|\/(?:\.|%2e){1,2}(?=\/|$)/iu.test(value)) return null;
    const link = parseUrl(value);
    if (!link || link.username || link.password || link.port === "0") return null;
    const loopback = link.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(link.hostname);
    if (!loopback && link.protocol !== "https:") return null;
    return /\/chat\/[A-Za-z0-9_-]+(?:\/[^/]+)*\/?$/u.test(link.pathname) ? link.href : null;
  },
};

const openClawSessionPreview: ActionDefinition = {
  id: "session-preview", label: "Open an OpenClaw session preview", url: "https://gateway.example.com/share/chat/",
  behavior: "launch", evidence: "verified",
  sources: [
    "https://docs.openclaw.ai/web/urls#social-previews",
    "https://github.com/openclaw/openclaw/blob/v2026.12.3/src/gateway/control-ui-share.ts",
    "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/openclaw-session-preview/proof.json",
  ],
  fields: { target: "" }, required: ["target"],
  inputs: [input("target", "Copied OpenClaw preview link", "https://gateway.example.com/share/chat/main/session-01234567")],
  note: "Use Advanced → Copy details → Preview link in OpenClaw. The preview shows a generic card. Opening the underlying session requires its normal access.",
  prepare: ({ target }) => {
    if (!target || unsafeCharacters.test(target)) return null;
    const value = target.trim();
    if (!/^https?:\/\/[^/]/iu.test(value) || /[\\#]|\/(?:\.|%2e){1,2}(?=[/?]|$)/iu.test(value)) return null;
    const link = parseUrl(value);
    if (!link || link.username || link.password || link.port === "0" || link.href.length > 8192) return null;
    const loopback = link.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(link.hostname);
    if (!loopback && link.protocol !== "https:") return null;
    if (!/\/share\/(?:chat|dashboard)\/[A-Za-z0-9_-]+(?:\/[^/]+)*\/?$/u.test(link.pathname)) return null;
    const catalog = [...link.searchParams];
    if (value.includes("?") && (catalog.length !== 3 || new Set(catalog.map(([key]) => key)).size !== 3 ||
      catalog.some(([key, part]) => !["catalog", "host", "thread"].includes(key) ||
        !part.trim() || /\ufffd/u.test(part) || unsafeCharacters.test(part)))) return null;
    try {
      return unsafeCharacters.test(decodeURIComponent(link.pathname)) ? null : link.href;
    } catch {
      return null;
    }
  },
};

function openClawCatalogInstall(kind: "plugin" | "skill" | "template"): ActionDefinition {
  return {
    id: `${kind}-install`, label: `Review ClawHub ${kind}`, url: `openclaw://${kind}s/install`,
    behavior: "confirm", evidence: "verified",
    sources: [
      ...openClawCatalogSources,
      ...openClawCatalogChecks[kind],
    ],
    fields: { target: "name" }, required: ["target"],
    inputs: [input("target", "ClawHub package name", "@scope/package")],
    note: openClawCatalogNotes[kind],
    prepare: ({ target }, url) => target && target.length <= 214 && clawHubPackageName.test(target) ? url : null,
  };
}

const claudePlugin: ActionDefinition = {
  id: "plugin-install", label: "Open Cowork plugin install", url: "https://claude.ai/desktop/customize/plugins/new",
  behavior: "handoff", evidence: "source", sources: ["https://claude.com/marketplace/plugins/slack", "https://claude.com/marketplace/plugins/productivity"],
  fields: { marketplace: "marketplace", target: "plugin" }, required: ["target", "marketplace"],
  inputs: [input("target", "Plugin name", "slack"), input("marketplace", "Marketplace repository", "anthropics/knowledge-work-plugins")],
  note: "Uses the marketplace’s Cowork button link and brings the recipient to the plugin install flow.",
  prepare: ({ target, marketplace }, url) => target && marketplace && simpleId.test(target) &&
    /^[a-z0-9][\w.-]*\/[a-z0-9][\w.-]*$/iu.test(marketplace) ? url : null,
};

const claudeSavedDestinations = {
  chat: {
    id: "existing-chat", name: "Claude chat", inputLabel: "Claude chat ID or URL", pattern: uuidShareFormat.id,
    docs: claudeDesktopLinkDocs, example: uuidShareFormat.example,
  },
  project: {
    id: "project", name: "Claude project", inputLabel: "Claude project ID or URL", pattern: uuidShareFormat.id,
    docs: "https://support.claude.com/en/articles/9519177-how-can-i-create-and-manage-projects", example: uuidShareFormat.example,
  },
  cowork: {
    id: "cowork-session", name: "Claude Cowork session", inputLabel: "Cowork session ID or URL",
    pattern: /^(?:session|cse)_[A-Za-z0-9_-]+$/u,
    docs: "https://support.claude.com/en/articles/15520349-use-claude-cowork-on-web-desktop-and-mobile", example: "session_example",
  },
} as const;

function claudeSavedDestination(path: keyof typeof claudeSavedDestinations, platform: "web" | "desktop" | "ios" | "android"): ActionDefinition {
  const { id, name, inputLabel, pattern, docs, example } = claudeSavedDestinations[path];
  const webUrl = `https://claude.ai/${path}/`;
  const nativeUrl = path === "cowork" ? undefined : `claude://claude.ai/${path}/`;
  const url = platform === "desktop" && nativeUrl ? nativeUrl : webUrl;
  const iosHandoff = platform === "ios";
  const handoff = iosHandoff || platform === "android";
  const fragment = platform === "web" ? "#no_universal_links" : "";
  return {
    id, label: `Open ${name}`, url, behavior: handoff ? "handoff" : "launch",
    evidence: path === "cowork" || iosHandoff ? "source" : "documented",
    sources: [docs, ...(path === "project" ? [claudeDesktopLinkDocs, claudeScheduledAndProjectProof] : []),
      "https://app-site-association.cdn-apple.com/a/v1/claude.ai",
      "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/claude-existing-destinations/browser.json",
      "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/claude-existing-destinations/native.json"],
    fields: { target: "" }, required: ["target"],
    inputs: [input("target", inputLabel, webUrl + example)],
    note: "Uses the account’s existing access to the saved destination.",
    prepare: ({ target }) => {
      const trimmed = target?.trim();
      const copied = trimmed && parseUrl(trimmed);
      if (copied && (copied.href !== trimmed || copied.search || (copied.hash && copied.hash !== "#no_universal_links"))) return null;
      const value = readId(target, pattern, webUrl) ?? (nativeUrl && readId(target, pattern, nativeUrl));
      return value ? `${url}${value}${fragment}` : null;
    },
  };
}

function claudeScheduledActions(platform: "web" | "ios" | "android"): readonly ActionDefinition[] {
  const url = "https://claude.ai/scheduled-task";
  const sources = [claudeScheduledDocs, claudeAppleAssociation, claudeScheduledAndProjectProof];
  return [
    {
      id: "scheduled-tasks", label: "Open Scheduled in Claude", url,
      behavior: "launch", evidence: "documented", sources,
      fields: {}, required: [], inputs: [],
      note: "Opens the scheduled tasks list for your Claude account.",
      prepare: () => url + "#no_universal_links",
    },
    {
      id: "scheduled-task", label: "Open a Claude scheduled task", url: url + "/",
      behavior: platform === "ios" ? "handoff" : "launch", evidence: "source", sources,
      fields: { target: "" }, required: ["target"],
      inputs: [input("target", "Copied Claude scheduled task link or ID", url + "/trig_…")],
      note: "Opens the existing task using the account's access to it.",
      prepare: ({ target }, base) => {
        const id = readId(target, /^trig_[A-Za-z0-9_-]+$/u, base);
        return id ? base + id + (platform === "web" ? "#no_universal_links" : "") : null;
      },
    },
  ];
}

function claudeArtifact(kind: "claude" | "claude-code", platform: "web" | "ios" | "android"): ActionDefinition {
  const code = kind === "claude-code";
  const name = code ? "Claude Code" : "Claude";
  const url = "https://claude.ai/";
  const path = code ? claudeCodeArtifactPath : claudeArtifactPath;
  return {
    id: "artifact", label: `Open a ${name} artifact`, url,
    behavior: platform === "web" ? "launch" : "handoff",
    evidence: "verified",
    sources: [code ? claudeCodeArtifactDocs : claudeArtifactDocs, claudeAppleAssociation, claudeArtifactProof,
      ...(platform === "ios" ? [publicIosClaudeCodexProof] : []),
      ...(platform === "android" ? [claudeAndroidArtifactProof] : [])],
    fields: { target: "" }, required: ["target"],
    inputs: [input("target", `Copied ${name} artifact URL`, url + (code ? "code/artifact/…" : "artifact/…"))],
    note: platform === "ios" ? "Public samples rendered in installed Claude when tapped in iPhone Safari. Access depends on how the artifact was shared."
      : platform === "android" ? "Verified app links can open installed Claude. In a signed-out app they reached Claude sign-in."
      : "Preserves the copied view or version. On Android, the system may open installed Claude even with the browser-only fragment.",
    prepare: ({ target }) => {
      const link = target && readLink(target.trim(), url);
      if (!link || !path.test(link.pathname)) return null;
      if (platform === "web" && !link.hash) link.hash = "no_universal_links";
      if (platform === "ios" && link.hash === "#no_universal_links") link.hash = "";
      return link.href;
    },
  };
}

function claudeCodeLists(platform: "web" | "ios" | "android"): readonly ActionDefinition[] {
  const projects = {
    id: "projects", label: "Open Claude Code Projects", url: "https://claude.ai/code/projects/browse",
    docs: "https://code.claude.com/docs/en/claude-projects",
    note: "Opens the Projects list. Access depends on your Claude plan and organization settings.",
  } as const;
  const scheduled = {
    id: "scheduled-tasks", label: "Open Claude Code Scheduled", url: "https://claude.ai/code/routines",
    docs: "https://code.claude.com/docs/en/routines",
    note: "Opens the cloud Scheduled list. Access depends on your Claude plan and organization settings.",
  } as const;
  const browserFragment = platform === "web" ? "#no_universal_links" : "";
  return [projects, scheduled].map(({ docs, ...action }) => ({
    ...action,
    behavior: platform === "ios" || (platform === "android" && action.id === "scheduled-tasks") ? "handoff" : "launch",
    evidence: platform === "ios" ? "source" : platform === "android" ? "verified" : "documented",
    sources: [docs, claudeAppleAssociation,
      "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/claude-code-cloud-lists/proof.json"],
    fields: {}, required: [], inputs: [],
    prepare: (_fields, url) => url + browserFragment,
  }));
}

const claudeConnector = pathAction({
  id: "connector", label: "Open connector listing", url: "https://claude.ai/directory/",
  behavior: "launch", evidence: "source", sources: ["https://claude.com/marketplace/connectors-plugins?sort=popular"],
  inputs: [input("target", "Connector ID or directory link")],
}, simpleId);

const claudePluginDetails: ActionDefinition = {
  id: "plugin", label: "Open plugin details", url: "https://claude.ai/customize/plugins/id/",
  behavior: "launch", evidence: "observed",
  sources: ["https://developers.ringcentral.com/mcp/solutions/claude/#connectors-plugins", "https://knotr.ai/with/claude"],
  fields: { target: "" }, required: ["target"],
  inputs: [input("target", "Directory plugin ID or detail link")],
  prepare: ({ target }, url) => {
    const id = readId(target, /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}@anthropic-plugin-directory$/iu, url);
    return id ? `${url}${encodeURIComponent(id)}` : null;
  },
};

const customGpt = pathAction({
  id: "custom-gpt", label: "Open custom GPT", url: "https://chatgpt.com/g/",
  behavior: "launch", evidence: "documented",
  sources: ["https://help.openai.com/en/articles/8798878-sharing-and-publishing-gpts", "https://help.openai.com/en/articles/20001519-custom-gpt-retirement-and-migration-faq"],
  inputs: [input("target", "GPT ID or share link")],
  note: "Legacy route. OpenAI lists December 11, 2026 as the standard retirement date for custom GPTs.",
}, /^g-[a-z0-9]+(?:-[a-z0-9-]+)?$/iu);

const chatgptProjectSlug = /^g-p-(?:[a-f0-9]{32}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})(?:-[\p{L}\p{M}\p{N}_-]+)?$/iu;
const chatgptProjectHosts = ["chatgpt.com", "www.chatgpt.com", "chat.openai.com"];

function chatgptProject(platform: "web" | "ios" | "android"): ActionDefinition {
  const ios = platform === "ios";
  return {
    id: "project", label: "Open ChatGPT project", url: "https://chatgpt.com/g/",
    behavior: ios ? "handoff" : "launch", evidence: "source",
    sources: [
      "https://help.openai.com/en/articles/10169521-projects-in-chatgpt#share-a-project-with-a-link",
      "https://chatgpt.com/cdn/assets/startup-v2/optimized/assets/109308.8ed713e5ba.js",
      "https://chatgpt.com/.well-known/apple-app-site-association",
      "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/chatgpt-project-links/proof.json",
    ],
    fields: { target: "" }, required: ["target"],
    inputs: [input("target", "ChatGPT project link or ID", "https://chatgpt.com/g/g-p-…/project")],
    note: "Sign in to a ChatGPT account with access to the project. The iOS link can hand off to the app. The web link requests a browser on iOS.",
    prepare: ({ target }, url) => {
      if (!target || unsafeCharacters.test(target)) return null;
      const value = target.trim();
      const copied = parseUrl(value);
      if (copied && (copied.protocol !== "https:" || !chatgptProjectHosts.includes(copied.hostname) ||
        copied.username || copied.password || copied.port)) return null;
      const copiedSlug = copied?.pathname.match(/^\/g\/([^/]+)\/project\/?$/u)?.[1];
      try {
        const project = copiedSlug ? decodeURIComponent(copiedSlug) : value;
        return chatgptProjectSlug.test(project)
          ? `${url}${encodeURIComponent(project)}/project${platform === "web" ? "?no_universal_links=1" : ""}`
          : null;
      } catch {
        return null;
      }
    },
  };
}

function chatgptScheduledActions(platform: "web" | "ios" | "android"): readonly ActionDefinition[] {
  const ios = platform === "ios";
  const suffix = ios ? "" : "?no_universal_links=1";
  const behavior = ios ? "handoff" : "launch";
  return [
    {
      id: "scheduled-tasks", label: "Open Scheduled in ChatGPT", url: "https://chatgpt.com/scheduled",
      behavior, evidence: "source", sources: [chatgptScheduledDocs, chatgptScheduledApple, chatgptScheduledProof],
      fields: {}, required: [], inputs: [],
      note: ios ? "Opens the Scheduled destination in an eligible installed ChatGPT app. The signed-in task list still needs a device check."
        : "ChatGPT asks you to sign in before showing your scheduled tasks.",
      prepare: (_fields, url) => url + suffix,
    },
    {
      id: "shared-task", label: "Open a shared ChatGPT task", url: "https://chatgpt.com/s/",
      behavior, evidence: "source", sources: [chatgptShareDocs, chatgptScheduledApple, chatgptScheduledProof],
      fields: { target: "" }, required: ["target"],
      inputs: [input("target", "Copied ChatGPT scheduled task link or ID", "https://chatgpt.com/s/task_…")],
      note: "Opens the task preview. Scheduling a copy requires sign-in and the recipient's approval.",
      prepare: ({ target }, url) => {
        const id = readId(target, chatgptSharedTaskId, url);
        return id ? url + id + suffix : null;
      },
    },
  ];
}

const geminiGem = pathAction({
  id: "gem", label: "Open Gem", url: "https://gemini.google.com/gem/",
  behavior: "launch", evidence: "documented",
  sources: ["https://support.google.com/gemini/answer/16504957", "https://knowledge.workspace.google.com/admin/support/before-you-contact-support-gather-key-information"],
  inputs: [input("target", "Gem ID or share link")],
  note: "Opens a shared Gem for an eligible signed-in recipient. Google is transitioning Gems to Skills.",
}, simpleId);

const geminiMacLaunch: ActionDefinition = {
  id: "launch-macos", label: "Open Gemini for macOS", url: "googlegemini://",
  behavior: "launch", evidence: "verified",
  sources: [
    "https://gemini.google/desktop/",
    "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/gemini-macos-native-open/proof.json",
  ],
  fields: {}, required: [], inputs: [],
  note: "Requires Gemini for macOS. The signed Apple Silicon app opened its Welcome screen when signed out and returned to the same window from Finder.",
  prepare: (_fields, url) => url,
};

const perplexityProject: ActionDefinition = {
  id: "project", label: "Open shared project", url: "https://www.perplexity.ai/projects/",
  behavior: "launch", evidence: "source",
  sources: [
    "https://www.perplexity.ai/help-center/en/articles/10352961-what-are-projects",
    "https://www.perplexity.ai/.well-known/apple-app-site-association",
  ],
  fields: { target: "" }, required: ["target"],
  inputs: [input("target", "Perplexity project share link")],
  note: "Accepts current Project links and older Space or Collection links. Access depends on sharing permissions.",
  prepare: ({ target }, url) => {
    const link = readLink(target?.trim() ?? "", url);
    return link && /^\/(?:projects|spaces|collections)\/[a-z0-9][a-z0-9_.-]*\/?$/iu.test(link.pathname)
      ? `${link.origin}${link.pathname}` : null;
  },
};

function sharedChat(
  route: Pick<ActionDefinition, "url" | "evidence" | "sources" | "note">,
  browserSuffix = "",
  format = uuidShareFormat,
): ActionDefinition {
  return {
    ...route, id: "shared-chat", label: "Open shared conversation", behavior: "launch",
    fields: { target: "" }, required: ["target"],
    inputs: [input("target", "Conversation share link or ID", `${route.url}${format.example}`)],
    prepare: ({ target }, url) => {
      const id = readId(target, format.id, url);
      return id ? `${url}${encodeURIComponent(id)}${browserSuffix}` : null;
    },
  };
}

const chatgptSharedChat = "https://chatgpt.com/share/";
const codexSharedChat = sharedChat({
  url: "https://chatgpt.com/s/", evidence: "verified",
  sources: [
    "https://learn.chatgpt.com/docs/use-chatgpt#share-a-read-only-snapshot-of-a-codex-thread",
    "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/codex-shared-snapshot/proof.json",
    "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/codex-shared-snapshot/public-browser-proof.json",
    publicIosClaudeCodexProof,
  ],
  note: "Opens the read-only Codex snapshot in the browser. A working share link and its original access permissions are required to view the content.",
}, "", { id: /^cx_[a-f0-9]{32}$/u, example: "cx_00000000000080008000000000000000" });
const claudeSharedChat = "https://claude.ai/share/";
const cursorSharedChat = sharedChat({
  url: "https://cursor.com/s/", evidence: "documented",
  sources: ["https://cursor.com/help/ai-features/shared-transcripts"],
  note: "Opens a read-only Cursor transcript in the browser. Access depends on how its author shared it.",
}, "", { id: /^[a-z0-9][a-z0-9_-]{0,127}$/iu, example: "abc123" });
const cursorCanvasId = /^(?!\.{1,2}$)[A-Za-z0-9._~-]+$/u;
const cursorSharedCanvas: ActionDefinition = {
  id: "shared-canvas", label: "Open shared canvas", url: "https://cursor.com/c/",
  behavior: "launch", evidence: "observed",
  sources: [
    "https://cursor.com/docs/agent/tools/canvas#sharing-canvases",
    "https://cursor.com/docs/release-notes/web",
    "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/cursor-shared-canvas/proof.json",
  ],
  fields: { target: "" }, required: ["target"],
  inputs: [input("target", "Canvas share link or ID", "https://cursor.com/c/abc123")],
  note: "Opens a shared Canvas in the browser. Cursor forwards older dashboard share links to this viewer. Viewing a canvas requires access to the team that published it.",
  prepare: ({ target }, url) => {
    const id = readId(target, cursorCanvasId, url);
    if (id) return `${url}${encodeURIComponent(id)}`;
    const legacy = readLink(target?.trim() ?? "", url);
    if (legacy?.pathname.replace(/\/$/u, "") !== "/dashboard/shared-canvases") return null;
    const [legacyId, duplicate] = legacy.searchParams.getAll("shareId");
    return legacyId && duplicate === undefined && cursorCanvasId.test(legacyId)
      ? `${url}${encodeURIComponent(legacyId)}` : null;
  },
};
function googlePlayInstall(name: string, packageId: string, sources: string[]): ActionDefinition {
  return {
    id: "install", label: `Get ${name} on Google Play`,
    url: `https://play.google.com/store/apps/details?id=${packageId}`,
    behavior: "handoff", evidence: "verified", sources,
    fields: {}, required: [], inputs: [],
    note: `Opens ${name}'s Google Play listing. Installation uses the Play Store account and controls.`,
    prepare: (_fields, url) => url,
  };
}

function appStoreInstall(name: string, url: string, minimumOs: string, sources: string[]): ActionDefinition {
  return {
    id: "install", label: `Get ${name} on the App Store`, url,
    behavior: "handoff", evidence: "verified", sources: [...sources, url],
    fields: {}, required: [], inputs: [],
    note: `Opens the official ${name} listing for iPhone and iPad. Requires iOS or iPadOS ${minimumOs} or later.`,
    prepare: (_fields, url) => url,
  };
}

function desktopDownload(label: string, url: string, note: string, proof: string): ActionDefinition {
  return {
    id: "install", label, url,
    behavior: "launch", evidence: "verified",
    sources: [url, proof],
    fields: {}, required: [], inputs: [], note,
    prepare: (_fields, url) => url,
  };
}

const claudeAndroidInstall = googlePlayInstall("Claude", "com.anthropic.claude", [
  "https://support.claude.com/en/articles/9612887-install-claude-for-android",
  "https://github.com/lalalune/agent-deeplinks/actions/runs/45494428908/artifacts/14967049982",
]);
const claudeIosInstall = appStoreInstall("Claude", "https://apps.apple.com/us/app/claude-by-anthropic/id6473753684", "18", [
  "https://support.claude.com/en/articles/9266462-install-claude-for-ios",
]);
const claudeDuetHelp = "https://support.claude.com/en/articles/17631495-get-started-with-claude-duet";
const claudeDuetProof = "https://github.com/SlopDotCash/deeplinks.fun/blob/main/research/evidence/claude-duet-public/proof.json";
const claudeDuetWaitlist: ActionDefinition = {
  id: "waitlist", label: "Open the Claude Duet waitlist", url: "https://claude.com/product/claude-duet#waitlist",
  behavior: "launch", evidence: "verified", sources: [claudeDuetHelp, claudeDuetProof],
  fields: {}, required: [], inputs: [],
  note: "Opens Anthropic’s application form. Access depends on your plan, region, and invitation.",
  prepare: (_fields, url) => url,
};
const claudeDuetIosInstall = appStoreInstall("Claude Duet",
  "https://apps.apple.com/us/app/claude-duet-by-anthropic/id6803276000", "26", [claudeDuetHelp, claudeDuetProof]);
const claudeDuetAndroidInstall = googlePlayInstall("Claude Duet", "com.anthropic.aibo", [claudeDuetHelp, claudeDuetProof]);
const chatgptMobileInstallDocs = "https://help.openai.com/en/articles/20001723-using-the-new-experience-in-the-chatgpt-mobile-app#install-the-app-and-sign-in";
const chatgptIosInstall = appStoreInstall("ChatGPT", "https://apps.apple.com/us/app/chatgpt/id6448311069", "18", [
  chatgptMobileInstallDocs,
]);
const chatgptAndroidInstall = googlePlayInstall("ChatGPT", "com.openai.chatgpt", [
  chatgptMobileInstallDocs, "https://play.google.com/store/apps/details?id=com.openai.chatgpt",
]);
const grokAndroidInstall = googlePlayInstall("Grok", "ai.x.grok", [
  "https://grok.com/download",
  "https://play.google.com/store/apps/details?id=ai.x.grok",
]);
const grokBotAndroidInstall = googlePlayInstall("Grok Bot", "ai.x.grok.bot", [
  "https://docs.grok.com/grok-bot/mobile#requirements",
  "https://play.google.com/store/apps/details?id=ai.x.grok.bot",
]);
const grokBotIosInstall = appStoreInstall("Grok Bot", "https://apps.apple.com/us/app/grok-bot/id6794501026", "18", [
  "https://docs.grok.com/grok-bot/mobile#requirements",
]);
const grokBuildIosInstall = appStoreInstall("Grok Build", "https://apps.apple.com/us/app/grok-build/id6767085653", "26", [
  "https://docs.grok.com/build/agents-window/cloud-agent/mobile", mobileStoreProof,
]);
const grokIosInstall = appStoreInstall("Grok", "https://apps.apple.com/us/app/grok/id6670324846", "17.4", [
  "https://docs.grok.com/grok/overview", mobileStoreProof,
]);
const museDownload = "https://ai.meta.com/muse/download/";
const desktopDownloadProof = "https://github.com/SlopDotCash/deeplinks.fun/blob/main/research/evidence/desktop-download-destinations/proof.json";
const museDesktopDownload = desktopDownload("Download Muse for desktop", museDownload,
  "Opens Meta’s download page, which provides the Muse app for macOS.", desktopDownloadProof);
const museIosInstall = appStoreInstall("Muse from Meta", "https://apps.apple.com/us/app/muse-from-meta/id6760173601", "18", [
  museDownload, mobileStoreProof,
]);
const museAndroidInstall = googlePlayInstall("Muse from Meta", "com.facebook.aura", [
  museDownload, "https://play.google.com/store/apps/details?id=com.facebook.aura", mobileStoreProof,
]);
const kimiDownload = "https://www.kimi.com/en/products/download";
const kimiDesktopDownload = desktopDownload("Download Kimi for desktop", "https://www.kimi.com/en/products/kimi-work#download",
  "Opens Kimi’s desktop downloads for Apple Silicon, Intel Mac, and Windows.", desktopDownloadProof);
const kimiCodeDesktopDownload = desktopDownload("Download Kimi Code for desktop",
  "https://www.kimi.com/code/docs/en/kimi-code-desktop/help.html#which-installer-should-i-download",
  "Opens Moonshot AI’s Kimi Code Desktop installers for macOS, Windows, and x86_64 Linux.",
  "https://github.com/SlopDotCash/deeplinks.fun/blob/main/research/evidence/kimi-code-desktop-download/proof.json");
const kimiIosInstall = appStoreInstall("Kimi", "https://apps.apple.com/us/app/kimi-your-personal-ai-agent/id6474233312", "15", [
  kimiDownload, mobileStoreProof,
]);
const kimiAndroidInstall = googlePlayInstall("Kimi", "com.moonshot.kimichat", [
  kimiDownload, "https://play.google.com/store/apps/details?id=com.moonshot.kimichat", mobileStoreProof,
]);
const zcodeDesktopDownload = desktopDownload("Download ZCode for desktop", "https://zcode.z.ai/en/docs/install#download",
  "Opens Z.ai’s installer choices for macOS, Windows, and Linux.", desktopDownloadProof);
const desktopInstallProof = "https://github.com/SlopDotCash/deeplinks.fun/blob/main/research/evidence/official-desktop-install-actions/proof.json";
const chatgptDesktopDownload = desktopDownload("Download ChatGPT for desktop", "https://chatgpt.com/download/",
  "Opens OpenAI’s download page for the desktop app that includes ChatGPT and Codex.", desktopInstallProof);
const claudeDesktopDownload = desktopDownload("Download Claude for desktop", "https://claude.com/download",
  "Opens Anthropic’s download page for Claude Desktop, which includes Claude Code.", desktopInstallProof);
const grokBuildDesktopDownload = desktopDownload("Download Grok Build for desktop", "https://cursor.com/download#downloads",
  "Opens the Cursor installer list for Grok Build on macOS, Windows, and Linux.", desktopInstallProof);
const grokBotDesktopDownload = desktopDownload("Download Grok Bot for desktop", "https://grok.com/bot/download",
  "Opens the official Grok Bot download page for macOS, Windows, and Linux.", desktopInstallProof);
const t3DesktopDownload = desktopDownload("Download T3 Code for desktop", t3Download,
  "Opens T3 Code’s stable and nightly downloads for macOS, Windows, and Linux.", desktopInstallProof);
const openCodeDesktopDownload = desktopDownload("Download OpenCode for desktop", "https://opencode.ai/desktop#download",
  "Opens OpenCode’s installer choices for macOS, Windows, and Linux.", desktopInstallProof);
const openClawDesktopSetup = desktopDownload("Set up OpenClaw for desktop", "https://docs.openclaw.ai/platforms",
  "Opens OpenClaw’s platform guide with desktop setup for macOS, Windows, and Linux.", desktopInstallProof);
const openCodeAndroidInstall = googlePlayInstall("OpenCode", "ai.opencode.mobilecode", [
  openCodeMobilePage, "https://play.google.com/store/apps/details?id=ai.opencode.mobilecode",
  "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/opencode-android-0825/distribution-proof.json",
]);
const openClawAndroidInstall = googlePlayInstall("OpenClaw", "ai.openclaw.app", [
  "https://docs.openclaw.ai/platforms/android",
  "https://play.google.com/store/apps/details?id=ai.openclaw.app",
  openClawMobileStoreProof,
]);
const grokSharedChat = "https://grok.com/share/";
function grokImaginePost(
  route: Pick<ActionDefinition, "evidence" | "sources" | "note">,
  browserSuffix = "",
): ActionDefinition {
  return {
    ...route, id: "imagine-post", label: "Open shared Grok Imagine post", url: "https://grok.com/imagine/post/",
    behavior: "launch", fields: { target: "" }, required: ["target"],
    inputs: [input("target", "Grok Imagine post link or ID", "https://grok.com/imagine/post/…")],
    prepare: ({ target }, url) => {
      const id = readId(target, uuidShareFormat.id, url);
      return id ? `${url}${id}${browserSuffix}` : null;
    },
  };
}

const grokImaginePostWeb = grokImaginePost({
  evidence: "verified",
  sources: [
    "https://x.ai/grok",
    "https://grok.com/.well-known/apple-app-site-association",
    "https://grok.com/.well-known/assetlinks.json",
    "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/grok-imagine-post/proof.json",
  ],
  note: "Opens the original public Imagine post. Grok may ask mobile browser visitors whether to open its app.",
}, "?stay_in_browser=true");

const grokImaginePostIos = grokImaginePost({
  evidence: "source",
  sources: [
    "https://grok.com/.well-known/apple-app-site-association",
    "https://github.com/lalalune/agent-deeplinks/actions/runs/46325912223/artifacts/15335713006",
  ],
  note: "The clean post URL matches Grok’s production Universal Link. Opening the post in the installed app still needs a device check.",
});

const grokImaginePostAndroid = grokImaginePost({
  evidence: "source",
  sources: [
    "https://grok.com/.well-known/assetlinks.json",
    "https://github.com/lalalune/agent-deeplinks/actions/runs/46325912223/artifacts/15336131333",
  ],
  note: "Android 15 opened signed Grok with this post URL and reached Google Play license verification. In-app post viewing still needs a licensed install.",
});

const grokExploreSections = [
  { value: "", label: "Suggested" },
  { value: "imagine", label: "Image & Video" },
  { value: "apps", label: "Apps" },
  { value: "docs", label: "Docs" },
  { value: "slides", label: "Slides" },
  { value: "sheets", label: "Sheets" },
  { value: "pdf", label: "PDF" },
  { value: "bots", label: "Bots" },
  { value: "plugins", label: "Plugins" },
];

const grokExplore: ActionDefinition = {
  id: "explore", label: "Open Grok Explore", url: "https://grok.com/explore",
  behavior: "launch", evidence: "verified",
  sources: [
    "https://grok.com/explore",
    "https://grok.com/.well-known/apple-app-site-association",
    "https://grok.com/.well-known/assetlinks.json",
    "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/grok-explore/proof.json",
  ],
  fields: { target: "" }, required: [],
  inputs: [{ field: "target", label: "Explore category", choices: grokExploreSections }],
  note: "Opens the public Grok Explore gallery. The browser flag requires support for Android dynamic link rules when Grok is installed.",
  prepare: ({ target = "" }, url) => grokExploreSections.some(({ value }) => value === target)
    ? `${url}${target ? `/${target}` : ""}?stay_in_browser=true` : null,
};

const grokPublishedApp: ActionDefinition = {
  id: "published-app", label: "Open published Grok app", url: "https://grok.me/",
  behavior: "launch", evidence: "verified",
  sources: [
    "https://x.ai/news/grok-build-for-everyone#publish-to-a-link-share-it-anywhere",
    "https://tiny-city.grok.me/",
    "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/grok-published-app/proof.json",
  ],
  fields: { target: "" }, required: ["target"],
  inputs: [input("target", "Published Grok app link", "https://tiny-city.grok.me/")],
  note: "Opens the published app in a browser. Access depends on the publisher's sharing settings.",
  prepare: (fields, url) => {
    const href = prepareHostedPage(fields, url);
    return href === "https://www.grok.me/" ? null : href;
  },
};

const zcodeLocalWeb: ActionDefinition = {
  id: "local-web", label: "Open local Web workspace", url: "http://127.0.0.1:3030/",
  behavior: "launch", evidence: "verified",
  sources: [
    "https://github.com/zai-org/ZCode/blob/v4.0.0/README.en.md#zcode-cli-distribution",
    "https://github.com/zai-org/ZCode/blob/v4.0.0/scripts/zcode-distribution/runner.mjs",
    "https://github.com/lalalune/agent-deeplinks/tree/main/research/evidence/zcode-local-web",
  ],
  fields: { target: "" }, required: ["target"],
  inputs: [input("target", "Local ZCode Web URL", "http://127.0.0.1:3030/")],
  note: "Run zcode --web and use the loopback URL printed in its terminal. The exact link opened the ZCode 4.0.0 sign-in screen on Ubuntu and macOS.",
  prepare: ({ target }) => {
    if (!target || unsafeCharacters.test(target)) return null;
    const value = target.trim();
    if (!/^http:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):[1-9]\d{0,4}\/?$/i.test(value)) return null;
    return parseUrl(value)?.href ?? null;
  },
};

const zcodeShareCode = /^(?!(?:\.{1,2}|manage|callback)$)[A-Za-z0-9._~-]{1,512}$/u;
const zcodeShare = "https://zcode.z.ai/share/";
const zcodeChineseShare = "https://zcode.z.ai/cn/share/";
const zcodeManageShares: ActionDefinition = {
  id: "manage-shares", label: "Manage ZCode shares", url: zcodeShare + "manage",
  behavior: "launch", evidence: "verified",
  sources: [
    "https://github.com/zai-org/ZCode/blob/a4b4445141eb7d3b3e99eada9292775383bfc44e/docs/conversation-share-v1.md#L555-L571",
    "https://github.com/zai-org/ZCode/blob/a4b4445141eb7d3b3e99eada9292775383bfc44e/packages/web-share/src/main.tsx#L111-L127",
    "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/zcode-manage-shares/browser.json",
  ],
  fields: { target: "" }, required: [],
  inputs: [{
    field: "target", label: "Page language",
    choices: [{ label: "English", value: "en-US" }, { label: "简体中文", value: "zh-CN" }],
  }],
  note: "Opens My shares. Sign in with the account you used to create the shares.",
  prepare: ({ target = "en-US" }, url) =>
    target === "" || target === "en-US" ? url : target === "zh-CN" ? zcodeChineseShare + "manage" : null,
};
const zcodeSharedChat: ActionDefinition = {
  id: "shared-chat", label: "Open shared conversation", url: zcodeShare,
  behavior: "launch", evidence: "verified",
  sources: [
    "https://zcode.z.ai/en/docs/agents#sharing-a-conversation",
    "https://github.com/zai-org/ZCode/blob/a4b4445141eb7d3b3e99eada9292775383bfc44e/packages/web/src/share/conversationShareRoute.ts",
    "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/zcode-browser-share/live-public-proof.json",
    "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/zcode-browser-share/proof.json",
  ],
  fields: { target: "" }, required: ["target"],
  inputs: [input("target", "Conversation share link or code", `${zcodeShare}example-share-code`)],
  note: "Opens the shared snapshot in the browser. Use an active share you can access.",
  prepare: ({ target }, url) => {
    const link = target && parseUrl(target.trim());
    const base = link && link.pathname.startsWith("/cn/share/") ? zcodeChineseShare : url;
    const code = readId(target, zcodeShareCode, base);
    return code ? base + code : null;
  },
};

const zcodeRemoteComputer: ActionDefinition = {
  id: "remote-computer", label: "Open Remote Control computer", url: "https://zcode.z.ai/remote/v4",
  behavior: "launch", evidence: "verified",
  sources: [
    "https://zcode.z.ai/en/docs/remote-control",
    "https://github.com/zai-org/ZCode/blob/a4b4445141eb7d3b3e99eada9292775383bfc44e/packages/shared/src/web-remote-control.ts#L169-L207",
    "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/zcode-remote-computer/browser.json",
  ],
  fields: { target: "" }, required: ["target"],
  inputs: [input("target", "Copied ZCode Remote Control link", "https://zcode.z.ai/remote/v4?sid=…&app_version=4.0.0")],
  note: "The viewer keeps the computer in the sign-in callback. Connect with the same account and region as the online ZCode desktop.",
  prepare: ({ target }, url) => {
    if (!target || unsafeCharacters.test(target)) return null;
    const value = target.trim();
    const link = readLink(value, url);
    if (!link || !/^https:\/\/zcode\.z\.ai\/remote\/v4\/?\?[^#]+$/u.test(value)) return null;
    try {
      decodeURIComponent(link.search);
    } catch {
      return null;
    }

    const seen = new Set<string>();
    for (const [key, field] of link.searchParams) {
      if (!["sid", "mid", "name", "app_version"].includes(key) || seen.has(key) ||
        !field.trim() || unsafeCharacters.test(field)) return null;
      seen.add(key);
    }
    const sid = link.searchParams.get("sid");
    const mid = link.searchParams.get("mid");
    const version = link.searchParams.get("app_version");
    if (!sid || new TextEncoder().encode(sid).length > 128 || (mid?.length ?? 0) > 128 ||
      !version || !/^\d+\.\d+\.\d+(?:-[a-z0-9]+(?:[.-][a-z0-9]+)*)?$/iu.test(version)) return null;
    return link.href;
  },
};

const kimiCodeSavedSession: ActionDefinition = {
  id: "existing-chat", label: "Open a saved Kimi Code session", url: "kimi-code://sessions/",
  behavior: "launch", evidence: "documented", sources: [
    "https://github.com/MoonshotAI/kimi-code/releases/tag/kimi-code-desktop%401.6.0",
    "https://github.com/MoonshotAI/kimi-code/blob/kimi-code-desktop%401.6.0/apps/desktop/src/main/app/deep-link.ts",
  ],
  fields: { target: "" }, required: ["target"],
  inputs: [input("target", "Session ID or copied Kimi Code link", "kimi-code://sessions/session-id")],
  note: "Use Copy session link in Kimi Code Desktop 1.6.0 or later. The session must exist in the desktop app’s local store.",
  prepare: ({ target }, url) => {
    if (!target || unsafeCharacters.test(target)) return null;
    const value = target.trim();
    const id = value.toLowerCase().startsWith(url) ? value.slice(url.length) : value;
    return /^[A-Za-z0-9_-]{1,128}$/u.test(id) ? url + id : null;
  },
};

const kimiCodeRemoteComputer: ActionDefinition = {
  id: "remote-computer", label: "Open Remote Control device or session", url: "https://code-rc.kimi.ai/",
  behavior: "launch", evidence: "verified",
  sources: [
    "https://www.kimi.com/code/docs/en/kimi-code-cli/guides/remote-control.html",
    "https://github.com/MoonshotAI/kimi-code/blob/62402f173c5a838a1c1f8fa263b637a22486fa39/packages/remote-control/src/remote-control.ts#L185-L201",
    "https://github.com/MoonshotAI/kimi-code/blob/62402f173c5a838a1c1f8fa263b637a22486fa39/apps/kimi-code/src/tui/commands/web.ts#L88-L103",
    "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/kimi-code-remote-computer/sign-in.json",
  ],
  fields: { target: "" }, required: ["target"],
  inputs: [input("target", "Copied Kimi Code Remote Control link", "https://code-rc.kimi.ai/devices/…/")],
  note: "Preserves a device or session in the sign-in return URL. Use the same Kimi account and region as the host.",
  prepare: ({ target }) => {
    if (!target || unsafeCharacters.test(target)) return null;
    const value = target.trim();
    const link = parseUrl(value);
    if (!link || (link.origin !== "https://code-rc.kimi.ai" && link.origin !== "https://code-rc.kimi.com") ||
      link.href !== value || link.username || link.password || value.includes("#") ||
      !/^\/devices\/[a-zA-Z0-9_-]+(?:\/sessions\/[a-zA-Z0-9_-]+)?\/?$/u.test(link.pathname) ||
      (link.search && !/^\?[a-z_]+=[a-z0-9_]+(?:&[a-z_]+=[a-z0-9_]+)*$/u.test(link.search))) return null;
    const flags = new Set<string>();
    for (const [key, flag] of link.searchParams) {
      if (flags.has(key) || !(key === "rc" && flag === "1" ||
        key === "from" && (flag === "kimi_code_desktop" || flag === "kimi_code_cli"))) return null;
      flags.add(key);
    }
    return link.href;
  },
};

const kimiAgentOverview = "https://www.kimi.ai/help/getting-started/overview";
const kimiAgentSwarmDocs = "https://www.kimi.ai/help/agent/agent-swarm";
const kimiAgentModeProof = "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/kimi-web-agent-modes/proof.json";
const kimiPlusGalleryUrl = "https://www.kimi.com/kimiplus-square/";
const kimiPlusProof = "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/kimi-plus-browser/proof.json";
const kimiAndroidPublicLinkProof = "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/kimi-android-320-public-links/proof.json";
const kimiPlusId = /^[a-z0-9]{20}$/u;

const kimiPlusGallery: ActionDefinition = {
  id: "assistant-gallery", label: "Explore Kimi+", url: kimiPlusGalleryUrl,
  behavior: "launch", evidence: "verified", sources: [`${kimiPlusGalleryUrl}en`, `${kimiPlusGalleryUrl}zh`, kimiPlusProof],
  fields: { target: "" }, required: [],
  inputs: [{ field: "target", label: "Gallery language", choices: [
    { label: "English", value: "en" }, { label: "Simplified Chinese", value: "zh" },
  ] }],
  prepare: ({ target = "en" }, url) => target === "en" || target === "zh" ? `${url}${target}` : null,
};

const kimiPlusAssistant: ActionDefinition = {
  id: "assistant", label: "Open Kimi+ assistant", url: "https://www.kimi.com/kimiplus/",
  behavior: "launch", evidence: "verified", sources: [`${kimiPlusGalleryUrl}zh`, kimiPlusProof, kimiAndroidPublicLinkProof],
  fields: { target: "" }, required: ["target"],
  inputs: [input("target", "Kimi+ assistant ID or URL", "https://www.kimi.com/kimiplus/conphm0t7laghegf9jv0")],
  note: "Opens a public Kimi+ assistant with an empty browser composer.",
  prepare: ({ target }, url) => {
    const id = readId(target, kimiPlusId, url) ?? readId(target, kimiPlusId, "https://www.kimi.ai/kimiplus/") ??
      readId(target, kimiPlusId, "https://kimi.moonshot.cn/kimiplus/");
    return id ? `${url}${id}` : null;
  },
};

const kimiAgentMode: ActionDefinition = {
  id: "agent-mode", label: "Open Kimi General Agent", url: "https://www.kimi.ai/?agent=1",
  behavior: "launch", evidence: "verified", sources: [kimiAgentOverview, kimiAgentModeProof],
  fields: {}, required: [], inputs: [],
  note: "Opens the browser composer with K3 High selected for General Agent. The composer starts empty.",
  prepare: (_fields, url) => url,
};

const kimiAgentSwarm: ActionDefinition = {
  id: "agent-swarm", label: "Open Kimi Agent Swarm", url: "https://www.kimi.ai/?agent=1&swarm=1",
  behavior: "launch", evidence: "verified", sources: [kimiAgentOverview, kimiAgentSwarmDocs, kimiAgentModeProof],
  fields: {}, required: [], inputs: [],
  note: "Opens the empty browser composer with Swarm selected. Running a Swarm task requires an eligible Kimi plan.",
  prepare: (_fields, url) => url,
};

const kimiWebsiteBuilder: ActionDefinition = {
  id: "website-builder", label: "Open Kimi Build", url: "https://www.kimi.ai/build",
  behavior: "launch", evidence: "verified",
  sources: ["https://www.kimi.ai/help/websites/websites-overview",
    "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/kimi-website-builder/proof.json"],
  fields: {}, required: [], inputs: [],
  note: "Opens Kimi Build with an empty composer, the project type picker, and templates. Creating a project requires a Kimi account.",
  prepare: (_fields, url) => url,
};

const kimiPublishedSite: ActionDefinition = {
  id: "published-app", label: "Open published Kimi site", url: "https://ok.kimi.link/",
  behavior: "launch", evidence: "verified",
  sources: [
    "https://www.kimi.ai/help/websites/websites-overview",
    "https://www.kimi.ai/resources/saas-website-examples",
    "https://www.kimi.ai/academy/3d-tutorial",
    "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/kimi-published-sites/proof.json",
  ],
  fields: { target: "" }, required: ["target"],
  inputs: [input("target", "Published Kimi site URL", "https://afmckjglo24bk.ok.kimi.link/")],
  note: "Opens the hosted project in a browser. Use the site address copied from Kimi Build’s Share menu. Access follows the publisher’s settings.",
  prepare: prepareHostedPage,
};

const kimiWebToolsProof = "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/kimi-web-tools/proof.json";
const kimiWebToolActions = ([
  {
    id: "slides", label: "Open Kimi Slides", url: "https://www.kimi.ai/slides",
    sources: ["https://www.kimi.ai/academy/slides-intro"],
    note: "Opens the empty Slides composer and its presentation template controls.",
  },
  {
    id: "docs", label: "Open Kimi Docs", url: "https://www.kimi.ai/docs",
    sources: ["https://www.kimi.ai/features/docs", "https://www.kimi.ai/help/docs-and-sheets/docs-and-sheets-overview"],
    note: "Opens the Docs composer for document tasks.",
  },
  {
    id: "sheets", label: "Open Kimi Sheets", url: "https://www.kimi.ai/sheets",
    sources: ["https://www.kimi.ai/features/sheets"],
    note: "Opens the Sheets composer for spreadsheet tasks.",
  },
  {
    id: "design", label: "Open Kimi Design", url: "https://www.kimi.ai/design",
    sources: ["https://www.kimi.ai/features/design"],
    note: "Opens the Design workspace with an empty idea field and Graphic, UI, and Slides modes.",
  },
  {
    id: "deep-research", label: "Open Kimi Deep Research", url: "https://www.kimi.ai/deep-research",
    sources: ["https://www.kimi.ai/features/deep-research"],
    note: "Opens an empty composer with Deep Research selected.",
  },
  {
    id: "3d-make", label: "Open Kimi 3D Make", url: "https://www.kimi.ai/en/make3d",
    sources: ["https://www.kimi.ai/help/3d-make/3d-make-overview"],
    note: "Opens the 3D Make composer and its creation type selector.",
  },
] satisfies Pick<ActionDefinition, "id" | "label" | "url" | "sources" | "note">[]).map<ActionDefinition>((action) => ({
  ...action,
  sources: [...action.sources, kimiWebToolsProof],
  behavior: "launch", evidence: "verified",
  fields: {}, required: [], inputs: [],
  prepare: (_fields, url) => url,
}));

const kimiCatalogActions = ([
  { id: "marketplace", label: "Open Kimi Plugins", url: "https://www.kimi.ai/plugins",
    source: "https://www.kimi.ai/features/plugins" },
  { id: "skills", label: "Open Kimi Skill Store", url: "https://www.kimi.ai/skills",
    source: "https://www.kimi.ai/features/skills" },
] satisfies (Pick<ActionDefinition, "id" | "label" | "url"> & { source: string })[]).map<ActionDefinition>(({ source, ...action }) => ({
  ...action,
  sources: [source, "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/kimi-catalogs/proof.json"],
  behavior: "launch", evidence: "verified",
  fields: {}, required: [], inputs: [],
  note: "Opens the catalog in a browser. Kimi asks signed-out visitors to sign in.",
  prepare: (_fields, url) => url,
}));

const kimiShareId = /^(?:[a-z0-9]{20}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/iu;
const kimiShareLocales: Readonly<Record<string, readonly string[]>> = {
  "https://www.kimi.ai": ["ar", "zh-hans", "zh-hant", "en", "fr", "de", "id", "it", "ja", "ko", "pt-br", "ru", "es-419", "th", "tr", "vi"],
  "https://www.kimi.com": ["zh", "en"],
};
const kimiSharedChat: ActionDefinition = {
  id: "shared-chat", label: "Open shared conversation", url: "https://www.kimi.ai/share/",
  behavior: "launch", evidence: "verified",
  sources: [
    "https://www.kimi.com/share/d1qvs6d96bk3t9j9ble0",
    "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/kimi-public-share/proof.json",
    "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/kimi-android-stock-share/proof.json",
    kimiAndroidPublicLinkProof,
    "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/kimi-android-320-public-links/open-app-banner.json",
  ],
  fields: { target: "" }, required: ["target"],
  inputs: [input("target", "Conversation share link or ID", "https://www.kimi.com/share/d1qvs6d96bk3t9j9ble0")],
  note: "Opens a public Kimi share in the browser and preserves the copied website and language. On Android, the share page’s Open App button can launch installed Kimi.",
  prepare: ({ target }, url) => {
    if (!target || unsafeCharacters.test(target)) return null;
    const original = parseUrl(target.trim());
    if (!original) {
      const id = readId(target, kimiShareId);
      return id ? url + id : null;
    }
    const locales = kimiShareLocales[original.origin];
    if (!locales) return null;
    const locale = original.pathname.split("/")[2];
    const prefix = locale && locales.includes(locale) ? `${locale}/` : "";
    const base = `${original.origin}/share/${prefix}`;
    const id = readId(target, kimiShareId, base);
    return id ? base + id : null;
  },
};

function openCodePairing(route: Pick<ActionDefinition, "url" | "label" | "behavior" | "evidence" | "sources" | "note">): ActionDefinition {
  const android = route.url === "opencode://pair";
  return {
    ...route,
    id: "server-pair", fields: { target: "" }, required: ["target"],
    inputs: [input("target", android ? "OpenCode CLI or Copy/Share pairing URL" : "OpenCode pairing URL",
      "https://code.example.com/auth/connect/example_code")],
    prepare: ({ target }, url) => {
      if (!target || unsafeCharacters.test(target)) return null;
      const value = target.trim();
      const nativeQuery = android && openCodeNativePairingUrl.exec(value)?.[1];
      if (nativeQuery) return normalizeOpenCodeNativePairing(url, nativeQuery);
      const [, address, code] = openCodePairingUrl.exec(value) ?? [];
      const server = address && parseUrl(address);
      if (!code || !server || !["https:", "http:"].includes(server.protocol) || server.port === "0") return null;
      return url.startsWith("https:") ? `${server.origin}/auth/connect/${code}`
        : `${url}?code=${code}&url=${encodeURIComponent(server.origin)}`;
    },
  };
}

function normalizeOpenCodeNativePairing(url: string, query: string): string | null {
  let code: string | undefined;
  let name: string | undefined;
  const origins: string[] = [];
  try {
    for (const item of query.split("&")) {
      const separator = item.indexOf("=");
      if (separator < 1) return null;
      const key = decodeURIComponent(item.slice(0, separator)).toLowerCase();
      // The native query parser preserves literal plus signs.
      const value = decodeURIComponent(item.slice(separator + 1));
      if (unsafeCharacters.test(value)) return null;
      switch (key) {
        case "code":
          if (code !== undefined || !openCodePairingCode.test(value)) return null;
          code = value;
          break;
        case "url": {
          if (!openCodePairingOrigin.test(value)) return null;
          const server = parseUrl(value);
          if (!server || server.port === "0") return null;
          origins.push(value);
          break;
        }
        case "name":
          if (name !== undefined) return null;
          name = value.trim();
          break;
        default:
          return null;
      }
    }
  } catch {
    return null;
  }
  if (!code || origins.length === 0) return null;
  const endpoints = origins.map((origin) => `url=${encodeURIComponent(origin)}`);
  const queryItems = [`code=${code}`, ...endpoints, ...(name ? [`name=${encodeURIComponent(name)}`] : [])];
  return `${url}?${queryItems.join("&")}`;
}

function isT3PairingToken(token: string | undefined | null): token is string {
  return Boolean(token && !/\s|\ufffd/u.test(token) && !unsafeCharacters.test(token));
}

function readT3PairingUrl(target: string | undefined): URL | null {
  if (!target || unsafeCharacters.test(target)) return null;
  let value = target.trim();
  const appLink = readLink(value, t3PairingAppUrl);
  if (appLink) {
    const entries = [...appLink.searchParams];
    if (appLink.hash || !["", "/"].includes(appLink.pathname) || entries.length !== 1 || entries[0]?.[0] !== "pairingUrl") return null;
    value = entries[0][1];
  }
  if (!t3PairingUrl.test(value) || unsafeCharacters.test(value) || /%(?![0-9a-f]{2})/iu.test(value)) return null;
  const link = parseUrl(value);
  if (!link || !link.hostname || link.port === "0" || link.pathname !== "/pair") return null;
  const token = new URLSearchParams(link.hash ? link.hash.slice(1) : link.search).get("token");
  if (!isT3PairingToken(token)) return null;
  link.search = "";
  link.hash = new URLSearchParams({ token }).toString();
  return link;
}

function t3Pairing(platform: "web" | "desktop"): ActionDefinition {
  const desktop = platform === "desktop";
  return {
    id: "server-pair", label: desktop ? "Review T3 Code pairing" : "Pair T3 Code in the browser",
    url: desktop ? t3PairingAppUrl : "https://t3.example.com/pair", behavior: desktop ? "confirm" : "launch",
    evidence: "verified", sources: [t3PairingDocs, desktop ? t3PairingReview : t3PairingBrowser, t3PairingProof],
    fields: { target: "" }, required: ["target"],
    inputs: [input("target", "T3 Code CLI pairing URL or app link", "https://t3.example.com/pair#token=…")],
    note: desktop ? "Opens a confirmation for the backend address before using the one-time token."
      : "Opening the direct backend link in a signed-out browser uses the one-time token to sign in.",
    prepare: ({ target }) => {
      const link = readT3PairingUrl(target);
      if (!link) return null;
      return desktop ? `${t3PairingAppUrl}?${new URLSearchParams({ pairingUrl: link.href })}` : link.href;
    },
  };
}

const t3HostedPairing: ActionDefinition = {
  id: "hosted-server-pair", label: "Review T3 Code pairing in the hosted app", url: t3HostedPairingUrl,
  behavior: "confirm", evidence: "verified", sources: [t3PairingDocs, t3HostedPairingSource, t3HostedPairingReview, t3HostedPairingProof],
  fields: { target: "" }, required: ["target"],
  inputs: [input("target", "T3 Code pairing URL or app link", "https://t3.example.com/pair#token=…")],
  note: "T3 Code shows the HTTPS backend address and waits for Add backend before submitting the one-time token.",
  prepare: ({ target }, url) => {
    if (!target || unsafeCharacters.test(target) || /%(?![0-9a-f]{2})/iu.test(target)) return null;
    const value = target.trim();
    const review = new URL(url);
    const direct = readT3PairingUrl(value);
    if (direct) {
      if (direct.protocol !== "https:" || direct.origin === review.origin) return null;
      review.searchParams.set("host", direct.origin);
      review.hash = direct.hash;
      return review.href;
    }
    if (!value.startsWith(`${url}?`)) return null;
    const copied = readLink(value, url);
    if (!copied) return null;
    const { searchParams } = copied;
    const hash = new URLSearchParams(copied.hash.slice(1));
    const [host, ...otherHosts] = searchParams.getAll("host");
    const [label, ...otherLabels] = searchParams.getAll("label");
    const [token, ...otherTokens] = [...searchParams.getAll("token"), ...hash.getAll("token")];
    if (!host || !t3HostedBackend.test(host) || unsafeCharacters.test(host) ||
      otherHosts.length || otherLabels.length || otherTokens.length || !isT3PairingToken(token) ||
      [...searchParams.keys()].some(key => !["host", "label", "token"].includes(key)) ||
      [...hash.keys()].some(key => key !== "token") || (label && /\ufffd/u.test(label)) || (label && unsafeCharacters.test(label))) return null;
    const backend = parseUrl(host.startsWith("https://") ? host : `https://${host}`);
    if (!backend || !backend.hostname || backend.port === "0" || backend.origin === review.origin) return null;
    review.searchParams.set("host", backend.origin);
    if (label?.trim()) review.searchParams.set("label", label.trim());
    review.hash = new URLSearchParams({ token }).toString();
    return review.href;
  },
};

const t3AddEnvironment: ActionDefinition = {
  id: "add-environment", label: "Add environment", url: "t3code://settings/environment-new",
  behavior: "launch", evidence: "source", sources: [t3AddEnvironmentSource],
  note: "Opens the mobile Add Environment form. Enter the address and pairing code in T3 Code.",
  fields: {}, required: [], inputs: [],
  prepare: (_fields, url) => url,
};

const grokIosActions: readonly ActionDefinition[] = [
  {
    ...grokPlugin,
    evidence: "verified",
    sources: [...grokPlugin.sources, grokIosPluginCheck],
    note: "Safari opened installed Grok Bot from the public Slack plugin URL and reached native sign-in. Reviewing or authorizing a plugin needs an eligible account.",
  },
  grokTeamPlugin, grokTeamBot.mobile, grokBotTemplate.mobile,
];
const codexSettingsSections = [
  { value: "", label: "Main Settings" },
  { value: "browser-use", label: "Browser use" },
  { value: "computer-use/google-chrome", label: "Google Chrome" },
  { value: "connections", label: "Remote connections" },
  { value: "connections/computer", label: "Control this computer" },
  { value: "connections/devices", label: "Control other devices" },
  { value: "connections/ssh", label: "SSH connections" },
];

const codexNavigationChecks = [
  "https://github.com/lalalune/agent-deeplinks/actions/runs/45702734490/artifacts/15062798293",
  "https://github.com/lalalune/agent-deeplinks/actions/runs/45698311458/artifacts/15061049251",
];

const codexSettings: ActionDefinition = {
  id: "settings", label: "Open Settings", url: "codex://settings",
  behavior: "launch", evidence: "verified", sources: [
    `${desktopPlugins}#settings`, ...codexNavigationChecks,
    "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/codex-settings-sections/proof.json",
  ],
  note: "The signed Mac app showed General, Browser, Google Chrome, and SSH connection settings. In its signed-out profile the two device-control links stayed on Connections. The Linux preview opened General Settings.",
  fields: { target: "" }, required: [],
  inputs: [{ field: "target", label: "Settings section", choices: codexSettingsSections }],
  prepare: ({ target }, url) => !target ? url : codexSettingsSections.some(({ value }) => value === target) ? `${url}/${target}` : null,
};

const sshConfigAlias = /^(?!-)[\p{L}\p{N}_.:-]+$/u;
const codexAddSshHost: ActionDefinition = {
  id: "add-ssh-host", label: "Add SSH host", url: "codex://settings/connections/ssh/add",
  behavior: "configure", evidence: "verified", sources: [
    `${desktopPlugins}#settings`,
    "https://github.com/lalalune/agent-deeplinks/actions/runs/46088182694/job/140802629073",
  ],
  note: "Adds a named host with automatic connection disabled and opens SSH settings. Use an alias from your SSH config. The tested macOS build also added an unknown alias as a disconnected entry.",
  fields: { target: "name" }, required: ["target"],
  inputs: [input("target", "SSH host alias", "build-box")],
  prepare: ({ target }, url) => target && sshConfigAlias.test(target) ? url : null,
};

const codexSkills: ActionDefinition = {
  id: "skills", label: "Open Skills", url: "codex://skills",
  behavior: "launch", evidence: "verified", sources: [`${desktopPlugins}#skills`, ...codexNavigationChecks],
  note: "The signed Mac app selected Skills and displayed its catalog. In the Linux preview, the Plugins tab stayed selected.",
  fields: {}, required: [], inputs: [],
  prepare: (_fields, url) => url,
};

const codexAutomations: ActionDefinition = {
  id: "automations", label: "Open Scheduled", url: "codex://automations",
  behavior: "launch", evidence: "verified", sources: [`${desktopPlugins}#scheduled`, ...codexNavigationChecks],
  fields: {}, required: [], inputs: [],
  note: "The signed Mac and Linux apps opened the Scheduled list and showed the New task button. OpenAI documents a create form.",
  prepare: (_fields, url) => url,
};

const codexPetInstall: ActionDefinition = {
  id: "pet-install", label: "Review a desktop pet", url: "codex://pets/install",
  behavior: "confirm", evidence: "documented", sources: [`${desktopPlugins}#pets`],
  fields: { target: "name", imageUrl: "imageUrl", description: "description", spriteVersionNumber: "spriteVersionNumber" },
  required: ["target", "imageUrl"],
  inputs: [
    input("target", "Pet name", "Dewey"),
    input("imageUrl", "HTTPS sprite-sheet URL", "https://persistent.oaistatic.com/codex/pets/v1/dewey-spritesheet-v4.webp"),
    input("description", "Description (optional)"),
    { field: "spriteVersionNumber", label: "Sprite-sheet format", choices: [
      { value: "", label: "Default (version 1)" }, { value: "2", label: "Version 2" },
    ] },
  ],
  note: "Opens the install review when Pets is enabled in the desktop app. The sprite sheet must be available to the recipient over HTTPS.",
  prepare: ({ target, imageUrl, spriteVersionNumber }, url) => {
    if (!target || unsafeCharacters.test(target) || !imageUrl || /[\\\s]/u.test(imageUrl) ||
      unsafeCharacters.test(imageUrl) || !/^https:\/\/[^/]/iu.test(imageUrl)) return null;
    if (spriteVersionNumber !== undefined && !["1", "2"].includes(spriteVersionNumber)) return null;
    const image = parseUrl(imageUrl);
    return image?.protocol === "https:" && image.hostname && !image.username && !image.password ? url : null;
  },
};

const codexDesktopActions = [codexPlugin, codexLocalPlugin, codexInstall, codexPluginChat, codexSettings, codexAddSshHost, codexSkills,
  codexAutomations, codexPetInstall];
const claudeCowork: ActionDefinition = {
  id: "cowork", label: "Open Claude Cowork", url: "claude://cowork/new",
  behavior: "draft", evidence: "verified", sources: [
    claudeDesktopLinkDocs,
    "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/claude-cowork-native/proof.json",
    "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/claude-cowork-macos-signed-in/proof.json",
  ],
  note: "Signed-in Claude Desktop on macOS showed the exact unsent draft, both file attachments, and a folder group. Review the linked paths before sending.",
  fields: { prompt: "q", folders: "folder", files: "file" }, required: [], promptLimit: claudeCoworkPromptLimit,
  inputs: [input("prompt", "Draft prompt"), input("folders", "Absolute folders"), input("files", "Absolute files")],
  prepare: ({ prompt }, url) => (prompt?.length ?? 0) <= claudeCoworkPromptLimit ? url : null,
};

const cursorActions = {
  web: [cursorPlugin, cursorMcp("https://cursor.com/install-mcp", "handoff"), cursorCustomization("command", "web"), cursorCustomization("rule", "web"), cursorPullRequest("web"), cursorSharedChat, cursorSharedCanvas, grokBuildDesktopDownload],
  desktop: [cursorMcp("cursor://anysphere.cursor-deeplink/mcp/install", "confirm"), cursorCustomization("command", "desktop"), cursorCustomization("rule", "desktop"), grokBuildDesktopDownload],
  ios: [cursorPullRequest("ios"), cursorSharedChat, cursorSharedCanvas, grokBuildIosInstall],
  android: [cursorPullRequest("android"), cursorSharedChat, cursorSharedCanvas],
} satisfies Readonly<Partial<Record<Platform, readonly ActionDefinition[]>>>;

const actionCatalog: Partial<Record<AgentId, Partial<Record<Platform, readonly ActionDefinition[]>>>> = {
  chatgpt: {
    web: [chatgptApp(chatgptPlugins, false), chatgptPlugin, chatgptPluginInstall, chatgptPluginChat, customGpt, chatgptProject("web"), ...chatgptScheduledActions("web"),
      sharedChat({
        url: chatgptSharedChat, evidence: "verified", sources: [chatgptShareDocs, sharedChatBrowserChecks],
        note: "The public conversation rendered in desktop Chromium and iPhone WebKit. The web query excludes iOS handoff. Android may still open ChatGPT.",
      }, "?no_universal_links=1"), chatgptDesktopDownload],
    desktop: [chatgptDesktopApp, ...codexDesktopActions, chatgptDesktopDownload],
    ios: [{
      ...chatgptApp("chatgpt://plugins/", true),
      sources: [appSpec, "https://github.com/openai/mcp-extensions/issues/56"],
      note: "Opens the global app entrypoint in ChatGPT for iOS 1.2026.307 or newer. Leave marketplace blank for plugins published to ChatGPT.",
    }, chatgptProject("ios"), ...chatgptScheduledActions("ios"), sharedChat({
      url: chatgptSharedChat, evidence: "verified",
      sources: ["https://chatgpt.com/.well-known/apple-app-site-association", sharedChatAppleChecks,
        "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/openai-claude-physical-ios/proof.json"],
      note: "The exact public share opened its matching transcript in ChatGPT 1.2026.321 after a Safari tap on a physical iPhone.",
    }), chatgptIosInstall],
    android: [chatgptProject("android"), ...chatgptScheduledActions("android"), sharedChat({
      url: chatgptSharedChat, evidence: "source",
      sources: ["https://github.com/lalalune/agent-deeplinks/actions/runs/45686687701/artifacts/15056028598", chatgptShareDocs],
      note: "The signed Android app accepted the share link. The offline test reached the splash screen, and in-app conversation rendering still needs a connected run.",
    }), chatgptAndroidInstall],
  },
  codex: {
    web: [codexSharedChat, chatgptDesktopDownload], desktop: [...codexDesktopActions, chatgptDesktopDownload],
    ios: [codexSharedChat, chatgptIosInstall], android: [codexSharedChat, chatgptAndroidInstall],
  },
  grok: {
    web: [sharedChat({
      url: grokSharedChat, evidence: "verified", sources: [grokShareDocs, grokShareChecks, grokShareAndroidChecks, grokShareAndroid14Checks],
      note: "The public conversation rendered in signed-out desktop and iPhone browsers. With Grok installed, the browser flag kept the link in the tested Android 15 browser. The tested Android 14 build still opened Grok.",
    }, "?stay_in_browser=true", grokShareFormat), grokExplore, grokImaginePostWeb, grokPublishedApp],
    ios: [sharedChat({
      url: grokSharedChat, evidence: "source", sources: ["https://grok.com/.well-known/apple-app-site-association", "https://github.com/lalalune/agent-deeplinks/actions/runs/45693328012/artifacts/15057684811"],
      note: "The clean share link matches Grok’s production Universal Link. In-app conversation rendering still needs a device check.",
    }, "", grokShareFormat), grokExplore, grokImaginePostIos, grokPublishedApp, grokIosInstall],
    android: [sharedChat({
      url: grokSharedChat, evidence: "source", sources: ["https://grok.com/.well-known/assetlinks.json", grokShareAndroidChecks, grokShareAndroid14Checks],
      note: "Stock Android 14 and 15 opened the signed Grok app with the clean share link. Both checks reached Google Play license verification. Opening the conversation requires a licensed install.",
    }, "", grokShareFormat), grokExplore, grokImaginePostAndroid, grokPublishedApp, grokAndroidInstall],
  },
  "grok-bot": {
    web: [grokPlugin, grokTeamBot.web, grokBotTemplate.web, grokBotMarketplace, grokBotPage, grokBotTeamSkill, grokBotDesktopDownload],
    desktop: [grokPlugin, grokTeamPlugin, grokTeamBot.desktop, grokBotTemplate.desktop, grokBotSettings, grokBotTeamSkill, grokBotDesktopDownload],
    ios: [...grokIosActions, grokBotMarketplace, grokBotPage, grokBotTeamSkill, grokBotIosInstall],
    android: [
      {
        ...grokPlugin, sources: [...grokPlugin.sources, grokAndroidPluginCheck],
        note: "The signed Android app received the public Slack plugin link through its App Link. The test reached Google Play license verification. The browser is available as a fallback.",
      },
      {
        ...grokTeamPlugin, sources: [...grokTeamPlugin.sources, grokAndroidPluginCheck],
        note: "The signed Android app received the custom URI and reached Google Play license verification. Team plugin review requires sign-in and access.",
      },
      grokTeamBot.mobile, grokBotTemplate.mobile, grokBotMarketplace, grokBotPage, grokBotTeamSkill, grokBotAndroidInstall,
    ],
  },
  cursor: cursorActions,
  "grok-build": cursorActions,
  "meta-muse": { web: [museDesktopDownload], desktop: [museDesktopDownload], ios: [museIosInstall], android: [museAndroidInstall] },
  antigravity: {
    web: [antigravityWebMarketplace, antigravityWebPlugin, antigravityRemoteSession, antigravityDesktopInstall],
    desktop: [antigravityMarketplace, antigravityPlugin, antigravitySkill, antigravityIdeOpen, antigravityDesktopInstall],
    ios: [antigravityWebMarketplace, antigravityWebPlugin, antigravityRemoteSession],
    android: [antigravityWebMarketplace, antigravityWebPlugin, antigravityRemoteSession],
  },
  hermes: { web: [hermesDesktopDownload], desktop: [hermesSkill, hermesCatalogPlugin, hermesMcp, hermesDesktopDownload] },
  openclaw: {
    web: [openClawSharedChat, openClawSessionPreview, openClawDesktopSetup],
    ios: [openClawSharedChat, openClawSessionPreview, {
      id: "install", label: "Get OpenClaw on the App Store", url: openClawIosStore,
      behavior: "handoff", evidence: "verified",
      sources: ["https://docs.openclaw.ai/platforms/ios", openClawIosStore, openClawMobileStoreProof],
      fields: {}, required: [], inputs: [],
      note: "Opens the official App Store listing. OpenClaw requires iOS or iPadOS 26.2 or later and a reachable Gateway.",
      prepare: (_fields, url) => url,
    }],
    android: [openClawSharedChat, openClawSessionPreview, openClawAndroidInstall],
    desktop: [openClawCatalogInstall("plugin"), openClawCatalogInstall("skill"), openClawCatalogInstall("template"), openClawDesktopSetup],
  },
  "t3-code": {
    web: [t3PullRequest("web"), t3Pairing("web"), t3HostedPairing, t3DesktopDownload],
    desktop: [t3PullRequest("desktop"), t3Pairing("desktop"), t3DesktopDownload],
    ios: [t3PullRequest("ios"), t3AddEnvironment, {
      id: "install", label: "Get T3 Code on the App Store", url: t3IosStore,
      behavior: "handoff", evidence: "verified", sources: [t3Download, t3IosStore],
      fields: {}, required: [], inputs: [],
      prepare: (_fields, url) => url,
    }],
    android: [t3PullRequest("android"), {
      ...t3AddEnvironment,
      evidence: "verified",
      sources: [...t3AddEnvironment.sources,
        "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/t3-mobile-add-environment/proof.json",
        "https://github.com/SlopDotCash/deeplinks.fun/blob/main/research/evidence/t3-android-846-add-environment/proof.json"],
      note: "Stock Android opened the blank Add environment form in Play-signed T3 Code 2.5.0, from both a cold and running app. Enter the address and pairing code in T3 Code.",
    }, googlePlayInstall("T3 Code", "com.t3tools.t3code", [t3Download, "https://play.google.com/store/apps/details?id=com.t3tools.t3code"])],
  },
  opencode: {
    desktop: [openCodeOpenProject, openCodeDesktopSession, openCodeDesktopDownload],
    web: [openCodePairing({
      url: "https://code.example.com/auth/connect/", label: "Sign in to a server", behavior: "launch", evidence: "verified",
      sources: [openCodePairDocs, "https://opencode.ai/docs/cli/web/"],
      note: "Opening this link signs the browser in and uses the one-time code.",
    }), openCodeDesktopDownload],
    ios: [openCodePairing({
      url: "opencode-ios://pair", label: "Pair with a server", behavior: "launch", evidence: "source",
      sources: [openCodePairSource, openCodeMobilePage, openCodePairDocs],
      note: "Install OpenCode from the App Store and use a one-time pairing link from your OpenCode server.",
    }), {
      id: "install", label: "Get OpenCode on the App Store", url: openCodeIosStore,
      behavior: "handoff", evidence: "verified", sources: [openCodeMobilePage, openCodeIosStore],
      fields: {}, required: [], inputs: [],
      note: "Opens the official App Store listing. OpenCode Mobile requires iOS or iPadOS 26 or later and a reachable OpenCode server.",
      prepare: (_fields, url) => url,
    }],
    android: [openCodePairing({
      url: "opencode://pair", label: "Pair with a server", behavior: "confirm", evidence: "verified",
      sources: [openCodePairSource, openCodePairDocs,
        "https://github.com/anomalyco/opencode-android/blob/v0.8.13/feature/session/src/main/kotlin/ai/opencode/feature/session/SessionFeatureBrowser.kt#L351-L365",
        "https://github.com/lalalune/agent-deeplinks/actions/runs/46086116070/artifacts/15239077786",
        "https://github.com/lalalune/agent-deeplinks/actions/runs/45679936147/artifacts/15054890187",
        "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/opencode-android-070-play/proof.json"],
      note: "Opens native pairing review from a CLI link or a link copied or shared from OpenCode. Pairing codes are single-use.",
    }), openCodeAndroidInstall],
  },
  claude: {
    web: [claudeArtifact("claude", "web"), ...claudeScheduledActions("web"), claudePluginDetails, claudeConnector, claudePlugin,
      claudeSavedDestination("chat", "web"), claudeSavedDestination("project", "web"), claudeSavedDestination("cowork", "web"),
      sharedChat({
        url: claudeSharedChat, evidence: "verified", sources: [claudeShareDocs, sharedChatBrowserChecks],
        note: "The public snapshot rendered in iPhone WebKit. Desktop Chromium reached a security verification page. The web fragment excludes iOS handoff.",
      }, "#no_universal_links"), claudeDesktopDownload],
    desktop: [claudePlugin, claudeCowork, claudeSavedDestination("chat", "desktop"), claudeSavedDestination("project", "desktop"), claudeDesktopDownload],
    ios: [claudeArtifact("claude", "ios"), ...claudeScheduledActions("ios"), claudeSavedDestination("chat", "ios"), claudeSavedDestination("project", "ios"), claudeSavedDestination("cowork", "ios"), sharedChat({
      url: claudeSharedChat, evidence: "verified",
      sources: [claudeAppleAssociation, sharedChatAppleChecks, publicIosClaudeCodexProof],
      note: "Safari on iPhone opened the public shared conversation in installed Claude. The creator controls who can view each snapshot.",
    }), claudeIosInstall],
    android: [claudeArtifact("claude", "android"), ...claudeScheduledActions("android"), claudeAndroidInstall, claudeSavedDestination("chat", "android"), claudeSavedDestination("project", "android"),
      claudeSavedDestination("cowork", "android"), sharedChat({
      url: claudeSharedChat, evidence: "source",
      sources: [claudeShareDocs, "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/claude-android-26112419/proof.json"],
      note: "The verified Claude App Link opened the signed Android app to sign-in. Viewing the shared snapshot in the app still needs a check.",
    })],
  },
  "claude-duet": {
    web: [claudeDuetWaitlist],
    ios: [claudeDuetWaitlist, claudeDuetIosInstall],
    android: [claudeDuetWaitlist, claudeDuetAndroidInstall],
  },
  "claude-code": {
    web: [...claudeCodeLists("web"), claudeArtifact("claude-code", "web"), claudeDesktopDownload],
    desktop: [claudeDesktopDownload],
    ios: [...claudeCodeLists("ios"), claudeArtifact("claude-code", "ios"), claudeIosInstall],
    android: [...claudeCodeLists("android"), claudeArtifact("claude-code", "android"), claudeAndroidInstall],
  },
  zcode: {
    web: [zcodeSharedChat, zcodeManageShares, zcodeLocalWeb, zcodeRemoteComputer, zcodeDesktopDownload],
    desktop: [zcodeDesktopDownload],
    ios: [zcodeSharedChat, zcodeManageShares, zcodeRemoteComputer],
    android: [zcodeSharedChat, zcodeManageShares, zcodeRemoteComputer],
  },
  kimi: {
    web: [kimiAgentMode, kimiAgentSwarm, kimiWebsiteBuilder, ...kimiWebToolActions, ...kimiCatalogActions,
      kimiPlusGallery, kimiPlusAssistant, kimiSharedChat, kimiPublishedSite, kimiDesktopDownload],
    desktop: [kimiDesktopDownload],
    ios: [...kimiCatalogActions, kimiPlusGallery, kimiPlusAssistant, kimiSharedChat, kimiPublishedSite, kimiIosInstall],
    android: [...kimiCatalogActions, kimiPlusGallery, kimiPlusAssistant, kimiSharedChat, kimiPublishedSite, kimiAndroidInstall],
  },
  "kimi-code": {
    desktop: [kimiCodeSavedSession, kimiCodeDesktopDownload],
    web: [kimiCodeRemoteComputer, kimiCodeDesktopDownload], ios: [kimiCodeRemoteComputer], android: [kimiCodeRemoteComputer],
  },
  gemini: { web: [geminiGem], desktop: [geminiMacLaunch] },
  perplexity: { web: [perplexityProject], ios: [perplexityProject] },
};

function getActionDefinitions(agent: AgentId, platform: Platform): readonly ActionDefinition[] {
  if (!Object.hasOwn(actionCatalog, agent)) return [];
  const routes = actionCatalog[agent];
  return routes && Object.hasOwn(routes, platform) ? routes[platform] ?? [] : [];
}

export function getAgentActions(agent: AgentId, platform: Platform): readonly AgentActionRoute[] {
  return getActionDefinitions(agent, platform);
}

export function getActionDefinition(agent: AgentId, platform: Platform, action: AgentActionId): ActionDefinition | undefined {
  return getActionDefinitions(agent, platform).find((route) => route.id === action);
}
