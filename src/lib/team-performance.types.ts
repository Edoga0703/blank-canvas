export type PerformanceRangePreset = "today" | "7d" | "30d" | "month";

export interface TeamPerformanceAgentRow {
  user_id: string;
  nome: string;
  avatar_url: string | null;
  role: string;
  ativo: boolean;
  max_chats: number;
  is_in_distribution: boolean;
  department_name: string | null;
  last_seen_at: string | null;
  presence_status: "online" | "away" | "offline";
  chats_handled_count: number;
  messages_sent_count: number;
  touches_per_resolution_avg: number | null;
  frt_median_sec: number | null;
  frt_p90_sec: number | null;
  frt_avg_sec?: number | null;
  frt_sample_size?: number;
  tmr_median_sec: number | null;
  tmr_p90_sec: number | null;
  tmr_sample_size?: number;
  handoff_pickup_sec: number | null;
  ai_handoff_sample_size?: number;
  oldest_wait_min?: number | null;
  meta_24h_compliance_pct: number | null;
  meta_24h_at_risk_count: number;
  resolved_count: number;
  aht_median_sec: number | null;
  fcr_rate_pct: number | null;
  reopen_rate_pct: number | null;
  transfers_out_count: number;
  open_chats_count: number;
  unanswered_count: number;
  occupancy_pct: number | null;
  sla_breached_count: number;
  sla_attainment_pct: number | null;
  csat_avg: number | null;
  csat_promoters_pct: number | null;
  dsat_rate_pct: number | null;
  csat_responses_count: number;
  won_count: number;
  lost_count: number;
  close_rate_pct: number | null;
  revenue_cents: number;
  avg_ticket_cents: number | null;
  goal_cents: number;
  goal_attainment_pct: number | null;
}

export interface TeamPerformanceSummary {
  agents_count: number;
  online_count: number;
  chats_handled_total: number;
  open_chats_total: number;
  unanswered_total: number;
  meta_24h_at_risk_total: number;
  frt_median_sec: number | null;
  tmr_median_sec: number | null;
  fcr_rate_pct: number | null;
  meta_24h_compliance_pct: number | null;
  csat_avg: number | null;
  dsat_rate_pct: number | null;
  occupancy_pct: number | null;
  won_total: number;
  lost_total: number;
  revenue_cents_total: number;
  goal_cents_total: number;
}

export interface TeamPerformanceResponse {
  schema_version: string;
  meta: {
    from_iso: string;
    to_iso: string;
    currency: string;
    business_hours_applied: boolean;
    generated_at: string;
  };
  summary: TeamPerformanceSummary;
  agents: TeamPerformanceAgentRow[];
}

export interface AgentScorecardDailyPoint {
  day: string;
  chats_handled: number;
  messages_sent: number;
}

export interface AgentScorecardChannelPoint {
  channel: string;
  chats_handled: number;
  messages_sent: number;
}

export interface AgentScorecardRiskChat {
  card_id: string;
  numero: string;
  contact_name: string;
  channel: string;
  stage_name: string | null;
  wait_min: number;
  risk_type: "meta_24h_risk" | "sla_breached" | "unanswered";
}

export interface AgentScorecardDsatItem {
  id: string;
  numero: string;
  contact_name: string;
  score: number;
  comment: string | null;
  channel: string;
  responded_at: string;
}

export interface AgentScorecardResponse {
  schema_version: string;
  user_id: string;
  daily_series: AgentScorecardDailyPoint[];
  channel_breakdown: AgentScorecardChannelPoint[];
  risk_chats: AgentScorecardRiskChat[];
  recent_dsat: AgentScorecardDsatItem[];
}
