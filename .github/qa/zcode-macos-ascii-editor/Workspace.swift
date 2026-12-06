import AppKit
import Foundation
import Vision
import XCTest

private struct Line {
    let text: String
    let bounds: CGRect
}

private struct Frame {
    let lines: [Line]
    let width: CGFloat

    func contains(_ phrase: String) -> Bool {
        lines.contains { $0.text.localizedCaseInsensitiveContains(phrase) }
    }
}

final class Workspace: XCTestCase {
    private let bundleID = "dev.zcode.app"

    private func capture(_ name: String, save: Bool = true) throws -> Frame {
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
        let lines = (request.results ?? []).compactMap { observation -> Line? in
            guard let text = observation.topCandidates(1).first?.string else { return nil }
            return Line(text: text, bounds: observation.boundingBox)
        }
        if save { print("ZCODE_FRAME \(name): \(lines.map(\.text).joined(separator: " | "))") }
        return Frame(lines: lines, width: screenshot.image.size.width)
    }

    private func text(_ file: String, under root: URL) throws -> String {
        try String(contentsOf: root.appendingPathComponent(file), encoding: .utf8)
            .trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private func button(_ title: String, in elements: XCUIElementQuery) -> XCUIElement {
        elements.matching(NSPredicate(format: "title ==[c] %@ OR label ==[c] %@", title, title)).firstMatch
    }

    private func confirmForeground(_ expectedBundle: URL, pid: pid_t? = nil) throws -> pid_t {
        let running = try XCTUnwrap(NSWorkspace.shared.frontmostApplication)
        XCTAssertEqual(running.bundleIdentifier, bundleID)
        XCTAssertEqual(running.bundleURL?.resolvingSymlinksInPath().path, expectedBundle.path)
        if let pid { XCTAssertEqual(running.processIdentifier, pid) }
        return running.processIdentifier
    }

    private func openWorkspace(_ uri: String, target: String, expectedBundle: URL, environment: [String] = []) throws {
        let url = try XCTUnwrap(URL(string: uri))
        let parts = try XCTUnwrap(URLComponents(url: url, resolvingAgainstBaseURL: false))
        XCTAssertEqual(parts.scheme, "zcode")
        XCTAssertEqual(parts.host, "workspace")
        XCTAssertEqual(parts.path, "/open")
        XCTAssertEqual(parts.queryItems, [URLQueryItem(name: "path", value: target)])
        let resolved = try XCTUnwrap(NSWorkspace.shared.urlForApplication(toOpen: url))
        XCTAssertEqual(resolved.resolvingSymlinksInPath().path, expectedBundle.path)
        let command = Process()
        command.executableURL = URL(fileURLWithPath: "/usr/bin/open")
        command.arguments = environment + [uri]
        try command.run()
        command.waitUntilExit()
        XCTAssertEqual(command.terminationStatus, 0)
    }

    private func approve(_ app: XCUIApplication, target: String, stage: String,
                         signedBundle: URL, expectedPid: pid_t? = nil) throws -> pid_t {
        let dialog = app.dialogs.firstMatch
        XCTAssertTrue(dialog.waitForExistence(timeout: 28), "The signed app must show its native review")
        let title = "Open this folder in ZCode?"
        let names = dialog.staticTexts.allElementsBoundByIndex.flatMap {
            [$0.value as? String ?? "", $0.label, $0.title]
        }
        XCTAssertTrue(names.contains { $0.contains(title) })
        for _ in 0..<5 {
            let sight = try capture(stage, save: false)
            if sight.contains(title) && sight.contains(target) { break }
            Thread.sleep(forTimeInterval: 0.8)
        }
        let review = try capture(stage)
        XCTAssertTrue(review.contains(title))
        XCTAssertTrue(review.contains(target), "The review must display the entire scratch pathname")
        let open = button("Open folder", in: dialog.buttons)
        XCTAssertTrue(open.exists && open.isHittable)
        XCTAssertTrue(button("Cancel", in: dialog.buttons).exists)
        let pid = try confirmForeground(signedBundle, pid: expectedPid)
        open.click()
        print("ZCODE_WORKSPACE_APPROVED stage=\(stage) pid=\(pid) exactPath=\(target)")
        return pid
    }

    private func finishOptionalSetup(_ app: XCUIApplication, signedBundle: URL, pid: pid_t) throws {
        let keyButton = button("Use API key", in: app.buttons)
        var ready = false
        for _ in 0..<10 {
            let sight = try capture("signed-out-loading", save: false)
            if sight.contains("No model available") { return }
            ready = sight.contains("Use API key") &&
                (sight.contains("Welcome to ZCode") || sight.contains("Login with Browser")) &&
                keyButton.exists && keyButton.isHittable
            if ready { break }
            Thread.sleep(forTimeInterval: 2.5)
        }
        let login = try capture("after-approval")
        XCTAssertTrue(ready && login.contains("Use API key"), "Expected the stock signed-out local option")
        _ = try confirmForeground(signedBundle, pid: pid)
        keyButton.click()

        let optional = "Skip for now"
        var skip: XCUIElement?
        for _ in 0..<8 {
            let panel = try capture("provider-panel-loading", save: false)
            if panel.contains(optional) && panel.contains("Continue") && panel.contains("Cancel") {
                let candidates = [button(optional, in: app.buttons), button(optional, in: app.links)]
                skip = candidates.first { $0.exists && $0.isHittable }
                if skip != nil { break }
            }
            Thread.sleep(forTimeInterval: 1.5)
        }
        _ = try capture("api-key-panel")
        let control = try XCTUnwrap(skip, "No optional Skip control in the provider panel")
        _ = try confirmForeground(signedBundle, pid: pid)
        control.click()
        print("ZCODE_OPTIONAL_PROVIDER_SETUP_SKIPPED credentialsUsed=false")

        for _ in 0..<8 {
            let onboarding = try capture("occupation-loading", save: false)
            if onboarding.contains("No model available") { return }
            if onboarding.contains("What do you do?") &&
                onboarding.contains("Choose the closest match to your everyday work.") {
                _ = try capture("onboarding-before-dismissal")
                _ = try confirmForeground(signedBundle, pid: pid)
                app.typeKey(XCUIKeyboardKey.escape.rawValue, modifierFlags: [])
                print("ZCODE_OPTIONAL_OCCUPATION_DISMISSED pid=\(pid)")
                return
            }
            Thread.sleep(forTimeInterval: 1.5)
        }
        XCTFail("Expected the optional occupation screen or the idle editor after skipping")
    }

    private func editorSelector(_ frame: Frame, app: XCUIApplication,
                                project: String, knownProjects: [String]) -> String? {
        guard frame.contains("Projects"), frame.contains("No tasks yet"),
              let banner = frame.lines.first(where: { $0.text.localizedCaseInsensitiveContains("No model available") }),
              let placeholder = frame.lines.first(where: { $0.text.localizedCaseInsensitiveContains("Ask ZCode anything") }),
              let window = app.windows.allElementsBoundByIndex.max(by: {
                  $0.frame.width * $0.frame.height < $1.frame.width * $1.frame.height
              }), frame.width > 0 else { return nil }
        let sidebarLimit = (window.frame.minX + window.frame.width * 0.27) / frame.width
        guard frame.lines.contains(where: {
            $0.bounds.midX < sidebarLimit && $0.text.localizedCaseInsensitiveContains(project)
        }) else { return nil }

        let labels = frame.lines.filter {
            $0.bounds.minX > sidebarLimit &&
                $0.bounds.midY < banner.bounds.midY && $0.bounds.midY > placeholder.bounds.midY
        }
        if let active = knownProjects.first(where: { name in
            labels.contains { $0.text.localizedCaseInsensitiveContains(name) }
        }) { return active }
        if labels.contains(where: { $0.text.localizedCaseInsensitiveContains("Select project") }) {
            return "Select project"
        }
        return nil
    }

    private func observeEditor(_ app: XCUIApplication, stage: String, target: String,
                               knownProjects: [String], expectedBundle: URL, pid: pid_t) throws -> Frame {
        let name = URL(fileURLWithPath: target).lastPathComponent
        for _ in 0..<10 {
            let probe = try capture(stage, save: false)
            if editorSelector(probe, app: app, project: name, knownProjects: knownProjects) != nil { break }
            Thread.sleep(forTimeInterval: 2)
        }
        let frame = try capture(stage)
        _ = try confirmForeground(expectedBundle, pid: pid)
        XCTAssertFalse(frame.contains("Welcome to ZCode"))
        XCTAssertFalse(frame.contains("What do you do?"))
        let selector = try XCTUnwrap(editorSelector(frame, app: app, project: name, knownProjects: knownProjects),
                                     "The exact project and the current composer selector must both be visible")
        let composers = app.textViews.allElementsBoundByIndex.filter { $0.exists && $0.isHittable && $0.frame.width > 120 }
        let empty = composers.contains { view in
            let value = (view.value as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            let placeholder = view.placeholderValue ?? ""
            return value.isEmpty || (!placeholder.isEmpty && value == placeholder)
        }
        XCTAssertTrue(empty, "The editor must expose an empty visible composer")
        print("ZCODE_EDITOR_BEHAVIOR stage=\(stage) project=\(name) selector=\(selector) pid=\(pid) emptyComposer=true")
        return frame
    }

    func testColdAndWarmExactWorkspaceLinks() throws {
        continueAfterFailure = false
        let root = URL(fileURLWithPath: NativeScope.directory)
        let cold = try text("fixture.txt", under: root)
        let warm = try text("warm-fixture.txt", under: root)
        let fileManager = FileManager.default
        XCTAssertNotEqual(cold, warm)
        XCTAssertEqual(try fileManager.contentsOfDirectory(atPath: cold), ["qa-local-only.txt"])
        XCTAssertEqual(try fileManager.contentsOfDirectory(atPath: warm), ["qa-warm-only.txt"])
        let expectedBundle = root.appendingPathComponent("apps/ZCode.app").resolvingSymlinksInPath()
        XCTAssertTrue(NSRunningApplication.runningApplications(withBundleIdentifier: bundleID).isEmpty)

        let paths = [
            "HOME": "home", "ZCODE_HOME": "zcode-home", "ZCODE_DATA_BASE_DIR": "zcode-data",
            "ZCODE_DESKTOP_HOME_DIR": "desktop-home", "ZCODE_DESKTOP_USER_DATA_DIR": "desktop-user",
            "ZCODE_DESKTOP_SESSION_DATA_DIR": "desktop-session"
        ]
        let profile = paths.sorted(by: { $0.key < $1.key }).flatMap {
            ["--env", "\($0.key)=\(root.appendingPathComponent($0.value).path)"]
        }
        let emptyKeys = ["ZAI_API_KEY", "ZHIPUAI_API_KEY", "GLM_API_KEY", "ANTHROPIC_API_KEY", "OPENAI_API_KEY"]
            .flatMap { ["--env", "\($0)="] }
        let coldUri = try text("evidence/cold-url.txt", under: root)
        try openWorkspace(coldUri, target: cold, expectedBundle: expectedBundle, environment: profile + emptyKeys)
        Thread.sleep(forTimeInterval: 5)
        let app = XCUIApplication(bundleIdentifier: bundleID)
        let pid = try approve(app, target: cold, stage: "cold-review", signedBundle: expectedBundle)
        try finishOptionalSetup(app, signedBundle: expectedBundle, pid: pid)

        let coldName = URL(fileURLWithPath: cold).lastPathComponent
        let warmName = URL(fileURLWithPath: warm).lastPathComponent
        let projects = [coldName, warmName]
        let baseline = try observeEditor(app, stage: "cold-editor", target: cold, knownProjects: projects,
                                         expectedBundle: expectedBundle, pid: pid)
        XCTAssertFalse(baseline.contains(warmName), "The warm target must be new to the visible workspace")

        let warmUri = try text("evidence/warm-url.txt", under: root)
        try openWorkspace(warmUri, target: warm, expectedBundle: expectedBundle)
        _ = try approve(app, target: warm, stage: "warm-review", signedBundle: expectedBundle, expectedPid: pid)
        _ = try observeEditor(app, stage: "warm-editor", target: warm, knownProjects: projects,
                              expectedBundle: expectedBundle, pid: pid)
        XCTAssertEqual(try fileManager.contentsOfDirectory(atPath: cold), ["qa-local-only.txt"])
        XCTAssertEqual(try fileManager.contentsOfDirectory(atPath: warm), ["qa-warm-only.txt"])
        print("ZCODE_LINKS_COMPLETE pid=\(pid) credentialsUsed=false manualProjectSelection=false promptSubmitted=false")
    }
}
