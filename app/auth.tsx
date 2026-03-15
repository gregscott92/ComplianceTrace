import { supabase } from "@/lib/supabase";
import React, { useEffect, useState } from "react";
import { Alert, Button, Text, TextInput, View } from "react-native";

export default function AuthScreen() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  // Optional: show current session state in logs
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      console.log("SESSION ON AUTH SCREEN:", !!data.session);
    });
  }, []);

  const signIn = async () => {
    try {
      setLoading(true);
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      Alert.alert("Signed in");
    } catch (e: any) {
      Alert.alert("Auth error", e?.message ?? String(e));
    } finally {
      setLoading(false);
    }
  };

  const signUp = async () => {
    try {
      setLoading(true);
      const { error } = await supabase.auth.signUp({ email, password });
      if (error) throw error;
      Alert.alert("Signed up", "If email confirmation is on, check your email.");
    } catch (e: any) {
      Alert.alert("Auth error", e?.message ?? String(e));
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={{ padding: 16, gap: 12 }}>
      <Text style={{ fontSize: 20, fontWeight: "600" }}>ComplianceTrace Sign-In</Text>

      <TextInput
        placeholder="email"
        autoCapitalize="none"
        keyboardType="email-address"
        value={email}
        onChangeText={setEmail}
        style={{ borderWidth: 1, padding: 10, borderRadius: 8 }}
      />
      <TextInput
        placeholder="password"
        secureTextEntry
        value={password}
        onChangeText={setPassword}
        style={{ borderWidth: 1, padding: 10, borderRadius: 8 }}
      />

      <Button title={loading ? "..." : "Sign in"} onPress={signIn} disabled={loading} />
      <Button title={loading ? "..." : "Sign up"} onPress={signUp} disabled={loading} />
    </View>
  );
}