import XCTest
final class T: XCTestCase {
  let out = "/tmp/duo/"
  func shot(_ n: String) { try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: out + n + ".png")) }
  func dump(_ a: XCUIApplication, _ n: String) { try? a.debugDescription.write(toFile: out + n + ".txt", atomically: true, encoding: .utf8) }
  func tapAny(_ apps: [XCUIApplication], _ names: [String], _ wait: Double = 6) -> Bool {
    let end = Date().addingTimeInterval(wait)
    repeat {
      for a in apps { for n in names {
        let q = a.descendants(matching: .any).matching(NSPredicate(format: "(elementType == 9 OR elementType == 75 OR elementType == 48) AND (label ==[c] %@ OR identifier == %@)", n, n))
        if q.count > 0, q.firstMatch.exists { let e = q.firstMatch; if e.isHittable { e.tap() } else { e.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap() }; return true }
      } }
      sleep(1)
    } while Date() < end
    return false
  }
  func testAll() {
    continueAfterFailure = true
    let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari"), board = XCUIApplication(bundleIdentifier: "com.apple.springboard")
    for v in ["c", "p", "t", "f"] {
      safari.launch(); sleep(3)
      XCUIDevice.shared.system.open(URL(string: "http://localhost:8090/\(v)")!); sleep(5)
      shot("safari-\(v)"); if v == "c" { dump(safari, "safari") }
      if !tapAny([safari], ["ShareButton", "Share"], 3) { _ = tapAny([safari], ["MoreMenuButton", "More", "Page Menu", "PageFormatMenuButton"], 3); sleep(1); if v == "c" { dump(safari, "more"); shot("more") }; _ = tapAny([safari], ["ShareButton", "Share"], 4) }
      sleep(2); shot("share-\(v)"); if v == "c" { dump(safari, "share") }
      if !tapAny([safari], ["Add to Home Screen"], 3) { safari.swipeUp(); sleep(1); if !tapAny([safari], ["Add to Home Screen"], 3) { _ = tapAny([safari], ["View More", "More"], 3); sleep(1); _ = tapAny([safari], ["Add to Home Screen"], 4) } }
      sleep(3); shot("add-\(v)"); if v == "c" { dump(safari, "add") }
      _ = tapAny([safari, board], ["Add"], 5); sleep(3)
      XCUIDevice.shared.press(.home); sleep(2); shot("home-\(v)")
      let icon = board.icons["P\(v)"]
      if icon.waitForExistence(timeout: 6) { icon.tap() } else { dump(board, "board-\(v)"); continue }
      sleep(6); shot("app-\(v)")
      let size = board.frame.size
      func at(_ x: CGFloat, _ y: CGFloat) -> XCUICoordinate { board.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: x, dy: y)) }
      for y in [204.0, 324.0, size.height - 116] { at(size.width - 42, y).tap(); sleep(1) }
      at(60, size.height - 116).tap(); sleep(1)
      at(size.width - 42, 500).press(forDuration: 0.05, thenDragTo: at(size.width - 42, 250)); sleep(1); shot("app-\(v)-col-drag")
      at(200, 500).press(forDuration: 0.05, thenDragTo: at(200, 250)); sleep(1)
      at(300, 400).press(forDuration: 0.05, thenDragTo: at(100, 400)); sleep(1); shot("app-\(v)-after")
      XCUIDevice.shared.press(.home); sleep(2)
      icon.tap(); sleep(4); shot("app-\(v)-back")
      XCUIDevice.shared.press(.home); sleep(1)
    }
  }
}
