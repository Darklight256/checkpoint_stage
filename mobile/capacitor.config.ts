import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "ir.chkpnt.worker",
  appName: "چک‌پوینت کارمند",
  webDir: "dist",
  server: {
    androidScheme: "https",
  },
  android: {
    // Required by @capacitor-community/background-geolocation: without the
    // legacy bridge, Android halts background location updates ~5 minutes
    // after the app is backgrounded. See the plugin README (Android section).
    useLegacyBridge: true,
  },
  plugins: {
    // Background location keeps running with a persistent notification.
    BackgroundGeolocation: {},
    // Route fetch() through the native HTTP stack so location/sync uploads survive
    // the WebView's background request throttling after ~5 minutes backgrounded.
    CapacitorHttp: { enabled: true },
  },
};

export default config;
