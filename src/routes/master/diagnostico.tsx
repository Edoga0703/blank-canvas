import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Loader2, PlugZap, CheckCircle2, XCircle, Activity, AlertTriangle,
  RefreshCw, Clock, Gauge, Pencil, Check, X,
} from "lucide-react";
import { toast } from "sonner";
import { HelpTip } from "@/components/help-tip";
import { getProvidersHealth, getWhatsappFleet, setProviderCapacity, type ProviderHealth, type WhatsappFleet } from "@/lib/provider-monitor.functions";
import { WhatsappFleetPanel } from "@/components/master/whatsapp-fleet-panel";
import { Input } from "@/components/ui/input";
import { testDapiConnection, type ProviderTestResult } from "@/lib/dapi-test.functions";
import { useMasterT } from "@/lib/i18n/master-translations";

export const Route = createFileRoute("/master/diagnostico")({
  component: DiagnosticoPage,
});

type Key = "dapi";
type Sample = { t: number; ok: boolean; latencyMs: number };

const HISTORY_KEY = "master_provider_history";

function loadHistory(): Record<string, Sample[]> {
  if (typeof window === "undefined") return {};
  try { return JSON.parse(localStorage.getItem(HISTORY_KEY) || "{}"); } catch { return {}; }
}

function DiagnosticoPage() {
  const { mt, localeCode } = useMasterT();
  const fetchHealth = useServerFn(getProvidersHealth);
  const fetchFleet = useServerFn(getWhatsappFleet);
  const runDapi = useServerFn(testDapiConnection);

  const [fleet, setFleet] = useState<WhatsappFleet | null>(null);
  const [fleetError, setFleetError] = useState<string | null>(null);
  const [health, setHealth] = useState<ProviderHealth[]>([]);
  const [checkedAt, setCheckedAt] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [history, setHistory] = useState<Record<string, Sample[]>>({});
  const [auto, setAuto] = useState(true);
  const [loading, setLoading] = useState<Key | "all" | null>(null);
  const [results, setResults] = useState<Partial<Record<Key, ProviderTestResult>>>({});
  const prevOk = useRef<Record<string, boolean>>({});
  const inFlightRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    setHistory(loadHistory());
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refresh = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setRefreshing(true);
    try {
      const [healthRes, fleetRes] = await Promise.allSettled([
        fetchHealth(),
        fetchFleet(),
      ]);
      if (!mountedRef.current) return;

      if (fleetRes.status === "fulfilled") {
        setFleet(fleetRes.value as WhatsappFleet);
        setFleetError(null);
      } else {
        setFleetError((fleetRes.reason as any)?.message || mt("Falha ao carregar métricas da frota"));
      }

      if (healthRes.status === "rejected") {
        throw healthRes.reason;
      }

      const r = healthRes.value;
      setHealth(r.providers);
      setCheckedAt(r.checkedAt);
      setHistory((prev) => {
        const next = { ...prev };
        for (const p of r.providers) {
          if (!p.configured) continue;
          const arr = [...(next[p.provider] ?? []), { t: Date.now(), ok: p.ok && !p.degraded, latencyMs: p.latencyMs }];
          next[p.provider] = arr.slice(-40);
        }
        try { localStorage.setItem(HISTORY_KEY, JSON.stringify(next)); } catch { /* noop */ }
        return next;
      });
      for (const p of r.providers) {
        if (!p.configured) continue;
        const before = prevOk.current[p.provider];
        if (before === true && !p.ok) toast.error(`${p.label} ${mt("caiu")}`, { description: p.message, duration: 10000 });
        if (before === false && p.ok) toast.success(`${p.label} ${mt("restabelecida")}`);
        prevOk.current[p.provider] = p.ok;
      }
    } catch (e: any) {
      if (mountedRef.current) {
        toast.error(e?.message || mt("Falha ao consultar provedores"));
      }
    } finally {
      inFlightRef.current = false;
      if (mountedRef.current) setRefreshing(false);
    }
  }, [fetchHealth, fetchFleet, mt]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!auto) return;
    const t = setInterval(() => { if (!document.hidden) void refresh(); }, 20_000);
    return () => clearInterval(t);
  }, [auto, refresh]);

  async function test(key: Key) {
    const fn = runDapi;
    try {
      const r = (await fn()) as any;
      const normalized: ProviderTestResult = { provider: key, ...r };
      setResults((p) => ({ ...p, [key]: normalized }));
      normalized.ok ? toast.success(normalized.message) : toast.error(normalized.message);
    } catch (e: any) {
      setResults((p) => ({
        ...p,
        [key]: { provider: key, ok: false, step: "error", latencyMs: 0, message: e?.message || mt("Erro") },
      }));
      toast.error(e?.message || mt("Falha ao testar"));
    }
  }

  async function runAll() {
    setLoading("all");
    await test("dapi");
    setLoading(null);
  }

  const degradedCount = health.filter((p) => p.configured && (!p.ok || p.degraded)).length;
  const dapi = health[0];
  const samples = dapi ? history[dapi.provider] ?? [] : [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[clamp(20px,3vw,26px)] font-display font-bold tracking-tight flex items-center gap-2">
            {mt("Monitoramento WhatsApp")}
            <HelpTip text={mt("Validação contínua da API de WhatsApp, capacidade de conexões e métricas da frota.")} />
          </h1>
          <p className="text-sm text-muted-foreground">
            {mt("Verificação automática a cada 20 segundos.")}
            {checkedAt && <> {mt("· última às")} {new Date(checkedAt).toLocaleTimeString(localeCode)}</>}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setAuto((v) => !v)}>
            <Activity className={`h-4 w-4 mr-2 ${auto ? "text-emerald-600" : ""}`} />
            {auto ? mt("Tempo real: ativo") : mt("Tempo real: pausado")}
          </Button>
          <Button variant="outline" size="sm" onClick={() => void refresh()} disabled={refreshing}>
            {refreshing ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <RefreshCw className="h-4 w-4 mr-2" />}
            {mt("Atualizar")}
          </Button>
          <Button size="sm" onClick={runAll} disabled={loading !== null}>
            {loading === "all" ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <PlugZap className="h-4 w-4 mr-2" />}
            {mt("Testar credenciais")}
          </Button>
        </div>
      </div>

      {degradedCount > 0 && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-red-800 dark:text-red-300">
          <AlertTriangle className="size-4 mt-0.5 shrink-0" />
          <div className="text-[13px]">
            <strong>{mt("API instável.")}</strong> {mt("Novas conexões e envios podem falhar enquanto o status não normalizar.")}
          </div>
        </div>
      )}

      {dapi ? (
        <StatusStrip p={dapi} samples={samples} result={results.dapi} auto={auto} onSaved={() => void refresh()} />
      ) : (
        <Card className="rounded-2xl p-6 text-sm text-muted-foreground">{mt("Consultando a API…")}</Card>
      )}

      <WhatsappFleetPanel fleet={fleet} error={fleetError} onRetry={() => void refresh()} />
    </div>
  );
}

