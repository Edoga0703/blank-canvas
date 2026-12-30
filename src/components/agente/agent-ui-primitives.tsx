import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { CheckCircle2, ChevronDown, Pencil } from "lucide-react";
import { cn } from "@/lib/utils";

export type AgentTipo = "qualificacao" | "followup" | "posvenda";

export type ChatMsg = {
  role: "user" | "assistant";
  content: string;
  parts?: string[];
  fonte?: string;
  regra?: string;
  xray?: {
    route?: string;
    latencyMs?: number;
    provider?: string;
    model?: string;
    ragChunksUsed?: Array<{ id: string; source_name: string }>;
    verifiedToolsAvailable?: string[];
    receiptDetected?: boolean;
    proposedToolCall?: { nombre: string; argumentos: any } | null;
    proposedToolCalls?: Array<{ nombre: string; argumentos: any }>;
    toolsExecuted?: Array<{
      name: string;
      ok: boolean;
      status: number | string | null;
      latencyMs: number;
      args?: Record<string, any>;
      requiresApproval?: boolean;
      requiresConfirmation?: boolean;
      blockedInSimulation?: boolean;
      round?: number;
      preview?: string | null;
    }>;
    simulatedPhone?: string | null;
    simulationMode?: boolean;
    proposedMemoryUpdate?: Record<string, any> | null;
    proposedActiveTask?: Record<string, any> | null;
  };
};

export function composeKnowledge(data: any): string {
  if (!data) return "";
  return data.sobre_empresa || "";
}

export function KnowledgeCard({
  icon,
  title,
  description,
  status,
  badge,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  status?: string;
  badge?: string;
}) {
  return (
    <div className="flex items-center justify-between p-4 rounded-xl border border-[var(--border)] bg-card hover:bg-[var(--panel-2)]/40 transition-colors cursor-pointer group">
      <div className="flex items-center gap-4">
        <div className="size-10 shrink-0 aspect-square rounded-lg bg-[var(--panel-2)] flex items-center justify-center text-muted-foreground group-hover:bg-background transition-colors">
          {icon}
        </div>
        <div className="space-y-0.5">
          <h4 className="text-sm font-bold">{title}</h4>
          <p className="text-xs text-muted-foreground line-clamp-1">{description}</p>
        </div>
      </div>
      <div className="flex items-center gap-3">
        {status && <span className="text-[10px] font-medium text-green-600 dark:text-green-400 bg-green-50 dark:bg-green-950/50 px-2 py-0.5 rounded-full">{status}</span>}
        {badge && <span className="text-[10px] font-medium text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/50 px-2 py-0.5 rounded-full">{badge}</span>}
        <ChevronDown className="size-4 text-muted-foreground -rotate-90" />
      </div>
    </div>
  );
}

export function Section({
  title,
  icon,
  children,
  className,
}: {
  title?: string;
  icon?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-5 space-y-3", className)}>
      {title && (
        <h3 className="font-display text-[12px] font-semibold uppercase tracking-wider text-[var(--brand-text)] flex items-center gap-1.5">
          {icon}{title}
        </h3>
      )}
      {children}
    </div>
  );
}

export function SummaryRow({ label, value, multiline }: { label: string; value?: string; multiline?: boolean }) {
  if (!value || !value.trim()) return null;
  return (
    <div className="space-y-1">
      <div className="text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className={`text-sm ${multiline ? "whitespace-pre-wrap leading-relaxed" : ""}`}>{value}</div>
    </div>
  );
}

export function EditableRow({
  label,
  value,
  multiline,
  onChange,
}: {
  label: string;
  value?: string;
  multiline?: boolean;
  onChange: (v: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value || "");
  useEffect(() => { setDraft(value || ""); }, [value]);
  const hasValue = !!(value && value.trim());
  return (
    <div className="group space-y-1 rounded-lg -mx-1 px-1 py-1 hover:bg-[var(--panel-2)] transition">
      <div className="flex items-center justify-between gap-2">
        <div className="text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</div>
        {!editing && (
          <button
            type="button"
            onClick={() => { setDraft(value || ""); setEditing(true); }}
            className="opacity-0 group-hover:opacity-100 transition text-muted-foreground hover:text-[var(--brand-text)]"
            aria-label={`Editar ${label}`}
          >
            <Pencil className="size-3.5" />
          </button>
        )}
      </div>
      {editing ? (
        <div className="space-y-2">
          {multiline ? (
            <Textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={4} autoFocus />
          ) : (
            <Input value={draft} onChange={(e) => setDraft(e.target.value)} autoFocus />
          )}
          <div className="flex items-center gap-2">
            <Button size="sm" onClick={() => { onChange(draft.trim()); setEditing(false); }}>
              <CheckCircle2 className="size-3.5 mr-1" /> OK
            </Button>
            <Button size="sm" variant="ghost" onClick={() => { setDraft(value || ""); setEditing(false); }}>Cancelar</Button>
          </div>
        </div>
      ) : hasValue ? (
        <div className={`text-sm ${multiline ? "whitespace-pre-wrap leading-relaxed" : ""}`}>{value}</div>
      ) : (
        <div className="text-sm italic text-muted-foreground">— vazio (clique no lápis para adicionar)</div>
      )}
    </div>
  );
}

export function Hint({ icon, text }: { icon: React.ReactNode; text: string }) {
  return (
    <div className="flex items-center gap-1.5 rounded-lg bg-[var(--panel-2)] px-2 py-1.5">
      <span className="text-[var(--brand-text)]">{icon}</span>
      <span className="truncate">{text}</span>
    </div>
  );
}
