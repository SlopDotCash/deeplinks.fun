import AppKit
import CoreGraphics
import Foundation
import Vision

func emit(_ payload: [String: Any]) {
    let output = try! JSONSerialization.data(withJSONObject: payload, options: [.sortedKeys])
    print(String(decoding: output, as: UTF8.self))
}

let args = CommandLine.arguments
switch args[1] {
case "open":
    guard let target = URL(string: args[2]),
          target.absoluteString == args[2],
          let defaultApp = NSWorkspace.shared.urlForApplication(toOpen: target) else {
        emit(["error": "No default application for the exact URI"])
        exit(1)
    }
    let bundle = defaultApp.standardizedFileURL
    let bundleID = Bundle(url: bundle)?.bundleIdentifier
    guard bundle.path == "/Applications/Grok Bot.app",
          bundleID == "com.anysphere.sand",
          NSRunningApplication.runningApplications(withBundleIdentifier: "com.anysphere.sand").isEmpty else {
        emit(["error": "Expected a cold start through the signed default application", "selectedPath": bundle.path])
        exit(1)
    }
    let configuration = NSWorkspace.OpenConfiguration()
    configuration.activates = true
    configuration.arguments = Array(args.dropFirst(4)) + ["--user-data-dir=\(args[3])"]
    var done = false
    var result: [String: Any] = ["error": "LaunchServices completion timed out", "selectedPath": bundle.path]
    NSWorkspace.shared.open(target, configuration: configuration) { app, error in
        if let app, error == nil {
            result = ["uri": target.absoluteString, "pid": app.processIdentifier,
                      "bundleId": app.bundleIdentifier ?? "", "bundlePath": app.bundleURL?.path ?? "",
                      "resolvedDefault": bundle.path]
        } else {
            result = ["uri": target.absoluteString, "selectedPath": bundle.path,
                      "error": error?.localizedDescription ?? "LaunchServices supplied no running app"]
        }
        done = true
    }
    let deadline = Date().addingTimeInterval(20)
    while !done && Date() < deadline { RunLoop.main.run(until: Date().addingTimeInterval(0.05)) }
    emit(result)
    exit(result["error"] == nil ? 0 : 1)
case "window":
    let pid = Int(args[2])!
    let info = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
    let matches = info.filter {
        let rect = $0[kCGWindowBounds as String] as? [String: Any] ?? [:]
        return ($0[kCGWindowOwnerPID as String] as? Int) == pid
            && ($0[kCGWindowLayer as String] as? Int) == 0
            && (rect["Width"] as? Double ?? 0) >= 240 && (rect["Height"] as? Double ?? 0) >= 160
    }
    let window = matches.first?[kCGWindowNumber as String] as? Int
    emit(["count": matches.count, "windowId": window ?? NSNull()])
case "ocr":
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    try VNImageRequestHandler(url: URL(fileURLWithPath: args[2])).perform([request])
    let text = (request.results ?? []).compactMap { $0.topCandidates(1).first?.string }.joined(separator: "\n")
    emit(["signInVisible": text.range(of: #"\b(sign|log)\s+in\b"#, options: [.regularExpression, .caseInsensitive]) != nil,
          "grokVisible": text.range(of: "Grok", options: [.caseInsensitive]) != nil])
default:
    exit(2)
}
