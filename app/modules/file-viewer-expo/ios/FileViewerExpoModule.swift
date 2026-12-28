import ExpoModulesCore
import QuickLook
import UIKit

/// Shows a file with Quick Look, the viewer the Files app uses, on top of
/// Seixo. The share sheet used before offered to pass a file on but, for most
/// kinds, no way to simply look at it.
public class FileViewerExpoModule: Module {
  private var shown: ShownFile?

  public func definition() -> ModuleDefinition {
    Name("FileViewerExpo")

    /// False when the iPhone cannot show this kind; the caller then offers
    /// the share sheet instead.
    AsyncFunction("viewFile") { (uri: String, closeOnLeave: Bool) -> Bool in
      guard let url = URL(string: uri), url.isFileURL,
        QLPreviewController.canPreview(url as NSURL),
        let presenter = self.appContext?.utilities?.currentViewController()
      else { return false }
      self.close(animated: false)
      let file = ShownFile(url: url, closeOnLeave: closeOnLeave)
      self.shown = file
      presenter.present(file.controller, animated: true)
      return true
    }.runOnQueue(.main)

    AsyncFunction("closeFile") {
      self.close(animated: true)
    }.runOnQueue(.main)

    // The app's lock is drawn underneath this viewer, so with a lock on, a
    // document left open would stay readable over it and in the app switcher.
    OnAppEntersBackground {
      let close = {
        if self.shown?.closeOnLeave == true { self.close(animated: false) }
      }
      if Thread.isMainThread { close() } else { DispatchQueue.main.async(execute: close) }
    }
  }

  private func close(animated: Bool) {
    guard let controller = shown?.controller else { return }
    shown = nil
    // Through its presenter, so that a share sheet opened from it goes too.
    controller.presentingViewController?.dismiss(animated: animated)
  }
}

/// Held by the module: the viewer keeps no strong reference to its source.
private final class ShownFile: NSObject, QLPreviewControllerDataSource {
  let controller = QLPreviewController()
  let closeOnLeave: Bool
  private let url: URL

  init(url: URL, closeOnLeave: Bool) {
    self.url = url
    self.closeOnLeave = closeOnLeave
    super.init()
    controller.dataSource = self
  }

  func numberOfPreviewItems(in controller: QLPreviewController) -> Int { 1 }

  func previewController(_ controller: QLPreviewController, previewItemAt index: Int) -> QLPreviewItem {
    url as NSURL
  }
}
