// lib/rackStatus.ts
import { supabase } from "./supabase";

export type RackStatus = {
  rack_id: string;
  org_id: string | null;

  status: string; // verified | non_compliant | unverified
  summary: string;

  open_flags: number;
  open_validations: number;
  verified: boolean;

  last_scan_at: string | null;
  source_view: string;
};

export async function getRackStatus(
  rackId: string
): Promise<RackStatus> {
  const { data, error } = await supabase.rpc("get_rack_status", {
    p_rack_id: rackId,
  });

  if (error) {
    console.error("get_rack_status RPC error:", error);
    throw error;
  }

  if (!data || typeof data !== "object") {
    throw new Error("get_rack_status returned invalid data");
  }

  const normalized: RackStatus = {
    rack_id: data.rack_id,
    org_id: data.org_id ?? null,

    status: data.status,
    summary: data.summary ?? "",

    open_flags: data.open_flags ?? 0,
    open_validations: data.open_validations ?? 0,
    verified: Boolean(data.verified),

    last_scan_at: data.last_scan_at ?? null,
    source_view: data.source_view ?? "v_verified_state",
  };

  return normalized;
}