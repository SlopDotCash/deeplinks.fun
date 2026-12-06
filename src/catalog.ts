import { getActionDefinition } from "./actions.js";
import type { AgentActionId, AgentActionRoute } from "./actions.js";

export { getAgentActions } from "./actions.js";
export type { AgentActionField, AgentActionId, AgentActionInput, AgentActionRoute } from "./actions.js";

export const platforms = ["web", "desktop", "ios", "android", "cli", "vscode"] as const;
export type Platform = (typeof platforms)[number];

export const platformNames: Readonly<Record<Platform, string>> = {
  web: "Web",
  desktop: "Desktop",
  ios: "iOS",
  android: "Android",
  cli: "CLI",
  vscode: "VS Code",
};

export type Evidence = "documented" | "source" | "observed" | "verified";

export type LinkBehavior = "draft" | "launch" | "handoff" | "confirm" | "configure" | "send" | "unknown";

export type LinkField =
  | "prompt" | "cwd" | "repo" | "path" | "originUrl" | "directory"
  | "provider" | "model" | "botId" | "folder" | "server" | "gatewayName" | "mode" | "branch"
  | "session" | "environment" | "task" | "cloudAgent" | "pr" | "customAgent" | "workspace" | "sshHost" | "sshPort" | "sshFolder" | "project";

export interface AgentRoute {
  readonly url: string;
  readonly behavior: LinkBehavior;
  readonly evidence: Evidence;
  readonly sources: readonly string[];
  readonly note?: string;
  readonly fields?: Readonly<Partial<Record<LinkField, string>>>;
  readonly required?: readonly LinkField[];
  readonly launchUrl?: string;
  readonly sessionUrl?: string;
  readonly launcher?: { readonly appUrl: string; readonly parameter: string };
  readonly modes?: readonly string[];
  readonly encodeQueryValuesTwice?: boolean;
  readonly serverBehavior?: LinkBehavior;
  readonly serverSource?: string;
  readonly promptLimit?: number;
  readonly promptLimitUnit?: "grapheme";
  readonly urlLimit?: number;
  readonly query?: Readonly<Record<string, string>>;
  readonly browserOnlyFragment?: string;
  readonly experimental?: boolean;
}

export interface Agent {
  readonly id: string;
  readonly name: string;
  readonly home: string;
  readonly description: string;
  readonly routes: Readonly<Partial<Record<Platform, AgentRoute>>>;
}

const cursorDocs = "https://docs.grok.com/build/agents-window/reference/deeplinks";
const cursorCloudDocs = "https://docs.grok.com/build/agents-window/cloud-agent";
const cursorCloud = "https://cursor.com/agents";
const cursorCloudApi = "https://docs.grok.com/build/agents-window/cloud-agent/api/endpoints";
const cursorCloudDesktop = "https://forum.cursor.com/t/open-by-id-url-for-the-cloud-agent/159908/7";
const openClawBrowserDocs = "https://docs.openclaw.ai/web/urls";
const openClawBeamDocs = "https://docs.openclaw.ai/plugins/beam";
const openClawBrowserProof = "https://github.com/lalalune/agent-deeplinks/actions/runs/45521782875/artifacts/14980377652";
const openClawDashboardProof = "https://github.com/lalalune/agent-deeplinks/actions/runs/45703008909/artifacts/15063712402";
const openClawMacGatewaySource = "https://docs.openclaw.ai/platforms/mac/remote#open-the-mac-app-from-a-website";
const openClawIosGatewaySource = "https://github.com/openclaw/openclaw/blob/v2026.11.8/apps/ios/Sources/Onboarding/OnboardingWizardView.swift#L938-L985";
const claudeCodeDocs = "https://code.claude.com/docs/en/deep-links";
const claudeDesktopDocs = "https://support.claude.com/en/articles/14729294-open-claude-desktop-with-a-link";
const claudeDesktopChecks = [
  claudeDesktopDocs,
  "https://github.com/lalalune/agent-deeplinks/actions/runs/45460279575/job/138680666371",
  "https://github.com/lalalune/agent-deeplinks/actions/runs/45460279575/job/138680666686",
  "https://github.com/lalalune/agent-deeplinks/actions/runs/45539037898/artifacts/14987968227",
] as const;
const physicalIosOpenAiClaudeChecks = "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/openai-claude-physical-ios/proof.json";
const physicalIosPlaygroundChecks = "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/physical-ios-v092/proof.json";
const physicalIosGrokMuseChecks = "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/grok-muse-physical-ios/proof.json";
const physicalIosGrokBuildAndBot = "https://github.com/SlopDotCash/deeplinks.fun/blob/main/research/evidence/grok-build-bot-physical-ios/proof.json";
const physicalIosMuseGrokKimi = "https://github.com/SlopDotCash/deeplinks.fun/blob/main/research/evidence/ios-muse-grok-kimi-launches/proof.json";
const claudeMobileDocs = "https://support.claude.com/en/articles/14898120-open-the-claude-mobile-app-with-a-link";
const claudeAndroidAssociation = "https://claude.ai/.well-known/assetlinks.json";
const claudeAndroidChecks = "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/claude-android-26112419/proof.json";
const claudeVsCodeDocs = "https://code.claude.com/docs/en/vs-code#launch-a-vs-code-tab-from-other-tools";
const codexDocs = "https://learn.chatgpt.com/docs/reference/commands";
const codexRemoteThreadSource = "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/codex-copied-remote-thread/native-ssh-reopen-proof.json";
const codexMobile = "https://chatgpt.com/app/codex";
const codexCloudTaskSource = "https://github.com/openai/codex/blob/3f65e9f13165d85d1b1fbe20ce06c55758f927b9/codex-rs/cloud-tasks/src/util.rs#L122-L135";
const chatgptIosAssociation = "https://chatgpt.com/.well-known/apple-app-site-association";
const chatgptAndroidAssociation = "https://chatgpt.com/.well-known/assetlinks.json";
const chatgptAndroidChecks = "https://github.com/lalalune/agent-deeplinks/actions/runs/45686687701/artifacts/15056028598";
const codexCloudDocs = "https://help.openai.com/en/articles/20001545-using-codex-cloud";
const openAiDesktopChecks = [
  "https://github.com/lalalune/agent-deeplinks/actions/runs/45449086076/job/138640907273",
  "https://github.com/lalalune/agent-deeplinks/actions/runs/45450367734/job/138645480431",
  "https://github.com/lalalune/agent-deeplinks/actions/runs/45515751038/artifacts/14975884834",
  "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/openai-windows-cold-links/README.md",
  "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/openai-windows-warm-links/README.md",
  "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/chatgpt-macos-warm-thread/proof.json",
  "https://github.com/lalalune/agent-deeplinks/actions/runs/45686443928/artifacts/15056138458",
  "https://github.com/lalalune/agent-deeplinks/actions/runs/45709858989/artifacts/15067321431",
  "https://github.com/lalalune/agent-deeplinks/actions/runs/45710629611/artifacts/15067582915",
] as const;
const grokBotDocs = "https://docs.x.ai/grok-bot/deep-links";
const grokBotMobileDocs = "https://docs.x.ai/grok-bot/mobile";
const t3Source = "https://github.com/pingdotgg/t3code/blob/v0.1.11/packages/shared/src/promptLinks.ts";
const t3AndroidAppLinkProof = "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/t3-android-verified-https/proof.json";
const t3AndroidColdAppLinkProof = "https://github.com/lalalune/agent-deeplinks/actions/runs/45706063833/artifacts/15065187869";
const t3ThreadSource = "https://github.com/pingdotgg/t3code/blob/4da8d19d/packages/shared/src/threadLinks.ts#L42-L66";
const openCodeTag = "https://github.com/anomalyco/opencode/blob/v1.19.6";
const openCodeDesktopTag = "https://github.com/anomalyco/opencode/blob/v2.4.1";
const claudeIosAssociation = "https://claude.ai/.well-known/apple-app-site-association";
const claudeCachedIosAssociation = "https://app-site-association.cdn-apple.com/a/v1/claude.ai";
const slopDate = "https://slop.date/";
const slopCash = "https://slop.cash/";
const vibestack = "https://vibestack.fun/";
const cursorIosAssociation = "https://cursor.com/.well-known/apple-app-site-association";
const iosAssociationCheck = "https://github.com/lalalune/agent-deeplinks/actions/runs/45493929967/artifacts/14966133706";
const grokIosAssociation = "https://grok.com/.well-known/apple-app-site-association";
const grokBuildRename = "https://forum.cursor.com/t/cursor-is-now-grok-build/179623";
const grokBuildMobileDocs = "https://docs.grok.com/build/agents-window/cloud-agent/mobile";
const grokBuildAppleAssociation = "https://app-site-association.cdn-apple.com/a/v1/grok.com";
const grokAndroidAssociation = "https://grok.com/.well-known/assetlinks.json";
const grokAndroidRuntime = "https://github.com/lalalune/agent-deeplinks/actions/runs/45680807835/artifacts/15053174564";
const geminiIos = "https://gemini.google.com/app/download/ios";
const geminiAndroid = "https://gemini.google.com/gemini/download/mobile";
const geminiIosAssociation = "https://gemini.google.com/.well-known/apple-app-site-association";
const geminiAndroidAssociation = "https://gemini.google.com/.well-known/assetlinks.json";
const kimiMobile = "https://kimi.onelink.me/BZg1/";
const kimiCodeTag = "https://github.com/MoonshotAI/kimi-code/blob/kimi-code-desktop%401.4.3";
const kimiCodeWebDocs = "https://www.kimi.com/code/docs/en/kimi-code-cli/guides/web.html";
const kimiCodeRemoteDocs = "https://www.kimi.com/code/docs/en/kimi-code-cli/guides/remote-control.html";
const perplexitySearchSpec = "https://www.perplexity.ai/opensearch.xml";
const perplexityIosAssociation = "https://www.perplexity.ai/.well-known/apple-app-site-association";
const copilotDocs = "https://docs.github.com/en/copilot/how-tos/github-copilot-app/open-with-deep-links";
const copilotHome = "https://github.com/copilot";
const copilotSession = "ghapp://session/new";

