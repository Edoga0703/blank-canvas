import { Check, ChevronDown, Filter as FunnelIcon } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import {
  translateDefaultPipelineName,
  translateDefaultStageName,
  useLanguage,
} from "@/lib/i18n/context";
import type { Member } from "@/components/crm/lead-drawer";
import type { SectorOption } from "@/lib/sectors.functions";
import type {
  CanalChat,
  Filter,
  PipelineOption,
  StageWithTipo,
} from "@/components/conversas/chat-ui-helpers";

export interface ChannelOptionItem {
  channel: CanalChat | null;
  Icon: React.ComponentType<{ className?: string }>;
  label: string;
  count: number;
}

export interface InboxFilterPopoverProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pipelineFilter: string | null;
  setPipelineFilter: (val: string | null) => void;
  stageFilter: string | null;
  setStageFilter: (val: string | null) => void;
  channelFilter: CanalChat | null;
  setChannelFilter: (val: CanalChat | null) => void;
  sectorFilter: string | null;
  setSectorFilter: (val: string | null) => void;
  agentFilter: string | null;
  setAgentFilter: (val: string | null) => void;
  setFilter: (f: Filter) => void;
  pipelines: PipelineOption[];
  stages: StageWithTipo[];
  filteredStages: StageWithTipo[];
  pipelineCounts: Record<string, number>;
  stageCounts: { counts: Record<string, number>; noStage: number };
  channelCounts: Record<string, number>;
  channelOptions: ChannelOptionItem[];
  sectors: SectorOption[];
  members: Member[];
  canViewAllChats: boolean;
}

