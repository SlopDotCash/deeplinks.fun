import AppKit
import Foundation
import Vision
import XCTest

final class Workspace: XCTestCase {
    let bundle = "dev.zcode.app"

    func frame(_ name: String, save: Bool = true) throws -> [String] {
        let screenshot = XCUIScreen.main.screenshot()
        if save {
            let attachment = XCTAttachment(screenshot: screenshot)
            attachment.name = "zcode-" + name
            attachment.lifetime = .keepAlways
            add(attachment)
        }
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .accurate
        request.usesLanguageCorrection = false
        try VNImageRequestHandler(data: screenshot.pngRepresentation).perform([request])
        let rows = (request.results ?? []).compactMap { $0.topCandidates(1).first?.string }
        print("ZCODE_FRAME \(name): \(rows.joined(separator: " | "))")
        return rows
    }

    func visibleButton(_ title: String, in elements: XCUIElementQuery) -> XCUIElement {
        elements.matching(NSPredicate(format: "title ==[c] %@ OR label ==[c] %@", title, title)).firstMatch
    }

    func testApprovedLocalFolderAndOptionalAccountFreeEditor() throws {
        continueAfterFailure = false
        let root = URL(fileURLWithPath: NativeScope.directory)
        let target = try String(contentsOf: root.appendingPathComponent("fixture.txt"), encoding: .utf8)
            .trimmingCharacters(in: .whitespacesAndNewlines)
        let uri = try String(contentsOf: root.appendingPathComponent("evidence/url.txt"), encoding: .utf8)
            .trimmingCharacters(in: .whitespacesAndNewlines)
        let fileManager = FileManager.default
        XCTAssertEqual(try fileManager.contentsOfDirectory(atPath: target), ["qa-local-only.txt"])
        let parts = try XCTUnwrap(URLComponents(string: uri))
        XCTAssertEqual(parts.scheme, "zcode")
        XCTAssertEqual(parts.host, "workspace")
        XCTAssertEqual(parts.path, "/open")
        XCTAssertEqual(parts.queryItems, [URLQueryItem(name: "path", value: target)])
        let expectedBundle = root.appendingPathComponent("apps/ZCode.app").resolvingSymlinksInPath()
        let resolved = try XCTUnwrap(NSWorkspace.shared.urlForApplication(toOpen: XCTUnwrap(URL(string: uri))))
        XCTAssertEqual(resolved.resolvingSymlinksInPath().path, expectedBundle.path)
        XCTAssertTrue(NSRunningApplication.runningApplications(withBundleIdentifier: bundle).isEmpty)

        let paths = [
            "HOME": "home", "ZCODE_HOME": "zcode-home", "ZCODE_DATA_BASE_DIR": "zcode-data",
            "ZCODE_DESKTOP_HOME_DIR": "desktop-home", "ZCODE_DESKTOP_USER_DATA_DIR": "desktop-user",
            "ZCODE_DESKTOP_SESSION_DATA_DIR": "desktop-session"
        ]
        let profile = paths.sorted(by: { $0.key < $1.key }).flatMap {
            ["--env", "\($0.key)=\(root.appendingPathComponent($0.value).path)"]
        }
        let emptyKeys = ["ZAI_API_KEY", "ZHIPUAI_API_KEY", "ANTHROPIC_API_KEY", "OPENAI_API_KEY"]
            .flatMap { ["--env", "\($0)="] }
        let dispatch = Process()
        dispatch.executableURL = URL(fileURLWithPath: "/usr/bin/open")
        dispatch.arguments = profile + emptyKeys + [uri]
        try dispatch.run()
        dispatch.waitUntilExit()
        XCTAssertEqual(dispatch.terminationStatus, 0)
        Thread.sleep(forTimeInterval: 8)
        let app = XCUIApplication(bundleIdentifier: bundle)
        let dialog = app.dialogs.firstMatch
        XCTAssertTrue(dialog.waitForExistence(timeout: 25), "The signed app must own a native dialog")
        let texts = dialog.staticTexts.allElementsBoundByIndex.flatMap {
            [$0.value as? String ?? "", $0.label, $0.title]
        }
        let question = "Open this folder in ZCode?"
        XCTAssertTrue(texts.contains { $0.contains(question) }, "The AX dialog must contain the folder-review title")
        for _ in 0..<4 {
            let probe = try frame("review-settling", save: false)
            if probe.contains(question) && probe.contains(target) { break }
            Thread.sleep(forTimeInterval: 1)
        }
        let before = try frame("review")
        XCTAssertTrue(before.contains(question), "The screen must display the folder-review title")
        XCTAssertTrue(before.contains(target), "Vision must read the exact one-line scratch path")
        let open = visibleButton("Open folder", in: dialog.buttons)
        let cancel = visibleButton("Cancel", in: dialog.buttons)
        XCTAssertTrue(open.exists)
        XCTAssertTrue(cancel.exists)
        let running = try XCTUnwrap(NSWorkspace.shared.frontmostApplication)
        XCTAssertEqual(running.bundleURL?.resolvingSymlinksInPath().path, expectedBundle.path)
        print("ZCODE_REVIEW_MATCH pid=\(running.processIdentifier) target=\(target) axTitle=\(question)")
        open.click()
        print("ZCODE_FOLDER_APPROVED pid=\(running.processIdentifier) target=\(target)")

        let apiKey = visibleButton("Use API key", in: app.buttons)
        var canOfferSkip = false
        let fixtureName = URL(fileURLWithPath: target).lastPathComponent
        var login = [String]()
        for _ in 0..<10 {
            Thread.sleep(forTimeInterval: 3)
            login = try frame("account-provider-loading", save: false)
            canOfferSkip = login.contains { $0.localizedCaseInsensitiveContains("Use API key") }
                && login.contains { $0.localizedCaseInsensitiveContains("Welcome to ZCode") || $0.localizedCaseInsensitiveContains("Login with Browser") }
                && apiKey.exists && apiKey.isHittable
            if canOfferSkip { break }
        }
        login = try frame("after-approval")
        if !canOfferSkip {
            if login.contains(where: { $0.contains(fixtureName) }) {
                print("ZCODE_POSSIBLE_EDITOR_AFTER_APPROVAL target=\(target)")
                return
            }
            XCTFail("No documented account-free option appeared after approval. Stopped at the captured UI.")
            return
        }
        XCTAssertTrue(login.contains { $0.localizedCaseInsensitiveContains("Use API key") })
        XCTAssertTrue(login.contains { $0.localizedCaseInsensitiveContains("Login with Browser") || $0.localizedCaseInsensitiveContains("Welcome to ZCode") })
        print("ZCODE_SIGN_IN_BOUNDARY observed=true")
        apiKey.click()
        let skipTitle = "Skip for now"
        let skipButton = visibleButton(skipTitle, in: app.buttons)
        let skipLink = visibleButton(skipTitle, in: app.links)
        var optionalSkip: XCUIElement?
        for _ in 0..<7 {
            Thread.sleep(forTimeInterval: 2)
            let panel = try frame("api-key-loading", save: false)
            if panel.contains(where: { $0.localizedCaseInsensitiveContains("API key") })
                && panel.contains(where: { $0.caseInsensitiveCompare(skipTitle) == .orderedSame }) {
                optionalSkip = [skipButton, skipLink].first { $0.exists && $0.isHittable }
                if optionalSkip != nil { break }
            }
        }
        _ = try frame("api-key-panel")
        guard let optionalSkip else {
            XCTFail("No documented Skip control appeared. Stopped at the captured account boundary.")
            return
        }
        optionalSkip.click()
        print("ZCODE_USED_DOCUMENTED_SKIP credentialsUsed=false")

        var onboardingVisible = false
        for _ in 0..<6 {
            Thread.sleep(forTimeInterval: 2)
            let onboarding = try frame("onboarding-loading", save: false)
            onboardingVisible = onboarding.contains("What do you do?")
                && onboarding.contains("Choose the closest match to your everyday work.")
            if onboardingVisible { break }
        }
        XCTAssertTrue(onboardingVisible, "Expected the signed-out occupation screen before dismissal")
        let onboarding = try frame("onboarding-before-dismissal")
        XCTAssertTrue(onboarding.contains("What do you do?"))
        XCTAssertEqual(NSWorkspace.shared.frontmostApplication?.processIdentifier, running.processIdentifier)
        // The vendor documents Escape as the local close action, without selecting an occupation.
        app.typeKey(XCUIKeyboardKey.escape.rawValue, modifierFlags: [])
        print("ZCODE_ONBOARDING_DISMISSED_BY_ESCAPE pid=\(running.processIdentifier) occupationSelected=false")

        var selected: [String] = []
        for _ in 0..<7 {
            Thread.sleep(forTimeInterval: 3)
            selected = try frame("editor-loading", save: false)
            if selected.contains(where: { $0.contains(fixtureName) })
                && !selected.contains("What do you do?")
                && !selected.contains(where: { $0.localizedCaseInsensitiveContains("Login with Browser") }) { break }
        }
        selected = try frame("editor")
        XCTAssertTrue(selected.contains { $0.contains(fixtureName) }, "The opened app must show the exact scratch project")
        XCTAssertFalse(selected.contains("What do you do?"))
        XCTAssertFalse(selected.contains { $0.localizedCaseInsensitiveContains("Login with Browser") })
        print("ZCODE_EDITOR_PROJECT_VISIBLE target=\(target)")
        let composer = app.textViews.allElementsBoundByIndex.filter { $0.exists && $0.isHittable && $0.frame.width > 120 }
        for view in composer {
            print("ZCODE_EDITOR_TEXT_VIEW label=\(view.label) placeholder=\(view.placeholderValue ?? "") value=\((view.value as? String) ?? "")")
        }
        XCTAssertTrue(composer.contains { view in
            let value = (view.value as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            let placeholder = view.placeholderValue ?? ""
            return value.isEmpty || (!placeholder.isEmpty && value == placeholder)
        }, "The editor must expose an empty visible composer")
        XCTAssertEqual(try fileManager.contentsOfDirectory(atPath: target), ["qa-local-only.txt"])
        print("ZCODE_EDITOR_SELECTED target=\(target) credentialsUsed=false promptSubmitted=false")
    }
}
