import React from "react";
import { Text, View } from "react-native";

export default function MetricTile({
  label,
  value,
  sublabel,
}: {
  label: string;
  value: number | string;
  sublabel?: string;
}) {
  return (
    <View
      style={{
        flex: 1,
        minHeight: 118,
        backgroundColor: "#ffffff",
        borderRadius: 24,
        padding: 16,
        borderWidth: 1,
        borderColor: "#e2e8f0",
        shadowColor: "#020617",
        shadowOpacity: 0.06,
        shadowRadius: 14,
        shadowOffset: { width: 0, height: 6 },
        elevation: 3,
        overflow: "hidden",
      }}
    >
      <View
        style={{
          position: "absolute",
          top: -22,
          right: -18,
          width: 84,
          height: 84,
          borderRadius: 999,
          backgroundColor: "#eff6ff",
        }}
      />

      <View
        style={{
          position: "absolute",
          bottom: -30,
          left: -20,
          width: 72,
          height: 72,
          borderRadius: 999,
          backgroundColor: "#f8fafc",
        }}
      />

      <Text
        style={{
          color: "#64748b",
          fontSize: 11,
          fontWeight: "800",
          textTransform: "uppercase",
          letterSpacing: 0.8,
        }}
      >
        {label}
      </Text>

      <Text
        style={{
          color: "#0f172a",
          fontSize: 32,
          fontWeight: "900",
          marginTop: 10,
          letterSpacing: -1,
        }}
      >
        {value}
      </Text>

      {sublabel ? (
        <Text
          style={{
            marginTop: 8,
            color: "#475569",
            fontSize: 12,
            lineHeight: 18,
            fontWeight: "600",
          }}
        >
          {sublabel}
        </Text>
      ) : (
        <View
          style={{
            marginTop: 12,
            alignSelf: "flex-start",
            backgroundColor: "#f8fafc",
            borderRadius: 999,
            paddingHorizontal: 10,
            paddingVertical: 6,
            borderWidth: 1,
            borderColor: "#e2e8f0",
          }}
        >
          <Text
            style={{
              color: "#64748b",
              fontSize: 11,
              fontWeight: "800",
            }}
          >
            Live metric
          </Text>
        </View>
      )}
    </View>
  );
}