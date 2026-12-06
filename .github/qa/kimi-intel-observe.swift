import AppKit
import Vision

func textRows(_ screenshot: String) throws -> [(text: String, rect: CGRect)] {
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.recognitionLanguages = ["en-US"]
    request.usesLanguageCorrection = false
    let image = VNImageRequestHandler(url: URL(fileURLWithPath: screenshot))
    try image.perform([request])
    return (request.results ?? []).compactMap { row in
        row.topCandidates(1).first.map { ($0.string, row.boundingBox) }
    }
}

func visibleWindows(_ pid: Int) -> [[String: Any]] {
    let options: CGWindowListOption = [.optionOnScreenOnly, .excludeDesktopElements]
    let windows = CGWindowListCopyWindowInfo(options, kCGNullWindowID) as? [[String: Any]] ?? []
    return windows.filter { ($0[kCGWindowOwnerPID as String] as? Int) == pid }
}

func bounds(_ window: [String: Any]) -> CGRect? {
    guard let representation = window[kCGWindowBounds as String] as? NSDictionary else { return nil }
    return CGRect(dictionaryRepresentation: representation as CFDictionary)
}

func installButton(_ pid: Int, screenshot: String, click: Bool) throws {
    guard NSWorkspace.shared.frontmostApplication?.processIdentifier == pid_t(pid) else {
        print("Installer is not foreground")
        return
    }
    let windows = visibleWindows(pid).filter { $0[kCGWindowLayer as String] as? Int == 0 }
    let frames = windows.compactMap(bounds)
    let display = CGDisplayBounds(CGMainDisplayID())
    let rows = try textRows(screenshot).compactMap { row -> (String, CGPoint)? in
        let point = CGPoint(x: display.minX + display.width * row.rect.midX,
                            y: display.minY + display.height * (1 - row.rect.midY))
        return frames.contains(where: { $0.contains(point) }) ? (row.text, point) : nil
    }
    let words = rows.map { $0.0 }.joined(separator: "\n")
    let gate = #"(?i)terms|privacy|agreement|consent|by\s+(continuing|installing)|accept|\bagree\b|sign\s?in|log\s?in|licen[sc]e|协议|隐私|同意|条款|许可|登录|继续即|点击即|接受|授權|授权"#
    if words.range(of: gate, options: .regularExpression) != nil {
        print("Agreement, consent, or sign-in language detected")
        return
    }
    let label = #"(?i)^(install|install kimi|install now|start installation|安装|立即安装|开始安装|一键安装|安装 Kimi)$"#
    let matching = rows.filter { $0.0.range(of: label, options: .regularExpression) != nil }
    guard matching.count == 1, let (text, point) = matching.first else {
        print("Unique unconditional Install control unavailable")
        return
    }
    print("Unconditional Install control: \(text)")
    guard click, NSWorkspace.shared.frontmostApplication?.processIdentifier == pid_t(pid) else { return }
    guard let down = CGEvent(mouseEventSource: nil, mouseType: .leftMouseDown, mouseCursorPosition: point, mouseButton: .left),
          let up = CGEvent(mouseEventSource: nil, mouseType: .leftMouseUp, mouseCursorPosition: point, mouseButton: .left) else { return }
    down.post(tap: .cghidEventTap)
    up.post(tap: .cghidEventTap)
    print("Issued one stock Install click")
}


func containsWindow(_ windowID: Int, pid: Int) -> Bool {
    let onScreen = visibleWindows(pid)
    return onScreen.contains { ($0[kCGWindowNumber as String] as? Int) == windowID }
}

func minimizeOwnedWindow(_ windowID: Int, pid: Int) -> Bool {
    guard NSWorkspace.shared.frontmostApplication?.processIdentifier == pid_t(pid),
          containsWindow(windowID, pid: pid),
          let keyDown = CGEvent(keyboardEventSource: nil, virtualKey: 46, keyDown: true),
          let keyUp = CGEvent(keyboardEventSource: nil, virtualKey: 46, keyDown: false) else { return false }
    keyDown.flags = .maskCommand
    keyUp.flags = .maskCommand
    keyDown.post(tap: .cghidEventTap)
    keyUp.post(tap: .cghidEventTap)
    return true
}

let mode = CommandLine.arguments[1]
let argument = CommandLine.arguments[2]
if mode == "resolve", let url = URL(string: argument) {
    if let handler = NSWorkspace.shared.urlForApplication(toOpen: url) { print(handler.path) }
} else if mode == "recognize" {
    for row in try textRows(argument) { print(row.text) }
} else if mode == "application" {
    if let app = NSWorkspace.shared.urlForApplication(withBundleIdentifier: argument) { print(app.path) }
} else if mode == "windows", let pid = Int(argument) {
    let data = try JSONSerialization.data(withJSONObject: visibleWindows(pid), options: [.sortedKeys])
    print(String(decoding: data, as: UTF8.self))
} else if mode == "frontmost", let pid = Int(argument),
           NSWorkspace.shared.frontmostApplication?.processIdentifier == pid_t(pid) {
    for window in visibleWindows(pid) {
        guard window[kCGWindowLayer as String] as? Int == 0,
              let frame = bounds(window), frame.width >= 420, frame.height >= 320,
              let windowID = window[kCGWindowNumber as String] as? Int else { continue }
        print(windowID)
        break
    }
} else if mode == "minimize", let pid = Int(argument), let windowID = Int(CommandLine.arguments[3]) {
    if minimizeOwnedWindow(windowID, pid: pid) { print("Issued native Command-M") }
} else if (mode == "review-install" || mode == "click-install"), let pid = Int(argument) {
    try installButton(pid, screenshot: CommandLine.arguments[3], click: mode == "click-install")
}
