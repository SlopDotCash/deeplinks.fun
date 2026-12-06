# Retail iPhone verification prerequisites

The versions below are the November 29 storefront snapshot. The [December 6 storefront and Apple matcher evidence](../grok-build-rename-2026-12-06/proof.json) records newer builds, including the renamed Grok Build app for the same Cursor bundle.

On November 29, 2026, Apple's US storefront returned the following free iPhone and iPad apps. The public compatibility sections did not list macOS for these mobile products.

| App Store product | Version | Minimum iOS | Bundle ID |
| --- | --- | --- | --- |
| [Muse from Meta](https://apps.apple.com/us/app/muse-from-meta/id6760173601) | 18.0 | 18.0 | `com.facebook.hatch` |
| [Grok](https://apps.apple.com/us/app/grok/id6670324846) | 1.4.70 | 17.4 | `ai.x.GrokApp` |
| [Grok Bot](https://apps.apple.com/us/app/grok-bot/id6794501026) | 1.28.0 | 18.0 | `co.anysphere.sand` |
| [Kimi](https://apps.apple.com/us/app/kimi-your-personal-ai-agent/id6474233312) | 3.2.1 | 15.0 | `com.moonshot.kimichat` |
| [Cursor](https://apps.apple.com/us/app/cursor/id6767085653) | 1.19.0 | 26.0 | `co.anysphere.cursor` |

The exact links came from `getAgentLink(agent, "ios", options)` in npm 0.1.74. The tarball matched SHA-256 `52a47dfd591d7c6a005c287bf580528388aca645864c969343d992b7bc2eaea8`. [Published package](https://www.npmjs.com/package/agent-deeplinks/v/0.1.74) · [Release provenance](../v0.1.74/publication-proof.json)

| Agent | Exact package URL | Current route evidence |
| --- | --- | --- |
| Meta Muse | `https://applink.muse.ai/` | The Apple CDN publishes `/*` for the production bundle. [Apple CDN](https://app-site-association.cdn-apple.com/a/v1/applink.muse.ai) |
| Grok | `https://grok.com/` | The production bundle has a catch-all and an earlier exclusion for `stay_in_browser=true`. [Apple CDN](https://app-site-association.cdn-apple.com/a/v1/grok.com) |
| Grok Bot | `grokbot://app/v1/prompt?text=Open%20link%20QA%20%E2%80%94%20do%20not%20send` | xAI documents the custom scheme and separately publishes the `/bot/plugin/?*` association for its production bundle. [xAI deep links](https://docs.x.ai/grok-bot/deep-links) · [Apple CDN](https://app-site-association.cdn-apple.com/a/v1/x.ai) |
| Kimi | `https://kimi.onelink.me/BZg1/` | The production bundle has the `/BZg1/*` rule. [Apple CDN](https://app-site-association.cdn-apple.com/a/v1/kimi.onelink.me) |
| Cursor | `https://cursor.com/agents` | The Apple CDN publishes an explicit `/agents` route for the production Cursor bundle. [Apple CDN](https://app-site-association.cdn-apple.com/a/v1/cursor.com) |
| Grok Build | `https://grok.com/build/agents` | The Apple CDN assigns the explicit inbox route to the Cursor bundle on iOS. [Apple CDN](https://app-site-association.cdn-apple.com/a/v1/grok.com) |

Installed delivery still needs an authorized iPhone running iOS 26 or later with the retail builds installed. Apple Business Apps and Books can assign apps through device management to an enrolled lab iPhone without an Apple Account signed in on the phone. BrowserStack App Live, TestingBot, and TestMu AI offer remote retail installs with App Store sign-in. Apple's Simulator cannot install App Store apps. [Apple device assignment](https://support.apple.com/en-in/guide/deployment/dep7cef2e0ea/1/web/1.0) · [BrowserStack](https://www.browserstack.com/docs/app-live/app-source/app-store) · [TestingBot](https://testingbot.com/support/app-live/app-store) · [TestMu AI](https://www.testmuai.com/support/docs/install-apps-from-app-store/) · [Apple Simulator](https://developer.apple.com/library/archive/documentation/IDEs/Conceptual/iOS_Simulator_Guide/InteractingwiththeiOSSimulator/InteractingwiththeiOSSimulator.html)

Apple's Notes long-press check can identify the installed app for an HTTPS link. A separate tap from the live Playground in Safari can confirm whether the exact button opens that app. Grok Bot's prompt test uses the documented custom scheme, and verifying its draft requires an eligible signed-in account. This audit ended at package output, public Apple metadata, and association rules. [Apple Universal Link diagnostics](https://developer.apple.com/documentation/technotes/tn3155-debugging-universal-links) · [Grok Bot mobile requirements](https://docs.x.ai/grok-bot/mobile)
An authorized installed-app check on the paired iPhone 15 Pro returned no matches for the five production bundle identifiers. Native handoff testing needs one or more of these apps installed. [Device inventory evidence](installed-apps.json)
