# agent-deeplinks

**Agents are the new frontend.** Open your app directly inside ChatGPT, Claude, Cursor, Codex, GitHub Copilot, and more with a single deep link.

[deeplinks.fun](https://deeplinks.fun) · [npm](https://www.npmjs.com/package/agent-deeplinks) · [Device and browser coverage](research/README.md#device-and-browser-coverage) · [Research notes](research/README.md)

<p>
  <a href="https://chatgpt.com/?q=tell%20me%20about%20deeplinks.fun&disable_auto_send=1&no_universal_links=1"><img src="assets/readme-buttons/chatgpt.svg" height="36" alt="ChatGPT" /></a>
  <a href="https://claude.ai/new?q=tell%20me%20about%20deeplinks.fun"><img src="assets/readme-buttons/claude.svg" height="36" alt="Claude" /></a>
  <a href="https://claude.ai/duet#no_universal_links"><img src="assets/readme-buttons/claude-duet.svg" height="36" alt="Claude Duet" /></a>
  <a href="https://cursor.com/link/prompt?text=tell%20me%20about%20deeplinks.fun"><img src="assets/readme-buttons/grok-build.svg" height="36" alt="Grok Build" /></a>
  <a href="https://claude.ai/code/new?q=tell%20me%20about%20deeplinks.fun"><img src="assets/readme-buttons/claude-code.svg" height="36" alt="Claude Code" /></a>
  <a href="https://github.com/copilot/app/launch?open=ghapp%3A%2F%2Fsession%2Fnew%3Fprompt%3Dtell%2520me%2520about%2520deeplinks.fun"><img src="assets/readme-buttons/github-copilot.svg" height="36" alt="GitHub Copilot" /></a>
  <a href="https://gemini.google.com/app?q=tell%20me%20about%20deeplinks.fun"><img src="assets/readme-buttons/gemini.svg" height="36" alt="Gemini" /></a>
  <a href="https://www.perplexity.ai/search?q=tell%20me%20about%20deeplinks.fun&s=o"><img src="assets/readme-buttons/perplexity.svg" height="36" alt="Perplexity" /></a>
  <a href="https://grok.com/?q=tell%20me%20about%20deeplinks.fun&stay_in_browser=true"><img src="assets/readme-buttons/grok.svg" height="36" alt="Grok" /></a>
  <a href="https://app.t3.codes/new?prompt=tell%20me%20about%20deeplinks.fun"><img src="assets/readme-buttons/t3-code.svg" height="36" alt="T3 Code" /></a>
  <a href="https://cursor.com/grok-bot/link/v1/prompt?text=tell%20me%20about%20deeplinks.fun"><img src="assets/readme-buttons/grok-bot.svg" height="36" alt="Grok Bot" /></a>
  <a href="https://www.meta.ai/?prompt=tell%20me%20about%20deeplinks.fun"><img src="assets/readme-buttons/meta-ai.svg" height="36" alt="Meta AI" /></a>
  <a href="https://chatgpt.com/codex"><img src="assets/readme-buttons/codex.svg" height="36" alt="Codex" /></a>
  <a href="https://antigravity.google.com/remote"><img src="assets/readme-buttons/antigravity.svg" height="36" alt="Antigravity" /></a>
  <a href="https://www.kimi.ai/"><img src="assets/readme-buttons/kimi.svg" height="36" alt="Kimi" /></a>
  <a href="https://code-rc.kimi.ai/"><img src="assets/readme-buttons/kimi-code.svg" height="36" alt="Kimi Code" /></a>
  <a href="https://muse.ai/chat?nr=1"><img src="assets/readme-buttons/meta-muse.svg" height="36" alt="Meta Muse" /></a>
  <a href="https://zcode.z.ai/remote/v4?app_version=4.0.0"><img src="assets/readme-buttons/zcode.svg" height="36" alt="ZCode" /></a>
  <a href="https://deeplinks.fun"><img src="assets/readme-buttons/openclaw.svg" height="36" alt="OpenClaw" /></a>
  <a href="https://deeplinks.fun"><img src="assets/readme-buttons/opencode.svg" height="36" alt="OpenCode" /></a>
  <a href="https://deeplinks.fun"><img src="assets/readme-buttons/hermes.svg" height="36" alt="Hermes Agent" /></a>
</p>

Try Desktop & Mobile native links (`claude://`, `cursor://`, `codex://`, `ghapp://`, `openclaw://`, `opencode://`, `hermes://`) live at **[deeplinks.fun](https://deeplinks.fun)** — GitHub strips non-HTTPS URI schemes in READMEs.

## Install

Install the latest GitHub release with npm.

```sh
npm install https://github.com/SlopDotCash/deeplinks.fun/releases/latest/download/agent-deeplinks.tgz
```

To use the version currently published to the npm registry, run `npm install agent-deeplinks`.

The [GitHub release ZIP](https://github.com/SlopDotCash/deeplinks.fun/releases/latest/download/agent-deeplinks.zip) includes the npm tarball, SVGs, and static shadcn/ui demo. The playground offers icon-only and labeled buttons. Workspace and self-hosted examples accept your folder or server address.

## Quick start

Works in any TypeScript or JavaScript project, with no React required:

```ts
import { getAgentLink, getAgentRoute, getAgentIcon } from "agent-deeplinks"

const url = getAgentLink("claude", "desktop", {
  prompt: "tell me about deeplinks.fun",
})
// => "claude://claude.ai/new?q=tell%20me%20about%20deeplinks.fun"

const route = getAgentRoute("claude", "desktop") // fields, behavior, evidence, sources
const icon = getAgentIcon("claude") // data:image/svg+xml,...
```

- `getAgentLink(agent, platform, options)` returns a URL string, or `null` if the route is unavailable, inputs are invalid, or an opt-in is required.
- Platforms: `"web" | "desktop" | "ios" | "android" | "cli" | "vscode"`.
- Opt-in flags: pass `allowExperimental: true` for unconfirmed prompt routes (`claude`, `gemini`, `grok`, `meta-ai`, `kimi` Android) and `allowSend: true` for routes that auto-submit (`perplexity`).
- Helpers: `browserOnly: true` appends `#no_universal_links` on supported web routes; `getHermesSkillLink("official/security/1password")` builds Hermes Desktop skill installs; `getOpenCodeAndroidPairingLink(url)` converts OpenCode CLI and in-app Copy/Share pairing URLs to `opencode://pair`.

On Android, Claude's default link opens the installed app through its HTTPS App Link. Use `shared-chat` for a public Claude share.

On the Playground's **Mobile** tab, choose **Install** for ChatGPT or Claude to open the store listing for your platform. In the SDK, use `getAgentLink("chatgpt", platform, { action: "install" })` or the same action with `"claude"`. The `"codex"` and `"claude-code"` IDs open the store listing for their respective host apps. [ChatGPT mobile installation](https://help.openai.com/en/articles/20001723-using-the-new-experience-in-the-chatgpt-mobile-app#install-the-app-and-sign-in) · [Claude for iOS](https://support.claude.com/en/articles/9266462-install-claude-for-ios) · [Claude for Android](https://support.claude.com/en/articles/9612887-install-claude-for-android)

### Connect a T3 Code mobile environment

Choose **T3 Code → Install** or pass `{ action: "install" }` to `getAgentLink("t3-code", platform, options)` for the official App Store or Google Play listing. [T3 Code downloads](https://t3.codes/download)

Choose **T3 Code → Add environment** on iOS or Android to open the setup form. Enter your environment address and pairing code in T3 Code.

```ts
getAgentLink("t3-code", "ios", { action: "add-environment" })
```

### Existing desktop chats

Choose **Existing chat** for Claude, ChatGPT, or Codex in the desktop playground. Use the UUID from a Claude conversation URL. ChatGPT and Codex also accept the link from **Copy chat deep link**, including the owning host ID for an SSH chat. The desktop app needs access to the chat and its connection. [Claude desktop links](https://support.claude.com/en/articles/14729294-open-claude-desktop-with-a-link) · [ChatGPT desktop commands](https://learn.chatgpt.com/docs/reference/commands#deep-links) · [Codex SSH test](research/evidence/codex-copied-remote-thread/native-ssh-reopen-proof.json)

```ts
const chatId = "12345678-1234-4234-9234-123456789abc"
getAgentLink("claude", "desktop", { session: chatId })
getAgentLink("codex", "desktop", { session: `codex://threads/${chatId}` })
```

### Saved Claude destinations

Choose **Claude → Existing chat**, **Project**, or **Cowork session** in the playground. Paste the UUID or session ID, or a link copied from Claude. The recipient needs access to the destination. Claude Desktop has native chat and project links. Cowork saved-session links use the HTTPS viewer on web and mobile. [Claude Desktop links](https://support.claude.com/en/articles/14729294-open-claude-desktop-with-a-link) · [Cowork across devices](https://support.claude.com/en/articles/15520349-use-claude-cowork-on-web-desktop-and-mobile)

```ts
getAgentLink("claude", "desktop", { action: "project", target: projectUrl })
getAgentLink("claude", "ios", { action: "cowork-session", target: coworkUrl })
```

### Open a ChatGPT project

Choose **ChatGPT project** on Web or Mobile and paste the project URL or `g-p-…` ID. Web requests that the link stay in the browser on iOS. The recipient needs a ChatGPT account with access to the project. [ChatGPT projects](https://help.openai.com/en/articles/10169521-projects-in-chatgpt)

```ts
getAgentLink("chatgpt", "ios", { action: "project", target: projectUrl })
```

### Open Grok Explore

Choose **Grok Explore** on Web or Mobile. Select Suggested for the gallery home or a category such as Apps, Docs, or Plugins. [Grok Explore](https://grok.com/explore)

```ts
getAgentLink("grok", "web", { action: "explore", target: "apps" })
```

### Open an existing cloud task or session

Choose **Codex → Cloud task** or **Claude Code → Cloud session** on Web, iOS, or Android. Use the task or session ID, or paste its URL. Sign in to the account that can access the task or session. On Web, the playground requests that the link stay in the browser. [Codex cloud](https://chatgpt.com/codex) · [Claude Code session links](https://code.claude.com/docs/en/claude-code-on-the-web#output)

Choose **Claude Code → Projects** or **Claude Code → Scheduled** on Web, iOS, or Android. Use `getAgentLink("claude-code", platform, { action: "projects" })` for the cloud Projects list and `action: "scheduled-tasks"` for the cloud Scheduled list. Both depend on your Claude plan and organization settings. [Claude Code Projects](https://code.claude.com/docs/en/claude-projects) · [Claude Code Scheduled](https://code.claude.com/docs/en/routines)

```ts
getAgentLink("codex", "web", { task: "task_example", browserOnly: true })
getAgentLink("claude-code", "ios", { session: "https://claude.ai/code/cse_example" })
```

### Open a Codex Desktop workspace draft

Choose **Codex → Workspace draft** under Desktop. Enter an absolute local workspace path, a Git remote URL to match against existing workspaces, or both. Codex checks the existing local path first. The draft stays unsent. [Codex Desktop chat links](https://learn.chatgpt.com/docs/reference/commands#chats)

```ts
getAgentLink("codex", "desktop", {
  path: "/absolute/path/to/project",
  originUrl: "git@github.com:owner/project.git",
  prompt: "Review this workspace.",
})
```

### Claude Code desktop workspaces

Choose **Claude Code → Workspace link** in the desktop playground to try a local folder or SSH target. Claude Code asks you to review the destination. The prompt stays unsent.

```ts
getAgentLink("claude-code", "desktop", {
  folder: "/absolute/path/to/project",
  prompt: "Review this workspace.",
})

getAgentLink("claude-code", "desktop", {
  sshHost: "dev@build.example.test",
  sshPort: "2222",
  sshFolder: "~/project",
  prompt: "Review this workspace.",
})
```

### Open a Claude Cowork draft

Under **Desktop**, choose **Claude → Cowork draft**. You can prefill a prompt and attach multiple absolute folder or file paths. Claude asks you to confirm each folder. [Claude Desktop deep links](https://support.claude.com/en/articles/14729294-open-claude-desktop-with-a-link)

```ts
getAgentLink("claude", "desktop", {
  action: "cowork",
  prompt: "Review these notes.",
  folders: ["/absolute/path/to/docs", "/absolute/path/to/research"],
  files: ["/absolute/path/to/notes.md", "/absolute/path/to/outline.md"],
})
```

### Open a terminal or VS Code draft

Under **Desktop** in the playground, choose **Claude Code → Terminal**, **Claude Code → VS Code**, or **GitHub Copilot → VS Code Agents**. Claude Code Terminal takes a local directory or a GitHub repository slug. The VS Code extension can reopen a session from the open workspace. VS Code Agents requires a draft prompt in VS Code 1.148.0 and accepts an optional workspace folder URI. The prompts stay unsent. [Claude Code terminal links](https://code.claude.com/docs/en/deep-links) · [Claude Code extension](https://code.claude.com/docs/en/vs-code#launch-a-vs-code-tab-from-other-tools) · [VS Code Agents draft links](https://code.visualstudio.com/docs/configure/command-line#_prepare-a-new-agent-session-draft) · [VS Code 1.148.0 parser tests](https://github.com/microsoft/vscode/blob/661626d0e72f97806550790a98fb87116c9db825/src/vs/platform/window/test/common/window.test.ts#L77)

```ts
getAgentLink("claude-code", "cli", {
  cwd: "/absolute/path/to/project",
  prompt: "Review this workspace.",
})
getAgentLink("claude-code", "vscode", { prompt: "Review this workspace." })
getAgentLink("github-copilot", "vscode", {
  workspace: "file:///absolute/path/to/project",
  prompt: "Review this workspace.",
})
```

### Open Codex Desktop settings

Choose **Codex → Settings section** under Desktop in the playground. Select General, Browser, Google Chrome, or a connections destination. Pass the same settings section as `target` to build the link in your app. [Codex settings links](https://learn.chatgpt.com/docs/reference/commands#settings)

```ts
getAgentLink("codex", "desktop", { action: "settings" })
getAgentLink("codex", "desktop", {
  action: "settings",
  target: "connections/ssh",
})
```

Choose **Codex → Add SSH host** and use an alias from `~/.ssh/config`. The link adds the host with automatic connection disabled and opens SSH settings. The tested macOS build also added an unknown alias as a disconnected entry. [Codex SSH links](https://learn.chatgpt.com/docs/app/commands#settings) · [Native test](research/evidence/codex-ssh-add/proof.json)

```ts
getAgentLink("codex", "desktop", { action: "add-ssh-host", target: "build-box" })
```

### Download Antigravity and open IDE files

Use **Antigravity → Download desktop app** under Web or Desktop to open Google’s Antigravity App download section. In the SDK, use `getAgentLink("antigravity", "desktop", { action: "install" })`. [Antigravity App downloads](https://antigravity.google/download/#antigravity-2)

Choose **Antigravity → IDE file or folder** under Desktop in the playground. Enter the absolute path to a file, folder, or workspace on this computer. The standalone IDE may ask for confirmation before opening it. [Google Antigravity downloads](https://antigravity.google/download?app=antigravity-ide)

```ts
getAgentLink("antigravity", "desktop", {
  action: "ide-open",
  target: "/home/example/project/README.md:12:8",
})
// antigravity-ide://file/home/example/project/README.md%3A12%3A8
```

Append `:line:column` to a file path to position the cursor. [Antigravity IDE runtime proof](research/evidence/antigravity-ide-local-file/linux-cursor-position.json)

### OpenClaw Gateway sessions

On Mobile, choose **OpenClaw → Install** to open the official store listing for iOS or Android. Pass `{ action: "install" }` to `getAgentLink("openclaw", platform, options)` to use the same destination in your app. [iOS setup](https://docs.openclaw.ai/platforms/ios) · [Android setup](https://docs.openclaw.ai/platforms/android)

Choose **Configure OpenClaw** in the Web or Android playground and enter your Gateway address. Sign in to the Gateway in the same tab, then go back and paste a session link copied from OpenClaw. You can add an unsent draft to a Chat or Dashboard session. Use Focus and Beam links with an empty draft. [OpenClaw URL guide](https://docs.openclaw.ai/web/urls) · [Live playground](https://deeplinks.fun/)

On Desktop, choose **OpenClaw → Mac Gateway** to stage an HTTPS Gateway address and optional display name in the Mac app. Review both fields in **Add Gateway**, then choose **Connect**. [OpenClaw Mac Gateway guide](https://docs.openclaw.ai/platforms/mac/remote#open-the-mac-app-from-a-website)

```ts
getAgentLink("openclaw", "desktop", {
  server: "https://gateway.example.com/operator/",
  gatewayName: "Research",
})
// openclaw://gateway/add?url=https%3A%2F%2Fgateway.example.com%2Foperator%2F&name=Research
```

### Install Hermes Desktop

Choose **Hermes Agent → Get desktop app** on Web or Desktop to open Nous Research’s installer page for macOS, Windows, and Linux. The SDK action is `getAgentLink("hermes", platform, { action: "install" })`. [Hermes Desktop downloads](https://hermes-agent.nousresearch.com/desktop)

### Hermes saved sessions

Sign in to Hermes. In the same browser tab, open the playground and select **Hermes Agent → Saved session** on Web or **Configure Hermes Agent** on Mobile. Paste the saved session URL from your browser. If you have a session ID, enter the Gateway address on Mobile or use the default local Gateway on Web. The one-use sign-in URL is for Hermes itself. [Hermes Web Access guide](https://hermes-agent.nousresearch.com/docs/user-guide/desktop#open-it-from-your-phone-or-another-computer)

```ts
getAgentLink("hermes", "web", {
  server: "https://hermes.example.com/",
  session: "20261127_222101_a1b2c3",
})
// https://hermes.example.com/#/20261127_222101_a1b2c3
```

On **Desktop**, select **Hermes Agent → Saved session** and enter the session ID. Connect Hermes Desktop to the Gateway that owns that session. Continuing the conversation requires a configured model.

**Hermes Agent → MCP review** opens the desktop confirmation dialog for one MCP server. Use `getAgentLink("hermes", "desktop", { action: "mcp-install", target: "my-server", config: JSON.stringify({ url: "https://example.com/mcp" }) })`. Hermes accepts either an HTTP URL or a stdio command configuration, up to 32 KiB of JSON. The link contains the configuration, so share configurations that contain no secrets. [Hermes MCP link reference](https://hermes-agent.nousresearch.com/docs/reference/mcp-config-reference#add-to-hermes-link)

```ts
getAgentLink("hermes", "desktop", { session: "20261127_222101_a1b2c3" })
// hermes://open/20261127_222101_a1b2c3
```

### OpenCode browser sessions and desktop drafts

On **Web** or **Mobile → iOS**, choose **Configure OpenCode**. Enter your OpenCode 2.x server origin and paste a session ID or copy the session's address from your browser. Sign in to that server in the browser where you open the link. On **Desktop**, choose **OpenCode → project draft** to open a local folder with an optional unsent prompt, or choose **project folder** for the folder-only link. OpenCode 2.4.3 displays the folder and any prompt preview before **Open project**. [OpenCode Web guide](https://opencode.ai/docs/cli/web/) · [Live playground](https://deeplinks.fun/)

```ts
getAgentLink("opencode", "desktop", { action: "project", target: "/absolute/path/to/project" })
```


```ts
getAgentLink("opencode", "web", {
  server: "https://code.example.com",
  session: "ses_example",
})

getAgentLink("opencode", "desktop", {
  directory: "/absolute/path/to/project",
  prompt: "Review this project",
})
```

OpenCode Desktop 2.4.4 and later can also reopen a saved session. In the Desktop Playground choose **OpenCode → Saved session** and enter its session ID or a desktop link. OpenCode looks for the session on its built-in server first, then on its other connected servers. [OpenCode’s desktop link handler](https://github.com/anomalyco/opencode/blob/v2.4.4/packages/app/src/shell/deep-links/deep-links.tsx)

```ts
getAgentLink("opencode", "desktop", { action: "existing-chat", target: "ses_example" })
// opencode://session/ses_example
```

### OpenCode on iPhone

Choose **Mobile → OpenCode → Install** in the Playground, or use `getAgentLink("opencode", platform, { action: "install" })` with iOS or Android. The iPhone app requires iOS 26 or later. The companion app connects to a reachable OpenCode 2.x server. Use `opencode pair` to get a one-time connection link. [OpenCode Mobile](https://opencode.ai/mobile) · [App Store](https://apps.apple.com/us/app/opencode/id6788226734) · [Google Play](https://play.google.com/store/apps/details?id=ai.opencode.mobilecode)

### OpenClaw public transcripts

Use **OpenClaw → Shared chat** in the web or mobile Playground with the URL from **Copy public link**. The link opens the transcript while public access is enabled on the Gateway. [OpenClaw public transcripts](https://docs.openclaw.ai/web/urls#public-session-transcripts)

Use **OpenClaw → Session preview** with the URL from **Advanced → Copy details → Preview link**, or pass it as `target` with `action: "session-preview"`. The generic preview links to the underlying chat or dashboard with its existing access requirements. [OpenClaw social previews](https://docs.openclaw.ai/web/urls#social-previews)

### OpenCode on Android

In the Android playground, choose **OpenCode → Server pairing** and enter a link from `opencode pair` or OpenCode's **Copy/Share** action. OpenCode shows a confirmation before pairing. [OpenCode pairing guide](https://opencode.ai/docs/cli/commands#pair)

Pair a server in OpenCode first. Use the Android app's **Copy Session ID** action to open a saved session on the active server. If your integration already has the full Android AppSearch URI, pass it as `session` to preserve the saved server. For a blank draft in a specific project on the active server, pass its `id` from that server's `GET /api/project` response as `project` with `mode: "new"`. [OpenCode API](https://opencode.ai/docs/api#project.list) · [Android link research](research/coding-agents.md#opencode) · [Live playground](https://deeplinks.fun/)

```ts
getAgentLink("opencode", "android", { session: "ses_fixture" })
// opencode://session/ses_fixture

getAgentLink("opencode", "android", {
  session: "opencode://session/ses_fixture?server=676517cbf8eb",
})
// opencode://session/ses_fixture?server=676517cbf8eb

getAgentLink("opencode", "android", { mode: "new", project: "prj_fixture" })
// opencode://new-session?project=prj_fixture
```

## Apps, plugins, MCP & skills

Beyond chat drafts, `agent-deeplinks` builds action links for plugin apps, marketplace listings, MCP installs, skills, commands, rules, shared chats, and server pairing. Discover available actions with `getAgentActions(agent, platform)` and pass `action` to `getAgentLink`:

```ts
import { getAgentActions, getAgentLink } from "agent-deeplinks"

const actions = getAgentActions("chatgpt", "web")

const appUrl = getAgentLink("chatgpt", "web", {
  action: "app",
  target: "plugin_asdk_app_6abadab6e7d881919e7491d52c7846e8",
  tool: "cad.browse",
  appPath: "/parts/part_joystick",
})

const pluginChatUrl = getAgentLink("codex", "desktop", {
  action: "plugin-chat",
  target: "openai-developers@openai-curated",
  prompt: "Find the docs for app deep links.",
})
```

See [research/plugin-links.md](research/plugin-links.md) for all supported action IDs, parameters, and provider requirements.

Use **Antigravity → Marketplace plugin** with the name or native link from a Google Marketplace card. Pass it as `target` with `action: "plugin"`. Select Desktop to keep a copied native link, or select Web, iOS, or Android to open the matching public browser card. Use `action: "skill"` for a standalone Marketplace skill link, or supply that skill name and its `marketplace`. For a skill bundled in a plugin, open the plugin’s **Skills** tab. [Google Marketplace link formats](https://antigravity.google/docs/build-plugins/#share-deep-links-to-your-plugin)

Use **Codex → Local plugin** or `getAgentLink("codex", "desktop", { action: "local-plugin", target: "my-plugin", marketplacePath: "/absolute/path/.agents/plugins/marketplace.json" })` to open a plugin in a local marketplace. Add `mode: "share"` to open the app’s share flow. The file must exist on the recipient’s computer. The `chatgpt` desktop target supports the same action. [OpenAI local plugin links](https://learn.chatgpt.com/docs/reference/commands#local-plugin)

Use **Codex → Pet review** or `getAgentLink("codex", "desktop", { action: "pet-install", target: "Dewey", imageUrl: "https://persistent.oaistatic.com/codex/pets/v1/dewey-spritesheet-v4.webp" })` to open the pet install review. You can also pass a `description` or `spriteVersionNumber: "2"`. The `chatgpt` desktop target supports the same action. [OpenAI pet install links](https://learn.chatgpt.com/docs/reference/commands#pets)

Cursor’s renamed editor and mobile app are **Grok Build**. Use `grok-build` for desktop and web prompts, the mobile inbox, and Cloud Agent links. It accepts both `cursor.com` and older `grok.com/build` Cloud Agent URLs and preserves team scope. The browser and mobile inbox use `cursor.com/agents`. Desktop review still uses `cursor://`. Existing `cursor` SDK calls keep their URL format. [Grok Build announcement](https://forum.cursor.com/t/cursor-is-now-grok-build/179623) · [Deep links](https://docs.grok.com/build/agents-window/reference/deeplinks) · [Cloud Agents](https://docs.grok.com/build/agents-window/cloud-agent)

In the Playground, paste your own **Cloud Agent**, **Origin PR**, **Shared transcript**, or **Shared Canvas** link under Grok Build. Use `shared-chat` for transcript links and `shared-canvas` for canvases. Use `pull-request` with the copied Origin URL. A regular browser handles GitHub mirrors outside the published iOS association. Viewing uses the original sharing permissions. [Shared transcripts](https://cursor.com/help/ai-features/shared-transcripts) · [Origin pull requests](https://cursor.com/docs/origin/pull-requests)

Use **Shared chat** to paste a ChatGPT, Claude, Codex, Grok, Kimi, or ZCode share link. The playground offers each provider on its supported targets and keeps Kimi's public chat example available. In your code, pass the link as `target` with `action: "shared-chat"` to `getAgentLink`. The link retains the author's sharing permissions.

Use **ZCode → Local Web workspace** after starting `zcode --web`. Copy the loopback URL printed in the terminal and pass it to `getAgentLink("zcode", "web", { action: "local-web", target: copiedUrl })` or paste it in the playground. ZCode picks an available port when you omit `--port`. [ZCode CLI distribution](https://github.com/zai-org/ZCode/blob/v4.0.0/README.en.md#zcode-cli-distribution)

Use **ZCode → Remote Control computer** for a link copied from the desktop app’s Mobile remote control panel. Pass it to `getAgentLink("zcode", platform, { action: "remote-computer", target: copiedUrl })` on web, iOS, or Android. The viewer keeps the computer target through the sign-in handoff. Connect with the same ZCode account and region as the online computer. [ZCode Remote Control](https://zcode.z.ai/en/docs/remote-control)

Use `getAgentLink("zcode", platform, { action: "manage-shares" })` to open **My shares** on web, iOS, or Android. The page defaults to English. Set `target: "zh-CN"` for Simplified Chinese. Sign in with the account that created the shares. [ZCode share management](https://github.com/zai-org/ZCode/blob/a4b4445141eb7d3b3e99eada9292775383bfc44e/docs/conversation-share-v1.md#L555-L571)

On the Playground’s **Web** tab, choose **Kimi → General Agent** or **Kimi → Agent Swarm**. In your app, use `getAgentLink("kimi", "web", { action: "agent-mode" })` for General Agent and `action: "agent-swarm"` for Agent Swarm. Both links open an empty browser composer. Swarm tasks require an eligible Kimi plan. [Kimi Agent overview](https://www.kimi.ai/help/getting-started/overview) · [Agent Swarm](https://www.kimi.ai/help/agent/agent-swarm)

Choose **Kimi → Build** or use `getAgentLink("kimi", "web", { action: "website-builder" })` to open the website builder with an empty composer and its template gallery. [Kimi Build guide](https://www.kimi.ai/help/websites/websites-overview)

Use **Kimi → Published site** with the `https://<name>.ok.kimi.link/` address from **Share → Copy Link** in Kimi Build. In your app, pass it to `getAgentLink("kimi", "web", { action: "published-app", target: copiedSiteUrl })` to open the hosted project in a browser. The same action is available on iOS and Android. [Kimi Build publishing](https://www.kimi.ai/help/websites/websites-overview) · [Browser checks](research/evidence/kimi-published-sites/proof.json)

The Web tab also links to Kimi’s dedicated Slides, Docs, Sheets, Design, Deep Research, and 3D Make tools. Use the corresponding action `slides`, `docs`, `sheets`, `design`, `deep-research`, or `3d-make` to open a tool directly. [Kimi workspace checks](research/evidence/kimi-web-tools/proof.json)

Choose **Kimi → Plugins** or **Kimi → Skill Store** on Web, iOS, or Android. Use `getAgentLink("kimi", platform, { action: "marketplace" })` for Plugins and `action: "skills"` for the Skill Store. Kimi asks signed-out visitors to sign in at the catalog URL. [Kimi Plugins](https://www.kimi.ai/features/plugins) · [Kimi Skills](https://www.kimi.ai/features/skills) · [Browser and Android checks](research/evidence/kimi-catalogs/proof.json)

Use **Kimi → Explore Kimi+** to browse public assistants, or paste an assistant link under **Kimi+ assistant**. In your app, use `action: "assistant-gallery"` for the English gallery, add `target: "zh"` for Simplified Chinese, or use `action: "assistant"` with the assistant URL or ID. The links are available on Web, iOS, and Android. [Kimi+ gallery](https://www.kimi.com/kimiplus-square/en)

Use **Kimi Code → Remote Control device or session** for a link copied from Kimi Code Desktop, `kimi rc`, or the CLI’s `/remote-control` command. Pass it to `getAgentLink("kimi-code", platform, { action: "remote-computer", target: copiedUrl })` on web, iOS, or Android. Sign in with the same Kimi account and region as the host. [Kimi Code Remote Control](https://www.kimi.com/code/docs/en/kimi-code-cli/guides/remote-control.html)

Use **Kimi Code → Saved session** for a local session link copied from the stable Kimi Code Desktop 1.6.0 or later. Pass the link or its session ID to `getAgentLink("kimi-code", "desktop", { action: "existing-chat", target: copiedUrl })`. The app opens a session already present in its local store. [Kimi Code Desktop release](https://github.com/MoonshotAI/kimi-code/releases/tag/kimi-code-desktop%401.6.0)

Use **Grok Bot → Public Page** to open a shared Page in a desktop or mobile browser. In your code, call `getAgentLink("grok-bot", "web", { action: "bot-page", target: copiedPageUrl })` with the full `https://<name>.pages.grok.bot/` address from Grok Bot’s share menu. [Grok Bot Page sharing](https://docs.x.ai/grok-bot/files-and-results#share-a-page)

Use **Grok Bot → Marketplace** with a copied Marketplace URL or path. Set `action: "bot-marketplace"` and pass it as `target` on Web, iOS, or Android. Omit `target` for the gallery. The SDK accepts current Grok.com links and legacy x.ai Marketplace links. For the official App Store or Google Play listing, select iOS or Android and use `action: "install"`. [Bot Marketplace](https://grok.com/marketplace) · [Grok Bot mobile setup](https://docs.grok.com/grok-bot/mobile#requirements)

Use **Grok Bot → Team skill** with the link from a skill’s **Published → Copy link** menu. Pass `{ action: "skill", target: copiedLink }` to `getAgentLink("grok-bot", platform, options)`. It opens the same Cursor Marketplace destination on Web, Desktop, iOS, and Android. Viewing a team skill requires access to the publishing team. [Grok Bot team skill sharing](https://docs.grok.com/grok-bot/skills-routines-and-automations#share-a-skill-with-your-team)

Choose **Mobile → Install** for the official Grok, Grok Bot, Muse, and Kimi listings on iOS and Android, or Grok Build on iOS. The SDK uses the same links with `getAgentLink(agent, platform, { action: "install" })`. The Grok Build listing also works with the legacy `cursor` ID. On Android, Grok Build opens the Cloud Agents browser app, which you can install through Chrome. [Grok Build mobile setup](https://docs.grok.com/build/agents-window/cloud-agent/mobile) · [Muse downloads](https://ai.meta.com/muse/download/) · [Kimi downloads](https://www.kimi.com/en/products/download)

Use **Download desktop app** or **Desktop setup** on the Playground’s Web and Desktop tabs to open a provider’s installer page or platform guide. In the SDK, use `getAgentLink(agent, "desktop", { action: "install" })`. The `codex` and `claude-code` IDs open the ChatGPT and Claude desktop download pages respectively. The legacy `cursor` ID opens the Grok Build installer list. The `kimi-code` ID opens Moonshot AI’s Kimi Code Desktop downloads. [Download and setup verification](research/evidence/official-desktop-install-actions/proof.json) · [Kimi Code installers](https://www.kimi.com/code/docs/en/kimi-code-desktop/help.html#which-installer-should-i-download)

Use **Grok Bot → Settings** on desktop to open a pane such as Appearance. Pass a supported Settings ID or the app’s copied link to `getAgentLink("grok-bot", "desktop", { action: "settings", target: "appearance" })`. [Grok Bot settings](https://docs.x.ai/grok-bot/settings-and-notifications)

Use **Grok → Imagine post** to open a shared creation. Pass the copied Imagine post link or its UUID to `getAgentLink("grok", "web", { action: "imagine-post", target: copiedPostUrl })`. Use `"ios"` or `"android"` to request a handoff to the installed app. [Public Imagine example](https://grok.com/imagine/post/8d29841d-c4d9-4029-88e0-341a1c7dc019)

Use **Claude → Artifact** or **Claude Code → Artifact** with a link copied from the artifact viewer. Pass `{ action: "artifact", target: copiedArtifactUrl }` to `getAgentLink("claude", platform, options)` or `getAgentLink("claude-code", platform, options)` on Web, iOS, or Android. Copied version and view information stay in the link. [Claude Artifacts](https://support.claude.com/en/articles/9547008-share-artifacts) · [Claude Code Artifacts](https://code.claude.com/docs/en/artifacts#share-an-artifact)

Use `getAgentLink("claude-duet", "web")` for Duet in the browser, or select `"ios"` or `"android"` for Anthropic’s app link. Use `{ action: "waitlist" }` for the public application form or `{ action: "install" }` on iOS and Android for the official store listings. Duet access requires an invitation and depends on your Claude plan and region. [Anthropic’s access guide](https://support.claude.com/en/articles/17631495-get-started-with-claude-duet) · [Link verification](research/evidence/claude-duet-public/proof.json)

Use **Claude → Scheduled** to open the Cowork task list. Use **Claude → Scheduled task** with the URL of one of your existing tasks. In code, call `getAgentLink("claude", "web", { action: "scheduled-task", target: copiedTaskUrl })`. The clean iOS links for saved tasks and projects use Claude’s associated domain. [Claude scheduled tasks](https://support.claude.com/en/articles/13854387-schedule-recurring-tasks-in-claude-cowork)

Use **ChatGPT → Scheduled** to open the signed-in scheduled task list. Use **ChatGPT → Shared scheduled task** with a link copied from **Scheduled → Share**. In code, call `getAgentLink("chatgpt", "web", { action: "shared-task", target: copiedTaskUrl })`. The preview lets an eligible recipient review the task before scheduling a copy. For an iPhone handoff, use `"ios"`. [OpenAI scheduled task sharing](https://help.openai.com/en/articles/7925741-sharing-conversations-and-scheduled-tasks-in-chatgpt)

Use **Grok → Published app** with a `https://<name>.grok.me/` address from Grok Build Mode. Pass it to `getAgentLink("grok", "web", { action: "published-app", target: copiedAppUrl })` to open the app in a browser. [Grok Build Mode publishing](https://x.ai/news/grok-build-for-everyone#publish-to-a-link-share-it-anywhere) · [Tiny City example](https://tiny-city.grok.me/)

Use **T3 Code → Pull request** or pass `{ action: "pull-request", target: "owner/repo#123", prompt: "Review the changes." }` to `getAgentLink("t3-code", platform, options)`. The target can also be a GitHub pull request URL. The prompt is optional. T3 Code can open a linked thread or offer a new draft for the connected project. [T3 Code pull request link parser](https://github.com/pingdotgg/t3code/blob/v0.1.13/packages/shared/src/promptLinks.ts)

Use **T3 Code → Existing thread** to open a URL from T3 Code's **Copy → Thread** menu or the mobile **Copy thread** action. Pass the same URL as `session` to `getAgentLink("t3-code", platform, options)` in your app. You can add a draft through `prompt` or use the draft already in the pasted URL. Opening the thread requires the connected environment that owns it. [T3 Code's Copy thread implementation](https://github.com/pingdotgg/t3code/pull/26290)

Use **T3 Code → Server pairing** on Desktop or Web with the **Pairing URL** or **App link** printed by `t3 pair`. In code, pass `{ action: "server-pair", target: copiedPairingLink }` to `getAgentLink("t3-code", platform, options)`. Desktop asks you to confirm the backend address. Opening the direct Web link in a signed-out browser automatically uses the one-time token. Keep issued links private. [T3 Code remote access guide](https://github.com/pingdotgg/t3code/blob/v0.1.14/docs/user/remote-access.md#pair-over-a-lan-or-private-network)

Use **Web → T3 Code → Hosted pairing review** or pass `{ action: "hosted-server-pair", target: copiedPairingLink }` to `getAgentLink("t3-code", "web", options)`. Paste a link for a reachable HTTPS backend or a hosted pairing link from T3 Code. The hosted page displays the backend address and uses the token after you choose **Add backend**. [T3 Code hosted pairing source](https://github.com/pingdotgg/t3code/blob/v0.1.14/apps/web/src/hostedPairing.ts#L71-L84)

## React & shadcn/ui

Compose `<AgentLink>` with your existing [shadcn/ui Button](https://ui.shadcn.com/docs/components/radix/button) via `asChild`:

```tsx
import { Button } from "@/components/ui/button"
import { AgentLink, AgentIcon } from "agent-deeplinks/react"

const options = { prompt: "tell me about deeplinks.fun" }

export function OpenInCodex() {
  return (
    <>
      <Button asChild variant="outline">
        <AgentLink agent="codex" platform="desktop" options={options} />
      </Button>
      <Button asChild variant="outline" size="icon">
        <AgentLink agent="codex" platform="desktop" options={options} iconOnly />
      </Button>
      <AgentIcon agent="codex" width={20} height={20} />
    </>
  )
}
```

`<AgentLink>` renders `null` for unavailable or invalid routes (and accepts the same `action` options with custom link text as `children`). Standalone SVGs are also exported directly:

```ts
import cursorIcon from "agent-deeplinks/icons/cursor.svg"
```

## Supported agents

| Agent | ID | Platforms | Native scheme |
| --- | --- | --- | --- |
| ChatGPT | `chatgpt` | `web`, `desktop`, `ios`, `android` | `codex://threads/new?mode=chat` |
| Claude | `claude` | `web`, `desktop`, `ios`, `android` | `claude://claude.ai/new` |
| Cursor (legacy SDK ID) | `cursor` | `web`, `desktop`, `ios`, `android` | `cursor://anysphere.cursor-deeplink/prompt` |
| Claude Code | `claude-code` | `web`, `desktop`, `ios`, `android`, `cli`, `vscode` | `claude://code/new`, `claude-cli://open`, `vscode://anthropic.claude-code/open` |
| Codex | `codex` | `web`, `desktop`, `ios`, `android` | `codex://new` |
| GitHub Copilot | `github-copilot` | `web`, `desktop`, `vscode` | `ghapp://session/new`, `vscode://agents/new` |
| Gemini | `gemini` | `web`, `desktop` (macOS action), `ios`, `android` | `googlegemini://`, Universal / App Links |
| Perplexity | `perplexity` | `web`, `ios` | Universal Link (`/search`) |
| Grok | `grok` | `web`, `ios`, `android` | Universal / App Links |
| Grok Build | `grok-build` | `web`, `desktop`, `ios`, `android` | `cursor://anysphere.cursor-deeplink/prompt` and the Cloud Agents inbox |
| Grok Bot | `grok-bot` | `web`, `desktop`, `ios`, `android` | `grokbot://app/v1/prompt` |
| T3 Code | `t3-code` | `web`, `desktop`, `ios`, `android` | `t3code://new` |
| OpenClaw | `openclaw` | `web`, `desktop`, `ios`, `android` | `openclaw://agent`, `openclaw://dashboard` |
| Meta AI | `meta-ai` | `web` | — |
| Antigravity | `antigravity` | `web`, `desktop`, `ios`, `android` | `antigravity://open`, `antigravity://` |
| OpenCode | `opencode` | `web`, `desktop`, `ios`, `android` | `opencode://new-session`, `opencode://` |
| Kimi | `kimi` | `web`, `desktop`, `ios`, `android` | `kimi-work://home`, `kimi://page/chat` |
| Kimi Code | `kimi-code` | `web`, `desktop`, `ios`, `android` | `kimi-code://open` |
| Meta Muse | `meta-muse` | `web`, `desktop`, `ios`, `android` | Universal Links |
| ZCode | `zcode` | `web`, `desktop`, `ios`, `android` | `zcode://workspace/open` |
| Hermes Agent | `hermes` | `web`, `desktop`, `ios`, `android` | `hermes://launch`, `hermes://skill/install` |

See [research/README.md](research/README.md) for per-platform parameters, limits, and evidence notes, and [icons/README.md](icons/README.md) for SVG sources and trademark info.

Use `getAgentLink("gemini", "desktop", { action: "launch-macos" })` to open the installed Gemini Mac app. The Playground labels this action **Gemini → Mac app**. [Native verification](research/evidence/gemini-macos-native-open/proof.json)

## Develop

```sh
npm ci
npm run dev       # run deeplinks.fun locally
npm run check     # generate icons + typecheck
npm test          # build package + run test suite
npm run build     # build package (dist/) + site (site/dist/)
```
