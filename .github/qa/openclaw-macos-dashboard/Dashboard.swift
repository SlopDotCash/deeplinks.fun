import Foundation
import XCTest

final class Dashboard: XCTestCase {
    func testSignedAppReviewsTheExactGatewayAddressAndName() throws {
        continueAfterFailure = false
        let app = XCUIApplication(bundleIdentifier: "ai.openclaw.mac")
        let editor = app.windows.matching(NSPredicate(format: "title == %@", "Add Gateway")).firstMatch
        XCTAssertFalse(editor.exists, "Gateway editor appeared before dispatch")
        let link = try String(contentsOfFile: NativeScope.urlFile, encoding: .utf8)
            .trimmingCharacters(in: .whitespacesAndNewlines)
        let address = "https://gateway.example.invalid:18443/team/openclaw/"
        let name = "Research + équipe & West"
        let uri = try XCTUnwrap(URLComponents(string: link))
        XCTAssertEqual(uri.scheme, "openclaw")
        XCTAssertEqual(uri.host, "gateway")
        XCTAssertEqual(uri.path, "/add")
        XCTAssertEqual(uri.queryItems, [URLQueryItem(name: "url", value: address), URLQueryItem(name: "name", value: name)])

        let delivery = Process()
        delivery.executableURL = URL(fileURLWithPath: "/usr/bin/open")
        delivery.arguments = [link]
        try delivery.run()
        delivery.waitUntilExit()
        XCTAssertEqual(delivery.terminationStatus, 0)

        let opened = editor.waitForExistence(timeout: 30)
        if !opened { print(app.debugDescription) }
        XCTAssertTrue(opened, "The signed app did not show its Add Gateway window")
        XCTAssertFalse(editor.frame.isEmpty)
        let endpoint = editor.textFields.matching(NSPredicate(format: "value == %@", address)).firstMatch
        if !endpoint.exists { print(editor.debugDescription) }
        XCTAssertTrue(endpoint.exists, "Add Gateway did not show the exact editable HTTPS endpoint")
        XCTAssertFalse(endpoint.frame.isEmpty)
        let nameField = editor.textFields.matching(NSPredicate(format: "value == %@", name)).firstMatch
        if !nameField.exists { print(editor.debugDescription) }
        XCTAssertTrue(nameField.exists, "Add Gateway did not show the exact editable display name")
        XCTAssertFalse(nameField.frame.isEmpty)
        let connect = editor.buttons.matching(NSPredicate(format: "label == %@", "Connect")).firstMatch
        XCTAssertTrue(connect.exists, "Add Gateway did not show the Connect review control")
        XCTAssertFalse(connect.frame.isEmpty)
        print("OPENCLAW_GATEWAY_REVIEW bundle=ai.openclaw.mac window=\(editor.title) endpoint=\(address) displayName=\(name) connect=\(connect.label) connectWasClicked=false")

        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = "signed-openclaw-gateway"
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
