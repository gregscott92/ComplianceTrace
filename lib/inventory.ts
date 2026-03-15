import { supabase } from "./supabase"

// Prefer passing orgId from caller (session/user context).
// Keep a default only for dev/testing.
const DEFAULT_ORG_ID = "3c8f91fc-640b-48a4-9f4f-10e7ef6847a5"

type UUID = string

export type InventoryBalanceRow = {
  item_id: UUID
  location_id: UUID
  qty_on_hand: number
}

function assertPositiveInt(name: string, n: number) {
  if (!Number.isFinite(n) || n <= 0 || !Number.isInteger(n)) {
    throw new Error(`${name} must be a positive integer`)
  }
}

function assertUuidLike(name: string, v: string) {
  // lightweight guard; avoids bad calls from UI
  if (!v || v.length < 32) throw new Error(`${name} must be a UUID`)
}

export async function receiveInventory(args: {
  orgId?: UUID
  itemId: UUID
  locationId: UUID
  qty: number
  referenceType?: string
  referenceId?: UUID | null
}) {
  const orgId = args.orgId ?? DEFAULT_ORG_ID

  assertUuidLike("orgId", orgId)
  assertUuidLike("itemId", args.itemId)
  assertUuidLike("locationId", args.locationId)
  assertPositiveInt("qty", args.qty)

  const { data, error } = await supabase.rpc("inv_post_txn", {
    p_org_id: orgId,
    p_item_id: args.itemId,
    p_txn_type: "receive",
    p_qty_delta: args.qty,
    p_from_location_id: null,
    p_to_location_id: args.locationId,
    p_reference_type: args.referenceType ?? "mobile_receive",
    p_reference_id: args.referenceId ?? null,
  })

  if (error) throw error

  return { txnId: data as UUID }
}

export async function issueInventory(args: {
  orgId?: UUID
  itemId: UUID
  fromLocationId: UUID
  rackId: UUID
  qty: number
  referenceType?: string
}) {
  const orgId = args.orgId ?? DEFAULT_ORG_ID

  assertUuidLike("orgId", orgId)
  assertUuidLike("itemId", args.itemId)
  assertUuidLike("fromLocationId", args.fromLocationId)
  assertUuidLike("rackId", args.rackId)
  assertPositiveInt("qty", args.qty)

  const { data, error } = await supabase.rpc("inv_post_txn", {
    p_org_id: orgId,
    p_item_id: args.itemId,
    p_txn_type: "issue",
    p_qty_delta: -args.qty,
    p_from_location_id: args.fromLocationId,
    p_to_location_id: null,
    p_reference_type: args.referenceType ?? "rack_install",
    p_reference_id: args.rackId,
  })

  if (error) throw error

  return { txnId: data as UUID }
}

export async function getInventoryBalances(orgId: UUID = DEFAULT_ORG_ID) {
  assertUuidLike("orgId", orgId)

  const { data, error } = await supabase.rpc("inv_list_balances", {
    p_org_id: orgId,
  })

  if (error) throw error

  return (data ?? []) as InventoryBalanceRow[]
}

export async function installToRack(args: {
  orgId?: UUID
  itemId: UUID
  rackId: UUID
  locationId: UUID
  qty?: number
}) {
  const orgId = args.orgId ?? DEFAULT_ORG_ID
  const qty = args.qty ?? 1

  assertUuidLike("orgId", orgId)
  assertUuidLike("itemId", args.itemId)
  assertUuidLike("rackId", args.rackId)
  assertUuidLike("locationId", args.locationId)
  assertPositiveInt("qty", qty)

  const { data, error } = await supabase.rpc("inv_issue_to_rack", {
    p_org_id: orgId,
    p_item_id: args.itemId,
    p_from_location_id: args.locationId,
    p_rack_id: args.rackId,
    p_qty: qty,
  })

  if (error) throw error

  // RPC returns json: { txn_id, rack_id }
  return data as { txn_id: UUID; rack_id: UUID }
}