export function InboxFilterPopover({
  open,
  onOpenChange,
  pipelineFilter,
  setPipelineFilter,
  stageFilter,
  setStageFilter,
  channelFilter,
  setChannelFilter,
  sectorFilter,
  setSectorFilter,
  agentFilter,
  setAgentFilter,
  setFilter,
  pipelines,
  stages,
  filteredStages,
  pipelineCounts,
  stageCounts,
  channelCounts,
  channelOptions,
  sectors,
  members,
  canViewAllChats,
}: InboxFilterPopoverProps) {
  const { t, tr } = useLanguage();
  const hasAny = Boolean(pipelineFilter || stageFilter || channelFilter || sectorFilter || agentFilter);

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          title={tr("Filtrar conversaciones por embudo y etapa", "Filtrar conversas por funil e etapa", "Filter conversations by funnel and stage")}
          aria-label={tr("Filtrar conversaciones por embudo y etapa", "Filtrar conversas por funil e etapa", "Filter conversations by funnel and stage")}
          className={`relative inline-flex items-center justify-center size-8 rounded-xl transition-colors ${
            hasAny
              ? "bg-[color:var(--brand)]/10 text-[color:var(--brand)] font-semibold"
              : "text-muted-foreground hover:bg-muted hover:text-foreground"
          }`}
        >
          <FunnelIcon className="size-4" />
          {hasAny && (
            <span className="absolute top-1 right-1 size-2 rounded-full bg-[color:var(--brand)] ring-2 ring-[var(--panel)]" />
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-80 p-0 rounded-2xl shadow-xl border border-[color:var(--hairline)] overflow-hidden bg-[var(--panel)]"
      >
        <div className="px-3.5 py-3 border-b border-[color:var(--hairline)] flex items-center justify-between gap-2 bg-muted/20">
          <div className="flex items-center gap-2 min-w-0">
            <FunnelIcon className="size-3.5 text-primary shrink-0" />
            <span className="text-xs font-semibold text-foreground truncate">
              Filtro de CRM &amp; Etapas
            </span>
          </div>
          {hasAny && (
            <button
              type="button"
              onClick={() => {
                setPipelineFilter(null);
                setStageFilter(null);
                setChannelFilter(null);
                setSectorFilter(null);
                setAgentFilter(null);
              }}
              className="text-[11px] font-semibold text-muted-foreground hover:text-red-500 transition-colors"
            >
              Limpiar todo
            </button>
          )}
        </div>

        <div className="p-3 space-y-3.5 max-h-[75vh] overflow-y-auto">
          {/* Seção 1: Flujo / Embudo */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-bold text-muted-foreground uppercase tracking-wider px-0.5">
              <span>Flujo / Embudo</span>
              {pipelineFilter && (
                <button
                  type="button"
                  onClick={() => {
                    setPipelineFilter(null);
                    setStageFilter(null);
                  }}
                  className="text-[10px] lowercase text-primary hover:underline font-normal"
                >
                  todos
                </button>
              )}
            </div>
            <div className="relative">
              <select
                value={pipelineFilter ?? ""}
                onChange={(e) => {
                  const val = e.target.value || null;
                  setPipelineFilter(val);
                  if (stageFilter && stageFilter !== "_none") {
                    const s = stages.find((st) => st.id === stageFilter);
                    if (val && s && (s as any).pipeline_id !== val) {
                      setStageFilter(null);
                    }
                  }
                }}
                className="w-full h-8 px-2.5 pr-8 text-xs bg-muted/50 hover:bg-muted border border-[color:var(--hairline)] rounded-lg font-medium text-foreground focus:outline-none focus:ring-1 focus:ring-primary appearance-none cursor-pointer"
              >
                <option value="">Todos los flujos ({channelCounts.todos})</option>
                {pipelines.map((p) => {
                  const c = pipelineCounts[p.id] ?? 0;
                  return (
                    <option key={p.id} value={p.id}>
                      {translateDefaultPipelineName(p.nome, t)} {c > 0 ? `(${c})` : ""}
                    </option>
                  );
                })}
              </select>
              <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 size-3 text-muted-foreground pointer-events-none" />
            </div>
          </div>

          {/* Seção 2: Etapas */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] font-bold text-muted-foreground uppercase tracking-wider px-0.5 pb-0.5">
              <span>Etapa del lead</span>
              {stageFilter && (
                <button
                  type="button"
                  onClick={() => setStageFilter(null)}
                  className="text-[10px] lowercase text-primary hover:underline font-normal"
                >
                  todas
                </button>
              )}
            </div>

            <div className="max-h-48 overflow-y-auto pr-1 space-y-0.5 -mr-1">
              <button
                type="button"
                onClick={() => setStageFilter(null)}
                className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  !stageFilter
                    ? "bg-[color:var(--brand)]/10 text-[color:var(--brand)] font-semibold"
                    : "hover:bg-muted text-foreground"
                }`}
              >
                <Check className={`size-3.5 shrink-0 ${!stageFilter ? "opacity-100" : "opacity-0"}`} />
                <span className="flex-1 text-left truncate">Todas las etapas</span>
                <span className="text-[10.5px] tabular-nums text-muted-foreground font-semibold">
                  {pipelineFilter && pipelineCounts[pipelineFilter] !== undefined
                    ? pipelineCounts[pipelineFilter]
                    : channelCounts.todos}
                </span>
              </button>

              {filteredStages.map((st) => {
                const on = stageFilter === st.id;
                const count = stageCounts.counts[st.id] ?? 0;
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setStageFilter(on ? null : st.id)}
                    className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                      on
                        ? "bg-[color:var(--brand)]/10 text-[color:var(--brand)] font-semibold"
                        : "hover:bg-muted text-foreground"
                    }`}
                  >
                    <Check className={`size-3.5 shrink-0 ${on ? "opacity-100" : "opacity-0"}`} />
                    <span
                      className="size-2.5 rounded-full shrink-0 shadow-sm"
                      style={{ backgroundColor: st.cor || "#94a3b8" }}
                    />
                    <span className="flex-1 text-left truncate">
                      {translateDefaultStageName(st.nome, t)}
                    </span>
                    {count > 0 && (
                      <span
                        className={`inline-flex items-center justify-center min-w-[18px] h-4 px-1 rounded-full text-[10px] font-bold tabular-nums ${
                          on ? "bg-[color:var(--brand)] text-primary-foreground" : "bg-muted text-muted-foreground"
                        }`}
                      >
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}

              {stageCounts.noStage > 0 && (
                <button
                  type="button"
                  onClick={() => setStageFilter(stageFilter === "_none" ? null : "_none")}
                  className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                    stageFilter === "_none"
                      ? "bg-[color:var(--brand)]/10 text-[color:var(--brand)] font-semibold"
                      : "hover:bg-muted text-foreground"
                  }`}
                >
                  <Check className={`size-3.5 shrink-0 ${stageFilter === "_none" ? "opacity-100" : "opacity-0"}`} />
                  <span className="size-2.5 rounded-full shrink-0 border border-dashed border-muted-foreground/60" />
                  <span className="flex-1 text-left truncate text-muted-foreground">Sin etapa asignada</span>
                  <span className="inline-flex items-center justify-center min-w-[18px] h-4 px-1 rounded-full text-[10px] font-bold tabular-nums bg-muted text-muted-foreground">
                    {stageCounts.noStage}
                  </span>
                </button>
              )}
            </div>
          </div>

          {/* Seção 3: Canal / Aplicativo */}
          <div className="pt-2 border-t border-[color:var(--hairline)] space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-bold text-muted-foreground uppercase tracking-wider px-0.5">
              <span>{t("dashboard.channels", undefined, "Canais")}</span>
              {channelFilter && (
                <button
                  type="button"
                  onClick={() => setChannelFilter(null)}
                  className="text-[10px] lowercase text-primary hover:underline font-normal"
                >
                  {t("chat.quick_all", undefined, "Todas")}
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {channelOptions.map(({ channel, Icon, label, count }) => (
                <button
                  key={channel ?? "todos"}
                  type="button"
                  aria-pressed={channelFilter === channel}
                  onClick={() => setChannelFilter(channel)}
                  className={cn(
                    "flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-lg text-xs font-medium border transition-colors",
                    !channel && "col-span-2",
                    channelFilter === channel
                      ? "bg-primary text-primary-foreground border-transparent font-semibold shadow-sm"
                      : "bg-muted/40 border-[color:var(--hairline)] text-foreground hover:bg-muted",
                  )}
                >
                  <Icon className="size-3.5 shrink-0" />
                  <span>{label}</span>
                  <span className="text-[10px] opacity-75 font-bold">({count})</span>
                </button>
              ))}
            </div>
          </div>

          {/* Seção 4: Setor */}
          {sectors.length > 0 && (
            <div className="pt-2 border-t border-[color:var(--hairline)] space-y-1.5">
              <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider px-0.5">
                {tr("Departamento / Sector", "Departamento / Setor", "Department / Sector")}
              </p>
              <div className="relative">
                <select
                  value={sectorFilter ?? ""}
                  onChange={(e) => setSectorFilter(e.target.value || null)}
                  className="w-full h-8 px-2.5 pr-8 text-xs bg-muted/50 hover:bg-muted border border-[color:var(--hairline)] rounded-lg font-medium text-foreground focus:outline-none focus:ring-1 focus:ring-primary appearance-none cursor-pointer"
                >
                  <option value="">{tr("Todos los sectores", "Todos os setores", "All sectors")}</option>
                  {sectors.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.nome}
                    </option>
                  ))}
                </select>
                <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 size-3 text-muted-foreground pointer-events-none" />
              </div>
            </div>
          )}

          {/* Seção 5: Atendente */}
          {canViewAllChats && members.length > 0 && (
            <div className="pt-2 border-t border-[color:var(--hairline)] space-y-1.5">
              <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider px-0.5">
                {tr("Agente", "Atendente", "Agent")}
              </p>
              <div className="relative">
                <select
                  value={agentFilter ?? ""}
                  onChange={(e) => {
                    const val = e.target.value || null;
                    if (val) setFilter("todas");
                    setAgentFilter(val);
                  }}
                  className="w-full h-8 px-2.5 pr-8 text-xs bg-muted/50 hover:bg-muted border border-[color:var(--hairline)] rounded-lg font-medium text-foreground focus:outline-none focus:ring-1 focus:ring-primary appearance-none cursor-pointer"
                >
                  <option value="">{tr("Todos los agentes", "Todos os atendentes", "All agents")}</option>
                  {members.map((m) => (
                    <option key={m.user_id} value={m.user_id}>
                      {m.nome || m.email || tr("Usuario", "Usuário", "User")}
                    </option>
                  ))}
                </select>
                <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 size-3 text-muted-foreground pointer-events-none" />
              </div>
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
