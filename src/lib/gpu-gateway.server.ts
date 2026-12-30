// src/lib/gpu-gateway.server.ts
// Cliente, configuración y Circuit Breaker para el Gateway GPU propio de Capiconversa
// (vLLM Qwen3-VL CRM-v2.2 + faster-whisper CPU + extractor PDF 2 capas).

export const DEFAULT_GPU_MODEL = "Qwen/Qwen3-VL-4B-Thinking-FP8";
export const DEFAULT_GPU_MAX_CONCURRENCY = 10;
export const DEFAULT_GPU_TIMEOUT_MS = 120_000;

export interface ResolvedGpuGatewayConfig {
  configured: boolean;
  /** URL raíz sin barra final y sin /v1 (ej. https://gpu.capiconversa.com) */
  rootUrl: string;
  /** URL OpenAI-compatible con /v1 (ej. https://gpu.capiconversa.com/v1) */
  v1Url: string;
  apiKey: string;
  model: string;
  maxConcurrency: number;
  timeoutMs: number;
  mediaEnabled: boolean;
  overrideAgents: boolean;
}

export function normalizeGpuGatewayUrls(rawUrl?: string | null): { rootUrl: string; v1Url: string } {
  const trimmed = String(rawUrl || "").trim().replace(/\/+$/, "");
  if (!trimmed || !/^https?:\/\//i.test(trimmed)) {
    return { rootUrl: "", v1Url: "" };
  }
  const rootUrl = trimmed.replace(/\/v1$/i, "");
  return {
    rootUrl,
    v1Url: `${rootUrl}/v1`,
  };
}

export function resolveGpuGatewayConfig(gVal: Record<string, any> = {}): ResolvedGpuGatewayConfig {
  const rawUrl = gVal.gpu_gateway_url || process.env.CRM_GPU_GATEWAY_URL || "";
  const { rootUrl, v1Url } = normalizeGpuGatewayUrls(rawUrl);
  const apiKey = String(gVal.gpu_gateway_api_key || process.env.CRM_GPU_GATEWAY_API_KEY || "").trim();
  const model =
    String(gVal.gpu_gateway_model || process.env.CRM_GPU_GATEWAY_MODEL || DEFAULT_GPU_MODEL).trim() ||
    DEFAULT_GPU_MODEL;

  const rawConc = Number(gVal.gpu_max_concurrency ?? process.env.CRM_GPU_MAX_CONCURRENCY ?? DEFAULT_GPU_MAX_CONCURRENCY);
  const maxConcurrency = Number.isFinite(rawConc) ? Math.max(1, Math.min(15, Math.round(rawConc))) : DEFAULT_GPU_MAX_CONCURRENCY;

  const rawTimeout = Number(gVal.gpu_timeout_ms ?? process.env.CRM_GPU_TIMEOUT_MS ?? DEFAULT_GPU_TIMEOUT_MS);
  const timeoutMs = Number.isFinite(rawTimeout)
    ? Math.max(15_000, Math.min(300_000, Math.round(rawTimeout)))
    : DEFAULT_GPU_TIMEOUT_MS;

  return {
    configured: Boolean(rootUrl),
    rootUrl,
    v1Url,
    apiKey,
    model,
    maxConcurrency,
    timeoutMs,
    mediaEnabled: gVal.gpu_media_enabled !== false,
    overrideAgents: gVal.gpu_override_agents !== false,
  };
}

export type CircuitState = "closed" | "open" | "half_open";

export interface CircuitBreakerSnapshot {
  state: CircuitState;
  consecutiveFailures: number;
  failureThreshold: number;
  cooldownMs: number;
  openedUntil: number | null;
  retryInMs: number;
  lastError: string | null;
  lastFailureAt: number | null;
  lastSuccessAt: number | null;
  totalTrips: number;
}

export class GpuCircuitBreaker {
  private state: CircuitState = "closed";
  private consecutiveFailures = 0;
  private openedUntil = 0;
  private halfOpenProbeInFlight = false;
  private lastError: string | null = null;
  private lastFailureAt: number | null = null;
  private lastSuccessAt: number | null = null;
  private totalTrips = 0;

  constructor(
    private readonly failureThreshold = 3,
    private readonly cooldownMs = 60_000,
  ) {}

  public canAttempt(now = Date.now()): boolean {
    if (this.state === "closed") return true;
    if (this.state === "open") {
      if (now >= this.openedUntil) {
        this.state = "half_open";
        this.halfOpenProbeInFlight = true;
        return true;
      }
      return false;
    }
    // half_open: permite 1 sola sonda en vuelo para evitar tormenta de reintentos
    if (!this.halfOpenProbeInFlight) {
      this.halfOpenProbeInFlight = true;
      return true;
    }
    return false;
  }

