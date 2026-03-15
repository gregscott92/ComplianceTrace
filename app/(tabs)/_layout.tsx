import { Tabs } from "expo-router";
import React from "react";
import { Image, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

function AppHeader() {
  return (
    <View
      style={{
        height: 60,
        backgroundColor: "#0F172A",
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        paddingHorizontal: 20,
        borderBottomWidth: 1,
        borderBottomColor: "#22304d",
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <Image
          source={require("../../assets/ct-shield.png")}
          style={{
            width: 32,
            height: 32,
            marginRight: 10,
          }}
        />
        <Text
          style={{
            color: "white",
            fontSize: 20,
            fontWeight: "700",
          }}
        >
          ComplianceTrace
        </Text>
      </View>

      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <View
          style={{
            width: 8,
            height: 8,
            borderRadius: 4,
            backgroundColor: "#22c55e",
            marginRight: 6,
          }}
        />
        <Text style={{ color: "#94a3b8", fontSize: 12 }}>
          System Online
        </Text>
      </View>
    </View>
  );
}

export default function TabsLayout() {
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: "#F4F6F8" }}>
      <AppHeader />
      <View style={{ flex: 1 }}>
        <Tabs screenOptions={{ headerShown: false }}>
          <Tabs.Screen
            name="mvp"
            options={{
              title: "Scan",
            }}
          />
          <Tabs.Screen
            name="command-center"
            options={{
              title: "Command Center",
            }}
          />
        </Tabs>
      </View>
    </SafeAreaView>
  );
}