function StatusStrip({
  p, samples, result, auto, onSaved,
}: { p: ProviderHealth; samples: Sample[]; result?: ProviderTestResult; auto: boolean; onSaved: () => void }) {
  const { mt, localeCode } = useMasterT();
  const state = !p.configured ? "off" : !p.ok ? "down" : p.degraded ? "slow" : "up";
  const tone = {
    up: { dot: "bg-emerald-500", text: "text-emerald-700 dark:text-emerald-300", label: mt("Operacional"), ring: "border-emerald-200 dark:border-emerald-900/60" },
    slow: { dot: "bg-amber-500", text: "text-amber-700 dark:text-amber-300", label: mt("Instável"), ring: "border-amber-200 dark:border-amber-900/60" },
    down: { dot: "bg-red-500", text: "text-red-700 dark:text-red-300", label: mt("Fora do ar"), ring: "border-red-200 dark:border-red-900/60" },
    off: { dot: "bg-slate-300 dark:bg-slate-600", text: "text-slate-500 dark:text-slate-400", label: mt("Não configurado"), ring: "border-border" },
  }[state];

  const uptime = samples.length ? Math.round((samples.filter((s) => s.ok).length / samples.length) * 100) : null;
  const avg = samples.length ? Math.round(samples.reduce((a, s) => a + s.latencyMs, 0) / samples.length) : null;

  return (
    <Card className={`rounded-2xl p-5 border bg-card ${tone.ring} space-y-4`}>
      {/* Cabeçalho: status + credenciais */}
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className={`size-2.5 rounded-full shrink-0 ${tone.dot} ${auto ? "animate-pulse" : ""}`} />
          <span className="font-semibold text-[15px]">{mt("API de WhatsApp")}</span>
          <Badge variant="outline" className={`text-[10.5px] ${tone.text}`}>{tone.label}</Badge>
          <span className="text-[12px] text-muted-foreground truncate hidden sm:inline">— {p.message}</span>
        </div>
        <div className="flex items-center gap-2 text-[12px]">
          <PlugZap className="size-3.5 text-muted-foreground" />
          {result ? (
            <>
              {result.ok ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : <XCircle className="h-4 w-4 text-red-600" />}
              <span className="font-medium">{result.ok ? mt("Credenciais válidas") : mt("Falha nas credenciais")}</span>
              {result.status !== undefined && <Badge variant="outline" className="text-[10px]">HTTP {result.status}</Badge>}
              <Badge variant="outline" className="text-[10px]">{result.latencyMs} ms</Badge>
              <span className="text-muted-foreground hidden md:inline">Token: {result.tokenPreview || "—"}</span>
            </>
          ) : (
            <span className="text-muted-foreground">{mt("Use “Testar credenciais” para validar a chave de acesso.")}</span>
          )}
        </div>
      </div>

      {/* Linha única de métricas */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
        <Metric icon={<Clock className="size-3.5" />} value={p.latencyMs} label={mt("ms agora")} tone="text-foreground" />
        <Metric icon={<Activity className="size-3.5" />} value={uptime ?? 0} label={mt("% uptime")} tone="text-emerald-600" />
        <Metric icon={<Gauge className="size-3.5" />} value={avg ?? 0} label={mt("ms média")} tone="text-sky-600" />
        <Metric icon={<PlugZap className="size-3.5" />} value={p.instancesRemote ?? p.instancesLocal} label={mt("Sessões D-API")} tone="text-foreground" />
      </div>

      {/* Histórico + capacidade */}
      <div className="grid gap-4 lg:grid-cols-[1fr_340px] items-stretch">
        <div className="rounded-xl border bg-muted/30 px-3 py-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-[11.5px] font-medium text-muted-foreground">
              <Activity className="size-3.5" /> {mt("Latência recente (tempo real)")}
            </span>
            <span className="text-[10.5px] text-muted-foreground break-all text-right">
              {p.url || mt("URL não configurada")}{p.status !== undefined && ` · HTTP ${p.status}`}
            </span>
          </div>
          <Sparkline samples={samples} localeCode={localeCode} />
        </div>
        <CapacityBlock p={p} onSaved={onSaved} />
      </div>
    </Card>
  );
}

function CapacityBlock({ p, onSaved }: { p: ProviderHealth; onSaved: () => void }) {
  const { mt } = useMasterT();
  const save = useServerFn(setProviderCapacity);
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(String(p.capacity ?? ""));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!editing) setValue(String(p.capacity ?? ""));
  }, [p.capacity, editing]);

  const used = p.instancesRemote ?? p.instancesLocal;
  const cap = p.capacity;
  const pct = cap ? Math.min(100, Math.round((used / cap) * 100)) : null;
  const barTone = pct === null ? "bg-slate-300" : pct >= 100 ? "bg-red-500" : pct >= 80 ? "bg-amber-500" : "bg-emerald-500";

  async function commit() {
    setSaving(true);
    try {
      const n = Number(value);
      await save({ data: { capacity: { [p.provider]: Number.isFinite(n) && n > 0 ? n : 0 } } });
      toast.success(mt("Capacidade atualizada"));
      setEditing(false);
      onSaved();
    } catch (e: any) {
      toast.error(e?.message ?? mt("Falha ao salvar"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rounded-xl border bg-muted/30 px-3 py-2.5 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[11.5px] font-medium text-muted-foreground">
          <Gauge className="size-3.5" /> {mt("Conexões x capacidade")}
        </span>
        {editing ? (
          <div className="flex items-center gap-1">
            <Input
              value={value}
              onChange={(e) => setValue(e.target.value.replace(/\D/g, ""))}
              className="h-7 w-16 text-[12px]"
              placeholder="0"
            />
            <button onClick={() => void commit()} disabled={saving} className="text-emerald-600 hover:text-emerald-700" title={mt("Salvar")}>
              {saving ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
            </button>
            <button onClick={() => { setEditing(false); setValue(String(p.capacity ?? "")); }} className="text-muted-foreground hover:text-destructive" title={mt("Cancelar")}>
              <X className="size-4" />
            </button>
          </div>
        ) : (
          <button
            onClick={() => setEditing(true)}
            className="flex items-center gap-1 text-[11.5px] text-muted-foreground hover:text-foreground"
            title={mt("Definir limite contratado")}
          >
            <Pencil className="size-3" /> {mt("limite")}
          </button>
        )}
      </div>

      <div className="flex items-baseline gap-1">
        <span className="text-[18px] font-bold leading-none">{used}</span>
        <span className="text-[12px] text-muted-foreground">/ {cap ?? "—"} {mt("conexões")}</span>
        {pct !== null && <span className="ml-auto text-[11px] font-medium text-muted-foreground">{pct}%</span>}
      </div>

      <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
        <div className={`h-full rounded-full transition-all ${barTone}`} style={{ width: `${pct ?? 0}%` }} />
      </div>

      <div className="text-[10.5px] text-muted-foreground">
        {cap === undefined
          ? mt("Limite não informado pela API — defina o valor contratado.")
          : p.capacitySource === "provider"
            ? mt("Limite lido automaticamente do provedor.")
            : mt("Limite definido manualmente.")}
        {cap !== undefined && ` · ${Math.max(0, cap - used)} ${mt("disponível(is)")}`}
      </div>
    </div>
  );
}


function Metric({ icon, value, label, tone }: { icon: React.ReactNode; value: number; label: string; tone: string }) {
  return (
    <div className="rounded-lg bg-muted/50 py-2">
      <div className={`flex items-center justify-center gap-1 ${tone}`}>{icon}<span className="text-[15px] font-bold">{value}</span></div>
      <div className="text-[10px] text-muted-foreground mt-0.5">{label}</div>
    </div>
  );
}

function Sparkline({ samples, localeCode = "es-ES" }: { samples: Sample[]; localeCode?: string }) {
  const last = samples.slice(-24);
  if (!last.length) return <div className="h-8 rounded-md bg-muted/40" />;
  const max = Math.max(...last.map((s) => s.latencyMs), 300);
  return (
    <div className="flex items-end gap-[3px] h-8">
      {last.map((s, i) => (
        <div
          key={i}
          title={`${new Date(s.t).toLocaleTimeString(localeCode)} — ${s.latencyMs} ms`}
          className={`flex-1 rounded-sm ${s.ok ? "bg-emerald-400" : "bg-red-400"}`}
          style={{ height: `${Math.max(12, (s.latencyMs / max) * 100)}%` }}
        />
      ))}
    </div>
  );
}

