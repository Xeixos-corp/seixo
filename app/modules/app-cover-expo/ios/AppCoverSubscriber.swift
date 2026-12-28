import ExpoModulesCore
import UIKit

/**
 Covers the app with its launch image whenever it is not in front.

 Swiping up to change apps shows a miniature of each one, and iOS keeps that
 picture on disk. Without this it was whatever was on screen, so an open
 conversation could be read by whoever is beside the person, even with the app
 lock on: the lock only closes once the app has left the screen.

 Native, and not a view in JavaScript, because it must be there before iOS
 takes the picture, and nothing guarantees JavaScript gets to draw in time.

 It appears as soon as the app stops being active, because the miniature is
 live from the first moment of the swipe. iOS says the same for Control Centre,
 a permission question or the banner of a phone call, and does not say which,
 so the cover shows behind those too, and goes as soon as they do.

 Always on, with no setting: it takes nothing away from anyone. It does not
 stop screenshots, which iOS gives no way to block. On Android the system
 already blanks conversations (FLAG_SECURE).
 */
public class AppCoverSubscriber: ExpoAppDelegateSubscriber {
  private var covers: [UIView] = []

  public func applicationWillResignActive(_ application: UIApplication) {
    cover(application)
  }

  /// Again here, in case a window appeared while the app was already inactive.
  public func applicationDidEnterBackground(_ application: UIApplication) {
    cover(application)
  }

  public func applicationDidBecomeActive(_ application: UIApplication) {
    let leaving = covers
    covers = []
    UIView.animate(withDuration: 0.15, animations: {
      leaving.forEach { $0.alpha = 0 }
    }, completion: { _ in
      leaving.forEach { $0.removeFromSuperview() }
    })
  }

  private func cover(_ application: UIApplication) {
    let windows = application.connectedScenes
      .compactMap { $0 as? UIWindowScene }
      .flatMap { $0.windows }
      .filter { !$0.isHidden }
    for window in windows {
      // On the window itself, so it is also above whatever is presented: a
      // photo, a video or a file open full screen.
      if let existing = covers.first(where: { $0.superview === window }) {
        window.bringSubviewToFront(existing)
        continue
      }
      let cover = makeCover(frame: window.bounds)
      window.addSubview(cover)
      covers.append(cover)
    }
  }

  /// The launch screen again (app.json, expo-splash-screen): the stone on the
  /// app's cream, or on its dark grey.
  private func makeCover(frame: CGRect) -> UIView {
    let cover = UIView(frame: frame)
    cover.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    cover.backgroundColor = UIColor { traits in
      traits.userInterfaceStyle == .dark
        ? UIColor(red: 0x26 / 255, green: 0x26 / 255, blue: 0x24 / 255, alpha: 1)
        : UIColor(red: 0xF5 / 255, green: 0xF1 / 255, blue: 0xEC / 255, alpha: 1)
    }
    // VoiceOver should not find the conversation underneath.
    cover.accessibilityViewIsModal = true
    // Without the image the plain colour still does the job.
    if let image = UIImage(named: "SplashScreenLogo") {
      let stone = UIImageView(image: image)
      stone.contentMode = .scaleAspectFit
      stone.translatesAutoresizingMaskIntoConstraints = false
      cover.addSubview(stone)
      NSLayoutConstraint.activate([
        stone.centerXAnchor.constraint(equalTo: cover.centerXAnchor),
        stone.centerYAnchor.constraint(equalTo: cover.centerYAnchor),
        stone.widthAnchor.constraint(equalToConstant: 150),
        stone.heightAnchor.constraint(equalToConstant: 150),
      ])
    }
    return cover
  }
}
