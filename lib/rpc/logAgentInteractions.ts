import { supabase } from "../supabase";

type LogAgentInteractionPayload = {
  org_id?: string; // optional now (server/RLS can enforce org)
  context_type?: string;
  context_id?: string | null;
  user_message: string;
  agent_mode?: string;
  agent_answer: string;
  tool_calls?: any[];
  answer_citations?: any[];
};

export async function logAgentInteraction(
  payload: LogAgentInteractionPayload
): Promise<string> {
  // Generate client-side id so we don't depend on RETURNING + .single()
  const id =
    globalThis.crypto?.randomUUID?.() ??
    `${Date.now()}-${Math.random().toString(16).slice(2)}`;

  const row = {
    id,
    org_id: payload.org_id ?? null,
    context_type: payload.context_type ?? "rack",
    context_id: payload.context_id ?? null,
    user_message: payload.user_message,
    agent_mode: payload.agent_mode ?? "FIELD_TECH",
    tool_calls: payload.tool_calls ?? [],
    agent_answer: payload.agent_answer,
    answer_citations: payload.answer_citations ?? [],
  };

  const { error } = await supabase
    .from("agent_interactions")
    .insert(row);

  if (error) {
    console.error("logAgentInteraction error:", error);
    throw error;
  }

  return id;
}