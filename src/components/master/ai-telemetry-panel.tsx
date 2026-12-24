import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Activity,
  AlertTriangle,
  Building2,
  Cpu,
  DollarSign,
  Edit3,
  HardDrive,
  Layers,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Trash2,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import {
  deleteAiPoolKeyFn,
  getMasterAiUsageSummaryFn,
  listAiPoolKeysFn,
  resetAiPoolKeyCooldownFn,
  saveAiPoolKeyFn,
  testAiPoolKeyFn,
} from "@/lib/ai-admin.functions";
import { getStoragePoolSummary, type StoragePoolSummary } from "@/lib/storage/storage-admin.functions";
import { useMasterT } from "@/lib/i18n/master-translations";
import { useLanguage } from "@/lib/i18n/context";

type UsageRange = "24h" | "7d" | "30d" | "mes";

const RANGES: Array<{ v: UsageRange; label: string }> = [
  { v: "24h", label: "Últimas 24h" },
  { v: "7d", label: "Últimos 7 dias" },
  { v: "30d", label: "Últimos 30 dias" },
  { v: "mes", label: "Este mês" },
];
const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 4,
});

function KpiCard({
  icon,
  label,
  value,
  hint,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <Card className="p-4 rounded-2xl border-[color:var(--hairline)]">
      <div className="flex items-center gap-2 text-muted-foreground text-[12px]">
        {icon}
        <span>{label}</span>
      </div>
      <div className="mt-1 text-[22px] font-semibold tracking-tight tabular-nums">{value}</div>
      {hint && <div className="text-[11px] text-muted-foreground mt-0.5">{hint}</div>}
    </Card>
  );
}

const FEATURE_LABELS: Record<string, string> = {
  chat_agent: "Atendimento IA (Chat)",
  agent_copilot: "Copiloto de Agentes",
  agent_rules_audit: "Auditoria de Regras",
  crm_copilot: "Copiloto CRM",
  crm_lead_analyzer: "Analisador de Leads",
  automation_classify: "Automação · Classificador",
  automation_extract: "Automação · Extração",
  chat_summary: "Resumo de Conversas",
  chat_sentiment: "Análise de Sentimento",
  audio_transcribe: "Transcrição Whisper",
};

const EMPTY_FORM = {
  id: "" as string,
  provider: "drael" as "drael" | "gemini" | "openai" | "anthropic" | "groq",
  alias: "",
  api_key: "",
  max_concurrency: 4,
  priority: 1,
  active: true,
};

