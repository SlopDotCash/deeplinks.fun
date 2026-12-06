import AppKit
import Foundation
import Vision
import XCTest

final class Workspace: XCTestCase {
    let bundleIdentifier = "dev.zcode.app"

    struct Frame {
        let screenshot: XCUIScreenshot
        let rows: [(String, CGRect)]

        var text: String { rows.map { $0.0 }.joined(separator: "\n").precomposedStringWithCanonicalMapping }
    }

    func capture() throws -> Frame {
        let screenshot = XCUIScreen.main.screenshot()
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .accurate
        request.usesLanguageCorrection = false
        let observer = VNImageRequestHandler(data: screenshot.pngRepresentation)
        try observer.perform([request])
        let rows = (request.results ?? []).compactMap { observation -> (String, CGRect)? in
            guard let text = observation.topCandidates(1).first?.string else { return nil }
            return (text.trimmingCharacters(in: .whitespacesAndNewlines), observation.boundingBox)
        }
        return Frame(screenshot: screenshot, rows: rows)
    }

    func save(_ name: String, _ frame: Frame, in scope: URL) throws {
        let output = scope.appendingPathComponent("evidence")
        try frame.screenshot.pngRepresentation.write(to: output.appendingPathComponent(name + ".png"))
        try (frame.text + "\n").write(to: output.appendingPathComponent(name + "-ocr.txt"), atomically: true, encoding: .utf8)
    }

    func waitForFrame(
        _ name: String, in scope: URL, matching: (Frame) -> Bool
    ) throws -> Frame {
        let deadline = Date().addingTimeInterval(42)
        var frame = try capture()
        while !matching(frame) && Date() < deadline {
            Thread.sleep(forTimeInterval: 0.55)
            frame = try capture()
        }
        try save(name, frame, in: scope)
        XCTAssertTrue(matching(frame), "Missing \(name): \(frame.text)")
        return frame
    }

    func click(_ label: String, in frame: Frame, appPid: pid_t) throws {
        XCTAssertEqual(NSWorkspace.shared.frontmostApplication?.processIdentifier, appPid)
        let boxes = frame.rows.filter { $0.0.caseInsensitiveCompare(label) == .orderedSame }
        XCTAssertEqual(boxes.count, 1, "Scoped click requires exactly one visible control")
        let box = try XCTUnwrap(boxes.first?.1)
        let screen = CGDisplayBounds(CGMainDisplayID())
        let point = CGPoint(x: screen.minX + box.midX * screen.width, y: screen.minY + (1 - box.midY) * screen.height)
        XCTAssertTrue(CGPreflightPostEventAccess(), "Hosted runner does not permit Quartz input")
        let source = try XCTUnwrap(CGEventSource(stateID: .hidSystemState))
        let down = try XCTUnwrap(CGEvent(mouseEventSource: source, mouseType: .leftMouseDown, mouseCursorPosition: point, mouseButton: .left))
        let up = try XCTUnwrap(CGEvent(mouseEventSource: source, mouseType: .leftMouseUp, mouseCursorPosition: point, mouseButton: .left))
        down.post(tap: .cghidEventTap)
        up.post(tap: .cghidEventTap)
    }

    func testColdLaunchApprovesTheExactWorkspaceInTheSignedOutEditor() throws {
        continueAfterFailure = false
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

        func compact(_ value: String) -> String {
            value.precomposedStringWithCanonicalMapping.replacingOccurrences(of: "\\s+", with: "", options: .regularExpression)
        }
        let review = try waitForFrame("review", in: scope) { frame in
            frame.rows.contains { $0.0 == "Open folder" }
                && frame.rows.contains { $0.0 == "Cancel" }
                && frame.text.contains("Open this folder in ZCode?")
                && compact(frame.text).contains(compact(fixture.path))
        }
        let running = try XCTUnwrap(NSRunningApplication.runningApplications(withBundleIdentifier: bundleIdentifier).first)
        XCTAssertEqual(running.bundleURL?.resolvingSymlinksInPath().path, resolved.resolvingSymlinksInPath().path)
        print("ZCODE_COLD_REVIEW pid=\(running.processIdentifier) path=\(fixture.path)")
        try click("Open folder", in: review, appPid: running.processIdentifier)

        let login = try waitForFrame("sign-in", in: scope) { frame in
            frame.text.localizedCaseInsensitiveContains("Login with Browser")
                && frame.rows.contains { $0.0.caseInsensitiveCompare("Use API key") == .orderedSame }
        }
        print("ZCODE_LOGIN_BOUNDARY pid=\(running.processIdentifier) folderApproved=true")
        try click("Use API key", in: login, appPid: running.processIdentifier)
        let apiKey = try waitForFrame("api-key-skip", in: scope) { frame in
            frame.text.localizedCaseInsensitiveContains("API key")
                && frame.rows.contains { $0.0.caseInsensitiveCompare("Skip") == .orderedSame }
        }
        try click("Skip", in: apiKey, appPid: running.processIdentifier)
        _ = try waitForFrame("selected-workspace", in: scope) { frame in
            frame.text.contains(fixture.lastPathComponent)
                && !frame.text.localizedCaseInsensitiveContains("Login with Browser")
        }
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: fixture.path), originalContents)
        print("ZCODE_SELECTED_LOCAL_WORKSPACE pid=\(running.processIdentifier) path=\(fixture.path) credentialsUsed=false promptSubmitted=false")
    }
}
