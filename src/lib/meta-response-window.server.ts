/* eslint-disable @typescript-eslint/no-explicit-any */

const META_RESPONSE_WINDOW_MS = 24 * 60 * 60 * 1000;
const META_HUMAN_AGENT_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

export type MetaResponseWindow = {
  open: boolean;
  lastInboundAt: string | null;
  expiresAt: string | null;
  remainingMs: number;
  windowHours: number;
};

/**
 * Calcula la ventana oficial de respuesta a partir del último mensaje real de entrada.
 * - WhatsApp Oficial (Meta): 24 h estrictas por número (`instanceId`).
 * - Messenger / Instagram: 24 h estándar, o 7 días si se envía como agente humano (`allowHumanAgentTag`).
 */
export async function getMetaResponseWindow(admin: any, input: {
  companyId: string;
  provider: "meta_instagram" | "meta_messenger" | "dapi_official" | "oficial_meta";
  contactId: string;
  instanceId?: string | null;
  allowHumanAgentTag?: boolean;
  now?: Date;
}): Promise<MetaResponseWindow> {
  const isWaProvider = input.provider === "oficial_meta" || input.provider === "dapi_official";
  const windowMs =
    !isWaProvider && input.allowHumanAgentTag
      ? META_HUMAN_AGENT_WINDOW_MS
      : META_RESPONSE_WINDOW_MS;
  const windowHours = Math.round(windowMs / (60 * 60 * 1000));

  let contactVariants: string[] = [input.contactId];
  if (isWaProvider && !/[a-zA-Z]/.test(input.contactId)) {
    const { phoneVariants } = await import("@/lib/br-phone");
    const v = phoneVariants(input.contactId);
    if (v.length > 0) contactVariants = Array.from(new Set([input.contactId, ...v]));
  }

  let q = admin
    .from("mensagens")
    .select("created_at,provider_timestamp")
    .eq("company_id", input.companyId)
    .eq("direcao", "entrada")
    .order("created_at", { ascending: false })
    .limit(1);

  q = isWaProvider
    ? q.in("provider", ["oficial_meta", "dapi_official"])
    : q.eq("provider", input.provider);

  if (isWaProvider && input.instanceId) {
    q = q.eq("instance_id", input.instanceId);
  }

  q = contactVariants.length > 1
    ? q.in("numero", contactVariants)
    : q.eq("numero", contactVariants[0]);

  const { data, error } = await q.maybeSingle();
  if (error) throw error;

  const raw = data?.provider_timestamp ?? data?.created_at ?? null;
  const last = raw ? new Date(raw) : null;
  if (!last || Number.isNaN(last.getTime())) {
    return { open: false, lastInboundAt: null, expiresAt: null, remainingMs: 0, windowHours };
  }

  const now = input.now ?? new Date();
  const expiresAt = new Date(last.getTime() + windowMs);
  const remainingMs = Math.max(0, expiresAt.getTime() - now.getTime());
  return {
    open: remainingMs > 0,
    lastInboundAt: last.toISOString(),
    expiresAt: expiresAt.toISOString(),
    remainingMs,
    windowHours,
  };
}

function formatElapsedTime(lastInboundAt: string | null, nowMs: number): string {
  if (!lastInboundAt) return "sin mensajes entrantes en esta línea";
  const ts = Date.parse(lastInboundAt);
  if (!Number.isFinite(ts)) return "sin registro";
  const hours = Math.max(1, Math.floor((nowMs - ts) / (60 * 60 * 1000)));
  if (hours < 48) return `hace ${hours} h`;
  const days = Math.floor(hours / 24);
  return `hace ${days} días`;
}

/** Impide enviar mensajes libres fuera de la ventana oficial antes de llamar a Graph API. */
export async function assertMetaResponseWindow(admin: any, input: {
  companyId: string;
  provider: "meta_instagram" | "meta_messenger" | "dapi_official" | "oficial_meta";
  contactId: string;
  instanceId?: string | null;
  allowHumanAgentTag?: boolean;
  now?: Date;
}) {
  const result = await getMetaResponseWindow(admin, input);
  if (result.open) return result;

  const channel =
    input.provider === "meta_instagram"
      ? "Instagram"
      : input.provider === "meta_messenger"
        ? "Messenger"
        : "WhatsApp Oficial (Meta)";
  const nowMs = (input.now ?? new Date()).getTime();
  const elapsed = formatElapsedTime(result.lastInboundAt, nowMs);
  const windowLabel = result.windowHours >= 168 ? "7 días" : "24 horas";

  let advice = "";
  if (input.provider === "meta_instagram") {
    advice = "En Instagram, Meta requiere que el contacto envíe un nuevo mensaje para reabrir la conversación.";
  } else if (input.provider === "meta_messenger") {
    advice = "En Messenger, Meta requiere que el contacto envíe un nuevo mensaje para reabrir la conversación.";
  } else {
    advice = "Envía una plantilla HSM aprobada por Meta o espera un nuevo mensaje del contacto.";
  }

  throw new Error(
    `Fuera de la ventana de respuesta de ${windowLabel} de ${channel} (último mensaje recibido: ${elapsed}). ${advice}`,
  );
}
