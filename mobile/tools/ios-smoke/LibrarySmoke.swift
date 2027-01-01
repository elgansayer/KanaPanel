import UIKit
import XCTest

final class LibrarySmoke: XCTestCase {
    private func hasContent(_ shot: XCUIScreenshot) -> Bool {
        guard let image = shot.image.cgImage else { return false }
        let width = 24, height = 48
        guard let thumb = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8,
                                    bytesPerRow: width * 4, space: CGColorSpaceCreateDeviceRGB(),
                                    bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue),
              let bytes = thumb.data?.assumingMemoryBound(to: UInt8.self) else { return false }
        thumb.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
        // Ignore the status bar. A simulator screenshot with only its system chrome is not useful.
        return (5..<(height - 5)).contains { y in
            (0..<width).contains { x in
                let i = (y * width + x) * 4
                return max(bytes[i], bytes[i + 1], bytes[i + 2]) > 40
            }
        }
    }

    private func capture(_ name: String, app: XCUIApplication? = nil) {
        let screen = XCUIScreen.main
        var screenshot = app?.screenshot() ?? screen.screenshot()
        if !hasContent(screenshot) {
            // The hosted simulator can report the accessibility tree before compositing the WebView.
            Thread.sleep(forTimeInterval: 0.5)
            screenshot = screen.screenshot()
        }
        let attachment = XCTAttachment(screenshot: screenshot)
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }

    private func reachable(_ element: XCUIElement) {
        XCTAssertTrue(element.waitForExistence(timeout: 30), element.description)
        XCTAssertTrue(element.isEnabled)
        XCTAssertTrue(element.isHittable)
    }

    func testLibraryAndFilePicker() {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        app.launch()
        let web = app.webViews.firstMatch
        let library = web.buttons["My comics"].firstMatch
        reachable(library)
        library.tap()
        let addComic = web.buttons["Add a comic"].firstMatch
        reachable(addComic)
        capture("My comics", app: app)
        addComic.tap()

        let choose = web.buttons["Choose comic files"].firstMatch
        reachable(choose)
        reachable(web.buttons["Close"].firstMatch)
        reachable(web.descendants(matching: .any).matching(
            NSPredicate(format: "label == %@", "Add from a link")
        ).firstMatch)
        capture("Add a comic", app: app)
        choose.tap()

        // WebKit presents a source menu when the input accepts files and photos.
        let files = app.buttons.matching(
            NSPredicate(format: "label IN %@", ["Choose Files", "Choose File", "Browse…"])
        ).firstMatch
        if files.waitForExistence(timeout: 8) {
            reachable(files)
            capture("File sources")
            files.tap()
        }

        // Recent iOS versions expose the document browser as a root element, with tabs
        // and a visible Recents heading instead of an accessible navigation bar.
        let documentBrowser = app.otherElements.matching(
            NSPredicate(format: "identifier BEGINSWITH %@", "DOC.browsingRoot")
        ).firstMatch
        let browse = app.buttons["Browse"].firstMatch
        let recents = app.buttons["Recents"].firstMatch
        let pickerOpened = NSPredicate { _, _ in
            documentBrowser.exists || (browse.isHittable && recents.isHittable)
        }
        let picker = XCTNSPredicateExpectation(predicate: pickerOpened, object: app)
        XCTAssertEqual(XCTWaiter.wait(for: [picker], timeout: 30), .completed, app.debugDescription)
        capture("Files")
    }
}