export function AiTelemetryPanel() {
  const { mt } = useMasterT();
  const { tr, localeCode } = useLanguage();
  const nf = useMemo(() => new Intl.NumberFormat(localeCode), [localeCode]);
  const summaryReqRef = useRef(0);
  const loadSummary = useServerFn(getMasterAiUsageSummaryFn);
  const loadPool = useServerFn(listAiPoolKeysFn);
  const savePoolKey = useServerFn(saveAiPoolKeyFn);
  const deletePoolKey = useServerFn(deleteAiPoolKeyFn);
  const resetCooldown = useServerFn(resetAiPoolKeyCooldownFn);
  const testPoolKey = useServerFn(testAiPoolKeyFn);
  const loadStorage = useServerFn(getStoragePoolSummary);

  const [range, setRange] = useState<UsageRange>("30d");
  const [summary, setSummary] = useState<any | null>(null);
  const [storageSummary, setStorageSummary] = useState<StoragePoolSummary | null>(null);
  const [poolKeys, setPoolKeys] = useState<any[]>([]);
  const [loadingSummary, setLoadingSummary] = useState(true);
  const [loadingPool, setLoadingPool] = useState(true);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [form, setForm] = useState({ ...EMPTY_FORM });
  const [savingKey, setSavingKey] = useState(false);
  const [busyKeyId, setBusyKeyId] = useState<string | null>(null);
  const [testingKeyId, setTestingKeyId] = useState<string | null>(null);

  const refreshSummary = useCallback(async (selectedRange: UsageRange) => {
    const reqId = ++summaryReqRef.current;
    setLoadingSummary(true);
    try {
      const res = await loadSummary({ data: { range: selectedRange } });
      if (reqId === summaryReqRef.current) setSummary(res);
    } catch (e: any) {
      if (reqId === summaryReqRef.current) {
        toast.error(e?.message || tr("Error al cargar la telemetría de IA", "Erro ao carregar telemetria de IA", "Failed to load AI telemetry"));
      }
    } finally {
      if (reqId === summaryReqRef.current) setLoadingSummary(false);
    }
  }, [loadSummary, tr]);

  const refreshPool = useCallback(async () => {
    setLoadingPool(true);
    try {
      const rows = await loadPool();
      setPoolKeys(Array.isArray(rows) ? rows : []);
    } catch (e: any) {
      toast.error(e?.message || tr("Error al cargar el pool de cuentas", "Erro ao carregar pool de contas", "Failed to load account pool"));
    } finally {
      setLoadingPool(false);
    }
  }, [loadPool, tr]);

  useEffect(() => {
    void refreshSummary(range);
    return () => {
      summaryReqRef.current += 1;
    };
  }, [range, refreshSummary]);

  useEffect(() => {
    let alive = true;
    void refreshPool();
    void loadStorage()
      .then((res) => {
        if (alive) setStorageSummary(res);
      })
      .catch(() => null);
    return () => {
      alive = false;
    };
  }, [refreshPool, loadStorage]);

  function openNewDialog() {
    setForm({
      ...EMPTY_FORM,
      alias: `Drael Conta ${poolKeys.filter((k) => k.provider === "drael").length + 1}`,
      priority: poolKeys.length + 1,
    });
    setDialogOpen(true);
  }

  function openEditDialog(k: any) {
    setForm({
      id: k.id,
      provider: k.provider || "drael",
      alias: k.alias || "",
      api_key: "",
      max_concurrency: Number(k.max_concurrency ?? 4),
      priority: Number(k.priority ?? 1),
      active: Boolean(k.active),
    });
    setDialogOpen(true);
  }

  async function handleSavePoolKey() {
    if (!form.alias.trim()) {
      toast.error(tr("Ingresa un alias para la cuenta.", "Informe um apelido para a conta.", "Enter an alias for the account."));
      return;
    }
    if (!form.id && !form.api_key.trim()) {
      toast.error(tr("Ingresa la API Key.", "Informe a API Key.", "Enter the API Key."));
      return;
    }
    setSavingKey(true);
    try {
      await savePoolKey({
        data: {
          ...(form.id ? { id: form.id } : {}),
          provider: form.provider,
          alias: form.alias.trim(),
          api_key: form.api_key.trim() || undefined,
          max_concurrency: Math.max(1, Number(form.max_concurrency) || 4),
          priority: Math.max(1, Number(form.priority) || 1),
          active: form.active,
        },
      });
      toast.success(
        form.id
          ? tr("Cuenta del pool actualizada", "Conta do pool atualizada", "Pool account updated")
          : tr("Cuenta agregada al pool", "Conta adicionada ao pool", "Account added to pool")
      );
      setDialogOpen(false);
      void refreshPool();
    } catch (e: any) {
      toast.error(e?.message || tr("No se pudo guardar la cuenta", "Não foi possível salvar a conta", "Could not save account"));
    } finally {
      setSavingKey(false);
    }
  }

  async function handleToggleActive(k: any) {
    setBusyKeyId(k.id);
    try {
      await savePoolKey({
        data: {
          id: k.id,
          provider: k.provider,
          alias: k.alias,
          max_concurrency: Math.max(1, Number(k.max_concurrency ?? 4)),
          priority: Math.max(1, Number(k.priority ?? 1)),
          active: !k.active,
        },
      });
      toast.success(
        k.active
          ? tr("Cuenta pausada en el pool", "Conta pausada no pool", "Account paused in pool")
          : tr("Cuenta activada en el pool", "Conta ativada no pool", "Account enabled in pool")
      );
      void refreshPool();
    } catch (e: any) {
      toast.error(e?.message || tr("Error al cambiar el estado", "Erro ao alterar status", "Failed to update status"));
    } finally {
      setBusyKeyId(null);
    }
  }

  async function handleDeleteKey(k: any) {
    if (!confirm(tr(`¿Eliminar "${k.alias}" del pool?`, `Remover "${k.alias}" do pool?`, `Remove "${k.alias}" from pool?`))) return;
    setBusyKeyId(k.id);
    try {
      await deletePoolKey({ data: { id: k.id } });
      toast.success(tr("Cuenta eliminada del pool", "Conta removida do pool", "Account removed from pool"));
      void refreshPool();
    } catch (e: any) {
      toast.error(e?.message || tr("Error al eliminar la cuenta", "Erro ao remover conta", "Failed to remove account"));
    } finally {
      setBusyKeyId(null);
    }
  }

  async function handleResetCooldown(k: any) {
    setBusyKeyId(k.id);
    try {
      await resetCooldown({ data: { id: k.id } });
      toast.success(tr("Cooldown restablecido", "Cooldown limpo", "Cooldown cleared"));
      void refreshPool();
    } catch (e: any) {
      toast.error(e?.message || tr("Error al restablecer cooldown", "Erro ao resetar cooldown", "Failed to reset cooldown"));
    } finally {
      setBusyKeyId(null);
    }
  }

  async function handleTestKey(k: any) {
    setTestingKeyId(k.id);
    try {
      const res: any = await testPoolKey({ data: { id: k.id } });
      if (res?.ok) {
        toast.success(`${k.alias}: OK (${res.ms}ms)`);
      } else {
        toast.error(`${k.alias}: HTTP ${res?.status ?? 0} — ${res?.error || tr("Fallo", "Falha", "Failure")}`);
      }
      void refreshPool();
    } catch (e: any) {
      toast.error(e?.message || tr("Error en la prueba", "Erro no teste", "Test failed"));
    } finally {
      setTestingKeyId(null);
    }
  }

  const totals = summary?.totals ?? {
    requests: 0,
    input_tokens: 0,
    output_tokens: 0,
    credits_charged: 0,
    cost_usd: 0,
    rate_limited_count: 0,
  };
  const dailySeries = (summary?.daily_series ?? []) as Array<{
    date: string;
    requests: number;
    cost_usd: number;
    credits_charged: number;
  }>;
  const maxDayReqs = dailySeries.length ? Math.max(1, ...dailySeries.map((d) => d.requests)) : 1;

  const activeDraelKeys = poolKeys.filter((k) => k.provider === "drael" && k.active);
  const totalSlots = activeDraelKeys.reduce((acc, k) => acc + Number(k.max_concurrency ?? 4), 0);
  const usedSlots = activeDraelKeys.reduce((acc, k) => acc + Number(k.active_leases ?? 0), 0);

  return (
    <div className="space-y-5">
      {/* Telemetria Unificada Multi-Provedor */}
      <Card className="p-5 sm:p-6 rounded-2xl border-[color:var(--hairline)] space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[15px] font-semibold flex items-center gap-2">
              <Activity className="size-4 text-[color:var(--brand-text)]" />
              {mt("Telemetria e Custos de IA (Multi-Provedor)")}
            </h2>
            <p className="text-xs text-muted-foreground">
              {mt("Consumo real unificado de Drael, Gemini, OpenAI, Anthropic e Whisper por empresa e módulo.")}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className="h-9 gap-1.5"
              onClick={() => void refreshSummary(range)}
              disabled={loadingSummary}
            >
              <RefreshCw className={`size-3.5 ${loadingSummary ? "animate-spin" : ""}`} /> {mt("Atualizar")}
            </Button>
            <Select value={range} onValueChange={(v) => setRange(v as UsageRange)}>
              <SelectTrigger className="w-[170px] h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {RANGES.map((r) => (
                  <SelectItem key={r.v} value={r.v}>
                    {mt(r.label)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <KpiCard
            icon={<Zap className="size-4 text-blue-600" />}
            label={mt("Chamadas registradas")}
            value={nf.format(totals.requests)}
            hint={`${nf.format(totals.rate_limited_count)} rate-limit(s) 429`}
          />
          <KpiCard
            icon={<DollarSign className="size-4 text-emerald-600" />}
            label={mt("Custo estimado (USD)")}
            value={usd.format(totals.cost_usd ?? 0)}
            hint={tr("Suma real + amortizado Drael", "Soma real + amortizado Drael", "Actual + amortized Drael")}
          />
          <KpiCard
            icon={<HardDrive className="size-4 text-amber-600" />}
            label={tr("Cloud R2 (Factura est.)", "Cloud R2 (Fatura est.)", "Cloud R2 (Est. bill)")}
            value={usd.format(storageSummary?.hotPool.estimatedMonthlyUsd ?? 0)}
            hint={
              storageSummary
                ? `${(storageSummary.hotPool.totalUsageBytes / (1024 * 1024)).toFixed(1)} MB ${tr("en R2", "em R2", "in R2")} · ${nf.format(storageSummary.hotPool.filesCount)} obj.`
                : tr("Cargando Cloudflare R2...", "Carregando Cloudflare R2...", "Loading Cloudflare R2...")
            }
          />
          <KpiCard
            icon={<Cpu className="size-4 text-violet-600" />}
            label={mt("Tokens (In / Out)")}
            value={`${nf.format(totals.input_tokens)} / ${nf.format(totals.output_tokens)}`}
            hint={tr("Captura directa de las APIs", "Captura direta das APIs", "Captured directly from APIs")}
          />
          <KpiCard
            icon={<Sparkles className="size-4 text-amber-600" />}
            label={mt("Créditos computados")}
            value={nf.format(totals.credits_charged)}
            hint={`IA + R2: ${usd.format((totals.cost_usd ?? 0) + (storageSummary?.hotPool.estimatedMonthlyUsd ?? 0))}`}
          />
        </div>

        {loadingSummary && !summary ? (
          <div className="py-10 grid place-items-center text-muted-foreground">
            <Loader2 className="size-5 animate-spin" />
          </div>
        ) : (
          <>
            {dailySeries.length > 0 && (
              <div className="space-y-2 pt-1">
                <div className="text-xs font-medium text-muted-foreground">{mt("Volume diário de chamadas")}</div>
                <div className="flex items-end gap-1 h-24 rounded-xl border border-[color:var(--hairline)] bg-muted/20 p-3">
                  {dailySeries.map((d) => {
                    const pct = Math.max(6, Math.round((d.requests / maxDayReqs) * 100));
                    return (
                      <div
                        key={d.date}
                        title={`${d.date}: ${nf.format(d.requests)} chamadas · ${usd.format(d.cost_usd)}`}
                        className="flex-1 h-full flex items-end group"
                      >
                        <div
                          className="w-full rounded-t bg-primary/70 group-hover:bg-primary transition-all"
                          style={{ height: `${pct}%` }}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="grid gap-4 lg:grid-cols-3">
              {/* Por provedor */}
              <div className="rounded-xl border border-[color:var(--hairline)] p-3.5 space-y-2.5">
                <div className="text-xs font-semibold flex items-center gap-1.5">
                  <Cpu className="size-3.5 text-muted-foreground" /> {mt("Por Provedor")}
                </div>
                {(summary?.by_provider ?? []).length === 0 ? (
                  <p className="text-xs text-muted-foreground py-4 text-center">{mt("Sem eventos no período.")}</p>
                ) : (
                  <div className="space-y-2">
                    {(summary?.by_provider ?? []).map((p: any) => (
                      <div key={p.provider} className="flex items-center justify-between text-xs gap-2">
                        <div className="min-w-0">
                          <span className="font-medium uppercase">{p.provider}</span>
                          {p.rate_limited_count > 0 && (
                            <span className="ml-1.5 text-[10px] text-amber-600">({p.rate_limited_count}× 429)</span>
                          )}
                          <div className="text-[10.5px] text-muted-foreground">
                            {nf.format(p.requests)} req · {nf.format(p.input_tokens + p.output_tokens)} tok
                          </div>
                        </div>
                        <span className="font-semibold tabular-nums shrink-0">{usd.format(p.cost_usd)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Por empresa */}
              <div className="rounded-xl border border-[color:var(--hairline)] p-3.5 space-y-2.5">
                <div className="text-xs font-semibold flex items-center gap-1.5">
                  <Building2 className="size-3.5 text-muted-foreground" /> {mt("Por Empresa")}
                </div>
                {(summary?.by_company ?? []).length === 0 ? (
                  <p className="text-xs text-muted-foreground py-4 text-center">{mt("Sem eventos no período.")}</p>
                ) : (
                  <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                    {(summary?.by_company ?? []).slice(0, 12).map((c: any) => (
                      <div key={c.company_id || "sys"} className="flex items-center justify-between text-xs gap-2">
                        <div className="min-w-0">
                          <div className="font-medium truncate">{c.company_name}</div>
                          <div className="text-[10.5px] text-muted-foreground">
                            {nf.format(c.requests)} chamadas · {nf.format(c.credits_charged)} créditos
                          </div>
                        </div>
                        <span className="font-semibold tabular-nums shrink-0">{usd.format(c.cost_usd)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Por módulo */}
              <div className="rounded-xl border border-[color:var(--hairline)] p-3.5 space-y-2.5">
                <div className="text-xs font-semibold flex items-center gap-1.5">
                  <Layers className="size-3.5 text-muted-foreground" /> {mt("Por Módulo")}
                </div>
                {(summary?.by_feature ?? []).length === 0 ? (
                  <p className="text-xs text-muted-foreground py-4 text-center">{mt("Sem eventos no período.")}</p>
                ) : (
                  <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                    {(summary?.by_feature ?? []).map((f: any) => (
                      <div key={f.feature} className="flex items-center justify-between text-xs gap-2">
                        <div className="min-w-0">
                          <div className="font-medium truncate">{mt(FEATURE_LABELS[f.feature] || f.feature)}</div>
                          <div className="text-[10.5px] text-muted-foreground">
                            {nf.format(f.requests)} chamadas · {nf.format(f.credits_charged)} {mt("créd.")}
                          </div>
                        </div>
                        <span className="font-semibold tabular-nums shrink-0">{usd.format(f.cost_usd)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </Card>

      {/* Pool de Contas Drael AI (Rotação por Turnos) */}
      <Card className="p-5 sm:p-6 rounded-2xl border-[color:var(--hairline)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-[15px] font-semibold">{mt("Pool de Contas Drael AI (Rotação por Turnos)")}</h2>
              <Badge variant="outline" className="text-[11px]">
                {activeDraelKeys.length} ativa(s) · {usedSlots}/{totalSlots} {mt("hilos em uso")}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              {mt("Coordenação distribuída via PostgreSQL (4 hilos simultâneos por conta + cooldown automático em 429).")}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" className="h-9 gap-1.5" onClick={() => void refreshPool()} disabled={loadingPool}>
              <RefreshCw className={`size-3.5 ${loadingPool ? "animate-spin" : ""}`} /> {mt("Atualizar Pool")}
            </Button>
            <Button size="sm" className="h-9 gap-1.5" onClick={openNewDialog}>
              <Plus className="size-4" /> {mt("Adicionar conta")}
            </Button>
          </div>
        </div>

        {loadingPool && poolKeys.length === 0 ? (
          <div className="py-8 grid place-items-center text-muted-foreground">
            <Loader2 className="size-5 animate-spin" />
          </div>
        ) : poolKeys.length === 0 ? (
          <div className="rounded-xl border border-dashed p-6 text-center space-y-2">
            <p className="text-sm font-medium">{mt("Nenhuma conta cadastrada no pool ainda")}</p>
            <p className="text-xs text-muted-foreground">
              {mt("Enquanto o pool estiver vazio, o sistema usa a chave única das Configurações Globais abaixo. Adicione contas Drael aqui para escalar até 4 hilos por chave.")}
            </p>
          </div>
        ) : (
          <div className="grid gap-3">
            {poolKeys.map((k) => {
              const inCooldown = k.cooldown_until && new Date(k.cooldown_until).getTime() > Date.now();
              const maxConc = Math.max(1, Number(k.max_concurrency ?? 4));
              const activeLeases = Number(k.active_leases ?? 0);
              const pct = Math.min(100, Math.round((activeLeases / maxConc) * 100));

              return (
                <div
                  key={k.id}
                  className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 rounded-xl border border-[color:var(--hairline)] p-4 bg-card"
                >
                  <div className="min-w-0 space-y-1.5 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-sm">{k.alias}</span>
                      <Badge variant="secondary" className="text-[10px] uppercase">
                        {k.provider}
                      </Badge>
                      <Badge variant="outline" className="text-[10px] font-mono">
                        {k.api_key_masked}
                      </Badge>
                      <Badge variant="outline" className="text-[10px]">
                        {tr("Prioridad", "Prioridade", "Priority")} {k.priority}
                      </Badge>
                      {!k.active && (
                        <Badge variant="outline" className="text-[10px] bg-slate-100 text-slate-600">
                          {tr("Pausada", "Pausada", "Paused")}
                        </Badge>
                      )}
                      {inCooldown && (
                        <Badge variant="outline" className="text-[10px] bg-amber-50 text-amber-700 border-amber-200 gap-1">
                          <AlertTriangle className="size-3" aria-hidden="true" />
                          {tr("Cooldown hasta", "Cooldown até", "Cooldown until")} {new Date(k.cooldown_until).toLocaleTimeString(localeCode, { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                        </Badge>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-muted-foreground">
                      <span className="flex items-center gap-2">
                        <span>
                          <strong className="text-foreground tabular-nums">{activeLeases}/{maxConc}</strong> {tr("en uso", "em uso", "in use")}
                        </span>
                        <span className="inline-block w-20 h-1.5 rounded-full bg-muted overflow-hidden" aria-hidden="true">
                          <span
                            className={`block h-full rounded-full ${activeLeases >= maxConc ? "bg-amber-500" : "bg-emerald-500"}`}
                            style={{ width: `${pct}%` }}
                          />
                        </span>
                      </span>
                      <span>
                        {tr("Turnos 3h:", "Turnos 3h:", "3h turns:")} <strong className="text-foreground tabular-nums">{nf.format(k.turns_last_3h ?? 0)}</strong>
                      </span>
                      <span>
                        Total: <strong className="text-foreground tabular-nums">{nf.format(k.total_requests ?? 0)}</strong>
                      </span>
                      <span>
                        429 hits: <strong className="text-foreground tabular-nums">{nf.format(k.rate_limit_hits ?? 0)}</strong>
                      </span>
                    </div>

                    {k.last_error && (
                      <p className="text-[11px] text-amber-700 dark:text-amber-400 truncate">
                        {tr("Último error:", "Último erro:", "Last error:")} {k.last_error}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                    <Switch
                      checked={!!k.active}
                      disabled={busyKeyId === k.id}
                      onCheckedChange={() => void handleToggleActive(k)}
                      title={k.active ? tr("Pausar cuenta", "Pausar conta", "Pause account") : tr("Activar cuenta", "Ativar conta", "Enable account")}
                      aria-label={k.active ? `${tr("Pausar cuenta", "Pausar conta", "Pause account")} ${k.alias}` : `${tr("Activar cuenta", "Ativar conta", "Enable account")} ${k.alias}`}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 gap-1 text-xs"
                      disabled={testingKeyId === k.id}
                      onClick={() => void handleTestKey(k)}
                    >
                      {testingKeyId === k.id ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <Play className="size-3.5" aria-hidden="true" />}
                      {tr("Probar", "Testar", "Test")}
                    </Button>
                    {inCooldown && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 gap-1 text-xs"
                        disabled={busyKeyId === k.id}
                        onClick={() => void handleResetCooldown(k)}
                      >
                        <RotateCcw className="size-3.5" aria-hidden="true" /> {tr("Liberar", "Liberar", "Release")}
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-8"
                      onClick={() => openEditDialog(k)}
                      title={tr("Editar", "Editar", "Edit")}
                      aria-label={`${tr("Editar", "Editar", "Edit")} ${k.alias}`}
                    >
                      <Edit3 className="size-4" aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-8 text-red-500 hover:bg-red-50"
                      disabled={busyKeyId === k.id}
                      onClick={() => void handleDeleteKey(k)}
                      title={tr("Eliminar", "Remover", "Remove")}
                      aria-label={`${tr("Eliminar", "Remover", "Remove")} ${k.alias}`}
                    >
                      <Trash2 className="size-4" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle>{form.id ? mt("Editar conta do pool") : mt("Adicionar conta ao pool de IA")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{mt("Provedor")}</Label>
                <Select
                  value={form.provider}
                  onValueChange={(v) => setForm({ ...form, provider: v as any })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="drael">Drael AI</SelectItem>
                    <SelectItem value="gemini">Google Gemini</SelectItem>
                    <SelectItem value="openai">OpenAI</SelectItem>
                    <SelectItem value="anthropic">Anthropic</SelectItem>
                    <SelectItem value="groq">Groq</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>{mt("Apelido")}</Label>
                <Input
                  value={form.alias}
                  onChange={(e) => setForm({ ...form, alias: e.target.value })}
                  placeholder={mt("Drael Conta 1")}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>
                {form.id
                  ? tr("Nueva API Key (opcional — déjala en blanco para conservar la actual)", "Nova API Key (opcional — deixe em branco para manter)", "New API Key (optional — leave blank to keep current)")
                  : "API Key"}
              </Label>
              <Input
                type="password"
                value={form.api_key}
                onChange={(e) => setForm({ ...form, api_key: e.target.value })}
                placeholder={form.id ? tr("Conservar clave actual o pegar una nueva...", "Manter chave atual ou colar nova...", "Keep current key or paste a new one...") : "dk-..."}
                className="font-mono text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{mt("Hilos simultâneos")}</Label>
                <Input
                  type="number"
                  min={1}
                  max={50}
                  value={form.max_concurrency}
                  onChange={(e) => setForm({ ...form, max_concurrency: Number(e.target.value) || 4 })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>{mt("Prioridade (1 = maior)")}</Label>
                <Input
                  type="number"
                  min={1}
                  max={1000}
                  value={form.priority}
                  onChange={(e) => setForm({ ...form, priority: Number(e.target.value) || 1 })}
                />
              </div>
            </div>

            <div className="flex items-center justify-between pt-1">
              <Label>{mt("Conta ativa para rotação")}</Label>
              <Switch checked={form.active} onCheckedChange={(v) => setForm({ ...form, active: v })} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>
              {mt("Cancelar")}
            </Button>
            <Button onClick={() => void handleSavePoolKey()} disabled={savingKey}>
              {savingKey && <Loader2 className="size-4 animate-spin mr-1.5" />}
              {form.id ? mt("Salvar alterações") : mt("Adicionar ao pool")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
