import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";

import MetricTile from "../../components/MetricTile";
import {
  getInventoryBalances,
  installToRack,
  receiveInventory,
} from "../../lib/inventory";
import { getRackStatus, RackStatus } from "../../lib/rpc/getRackStatus";
import { supabase } from "../../lib/supabase";

type RackSuggestion = {
  id: string;
  rack_pn: string | null;
};

type MetricsRow = {
  org_id: string;
  total_racks: number | null;
  verified_racks: number | null;
  needs_validation_racks: number | null;
  unscanned_racks: number | null;
};

type InteractionRow = {
  id: string;
  user_message: string | null;
  agent_answer: string | null;
  created_at: string;
};

type ValidationPriorityRow = {
  rack_id: string;
  rack_pn: string;
  open_flag_count: number;
  risk_score: number;
  last_scanned_at: string | null;
  validated_at: string | null;
  last_is_match: boolean | null;
  queue_status: string | null;
};

const TEST_ITEM_ID = "03504739-6499-4c61-bcc6-73b3cc6eda4a";
const TEST_LOCATION_ID = "f23fa5cf-b847-4e16-a9f8-65b99b861386";
const TEST_RACK_ID = "c80ab292-4d9c-4f29-bd0f-a9b44413cc87";

function n(v: unknown): number {
  if (v === null || v === undefined) return 0;
  if (typeof v === "number") return v;
  const parsed = Number(v);
  return Number.isFinite(parsed) ? parsed : 0;
}

function fmtTime(ts: string | null | undefined) {
  if (!ts) return "—";
  try {
    return new Date(ts).toLocaleString();
  } catch {
    return ts;
  }
}

function fmtShortTime(ts: string | null | undefined) {
  if (!ts) return "—";
  try {
    return new Date(ts).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return ts;
  }
}

