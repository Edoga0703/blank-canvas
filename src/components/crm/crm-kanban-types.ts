import { type LeadCard, type Stage } from "@/components/crm/lead-drawer";

export const STAGE_COLORS = ["#8AA89A", "#FFB020", "#22B85F", "#FF5A5A", "#3FD27C", "#60A5FA", "#A78BFA", "#F472B6"];

export type Pipeline = {
  id: string;
  nome: string;
  tipo: string | null;
  agent_id: string | null;
  ordem: number | null;
  sistema: boolean;
  crm_master_prompt?: string | null;
};

export type KanbanStage = Stage & {
  pipeline_id: string | null;
  ordem?: number | null;
  tipo?: string | null;
  mostrar_valor?: boolean | null;
};

export type KanbanCard = LeadCard & {
  pipeline_id?: string | null;
  avatar_traits?: any | null;
};

export type AgentOpt = {
  id: string;
  nome: string;
  tipo: string | null;
  nome_agente: string | null;
  avatar_traits?: any | null;
};

export type DistQueue = {
  id: string;
  nome: string;
  ativo: boolean;
};

export type DatePreset = "all" | "today" | "yesterday" | "7d" | "30d" | "month" | "custom";
