import AsyncStorage from "@react-native-async-storage/async-storage";
import { supabase } from "./supabase";

const QUEUE_KEY = "scan_queue";

type QueuedScan = {
  p_rack_pn: string;
  p_battery_code: string;
  p_device_id: string;
  queued_at: string;
};

export async function queueScan(scanPayload: {
  p_rack_pn: string;
  p_battery_code: string;
  p_device_id: string;
}) {
  try {
    const existing = await AsyncStorage.getItem(QUEUE_KEY);
    const queue: QueuedScan[] = existing ? JSON.parse(existing) : [];

    queue.push({
      ...scanPayload,
      queued_at: new Date().toISOString(),
    });

    await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
    console.log("OFFLINE QUEUE: scan stored");
  } catch (err) {
    console.error("OFFLINE QUEUE: failed to queue scan", err);
    throw err;
  }
}

export async function getQueuedScans(): Promise<QueuedScan[]> {
  const stored = await AsyncStorage.getItem(QUEUE_KEY);
  return stored ? JSON.parse(stored) : [];
}

export async function clearQueuedScans() {
  await AsyncStorage.removeItem(QUEUE_KEY);
}

export async function syncQueuedScans() {
  const scans = await getQueuedScans();

  if (!scans.length) {
    console.log("OFFLINE QUEUE: nothing to sync");
    return;
  }

  console.log(`OFFLINE QUEUE: syncing ${scans.length} scan(s)`);

  const remaining: QueuedScan[] = [];

  for (const scan of scans) {
    const rpcPayload = {
      p_rack_pn: scan.p_rack_pn,
      p_battery_code: scan.p_battery_code,
      p_device_id: scan.p_device_id,
    };

    const { error } = await supabase.rpc(
      "validate_battery_install",
      rpcPayload
    );

    if (error) {
      console.log("OFFLINE QUEUE: sync failed for one scan", error);
      remaining.push(scan);
    }
  }

  if (remaining.length === 0) {
    await clearQueuedScans();
    console.log("OFFLINE QUEUE: sync complete, queue cleared");
  } else {
    await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(remaining));
    console.log(
      `OFFLINE QUEUE: ${remaining.length} scan(s) still pending after sync`
    );
  }
}