const QueueCard = React.memo(function QueueCard({
  item,
  isSelected,
  onPress,
}: {
  item: ValidationPriorityRow;
  isSelected: boolean;
  onPress: () => void;
}) {
  const score = n(item.risk_score);

  const riskTone =
    score >= 25
      ? {
          bg: "#7f1d1d",
          pillBg: "#fee2e2",
          pillText: "#991b1b",
          border: "#fecaca",
          label: "Critical",
        }
      : score >= 10
      ? {
          bg: "#78350f",
          pillBg: "#fef3c7",
          pillText: "#92400e",
          border: "#fde68a",
          label: "Elevated",
        }
      : {
          bg: "#0f172a",
          pillBg: "#dbeafe",
          pillText: "#1d4ed8",
          border: "#bfdbfe",
          label: "Normal",
        };

  const matchTone =
    item.last_is_match === true
      ? { bg: "#dcfce7", text: "#166534", label: "MATCH" }
      : item.last_is_match === false
      ? { bg: "#fee2e2", text: "#991b1b", label: "MISMATCH" }
      : { bg: "#e2e8f0", text: "#475569", label: "UNKNOWN" };

  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.9}
      style={{
        backgroundColor: "#ffffff",
        borderRadius: 24,
        padding: 16,
        borderWidth: 1.5,
        borderColor: isSelected ? "#3b82f6" : "#e2e8f0",
        marginTop: 12,
        shadowColor: "#020617",
        shadowOpacity: 0.06,
        shadowRadius: 14,
        shadowOffset: { width: 0, height: 6 },
        elevation: 3,
      }}
    >
      <View
        style={{
          flexDirection: "row",
          justifyContent: "space-between",
          alignItems: "flex-start",
          gap: 12,
        }}
      >
        <View style={{ flex: 1 }}>
          <Text
            style={{
              fontWeight: "900",
              color: "#0f172a",
              fontSize: 18,
              letterSpacing: -0.3,
            }}
          >
            {item.rack_pn || `${item.rack_id.slice(0, 8)}…`}
          </Text>

          <Text style={{ color: "#64748b", fontSize: 12, marginTop: 4 }}>
            Rack ID {item.rack_id.slice(0, 8)}…
          </Text>
        </View>

        <View
          style={{
            backgroundColor: riskTone.bg,
            borderRadius: 16,
            paddingHorizontal: 12,
            paddingVertical: 10,
            minWidth: 86,
            alignItems: "center",
          }}
        >
          <Text
            style={{
              color: "#cbd5e1",
              fontSize: 11,
              fontWeight: "700",
            }}
          >
            RISK
          </Text>
          <Text
            style={{
              color: "#ffffff",
              fontSize: 20,
              fontWeight: "900",
              marginTop: 2,
            }}
          >
            {score}
          </Text>
        </View>
      </View>

      <View
        style={{
          marginTop: 12,
          flexDirection: "row",
          flexWrap: "wrap",
          gap: 8,
        }}
      >
        <View
          style={{
            backgroundColor: riskTone.pillBg,
            paddingHorizontal: 10,
            paddingVertical: 6,
            borderRadius: 999,
            borderWidth: 1,
            borderColor: riskTone.border,
          }}
        >
          <Text
            style={{
              color: riskTone.pillText,
              fontWeight: "800",
              fontSize: 12,
            }}
          >
            {riskTone.label}
          </Text>
        </View>

        <View
          style={{
            backgroundColor: matchTone.bg,
            paddingHorizontal: 10,
            paddingVertical: 6,
            borderRadius: 999,
          }}
        >
          <Text
            style={{
              color: matchTone.text,
              fontWeight: "800",
              fontSize: 12,
            }}
          >
            {matchTone.label}
          </Text>
        </View>

        <View
          style={{
            backgroundColor: "#f1f5f9",
            paddingHorizontal: 10,
            paddingVertical: 6,
            borderRadius: 999,
          }}
        >
          <Text
            style={{
              color: "#475569",
              fontWeight: "800",
              fontSize: 12,
            }}
          >
            Flags {n(item.open_flag_count)}
          </Text>
        </View>

        <View
          style={{
            backgroundColor: "#ede9fe",
            paddingHorizontal: 10,
            paddingVertical: 6,
            borderRadius: 999,
          }}
        >
          <Text
            style={{
              color: "#6d28d9",
              fontWeight: "800",
              fontSize: 12,
            }}
          >
            {item.queue_status ?? "UNKNOWN"}
          </Text>
        </View>
      </View>

      <View
        style={{
          marginTop: 14,
          backgroundColor: "#f8fafc",
          borderRadius: 18,
          padding: 14,
          borderWidth: 1,
          borderColor: "#e2e8f0",
          gap: 10,
        }}
      >
        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            justifyContent: "space-between",
            gap: 10,
          }}
        >
          <View style={{ minWidth: "46%" }}>
            <Text
              style={{ color: "#94a3b8", fontSize: 11, fontWeight: "700" }}
            >
              LAST SCANNED
            </Text>
            <Text
              style={{
                color: "#0f172a",
                fontWeight: "800",
                marginTop: 4,
              }}
            >
              {fmtShortTime(item.last_scanned_at)}
            </Text>
          </View>

          <View style={{ minWidth: "46%" }}>
            <Text
              style={{ color: "#94a3b8", fontSize: 11, fontWeight: "700" }}
            >
              VALIDATED
            </Text>
            <Text
              style={{
                color: "#0f172a",
                fontWeight: "800",
                marginTop: 4,
              }}
            >
              {fmtShortTime(item.validated_at)}
            </Text>
          </View>
        </View>
      </View>
    </TouchableOpacity>
  );
});

