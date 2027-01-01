import XCTest

final class LibrarySmoke: XCTestCase {
    private func capture(_ name: String) {
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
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
        capture("My comics")
        addComic.tap()

        let choose = web.buttons["Choose comic files"].firstMatch
        reachable(choose)
        reachable(web.buttons["Close"].firstMatch)
        reachable(web.descendants(matching: .any).matching(
            NSPredicate(format: "label == %@", "Add from a link")
        ).firstMatch)
        capture("Add a comic")
        choose.tap()

        // WebKit may offer photo sources before presenting the Files browser.
        let files = app.buttons.matching(
            NSPredicate(format: "label IN %@", ["Choose File", "Choose Files", "Browse…"])
        ).firstMatch
        if files.waitForExistence(timeout: 5) {
            capture("File sources")
            files.tap()
        }
        let picker = app.navigationBars.matching(
            NSPredicate(format: "identifier IN %@", ["Recents", "Browse", "On My iPhone", "iCloud Drive"])
        ).firstMatch
        XCTAssertTrue(picker.waitForExistence(timeout: 20), app.debugDescription)
        capture("Files")
    }
}
