import {
  BarcodeScanningResult,
  CameraView,
  useCameraPermissions,
} from "expo-camera";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { syncQueuedScans } from "../../lib/offlineScanQueue";
import { supabase } from "../../lib/supabase";

type Step = "SCAN_END" | "CHOOSE_SLOT" | "SCAN_COMP" | "RESULT";
type Slot = "BAT-A" | "BAT-B";
type WorkflowMode =
  | "INSTALL_COMPONENT"
  | "VALIDATE_RACK"
  | "REGISTER_RACK"
  | "REPORT_SWAP";
type ScanSpeedMode = "FAST" | "CONFIRM";

type HistoryItem = {
  id: string;
  time: string;
  raw: string;
  stepAtScan: Step | WorkflowMode;
  outcome?: "PASS" | "FAIL";
  reason?: string;
};

type ParsedKV = Record<string, string>;

type ScanRow = {
  id: string;
  scanned_at: string;
  created_at?: string | null;
  rack_pn: string | null;
  battery_serial: string | null;
  expected_batteries: string[] | null;
  actual_battery: string | null;
  is_match: boolean | null;
  scan_mode?: string | null;
  device_id: string | null;
  user_id: string | null;
};

type FlagRow = {
  rack_pn: string;
  work_order_id: string | null;
  flag_type: string | null;
  flagged_at: string | null;
  flagged_by?: string | null;
  cleared_at: string | null;
  cleared_by?: string | null;
};

type RackStateRow = {
  rack_id: string;
  rack_pn: string;
  organization_id: string | null;
  last_scan: string | null;
  last_failure: string | null;
  compliance_state: "VERIFIED" | "UNKNOWN" | "DRIFT" | string | null;
};

type RackInsertResult = {
  id: string;
  rack_pn: string;
  rack_sn: string;
  expected_batteries: string[] | null;
};

function canon(s: string) {
  return (s || "").trim().toUpperCase();
}

function parseKvPayload(raw: string): { prefix: string; kv: ParsedKV } {
  const normalized = raw.includes("|") ? raw : raw.replace(/\s+/g, "|");

  const parts = normalized
    .split("|")
    .map((p) => p.trim())
    .filter(Boolean);

  const prefix = (parts[0] || "").toUpperCase();

  const kv: ParsedKV = {};
  for (let i = 1; i < parts.length; i++) {
    const seg = parts[i];
    const eq = seg.indexOf("=");
    if (eq > 0) {
      const k = seg.slice(0, eq).trim();
      const v = seg.slice(eq + 1).trim();
      if (k) kv[k] = v;
    }
  }

  return { prefix, kv };
}

function isLikelyOfflineError(err: unknown) {
  const msg = String(
    (err as any)?.message ??
      (err as any)?.details ??
      (err as any)?.hint ??
      (err as any)?.error_description ??
      ""
  ).toLowerCase();

  return (
    msg.includes("network request failed") ||
    msg.includes("failed to fetch") ||
    msg.includes("network") ||
    msg.includes("timeout") ||
    msg.includes("offline") ||
    msg.includes("fetch")
  );
}

