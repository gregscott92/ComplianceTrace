"use client";

import { useEffect, useMemo, useState } from "react";
import { supabase } from "../lib/supabase";

/** --- Types (Dashboard Contract) --- */
type ProfileRow = {
  user_id: string;
  active_org_id: string | null;
  role: "admin" | "qc" | "tech" | string | null;
  created_at?: string;
};

type TileRow = {
  location_id: string;
  location_name: string;
  qc_count: number;
  miss_7d: number;
  failure_count: number;
  reverify_count: number;
  open_compliance: number;
  overdue_compliance: number;
};

type ComplianceRow = {
  violation_id: string;
  severity: string;
  status: string;
  detected_at: string | null;
  due_at: string | null;
  rack_id: string;
  rack_pn: string;
  location_name: string | null;
  reference_view: string | null;
  reference_id: string | null;
};

type QcRow = {
  organization_id: string;
  rack_id: string;
  rack_pn: string;
  battery_serial: string | null;
  actual_battery: string | null;
  expected_batteries: string[] | null;
  created_at: string | null;
  location_id: string | null;
  location_name: string | null;
};

type InstallIssueRow = {
  issue_type: "failure" | "miss_7d" | "reverify" | string;
  severity: string;
  rack_pn: string | null;
  location_name: string | null;
  detected_at: string | null;
  due_at: string | null;
  details: any;
};

function fmtTime(iso: string | null | undefined) {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleString();
}

function isSupabaseRelOrPermError(msg: string) {
  const m = msg.toLowerCase();
  return (
    m.includes("permission denied") ||
    m.includes("rls") ||
    m.includes("does not exist") ||
    m.includes("relation") ||
    m.includes("schema cache")
  );
}

/** --- Tabs are role-based --- */
type Tab = "OVERVIEW" | "COMPLIANCE" | "QC" | "INSTALL_ISSUES";

