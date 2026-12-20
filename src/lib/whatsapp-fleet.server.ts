// Métricas agregadas da frota WhatsApp (D-API).

export type FleetInstance = {
  id: string;
  instanceName: string;
  displayName: string | null;
  numero: string | null;
  status: string;
  paused: boolean;
  companyId: string;
  companyName: string;
  lastStateAt: string | null;
  msgs24h: number;
};

export type WhatsappFleet = {
  generatedAt: string;
  total: number;
  connected: number;
  connecting: number;
  disconnected: number;
  paused: number;
  companies: number;
  capacity: number | null;
  available: number | null;
  usagePct: number | null;
  msgs24h: number;
  msgsIn24h: number;
  msgsOut24h: number;
  msgs7d: number;
  hourly: { hora: string; total: number }[];
  problems: FleetInstance[];
  topInstances: FleetInstance[];
  idle: FleetInstance[];
};

const FLEET_CACHE_TTL_MS = 15_000;
let fleetCache: { capacityKey: number | null; expiresAt: number; data: WhatsappFleet } | null = null;

async function fetchRecentWhatsappMsgs24h(supabaseAdmin: any, sinceIso: string): Promise<any[]> {
  const PAGE = 1000;
  const MAX_PAGES = 20;
  const out: any[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const from = page * PAGE;
    const to = from + PAGE - 1;
    const { data, error } = await supabaseAdmin
      .from("mensagens")
      .select("company_id, instance_id, direcao, created_at")
      .in("provider", ["dapi", "dapi_official", "oficial_meta"])
      .gte("created_at", sinceIso)
      .order("created_at", { ascending: false })
      .order("id", { ascending: true })
      .range(from, to);
    if (error || !data) break;
    out.push(...data);
    if (data.length < PAGE) break;
  }
  return out;
}

export async function collectWhatsappFleet(capacity?: number): Promise<WhatsappFleet> {
  const cap = capacity && capacity > 0 ? capacity : null;
  if (fleetCache && fleetCache.capacityKey === cap && fleetCache.expiresAt > Date.now()) {
    return fleetCache.data;
  }

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  const now = new Date();
  const dayAgo = new Date(now.getTime() - 24 * 3600 * 1000);
  const weekAgo = new Date(now.getTime() - 7 * 24 * 3600 * 1000);

  const [instRes, compRes, msgs, msgs7dRes] = await Promise.all([
    (supabaseAdmin as any)
      .from("whatsapp_instances")
      .select("id, instance_name, display_name, numero, status, paused, company_id, last_state_at")
      .in("provider", ["dapi", "dapi_official", "oficial_meta"]),
    (supabaseAdmin as any).from("company").select("id, nome"),
    fetchRecentWhatsappMsgs24h(supabaseAdmin as any, dayAgo.toISOString()),
    (supabaseAdmin as any)
      .from("mensagens")
      .select("id", { count: "exact", head: true })
      .in("provider", ["dapi", "dapi_official", "oficial_meta"])
      .gte("created_at", weekAgo.toISOString()),
  ]);

  const rows = (instRes.data ?? []) as any[];
  const compName = new Map<string, string>(
    ((compRes.data ?? []) as any[]).map((c) => [c.id, c.nome as string]),
  );

  const companyInstanceCount = new Map<string, number>();
  for (const r of rows) {
    const cid = String(r.company_id);
    companyInstanceCount.set(cid, (companyInstanceCount.get(cid) ?? 0) + 1);
  }

  const byInstance24 = new Map<string, number>();
  const byCompanyNullInst24 = new Map<string, number>();
  const hourBuckets = new Map<string, number>();
  let msgsIn = 0;
  let msgsOut = 0;
  for (const m of msgs) {
    if (m.instance_id) {
      const iid = String(m.instance_id);
      byInstance24.set(iid, (byInstance24.get(iid) ?? 0) + 1);
    } else if (m.company_id) {
      const cid = String(m.company_id);
      byCompanyNullInst24.set(cid, (byCompanyNullInst24.get(cid) ?? 0) + 1);
    }
    const d = new Date(m.created_at);
    d.setMinutes(0, 0, 0);
    const key = d.toISOString();
    hourBuckets.set(key, (hourBuckets.get(key) ?? 0) + 1);
    if (String(m.direcao) === "entrada" || String(m.direcao) === "in") msgsIn++;
    else msgsOut++;
  }

  const hourly: { hora: string; total: number }[] = [];
  for (let i = 23; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 3600 * 1000);
    d.setMinutes(0, 0, 0);
    hourly.push({
      hora: d.toLocaleTimeString("pt-BR", { hour: "2-digit", timeZone: "America/Sao_Paulo" }),
      total: hourBuckets.get(d.toISOString()) ?? 0,
    });
  }

  const map = (r: any): FleetInstance => {
    const instId = String(r.id);
    const compId = String(r.company_id);
    const singleInstFallback =
      (companyInstanceCount.get(compId) ?? 0) === 1 ? (byCompanyNullInst24.get(compId) ?? 0) : 0;
    return {
      id: instId,
      instanceName: String(r.instance_name ?? ""),
      displayName: r.display_name ?? null,
      numero: r.numero ?? null,
      status: String(r.status ?? ""),
      paused: !!r.paused,
      companyId: compId,
      companyName: compName.get(compId) ?? "—",
      lastStateAt: r.last_state_at ?? null,
      msgs24h: (byInstance24.get(instId) ?? 0) + singleInstFallback,
    };
  };

  const list = rows.map(map);
  const isConnected = (s: string) => s === "connected" || s === "open";

  const connected = list.filter((i) => isConnected(i.status) && !i.paused).length;
  const connecting = list.filter((i) => i.status === "connecting" && !i.paused).length;
  const paused = list.filter((i) => i.paused).length;
  const disconnected = list.filter((i) => !isConnected(i.status) && i.status !== "connecting" && !i.paused).length;

  const result: WhatsappFleet = {
    generatedAt: now.toISOString(),
    total: list.length,
    connected,
    connecting,
    disconnected,
    paused,
    companies: new Set(list.map((i) => i.companyId)).size,
    capacity: cap,
    available: cap ? Math.max(0, cap - list.length) : null,
    usagePct: cap ? Math.min(100, Math.round((list.length / cap) * 100)) : null,
    msgs24h: msgs.length,
    msgsIn24h: msgsIn,
    msgsOut24h: msgsOut,
    msgs7d: msgs7dRes.count ?? 0,
    hourly,
    problems: list
      .filter((i) => !isConnected(i.status) && !i.paused)
      .sort((a, b) => (b.lastStateAt ?? "").localeCompare(a.lastStateAt ?? ""))
      .slice(0, 20),
    topInstances: [...list].sort((a, b) => b.msgs24h - a.msgs24h).slice(0, 8),
    idle: list.filter((i) => isConnected(i.status) && i.msgs24h === 0).slice(0, 12),
  };

  fleetCache = { capacityKey: cap, expiresAt: Date.now() + FLEET_CACHE_TTL_MS, data: result };
  return result;
}
