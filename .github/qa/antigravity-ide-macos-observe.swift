import AppKit
import Vision
import CoreGraphics

let input = CommandLine.arguments
if input[1] == "resolve" {
    let url = URL(string: input[2])!
    let workspace = NSWorkspace.shared
    let output = [
        "url": url.absoluteString,
        "defaultPath": workspace.urlForApplication(toOpen: url)?.path ?? "",
        "allPaths": workspace.urlsForApplications(toOpen: url).map(\.path)
    ] as [String: Any]
    let data = try JSONSerialization.data(withJSONObject: output, options: [.sortedKeys])
    print(String(decoding: data, as: UTF8.self))
} else if input[1] == "ocr" || input[1] == "confirm" || input[1] == "start" {
    let image = URL(fileURLWithPath: input[2])
    let recognition = VNRecognizeTextRequest()
    recognition.recognitionLevel = .accurate
    try VNImageRequestHandler(url: image).perform([recognition])
    let lines = (recognition.results ?? []).compactMap { observation in
        observation.topCandidates(1).first.map { ($0.string, observation.boundingBox) }
    }
    let text = lines.map { $0.0 }.joined(separator: "\n")
    if input[1] == "ocr" {
        print(text)
    } else {
        let label = input[1] == "start" ? "Get Started" : "Yes"
        let buttons = lines.filter { $0.0.trimmingCharacters(in: .whitespaces) == label }
        let message = text.split(whereSeparator: \.isWhitespace).joined(separator: " ")
        let exactReview = message.contains("An external application wants to open") &&
            message.contains(input[3]) && message.contains("Allow opening local paths without asking") &&
            lines.contains { $0.0.trimmingCharacters(in: .whitespaces) == "No" }
        let welcome = message.contains("Welcome to Antigravity IDE")
        let stateMatches = buttons.count == 1 && (input[1] == "start" ? welcome : exactReview)
        let frontmost = NSWorkspace.shared.frontmostApplication?.bundleURL?.path == "/Applications/Antigravity IDE.app"
        let eventAccess = CGPreflightPostEventAccess()
        var clicked = false
        if stateMatches && frontmost && eventAccess {
            let box = buttons[0].1
            let display = CGDisplayBounds(CGMainDisplayID())
            let point = CGPoint(x: display.minX + box.midX * display.width,
                                y: display.minY + (1 - box.midY) * display.height)
            if let down = CGEvent(mouseEventSource: nil, mouseType: .leftMouseDown,
                                  mouseCursorPosition: point, mouseButton: .left),
               let up = CGEvent(mouseEventSource: nil, mouseType: .leftMouseUp,
                                mouseCursorPosition: point, mouseButton: .left) {
                down.post(tap: .cghidEventTap)
                up.post(tap: .cghidEventTap)
                clicked = true
            }
        }
        let result = ["stateMatches": stateMatches, "frontmost": frontmost,
                      "eventAccess": eventAccess, "clicked": clicked]
        let data = try JSONSerialization.data(withJSONObject: result, options: [.sortedKeys])
        print(String(decoding: data, as: UTF8.self))
    }
} else {
    let output = NSWorkspace.shared.runningApplications.compactMap { app -> [String: String]? in
        guard let path = app.bundleURL?.path,
              path == "/Applications/Antigravity.app" || path == "/Applications/Antigravity IDE.app" else {
            return nil
        }
        return ["path": path, "pid": String(app.processIdentifier),
                "id": app.bundleIdentifier ?? "", "active": String(app.isActive)]
    }
    let data = try JSONSerialization.data(withJSONObject: output, options: [.sortedKeys])
    print(String(decoding: data, as: UTF8.self))
}
