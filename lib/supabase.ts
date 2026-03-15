import { createClient } from "@supabase/supabase-js";
import Constants from "expo-constants";
import * as SecureStore from "expo-secure-store";
import "react-native-url-polyfill/auto";

type ExtraConfig = {
  supabaseUrl?: string;
  supabaseAnonKey?: string;
};

const extra =
  (Constants.expoConfig?.extra as ExtraConfig | undefined) ??
  ((Constants as any).manifest2?.extra as ExtraConfig | undefined) ??
  {};

const supabaseUrl =
  process.env.EXPO_PUBLIC_SUPABASE_URL ??
  extra.supabaseUrl ??
  "";

const supabaseAnonKey =
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ??
  extra.supabaseAnonKey ??
  "";

console.log("[SUPABASE DEBUG] URL Present:", !!supabaseUrl);
console.log("[SUPABASE DEBUG] Key Present:", !!supabaseAnonKey);
console.log(
  "[SUPABASE DEBUG] URL Preview:",
  supabaseUrl ? `${supabaseUrl.slice(0, 40)}...` : "MISSING"
);

const ExpoSecureStoreAdapter = {
  getItem: async (key: string): Promise<string | null> => {
    try {
      const value = await SecureStore.getItemAsync(key);
      console.log("[SUPABASE DEBUG] SecureStore getItem:", key, !!value);
      return value;
    } catch (error) {
      console.log("[SUPABASE DEBUG] SecureStore getItem error:", error);
      return null;
    }
  },

  setItem: async (key: string, value: string): Promise<void> => {
    try {
      await SecureStore.setItemAsync(key, value);
      console.log("[SUPABASE DEBUG] SecureStore setItem:", key, true);
    } catch (error) {
      console.log("[SUPABASE DEBUG] SecureStore setItem error:", error);
    }
  },

  removeItem: async (key: string): Promise<void> => {
    try {
      await SecureStore.deleteItemAsync(key);
      console.log("[SUPABASE DEBUG] SecureStore removeItem:", key, true);
    } catch (error) {
      console.log("[SUPABASE DEBUG] SecureStore removeItem error:", error);
    }
  },
};

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error(
    "Missing Supabase environment variables. Check EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY."
  );
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    storage: ExpoSecureStoreAdapter,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
    flowType: "pkce",
  },
});