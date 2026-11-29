// Builds the Android app for phones' processors only (ARM, 32 and 64 bit).
//
// React Native's template also builds for x86 and x86_64, which only
// emulators and a handful of old tablets use. Each copy of the native
// libraries (React Native, Hermes, our Rust crypto) is repeated per
// processor, so leaving those two out took the APK from 162 MB to about half
// (2026-11-29): it is downloaded by hand, often on mobile data.
const { withGradleProperties } = require('expo/config-plugins');

module.exports = function withPhoneAbisOnly(config) {
  return withGradleProperties(config, (cfg) => {
    cfg.modResults = cfg.modResults.filter(
      (item) => !(item.type === 'property' && item.key === 'reactNativeArchitectures'),
    );
    cfg.modResults.push({ type: 'property', key: 'reactNativeArchitectures', value: 'armeabi-v7a,arm64-v8a' });
    return cfg;
  });
};
