import AppKit

guard CommandLine.arguments.count == 2,
      let url = URL(string: CommandLine.arguments[1]),
      let app = NSWorkspace.shared.urlForApplication(toOpen: url) else { exit(2) }
print(app.resolvingSymlinksInPath().path)