export default function MVP() {
  const [permission, requestPermission] = useCameraPermissions();

  const RULE_PLATFORM = "ITV-RACK-A";
  const DEFAULT_ORG_ID = "3c8f91fc-640b-48a4-9f4f-10e7ef6847a5";

  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [activeWorkOrderId, setActiveWorkOrderId] = useState<string>("");
  const [reverifyRequired, setReverifyRequired] = useState(false);

  const [workflowMode, setWorkflowMode] =
    useState<WorkflowMode>("INSTALL_COMPONENT");
  const [scanSpeedMode, setScanSpeedMode] =
    useState<ScanSpeedMode>("CONFIRM");

  const [step, setStep] = useState<Step>("SCAN_END");
  const [selectedEndId, setSelectedEndId] = useState<string>("");
  const [selectedEndPlatform, setSelectedEndPlatform] = useState<string>("");
  const [selectedSlot, setSelectedSlot] = useState<Slot | "">("");

  const [lastRawScan, setLastRawScan] = useState<string>("");
  const [lastScanTime, setLastScanTime] = useState<string>("");

  const [outcome, setOutcome] = useState<"PASS" | "FAIL" | "">("");
  const [reason, setReason] = useState<string>("");

  const [history, setHistory] = useState<HistoryItem[]>([]);

  const [screen, setScreen] = useState<"SCAN" | "DASH">("SCAN");

  const [dashTab, setDashTab] = useState<
    "LATEST" | "FAIL" | "REVERIFY" | "STATE"
  >("LATEST");
  const [dashLoading, setDashLoading] = useState(false);
  const [dashError, setDashError] = useState<string>("");

  const [latest, setLatest] = useState<ScanRow[]>([]);
  const [fails, setFails] = useState<ScanRow[]>([]);
  const [reverify, setReverify] = useState<FlagRow[]>([]);
  const [rackState, setRackState] = useState<RackStateRow[]>([]);
  const [pendingScan, setPendingScan] = useState<string>("");

  const scanLockRef = useRef(false);

  useEffect(() => {
    console.log(
      "SUPABASE CHECK:",
      process.env.EXPO_PUBLIC_SUPABASE_URL ?? "MISSING_URL",
      (process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? "MISSING_KEY").slice(0, 12)
    );

    let mounted = true;

    const bootstrapAuth = async () => {
      try {
        const { data: sessionData, error: sessionError } =
          await supabase.auth.getSession();

        console.log("BOOT SESSION ERROR:", sessionError ?? null);
        console.log(
          "BOOT SESSION USER ID:",
          sessionData.session?.user?.id ?? null
        );
        console.log("BOOT SESSION EXISTS:", !!sessionData.session);

        if (!mounted) return;

        setCurrentUserId(sessionData.session?.user?.id ?? null);

        const { data: userData, error: userError } =
          await supabase.auth.getUser();

        console.log("GET USER ERROR:", userError ?? null);
        console.log("GET USER ID:", userData.user?.id ?? null);

        const { data: whoami, error: whoamiError } = await supabase.rpc(
          "who_am_i"
        );
        console.log("WHO AM I RPC:", whoami, whoamiError);

        if (!mounted) return;

        if (userError) {
          setCurrentUserId(sessionData.session?.user?.id ?? null);
        } else {
          setCurrentUserId(
            userData.user?.id ?? sessionData.session?.user?.id ?? null
          );
        }
      } catch (err) {
        console.log("BOOTSTRAP AUTH EXCEPTION:", err);
        if (mounted) setCurrentUserId(null);
      }

      try {
        await syncQueuedScans();
      } catch (syncErr) {
        console.log("INITIAL OFFLINE SYNC SKIPPED:", syncErr);
      }
    };

    void bootstrapAuth();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      console.log("AUTH STATE CHANGE EVENT:", event);
      console.log("AUTH STATE CHANGE USER ID:", session?.user?.id ?? null);

      if (mounted) {
        setCurrentUserId(session?.user?.id ?? null);
      }
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (screen === "DASH") {
      void refreshDashboard();
    }
  }, [screen]);

  useEffect(() => {
    setStep("SCAN_END");
    setSelectedEndId("");
    setSelectedEndPlatform("");
    setSelectedSlot("");
    setLastRawScan("");
    setLastScanTime("");
    setOutcome("");
    setReason("");
    setReverifyRequired(false);
    setActiveWorkOrderId("");
    setPendingScan("");
    scanLockRef.current = false;
  }, [workflowMode]);

  const screenTitle = useMemo(() => {
    if (workflowMode === "INSTALL_COMPONENT") return "Install Verification";
    if (workflowMode === "VALIDATE_RACK") return "Rack Validation";
    if (workflowMode === "REGISTER_RACK") return "Rack Registration";
    return "Battery Swap Report";
  }, [workflowMode]);

  const headerStepText = useMemo(() => {
    if (workflowMode === "INSTALL_COMPONENT") {
      if (step === "SCAN_END") return "1 · Scan Rack QR";
      if (step === "CHOOSE_SLOT") return "2 · Choose Slot";
      if (step === "SCAN_COMP") return "3 · Scan Battery QR";
      return "4 · Result";
    }

    return step === "RESULT" ? "2 · Result" : "1 · Scan Rack QR";
  }, [workflowMode, step]);

  const nextRequiredScan = useMemo(() => {
    if (workflowMode === "INSTALL_COMPONENT") {
      if (step === "SCAN_END") return "Scan END item QR";
      if (step === "CHOOSE_SLOT") return "Choose install slot";
      if (step === "SCAN_COMP") return "Scan battery QR";
      return "";
    }

    if (workflowMode === "VALIDATE_RACK") {
      return step === "RESULT" ? "" : "Scan rack QR to begin rack validation";
    }

    if (workflowMode === "REGISTER_RACK") {
      return step === "RESULT" ? "" : "Scan rack QR to begin rack registration";
    }

    return step === "RESULT" ? "" : "Scan rack QR to report battery swap work";
  }, [workflowMode, step]);

  const workflowHelpText = useMemo(() => {
    if (workflowMode === "INSTALL_COMPONENT") {
      return "Scan rack, choose slot, then scan component to validate install.";
    }
    if (workflowMode === "VALIDATE_RACK") {
      return "Scan a rack to begin validation of installed components.";
    }
    if (workflowMode === "REGISTER_RACK") {
      return "Scan a new rack QR to begin rack registration.";
    }
    return "Tech scans a rack after battery swap work to trigger drift/reverify.";
  }, [workflowMode]);

  function fmtTime(iso: string | null | undefined) {
    if (!iso) return "";
    const d = new Date(iso);
    return d.toLocaleString();
  }

  function pushHistory(
    raw: string,
    stepAtScan: Step | WorkflowMode,
    outcomeOpt?: "PASS" | "FAIL",
    reasonOpt?: string
  ) {
    const now = new Date();
    const item: HistoryItem = {
      id: `${now.getTime()}-${Math.random().toString(16).slice(2)}`,
      time: now.toLocaleString(),
      raw,
      stepAtScan,
      outcome: outcomeOpt,
      reason: reasonOpt,
    };
    setHistory((prev) => [item, ...prev]);
  }

  function resetAll() {
    setStep("SCAN_END");
    setSelectedEndId("");
    setSelectedEndPlatform("");
    setSelectedSlot("");
    setLastRawScan("");
    setLastScanTime("");
    setOutcome("");
    setReason("");
    setReverifyRequired(false);
    setActiveWorkOrderId("");
    setPendingScan("");
    scanLockRef.current = false;
  }

  function scanAgain() {
    setPendingScan("");
    scanLockRef.current = false;

    if (workflowMode !== "INSTALL_COMPONENT") {
      setOutcome("");
      setReason("");
      setStep("SCAN_END");
    }
  }

  async function getRackFlag(rackPn: string) {
    try {
      const { data, error } = await supabase
        .from("rack_flags")
        .select("rack_pn, work_order_id, cleared_at, flag_type")
        .eq("rack_pn", rackPn)
        .maybeSingle();

      if (error) {
        console.log("RACK_FLAG CHECK ERROR:", error);
        return { flagged: false as const, work_order_id: "" };
      }

      if (!data) return { flagged: false as const, work_order_id: "" };
      if (data.cleared_at) return { flagged: false as const, work_order_id: "" };

      return {
        flagged: true as const,
        work_order_id: data.work_order_id ?? "",
      };
    } catch (err) {
      console.log("RACK_FLAG CHECK EXCEPTION:", err);
      return { flagged: false as const, work_order_id: "" };
    }
  }

  async function validateBatteryInstallRpc(params: {
    rackPn: string;
    batteryCode: string;
    slot: Slot;
    deviceId: string;
  }) {
    if (!params.rackPn || !params.batteryCode || !params.slot) {
      throw new Error("Missing rackPn, batteryCode, or slot for validation RPC");
    }

    const { data, error } = await supabase.rpc("validate_battery_install", {
      p_rack_pn: params.rackPn,
      p_battery_code: params.batteryCode,
      p_slot: params.slot,
      p_device_id: params.deviceId,
    });

    if (error) {
      console.log("RPC validate_battery_install ERROR:", error);
      throw error;
    }

    return data?.[0] as
      | {
          result: "PASS" | "FAIL";
          message: string;
          expected: string | null;
          actual: string | null;
          is_match: boolean;
        }
      | undefined;
  }

  async function clearRackFlag(rackPn: string, userId: string | null) {
    const { error } = await supabase
      .from("rack_flags")
      .update({
        cleared_at: new Date().toISOString(),
        cleared_by: userId,
      })
      .eq("rack_pn", rackPn);

    if (error) console.log("CLEAR FLAG ERROR:", error);
  }

  async function registerRack(params: {
    rackPn: string;
    rackSn: string;
    platform: string;
  }): Promise<RackInsertResult> {
    const expectedBatteries =
      params.platform === "ITV-RACK-A" ? ["panasonic"] : [];

    const insertPayload = {
      rack_pn: params.rackPn,
      rack_sn: params.rackSn,
      organization_id: DEFAULT_ORG_ID,
      org_id: DEFAULT_ORG_ID,
      created_by_device: "MVP_PHONE",
      expected_batteries: expectedBatteries,
    };

    console.log("REGISTER_RACK INSERT PAYLOAD", insertPayload);

    const { data, error } = await supabase
      .from("racks")
      .insert(insertPayload)
      .select("id, rack_pn, rack_sn, expected_batteries")
      .single();

    if (error) {
      console.log("REGISTER_RACK INSERT ERROR", error);
      throw error;
    }

    return data as RackInsertResult;
  }

  async function reportBatterySwapWork(params: {
    rackPn: string;
    rackSn: string;
    userId: string | null;
  }) {
    const ticketLabel = `SWAP-${params.rackPn}-${params.rackSn}-${Date.now()}`;

    const { data: rackRow, error: rackLookupError } = await supabase
      .from("racks")
      .select("id")
      .eq("organization_id", DEFAULT_ORG_ID)
      .eq("rack_pn", params.rackPn)
      .eq("rack_sn", params.rackSn)
      .maybeSingle();

    if (rackLookupError) {
      console.log("REPORT_SWAP RACK LOOKUP ERROR", rackLookupError);
      throw rackLookupError;
    }

    if (!rackRow?.id) {
      throw new Error(
        `Could not find rack for PN=${params.rackPn} and SN=${params.rackSn}. Register the rack first.`
      );
    }

    const upsertPayload = {
      rack_pn: params.rackPn,
      rack_id: rackRow.id,
      organization_id: DEFAULT_ORG_ID,
      work_order_id: null,
      flag_type: "BATTERY_SWAP_REVERIFY",
      flagged_at: new Date().toISOString(),
      flagged_by: params.userId,
      cleared_at: null,
      cleared_by: null,
    };

    const { error } = await supabase.from("rack_flags").upsert(upsertPayload, {
      onConflict: "rack_pn",
    });

    if (error) {
      console.log("REPORT_SWAP FLAG ERROR", error);
      throw error;
    }

    return { ticketLabel };
  }

  async function fetchLatestScans() {
    const { data, error } = await supabase
      .from("v_install_latest")
      .select(
        "id, scanned_at, created_at, rack_pn, battery_serial, expected_batteries, actual_battery, is_match, device_id, user_id"
      )
      .order("created_at", { ascending: false })
      .limit(25);

    if (error) throw error;

    return (data ?? []).map((r: any) => ({
      id:
        r.id ??
        `${r.created_at ?? r.scanned_at ?? "na"}|${r.rack_pn ?? "na"}|${
          r.battery_serial ?? "na"
        }`,
      scanned_at: r.scanned_at,
      created_at: r.created_at,
      rack_pn: r.rack_pn,
      battery_serial: r.battery_serial,
      expected_batteries: r.expected_batteries,
      actual_battery: r.actual_battery,
      is_match: r.is_match,
      device_id: r.device_id,
      user_id: r.user_id,
    })) as ScanRow[];
  }

  async function fetchFailures() {
    const { data, error } = await supabase
      .from("v_install_failures")
      .select(
        "id, scanned_at, created_at, rack_pn, battery_serial, expected_batteries, actual_battery, is_match, device_id, user_id"
      )
      .order("created_at", { ascending: false })
      .limit(25);

    if (error) throw error;

    return (data ?? []).map((r: any) => ({
      id:
        r.id ??
        `${r.created_at ?? r.scanned_at ?? "na"}|${r.rack_pn ?? "na"}|${
          r.battery_serial ?? "na"
        }`,
      scanned_at: r.scanned_at,
      created_at: r.created_at,
      rack_pn: r.rack_pn,
      battery_serial: r.battery_serial,
      expected_batteries: r.expected_batteries,
      actual_battery: r.actual_battery,
      is_match: r.is_match,
      device_id: r.device_id,
      user_id: r.user_id,
    })) as ScanRow[];
  }

  async function fetchReverifyQueue() {
    const { data, error } = await supabase
      .from("rack_flags")
      .select("rack_pn, work_order_id, flag_type, flagged_at, cleared_at")
      .is("cleared_at", null)
      .order("flagged_at", { ascending: false })
      .limit(25);

    if (error) throw error;
    return (data ?? []) as FlagRow[];
  }

  async function fetchRackState() {
    const { data, error } = await supabase
      .from("v_rack_state")
      .select(
        "rack_id, rack_pn, organization_id, last_scan, last_failure, compliance_state"
      )
      .order("rack_pn", { ascending: true })
      .limit(100);

    if (error) throw error;
    return (data ?? []) as RackStateRow[];
  }

  async function refreshDashboard() {
    setDashLoading(true);
    setDashError("");
    try {
      const [a, b, c, d] = await Promise.all([
        fetchLatestScans(),
        fetchFailures(),
        fetchReverifyQueue(),
        fetchRackState(),
      ]);
      setLatest(a);
      setFails(b);
      setReverify(c);
      setRackState(d);
    } catch (e: any) {
      setDashError(e?.message ?? "Dashboard fetch failed");
    } finally {
      setDashLoading(false);
    }
  }

  async function processInstallScannedValue(raw: string) {
    if (!raw) return;

    scanLockRef.current = true;

    const unlock = () => {
      setTimeout(() => {
        scanLockRef.current = false;
      }, scanSpeedMode === "FAST" ? 800 : 250);
    };

    if (step === "RESULT") {
      setOutcome("");
      setReason("");
      setSelectedEndId("");
      setSelectedEndPlatform("");
      setSelectedSlot("");
      setReverifyRequired(false);
      setActiveWorkOrderId("");
      setStep("SCAN_END");
      unlock();
      return;
    }

    const timeStr = new Date().toLocaleString();

    setLastRawScan(raw);
    setLastScanTime(timeStr);

    const { prefix, kv } = parseKvPayload(raw);

    if (step === "SCAN_END") {
      if (prefix !== "END") {
        const msg = `Expected END QR. Got prefix: ${prefix || "(missing)"}`;
        setOutcome("FAIL");
        setReason(msg);
        setStep("RESULT");
        pushHistory(raw, "SCAN_END", "FAIL", msg);
        unlock();
        return;
      }

      const endId = kv["id"] || kv["rack_pn"] || "";
      const platform = kv["platform"] || "";

      if (!endId) {
        const msg = "END QR missing id=... or rack_pn=...";
        setOutcome("FAIL");
        setReason(msg);
        setStep("RESULT");
        pushHistory(raw, "SCAN_END", "FAIL", msg);
        unlock();
        return;
      }

      if (platform !== RULE_PLATFORM && !kv["comp"]) {
        const msg = `END platform mismatch: expected ${RULE_PLATFORM}, got ${
          platform || "(missing)"
        }`;
        setOutcome("FAIL");
        setReason(msg);
        setStep("RESULT");
        pushHistory(raw, "SCAN_END", "FAIL", msg);
        unlock();
        return;
      }

      const flag = await getRackFlag(endId);
      if (flag.flagged) {
        setReverifyRequired(true);
        setActiveWorkOrderId(flag.work_order_id);
      } else {
        setReverifyRequired(false);
        setActiveWorkOrderId("");
      }

      setSelectedEndId(endId);
      setSelectedEndPlatform(platform);
      setOutcome("");
      setReason("");
      setSelectedSlot("");
      setStep("CHOOSE_SLOT");

      pushHistory(raw, "SCAN_END");
      scanLockRef.current = false;
      return;
    }

    if (step === "CHOOSE_SLOT") {
      scanLockRef.current = false;
      return;
    }

    if (step === "SCAN_COMP") {
      console.log("SCAN_COMP START", {
        raw,
        selectedEndId,
        selectedSlot,
        step,
      });

      const compType = canon(kv["comp"] || kv["type"] || "");
      const isCompPrefix = prefix === "COMP";
      const isEndBat = prefix === "END" && compType === "BAT";

      if (!isCompPrefix && !isEndBat) {
        const msg = `Expected COMP|... OR END|comp=BAT|... Got prefix: ${
          prefix || "(missing)"
        }`;
        console.log("SCAN_COMP FAIL PREFIX", msg);
        setOutcome("FAIL");
        setReason(msg);
        setStep("RESULT");
        pushHistory(raw, "SCAN_COMP", "FAIL", msg);
        unlock();
        return;
      }

      const batteryCode = kv["id"] || kv["battery_code"] || "";
      console.log("BATTERY PARSED", { raw, batteryCode });

      if (!batteryCode) {
        const msg = "Battery QR missing id=... (battery code)";
        console.log("SCAN_COMP FAIL BATTERY CODE", msg);
        setOutcome("FAIL");
        setReason(msg);
        setStep("RESULT");
        pushHistory(raw, "SCAN_COMP", "FAIL", msg);
        unlock();
        return;
      }

      if (!selectedSlot) {
        const msg = "No slot selected before battery scan";
        console.log("SCAN_COMP FAIL SLOT", msg);
        setOutcome("FAIL");
        setReason(msg);
        setStep("RESULT");
        pushHistory(raw, "SCAN_COMP", "FAIL", msg);
        unlock();
        return;
      }

      try {
        const rpc = await validateBatteryInstallRpc({
          rackPn: selectedEndId || "UNKNOWN_RACK",
          batteryCode,
          slot: selectedSlot,
          deviceId: "MVP_PHONE",
        });

        console.log("VALIDATION RPC RESULT", rpc);

        await syncQueuedScans();

        const isMatch = !!rpc?.is_match;
        const passFail: "PASS" | "FAIL" = isMatch ? "PASS" : "FAIL";

        const detail = `Expected=${rpc?.expected ?? "?"} | Actual=${
          rpc?.actual ?? "?"
        }`;
        const msg = `${rpc?.message ?? "No message returned"} — ${detail}`;

        console.log("SETTING RESULT", { passFail, msg });

        setOutcome(passFail);
        setReason(msg);
        setStep("RESULT");
        pushHistory(raw, "SCAN_COMP", passFail, msg);

        if (isMatch && reverifyRequired && selectedEndId) {
          await clearRackFlag(selectedEndId, currentUserId);
          setReverifyRequired(false);
          setActiveWorkOrderId("");
        }
      } catch (e: any) {
        console.log("SCAN_COMP CATCH", e);

        if (isLikelyOfflineError(e)) {
          const msg =
            "OFFLINE - validation could not be confirmed. Reconnect and rescan.";
          setOutcome("FAIL");
          setReason(msg);
          setStep("RESULT");
          pushHistory(raw, "SCAN_COMP", "FAIL", msg);
        } else {
          const msg = `Validation RPC failed: ${e?.message ?? "unknown error"}`;
          setOutcome("FAIL");
          setReason(msg);
          setStep("RESULT");
          pushHistory(raw, "SCAN_COMP", "FAIL", msg);
        }
      }

      unlock();
      return;
    }

    unlock();
  }

  async function handleValidateRackScan(raw: string) {
    const now = new Date().toLocaleString();
    setLastRawScan(raw);
    setLastScanTime(now);

    const { prefix, kv } = parseKvPayload(raw);

    if (prefix !== "END") {
      const msg = `Validate Rack mode requires a rack QR. Got prefix: ${
        prefix || "(missing)"
      }`;
      setOutcome("FAIL");
      setReason(msg);
      setStep("RESULT");
      pushHistory(raw, "VALIDATE_RACK", "FAIL", msg);
      return;
    }

    const rackPn = kv["rack_pn"] || kv["id"] || "";
    const rackSn = kv["rack_sn"] || "";
    const platform = kv["platform"] || "";

    if (!rackPn) {
      const msg = "Validate Rack mode requires rack_pn.";
      setOutcome("FAIL");
      setReason(msg);
      setStep("RESULT");
      pushHistory(raw, "VALIDATE_RACK", "FAIL", msg);
      return;
    }

    setSelectedEndId(rackPn);
    setSelectedEndPlatform(platform);
    setSelectedSlot("");

    const flag = await getRackFlag(rackPn);
    if (flag.flagged) {
      setReverifyRequired(true);
      setActiveWorkOrderId(flag.work_order_id);
    } else {
      setReverifyRequired(false);
      setActiveWorkOrderId("");
    }

    const msg = rackSn
      ? `Rack PN ${rackPn} / SN ${rackSn} scanned in Validate Rack mode. Ready for rack-level validation workflow.`
      : `Rack PN ${rackPn} scanned in Validate Rack mode. Ready for rack-level validation workflow.`;

    setOutcome("PASS");
    setReason(msg);
    setStep("RESULT");
    pushHistory(raw, "VALIDATE_RACK", "PASS", msg);
  }

  async function handleRegisterRackScan(raw: string) {
    const now = new Date().toLocaleString();
    setLastRawScan(raw);
    setLastScanTime(now);

    const { prefix, kv } = parseKvPayload(raw);

    if (prefix !== "END") {
      const msg = `Register New Rack mode requires a rack QR. Got prefix: ${
        prefix || "(missing)"
      }`;
      setOutcome("FAIL");
      setReason(msg);
      setStep("RESULT");
      pushHistory(raw, "REGISTER_RACK", "FAIL", msg);
      return;
    }

    const rackPn = kv["rack_pn"] || kv["id"] || "";
    const rackSn = kv["rack_sn"] || "";
    const platform = kv["platform"] || "";

    if (!rackPn || !rackSn) {
      const msg =
        "Register New Rack mode requires both rack_pn and rack_sn.";
      setOutcome("FAIL");
      setReason(msg);
      setStep("RESULT");
      pushHistory(raw, "REGISTER_RACK", "FAIL", msg);
      return;
    }

    try {
      const inserted = await registerRack({ rackPn, rackSn, platform });

      setSelectedEndId(rackPn);
      setSelectedEndPlatform(platform);
      setSelectedSlot("");
      setReverifyRequired(false);
      setActiveWorkOrderId("");

      const expectedText =
        inserted.expected_batteries && inserted.expected_batteries.length > 0
          ? inserted.expected_batteries.join(", ")
          : "None assigned";

      const msg = `Rack registered successfully. PN=${rackPn} | SN=${rackSn} | Expected=${expectedText}`;
      setOutcome("PASS");
      setReason(msg);
      setStep("RESULT");
      pushHistory(raw, "REGISTER_RACK", "PASS", msg);
    } catch (e: any) {
      const errMsg = String(e?.message ?? "").toLowerCase();

      const msg =
        errMsg.includes("duplicate") || errMsg.includes("unique")
          ? `Rack already exists for PN=${rackPn} and SN=${rackSn} in this organization.`
          : `Register rack failed: ${e?.message ?? "unknown error"}`;

      setOutcome("FAIL");
      setReason(msg);
      setStep("RESULT");
      pushHistory(raw, "REGISTER_RACK", "FAIL", msg);
    }
  }

  async function handleReportSwapScan(raw: string) {
    const now = new Date().toLocaleString();
    setLastRawScan(raw);
    setLastScanTime(now);

    const { prefix, kv } = parseKvPayload(raw);

    if (prefix !== "END") {
      const msg = `Battery Swap Report mode requires a rack QR. Got prefix: ${
        prefix || "(missing)"
      }`;
      setOutcome("FAIL");
      setReason(msg);
      setStep("RESULT");
      pushHistory(raw, "REPORT_SWAP", "FAIL", msg);
      return;
    }

    const rackPn = kv["rack_pn"] || kv["id"] || "";
    const rackSn = kv["rack_sn"] || "";
    const platform = kv["platform"] || "";

    if (!rackPn || !rackSn) {
      const msg =
        "Battery Swap Report mode requires both rack_pn and rack_sn.";
      setOutcome("FAIL");
      setReason(msg);
      setStep("RESULT");
      pushHistory(raw, "REPORT_SWAP", "FAIL", msg);
      return;
    }

    try {
      const { ticketLabel } = await reportBatterySwapWork({
        rackPn,
        rackSn,
        userId: currentUserId,
      });

      setSelectedEndId(rackPn);
      setSelectedEndPlatform(platform);
      setSelectedSlot("");
      setReverifyRequired(true);
      setActiveWorkOrderId(ticketLabel);

      const msg = `Battery swap work reported for PN=${rackPn} | SN=${rackSn}. Reverify queue opened under ticket ${ticketLabel}.`;

      setOutcome("PASS");
      setReason(msg);
      setStep("RESULT");
      pushHistory(raw, "REPORT_SWAP", "PASS", msg);
    } catch (e: any) {
      const msg = `Battery swap report failed: ${e?.message ?? "unknown error"}`;
      setOutcome("FAIL");
      setReason(msg);
      setStep("RESULT");
      pushHistory(raw, "REPORT_SWAP", "FAIL", msg);
    }
  }

  async function processScanByWorkflow(raw: string) {
    if (!raw) return;

    scanLockRef.current = true;

    try {
      if (workflowMode === "INSTALL_COMPONENT") {
        await processInstallScannedValue(raw);
        return;
      }

      if (workflowMode === "VALIDATE_RACK") {
        await handleValidateRackScan(raw);
        return;
      }

      if (workflowMode === "REGISTER_RACK") {
        await handleRegisterRackScan(raw);
        return;
      }

      await handleReportSwapScan(raw);
    } finally {
      setTimeout(() => {
        scanLockRef.current = false;
      }, scanSpeedMode === "FAST" ? 800 : 250);
    }
  }

  function handleBarcodeScanned(result: BarcodeScanningResult) {
    if (scanLockRef.current) return;

    const raw = (result.data ?? "").trim();
    if (!raw) return;

    if (scanSpeedMode === "CONFIRM") {
      scanLockRef.current = true;
      setPendingScan(raw);
      return;
    }

    void processScanByWorkflow(raw);
  }

  const ActionButton = ({
    label,
    onPress,
    variant = "primary",
  }: {
    label: string;
    onPress: () => void;
    variant?: "primary" | "secondary" | "ghost" | "danger";
  }) => (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.actionButton,
        variant === "secondary" && styles.actionButtonSecondary,
        variant === "ghost" && styles.actionButtonGhost,
        variant === "danger" && styles.actionButtonDanger,
        pressed && styles.actionButtonPressed,
      ]}
    >
      <Text
        style={[
          styles.actionButtonText,
          variant === "secondary" && styles.actionButtonTextSecondary,
          variant === "ghost" && styles.actionButtonTextGhost,
          variant === "danger" && styles.actionButtonTextDanger,
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );

  if (screen === "DASH") {
    const data =
      dashTab === "LATEST"
        ? latest
        : dashTab === "FAIL"
        ? fails
        : dashTab === "REVERIFY"
        ? reverify
        : rackState;

    return (
      <View style={styles.dashboardScreen}>
        <View style={styles.topHeader}>
          <View>
            <Text style={styles.brandText}>ComplianceTrace</Text>
            <Text style={styles.headerTitle}>Operations Dashboard</Text>
          </View>

          <View style={styles.livePill}>
            <View style={styles.liveDot} />
            <Text style={styles.livePillText}>Live</Text>
          </View>
        </View>

        <View style={styles.segmentRow}>
          <Pressable
            onPress={() => setDashTab("LATEST")}
            style={[
              styles.segmentButton,
              dashTab === "LATEST" && styles.segmentButtonActive,
            ]}
          >
            <Text
              style={[
                styles.segmentButtonText,
                dashTab === "LATEST" && styles.segmentButtonTextActive,
              ]}
            >
              Latest
            </Text>
          </Pressable>

          <Pressable
            onPress={() => setDashTab("FAIL")}
            style={[
              styles.segmentButton,
              dashTab === "FAIL" && styles.segmentButtonActive,
            ]}
          >
            <Text
              style={[
                styles.segmentButtonText,
                dashTab === "FAIL" && styles.segmentButtonTextActive,
              ]}
            >
              Failures
            </Text>
          </Pressable>

          <Pressable
            onPress={() => setDashTab("REVERIFY")}
            style={[
              styles.segmentButton,
              dashTab === "REVERIFY" && styles.segmentButtonActive,
            ]}
          >
            <Text
              style={[
                styles.segmentButtonText,
                dashTab === "REVERIFY" && styles.segmentButtonTextActive,
              ]}
            >
              Reverify
            </Text>
          </Pressable>

          <Pressable
            onPress={() => setDashTab("STATE")}
            style={[
              styles.segmentButton,
              dashTab === "STATE" && styles.segmentButtonActive,
            ]}
          >
            <Text
              style={[
                styles.segmentButtonText,
                dashTab === "STATE" && styles.segmentButtonTextActive,
              ]}
            >
              State
            </Text>
          </Pressable>
        </View>

        <View style={styles.dashboardActions}>
          <ActionButton label="Back to Scan" onPress={() => setScreen("SCAN")} />
          <View style={{ width: 10 }} />
          <ActionButton
            label="Refresh"
            variant="secondary"
            onPress={() => void refreshDashboard()}
          />
        </View>

        {dashLoading && (
          <Text style={styles.dashboardStateText}>Loading dashboard…</Text>
        )}

        {!!dashError && (
          <Text style={styles.dashboardErrorText}>❌ {dashError}</Text>
        )}

        <FlatList
          style={{ marginTop: 14 }}
          contentContainerStyle={{ paddingBottom: 80 }}
          data={data as any[]}
          keyExtractor={(item: any, index) => {
            if (dashTab === "REVERIFY") {
              const f = item as FlagRow;
              return `${f.rack_pn ?? "na"}|${f.work_order_id ?? "na"}|${
                f.flagged_at ?? index
              }`;
            }

            if (dashTab === "STATE") {
              const r = item as RackStateRow;
              return `${r.rack_id ?? "na"}|${r.rack_pn ?? "na"}|${
                r.compliance_state ?? index
              }`;
            }

            return (
              item.id ??
              `${item.created_at ?? item.scanned_at ?? "na"}|${
                item.rack_pn ?? "na"
              }|${index}`
            );
          }}
          ListEmptyComponent={
            <View style={styles.emptyCard}>
              <Text style={styles.emptyCardTitle}>No rows</Text>
              <Text style={styles.emptyCardBody}>
                No records available for this dashboard view.
              </Text>
            </View>
          }
          renderItem={({ item }: any) => {
            if (dashTab === "REVERIFY") {
              const f = item as FlagRow;
              return (
                <View style={styles.dashboardCard}>
                  <Text style={styles.dashboardCardTitle}>
                    {f.flag_type ?? "FLAG"}
                  </Text>
                  <Text style={styles.dashboardCardMeta}>
                    Rack: {f.rack_pn ?? "?"}
                  </Text>
                  <Text style={styles.dashboardCardMeta}>
                    Work Order: {f.work_order_id ?? "(none)"}
                  </Text>
                  <Text style={styles.dashboardCardTime}>
                    {fmtTime(f.flagged_at)}
                  </Text>
                </View>
              );
            }

            if (dashTab === "STATE") {
              const r = item as RackStateRow;
              const isVerified = r.compliance_state === "VERIFIED";

              return (
                <View style={styles.dashboardCard}>
                  <View style={styles.dashboardCardHeaderRow}>
                    <Text style={styles.dashboardCardTitle}>{r.rack_pn}</Text>
                    <Text
                      style={[
                        styles.dashboardBadge,
                        isVerified
                          ? styles.dashboardBadgePass
                          : styles.dashboardBadgeFail,
                      ]}
                    >
                      {r.compliance_state ?? "UNKNOWN"}
                    </Text>
                  </View>

                  <Text style={styles.dashboardCardMeta}>
                    Organization: {r.organization_id ?? "?"}
                  </Text>
                  <Text style={styles.dashboardCardMeta}>
                    Last Failure: {fmtTime(r.last_failure)}
                  </Text>
                  <Text style={styles.dashboardCardTime}>
                    Last Scanned: {fmtTime(r.last_scan)}
                  </Text>
                </View>
              );
            }

            const r = item as ScanRow;
            return (
              <View style={styles.dashboardCard}>
                <View style={styles.dashboardCardHeaderRow}>
                  <Text style={styles.dashboardCardTitle}>
                    {r.is_match ? "PASS" : "FAIL"}
                  </Text>
                  <Text
                    style={[
                      styles.dashboardBadge,
                      r.is_match
                        ? styles.dashboardBadgePass
                        : styles.dashboardBadgeFail,
                    ]}
                  >
                    {r.is_match ? "Verified" : "Mismatch"}
                  </Text>
                </View>

                <Text style={styles.dashboardCardMeta}>
                  Rack: {r.rack_pn ?? "?"}
                </Text>
                <Text style={styles.dashboardCardMeta}>
                  Battery: {r.battery_serial ?? "?"}
                </Text>
                <Text style={styles.dashboardCardMeta}>
                  Expected: {(r.expected_batteries ?? []).join(", ") || "?"}
                </Text>
                <Text style={styles.dashboardCardMeta}>
                  Actual: {r.actual_battery ?? "?"}
                </Text>
                <Text style={styles.dashboardCardTime}>
                  {fmtTime(r.created_at ?? r.scanned_at)}
                </Text>
              </View>
            );
          }}
        />
      </View>
    );
  }

  if (!permission) {
    return (
      <View style={styles.centerScreen}>
        <View style={styles.permissionCard}>
          <Text style={styles.permissionEyebrow}>ComplianceTrace</Text>
          <Text style={styles.permissionTitle}>Loading scanner</Text>
          <Text style={styles.permissionBody}>
            Preparing camera access and validation workflow.
          </Text>
        </View>
      </View>
    );
  }

  if (!permission.granted) {
    return (
      <View style={styles.centerScreen}>
        <View style={styles.permissionCard}>
          <Text style={styles.permissionEyebrow}>ComplianceTrace</Text>
          <Text style={styles.permissionTitle}>Camera permission required</Text>
          <Text style={styles.permissionBody}>
            Enable camera access to scan rack and battery QR codes.
          </Text>

          <View style={{ marginTop: 18 }}>
            <ActionButton
              label="Grant Camera Permission"
              onPress={() => {
                void requestPermission();
              }}
            />
          </View>
        </View>
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.scanScreen}
      contentContainerStyle={{ paddingBottom: 90 }}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.topHeader}>
        <View>
          <Text style={styles.brandText}>ComplianceTrace</Text>
          <Text style={styles.headerTitle}>{screenTitle}</Text>
        </View>

        <View style={styles.headerRight}>
          <Pressable
            onPress={() => setScreen("DASH")}
            style={({ pressed }) => [
              styles.headerDashboardButton,
              pressed && styles.actionButtonPressed,
            ]}
          >
            <Text style={styles.headerDashboardButtonText}>Dashboard</Text>
          </Pressable>

          <View style={styles.livePill}>
            <View style={styles.liveDot} />
            <Text style={styles.livePillText}>Online</Text>
          </View>
        </View>
      </View>

      <View style={styles.heroCard}>
        <View style={styles.heroRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.heroEyebrow}>Current workflow step</Text>
            <Text style={styles.heroTitle}>{headerStepText}</Text>
            <Text style={styles.heroSubtext}>
              {step === "RESULT"
                ? "Review outcome and continue"
                : nextRequiredScan}
            </Text>
          </View>

          <View
            style={[
              styles.statusBadge,
              step === "RESULT"
                ? outcome === "PASS"
                  ? styles.statusBadgePass
                  : styles.statusBadgeFail
                : styles.statusBadgeNeutral,
            ]}
          >
            <Text
              style={[
                styles.statusBadgeText,
                step === "RESULT"
                  ? outcome === "PASS"
                    ? styles.statusBadgeTextPass
                    : styles.statusBadgeTextFail
                  : styles.statusBadgeTextNeutral,
              ]}
            >
              {step === "RESULT"
                ? outcome || "RESULT"
                : workflowMode === "INSTALL_COMPONENT" && step === "CHOOSE_SLOT"
                ? "SLOT"
                : workflowMode === "INSTALL_COMPONENT" && step === "SCAN_COMP"
                ? "SCAN"
                : "READY"}
            </Text>
          </View>
        </View>
      </View>

      <View style={styles.infoCard}>
        <Text style={styles.cardTitle}>Auth Debug</Text>

        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Current User ID</Text>
          <Text style={styles.infoValueMono}>{currentUserId || "NULL"}</Text>
        </View>

        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Default Org ID</Text>
          <Text style={styles.infoValueMono}>{DEFAULT_ORG_ID}</Text>
        </View>
      </View>

      <View style={styles.infoCard}>
        <Text style={styles.cardTitle}>Workflow Mode</Text>
        <Text style={styles.cardSubtitle}>{workflowHelpText}</Text>

        <View style={styles.workflowRow}>
          <Pressable
            onPress={() => setWorkflowMode("INSTALL_COMPONENT")}
            style={({ pressed }) => [
              styles.workflowButton,
              workflowMode === "INSTALL_COMPONENT" &&
                styles.workflowButtonActive,
              pressed && styles.actionButtonPressed,
            ]}
          >
            <Text
              style={[
                styles.workflowButtonTitle,
                workflowMode === "INSTALL_COMPONENT" &&
                  styles.workflowButtonTitleActive,
              ]}
            >
              Install Component
            </Text>
          </Pressable>

          <Pressable
            onPress={() => setWorkflowMode("VALIDATE_RACK")}
            style={({ pressed }) => [
              styles.workflowButton,
              workflowMode === "VALIDATE_RACK" && styles.workflowButtonActive,
              pressed && styles.actionButtonPressed,
            ]}
          >
            <Text
              style={[
                styles.workflowButtonTitle,
                workflowMode === "VALIDATE_RACK" &&
                  styles.workflowButtonTitleActive,
              ]}
            >
              Validate Rack
            </Text>
          </Pressable>

          <Pressable
            onPress={() => setWorkflowMode("REGISTER_RACK")}
            style={({ pressed }) => [
              styles.workflowButton,
              workflowMode === "REGISTER_RACK" && styles.workflowButtonActive,
              pressed && styles.actionButtonPressed,
            ]}
          >
            <Text
              style={[
                styles.workflowButtonTitle,
                workflowMode === "REGISTER_RACK" &&
                  styles.workflowButtonTitleActive,
              ]}
            >
              Register New Rack
            </Text>
          </Pressable>

          <Pressable
            onPress={() => setWorkflowMode("REPORT_SWAP")}
            style={({ pressed }) => [
              styles.workflowButton,
              workflowMode === "REPORT_SWAP" && styles.workflowButtonActive,
              pressed && styles.actionButtonPressed,
            ]}
          >
            <Text
              style={[
                styles.workflowButtonTitle,
                workflowMode === "REPORT_SWAP" &&
                  styles.workflowButtonTitleActive,
              ]}
            >
              Report Battery Swap
            </Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.compactStatusCard}>
        <Text style={styles.compactStatusTitle}>{headerStepText}</Text>
        <Text style={styles.compactStatusSubtitle}>
          {step === "RESULT" ? "Review outcome and continue" : nextRequiredScan}
        </Text>

        <View style={styles.compactMetaRow}>
          <Text style={styles.compactMetaText}>
            Rack:{" "}
            {selectedEndId
              ? `${selectedEndId}${
                  selectedEndPlatform ? ` (${selectedEndPlatform})` : ""
                }`
              : "—"}
          </Text>

          <Text style={styles.compactMetaText}>
            Slot:{" "}
            {workflowMode === "INSTALL_COMPONENT" ? selectedSlot || "—" : "N/A"}
          </Text>
        </View>

        <View style={styles.compactMetaRow}>
          <Text style={styles.compactMetaText}>Platform: {RULE_PLATFORM}</Text>
        </View>

        {reverifyRequired && (
          <View style={styles.compactAlertBanner}>
            <Text style={styles.compactAlertText}>
              Reverify required: {activeWorkOrderId || "(unknown)"}
            </Text>
          </View>
        )}
      </View>

      <View style={styles.cameraCard}>
        <View style={styles.cameraHeaderRow}>
          <View>
            <Text style={styles.cardTitle}>Scanner</Text>
            <Text style={styles.cardSubtitle}>
              {workflowMode === "INSTALL_COMPONENT" &&
                "Aim at rack or battery QR code to continue install workflow."}
              {workflowMode === "VALIDATE_RACK" &&
                "Aim at a rack QR code to begin rack validation."}
              {workflowMode === "REGISTER_RACK" &&
                "Aim at a rack QR code to begin registration."}
              {workflowMode === "REPORT_SWAP" &&
                "Aim at a rack QR code after a battery swap so it gets flagged for revalidation."}
            </Text>
          </View>
        </View>

        <View style={styles.cameraBox}>
          <CameraView
            style={StyleSheet.absoluteFill}
            barcodeScannerSettings={{
              barcodeTypes: [
                "qr",
                "code128",
                "code39",
                "ean13",
                "ean8",
                "upc_a",
                "upc_e",
              ],
            }}
            onBarcodeScanned={
              workflowMode === "INSTALL_COMPONENT" && step === "CHOOSE_SLOT"
                ? undefined
                : handleBarcodeScanned
            }
          />

          <View pointerEvents="none" style={styles.scanFrame} />
        </View>
      </View>

      {workflowMode === "INSTALL_COMPONENT" && step === "CHOOSE_SLOT" && (
        <View style={styles.infoCard}>
          <Text style={styles.cardTitle}>Choose Install Slot</Text>
          <Text style={styles.cardSubtitle}>
            Slot selection controls which form is valid for this install.
          </Text>

          <View style={styles.slotRow}>
            <Pressable
              onPress={() => {
                setSelectedSlot("BAT-A");
                setStep("SCAN_COMP");
                setOutcome("");
                setReason("");
                scanLockRef.current = false;
              }}
              style={({ pressed }) => [
                styles.slotButton,
                selectedSlot === "BAT-A" && styles.slotButtonActive,
                pressed && styles.actionButtonPressed,
              ]}
            >
              <Text
                style={[
                  styles.slotButtonTitle,
                  selectedSlot === "BAT-A" && styles.slotButtonTitleActive,
                ]}
              >
                BAT-A
              </Text>
              <Text
                style={[
                  styles.slotButtonSubtitle,
                  selectedSlot === "BAT-A" && styles.slotButtonSubtitleActive,
                ]}
              >
                Primary slot
              </Text>
            </Pressable>

            <Pressable
              onPress={() => {
                setSelectedSlot("BAT-B");
                setStep("SCAN_COMP");
                setOutcome("");
                setReason("");
                scanLockRef.current = false;
              }}
              style={({ pressed }) => [
                styles.slotButton,
                selectedSlot === "BAT-B" && styles.slotButtonActive,
                pressed && styles.actionButtonPressed,
              ]}
            >
              <Text
                style={[
                  styles.slotButtonTitle,
                  selectedSlot === "BAT-B" && styles.slotButtonTitleActive,
                ]}
              >
                BAT-B
              </Text>
              <Text
                style={[
                  styles.slotButtonSubtitle,
                  selectedSlot === "BAT-B" && styles.slotButtonSubtitleActive,
                ]}
              >
                Secondary slot
              </Text>
            </Pressable>
          </View>
        </View>
      )}

      <View style={styles.infoCard}>
        <Text style={styles.cardTitle}>Scan Speed</Text>
        <Text style={styles.cardSubtitle}>
          Use Confirm while testing. Use Fast for rapid production scanning.
        </Text>

        <View style={styles.slotRow}>
          <Pressable
            onPress={() => setScanSpeedMode("CONFIRM")}
            style={({ pressed }) => [
              styles.slotButton,
              scanSpeedMode === "CONFIRM" && styles.slotButtonActive,
              pressed && styles.actionButtonPressed,
            ]}
          >
            <Text
              style={[
                styles.slotButtonTitle,
                scanSpeedMode === "CONFIRM" && styles.slotButtonTitleActive,
              ]}
            >
              Confirm
            </Text>
            <Text
              style={[
                styles.slotButtonSubtitle,
                scanSpeedMode === "CONFIRM" && styles.slotButtonSubtitleActive,
              ]}
            >
              Safer for testing
            </Text>
          </Pressable>

          <Pressable
            onPress={() => setScanSpeedMode("FAST")}
            style={({ pressed }) => [
              styles.slotButton,
              scanSpeedMode === "FAST" && styles.slotButtonActive,
              pressed && styles.actionButtonPressed,
            ]}
          >
            <Text
              style={[
                styles.slotButtonTitle,
                scanSpeedMode === "FAST" && styles.slotButtonTitleActive,
              ]}
            >
              Fast
            </Text>
            <Text
              style={[
                styles.slotButtonSubtitle,
                scanSpeedMode === "FAST" && styles.slotButtonSubtitleActive,
              ]}
            >
              Minimal delay
            </Text>
          </Pressable>
        </View>
      </View>

      {scanSpeedMode === "CONFIRM" && pendingScan !== "" && (
        <View style={styles.infoCard}>
          <Text style={styles.cardTitle}>Confirm Captured Scan</Text>
          <Text style={styles.cardSubtitle}>
            Review the captured QR before processing it.
          </Text>

          <Text style={styles.infoValueMono}>{pendingScan}</Text>

          <View style={styles.actionsRow}>
            <ActionButton
              label="Reject"
              variant="danger"
              onPress={() => {
                setPendingScan("");
                scanLockRef.current = false;
              }}
            />
            <View style={{ width: 10 }} />
            <ActionButton
              label="Accept"
              onPress={() => {
                const accepted = pendingScan;
                setPendingScan("");
                scanLockRef.current = false;
                void processScanByWorkflow(accepted);
              }}
            />
          </View>
        </View>
      )}

      <View style={styles.actionsRow}>
        <ActionButton
          label="Scan Again"
          onPress={scanAgain}
          variant="secondary"
        />
        <View style={{ width: 10 }} />
        <ActionButton label="Reset All" onPress={resetAll} variant="danger" />
      </View>

      {step === "RESULT" && (
        <View
          style={[
            styles.resultCard,
            outcome === "PASS" ? styles.resultCardPass : styles.resultCardFail,
          ]}
        >
          <Text style={styles.resultCardEyebrow}>Validation Result</Text>
          <Text style={styles.resultCardTitle}>
            {outcome === "PASS" ? "PASS" : "FAIL"}
          </Text>
          <Text style={styles.resultCardBody}>
            {reason || "No detail provided."}
          </Text>
        </View>
      )}

      <View style={styles.infoCard}>
        <Text style={styles.cardTitle}>Latest Scan</Text>

        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Raw Value</Text>
          <Text style={styles.infoValueMono}>{lastRawScan || "None"}</Text>
        </View>

        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Scanned At</Text>
          <Text style={styles.infoValue}>{lastScanTime || "None"}</Text>
        </View>
      </View>

      <View style={styles.infoCard}>
        <Text style={styles.cardTitle}>Scan History</Text>
        <Text style={styles.cardSubtitle}>Most recent scans appear first.</Text>

        {history.length === 0 ? (
          <Text style={styles.emptyInline}>(no events yet)</Text>
        ) : (
          history.map((item) => (
            <View style={styles.historyRow} key={item.id}>
              <View style={styles.historyTopRow}>
                <Text style={styles.historyStep}>{item.stepAtScan}</Text>
                <Text style={styles.historyTime}>{item.time}</Text>
              </View>

              <Text style={styles.historyRaw}>{item.raw}</Text>

              {item.outcome && (
                <Text
                  style={[
                    styles.historyOutcome,
                    item.outcome === "PASS"
                      ? styles.historyOutcomePass
                      : styles.historyOutcomeFail,
                  ]}
                >
                  {item.outcome}
                  {item.reason ? ` — ${item.reason}` : ""}
                </Text>
              )}
            </View>
          ))
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  centerScreen: {
    flex: 1,
    backgroundColor: "#F4F7FB",
    justifyContent: "center",
    paddingHorizontal: 20,
  },

  permissionCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 24,
    padding: 24,
    shadowColor: "#0F172A",
    shadowOpacity: 0.08,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 3,
  },

  permissionEyebrow: {
    fontSize: 13,
    fontWeight: "700",
    color: "#2563EB",
    marginBottom: 8,
    textTransform: "uppercase",
  },

  permissionTitle: {
    fontSize: 26,
    fontWeight: "800",
    color: "#0F172A",
  },

  permissionBody: {
    marginTop: 10,
    fontSize: 15,
    lineHeight: 22,
    color: "#475569",
  },

  scanScreen: {
    flex: 1,
    backgroundColor: "#F4F7FB",
    paddingTop: 60,
    paddingHorizontal: 16,
  },

  dashboardScreen: {
    flex: 1,
    backgroundColor: "#F4F7FB",
    paddingTop: 60,
    paddingHorizontal: 16,
  },

  topHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 18,
  },

  headerRight: {
    alignItems: "flex-end",
    gap: 8,
  },

  headerDashboardButton: {
    backgroundColor: "#2563EB",
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
  },

  headerDashboardButtonText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "800",
  },

  brandText: {
    fontSize: 13,
    fontWeight: "800",
    color: "#2563EB",
    textTransform: "uppercase",
    letterSpacing: 0.8,
  },

  headerTitle: {
    marginTop: 4,
    fontSize: 28,
    fontWeight: "800",
    color: "#0F172A",
  },

  livePill: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#E8F7EE",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
  },

  liveDot: {
    width: 8,
    height: 8,
    borderRadius: 999,
    backgroundColor: "#22C55E",
    marginRight: 8,
  },

  livePillText: {
    fontSize: 13,
    fontWeight: "700",
    color: "#166534",
  },

  heroCard: {
    backgroundColor: "#0F172A",
    borderRadius: 24,
    padding: 20,
    marginBottom: 14,
  },

  heroRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 12,
  },

  heroEyebrow: {
    fontSize: 12,
    fontWeight: "700",
    color: "#93C5FD",
    textTransform: "uppercase",
    letterSpacing: 0.8,
  },

  heroTitle: {
    marginTop: 8,
    fontSize: 24,
    fontWeight: "800",
    color: "#FFFFFF",
  },

  heroSubtext: {
    marginTop: 8,
    fontSize: 14,
    lineHeight: 20,
    color: "#CBD5E1",
  },

  statusBadge: {
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },

  statusBadgeNeutral: {
    backgroundColor: "#DBEAFE",
  },

  statusBadgePass: {
    backgroundColor: "#DCFCE7",
  },

  statusBadgeFail: {
    backgroundColor: "#FEE2E2",
  },

  statusBadgeText: {
    fontSize: 12,
    fontWeight: "800",
  },

  statusBadgeTextNeutral: {
    color: "#1D4ED8",
  },

  statusBadgeTextPass: {
    color: "#166534",
  },

  statusBadgeTextFail: {
    color: "#B91C1C",
  },

  infoCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    padding: 18,
    marginBottom: 14,
    shadowColor: "#0F172A",
    shadowOpacity: 0.05,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 2,
  },

  compactStatusCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 18,
    padding: 14,
    marginBottom: 14,
    shadowColor: "#0F172A",
    shadowOpacity: 0.05,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },

  compactStatusTitle: {
    fontSize: 18,
    fontWeight: "800",
    color: "#0F172A",
  },

  compactStatusSubtitle: {
    marginTop: 4,
    fontSize: 14,
    lineHeight: 20,
    color: "#64748B",
  },

  compactMetaRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12,
    marginTop: 10,
  },

  compactMetaText: {
    fontSize: 14,
    fontWeight: "700",
    color: "#334155",
  },

  compactAlertBanner: {
    marginTop: 12,
    backgroundColor: "#FEF3C7",
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },

  compactAlertText: {
    fontSize: 13,
    fontWeight: "700",
    color: "#92400E",
  },

  cameraCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    padding: 18,
    marginBottom: 14,
    shadowColor: "#0F172A",
    shadowOpacity: 0.05,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 2,
  },

  cardTitle: {
    fontSize: 18,
    fontWeight: "800",
    color: "#0F172A",
  },

  cardSubtitle: {
    marginTop: 6,
    fontSize: 14,
    lineHeight: 20,
    color: "#64748B",
  },

  infoRow: {
    marginTop: 14,
  },

  infoLabel: {
    fontSize: 12,
    fontWeight: "700",
    color: "#64748B",
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },

  infoValue: {
    marginTop: 6,
    fontSize: 16,
    fontWeight: "700",
    color: "#0F172A",
  },

  infoValueMono: {
    marginTop: 6,
    fontSize: 14,
    color: "#0F172A",
  },

  alertBanner: {
    marginTop: 16,
    backgroundColor: "#FEF3C7",
    borderRadius: 16,
    padding: 14,
  },

  alertBannerTitle: {
    fontSize: 14,
    fontWeight: "800",
    color: "#92400E",
  },

  alertBannerBody: {
    marginTop: 4,
    fontSize: 14,
    color: "#92400E",
    lineHeight: 20,
  },

  workflowRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    marginTop: 16,
  },

  workflowButton: {
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 16,
    backgroundColor: "#F8FAFC",
    borderWidth: 1.5,
    borderColor: "#CBD5E1",
  },

  workflowButtonActive: {
    backgroundColor: "#EFF6FF",
    borderColor: "#2563EB",
  },

  workflowButtonTitle: {
    fontSize: 14,
    fontWeight: "800",
    color: "#0F172A",
  },

  workflowButtonTitleActive: {
    color: "#1D4ED8",
  },

  slotRow: {
    flexDirection: "row",
    gap: 12,
    marginTop: 16,
  },

  slotButton: {
    flex: 1,
    backgroundColor: "#F8FAFC",
    borderWidth: 1.5,
    borderColor: "#CBD5E1",
    borderRadius: 18,
    padding: 16,
  },

  slotButtonActive: {
    backgroundColor: "#EFF6FF",
    borderColor: "#2563EB",
  },

  slotButtonTitle: {
    fontSize: 18,
    fontWeight: "800",
    color: "#0F172A",
  },

  slotButtonTitleActive: {
    color: "#1D4ED8",
  },

  slotButtonSubtitle: {
    marginTop: 6,
    fontSize: 13,
    color: "#64748B",
  },

  slotButtonSubtitleActive: {
    color: "#1D4ED8",
  },

  cameraHeaderRow: {
    marginBottom: 14,
  },

  cameraBox: {
    height: 240,
    borderRadius: 20,
    overflow: "hidden",
    backgroundColor: "#0B1220",
    position: "relative",
  },

  scanFrame: {
    position: "absolute",
    top: "18%",
    left: "12%",
    right: "12%",
    bottom: "18%",
    borderWidth: 2,
    borderColor: "#93C5FD",
    borderRadius: 20,
  },

  actionsRow: {
    flexDirection: "row",
    marginBottom: 10,
  },

  actionButton: {
    flex: 1,
    backgroundColor: "#2563EB",
    borderRadius: 16,
    paddingVertical: 14,
    paddingHorizontal: 16,
    alignItems: "center",
    justifyContent: "center",
  },

  actionButtonSecondary: {
    backgroundColor: "#E2E8F0",
  },

  actionButtonGhost: {
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#CBD5E1",
  },

  actionButtonDanger: {
    backgroundColor: "#FEE2E2",
  },

  actionButtonPressed: {
    opacity: 0.82,
  },

  actionButtonText: {
    fontSize: 15,
    fontWeight: "800",
    color: "#FFFFFF",
  },

  actionButtonTextSecondary: {
    color: "#0F172A",
  },

  actionButtonTextGhost: {
    color: "#0F172A",
  },

  actionButtonTextDanger: {
    color: "#B91C1C",
  },

  resultCard: {
    borderRadius: 20,
    padding: 18,
    marginBottom: 14,
  },

  resultCardPass: {
    backgroundColor: "#ECFDF5",
  },

  resultCardFail: {
    backgroundColor: "#FEF2F2",
  },

  resultCardEyebrow: {
    fontSize: 12,
    fontWeight: "800",
    textTransform: "uppercase",
    color: "#64748B",
    letterSpacing: 0.6,
  },

  resultCardTitle: {
    marginTop: 8,
    fontSize: 28,
    fontWeight: "900",
    color: "#0F172A",
  },

  resultCardBody: {
    marginTop: 8,
    fontSize: 15,
    lineHeight: 22,
    color: "#334155",
  },

  historyRow: {
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: "#E2E8F0",
  },

  historyTopRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },

  historyStep: {
    fontSize: 12,
    fontWeight: "800",
    color: "#2563EB",
  },

  historyTime: {
    fontSize: 12,
    color: "#64748B",
  },

  historyRaw: {
    marginTop: 8,
    fontSize: 14,
    color: "#0F172A",
  },

  historyOutcome: {
    marginTop: 8,
    fontSize: 13,
    fontWeight: "700",
  },

  historyOutcomePass: {
    color: "#166534",
  },

  historyOutcomeFail: {
    color: "#B91C1C",
  },

  emptyInline: {
    marginTop: 14,
    fontSize: 14,
    color: "#64748B",
  },

  segmentRow: {
    flexDirection: "row",
    backgroundColor: "#E2E8F0",
    borderRadius: 16,
    padding: 4,
    marginBottom: 14,
  },

  segmentButton: {
    flex: 1,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: "center",
  },

  segmentButtonActive: {
    backgroundColor: "#FFFFFF",
  },

  segmentButtonText: {
    fontSize: 14,
    fontWeight: "800",
    color: "#475569",
  },

  segmentButtonTextActive: {
    color: "#0F172A",
  },

  dashboardActions: {
    flexDirection: "row",
    marginBottom: 4,
  },

  dashboardStateText: {
    marginTop: 12,
    fontSize: 14,
    color: "#475569",
  },

  dashboardErrorText: {
    marginTop: 12,
    fontSize: 14,
    fontWeight: "800",
    color: "#B91C1C",
  },

  dashboardCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 18,
    padding: 16,
    marginBottom: 12,
    shadowColor: "#0F172A",
    shadowOpacity: 0.05,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },

  dashboardCardHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },

  dashboardCardTitle: {
    fontSize: 18,
    fontWeight: "800",
    color: "#0F172A",
  },

  dashboardCardMeta: {
    marginTop: 8,
    fontSize: 14,
    color: "#334155",
  },

  dashboardCardTime: {
    marginTop: 10,
    fontSize: 12,
    color: "#64748B",
  },

  dashboardBadge: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontSize: 12,
    fontWeight: "800",
    overflow: "hidden",
  },

  dashboardBadgePass: {
    backgroundColor: "#DCFCE7",
    color: "#166534",
  },

  dashboardBadgeFail: {
    backgroundColor: "#FEE2E2",
    color: "#B91C1C",
  },

  emptyCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 18,
    padding: 18,
    marginTop: 8,
  },

  emptyCardTitle: {
    fontSize: 16,
    fontWeight: "800",
    color: "#0F172A",
  },

  emptyCardBody: {
    marginTop: 6,
    fontSize: 14,
    color: "#64748B",
  },
});