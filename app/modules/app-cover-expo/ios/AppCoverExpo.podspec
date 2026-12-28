Pod::Spec.new do |s|
  s.name           = 'AppCoverExpo'
  s.version        = '1.0.0'
  s.summary        = 'Covers the app while it is not in front'
  s.description    = 'Puts the launch image over the app in the App Switcher, so its miniature shows no conversation.'
  s.author         = 'Seixo'
  s.homepage       = 'https://docs.expo.dev/modules/'
  # Same minimum as SignalNativeExpo and as Expo SDK 52 itself. A mismatch
  # here is what once made CocoaPods silently skip a local pod entirely --
  # see that module's podspec comment.
  s.platforms      = {
    :ios => '15.1'
  }
  s.source         = { path: '.' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = "*.swift"
end
