import AppKit
import Foundation
import XCTest

final class Workspace: XCTestCase {
    let bundleIdentifier = "dev.zcode.app"

    func screenshot(_ name: String, _ app: XCUIApplication) {
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }

    func wait(_ element: XCUIElement, in app: XCUIApplication, label: String) {
        let exists = element.waitForExistence(timeout: 38)
        if !exists { print(app.debugDescription) }
        XCTAssertTrue(exists, "Missing: \(label)")
    }

    func testColdLaunchApprovesTheExactWorkspaceInTheSignedOutEditor() throws {
        continueAfterFailure = false
        let app = XCUIApplication(bundleIdentifier: bundleIdentifier)
        let scope = URL(fileURLWithPath: NativeScope.directory)
        let fixture = scope.appendingPathComponent("workspace/QA workspace + & café", isDirectory: true)
        let originalContents = try FileManager.default.contentsOfDirectory(atPath: fixture.path)
        XCTAssertEqual(originalContents, ["qa-local-only.txt"])
        let uri = try String(contentsOf: scope.appendingPathComponent("evidence/url.txt"), encoding: .utf8)
            .trimmingCharacters(in: .whitespacesAndNewlines)
        let components = try XCTUnwrap(URLComponents(string: uri))
        XCTAssertEqual(components.scheme, "zcode")
        XCTAssertEqual(components.host, "workspace")
        XCTAssertEqual(components.path, "/open")
        XCTAssertEqual(components.queryItems, [URLQueryItem(name: "path", value: fixture.path)])
        let resolved = try XCTUnwrap(NSWorkspace.shared.urlForApplication(toOpen: try XCTUnwrap(URL(string: uri))))
        XCTAssertEqual(resolved.resolvingSymlinksInPath().path, scope.appendingPathComponent("apps/ZCode.app").path)
        XCTAssertTrue(NSRunningApplication.runningApplications(withBundleIdentifier: bundleIdentifier).isEmpty)

        let traits = [
            "HOME": "home",
            "ZCODE_HOME": "zcode-home",
            "ZCODE_DATA_BASE_DIR": "zcode-data",
            "ZCODE_DESKTOP_HOME_DIR": "desktop-home",
            "ZCODE_DESKTOP_USER_DATA_DIR": "desktop-user",
            "ZCODE_DESKTOP_SESSION_DATA_DIR": "desktop-session"
        ]
        let isolated = traits.sorted(by: { $0.key < $1.key }).flatMap {
            ["--env", "\($0.key)=\(scope.appendingPathComponent($0.value).path)"]
        }
        let emptyKeys = ["ZAI_API_KEY", "ZHIPUAI_API_KEY", "ANTHROPIC_API_KEY", "OPENAI_API_KEY"]
            .flatMap { ["--env", "\($0)="] }
        let process = Process()
        process.executableURL = URL(fileURLWithPath: "/usr/bin/open")
        process.arguments = isolated + emptyKeys + [uri]
        try process.run()
        process.waitUntilExit()
        XCTAssertEqual(process.terminationStatus, 0)

        let approve = app.buttons.matching(NSPredicate(format: "label ==[c] %@", "Open folder")).firstMatch
        wait(approve, in: app, label: "Open folder confirmation")
        let path = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", fixture.path)).firstMatch
        wait(path, in: app, label: "exact decoded scratch path")
        XCTAssertTrue(app.buttons.matching(NSPredicate(format: "label ==[c] %@", "Cancel")).firstMatch.exists)
        let running = try XCTUnwrap(NSRunningApplication.runningApplications(withBundleIdentifier: bundleIdentifier).first)
        XCTAssertEqual(running.bundleURL?.resolvingSymlinksInPath().path, resolved.resolvingSymlinksInPath().path)
        print("ZCODE_COLD_REVIEW pid=\(running.processIdentifier) path=\(fixture.path)")
        screenshot("zcode-review", app)
        approve.click()

        let apiKey = app.buttons.matching(NSPredicate(format: "label ==[c] %@", "Use API key")).firstMatch
        wait(apiKey, in: app, label: "Use API key")
        XCTAssertTrue(app.buttons.matching(NSPredicate(format: "label CONTAINS[c] %@", "Login with Browser")).firstMatch.exists)
        print("ZCODE_LOGIN_BOUNDARY pid=\(running.processIdentifier) folderApproved=true")
        screenshot("zcode-sign-in", app)

        apiKey.click()
        let skipButton = app.buttons.matching(NSPredicate(format: "label ==[c] %@", "Skip")).firstMatch
        let skipLink = app.links.matching(NSPredicate(format: "label ==[c] %@", "Skip")).firstMatch
        if skipButton.waitForExistence(timeout: 7) {
            skipButton.click()
        } else {
            wait(skipLink, in: app, label: "Skip account setup")
            skipLink.click()
        }
        let selection = app.descendants(matching: .any).matching(NSPredicate(
            format: "label CONTAINS %@ OR title CONTAINS %@",
            fixture.lastPathComponent, fixture.lastPathComponent
        )).firstMatch
        wait(selection, in: app, label: "the selected workspace")
        XCTAssertFalse(apiKey.exists)
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: fixture.path), originalContents)
        screenshot("zcode-selected-workspace", app)
        print("ZCODE_SELECTED_LOCAL_WORKSPACE pid=\(running.processIdentifier) label=\(selection.label) title=\(selection.title) path=\(fixture.path) credentialsUsed=false promptSubmitted=false")
    }
}