const copilotDraftRoute = {
  behavior: "draft",
  evidence: "documented",
  sources: [copilotDocs],
  fields: { prompt: "prompt", repo: "repo", branch: "branch", pr: "pr", mode: "mode", customAgent: "agent" },
  modes: ["plan", "interactive", "autopilot"],
} as const satisfies Omit<AgentRoute, "url">;

const antigravityMobileRoute = {
  url: "https://antigravity.google.com/",
  behavior: "launch",
  evidence: "verified",
  sources: ["https://antigravity.google/docs/remote-control/#connecting-from-a-web-browser", "https://antigravity.google.com/assets/manifest.json"],
  note: "Opens Antigravity Remote Control in a mobile browser. Sign-in verified in iPhone WebKit and Android Chromium profiles. Google supports adding it to the home screen.",
} as const satisfies AgentRoute;

const cursorRoute = {
  behavior: "confirm",
  evidence: "documented",
  sources: [cursorDocs],
  fields: { prompt: "text", cloudAgent: "" },
  required: ["prompt"],
  urlLimit: 10_000,
} as const satisfies Omit<AgentRoute, "url">;

const cursorDesktopRoute = {
  ...cursorRoute,
  url: "cursor://anysphere.cursor-deeplink/prompt",
  evidence: "verified",
  encodeQueryValuesTwice: true,
  sources: [
    cursorDocs,
    grokBuildRename,
    cursorCloudDesktop,
    "https://github.com/lalalune/agent-deeplinks/actions/runs/45491150004/job/138789493816",
    "https://github.com/lalalune/agent-deeplinks/actions/runs/45491628951/job/138791208997",
    "https://github.com/lalalune/agent-deeplinks/actions/runs/45492105855/artifacts/14968450079",
    "https://github.com/lalalune/agent-deeplinks/actions/runs/45460026095/job/138679769952",
    "https://github.com/lalalune/agent-deeplinks/actions/runs/45460380555/job/138681026834",
    "https://github.com/lalalune/agent-deeplinks/actions/runs/45489023213/artifacts/14966850011",
    "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/cursor-cloud-agent-macos/proof.json",
  ],
  note: "Cursor 3.31.15 showed the exact draft in the classic editor on macOS, Ubuntu, and Windows. The playground’s existing Cloud Agent button cold-opened signed Cursor 3.32.10 on Apple Silicon to sign-in. Opening a Cloud Agent requires access to it.",
} as const satisfies AgentRoute;

const claudeCodeMobileRoute = {
  url: "claude://code/new",
  launchUrl: "claude://code",
  sessionUrl: "claude://code",
  behavior: "draft",
  evidence: "documented",
  sources: [claudeMobileDocs],
  fields: { prompt: "q", mode: "mode", repo: "repo", branch: "branch", session: "" },
  modes: ["plan", "code"],
  note: "Requires Claude Code access. An empty link opens the session list. Use a session ID or a copied Claude Code URL to open an existing session.",
} as const satisfies AgentRoute;

const zcodeRemoteRoute = {
  url: "https://zcode.z.ai/remote/v4?app_version=4.0.0",
  behavior: "launch",
  evidence: "source",
  sources: ["https://zcode.z.ai/en/docs/remote-control", "https://zcode.z.ai/remote/v4/4.0.0/assets/index-FxFL5k5N.js"],
  note: "Opens the ZCode 4.0.0 Remote Control sign-in page. Connect using the same account and region as an online desktop with Remote Control enabled.",
} as const satisfies AgentRoute;

const hermesMobileRoute = {
  url: "http://127.0.0.1:9120/",
  behavior: "launch",
  evidence: "verified",
  sources: [
    "https://hermes-agent.nousresearch.com/docs/user-guide/desktop#open-it-from-your-phone-or-another-computer",
    "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/hermes-mobile-webaccess/mobile-composer.json",
    "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/hermes-mobile-webaccess/pixel-fresh-gateway.json",
  ],
  fields: { server: "", session: "" },
  required: ["server"],
  note: "Opens Hermes Web Access in a phone browser. Supply your Web Access address or a copied saved-session URL. Use the tab already signed into Hermes.",
} as const satisfies AgentRoute;

const kimiCodeBrowserRoute = {
  url: "https://code-rc.kimi.ai/",
  behavior: "launch",
  evidence: "verified",
  sources: [kimiCodeRemoteDocs, kimiCodeWebDocs],
  fields: { server: "" },
  note: "Hosted Remote Control opens the device picker and needs the same Kimi account as the host. With a local server address, its token unlocked the browser workbench on desktop, Android, and iPhone profiles.",
} as const satisfies AgentRoute;