export default function Home() {
  const [tab, setTab] = useState<Tab>("OVERVIEW");
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string>("");

  const [userId, setUserId] = useState<string | null>(null);
  const [profile, setProfile] = useState<ProfileRow | null>(null);

  const [tiles, setTiles] = useState<TileRow[]>([]);
  const [locationFilter, setLocationFilter] = useState<string>("ALL"); // location_id or ALL

  const [compliance, setCompliance] = useState<ComplianceRow[]>([]);
  const [qc, setQc] = useState<QcRow[]>([]);
  const [installIssues, setInstallIssues] = useState<InstallIssueRow[]>([]);

  /** --- Auth/Profile bootstrap --- */
  async function loadAuthContext() {
    const { data: userRes, error: userErr } = await supabase.auth.getUser();
    if (userErr) throw userErr;

    const uid = userRes?.user?.id ?? null;
    setUserId(uid);

    if (!uid) {
      setProfile(null);
      return;
    }

    const { data: prof, error: profErr } = await supabase
      .from("profiles")
      .select("user_id, active_org_id, role, created_at")
      .eq("user_id", uid)
      .maybeSingle();

    if (profErr) throw profErr;
    setProfile((prof ?? null) as any);
  }

  /** --- Data fetchers (Dashboard Contract Views) --- */
  async function fetchTiles(): Promise<TileRow[]> {
    const { data, error } = await supabase.from("v_dashboard_tiles").select("*");
    if (error) throw error;
    return (data ?? []) as TileRow[];
  }

  async function fetchCompliance(): Promise<ComplianceRow[]> {
    const { data, error } = await supabase
      .from("v_dashboard_queue_compliance")
      .select("*")
      .limit(200);
    if (error) throw error;
    return (data ?? []) as ComplianceRow[];
  }

  async function fetchQc(): Promise<QcRow[]> {
    const { data, error } = await supabase
      .from("v_dashboard_queue_qc")
      .select("*")
      .limit(200);
    if (error) throw error;
    return (data ?? []) as QcRow[];
  }

  async function fetchInstallIssues(): Promise<InstallIssueRow[]> {
    const { data, error } = await supabase
      .from("v_dashboard_queue_install_issues")
      .select("*")
      .limit(200);
    if (error) throw error;
    return (data ?? []) as InstallIssueRow[];
  }

  /** --- Refresh (single source of truth) --- */
  async function refresh() {
    setLoading(true);
    setErr("");

    try {
      // Must load auth/profile first so role-based views have context in app
      await loadAuthContext();

      // If not logged in, no point fetching
      const { data: userRes } = await supabase.auth.getUser();
      if (!userRes?.user?.id) {
        setTiles([]);
        setCompliance([]);
        setQc([]);
        setInstallIssues([]);
        return;
      }

      const t = await fetchTiles();
      setTiles(t);

      // Role-based: only fetch queues for roles that can see them
      const role = (profile?.role ?? "admin") as string;

      if (role === "admin" || role === "qc") {
        const [c, q, ii] = await Promise.all([
          fetchCompliance(),
          fetchQc(),
          fetchInstallIssues(),
        ]);
        setCompliance(c);
        setQc(q);
        setInstallIssues(ii);
      } else {
        // tech: overview only for now (we’ll add “My Work” later)
        setCompliance([]);
        setQc([]);
        setInstallIssues([]);
        setTab("OVERVIEW");
      }
    } catch (e: any) {
      setErr(e?.message ?? "Failed to load dashboard data");
    } finally {
      setLoading(false);
    }
  }

  /** --- initial load + polling --- */
  useEffect(() => {
    refresh();
    const interval = setInterval(refresh, 8000);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** --- Derived/UI helpers --- */
  const role = (profile?.role ?? "(unknown)") as string;

  const locationOptions = useMemo(() => {
    const opts = tiles.map((t) => ({ id: t.location_id, name: t.location_name }));
    // de-dupe just in case
    const seen = new Set<string>();
    return opts.filter((o) => (seen.has(o.id) ? false : (seen.add(o.id), true)));
  }, [tiles]);

  const tilesFiltered = useMemo(() => {
    if (locationFilter === "ALL") return tiles;
    return tiles.filter((t) => t.location_id === locationFilter);
  }, [tiles, locationFilter]);

  const complianceFiltered = useMemo(() => {
    if (locationFilter === "ALL") return compliance;
    const locName = tiles.find((t) => t.location_id === locationFilter)?.location_name;
    return compliance.filter((r) => (r.location_name ?? "") === (locName ?? ""));
  }, [compliance, locationFilter, tiles]);

  const qcFiltered = useMemo(() => {
    if (locationFilter === "ALL") return qc;
    return qc.filter((r) => r.location_id === locationFilter);
  }, [qc, locationFilter]);

  const installIssuesFiltered = useMemo(() => {
    if (locationFilter === "ALL") return installIssues;
    const locName = tiles.find((t) => t.location_id === locationFilter)?.location_name;
    return installIssues.filter((r) => (r.location_name ?? "") === (locName ?? ""));
  }, [installIssues, locationFilter, tiles]);

  const canSeeQueues = role === "admin" || role === "qc";

  return (
    <main style={{ padding: 24, fontFamily: "system-ui, Arial" }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
        <div>
          <h2 style={{ marginBottom: 6 }}>ComplianceTrace Dashboard</h2>
          <div style={{ opacity: 0.8, fontSize: 13 }}>
            User: <b>{userId ?? "(not logged in)"}</b> | Role: <b>{role}</b> | Org:{" "}
            <b>{profile?.active_org_id ?? "(none)"}</b>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "flex-end", gap: 10 }}>
          <label style={{ fontSize: 13, opacity: 0.8 }}>
            Location{" "}
            <select
              value={locationFilter}
              onChange={(e) => setLocationFilter(e.target.value)}
              style={{ marginLeft: 6 }}
            >
              <option value="ALL">All</option>
              {locationOptions.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </label>

          <button onClick={refresh} style={{ height: 32 }}>
            Refresh
          </button>
        </div>
      </div>

      {loading && <div style={{ marginTop: 10 }}>Loading…</div>}

      {!!err && (
        <div style={{ color: "crimson", fontWeight: 700, marginTop: 12, marginBottom: 12 }}>
          ❌ {err}
          {isSupabaseRelOrPermError(err) && (
            <div style={{ marginTop: 6, fontWeight: 400 }}>
              If you see “relation does not exist”, the view name is wrong / not created.
              If you see “permission denied” / “RLS”, your policies are blocking SELECT.
            </div>
          )}
        </div>
      )}

      {/* Tiles */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 10, marginTop: 14 }}>
        {tilesFiltered.length ? (
          tilesFiltered.map((t) => (
            <div key={t.location_id} style={{ border: "1px solid #ddd", borderRadius: 10, padding: 12 }}>
              <div style={{ fontWeight: 800, marginBottom: 8 }}>{t.location_name}</div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, fontSize: 13 }}>
                <div>Open Compliance: <b>{t.open_compliance}</b></div>
                <div>Overdue: <b>{t.overdue_compliance}</b></div>
                <div>QC Queue: <b>{t.qc_count}</b></div>
                <div>Failures: <b>{t.failure_count}</b></div>
                <div>Misses (7d): <b>{t.miss_7d}</b></div>
                <div>Reverify: <b>{t.reverify_count}</b></div>
              </div>
            </div>
          ))
        ) : (
          <div style={{ gridColumn: "1 / -1", border: "1px solid #ddd", borderRadius: 10, padding: 12 }}>
            No tiles returned. This usually means: not logged in, profile org not set, or RLS blocked.
          </div>
        )}
      </div>

      {/* Tabs */}
      <div style={{ display: "flex", gap: 10, marginTop: 16, marginBottom: 10 }}>
        <button onClick={() => setTab("OVERVIEW")}>Overview</button>
        {canSeeQueues && (
          <>
            <button onClick={() => setTab("COMPLIANCE")}>Compliance</button>
            <button onClick={() => setTab("QC")}>QC Queue</button>
            <button onClick={() => setTab("INSTALL_ISSUES")}>Install Issues</button>
          </>
        )}
      </div>

      {/* Body */}
      <div style={{ border: "1px solid #ddd", borderRadius: 10, padding: 12 }}>
        {tab === "OVERVIEW" && (
          <div style={{ fontSize: 14, lineHeight: 1.5 }}>
            <div style={{ fontWeight: 700, marginBottom: 8 }}>What this dashboard is now</div>
            <ul style={{ marginTop: 0 }}>
              <li>Tiles are location-aware counts (not raw scan rows).</li>
              <li>Compliance is driven by policies → violations → SLA.</li>
              <li>QC + Install issues are queues, filtered by role.</li>
            </ul>
            {!userId && (
              <div style={{ marginTop: 12, color: "crimson", fontWeight: 700 }}>
                You are not logged in. Supabase Auth must be active in the app for org/role filtering to work.
              </div>
            )}
            {userId && !profile?.active_org_id && (
              <div style={{ marginTop: 12, color: "crimson", fontWeight: 700 }}>
                Your profile.active_org_id is NULL. Set it, or your org-scoped views will return empty.
              </div>
            )}
          </div>
        )}

        {tab === "COMPLIANCE" && (
          <>
            <div style={{ fontWeight: 800, marginBottom: 10 }}>
              Compliance Queue ({complianceFiltered.length})
            </div>
            {complianceFiltered.length ? (
              complianceFiltered.map((r) => (
                <div key={r.violation_id} style={{ padding: "10px 0", borderBottom: "1px solid #eee" }}>
                  <div style={{ opacity: 0.8 }}>
                    {r.severity?.toUpperCase?.() ?? "SEV"} — {r.status} — detected {fmtTime(r.detected_at)}
                    {r.due_at ? ` — due ${fmtTime(r.due_at)}` : ""}
                  </div>
                  <div style={{ fontWeight: 700 }}>
                    Rack: {r.rack_pn} {r.location_name ? `| Location: ${r.location_name}` : ""}
                  </div>
                  <div style={{ fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: 12, opacity: 0.85 }}>
                    Ref: {r.reference_view ?? "—"} / {r.reference_id ?? "—"}
                  </div>
                </div>
              ))
            ) : (
              <div>(no compliance rows)</div>
            )}
          </>
        )}

        {tab === "QC" && (
          <>
            <div style={{ fontWeight: 800, marginBottom: 10 }}>QC Queue ({qcFiltered.length})</div>
            {qcFiltered.length ? (
              qcFiltered.map((r) => (
                <div key={`${r.rack_id}-${r.created_at ?? "na"}`} style={{ padding: "10px 0", borderBottom: "1px solid #eee" }}>
                  <div style={{ opacity: 0.8 }}>
                    created {fmtTime(r.created_at)} {r.location_name ? `— ${r.location_name}` : ""}
                  </div>
                  <div style={{ fontWeight: 700 }}>
                    Rack: {r.rack_pn} | Battery: {r.battery_serial ?? "?"}
                  </div>
                  <div style={{ fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: 12 }}>
                    Exp: {(r.expected_batteries ?? []).join(", ") || "?"} | Act: {r.actual_battery ?? "?"}
                  </div>
                </div>
              ))
            ) : (
              <div>(no QC rows)</div>
            )}
          </>
        )}

        {tab === "INSTALL_ISSUES" && (
          <>
            <div style={{ fontWeight: 800, marginBottom: 10 }}>
              Install Issues ({installIssuesFiltered.length})
            </div>
            {installIssuesFiltered.length ? (
              installIssuesFiltered.map((r, idx) => (
                <div key={`${r.issue_type}-${r.rack_pn ?? "na"}-${idx}`} style={{ padding: "10px 0", borderBottom: "1px solid #eee" }}>
                  <div style={{ opacity: 0.8 }}>
                    {r.issue_type.toUpperCase()} — {r.severity?.toUpperCase?.() ?? "SEV"}{" "}
                    {r.location_name ? `— ${r.location_name}` : ""}
                  </div>
                  <div style={{ fontWeight: 700 }}>
                    Rack: {r.rack_pn ?? "?"}
                  </div>
                  <div style={{ fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: 12, opacity: 0.85 }}>
                    {/* keep details compact */}
                    {JSON.stringify(r.details)?.slice(0, 220)}
                    {JSON.stringify(r.details)?.length > 220 ? "…" : ""}
                  </div>
                </div>
              ))
            ) : (
              <div>(no install issue rows)</div>
            )}
          </>
        )}
      </div>
    </main>
  );
}