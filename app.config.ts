// app.config.ts
import "dotenv/config";
import type { ExpoConfig } from "expo/config";

const config: ExpoConfig = {
  name: "ComplianceTrace",
  slug: "install-time-verification",
  owner: "greg.scott92",
  version: "1.0.0",
  orientation: "portrait",
  icon: "./assets/images/icon.png",
  scheme: "compliancetrace",
  userInterfaceStyle: "automatic",
  newArchEnabled: true,
  experiments: {
    typedRoutes: true,
    reactCompiler: true,
  },
  extra: {
    supabaseUrl: process.env.EXPO_PUBLIC_SUPABASE_URL,
    supabaseAnonKey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY,
    orgId: process.env.EXPO_PUBLIC_ORG_ID,
    eas: {
      projectId: "6d3402a8-b41a-4034-bc14-786de3924673",
    },
  },
  ios: {
    supportsTablet: true,
    bundleIdentifier: "com.compliancetrace.app",
    infoPlist: {
      ITSAppUsesNonExemptEncryption: false,
    },
  },
  android: {
    package: "com.compliancetrace.app",
    permissions: ["android.permission.CAMERA"],
    adaptiveIcon: {
      foregroundImage: "./assets/images/icon.png",
      backgroundColor: "#020617",
    },
    edgeToEdgeEnabled: true,
    predictiveBackGestureEnabled: false,
  },
  web: {
    bundler: "metro",
    output: "static",
    favicon: "./assets/images/favicon.png",
  },
  plugins: [
    "expo-router",
    [
      "expo-splash-screen",
      {
        image: "./assets/images/icon.png",
        imageWidth: 220,
        resizeMode: "contain",
        backgroundColor: "#020617",
        dark: {
          backgroundColor: "#020617",
        },
      },
    ],
    [
      "expo-camera",
      {
        cameraPermission:
          "ComplianceTrace uses the camera to scan rack and component QR codes.",
        barcodeScannerEnabled: true,
      },
    ],
    "expo-secure-store",
  ],
};

export default config;