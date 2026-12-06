import AppKit
import CoreGraphics
import Vision

let args = CommandLine.arguments
let mode = args[1]

func rows(_ screenshot: String) throws -> [(text: String, rect: CGRect)] {
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.usesLanguageCorrection = false
    let observer = VNImageRequestHandler(url: URL(fileURLWithPath: screenshot))
    try observer.perform([request])
    return (request.results ?? []).compactMap { observation in
        guard let text = observation.topCandidates(1).first?.string else { return nil }
        return (text.trimmingCharacters(in: .whitespacesAndNewlines), observation.boundingBox)
    }
}

if mode == "resolve", let uri = URL(string: args[2]) {
    guard let handler = NSWorkspace.shared.urlForApplication(toOpen: uri) else { exit(1) }
    print(handler.path)
} else if mode == "owner" {
    let expected = URL(fileURLWithPath: args[2]).resolvingSymlinksInPath().path
    for app in NSRunningApplication.runningApplications(withBundleIdentifier: "dev.zcode.app") {
        if app.bundleURL?.resolvingSymlinksInPath().path == expected {
            print(app.processIdentifier)
        }
    }
} else if mode == "recognize" {
    for row in try rows(args[2]) { print(row.text) }
} else if mode == "click" {
    let label = args[3]
    guard let pid = pid_t(args[4]), NSWorkspace.shared.frontmostApplication?.processIdentifier == pid else {
        print("The signed test app does not own the foreground")
        exit(2)
    }
    let matches = try rows(args[2]).filter { $0.text.caseInsensitiveCompare(label) == .orderedSame }
    guard matches.count == 1, let rect = matches.first?.rect else {
        print("Expected one visible control with the exact label")
        exit(3)
    }
    guard CGPreflightPostEventAccess() else {
        print("The hosted runner did not grant Quartz input")
        exit(4)
    }
    let display = CGDisplayBounds(CGMainDisplayID())
    let point = CGPoint(x: display.minX + rect.midX * display.width, y: display.minY + (1 - rect.midY) * display.height)
    guard let source = CGEventSource(stateID: .hidSystemState),
          let down = CGEvent(mouseEventSource: source, mouseType: .leftMouseDown, mouseCursorPosition: point, mouseButton: .left),
          let up = CGEvent(mouseEventSource: source, mouseType: .leftMouseUp, mouseCursorPosition: point, mouseButton: .left) else {
        exit(5)
    }
    down.post(tap: .cghidEventTap)
    up.post(tap: .cghidEventTap)
}
