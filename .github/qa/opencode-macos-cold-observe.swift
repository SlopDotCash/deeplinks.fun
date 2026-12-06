import AppKit
import CoreGraphics
import Vision

let mode = CommandLine.arguments[1]
let input = CommandLine.arguments[2]

switch mode {
case "resolve":
    if let url = URL(string: input), let app = NSWorkspace.shared.urlForApplication(toOpen: url) {
        print(app.path)
    }
case "frontmost":
    guard let pid = Int32(input),
          NSWorkspace.shared.frontmostApplication?.processIdentifier == pid else { break }
    let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
    for window in windows {
        guard window[kCGWindowOwnerPID as String] as? Int32 == pid,
              window[kCGWindowLayer as String] as? Int == 0,
              let bounds = window[kCGWindowBounds as String] as? [String: Any],
              let width = bounds["Width"] as? Double, width >= 400,
              let height = bounds["Height"] as? Double, height >= 280,
              let windowID = window[kCGWindowNumber as String] as? Int else { continue }
        print(windowID)
        break
    }
case "copy":
    guard let pid = Int32(input),
          NSWorkspace.shared.frontmostApplication?.processIdentifier == pid,
          CGPreflightPostEventAccess() else { break }
    let pasteboard = NSPasteboard.general
    pasteboard.clearContents()
    for key: CGKeyCode in [0, 8] { // A, C
        for down in [true, false] {
            let event = CGEvent(keyboardEventSource: nil, virtualKey: key, keyDown: down)
            event?.flags = .maskCommand
            event?.post(tap: .cghidEventTap)
        }
        Thread.sleep(forTimeInterval: 0.15)
    }
    if let text = pasteboard.string(forType: .string) {
        FileHandle.standardOutput.write(Data(text.utf8))
    }
case "recognize", "click":
    let click = mode == "click"
    let label = click ? CommandLine.arguments[3] : ""
    let id = click ? Int(CommandLine.arguments[4]) : nil
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.usesLanguageCorrection = false
    let image = VNImageRequestHandler(url: URL(fileURLWithPath: input))
    try image.perform([request])
    for row in request.results ?? [] {
        guard let text = row.topCandidates(1).first?.string else { continue }
        if !click { print(text); continue }
        guard text == label, let id,
              let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as? [[String: Any]],
              let window = windows.first(where: { $0[kCGWindowNumber as String] as? Int == id }),
              let pid = window[kCGWindowOwnerPID as String] as? Int32,
              pid == NSWorkspace.shared.frontmostApplication?.processIdentifier,
              let bounds = window[kCGWindowBounds as String] as? [String: Any],
              let x = bounds["X"] as? Double, let y = bounds["Y"] as? Double,
              let width = bounds["Width"] as? Double, let height = bounds["Height"] as? Double else { continue }
        let point = CGPoint(x: x + row.boundingBox.midX * width, y: y + (1 - row.boundingBox.midY) * height)
        for type in [CGEventType.leftMouseDown, .leftMouseUp] {
            CGEvent(mouseEventSource: nil, mouseType: type, mouseCursorPosition: point, mouseButton: .left)?.post(tap: .cghidEventTap)
        }
        print(text)
        break
    }
default:
    fatalError("Unknown observation mode")
}
