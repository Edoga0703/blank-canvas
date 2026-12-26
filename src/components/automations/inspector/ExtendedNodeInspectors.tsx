// src/components/automations/inspector/ExtendedNodeInspectors.tsx
import { useUpdateNodeInternals } from "@xyflow/react";
import { Copy, KeyRound, Plus, Trash2, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { AutomationLang } from "@/lib/automations/node-catalog";
import type { AutomationSecretSummary } from "@/components/automations/secrets/AutomationSecretsDialog";

const tr = (lang: AutomationLang, pt: string, es: string, en: string) =>
  lang === "pt" ? pt : lang === "en" ? en : es;

export const EXTENDED_INSPECTOR_TYPES = new Set<string>([
  "webhook.inbound",
  "form.submitted",
  "meta.lead_ad_received",
  "appointment.created",
  "appointment.status_changed",
  "condition.router",
  "control.business_hours",
  "control.split_ab",
  "control.end",
  "messaging.handoff_to_ai",
  "crm.update_field",
  "crm.round_robin_assign",
  "internal.notify",
  "http.webhook",
]);

interface ExtendedNodeInspectorsProps {
  node: { id: string; data: { type: string; config?: Record<string, any> } };
  lang: AutomationLang;
  updateNodeConfig: (nodeId: string, patch: Record<string, any>) => void;
  onPortRemoved?: (nodeId: string, portId: string) => void;
  webhookEndpoints?: Array<{ node_id: string; token: string; active: boolean }>;
  secrets?: AutomationSecretSummary[];
  onOpenSecrets?: () => void;
  stages?: Array<{ id: string; nome: string }>;
  departments?: Array<{ id: string; nome: string }>;
}

const WEEKDAYS: Array<{ value: number; pt: string; es: string; en: string }> = [
  { value: 0, pt: "Dom", es: "Dom", en: "Sun" },
  { value: 1, pt: "Seg", es: "Lun", en: "Mon" },
  { value: 2, pt: "Ter", es: "Mar", en: "Tue" },
  { value: 3, pt: "Qua", es: "Mié", en: "Wed" },
  { value: 4, pt: "Qui", es: "Jue", en: "Thu" },
  { value: 5, pt: "Sex", es: "Vie", en: "Fri" },
  { value: 6, pt: "Sáb", es: "Sáb", en: "Sat" },
];

export function ExtendedNodeInspectors({
  node,
  lang,
  updateNodeConfig,
  onPortRemoved,
  webhookEndpoints = [],
  secrets = [],
  onOpenSecrets,
  stages = [],
  departments = [],
}: ExtendedNodeInspectorsProps) {
  const updateNodeInternals = useUpdateNodeInternals();
  const type = node.data.type;
  const cfg = node.data.config || {};
  const set = (patch: Record<string, any>) => updateNodeConfig(node.id, patch);

  if (type === "webhook.inbound") {
    const ep = webhookEndpoints.find((w) => w.node_id === node.id);
    const publicUrl = ep?.token
      ? `${typeof window !== "undefined" ? window.location.origin : ""}/api/public/automations/webhook/${ep.token}`
      : "";

    return (
      <div className="space-y-3">
        <div className="space-y-1">
          <Label className="text-xs">{tr(lang, "URL do webhook", "URL del webhook", "Webhook URL")}</Label>
          {publicUrl ? (
            <div className="flex gap-1.5">
              <Input readOnly value={publicUrl} className="h-8 text-[11px] font-mono" />
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-8 w-8 shrink-0"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(publicUrl);
                    toast.success(tr(lang, "URL copiada.", "URL copiada.", "URL copied."));
                  } catch {
                    toast.error(tr(lang, "Erro ao copiar.", "Error al copiar.", "Copy failed."));
                  }
                }}
              >
                <Copy className="h-3.5 w-3.5" />
              </Button>
            </div>
          ) : (
            <p className="text-[11px] text-amber-600 dark:text-amber-400 bg-amber-500/10 border border-amber-500/20 rounded p-2">
              {tr(
                lang,
                "Publique o fluxo para ativar e copiar a URL exclusiva.",
                "Publica el flujo para activar y copiar la URL exclusiva.",
                "Publish the flow to activate and copy the unique URL."
              )}
            </p>
          )}
        </div>
        <div className="space-y-1">
          <Label className="text-xs">{tr(lang, "Descrição", "Descripción", "Description")}</Label>
          <Input
            value={cfg.description || ""}
            onChange={(e) => set({ description: e.target.value })}
            className="h-8 text-xs"
          />
        </div>
        <div className="flex items-center justify-between gap-2">
          <Label className="text-xs">{tr(lang, "Exigir segredo", "Exigir secreto", "Require secret")}</Label>
          <Switch
            checked={cfg.requireSecret !== false}
            onCheckedChange={(v) => set({ requireSecret: v })}
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">{tr(lang, "Cabeçalho do segredo", "Cabecera del secreto", "Secret header")}</Label>
          <Input
            value={cfg.secretHeader || "x-webhook-secret"}
            onChange={(e) => set({ secretHeader: e.target.value })}
            className="h-8 text-xs font-mono"
          />
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          <div className="space-y-1">
            <Label className="text-[10px]">{tr(lang, "Campo tel.", "Campo tel.", "Phone path")}</Label>
            <Input
              value={cfg.phoneFieldPath || "phone"}
              onChange={(e) => set({ phoneFieldPath: e.target.value })}
              className="h-7 text-[11px] font-mono"
            />
          </div>
          <div className="space-y-1">
            <Label className="text-[10px]">{tr(lang, "Campo nome", "Campo nom.", "Name path")}</Label>
            <Input
              value={cfg.nameFieldPath || "name"}
              onChange={(e) => set({ nameFieldPath: e.target.value })}
              className="h-7 text-[11px] font-mono"
            />
          </div>
          <div className="space-y-1">
            <Label className="text-[10px]">{tr(lang, "Campo email", "Campo email", "Email path")}</Label>
            <Input
              value={cfg.emailFieldPath || "email"}
              onChange={(e) => set({ emailFieldPath: e.target.value })}
              className="h-7 text-[11px] font-mono"
            />
          </div>
        </div>
      </div>
    );
  }

  if (type === "form.submitted") {
    return (
      <div className="space-y-2">
        <Label className="text-xs">{tr(lang, "ID do formulário (opcional)", "ID del formulario (opcional)", "Form ID (optional)")}</Label>
        <Input
          value={cfg.formId || ""}
          onChange={(e) => set({ formId: e.target.value })}
          placeholder={tr(lang, "Vazio = qualquer formulário", "Vacío = cualquier formulario", "Empty = any form")}
          className="h-8 text-xs font-mono"
        />
      </div>
    );
  }

  if (type === "meta.lead_ad_received") {
    return (
      <div className="space-y-3">
        <div className="space-y-1">
          <Label className="text-xs">{tr(lang, "Form ID (opcional)", "Form ID (opcional)", "Form ID (optional)")}</Label>
          <Input
            value={cfg.formId || ""}
            onChange={(e) => set({ formId: e.target.value })}
            className="h-8 text-xs font-mono"
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">{tr(lang, "Page ID (opcional)", "Page ID (opcional)", "Page ID (optional)")}</Label>
          <Input
            value={cfg.pageId || ""}
            onChange={(e) => set({ pageId: e.target.value })}
            className="h-8 text-xs font-mono"
          />
        </div>
      </div>
    );
  }

  if (type === "appointment.created") {
    return (
      <div className="space-y-2">
        <Label className="text-xs">{tr(lang, "Filtro de serviço (opcional)", "Filtro de servicio (opcional)", "Service filter (optional)")}</Label>
        <Input
          value={cfg.serviceFilter || ""}
          onChange={(e) => set({ serviceFilter: e.target.value })}
          placeholder={tr(lang, "Ex.: Consulta", "Ej.: Consulta", "e.g. Consultation")}
          className="h-8 text-xs"
        />
      </div>
    );
  }

  if (type === "appointment.status_changed") {
    return (
      <div className="space-y-2">
        <Label className="text-xs">{tr(lang, "Novo status", "Nuevo estado", "New status")}</Label>
        <Select
          value={cfg.toStatus || "__any__"}
          onValueChange={(v) => set({ toStatus: v === "__any__" ? "" : v })}
        >
          <SelectTrigger className="h-8 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__any__">{tr(lang, "Qualquer status", "Cualquier estado", "Any status")}</SelectItem>
            <SelectItem value="confirmado">{tr(lang, "Confirmado", "Confirmado", "Confirmed")}</SelectItem>
            <SelectItem value="cancelado">{tr(lang, "Cancelado", "Cancelado", "Cancelled")}</SelectItem>
            <SelectItem value="concluido">{tr(lang, "Concluído", "Concluido", "Completed")}</SelectItem>
            <SelectItem value="reagendado">{tr(lang, "Reagendado", "Reagendado", "Rescheduled")}</SelectItem>
            <SelectItem value="no_show">{tr(lang, "Não compareceu", "No asistió", "No-show")}</SelectItem>
          </SelectContent>
        </Select>
      </div>
    );
  }

  if (type === "condition.router") {
    const branches: Array<{
      id: string;
      label: string;
      logic: "AND" | "OR";
      rules: Array<{ variable?: string; field?: string; operator: string; value: string }>;
    }> = Array.isArray(cfg.branches) && cfg.branches.length > 0
      ? cfg.branches
      : [
          {
            id: "branch_1",
            label: tr(lang, "Rota 1", "Ruta 1", "Branch 1"),
            logic: "AND",
            rules: [{ variable: "trigger.text", field: "trigger.text", operator: "contains", value: "" }],
          },
        ];

    const saveBranches = (next: typeof branches) => {
      set({ branches: next });
      setTimeout(() => updateNodeInternals(node.id), 0);
    };

    const NO_VALUE_OPS = new Set(["is_empty", "is_not_empty", "not_empty"]);

    return (
      <div className="space-y-3">
        {branches.map((br, bi) => (
          <div key={br.id} className="border rounded-md p-2.5 space-y-2 bg-muted/20">
            <div className="flex items-center justify-between gap-2">
              <Input
                value={br.label}
                onChange={(e) => {
                  const next = branches.map((x, idx) => (idx === bi ? { ...x, label: e.target.value } : x));
                  saveBranches(next);
                }}
                className="h-7 text-xs font-medium"
              />
              <Select
                value={br.logic || "AND"}
                onValueChange={(v) => {
                  const next = branches.map((x, idx) =>
                    idx === bi ? { ...x, logic: v as "AND" | "OR" } : x
                  );
                  saveBranches(next);
                }}
              >
                <SelectTrigger className="h-7 w-20 text-[10px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="AND">AND</SelectItem>
                  <SelectItem value="OR">OR</SelectItem>
                </SelectContent>
              </Select>
              {branches.length > 1 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 text-destructive shrink-0"
                  onClick={() => {
                    onPortRemoved?.(node.id, br.id);
                    saveBranches(branches.filter((_, idx) => idx !== bi));
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>

            {(br.rules || []).map((rule, ri) => {
              const ruleVar = rule.variable || rule.field || "";
              const op = rule.operator === "not_empty" ? "is_not_empty" : (rule.operator || "contains");
              return (
                <div key={ri} className="grid grid-cols-1 gap-1.5 pl-2 border-l-2 border-amber-500/30">
                  <div className="flex items-center gap-1">
                    <Input
                      value={ruleVar}
                      onChange={(e) => {
                        const val = e.target.value;
                        const next = branches.map((x, idx) =>
                          idx === bi
                            ? {
                                ...x,
                                rules: x.rules.map((r, rIdx) =>
                                  rIdx === ri ? { ...r, variable: val, field: val } : r
                                ),
                              }
                            : x
                        );
                        saveBranches(next);
                      }}
                      placeholder="trigger.text"
                      className="h-7 text-[11px] font-mono flex-1"
                    />
                    {(br.rules || []).length > 1 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-muted-foreground hover:text-destructive shrink-0"
                        onClick={() => {
                          const next = branches.map((x, idx) =>
                            idx === bi
                              ? { ...x, rules: x.rules.filter((_, rIdx) => rIdx !== ri) }
                              : x
                          );
                          saveBranches(next);
                        }}
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    )}
                  </div>
                  <div className="flex gap-1">
                    <Select
                      value={op}
                      onValueChange={(v) => {
                        const next = branches.map((x, idx) =>
                          idx === bi
                            ? {
                                ...x,
                                rules: x.rules.map((r, rIdx) =>
                                  rIdx === ri ? { ...r, operator: v } : r
                                ),
                              }
                            : x
                        );
                        saveBranches(next);
                      }}
                    >
                      <SelectTrigger className="h-7 text-[10px] w-32">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="contains">{tr(lang, "contém", "contiene", "contains")}</SelectItem>
                        <SelectItem value="not_contains">{tr(lang, "não contém", "no contiene", "does not contain")}</SelectItem>
                        <SelectItem value="equals">{tr(lang, "igual a", "igual a", "equals")}</SelectItem>
                        <SelectItem value="not_equals">{tr(lang, "diferente de", "distinto de", "not equals")}</SelectItem>
                        <SelectItem value="starts_with">{tr(lang, "começa com", "empieza con", "starts with")}</SelectItem>
                        <SelectItem value="ends_with">{tr(lang, "termina com", "termina con", "ends with")}</SelectItem>
                        <SelectItem value="is_not_empty">{tr(lang, "não vazio", "no vacío", "not empty")}</SelectItem>
                        <SelectItem value="is_empty">{tr(lang, "vazio", "vacío", "is empty")}</SelectItem>
                        <SelectItem value="has_tag">{tr(lang, "tem tag", "tiene etiqueta", "has tag")}</SelectItem>
                        <SelectItem value="not_has_tag">{tr(lang, "sem tag", "no tiene etiqueta", "lacks tag")}</SelectItem>
                        <SelectItem value="gt">{tr(lang, "maior que", "mayor que", "greater than")}</SelectItem>
                        <SelectItem value="lt">{tr(lang, "menor que", "menor que", "less than")}</SelectItem>
                        <SelectItem value="regex">Regex</SelectItem>
                      </SelectContent>
                    </Select>
                    {!NO_VALUE_OPS.has(op) && (
                      <Input
                        value={rule.value || ""}
                        onChange={(e) => {
                          const next = branches.map((x, idx) =>
                            idx === bi
                              ? {
                                  ...x,
                                  rules: x.rules.map((r, rIdx) =>
                                    rIdx === ri ? { ...r, value: e.target.value } : r
                                  ),
                                }
                              : x
                          );
                          saveBranches(next);
                        }}
                        placeholder={tr(lang, "Valor", "Valor", "Value")}
                        className="h-7 text-[11px] flex-1"
                      />
                    )}
                  </div>
                </div>
              );
            })}

            {(br.rules || []).length < 5 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-6 px-2 text-[10px] text-muted-foreground hover:text-foreground"
                onClick={() => {
                  const next = branches.map((x, idx) =>
                    idx === bi
                      ? {
                          ...x,
                          rules: [
                            ...(x.rules || []),
                            { variable: "trigger.text", field: "trigger.text", operator: "contains", value: "" },
                          ],
                        }
                      : x
                  );
                  saveBranches(next);
                }}
              >
                <Plus className="h-3 w-3 mr-1" />
                {tr(lang, "Adicionar regra", "Agregar regla", "Add rule")}
              </Button>
            )}
          </div>
        ))}

        {branches.length < 5 && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-full h-7 text-xs"
            onClick={() => {
              const id = `branch_${Date.now().toString(36).slice(-5)}`;
              saveBranches([
                ...branches,
                {
                  id,
                  label: tr(lang, `Rota ${branches.length + 1}`, `Ruta ${branches.length + 1}`, `Branch ${branches.length + 1}`),
                  logic: "AND",
                  rules: [{ variable: "trigger.text", field: "trigger.text", operator: "contains", value: "" }],
                },
              ]);
            }}
          >
            <Plus className="h-3.5 w-3.5 mr-1" />
            {tr(lang, "Adicionar rota", "Agregar ruta", "Add branch")}
          </Button>
        )}
      </div>
    );
  }

  if (type === "control.business_hours") {
    const days: number[] = Array.isArray(cfg.days) ? cfg.days : [1, 2, 3, 4, 5];
    const useCompany = cfg.useCompanyHours !== false;

    return (
      <div className="space-y-3">
        <div className="space-y-1">
          <Label className="text-xs">{tr(lang, "Modo", "Modo", "Mode")}</Label>
          <Select
            value={cfg.mode || "branch"}
            onValueChange={(v) => {
              if (v === "wait_until_open") {
                onPortRemoved?.(node.id, "open");
                onPortRemoved?.(node.id, "closed");
              } else {
                onPortRemoved?.(node.id, "next");
              }
              set({ mode: v });
              setTimeout(() => updateNodeInternals(node.id), 0);
            }}
          >
            <SelectTrigger className="h-8 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="branch">
                {tr(lang, "Bifurcar (Aberto / Fechado)", "Bifurcar (Abierto / Cerrado)", "Branch (Open / Closed)")}
              </SelectItem>
              <SelectItem value="wait_until_open">
                {tr(lang, "Aguardar até abrir", "Esperar hasta abrir", "Wait until open")}
              </SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="flex items-center justify-between gap-2">
          <Label className="text-xs">
            {tr(lang, "Usar horário da empresa", "Usar horario de empresa", "Use company hours")}
          </Label>
          <Switch checked={useCompany} onCheckedChange={(v) => set({ useCompanyHours: v })} />
        </div>

        {!useCompany && (
          <div className="space-y-2.5 border rounded-md p-2.5 bg-muted/20">
            <div className="space-y-1">
              <Label className="text-[11px]">{tr(lang, "Fuso horário", "Zona horaria", "Timezone")}</Label>
              <Input
                value={cfg.timezone || "America/Sao_Paulo"}
                onChange={(e) => set({ timezone: e.target.value })}
                className="h-7 text-xs font-mono"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[11px]">{tr(lang, "Dias", "Días", "Days")}</Label>
              <div className="flex flex-wrap gap-1">
                {WEEKDAYS.map((d) => {
                  const active = days.includes(d.value);
                  return (
                    <button
                      key={d.value}
                      type="button"
                      onClick={() => {
                        const next = active
                          ? days.filter((x) => x !== d.value)
                          : [...days, d.value].sort();
                        set({ days: next });
                      }}
                      className={`px-2 py-1 rounded text-[10px] border transition-colors ${
                        active
                          ? "bg-primary text-primary-foreground border-primary"
                          : "bg-background hover:bg-accent border-border"
                      }`}
                    >
                      {tr(lang, d.pt, d.es, d.en)}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label className="text-[11px]">{tr(lang, "Início", "Inicio", "Start")}</Label>
                <Input
                  value={cfg.startHour || "09:00"}
                  onChange={(e) => set({ startHour: e.target.value })}
                  placeholder="09:00"
                  className="h-7 text-xs font-mono"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px]">{tr(lang, "Fim", "Fin", "End")}</Label>
                <Input
                  value={cfg.endHour || "18:00"}
                  onChange={(e) => set({ endHour: e.target.value })}
                  placeholder="18:00"
                  className="h-7 text-xs font-mono"
                />
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  if (type === "control.split_ab") {
    const variants: Array<{ id: string; label: string; weight: number }> =
      Array.isArray(cfg.variants) && cfg.variants.length >= 2
        ? cfg.variants
        : [
            { id: "variant_a", label: "Variante A", weight: 50 },
            { id: "variant_b", label: "Variante B", weight: 50 },
          ];

    const totalWeight = variants.reduce((s, v) => s + (Number(v.weight) || 0), 0);
    const saveVariants = (next: typeof variants) => {
      set({ variants: next });
      setTimeout(() => updateNodeInternals(node.id), 0);
    };

    return (
      <div className="space-y-3">
        <div className="text-[11px] bg-primary/5 border border-primary/20 rounded-md p-2 text-muted-foreground flex items-start gap-2">
          <ShieldCheck className="h-3.5 w-3.5 text-primary shrink-0 mt-0.5" />
          <span>
            {tr(
              lang,
              "Divisão determinística por contato: o mesmo lead sempre segue a mesma variante ao reentrar.",
              "Reparto determinista por contacto: el mismo lead siempre sigue la misma variante al reentrar.",
              "Deterministic split per contact: the same lead always takes the same variant."
            )}
          </span>
        </div>

        <div className="space-y-2">
          {variants.map((v, idx) => (
            <div key={v.id} className="flex items-center gap-1.5">
              <Input
                value={v.label}
                onChange={(e) =>
                  saveVariants(variants.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)))
                }
                className="h-7 text-xs flex-1"
              />
              <Input
                type="number"
                min={1}
                max={100}
                value={v.weight}
                onChange={(e) =>
                  saveVariants(
                    variants.map((x, i) =>
                      i === idx ? { ...x, weight: Math.max(1, Math.min(100, Number(e.target.value) || 1)) } : x
                    )
                  )
                }
                className="h-7 text-xs w-16 font-mono text-right"
              />
              <span className="text-[10px] text-muted-foreground">%</span>
              {variants.length > 2 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 text-destructive shrink-0"
                  onClick={() => {
                    onPortRemoved?.(node.id, v.id);
                    saveVariants(variants.filter((_, i) => i !== idx));
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>
          ))}
        </div>

        <div className="flex items-center justify-between text-[11px]">
          <span className={totalWeight === 100 ? "text-emerald-600" : "text-amber-600 font-medium"}>
            {tr(lang, "Total", "Total", "Total")}: {totalWeight}%
            {totalWeight !== 100 && ` (${tr(lang, "recomendado 100%", "recomendado 100%", "recommended 100%")})`}
          </span>
          {variants.length < 3 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-6 text-[10px]"
              onClick={() =>
                saveVariants([
                  ...variants,
                  {
                    id: `variant_${Date.now().toString(36).slice(-5)}`,
                    label: `Variante ${String.fromCharCode(65 + variants.length)}`,
                    weight: 10,
                  },
                ])
              }
            >
              <Plus className="h-3 w-3 mr-1" />
              {tr(lang, "Variante", "Variante", "Variant")}
            </Button>
          )}
        </div>
      </div>
    );
  }

  if (type === "crm.update_field") {
    return (
      <div className="space-y-3">
        <div className="space-y-1">
          <Label className="text-xs">{tr(lang, "Campo", "Campo", "Field")}</Label>
          <Select value={cfg.field || "custom"} onValueChange={(v) => set({ field: v })}>
            <SelectTrigger className="h-8 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="nome">{tr(lang, "Nome", "Nombre", "Name")}</SelectItem>
              <SelectItem value="email">Email</SelectItem>
              <SelectItem value="valor">{tr(lang, "Valor", "Valor", "Value")}</SelectItem>
              <SelectItem value="origem">{tr(lang, "Origem", "Origen", "Source")}</SelectItem>
              <SelectItem value="custom">{tr(lang, "Personalizado", "Personalizado", "Custom")}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {(cfg.field || "custom") === "custom" && (
          <div className="space-y-1">
            <Label className="text-xs">{tr(lang, "Chave personalizada", "Clave personalizada", "Custom key")}</Label>
            <Input
              value={cfg.customKey || ""}
              onChange={(e) => set({ customKey: e.target.value })}
              placeholder="plano_interesse"
              className="h-8 text-xs font-mono"
            />
          </div>
        )}
        <div className="space-y-1">
          <Label className="text-xs">{tr(lang, "Novo valor", "Nuevo valor", "New value")}</Label>
          <Input
            value={cfg.value || ""}
            onChange={(e) => set({ value: e.target.value })}
            placeholder="{{trigger.text}}"
            className="h-8 text-xs"
          />
        </div>
      </div>
    );
  }

  if (type === "crm.round_robin_assign") {
    return (
      <div className="space-y-3">
        <div className="space-y-1">
          <Label className="text-xs">{tr(lang, "Departamento (opcional)", "Departamento (opcional)", "Department (optional)")}</Label>
          <Select
            value={cfg.departmentId || "__all__"}
            onValueChange={(v) => set({ departmentId: v === "__all__" ? "" : v })}
          >
            <SelectTrigger className="h-8 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__all__">{tr(lang, "Equipe geral", "Equipo general", "General team")}</SelectItem>
              {departments.map((d) => (
                <SelectItem key={d.id} value={d.id}>
                  {d.nome}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label className="text-xs">{tr(lang, "Etapa (opcional)", "Etapa (opcional)", "Stage (optional)")}</Label>
          <Select
            value={cfg.stageId || "__none__"}
            onValueChange={(v) => set({ stageId: v === "__none__" ? "" : v })}
          >
            <SelectTrigger className="h-8 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__none__">{tr(lang, "Não alterar etapa", "No cambiar etapa", "Do not change stage")}</SelectItem>
              {stages.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.nome}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex items-center justify-between gap-2">
          <Label className="text-xs">
            {tr(lang, "Somente se sem responsável", "Solo si no tiene responsable", "Only if unassigned")}
          </Label>
          <Switch
            checked={cfg.onlyIfUnassigned !== false}
            onCheckedChange={(v) => set({ onlyIfUnassigned: v })}
          />
        </div>
      </div>
    );
  }

  if (type === "internal.notify") {
    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <Label className="text-xs">{tr(lang, "Nota no lead", "Nota en el lead", "Add lead note")}</Label>
          <Switch checked={cfg.addLeadNote !== false} onCheckedChange={(v) => set({ addLeadNote: v })} />
        </div>
        <div className="flex items-center justify-between gap-2">
          <Label className="text-xs">{tr(lang, "Alerta no sino", "Alerta en campana", "Bell notification")}</Label>
          <Switch
            checked={cfg.pushBellNotification !== false}
            onCheckedChange={(v) => set({ pushBellNotification: v })}
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">{tr(lang, "Título", "Título", "Title")}</Label>
          <Input value={cfg.title || ""} onChange={(e) => set({ title: e.target.value })} className="h-8 text-xs" />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">{tr(lang, "Mensagem", "Mensaje", "Message")}</Label>
          <Textarea
            value={cfg.message || ""}
            onChange={(e) => set({ message: e.target.value })}
            rows={3}
            className="text-xs"
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">
            {tr(lang, "WhatsApp interno (opcional)", "WhatsApp interno (opcional)", "Internal WhatsApp (optional)")}
          </Label>
          <Input
            value={cfg.whatsappNotifyPhone || ""}
            onChange={(e) => set({ whatsappNotifyPhone: e.target.value })}
            placeholder="+5511999999999"
            className="h-8 text-xs font-mono"
          />
        </div>
      </div>
    );
  }

  if (type === "http.webhook") {
    const headers: Array<{ key: string; value: string }> = Array.isArray(cfg.headers) ? cfg.headers : [];
    const method = cfg.method || "POST";

    return (
      <div className="space-y-3">
        <div className="space-y-1">
          <Label className="text-xs">URL (HTTPS)</Label>
          <Input
            value={cfg.url || ""}
            onChange={(e) => set({ url: e.target.value })}
            placeholder="https://api.example.com/webhook"
            className="h-8 text-xs font-mono"
          />
          <p className="text-[10px] text-muted-foreground">
            {tr(
              lang,
              "Apenas HTTPS público. IPs privados e DNS rebinding são bloqueados.",
              "Solo HTTPS público. IPs privadas y DNS rebinding están bloqueados.",
              "Public HTTPS only. Private IPs and DNS rebinding are blocked."
            )}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <Label className="text-xs">{tr(lang, "Método", "Método", "Method")}</Label>
            <Select value={method} onValueChange={(v) => set({ method: v })}>
              <SelectTrigger className="h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="POST">POST</SelectItem>
                <SelectItem value="PUT">PUT</SelectItem>
                <SelectItem value="PATCH">PATCH</SelectItem>
                <SelectItem value="GET">GET</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Timeout (ms)</Label>
            <Input
              type="number"
              min={1000}
              max={5000}
              value={cfg.timeoutMs || 4500}
              onChange={(e) =>
                set({ timeoutMs: Math.max(1000, Math.min(5000, Number(e.target.value) || 4500)) })
              }
              className="h-8 text-xs font-mono"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <Label className="text-xs">Headers</Label>
            {onOpenSecrets && (
              <Button type="button" variant="outline" size="sm" className="h-6 text-[10px] gap-1" onClick={onOpenSecrets}>
                <KeyRound className="h-3 w-3" />
                {tr(lang, "Gerenciar segredos", "Gestionar secretos", "Manage secrets")}
              </Button>
            )}
          </div>
          {headers.map((h, idx) => (
            <div key={idx} className="flex gap-1">
              <Input
                value={h.key}
                onChange={(e) =>
                  set({ headers: headers.map((x, i) => (i === idx ? { ...x, key: e.target.value } : x)) })
                }
                placeholder="Authorization"
                className="h-7 text-[11px] font-mono w-28"
              />
              <Input
                value={h.value}
                onChange={(e) =>
                  set({ headers: headers.map((x, i) => (i === idx ? { ...x, value: e.target.value } : x)) })
                }
                placeholder="Bearer {{secret.API_KEY}}"
                className="h-7 text-[11px] font-mono flex-1"
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-7 w-7 text-destructive shrink-0"
                onClick={() => set({ headers: headers.filter((_, i) => i !== idx) })}
              >
                <Trash2 className="h-3 w-3" />
              </Button>
            </div>
          ))}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-full h-7 text-[11px]"
            onClick={() => set({ headers: [...headers, { key: "", value: "" }] })}
          >
            <Plus className="h-3 w-3 mr-1" />
            {tr(lang, "Adicionar header", "Agregar header", "Add header")}
          </Button>
          {secrets.length > 0 && (
            <div className="flex flex-wrap gap-1 pt-1">
              {secrets.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    const token = `{{secret.${s.name}}}`;
                    navigator.clipboard?.writeText(token).catch(() => {});
                    toast.success(tr(lang, `Copiado: ${token}`, `Copiado: ${token}`, `Copied: ${token}`));
                  }}
                  className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-primary/10 text-primary hover:bg-primary/20 border border-primary/20"
                >
                  {`{{secret.${s.name}}}`}
                </button>
              ))}
            </div>
          )}
        </div>

        {method !== "GET" && (
          <div className="space-y-1">
            <Label className="text-xs">Body (JSON)</Label>
            <Textarea
              value={cfg.bodyTemplate || "{}"}
              onChange={(e) => set({ bodyTemplate: e.target.value })}
              rows={4}
              className="text-[11px] font-mono"
            />
          </div>
        )}

        <div className="flex items-center justify-between gap-2">
          <Label className="text-xs">
            {tr(lang, "Continuar se falhar", "Continuar si falla", "Continue on error")}
          </Label>
          <Switch
            checked={cfg.continueOnError === true}
            onCheckedChange={(v) => set({ continueOnError: v })}
          />
        </div>
      </div>
    );
  }

  if (type === "messaging.handoff_to_ai") {
    return (
      <div className="space-y-3">
        <div className="text-[11px] bg-indigo-500/10 border border-indigo-500/20 rounded-md p-2.5 text-indigo-800 dark:text-indigo-200 space-y-1">
          <p className="font-semibold">
            {tr(lang, "Transferência para Agente IA", "Transferencia al Agente IA", "Handoff to AI Agent")}
          </p>
          <p className="opacity-90">
            {tr(
              lang,
              "Libera o controle do fluxo, remove pausas humanas anteriores e aciona o Agente IA da empresa para responder imediatamente.",
              "Libera el control del flujo, quita pausas humanas previas y activa al Agente IA de la empresa para responder de inmediato.",
              "Releases workflow lock, clears previous human pauses, and triggers the company AI Agent to reply immediately."
            )}
          </p>
        </div>
        <div className="space-y-1">
          <Label className="text-xs">
            {tr(lang, "Instrução extra para a IA (opcional)", "Instrucción adicional para la IA (opcional)", "Additional AI instruction (optional)")}
          </Label>
          <Textarea
            value={cfg.promptOverride || ""}
            onChange={(e) => set({ promptOverride: e.target.value })}
            rows={3}
            placeholder={tr(
              lang,
              "Ex.: O cliente veio do menu de preços; envie valores atualizados e pergunte qual plano prefere.",
              "Ej.: El cliente viene del menú de precios; envíale valores actualizados y pregúntale qué plan prefiere.",
              "e.g. Contact came from pricing menu; share updated pricing and ask which plan they prefer."
            )}
            className="text-xs"
          />
        </div>
      </div>
    );
  }

  if (type === "control.end") {
    return (
      <div className="text-[11px] bg-muted/40 border rounded-md p-2.5 text-muted-foreground space-y-1">
        <p className="font-semibold text-foreground">
          {tr(lang, "Encerramento explícito", "Finalización explícita", "Explicit end")}
        </p>
        <p>
          {tr(
            lang,
            "Encerra a execução atual com sucesso e libera a conversa para outros fluxos ou para a IA.",
            "Finaliza la ejecución actual con éxito y libera la conversación para otros flujos o para la IA.",
            "Completes the current execution and releases the conversation for other workflows or AI."
          )}
        </p>
      </div>
    );
  }

  return null;
}