  public recordSuccess(now = Date.now()): void {
    this.state = "closed";
    this.consecutiveFailures = 0;
    this.openedUntil = 0;
    this.halfOpenProbeInFlight = false;
    this.lastSuccessAt = now;
    this.lastError = null;
  }

  public recordFailure(reason?: string, now = Date.now()): void {
    this.consecutiveFailures += 1;
    this.lastFailureAt = now;
    this.lastError = reason ? String(reason).slice(0, 300) : "GPU Gateway failure";
    this.halfOpenProbeInFlight = false;

    if (this.state === "half_open" || this.consecutiveFailures >= this.failureThreshold) {
      this.state = "open";
      this.openedUntil = now + this.cooldownMs;
      this.totalTrips += 1;
    }
  }

  public reset(): void {
    this.state = "closed";
    this.consecutiveFailures = 0;
    this.openedUntil = 0;
    this.halfOpenProbeInFlight = false;
    this.lastError = null;
  }

  public getSnapshot(now = Date.now()): CircuitBreakerSnapshot {
    const effectiveState: CircuitState =
      this.state === "open" && now >= this.openedUntil ? "half_open" : this.state;
    const retryInMs = this.state === "open" && now < this.openedUntil ? this.openedUntil - now : 0;
    return {
      state: effectiveState,
      consecutiveFailures: this.consecutiveFailures,
      failureThreshold: this.failureThreshold,
      cooldownMs: this.cooldownMs,
      openedUntil: this.openedUntil > 0 ? this.openedUntil : null,
      retryInMs,
      lastError: this.lastError,
      lastFailureAt: this.lastFailureAt,
      lastSuccessAt: this.lastSuccessAt,
      totalTrips: this.totalTrips,
    };
  }
}

export const gpuCircuitBreaker = new GpuCircuitBreaker(3, 60_000);

export function buildGpuAuthHeaders(apiKey?: string): Record<string, string> {
  const headers: Record<string, string> = {};
  if (apiKey && apiKey.trim()) {
    headers.Authorization = `Bearer ${apiKey.trim()}`;
  }
  return headers;
}

export interface GpuHealthProbeResult {
  ok: boolean;
  status: number;
  ms: number;
  vllm_ok?: boolean;
  whisper_ok?: boolean;
  pdf_ok?: boolean;
  saturated?: boolean;
  num_requests_waiting?: number;
  kv_cache_usage_perc?: number;
  prefix_cache_hit_rate_pct?: number;
  circuit: CircuitBreakerSnapshot;
  error?: string;
}

export async function checkGpuGatewayHealth(
  rawUrl?: string | null,
  apiKey?: string | null,
): Promise<GpuHealthProbeResult> {
  const { rootUrl } = normalizeGpuGatewayUrls(rawUrl);
  const t0 = Date.now();
  if (!rootUrl) {
    return {
      ok: false,
      status: 0,
      ms: 0,
      circuit: gpuCircuitBreaker.getSnapshot(),
      error: "URL do Gateway GPU não configurada.",
    };
  }

  try {
    const res = await fetch(`${rootUrl}/health`, {
      method: "GET",
      headers: buildGpuAuthHeaders(apiKey || undefined),
      signal: AbortSignal.timeout(6_000),
    });
    const body: any = await res.json().catch(() => null);
    const ms = Date.now() - t0;
    const ok = res.ok && Boolean(body?.ok ?? body?.vllm_ok);
    if (ok) {
      gpuCircuitBreaker.recordSuccess();
    }
    return {
      ok,
      status: res.status,
      ms,
      vllm_ok: Boolean(body?.vllm_ok),
      whisper_ok: Boolean(body?.whisper_ok),
      pdf_ok: body?.pdf_ok !== undefined ? Boolean(body.pdf_ok) : undefined,
      saturated: Boolean(body?.saturated),
      num_requests_waiting: Number(body?.num_requests_waiting ?? 0),
      kv_cache_usage_perc: Number(body?.kv_cache_usage_perc ?? 0),
      prefix_cache_hit_rate_pct: Number(body?.prefix_cache_hit_rate_pct ?? 0),
      circuit: gpuCircuitBreaker.getSnapshot(),
      ...(ok ? {} : { error: body?.error || `HTTP ${res.status}` }),
    };
  } catch (err: any) {
    return {
      ok: false,
      status: 0,
      ms: Date.now() - t0,
      circuit: gpuCircuitBreaker.getSnapshot(),
      error: String(err?.message || "Falha de rede ao consultar /health").slice(0, 240),
    };
  }
}
