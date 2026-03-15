import { supabase } from "./supabase";

export type AgentMode = "FIELD_TECH" | "OPS_LEAD" | "LEADERSHIP";

type LogAgentInteractionArgs = {
  org_id: string;
  context_type?: "rack";
  context_id?: string; // rack_id
  user_message: string;
  agent_mode: AgentMode;

  tool_calls?: any[]; // [{ tool: 'get_rack_status', input: {...}, output: {...}}]
  agent_answer: string;
  answer_citations?: any[]; // [{ source: 'v_verified_state', rack_id, as_of }]
};

export async function logAgentInteraction(args: LogAgentInteractionArgs) {
  const payload = {
    org_id: args.org_id,
    context_type: args.context_type ?? null,
    context_id: args.context_id ?? null,
    user_message: args.user_message,
    agent_mode: args.agent_mode,
    tool_calls: args.tool_calls ?? [],
    agent_answer: args.agent_answer,
    answer_citations: args.answer_citations ?? [],
    wrote_data: false,
    write_requires_confirmation: false,
    user_confirmed: false,
    write_record_refs: [],
  };

  const { data, error } = await supabase
    .from("agent_interactions")
    .insert(payload)
    .select("id")
    .maybeSingle();

  if (error) {
    console.error("logAgentInteraction error:", error);
    throw error;
  }

  return data?.id ?? null;
}