export default function CommandCenterScreen() {
  const [sessionUserId, setSessionUserId] = useState<string | null>(null);

  const [metrics, setMetrics] = useState<MetricsRow | null>(null);

  const [rackSearch, setRackSearch] = useState("");
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [suggestions, setSuggestions] = useState<RackSuggestion[]>([]);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [selectedRackId, setSelectedRackId] = useState<string | null>(null);
  const [selectedRackPn, setSelectedRackPn] = useState<string | null>(null);

  const [queueLoading, setQueueLoading] = useState(false);
  const [queue, setQueue] = useState<ValidationPriorityRow[]>([]);
  const [queueErr, setQueueErr] = useState<string | null>(null);

  const [historyLoading, setHistoryLoading] = useState(false);
  const [history, setHistory] = useState<InteractionRow[]>([]);
  const [historyErr, setHistoryErr] = useState<string | null>(null);

  const [invOpen, setInvOpen] = useState(false);
  const [invLoading, setInvLoading] = useState(false);
  const [invRows, setInvRows] = useState<
    { item_id: string; location_id: string; qty_on_hand: number }[]
  >([]);
  const [invErr, setInvErr] = useState<string | null>(null);

  const disabledAsk = useMemo(
    () => loading || !selectedRackId || question.trim().length < 2,
    [loading, selectedRackId, question]
  );

  const selectedQueueRow = useMemo(
    () => queue.find((r) => r.rack_id === selectedRackId) ?? null,
    [queue, selectedRackId]
  );

  const heroStats = useMemo(
    () => ({
      total: n(metrics?.total_racks),
      verified: n(metrics?.verified_racks),
      mismatch: n(metrics?.needs_validation_racks),
      unscanned: n(metrics?.unscanned_racks),
    }),
    [metrics]
  );

  async function loadMetrics() {
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      const userId = session?.user?.id;
      if (!userId) {
        setMetrics(null);
        return;
      }

      const { data: membership, error: membershipError } = await supabase
        .from("user_org_memberships")
        .select("org_id")
        .eq("user_id", userId)
        .limit(1)
        .single();

      if (membershipError) {
        console.log("membership load error", membershipError.message);
        setMetrics(null);
        return;
      }

      const { data, error } = await supabase
        .from("v_command_center_summary")
        .select(
          "org_id,total_racks,verified_racks,needs_validation_racks,unscanned_racks"
        )
        .eq("org_id", membership.org_id)
        .maybeSingle();

      if (error) throw error;

      setMetrics((data ?? null) as MetricsRow | null);
    } catch (e: any) {
      console.log("metrics load error", e?.message ?? e);
      setMetrics(null);
    }
  }

  async function loadPriorityQueue() {
    try {
      setQueueErr(null);
      setQueueLoading(true);

      const { data, error } = await supabase
        .from("v_validation_priority_queue")
        .select("*")
        .order("risk_score", { ascending: false })
        .order("last_scanned_at", { ascending: false });

      if (error) throw error;

      setQueue((data ?? []) as ValidationPriorityRow[]);
    } catch (e: any) {
      setQueue([]);
      setQueueErr(e?.message ?? String(e));
    } finally {
      setQueueLoading(false);
    }
  }

  async function loadHistory(rackId: string) {
    try {
      setHistoryErr(null);
      setHistoryLoading(true);

      const { data, error } = await supabase
        .from("agent_interactions")
        .select("id,user_message,agent_answer,created_at")
        .eq("context_type", "rack")
        .eq("context_id", rackId)
        .order("created_at", { ascending: false })
        .limit(20);

      if (error) throw error;
      setHistory((data ?? []) as InteractionRow[]);
    } catch (e: any) {
      setHistory([]);
      setHistoryErr(e?.message ?? String(e));
    } finally {
      setHistoryLoading(false);
    }
  }

  async function refreshAll() {
    await Promise.all([loadMetrics(), loadPriorityQueue()]);
    if (selectedRackId) {
      await loadHistory(selectedRackId);
    }
  }

  async function refreshInventory() {
    try {
      setInvErr(null);
      setInvLoading(true);
      const rows = await getInventoryBalances();
      setInvRows(rows);
    } catch (e: any) {
      setInvRows([]);
      setInvErr(e?.message ?? String(e));
    } finally {
      setInvLoading(false);
    }
  }

  async function receiveOneTest() {
    try {
      setInvErr(null);
      setInvLoading(true);

      await receiveInventory({
        itemId: TEST_ITEM_ID,
        locationId: TEST_LOCATION_ID,
        qty: 1,
        referenceType: "command_center_receive_test",
      });

      const rows = await getInventoryBalances();
      setInvRows(rows);
    } catch (e: any) {
      setInvErr(e?.message ?? String(e));
    } finally {
      setInvLoading(false);
    }
  }

  async function installOneTest() {
    try {
      setInvErr(null);
      setInvLoading(true);

      const res = await installToRack({
        itemId: TEST_ITEM_ID,
        rackId: TEST_RACK_ID,
        locationId: TEST_LOCATION_ID,
        qty: 1,
      });

      console.log("installToRack result:", res);

      const rows = await getInventoryBalances();
      setInvRows(rows);
    } catch (e: any) {
      setInvErr(e?.message ?? String(e));
    } finally {
      setInvLoading(false);
    }
  }

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSessionUserId(data?.session?.user?.id ?? null);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      setSessionUserId(session?.user?.id ?? null);
    });

    void loadMetrics();
    void loadPriorityQueue();

    return () => sub.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    const q = rackSearch.trim();

    if (q.length < 2) {
      setSuggestions([]);
      return;
    }

    if (debounceRef.current) clearTimeout(debounceRef.current);

    debounceRef.current = setTimeout(async () => {
      try {
        const { data, error } = await supabase
          .from("racks")
          .select("id,rack_pn")
          .ilike("rack_pn", `%${q}%`)
          .limit(6);

        if (error) throw error;
        setSuggestions((data ?? []) as RackSuggestion[]);
      } catch {
        setSuggestions([]);
      }
    }, 220);

    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [rackSearch]);

  async function validateSelectedRack() {
    if (!selectedRackId) {
      Alert.alert("Pick a rack", "Select a rack first.");
      return;
    }

    try {
      const { error } = await supabase.rpc("complete_rack_validation", {
        p_rack_id: selectedRackId,
      });

      if (error) throw error;

      await refreshAll();
      Alert.alert("Validated", "Rack marked as validated and QA cleared.");
    } catch (e: any) {
      console.log("validateSelectedRack error", e);
      Alert.alert("Error", e?.message ?? String(e));
    }
  }

  async function askComplianceTrace() {
    if (!selectedRackId) {
      Alert.alert("Pick a rack", "Search and tap a rack first.");
      return;
    }

    const msg = question.trim();
    if (msg.length < 2) {
      Alert.alert("Type a question", "Enter a message to ask ComplianceTrace.");
      return;
    }

    setLoading(true);
    try {
      const { data: sdata } = await supabase.auth.getSession();
      const uid = sdata?.session?.user?.id ?? null;

      if (!uid) {
        Alert.alert("Sign in required", "You must be signed in to ask.");
        return;
      }

      const { data: askData, error: askErr } = await supabase.rpc(
        "ask_compliance_trace",
        {
          p_context_type: "rack",
          p_context_id: selectedRackId,
          p_user_message: msg,
        }
      );
      if (askErr) throw askErr;

      const interactionId = askData as string;
      const status: RackStatus = await getRackStatus(selectedRackId);

      const answer = `Rack ${selectedRackPn ?? selectedRackId.slice(0, 8)} is ${
        status.status ?? "UNKNOWN"
      }.

${status.summary ?? ""}

Flags: ${status.open_flags ?? 0}
Validations: ${status.open_validations ?? 0}
Last scan: ${status.last_scan_at ?? "—"}`;

      const { error: setErr } = await supabase.rpc("set_agent_answer", {
        p_interaction_id: interactionId,
        p_agent_answer: answer,
      });
      if (setErr) throw setErr;

      await loadHistory(selectedRackId);
      await loadMetrics();
      await loadPriorityQueue();
      setQuestion("");

      Alert.alert("Saved", "Answer written to agent_interactions.");
    } catch (e: any) {
      console.log("Ask ComplianceTrace error", e);
      Alert.alert("Error", e?.message ?? String(e));
    } finally {
      setLoading(false);
    }
  }

  function selectSuggestion(s: RackSuggestion) {
    setSelectedRackId(s.id);
    setSelectedRackPn(s.rack_pn ?? null);
    setRackSearch(s.rack_pn ?? "");
    setSuggestions([]);
    void loadHistory(s.id);
  }

  function selectQueueRow(row: ValidationPriorityRow) {
    setSelectedRackId(row.rack_id);
    setSelectedRackPn(row.rack_pn ?? null);
    setRackSearch(row.rack_pn ?? "");
    setSuggestions([]);
    void loadHistory(row.rack_id);
  }

  return (
    <FlatList
      style={{ flex: 1, backgroundColor: "#020617" }}
      contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
      data={queue}
      keyExtractor={(item) => item.rack_id}
      removeClippedSubviews
      initialNumToRender={6}
      maxToRenderPerBatch={6}
      windowSize={7}
      updateCellsBatchingPeriod={50}
      refreshControl={
        <RefreshControl
          refreshing={queueLoading}
          onRefresh={() => void refreshAll()}
        />
      }
      ListHeaderComponent={
        <View style={{ gap: 14 }}>
          <View
            style={{
              backgroundColor: "#0f172a",
              borderRadius: 28,
              padding: 18,
              borderWidth: 1,
              borderColor: "#1e293b",
              overflow: "hidden",
            }}
          >
            <View
              style={{
                position: "absolute",
                top: -40,
                right: -20,
                width: 160,
                height: 160,
                borderRadius: 999,
                backgroundColor: "#1d4ed8",
                opacity: 0.12,
              }}
            />
            <View
              style={{
                position: "absolute",
                bottom: -30,
                left: -10,
                width: 120,
                height: 120,
                borderRadius: 999,
                backgroundColor: "#22c55e",
                opacity: 0.1,
              }}
            />

            <View
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                alignItems: "flex-start",
                gap: 12,
              }}
            >
              <View style={{ flex: 1 }}>
                <Text
                  style={{
                    fontSize: 28,
                    fontWeight: "900",
                    color: "#f8fafc",
                    letterSpacing: -0.8,
                  }}
                >
                  ComplianceTrace
                </Text>
                <Text
                  style={{
                    marginTop: 6,
                    fontSize: 14,
                    color: "#94a3b8",
                    lineHeight: 20,
                  }}
                >
                  Enforcement-first command center for rack drift, validation,
                  and operator action.
                </Text>
              </View>

              <View
                style={{
                  backgroundColor: "#111827",
                  borderRadius: 999,
                  paddingHorizontal: 10,
                  paddingVertical: 6,
                  borderWidth: 1,
                  borderColor: "#334155",
                }}
              >
                <Text
                  style={{
                    color: "#e2e8f0",
                    fontSize: 12,
                    fontWeight: "800",
                  }}
                >
                  LIVE
                </Text>
              </View>
            </View>

            <View
              style={{
                marginTop: 16,
                flexDirection: "row",
                flexWrap: "wrap",
                gap: 10,
              }}
            >
              <View
                style={{
                  backgroundColor: "#0b1220",
                  borderRadius: 16,
                  paddingHorizontal: 12,
                  paddingVertical: 10,
                  borderWidth: 1,
                  borderColor: "#1e293b",
                }}
              >
                <Text
                  style={{ color: "#64748b", fontSize: 11, fontWeight: "700" }}
                >
                  SESSION
                </Text>
                <Text
                  style={{
                    color: "#f8fafc",
                    marginTop: 4,
                    fontWeight: "800",
                  }}
                >
                  {sessionUserId
                    ? `${sessionUserId.slice(0, 8)}…`
                    : "Not signed in"}
                </Text>
              </View>

              <View
                style={{
                  backgroundColor: "#0b1220",
                  borderRadius: 16,
                  paddingHorizontal: 12,
                  paddingVertical: 10,
                  borderWidth: 1,
                  borderColor: "#1e293b",
                }}
              >
                <Text
                  style={{ color: "#64748b", fontSize: 11, fontWeight: "700" }}
                >
                  OPEN CASES
                </Text>
                <Text
                  style={{
                    color: "#f8fafc",
                    marginTop: 4,
                    fontWeight: "800",
                  }}
                >
                  {queue.length}
                </Text>
              </View>
            </View>
          </View>

          <View style={{ gap: 12 }}>
            <View style={{ flexDirection: "row", gap: 12 }}>
              <MetricTile label="Total Assets" value={heroStats.total} />
              <MetricTile label="Verified" value={heroStats.verified} />
            </View>

            <View style={{ flexDirection: "row", gap: 12 }}>
              <MetricTile label="Mismatch" value={heroStats.mismatch} />
              <MetricTile label="Unscanned" value={heroStats.unscanned} />
            </View>
          </View>

          <View
            style={{
              backgroundColor: "#ffffff",
              borderRadius: 24,
              padding: 16,
              borderWidth: 1,
              borderColor: "#e2e8f0",
            }}
          >
            <Text
              style={{
                fontSize: 16,
                fontWeight: "900",
                color: "#0f172a",
                marginBottom: 4,
              }}
            >
              Rack Lookup + AI Assist
            </Text>
            <Text
              style={{
                color: "#64748b",
                fontSize: 13,
                marginBottom: 14,
                lineHeight: 18,
              }}
            >
              Search a rack, ask a question, and act on live validation status.
            </Text>

            <View style={{ gap: 12 }}>
              <View>
                <Text
                  style={{
                    color: "#334155",
                    fontSize: 12,
                    fontWeight: "800",
                    marginBottom: 6,
                  }}
                >
                  Search Rack
                </Text>
                <TextInput
                  value={rackSearch}
                  onChangeText={setRackSearch}
                  placeholder="Search rack PN…"
                  placeholderTextColor="#94a3b8"
                  autoCapitalize="none"
                  style={{
                    borderWidth: 1,
                    borderColor: "#dbe3ee",
                    borderRadius: 16,
                    paddingHorizontal: 14,
                    paddingVertical: 12,
                    color: "#0f172a",
                    backgroundColor: "#f8fafc",
                  }}
                />
              </View>

              {suggestions.length > 0 && (
                <View
                  style={{
                    borderWidth: 1,
                    borderColor: "#e2e8f0",
                    borderRadius: 16,
                    overflow: "hidden",
                    backgroundColor: "#f8fafc",
                  }}
                >
                  {suggestions.map((s, idx) => (
                    <TouchableOpacity
                      key={s.id}
                      onPress={() => selectSuggestion(s)}
                      style={{
                        padding: 12,
                        borderTopWidth: idx === 0 ? 0 : 1,
                        borderTopColor: "#e2e8f0",
                      }}
                    >
                      <Text style={{ fontWeight: "900", color: "#0f172a" }}>
                        {s.rack_pn ?? s.id.slice(0, 8)}
                      </Text>
                      <Text
                        style={{ color: "#64748b", fontSize: 12, marginTop: 3 }}
                      >
                        {s.id}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}

              <View>
                <Text
                  style={{
                    color: "#334155",
                    fontSize: 12,
                    fontWeight: "800",
                    marginBottom: 6,
                  }}
                >
                  Ask ComplianceTrace
                </Text>
                <TextInput
                  value={question}
                  onChangeText={setQuestion}
                  placeholder="What is the current compliance status of this rack?"
                  placeholderTextColor="#94a3b8"
                  multiline
                  style={{
                    minHeight: 96,
                    borderWidth: 1,
                    borderColor: "#dbe3ee",
                    borderRadius: 16,
                    paddingHorizontal: 14,
                    paddingVertical: 12,
                    color: "#0f172a",
                    backgroundColor: "#f8fafc",
                    textAlignVertical: "top",
                  }}
                />
              </View>

              <View
                style={{
                  backgroundColor: "#f8fafc",
                  borderRadius: 18,
                  padding: 12,
                  borderWidth: 1,
                  borderColor: "#e2e8f0",
                }}
              >
                <Text
                  style={{ color: "#64748b", fontSize: 12, fontWeight: "800" }}
                >
                  SELECTED RACK
                </Text>
                <Text
                  style={{
                    color: "#0f172a",
                    marginTop: 6,
                    fontWeight: "900",
                    fontSize: 16,
                  }}
                >
                  {selectedRackPn ??
                    (selectedRackId
                      ? selectedRackId.slice(0, 8)
                      : "None selected")}
                </Text>

                {selectedQueueRow ? (
                  <View
                    style={{
                      flexDirection: "row",
                      gap: 8,
                      flexWrap: "wrap",
                      marginTop: 10,
                    }}
                  >
                    <View
                      style={{
                        backgroundColor: "#dbeafe",
                        paddingHorizontal: 10,
                        paddingVertical: 6,
                        borderRadius: 999,
                      }}
                    >
                      <Text
                        style={{
                          color: "#1d4ed8",
                          fontWeight: "800",
                          fontSize: 12,
                        }}
                      >
                        Risk {selectedQueueRow.risk_score}
                      </Text>
                    </View>

                    <View
                      style={{
                        backgroundColor: "#ede9fe",
                        paddingHorizontal: 10,
                        paddingVertical: 6,
                        borderRadius: 999,
                      }}
                    >
                      <Text
                        style={{
                          color: "#6d28d9",
                          fontWeight: "800",
                          fontSize: 12,
                        }}
                      >
                        {selectedQueueRow.queue_status ?? "UNKNOWN"}
                      </Text>
                    </View>
                  </View>
                ) : null}
              </View>

              <View style={{ flexDirection: "row", gap: 10 }}>
                <Pressable
                  onPress={() => void askComplianceTrace()}
                  disabled={disabledAsk}
                  style={{
                    flex: 1,
                    backgroundColor: disabledAsk ? "#cbd5e1" : "#0f172a",
                    paddingVertical: 14,
                    borderRadius: 16,
                    alignItems: "center",
                  }}
                >
                  {loading ? (
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 10,
                      }}
                    >
                      <ActivityIndicator color="#ffffff" />
                      <Text style={{ color: "#ffffff", fontWeight: "900" }}>
                        Processing…
                      </Text>
                    </View>
                  ) : (
                    <Text style={{ color: "#ffffff", fontWeight: "900" }}>
                      Ask ComplianceTrace
                    </Text>
                  )}
                </Pressable>

                <Pressable
                  onPress={() => void validateSelectedRack()}
                  disabled={!selectedRackId}
                  style={{
                    flex: 1,
                    backgroundColor: !selectedRackId ? "#cbd5e1" : "#16a34a",
                    paddingVertical: 14,
                    borderRadius: 16,
                    alignItems: "center",
                  }}
                >
                  <Text style={{ color: "#ffffff", fontWeight: "900" }}>
                    Validate Rack
                  </Text>
                </Pressable>
              </View>
            </View>
          </View>

          <View
            style={{
              backgroundColor: "#ffffff",
              borderRadius: 24,
              padding: 16,
              borderWidth: 1,
              borderColor: "#e2e8f0",
            }}
          >
            <View
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: 8,
              }}
            >
              <View>
                <Text
                  style={{
                    fontSize: 16,
                    fontWeight: "900",
                    color: "#0f172a",
                  }}
                >
                  Rack History
                </Text>
                <Text
                  style={{ color: "#64748b", fontSize: 12, marginTop: 4 }}
                >
                  Conversation and agent output for the selected rack.
                </Text>
              </View>

              <Pressable
                onPress={() => {
                  if (selectedRackId) void loadHistory(selectedRackId);
                }}
                disabled={!selectedRackId || historyLoading}
                style={{
                  backgroundColor:
                    !selectedRackId || historyLoading ? "#e2e8f0" : "#eff6ff",
                  paddingHorizontal: 12,
                  paddingVertical: 8,
                  borderRadius: 12,
                }}
              >
                <Text
                  style={{
                    color:
                      !selectedRackId || historyLoading ? "#64748b" : "#1d4ed8",
                    fontWeight: "800",
                    fontSize: 12,
                  }}
                >
                  Refresh
                </Text>
              </Pressable>
            </View>

            {!selectedRackId ? (
              <Text style={{ color: "#64748b" }}>
                Select a rack from the queue or search results.
              </Text>
            ) : historyLoading ? (
              <Text style={{ color: "#64748b" }}>Loading history…</Text>
            ) : historyErr ? (
              <Text style={{ color: "#b91c1c" }}>Error: {historyErr}</Text>
            ) : history.length === 0 ? (
              <Text style={{ color: "#64748b" }}>No interactions yet.</Text>
            ) : (
              history.map((h, idx) => (
                <View
                  key={h.id}
                  style={{
                    paddingTop: idx === 0 ? 4 : 14,
                    paddingBottom: 4,
                    borderTopWidth: idx === 0 ? 0 : 1,
                    borderTopColor: "#e2e8f0",
                  }}
                >
                  <View
                    style={{
                      backgroundColor: "#eff6ff",
                      padding: 12,
                      borderRadius: 16,
                      marginBottom: 8,
                    }}
                  >
                    <Text style={{ color: "#1e3a8a", fontWeight: "900" }}>
                      Q
                    </Text>
                    <Text style={{ color: "#0f172a", marginTop: 4 }}>
                      {h.user_message ?? "(no message)"}
                    </Text>
                  </View>

                  <View
                    style={{
                      backgroundColor: "#f8fafc",
                      padding: 12,
                      borderRadius: 16,
                    }}
                  >
                    <Text style={{ color: "#0f172a", fontWeight: "900" }}>
                      A
                    </Text>
                    <Text style={{ color: "#334155", marginTop: 4 }}>
                      {h.agent_answer ?? "(no answer)"}
                    </Text>
                  </View>

                  <Text style={{ color: "#94a3b8", fontSize: 12, marginTop: 8 }}>
                    {fmtTime(h.created_at)}
                  </Text>
                </View>
              ))
            )}
          </View>

          <View
            style={{
              backgroundColor: "#ffffff",
              borderRadius: 24,
              padding: 16,
              borderWidth: 1,
              borderColor: "#e2e8f0",
            }}
          >
            <Pressable
              onPress={() => setInvOpen((v) => !v)}
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <View>
                <Text
                  style={{
                    fontSize: 16,
                    fontWeight: "900",
                    color: "#0f172a",
                  }}
                >
                  Inventory Tools
                </Text>
                <Text
                  style={{ color: "#64748b", fontSize: 12, marginTop: 4 }}
                >
                  Optional testing actions for inventory movement tonight.
                </Text>
              </View>

              <View
                style={{
                  backgroundColor: invOpen ? "#dbeafe" : "#f1f5f9",
                  borderRadius: 999,
                  paddingHorizontal: 12,
                  paddingVertical: 8,
                }}
              >
                <Text
                  style={{
                    color: invOpen ? "#1d4ed8" : "#475569",
                    fontWeight: "800",
                    fontSize: 12,
                  }}
                >
                  {invOpen ? "Hide" : "Show"}
                </Text>
              </View>
            </Pressable>

            {invOpen && (
              <View style={{ marginTop: 14, gap: 12 }}>
                {invErr ? (
                  <Text style={{ color: "#b91c1c" }}>Error: {invErr}</Text>
                ) : null}

                <View
                  style={{ flexDirection: "row", gap: 10, flexWrap: "wrap" }}
                >
                  <Pressable
                    onPress={() => void refreshInventory()}
                    disabled={invLoading}
                    style={{
                      backgroundColor: invLoading ? "#cbd5e1" : "#0f172a",
                      paddingVertical: 11,
                      paddingHorizontal: 14,
                      borderRadius: 14,
                    }}
                  >
                    <Text style={{ color: "#ffffff", fontWeight: "900" }}>
                      {invLoading ? "Loading…" : "Refresh"}
                    </Text>
                  </Pressable>

                  <Pressable
                    onPress={() => void receiveOneTest()}
                    disabled={invLoading}
                    style={{
                      backgroundColor: invLoading ? "#cbd5e1" : "#334155",
                      paddingVertical: 11,
                      paddingHorizontal: 14,
                      borderRadius: 14,
                    }}
                  >
                    <Text style={{ color: "#ffffff", fontWeight: "900" }}>
                      +1 Receive
                    </Text>
                  </Pressable>

                  <Pressable
                    onPress={() => void installOneTest()}
                    disabled={invLoading}
                    style={{
                      backgroundColor: invLoading ? "#cbd5e1" : "#334155",
                      paddingVertical: 11,
                      paddingHorizontal: 14,
                      borderRadius: 14,
                    }}
                  >
                    <Text style={{ color: "#ffffff", fontWeight: "900" }}>
                      Install (-1)
                    </Text>
                  </Pressable>
                </View>

                <View
                  style={{
                    backgroundColor: "#f8fafc",
                    borderRadius: 16,
                    padding: 12,
                    borderWidth: 1,
                    borderColor: "#e2e8f0",
                  }}
                >
                  {invRows.length === 0 ? (
                    <Text style={{ color: "#64748b", fontSize: 12 }}>
                      No rows loaded yet.
                    </Text>
                  ) : (
                    invRows.map((r) => (
                      <Text
                        key={`${r.item_id}-${r.location_id}`}
                        style={{
                          fontSize: 12,
                          color: "#334155",
                          marginBottom: 6,
                        }}
                      >
                        item {r.item_id.slice(0, 8)}… @ loc{" "}
                        {r.location_id.slice(0, 8)}… = {r.qty_on_hand}
                      </Text>
                    ))
                  )}
                </View>
              </View>
            )}
          </View>

          <View
            style={{
              backgroundColor: "#ffffff",
              borderRadius: 24,
              padding: 16,
              borderWidth: 1,
              borderColor: "#e2e8f0",
            }}
          >
            <View
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                alignItems: "flex-start",
                gap: 12,
              }}
            >
              <View style={{ flex: 1 }}>
                <Text
                  style={{
                    fontSize: 16,
                    fontWeight: "900",
                    color: "#0f172a",
                  }}
                >
                  Validation Priority Queue
                </Text>
                <Text
                  style={{ color: "#64748b", fontSize: 12, marginTop: 4 }}
                >
                  Sorted by risk score, then most recent scan time.
                </Text>
              </View>

              <Pressable
                onPress={() => void refreshAll()}
                style={{
                  backgroundColor: "#eff6ff",
                  paddingHorizontal: 12,
                  paddingVertical: 8,
                  borderRadius: 12,
                }}
              >
                <Text
                  style={{ color: "#1d4ed8", fontWeight: "800", fontSize: 12 }}
                >
                  Refresh
                </Text>
              </Pressable>
            </View>

            {queueErr ? (
              <Text style={{ color: "#b91c1c", marginTop: 8 }}>
                Error: {queueErr}
              </Text>
            ) : null}
          </View>
        </View>
      }
      renderItem={({ item }) => (
        <QueueCard
          item={item}
          isSelected={item.rack_id === selectedRackId}
          onPress={() => selectQueueRow(item)}
        />
      )}
      ListEmptyComponent={
        <View
          style={{
            marginTop: 12,
            backgroundColor: "#ffffff",
            borderRadius: 24,
            padding: 18,
            borderWidth: 1,
            borderColor: "#e2e8f0",
          }}
        >
          <Text style={{ color: "#64748b" }}>
            {queueLoading ? "Loading queue…" : "Nothing pending."}
          </Text>
        </View>
      }
    />
  );
}