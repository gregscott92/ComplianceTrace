import { createClient } from "@supabase/supabase-js";
import "react-native-url-polyfill/auto";

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL ?? "";
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? "";

// Optional: if you use org scoping in app logic
export const ORG_ID = process.env.EXPO_PUBLIC_ORG_ID ?? "";

if (!supabaseUrl) {
  throw new Error(
    "supabaseUrl is required. Set EXPO_PUBLIC_SUPABASE_URL in the repo-root .env file, then restart Expo with -c."
  );
}
if (!supabaseAnonKey) {
  throw new Error(
    "supabaseAnonKey is required. Set EXPO_PUBLIC_SUPABASE_ANON_KEY in the repo-root .env file, then restart Expo with -c."
  );
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false, // important for React Native
  },
});