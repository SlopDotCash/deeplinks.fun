import AppKit
import CoreGraphics
import Vision

let arguments = CommandLine.arguments
let mode = arguments[1]
let input = arguments[2]
let bundleIdentifier = "com.google.GeminiMacOS"

func runningApp() -> NSRunningApplication? {
    let expected = URL(fileURLWithPath: input).resolvingSymlinksInPath()
    return NSRunningApplication.runningApplications(withBundleIdentifier: bundleIdentifier).first {
        !$0.isTerminated && $0.bundleURL?.resolvingSymlinksInPath().path == expected.path
    }
}

switch mode {
case "resolve":
    if let uri = URL(string: input), let app = NSWorkspace.shared.urlForApplication(toOpen: uri) {
        print(app.resolvingSymlinksInPath().path)
    }
case "pid":
    if let app = runningApp() { print(app.processIdentifier) }
case "frontmost":
    print(NSWorkspace.shared.frontmostApplication?.bundleIdentifier ?? "")
case "window":
    guard let app = runningApp() else { break }
    let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
    for window in windows {
        guard window[kCGWindowOwnerPID as String] as? Int32 == app.processIdentifier,
              let bounds = window[kCGWindowBounds as String] as? [String: Any],
              let width = bounds["Width"] as? Double, width >= 250,
              let height = bounds["Height"] as? Double, height >= 180,
              let windowID = window[kCGWindowNumber as String] as? Int else { continue }
        print(windowID)
        break
    }
case "recognize":
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.usesLanguageCorrection = false
    let image = VNImageRequestHandler(url: URL(fileURLWithPath: input))
    try image.perform([request])
    for row in request.results ?? [] {
        if let title = row.topCandidates(1).first?.string { print(title) }
    }
default:
    fatalError("Unknown observation mode")
}
