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

    private func reveal(_ element: XCUIElement, in web: XCUIElement) {
        XCTAssertTrue(element.waitForExistence(timeout: 30), web.debugDescription)
        for _ in 0..<4 where !element.isHittable {
            web.swipeUp()
        }
        reachable(element)
    }

    private func label(_ text: String, in view: XCUIElement) -> XCUIElement {
        view.descendants(matching: .any).matching(NSPredicate(format: "label == %@", text)).firstMatch
    }

    private func selectFixture(in app: XCUIApplication, browser: XCUIElement, browse: XCUIElement) {
        let fixture = app.descendants(matching: .any).matching(
            NSPredicate(format: "label BEGINSWITH %@ AND NOT label CONTAINS %@", "KanaPanel Import Smoke", "Actions Menu")
        ).firstMatch
        if !fixture.isHittable {
            reachable(browse)
            browse.tap()
            let documents = browser.descendants(matching: .any).matching(
                NSPredicate(format: "label == %@ OR label BEGINSWITH %@", "KanaPanel", "KanaPanel, Folder")
            ).firstMatch
            if !documents.isHittable {
                let local = label("On My iPhone", in: app)
                reachable(local)
                local.tap()
            }
            reachable(documents)
            documents.tap()
        }
        reachable(fixture)
        capture("Seeded comic in Files")
        fixture.tap()

        let confirm = app.buttons.matching(NSPredicate(format: "label IN %@", ["Open", "Add", "Done"])).firstMatch
        if browser.exists && confirm.waitForExistence(timeout: 3) && confirm.isHittable {
            reachable(confirm)
            confirm.tap()
        }
    }

    private func checkReader(_ title: String, in web: XCUIElement) {
        let chapter = web.descendants(matching: .any).matching(
            NSPredicate(format: "label BEGINSWITH %@ AND label CONTAINS %@", title, "Choose a chapter")
        ).firstMatch
        XCTAssertTrue(chapter.waitForExistence(timeout: 30), web.debugDescription)
        for page in ["Page 1", "Page 2"] {
            XCTAssertTrue(web.staticTexts[page].firstMatch.waitForExistence(timeout: 30), web.debugDescription)
        }

        // The scrolling reader groups its image inside the zoom button for accessibility.
        // The lightbox exposes the decoded image after the image has loaded.
        let zoom = web.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "Zoom panel 1 of ")).firstMatch
        reachable(zoom)
        zoom.tap()
        let image = web.images["Panel 1"].firstMatch
        XCTAssertTrue(image.waitForExistence(timeout: 30), web.debugDescription)
        XCTAssertFalse(image.frame.isEmpty)
        let close = web.buttons["Close"].firstMatch
        reachable(close)
        close.tap()
        let closed = XCTNSPredicateExpectation(predicate: NSPredicate(format: "exists == false"), object: image)
        XCTAssertEqual(XCTWaiter.wait(for: [closed], timeout: 30), .completed, web.debugDescription)
    }

    func testLibraryAndFilePicker() {
        continueAfterFailure = false
        let title = "The Lost Hat Smoke Test"
        let correctedTitle = title + " Saved"
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        app.launch()
        let web = app.webViews.firstMatch
        let navigation = web.descendants(matching: .any).matching(
            NSPredicate(format: "label BEGINSWITH %@", "Mobile navigation")
        ).firstMatch
        let library = navigation.buttons["My comics"].firstMatch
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
        selectFixture(in: app, browser: documentBrowser, browse: browse)

        let previewTitle = label(title, in: web)
        reveal(previewTitle, in: web)
        let add = web.buttons["Add comic"].firstMatch
        reachable(add)
        capture("Selected comic preview", app: app)

        // Closing the dialog flushes the draft. It should reopen without selecting the file again.
        web.buttons["Close"].firstMatch.tap()
        let closed = XCTNSPredicateExpectation(predicate: NSPredicate(format: "exists == false"), object: choose)
        XCTAssertEqual(XCTWaiter.wait(for: [closed], timeout: 30), .completed, app.debugDescription)
        app.terminate()
        app.launch()
        reachable(library)
        library.tap()
        reachable(addComic)
        addComic.tap()
        reveal(previewTitle, in: web)
        capture("Recovered import draft", app: app)

        let editDetails = label("Edit details", in: web)
        reveal(editDetails, in: web)
        editDetails.tap()
        let titleField = web.textFields["Title"].firstMatch
        reveal(titleField, in: web)
        XCTAssertEqual(titleField.value as? String, title)
        titleField.coordinate(withNormalizedOffset: CGVector(dx: 0.94, dy: 0.5)).tap()
        titleField.typeText(" Saved")
        XCTAssertEqual(titleField.value as? String, correctedTitle)
        let done = app.toolbars.buttons["Done"].firstMatch
        if done.isHittable { done.tap() }
        reachable(add)
        add.tap()

        checkReader(correctedTitle, in: web)
        capture("Imported comic reader", app: app)

        app.terminate()
        app.launch()
        reachable(library)
        library.tap()
        let savedComic = web.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", correctedTitle)).firstMatch
        reveal(savedComic, in: web)
        capture("Saved comic in library", app: app)
        savedComic.tap()
        checkReader(correctedTitle, in: web)
        capture("Reopened comic reader", app: app)
    }
}