const t3Route = {
  behavior: "draft",
  evidence: "source",
  sources: [t3Source, t3ThreadSource],
  fields: { prompt: "prompt", repo: "repo", provider: "provider", model: "model", environment: "", session: "" },
  required: ["prompt"],
  promptLimit: 8_000,
} as const satisfies Omit<AgentRoute, "url">;

const grokBotRoute = {
  url: "grokbot://app/v1/prompt",
  behavior: "draft",
  evidence: "documented",
  sources: [grokBotDocs],
  fields: { prompt: "text", botId: "id" },
  required: ["prompt"],
  promptLimit: 1_000,
  urlLimit: 2_048,
  note: "Uses your primary Bot unless you specify a Bot ID.",
} as const satisfies AgentRoute;

const perplexitySearchRoute = {
  url: "https://www.perplexity.ai/search",
  behavior: "send",
  evidence: "source",
  sources: [perplexitySearchSpec, slopDate],
  fields: { prompt: "q" },
  required: ["prompt"],
  query: { s: "o" },
  note: "Starts a Perplexity search, which may submit immediately on open.",
} as const satisfies AgentRoute;

const catalog = {
  cursor: {
    name: "Cursor",
    home: "https://cursor.com/",
    description: "Legacy SDK name for the Grok Build coding editor and agent",
    routes: {
      web: {
        ...cursorRoute,
        url: "https://cursor.com/link/prompt",
        launchUrl: cursorCloud,
        behavior: "handoff",
        evidence: "verified",
        sources: [
          cursorDocs,
          cursorCloudDocs,
          cursorCloudApi,
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45487974246/artifacts/14965396228",
        ],
        note: "The browser preview reached Cursor’s native review on Ubuntu. Cursor’s handoff turned a literal plus into a space in that review. An empty link opens the Cloud Agents inbox. Individual Cloud Agent URLs reached Cursor sign-in.",
      },
      desktop: cursorDesktopRoute,
      ios: {
        url: cursorCloud,
        behavior: "launch",
        evidence: "verified",
        sources: [
          cursorIosAssociation,
          "https://cursor.com/docs/cloud-agent/mobile",
          iosAssociationCheck,
          cursorCloudApi,
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45561293308/artifacts/14997866866",
          physicalIosGrokBuildAndBot,
        ],
        fields: { cloudAgent: "" },
        note: "The inbox URL opened the installed Grok Build app to onboarding on iPhone. Apple’s matcher also recognizes personal and team Cloud Agent URLs, which still need a signed-in device check.",
      },
      android: {
        url: cursorCloud,
        behavior: "launch",
        evidence: "verified",
        sources: [cursorCloudDocs, cursorCloudApi],
        fields: { cloudAgent: "" },
        note: "Cursor’s installable Android web app uses the inbox and individual agent URLs. The inbox reached Cursor sign-in in Android Chromium.",
      },
    },
  },
  grok: {
    name: "Grok",
    home: "https://grok.com/",
    description: "xAI’s chat assistant",
    routes: {
      web: {
        url: "https://grok.com/",
        launchUrl: "https://grok.com/?stay_in_browser=true",
        behavior: "confirm",
        evidence: "verified",
        sources: [
          "https://cdn.grok.com/_next/static/chunks/0x_5zluss7pi6.js",
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45542750129/artifacts/14989473705",
          slopDate,
          grokIosAssociation,
          grokAndroidAssociation,
        ],
        fields: { prompt: "q" },
        query: { stay_in_browser: "true" },
        note: "Grok shows the exact prompt in Send this message? before any submission. Cancel keeps it editable in the composer. Verified signed out in desktop, iPhone, and Android browsers.",
      },
      ios: {
        url: "https://grok.com/",
        behavior: "launch",
        evidence: "source",
        sources: [grokIosAssociation, physicalIosMuseGrokKimi],
        note: "Grok iOS associates this URL. On iPhone without the app, Safari displayed the web composer and an Open Grok button leading to the App Store.",
      },
      android: {
        url: "https://grok.com/",
        behavior: "launch",
        evidence: "verified",
        sources: [grokAndroidAssociation, grokAndroidRuntime],
        note: "Stock Android 15 opened the signed Grok 1.2.60 app, which showed a Google Play requirement in the test environment.",
      },
    },
  },
  "grok-build": {
    name: "Grok Build",
    home: "https://grok.com/product/build",
    description: "xAI’s coding agent and Cloud Agents workspace",
    routes: {
      web: {
        ...cursorRoute,
        url: "https://cursor.com/link/prompt",
        launchUrl: cursorCloud,
        behavior: "handoff",
        sources: [cursorDocs, cursorCloudDocs, grokBuildRename],
        note: "The browser prompt opens a review before handing off to Grok Build. A blank link opens the Cloud Agents inbox.",
      },
      desktop: cursorDesktopRoute,
      ios: {
        url: cursorCloud,
        behavior: "handoff",
        evidence: "verified",
        sources: [cursorIosAssociation, grokBuildAppleAssociation, grokBuildMobileDocs, iosAssociationCheck, physicalIosGrokBuildAndBot],
        fields: { cloudAgent: "" },
        note: "The inbox URL opened installed Grok Build on iPhone and reached the welcome screen. Opening individual Cloud Agents still needs a signed-in device check.",
      },
      android: {
        url: cursorCloud,
        behavior: "launch",
        evidence: "documented",
        sources: [cursorCloudDocs, grokBuildMobileDocs],
        fields: { cloudAgent: "" },
        note: "The browser inbox supports Grok Build’s Android progressive web app.",
      },
    },
  },
  "grok-bot": {
    name: "Grok Bot",
    home: "https://docs.x.ai/grok-bot",
    description: "xAI’s dedicated Bot client",
    routes: {
      web: {
        ...grokBotRoute,
        url: "https://cursor.com/grok-bot/link/v1/prompt",
        behavior: "handoff",
        evidence: "verified",
        sources: [grokBotDocs, "https://github.com/lalalune/agent-deeplinks/actions/runs/45488932416/artifacts/14966115165", iosAssociationCheck],
        note: "The published Playground opened the native Grok Bot sign-in screen through stock Chrome on Ubuntu after the browser’s one-time approval. The mobile browser preview also produced the exact native URL.",
      },
      desktop: {
        ...grokBotRoute,
        sources: [
          grokBotDocs,
          "https://docs.x.ai/grok-bot/get-started",
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45483518818/artifacts/14964275753",
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45461984963/job/138686754025",
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45461984963/job/138686754337",
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45507895510/artifacts/14974440993",
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45513144306/artifacts/14976811777",
        ],
        note: "LaunchServices started the signed Grok Bot 1.3.0 app on macOS. Stock Ubuntu and Windows x64 and ARM64 apps received the exact link and opened at sign-in. Drafts require an eligible account and use the primary Bot unless you supply a Bot ID.",
      },
      ios: {
        ...grokBotRoute,
        sources: [grokBotDocs, grokBotMobileDocs, "https://apps.apple.com/us/app/grok-bot/id6794501026", physicalIosGrokMuseChecks, physicalIosGrokBuildAndBot],
        note: "Safari confirmed the handoff and opened installed Grok Bot to sign-in on iPhone. Drafts require an eligible account and use your primary Bot unless you supply a Bot ID.",
      },
      android: {
        ...grokBotRoute,
        sources: [grokBotDocs, grokBotMobileDocs, "https://play.google.com/store/apps/details?id=ai.x.grok.bot", grokAndroidRuntime],
        note: "Stock Android 15 opened the signed Grok Bot 1.27.0 app, which showed a Google Play requirement. Drafts need an eligible account and use your primary Bot unless you supply a Bot ID.",
      },
    },
  },
  gemini: {
    name: "Gemini",
    home: "https://gemini.google.com/",
    description: "Google’s AI assistant",
    routes: {
      web: {
        url: "https://gemini.google.com/app",
        launchUrl: "https://gemini.google.com/app",
        behavior: "unknown",
        evidence: "observed",
        sources: [
          slopDate,
          "https://chromium.googlesource.com/chromium/src/+/refs/tags/140.0.7339.81/components/search_engines/template_url_starter_pack_data.cc",
        ],
        fields: { prompt: "q" },
        required: ["prompt"],
        experimental: true,
        note: "Slop Date uses this older Chrome format. The signed-out browser test showed an empty composer. Signed-in submission behavior is unconfirmed.",
      },
      ios: {
        url: geminiIos,
        behavior: "handoff",
        evidence: "source",
        sources: [geminiIosAssociation, geminiIos],
        note: "Gemini’s iOS Universal Link. The browser fallback opens the App Store.",
      },
      android: {
        url: geminiAndroid,
        behavior: "handoff",
        evidence: "source",
        sources: [geminiAndroidAssociation, geminiAndroid],
        note: "Matched the installed Gemini app on Android. A device may show a chooser or fall back to Google Play.",
      },
    },
  },
  perplexity: {
    name: "Perplexity",
    home: "https://www.perplexity.ai/",
    description: "AI search and research",
    routes: {
      web: { ...perplexitySearchRoute, launchUrl: "https://www.perplexity.ai/" },
      ios: {
        ...perplexitySearchRoute,
        sources: [perplexityIosAssociation, perplexitySearchSpec],
        note: "iOS associates the search path with the app. The web fallback may submit immediately. Native query handling is unverified.",
      },
    },
  },
  "meta-ai": {
    name: "Meta AI (Muse Spark)",
    home: "https://www.meta.ai/",
    description: "Meta AI chat, labeled Muse in Vibestack",
    routes: {
      web: {
        url: "https://www.meta.ai/",
        behavior: "unknown",
        evidence: "observed",
        sources: [vibestack, slopCash],
        fields: { prompt: "prompt" },
        experimental: true,
        note: "Published by Slop Cash and Vibestack. Prompt handling needs client confirmation.",
      },
    },
  },
  "meta-muse": {
    name: "Meta Muse",
    home: "https://muse.ai/",
    description: "Meta’s personal agent",
    routes: {
      web: {
        url: "https://muse.ai/chat?nr=1",
        behavior: "launch",
        evidence: "verified",
        sources: ["https://www.meta.com/en-gb/help/superintelligence/1331373868832401/", "https://muse.ai/.well-known/apple-app-site-association"],
        note: "Opens Muse in the browser. A signed-out browser reaches the Muse sign-in page.",
      },
      desktop: {
        url: "https://agent.meta.ai/chat",
        behavior: "handoff",
        evidence: "verified",
        sources: [
          "https://agent.meta.ai/.well-known/apple-app-site-association",
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45480862958/job/138753307658",
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45483440516/artifacts/14962696263",
          "https://github.com/lalalune/agent-deeplinks/actions/runs/46088161345/artifacts/15240301456",
        ],
        note: "Stock Safari on Apple Silicon cold-opened signed Muse 14.1 to its native sign-in page. Ordinary macOS URL opening also selected the installed app. A click in stock Chrome 157 reached the website sign-in page.",
      },
      ios: {
        url: "https://applink.muse.ai/",
        behavior: "launch",
        evidence: "verified",
        sources: ["https://ai.meta.com/muse/", "https://applink.muse.ai/.well-known/apple-app-site-association", physicalIosMuseGrokKimi],
        note: "Safari on iPhone opened installed Muse to Meta Account setup. Without app dispatch, the URL leads to the official App Store listing.",
      },
      android: {
        url: "https://agent.meta.ai/chat",
        behavior: "launch",
        evidence: "verified",
        sources: [
          "https://agent.meta.ai/.well-known/assetlinks.json",
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45680807835/artifacts/15053174564",
          "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/muse-android-webview/gesture-matrix.json",
          "https://play.google.com/store/apps/details?id=com.facebook.aura",
        ],
        note: "Both shadcn/ui button styles cold-opened the signed Muse app to sign-in from the stock Android WebView browser. Without app dispatch, the browser request redirected to the Muse homepage.",
      },
    },
  },
  claude: {
    name: "Claude",
    home: "https://claude.ai/",
    description: "Anthropic’s chat assistant",
    routes: {
      desktop: {
        url: "claude://claude.ai/new",
        sessionUrl: "claude://claude.ai/chat",
        behavior: "draft",
        evidence: "verified",
        sources: claudeDesktopChecks,
        fields: { prompt: "q", session: "" },
        note: "Prefill verified in Claude 6.28899.6 on macOS. Windows and Ubuntu received the exact link. The ARM64 Windows client also opened a native window from that link. Signed-in composers on Windows and Ubuntu still need verification.",
      },
      web: {
        url: "https://claude.ai/new",
        launchUrl: "https://claude.ai/new",
        behavior: "unknown",
        evidence: "observed",
        sources: [slopDate, claudeCachedIosAssociation],
        fields: { prompt: "q" },
        browserOnlyFragment: "no_universal_links",
        experimental: true,
        note: "Published by an integrating site. Prompt handling needs runtime confirmation.",
      },
      ios: {
        url: "https://claude.ai/new",
        behavior: "launch",
        evidence: "verified",
        sources: [claudeIosAssociation, physicalIosOpenAiClaudeChecks, physicalIosPlaygroundChecks],
        note: "The live Playground opened a new, empty chat in Claude 1.261202.19 on a physical iPhone.",
      },
      android: {
        url: "https://claude.ai/new",
        behavior: "handoff",
        evidence: "verified",
        sources: [claudeAndroidAssociation, claudeAndroidChecks],
        note: "The signed Android app opened to sign-in through the verified Claude App Link. The browser fallback also reached Claude sign-in.",
      },
    },
  },
  "claude-duet": {
    name: "Claude Duet",
    home: "https://claude.com/product/claude-duet",
    description: "Anthropic’s proactive assistant in research preview",
    routes: {
      web: {
        url: "https://claude.ai/duet#no_universal_links",
        behavior: "launch",
        evidence: "verified",
        sources: [
          "https://claude.com/product/claude-duet",
          "https://support.claude.com/en/articles/17631495-get-started-with-claude-duet",
          "https://github.com/SlopDotCash/deeplinks.fun/blob/main/research/evidence/claude-duet-public/proof.json",
        ],
        note: "Keeps the Duet link in the browser on iOS. Signed-out WebKit reached Claude sign-in with Duet as the return destination. Access requires an invitation.",
      },
      ios: {
        url: "https://claude.ai/duet",
        behavior: "handoff",
        evidence: "source",
        sources: [
          "https://claude.ai/.well-known/apple-app-site-association",
          "https://support.claude.com/en/articles/17631495-get-started-with-claude-duet",
        ],
        note: "Anthropic associates this path with the installed Duet app on iOS. Service access requires an invitation.",
      },
      android: {
        url: "https://claude.ai/duet",
        behavior: "handoff",
        evidence: "source",
        sources: [
          "https://claude.ai/.well-known/assetlinks.json",
          "https://github.com/SlopDotCash/deeplinks.fun/blob/main/research/evidence/claude-duet-public/android-manifest.json",
        ],
        note: "The publisher-signed app declares this exact App Link. Device dispatch is unverified. Service access requires an invitation.",
      },
    },
  },
  "claude-code": {
    name: "Claude Code",
    home: "https://code.claude.com/",
    description: "Anthropic’s coding agent",
    routes: {
      web: {
        ...claudeCodeMobileRoute,
        url: "https://claude.ai/code/new",
        launchUrl: "https://claude.ai/code",
        sessionUrl: "https://claude.ai/code",
        browserOnlyFragment: "no_universal_links",
        sources: [claudeMobileDocs, "https://code.claude.com/docs/en/claude-code-on-the-web", claudeCachedIosAssociation],
        note: "Opens the new-session composer or an existing cloud session. Requires Claude Code cloud-session access.",
      },
      desktop: {
        url: "claude://code/new",
        behavior: "draft",
        evidence: "verified",
        sources: [...claudeDesktopChecks,
          "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/claude-code-macos-signed-in-workspace/proof.json",
          "https://code.claude.com/docs/en/desktop#open-an-ssh-session-from-a-link"],
        fields: { prompt: "q", folder: "folder", sshHost: "ssh_host", sshPort: "ssh_port", sshFolder: "ssh_folder" },
        note: "Signed-in Claude Desktop 18.35363.2 on macOS showed the exact local folder and unsent draft after workspace review. Its SSH review showed the exact host and port. SSH fields require Desktop v2.110.0 or later.",
      },
      ios: {
        ...claudeCodeMobileRoute,
        evidence: "verified",
        sources: [claudeMobileDocs, physicalIosOpenAiClaudeChecks, physicalIosPlaygroundChecks],
        note: "After Safari’s Open confirmation, Claude 1.261202.19 on a physical iPhone showed the exact unsent draft. Saved cloud-session access still needs a device check.",
      },
      android: {
        ...claudeCodeMobileRoute,
        sources: [claudeMobileDocs, claudeAndroidChecks],
        note: "Requires Claude Code access. The signed Android app opened draft and cloud-session links to sign-in. Signed-in composer and session behavior still need a check.",
      },
      cli: {
        url: "claude-cli://open",
        behavior: "draft",
        evidence: "verified",
        sources: [
          claudeCodeDocs,
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45488368601/artifacts/14965540998",
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45487910168/artifacts/14964986411",
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45499329278/artifacts/14969607471",
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45536563295/artifacts/14987451807",
        ],
        fields: { prompt: "q", cwd: "cwd", repo: "repo" },
        promptLimit: 5_000,
        note: "Native terminals on macOS, Ubuntu, and Windows displayed the exact draft, requested scratch directory, and external-link warning. macOS prompted for Terminal Automation on first use. cwd takes precedence over repo.",
      },
      vscode: {
        url: "vscode://anthropic.claude-code/open",
        launchUrl: "vscode://anthropic.claude-code/open",
        behavior: "draft",
        evidence: "verified",
        sources: [
          claudeVsCodeDocs,
          "https://marketplace.visualstudio.com/items?itemName=anthropic.claude-code",
          "https://github.com/microsoft/vscode/blob/8a14f0cc1b08d531eb83255ea3764ae22aa932b5/src/vs/base/common/uri.ts",
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45454069271/job/138658637744",
          "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/claude-vscode-native-draft/proof.json",
        ],
        fields: { prompt: "prompt", session: "session" },
        encodeQueryValuesTwice: true,
        note: "The Claude Code 2.1.332 extension in VS Code 1.148.0 on Ubuntu displayed the exact unsent draft after workspace trust. Anthropic also documents resuming a session from its workspace.",
      },
    },
  },
  chatgpt: {
    name: "ChatGPT",
    home: "https://chatgpt.com/",
    description: "OpenAI’s chat assistant",
    routes: {
      desktop: {
        url: "codex://threads/new",
        sessionUrl: "codex://threads",
        behavior: "draft",
        evidence: "verified",
        sources: [
          codexDocs,
          "https://chatgpt.com/cdn/assets/617936.82c33d1781.js",
          "https://learn.chatgpt.com/docs/enterprise/windows-deployment",
          ...openAiDesktopChecks,
          codexRemoteThreadSource,
        ],
        fields: { prompt: "prompt", session: "" },
        query: { mode: "chat" },
        note: "The signed Windows and Ubuntu apps displayed the exact unsent draft and reopened a local thread by ID. Windows cold Shell dispatch and warm delivery both passed in an isolated local Work profile. The signed Mac app showed the exact multiline draft in ChatGPT Work and reopened the exact local thread from both a cold start and a running window. It also reopened a copied SSH thread from cold and warm starts with the owning host connected.",
      },
      web: {
        url: "https://chatgpt.com/",
        behavior: "draft",
        evidence: "verified",
        sources: ["https://chatgpt.com/cdn/assets/646436.8f73ec6517.js", slopDate],
        fields: { prompt: "q" },
        query: { disable_auto_send: "1", no_universal_links: "1" },
        note: "Draft and enabled Send button verified in a signed-out browser with disable_auto_send enabled.",
      },
      ios: {
        url: "https://chatgpt.com/#native",
        behavior: "launch",
        evidence: "verified",
        sources: [chatgptIosAssociation, physicalIosOpenAiClaudeChecks, physicalIosPlaygroundChecks],
        note: "The live Playground opened the native Ask anything composer in ChatGPT 1.2026.328 on a physical iPhone.",
      },
      android: {
        url: "https://chatgpt.com/open-app",
        behavior: "handoff",
        evidence: "verified",
        sources: [chatgptAndroidChecks, chatgptAndroidAssociation, "https://chatgpt.com/open-app"],
        note: "The signed Android app opened from this exact App Link. A browser without the app is redirected to ChatGPT’s official Google Play listing.",
      },
    },
  },
  codex: {
    name: "Codex",
    home: "https://chatgpt.com/codex",
    description: "OpenAI’s coding agent",
    routes: {
      web: {
        url: "https://chatgpt.com/codex",
        behavior: "launch",
        evidence: "documented",
        sources: [codexCloudTaskSource, codexCloudDocs, chatgptIosAssociation],
        fields: { task: "" },
        note: "Opens the Codex cloud workspace or an existing task you can access. Use a task ID from the CLI or paste the task URL from ChatGPT.",
      },
      desktop: {
        url: "codex://new",
        sessionUrl: "codex://threads",
        behavior: "draft",
        evidence: "verified",
        sources: [codexDocs, ...openAiDesktopChecks, codexRemoteThreadSource,
          "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/codex-linux-workspace-origin/proof.json"],
        fields: { prompt: "prompt", path: "path", originUrl: "originUrl", session: "" },
        launchUrl: "codex://threads/new",
        note: "Native dispatch passed on macOS, Windows, and Ubuntu. Windows, Ubuntu, and macOS showed the exact unsent draft and reopened a local thread. macOS also reopened a copied SSH thread with the owning host connection. Signed Ubuntu verified folder review, Git remote fallback, and existing path precedence.",
      },
      ios: {
        url: codexMobile,
        behavior: "handoff",
        evidence: "verified",
        sources: [chatgptIosAssociation, codexMobile, codexCloudTaskSource, physicalIosOpenAiClaudeChecks, physicalIosPlaygroundChecks],
        fields: { task: "" },
        note: "The live Playground opened the native Ask Codex composer in ChatGPT 1.2026.328 on a physical iPhone. Existing cloud task navigation still needs a device check.",
      },
      android: {
        url: codexMobile,
        behavior: "handoff",
        evidence: "verified",
        sources: [codexMobile, "https://learn.chatgpt.com/docs/mobile", codexCloudTaskSource, chatgptAndroidAssociation, chatgptAndroidChecks],
        fields: { task: "" },
        note: "The blank link opened the signed Android app and has an official Play fallback. Both tested cloud-task paths stayed in the browser on Android 15. Task content requires access.",
      },
    },
  },
  "github-copilot": {
    name: "GitHub Copilot",
    home: copilotHome,
    description: "GitHub’s coding agent and desktop app",
    routes: {
      web: {
        ...copilotDraftRoute,
        url: "https://github.com/copilot/app/launch",
        behavior: "handoff",
        evidence: "verified",
        launchUrl: copilotHome,
        launcher: { appUrl: copilotSession, parameter: "open" },
        note: "GitHub’s launcher showed Open the app and preserved the exact native draft URL in Chromium, Firefox, and WebKit. Leave the inputs empty to open Copilot on GitHub.com.",
      },
      desktop: {
        ...copilotDraftRoute,
        url: copilotSession,
        sources: [
          copilotDocs,
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45479815496/job/138749609151",
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45480574455/job/138752281191",
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45481594490/job/138755898867",
        ],
        note: "Supply a prompt, repository, or custom agent. GitHub Copilot 1.5.0 reached native sign-in on macOS, Ubuntu, and Windows. GitHub documents an Allow step and draft review.",
      },
      vscode: {
        url: "vscode://agents/new",
        behavior: "draft",
        evidence: "verified",
        sources: [
          "https://code.visualstudio.com/docs/configure/command-line#_prepare-a-new-agent-session-draft",
          "https://github.com/microsoft/vscode/blob/8a14f0cc1b08d531eb83255ea3764ae22aa932b5/src/vs/platform/window/common/window.ts",
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45481936985/job/138757093511",
          "https://github.com/microsoft/vscode/blob/661626d0e72f97806550790a98fb87116c9db825/src/vs/platform/window/test/common/window.test.ts#L77",
          "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/vscode-agents-148-runtime/proof.json",
        ],
        fields: { prompt: "prompt", workspace: "workspace" },
        required: ["prompt"],
        encodeQueryValuesTwice: true,
        note: "VS Code 1.147.0 on Ubuntu showed the exact unsent draft and workspace after approving the scratch folder. VS Code 1.148.0 requires a draft prompt in its URL parser. The workspace folder URI is optional.",
      },
    },
  },
  antigravity: {
    name: "Antigravity",
    home: "https://antigravity.google/",
    description: "Google’s agentic coding environment",
    routes: {
      web: {
        url: "https://antigravity.google.com/remote",
        behavior: "launch",
        evidence: "verified",
        sources: ["https://antigravity.google/docs/remote-agents"],
        note: "Opened Google’s Remote Agents sign-in screen in desktop Chromium. Remote Agents access depends on your account.",
      },
      desktop: {
        url: "antigravity://open",
        launchUrl: "antigravity://",
        behavior: "draft",
        evidence: "verified",
        sources: [
          "https://antigravity.google/docs/changelog",
          "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/antigravity-2380-signed-in/proof.json",
          "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/antigravity-desktop-draft/renderer-receiver-proof.json",
          "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/antigravity-2352-chrome-cold/proof.json",
          "https://github.com/lalalune/agent-deeplinks/blob/main/research/coding-agents.md#google-antigravity",
          "https://antigravity.google/docs/getting-started",
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45440108720",
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45472689543/job/138724578504",
        ],
        fields: { prompt: "prompt" },
        note: "Stock Chrome opened the exact unsent draft in signed-in Antigravity 2.38.0 on macOS. An empty link launches the app. Linux browser handoff requires an XDG handler.",
      },
      ios: antigravityMobileRoute,
      android: antigravityMobileRoute,
    },
  },
  kimi: {
    name: "Kimi",
    home: "https://www.kimi.ai/",
    description: "Moonshot AI’s chat and work assistant",
    routes: {
      web: {
        url: "https://www.kimi.ai/",
        behavior: "launch",
        evidence: "documented",
        sources: ["https://www.kimi.ai/help/getting-started/overview"],
        note: "Opens the Kimi web assistant.",
      },
      desktop: {
        url: "kimi-work://home",
        behavior: "launch",
        evidence: "verified",
        sources: [
          "https://www.kimi.com/en/products/download",
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45479309480/job/138747843316",
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45469092283/job/138711836543",
        ],
        note: "Stock links in signed Kimi 3.2.28 opened Work behind sign-in on Windows and Apple Silicon macOS.",
      },
      ios: {
        url: kimiMobile,
        behavior: "handoff",
        evidence: "source",
        sources: ["https://kimi.onelink.me/.well-known/apple-app-site-association", kimiMobile, iosAssociationCheck, physicalIosMuseGrokKimi],
        note: "Associated with Kimi for iOS. Safari on iPhone without the app opened Moonshot AI’s native App Store listing.",
      },
      android: {
        url: "kimi://page/chat",
        launchUrl: kimiMobile,
        behavior: "draft",
        evidence: "source",
        sources: ["https://www.kimi.com/download", "https://kimi.onelink.me/.well-known/assetlinks.json", kimiMobile],
        fields: { prompt: "prompt" },
        required: ["prompt"],
        query: { create_new: "true", auto_send: "false" },
        experimental: true,
        note: "The blank HTTPS link opened Kimi 3.1.5 on Android 16 through verified App Links. The experimental prompt link reached first-launch consent. Visible prefill remains unverified.",
      },
    },
  },
  "kimi-code": {
    name: "Kimi Code",
    home: "https://www.kimi.com/code",
    description: "Moonshot AI’s standalone coding agent",
    routes: {
      web: kimiCodeBrowserRoute,
      desktop: {
        url: "kimi-code://open",
        behavior: "launch",
        evidence: "verified",
        sources: [
          "https://www.kimi.com/code/docs/en/kimi-code-cli/reference/kimi-command.html#kimi-app",
          `${kimiCodeTag}/apps/desktop/src/main/app/deep-link.ts`,
          `${kimiCodeTag}/apps/desktop/electron-builder.config.cjs`,
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45443027619",
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45462207481/job/138687549013",
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45462737149/job/138689443148",
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45465703943/job/138699902296",
        ],
        fields: { directory: "root" },
        required: ["directory"],
        query: { new: "1" },
        note: "Opens an absolute local directory with a fresh draft. Kimi Code 1.4.3 selected the requested workspace on Ubuntu, macOS, and Windows. The Windows cold launch showed a blank composer after approving the empty scratch project.",
      },
      ios: kimiCodeBrowserRoute,
      android: kimiCodeBrowserRoute,
    },
  },
  zcode: {
    name: "ZCode",
    home: "https://zcode.z.ai/",
    description: "Z.ai’s coding client",
    routes: {
      web: zcodeRemoteRoute,
      ios: zcodeRemoteRoute,
      android: zcodeRemoteRoute,
      desktop: {
        url: "zcode://workspace/open",
        behavior: "launch",
        evidence: "verified",
        sources: [
          "https://zcode.z.ai/en",
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45443909533",
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45450238281",
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45466986353/job/138704399939",
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45542872067/artifacts/14989484168",
          "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/zcode-macos-412-workspaces/proof.json",
          "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/zcode-windows-412-warm-workspace/proof.json",
          "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/zcode-windows-arm64-412-workspace-review/proof.json",
        ],
        fields: { directory: "path" },
        required: ["directory"],
        note: "Signed ZCode 4.1.2 selected the requested folder in the composer on macOS and after a warm link on Windows x64. The same release showed the exact folder review on Windows ARM64. ZCode 4.0.0 showed that review on Ubuntu.",
      },
    },
  },
  "t3-code": {
    name: "T3 Code",
    home: "https://t3.codes/",
    description: "Open-source coding-agent client",
    routes: {
      web: {
        ...t3Route,
        url: "https://app.t3.codes/new",
        behavior: "handoff",
        serverBehavior: "draft",
        fields: { ...t3Route.fields, server: "" },
        sources: [
          ...t3Route.sources,
          "https://github.com/pingdotgg/t3code/blob/v0.1.11/docs/user/remote-access.md",
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45480052812/job/138750432372",
          t3AndroidAppLinkProof,
          t3AndroidColdAppLinkProof,
        ],
        note: "Leave the server blank for T3’s hosted chooser. After pairing to a self-hosted server, drafts opened directly after a Chromium restart with T3 Code 0.1.11. A repository link selected an existing matching project. With a thread and environment ID, the hosted chooser offers to open that thread. Verified Android App Links also opened the paired app directly from a cold start.",
      },
      desktop: {
        ...t3Route,
        url: "t3code://new",
        evidence: "verified",
        sources: [
          ...t3Route.sources,
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45440501819/job/138609961589",
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45440877037/job/138611312447",
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45483428887/artifacts/14962886811",
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45545419949/artifacts/14991571861",
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45549179939/artifacts/14992138379",
          "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/t3-windows-013-saved-thread/proof.json",
          "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/t3-macos-013-saved-thread/proof.json",
          "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/t3-macos-013-saved-thread/cold-proof.json",
          "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/t3-linux-013-saved-thread/cold-stock-runtime.json",
        ],
        note: "New drafts passed on macOS, Ubuntu, and Windows. T3 Code 0.1.13 opened the exact saved-thread draft from cold launches on all three, including stock XDG/GIO on Ubuntu 24.04. Warm macOS and Windows runs also reopened the thread without a draft.",
      },
      ios: {
        ...t3Route,
        url: "t3code://new",
        evidence: "verified",
        sources: [...t3Route.sources, "https://github.com/pingdotgg/t3code/tree/67c442a17e6e5d6c9f768714820cecb5f15d4f9b/apps/mobile"],
        note: "Exact unsent draft verified in a 2.3.0 Release build on the iOS 26.4 simulator after pairing to a connected environment.",
      },
      android: {
        ...t3Route,
        url: "t3code://new",
        evidence: "verified",
        sources: [
          ...t3Route.sources,
          "https://github.com/pingdotgg/t3code/releases/tag/v0.1.12-nightly.20261123.5165",
          "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/t3-android-existing-thread-native-arm/proof.json",
          t3AndroidAppLinkProof,
          t3AndroidColdAppLinkProof,
        ],
        note: "New-thread draft verified in the signed 2.3.0 beta on Android 16. Signed build 823 opened an existing thread with and without an unsent draft in a native ARM64 Android 15 container. After domain verification, the same HTTPS links opened the exact thread from cold starts in Play-signed internal build 825.",
      },
    },
  },
  opencode: {
    name: "OpenCode",
    home: "https://opencode.ai/",
    description: "Open-source coding agent",
    routes: {
      web: {
        url: "http://localhost:4096",
        behavior: "launch",
        evidence: "verified",
        sources: [
          "https://opencode.ai/docs/cli/web/",
          `${openCodeDesktopTag}/packages/app/src/shell/routes/routes.tsx`,
          `${openCodeDesktopTag}/packages/app/src/shell/routes/session.ts`,
          `${openCodeTag}/packages/app/src/app.tsx#L636`,
        ],
        fields: { directory: "", server: "", session: "" },
        required: ["server"],
        note: "Enter the OpenCode server origin. A session ID or copied browser URL from the same server opens a saved OpenCode 2.x session. The optional 1.x project directory applies when the session is blank.",
      },
      desktop: {
        url: "opencode://new-session",
        launchUrl: "opencode://",
        behavior: "confirm",
        evidence: "verified",
        sources: [
          "https://github.com/anomalyco/opencode/blob/v2.4.3/packages/app/src/shell/deep-links/deep-links.tsx",
          "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/opencode-linux-243-project-review/proof.json",
          `${openCodeDesktopTag}/packages/app/src/shell/deep-links/deep-links.ts`,
          `${openCodeDesktopTag}/packages/app/src/shell/deep-links/machine.ts`,
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45441299990",
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45476049765/job/138736464339",
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45461928704/job/138686555105",
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45463426685/job/138691873897",
          "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/opencode-linux-arm64-242/proof.json",
        ],
        fields: { prompt: "prompt", directory: "directory" },
        required: ["directory"],
        note: "OpenCode 2.4.3 shows a folder and optional prompt review. Use Open project to populate the unsent draft. Older OpenCode versions can open the draft directly.",
      },
      ios: {
        url: "http://localhost:4096",
        behavior: "launch",
        evidence: "verified",
        sources: ["https://opencode.ai/docs/cli/web/", "https://opencode.ai/mobile", `${openCodeDesktopTag}/packages/app/src/shell/routes/session.ts`],
        fields: { server: "", session: "" },
        required: ["server"],
        note: "Opens OpenCode in a browser. Add a session ID or copied URL from the same server to open a saved OpenCode 2.x session after authenticating.",
      },
      android: {
        url: "opencode://",
        behavior: "launch",
        evidence: "verified",
        sources: [
          "https://github.com/anomalyco/opencode-android/blob/v0.8.11/feature/system/src/main/kotlin/ai/opencode/feature/system/SystemAction.kt#L48-L83",
          "https://github.com/anomalyco/opencode-android/blob/v0.8.11/feature/system/src/main/kotlin/ai/opencode/feature/system/intents/SystemSearchIndex.kt#L83-L102",
          "https://github.com/anomalyco/opencode-android/blob/v0.8.11/server/src/main/kotlin/ai/opencode/server/OpenCodePairingLink.kt",
          `${openCodeDesktopTag}/packages/schema/src/session-id.ts`,
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45679936147/artifacts/15054890187",
          "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/opencode-android-070-play/proof.json",
          "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/opencode-android-0811/scoped-link-runtime-proof.json",
          "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/opencode-android-0813/proof.json",
        ],
        fields: { session: "", mode: "", project: "project" },
        modes: ["new", "last"],
        note: "Pair the Android app first. Play-signed 0.7.0 and test-signed 0.8.11 and 0.8.13 opened saved-server sessions and project-targeted drafts. The test-signed 0.8.9 build also opened the last session.",
      },
    },
  },
  hermes: {
    name: "Hermes Agent",
    home: "https://hermes-agent.nousresearch.com/",
    description: "Nous Research’s personal agent",
    routes: {
      web: {
        url: "http://127.0.0.1:9120/",
        behavior: "launch",
        evidence: "verified",
        sources: [
          "https://hermes-agent.nousresearch.com/docs/user-guide/desktop#use-the-desktop-workspace-from-a-browser",
          "https://github.com/NousResearch/hermes-agent/blob/v0.23.4/apps/desktop/src/app/routes.ts#L204-L235",
        ],
        fields: { server: "", session: "" },
        note: "Run hermes webapp for its one-use sign-in link. Open the saved session ID or a copied session URL in the tab already signed in to your Gateway.",
      },
      desktop: {
        url: "hermes://launch",
        behavior: "launch",
        evidence: "verified",
        sources: [
          "https://hermes-agent.nousresearch.com/docs/user-guide/desktop#settings--onboarding",
          "https://hermes-agent.nousresearch.com/docs/getting-started/platform-support#build-targets-and-support-priority",
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45466169262/job/138701535869",
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45539411249/artifacts/14988233308",
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45539939818/artifacts/14988971676",
          "https://github.com/NousResearch/hermes-agent/blob/canary.20261129T161541Z-v0.23.5/apps/desktop/src/lib/hermes-open-target.ts",
          "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/hermes-native-saved-session/macos-arm64-canary-0235-remote.json",
          "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/hermes-native-saved-session/macos-arm64-canary-0235-configured.json",
        ],
        fields: { session: "" },
        note: "A blank link opens Hermes. A session ID opens its saved transcript in the connected Gateway. The 0.23.5 macOS canary opened exact saved sessions from cold and warm launches with a configured remote Gateway. Linux diagnostics opened blank sessions from an AppImage argument. Stock XDG had no Hermes handler.",
      },
      ios: hermesMobileRoute,
      android: hermesMobileRoute,
    },
  },
  openclaw: {
    name: "OpenClaw",
    home: "https://openclaw.ai/",
    description: "Self-hosted personal assistant",
    routes: {
      web: {
        url: "http://127.0.0.1:18789/",
        behavior: "draft",
        evidence: "verified",
        sources: [openClawBrowserDocs, openClawBrowserProof, openClawDashboardProof, openClawBeamDocs],
        fields: { prompt: "draft", server: "", session: "" },
        note: "Sign in to your Gateway in the same tab before opening the draft. The published Gateway opened saved chat and dashboard sessions. Desktop Chromium displayed the exact unsent dashboard draft. A blank link opens the Gateway.",
      },
      desktop: {
        url: "openclaw://agent",
        behavior: "confirm",
        evidence: "verified",
        sources: [
          "https://github.com/openclaw/openclaw/blob/v2026.11.7/apps/macos/Sources/OpenClaw/DeepLinks.swift",
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45473423005/job/138727187042",
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45476772927/job/138738941929",
          openClawMacGatewaySource,
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45491339853/job/138790178318",
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45539495631/artifacts/14988856688",
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45539535621/artifacts/14988891540",
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45517891382/artifacts/14978123936",
          "https://github.com/lalalune/agent-deeplinks/blob/main/research/evidence/openclaw-windows-edge-dashboard/README.md",
        ],
        fields: { prompt: "message", server: "", gatewayName: "" },
        serverBehavior: "confirm",
        serverSource: openClawMacGatewaySource,
        required: ["prompt"],
        launchUrl: "openclaw://dashboard",
        promptLimit: 240,
        promptLimitUnit: "grapheme",
        note: "On macOS, Run confirmation showed the exact message with a connected Gateway, and HTTPS addresses opened Add Gateway. The Linux 2026.11.9 AppImage opened the connected Dashboard on cold and warm launch after first-run registration. The DEB drops the link. On Windows, the cold link opened the connected Dashboard in signed Edge after pairing the Hub.",
      },
      ios: {
        url: "openclaw://agent",
        behavior: "confirm",
        evidence: "verified",
        sources: [
          "https://github.com/openclaw/openclaw/blob/v2026.11.8/apps/ios/Sources/Model/NodeAppModel.swift",
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45448771787/job/138639754996",
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45454334627/job/138659607326",
          "https://github.com/lalalune/agent-deeplinks/actions/runs/45465579013/job/138699488297",
          openClawIosGatewaySource,
        ],
        fields: { prompt: "message", server: "" },
        serverBehavior: "confirm",
        serverSource: openClawIosGatewaySource,
        required: ["prompt"],
        launchUrl: "openclaw://dashboard",
        promptLimit: 240,
        promptLimitUnit: "grapheme",
        note: "The blank link opens native Overview. With a paired Gateway, the prompt link showed the exact message and Run confirmation in a source-built OpenClaw 2026.11.8 app on an iOS 27.2 simulator. A Gateway address stages the host, port, and TLS for review.",
      },
      android: {
        url: "http://127.0.0.1:18789/",
        behavior: "draft",
        evidence: "verified",
        sources: [
          openClawBrowserDocs,
          openClawBeamDocs,
          openClawBrowserProof,
          openClawDashboardProof,
          "https://docs.openclaw.ai/platforms/android",
          "https://github.com/openclaw/openclaw/actions/runs/45245551289/artifacts/14856936529",
          "https://github.com/openclaw/openclaw/releases/tag/v2026.8.2",
        ],
        fields: { prompt: "draft", server: "", session: "" },
        required: ["server"],
        note: "Sign in to the Gateway in the same browser tab. An authenticated Pixel Chromium profile showed the exact unsent chat and dashboard drafts. The Play 2026.11.70 bundle has no native browser handler. Android 16 also found none in the standalone 2026.8.2 APK.",
      },
    },
  },
} as const satisfies Record<string, Omit<Agent, "id">>;

export type AgentId = keyof typeof catalog;

const ids = Object.keys(catalog) as AgentId[];
type CatalogAgent = Agent & { readonly id: AgentId };
const agentEntries = ids.map((id): [AgentId, CatalogAgent] => [id, { id, ...catalog[id] }]);

export const agents: Readonly<Record<AgentId, CatalogAgent>> =
  Object.freeze(Object.fromEntries(agentEntries) as Record<AgentId, CatalogAgent>);

export function getAgent(agent: AgentId): Agent {
  return agents[agent];
}

export function getAgentRoute(agent: AgentId, platform: Platform): AgentRoute | null;
export function getAgentRoute(agent: AgentId, platform: Platform, action: AgentActionId): AgentActionRoute | null;
export function getAgentRoute(agent: AgentId, platform: Platform, action?: AgentActionId): AgentRoute | AgentActionRoute | null;
export function getAgentRoute(agent: AgentId, platform: Platform, action?: AgentActionId): AgentRoute | AgentActionRoute | null {
  if (action !== undefined) return getActionDefinition(agent, platform, action) ?? null;
  if (!Object.hasOwn(agents, agent)) return null;
  const routes = agents[agent].routes;
  return Object.hasOwn(routes, platform) ? routes[platform] ?? null : null;
}
