import { supabase } from "./supabase";

type LogScanParams = {
  rackId: string;              // uuid
  expectedBatteries: string[]; // enum labels
  actualBattery: string;       // enum label
  deviceId: string;
  scannedAt?: Date;
};

export async function logScanIdempotent(params: LogScanParams) {
  const { rackId, expectedBatteries, actualBattery, deviceId, scannedAt } =
    params;

  // Session is the real "am I authenticated?" check for RPC
  const { data: sessionData, error: sessionErr } =
    await supabase.auth.getSession();
  if (sessionErr) throw sessionErr;
  if (!sessionData.session) throw new Error("No session: user not signed in.");

  // Use provided scannedAt or now, and truncate milliseconds (matches your server truncation)
  const scanTime = scannedAt ? new Date(scannedAt) : new Date();
  scanTime.setMilliseconds(0);

  const payload = {
    p_rack_id: rackId,
    p_scanned_at: scanTime.toISOString(),
    p_expected_batteries: expectedBatteries,
    p_actual_battery: actualBattery,
    p_device_id: deviceId,
    p_received_at: new Date().toISOString(),
  };

  const { data, error } = await supabase.rpc("log_scan_event_idempotent", payload);
  if (error) throw error;
  if (!data) throw new Error("RPC returned null data");

  return data; // uuid
}