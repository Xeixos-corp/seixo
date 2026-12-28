Pod::Spec.new do |s|
  s.name           = 'VideoPrepExpo'
  s.version        = '1.0.0'
  s.summary        = 'Re-encodes a video on the phone before it is sent'
  s.description    = 'Shrinks a video to 720p and leaves its metadata behind, with nothing but the system frameworks.'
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
