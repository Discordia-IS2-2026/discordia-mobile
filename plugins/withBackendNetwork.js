const { withAndroidManifest } = require('expo/config-plugins');

// Local development APKs use HTTP. HTTPS builds keep cleartext disabled.
module.exports = function withBackendNetwork(config) {
  return withAndroidManifest(config, (next) => {
    const urls = [
      process.env.EXPO_PUBLIC_API_URL || 'http://localhost:3000',
      process.env.EXPO_PUBLIC_MESSAGING_URL || 'http://localhost:4030',
      process.env.EXPO_PUBLIC_NOTIFICATIONS_SOCKET_URL ||
        process.env.EXPO_PUBLIC_API_URL ||
        'http://localhost:3000',
    ];
    const application = next.modResults.manifest.application[0];
    application.$['android:usesCleartextTraffic'] = String(
      urls.some((url) => url.startsWith('http://')),
    );
    return next;
  });
};
