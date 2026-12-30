import { normalizePhone, phoneVariants } from "./br-phone";
import { stripAiMediaAnalysis } from "./utils";
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  sortInstances, getInstanceForContact,
  buildWebhookUrl, extractWhatsappMessageId,
  assertNotSendingToOwnConnectedNumber, isPermanentMetaSendError,
  resolveCompanyId,
} from "./whatsapp-helpers";

export { resolveCompanyId };

async function assertGroupOutboundAllowed(
  sbAdmin: any,
  companyId: string,
  numero: string,
  instanceId?: string | null,
) {
  if (!String(numero || "").includes("@g.us")) return;
  const [{ data: company }, { loadGroupPreferencesServer }] = await Promise.all([
    sbAdmin.from("company").select("grupos_ativos").eq("id", companyId).maybeSingle(),
    import("./group-prefs.server"),
  ]);
  if (!(company as any)?.grupos_ativos) {
    throw new Error("Grupos não estão habilitados nesta conta.");
  }
  const prefs = await loadGroupPreferencesServer(sbAdmin, companyId);
  if (prefs.groups[numero]?.readOnly) {
    throw new Error("Este grupo está configurado como solo lectura en el CRM.");
  }
  if (instanceId && prefs.disabledInstanceIds.includes(instanceId)) {
    throw new Error("Los grupos están desactivados en esta línea. Habilítalos en Conexiones.");
  }
}

async function resolveSenderDisplayName(sbAdmin: any, userId: string): Promise<string | null> {
  try {
    const { data: prof } = await (sbAdmin as any)
      .from("profiles")
      .select("nome, email")
      .eq("user_id", userId)
      .maybeSingle();
    const nome = String(prof?.nome ?? "").trim();
    if (nome) return nome;
    const email = String(prof?.email ?? "").trim();
    if (email) return email.split("@")[0];
  } catch {}
  return null;
}

// NO-REINTRODUCIR: Proveedores retirados (uazapi, lovable_whatsapp, evolution, wablast).
// Mantener bloqueados aquí; solo operar proveedores oficiales/activos (ver docs/PROHIBICIONES_AGENTES.md).
const LEGACY_WA_PROVIDERS = new Set(["evolution", "uazapi", "wablast", "lovable_whatsapp"]);
const ALLOWED_INSTANCE_PROVIDERS = new Set([
  "dapi",
  "dapi_official",
  "oficial_meta",
  "meta_instagram",
  "meta_messenger",
  "telegram",
]);

export const connectWhatsapp = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d?: { instanceName?: string | null; createNew?: boolean; displayName?: string | null; provider?: string | null; phone?: string | null }) => {
    const phone = normalizePhone(d?.phone || "");
    return {
      instanceName: (typeof d?.instanceName === "string" ? d.instanceName.trim() : "") || null,
      createNew: !!d?.createNew,
      displayName: (d?.displayName || "").toString().trim().slice(0, 60) || null,
      phone: phone.length >= 9 ? phone : null,
    };
  })
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const [{ assertPermission }, { assertCompanyCanWrite }] = await Promise.all([
      import("./permissions.server"),
      import("./billing/access.server"),
    ]);
    await assertPermission(supabase, companyId, userId, "conexao.manage");
    await assertCompanyCanWrite(companyId);

    if (data.createNew) {
      const { assertWithinLimit } = await import("./plan-limits.server");
      await assertWithinLimit(companyId, "instancias", 1, userId);
    }

    const { supabaseAdmin: sbAdminTok } = await import("@/integrations/supabase/client.server");
    const { dapiCreateSession, dapiGetQr, dapiGetPairingCode, dapiSetWebhookConfig } = await import("./dapi.server");

    const existingQuery = (sbAdminTok as any)
      .from("whatsapp_instances")
      .select("id, instance_name, status, numero, webhook_token, provider")
      .eq("company_id", companyId)
      .eq("provider", "dapi");

    const { data: dRows } = await (data.instanceName
      ? existingQuery.eq("instance_name", data.instanceName).limit(1)
      : existingQuery.order("updated_at", { ascending: false }));

    const existing = data.createNew ? null : (dRows?.[0] ?? null);

    // Control de acceso por empresa desde Master: solo empresas aprobadas (company_addon whatsapp_uazapi)
    // o que ya tienen una instancia existente pueden usar Web Bridge.
    if (!existing && process.env.VITE_SHOW_UNOFFICIAL_WA !== "true") {
      let webBridgeApproved = false;
      try {
        const { data: hasAddon } = await (sbAdminTok as any).rpc("has_active_addon", {
          _company_id: companyId,
          _tipo: "whatsapp_uazapi",
        });
        webBridgeApproved = Boolean(hasAddon);
      } catch {
        webBridgeApproved = false;
      }
      if (!webBridgeApproved) {
        throw new Error("Este canal requiere habilitación previa por el administrador.");
      }
    }

    let instanceName = existing?.instance_name || `dapi_${companyId.replace(/-/g, "").slice(0, 8)}_${crypto.randomUUID().slice(0, 4)}`;
    let webhookToken = existing?.webhook_token || crypto.randomUUID();
    let webhookUrl = buildWebhookUrl(webhookToken, "dapi");

    let qrBase64: string | null = null;
    let pairingCode: string | null = null;

    const startOrRecoverSession = async (name: string): Promise<{ qrcode: string | null; ok: boolean; needNewId?: boolean }> => {
      // 1. Intentar crear sesión directamente en D-API
      try {
        const createRes = await dapiCreateSession({
          sessionId: name,
          type: "unofficial",
          connectionMode: data.phone ? "pair" : "qr",
          webhookUrl,
          phoneNumber: data.phone || undefined,
          pairPhone: data.phone || undefined,
        });
        return { qrcode: createRes?.qrcode || null, ok: true };
      } catch (cErr: any) {
        const errMsg = String(cErr?.message || cErr?.body?.error || cErr?.body?.details || "");
        // Si D-API tiene un registro huérfano con clave única duplicada en su base de datos
        if (errMsg.includes("unique constraint") || errMsg.includes("duplicate key")) {
          return { qrcode: null, ok: false, needNewId: true };
        }

        // Si ya existe la sesión en D-API, intentar configurarle el webhook y reiniciarla
        try {
          const { dapiRestartSession } = await import("./dapi.server");
          await dapiSetWebhookConfig(name, webhookUrl).catch(() => null);
          await dapiRestartSession(name);
          return { qrcode: null, ok: true };
        } catch (rErr: any) {
          const rMsg = String(rErr?.message || "");
          console.warn("[dapi.connectWhatsapp] Falló create y restart para:", name, errMsg, rMsg);
          return { qrcode: null, ok: false, needNewId: true };
        }
      }
    };

    let sessionStatus = await startOrRecoverSession(instanceName);

    // Si la sesión no pudo crearse ni reiniciarse (o hubo conflicto de clave en D-API),
    // generamos un nuevo ID limpio y único
    if (!sessionStatus.ok && sessionStatus.needNewId) {
      const oldInstanceName = instanceName;
      instanceName = `dapi_${companyId.replace(/-/g, "").slice(0, 8)}_${crypto.randomUUID().slice(0, 6)}`;
      webhookToken = crypto.randomUUID();
      webhookUrl = buildWebhookUrl(webhookToken, "dapi");
      console.log(`[dapi.connectWhatsapp] Auto-regenerando sesión WhatsApp: ${oldInstanceName} -> ${instanceName}`);

      sessionStatus = await startOrRecoverSession(instanceName);

      // Si teníamos una fila anterior en Supabase con el nombre viejo en conflicto, actualizarla
      if (existing?.id) {
        try {
          await (sbAdminTok as any)
            .from("whatsapp_instances")
            .update({ instance_name: instanceName, webhook_token: webhookToken })
            .eq("id", existing.id);
        } catch (uErr) {
          console.warn("[dapi.updateOldRow]", uErr);
        }
      }
    }

    qrBase64 = sessionStatus.qrcode || null;

    if (data.phone) {
      const pairRes = await dapiGetPairingCode(instanceName, data.phone);
      pairingCode = pairRes.code || null;
    } else if (!qrBase64) {
      // D-API Whatsmeow tarda de 1 a 3 segundos en emitir el primer QR en frío.
      // Hacemos hasta 5 intentos breves (1s c/u) para devolver el QR listo de inmediato.
      for (let attempt = 0; attempt < 5; attempt++) {
        await new Promise((res) => setTimeout(res, 1000));
        const qrRes = await dapiGetQr(instanceName);
        if (qrRes.qrcode) {
          qrBase64 = qrRes.qrcode;
          break;
        }
      }
    }

    await (sbAdminTok as any).from("whatsapp_instances").upsert(
      {
        company_id: companyId,
        user_id: userId,
        instance_name: instanceName,
        display_name: data.displayName || "Web Bridge",
        status: "connecting",
        webhook_token: webhookToken,
        provider: "dapi",
        provider_type: "dapi",
        last_state_at: new Date().toISOString(),
      },
      { onConflict: "instance_name" },
    );

    // Configurar webhook por eventos en D-API de inmediato
    dapiSetWebhookConfig(instanceName, webhookUrl).catch(() => null);

    // Configurar ignore-settings en origen (grupos según company.grupos_ativos, status@broadcast siempre ignorado)
    try {
      const { data: compRow } = await (sbAdminTok as any)
        .from("company")
        .select("grupos_ativos")
        .eq("id", companyId)
        .maybeSingle();
      const { dapiSetIgnoreSettings } = await import("./dapi.server");
      await dapiSetIgnoreSettings(instanceName, {
        ignoreGroups: !Boolean((compRow as any)?.grupos_ativos),
        ignoreStatus: true,
      });
    } catch {
      // best-effort
    }

    return {
      instanceName,
      qrBase64,
      code: null,
      pairingCode,
      state: "connecting",
      webhookUrl,
    };
  });

type StatusCheckResult = {
  status: string;
  state: string | null;
  numero: string | null;
  qrBase64: string | null;
  code: string | null;
};
const STATUS_CACHE_TTL_MS = 15_000;
const STATUS_CACHE_MAX_ENTRIES = 1_000;
const statusCheckCache = new Map<string, { at: number; value: StatusCheckResult }>();
const statusCheckInflight = new Map<string, Promise<StatusCheckResult>>();

export const checkWhatsappStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d?: { instanceName?: string | null }) => ({ instanceName: (typeof d?.instanceName === "string" ? d.instanceName.trim() : "") || null }))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    let companyId: string;
    try {
      companyId = await resolveCompanyId(supabase, userId);
    } catch {
      return { status: "disconnected", state: null, numero: null, qrBase64: null, code: null };
    }

    // Cache curta em servidor (15s por empresa) apenas para verificações gerais em background
    // (instanceName === null). Fluxos de pareamento/QR passam instanceName explícito e ficam 100% live.
    const useCache = !data.instanceName;
    if (useCache) {
      const hit = statusCheckCache.get(companyId);
      if (hit && Date.now() - hit.at < STATUS_CACHE_TTL_MS) {
        return hit.value;
      }
      const pending = statusCheckInflight.get(companyId);
      if (pending) return pending;
    }

    const computeStatus = async (): Promise<StatusCheckResult> => {
      const { supabaseAdmin: sbAdminTok } = await import("@/integrations/supabase/client.server");
      const query = (sbAdminTok as any)
        .from("whatsapp_instances")
        .select("instance_name,status,numero,webhook_token,webhook_configured_at,last_state_at,provider")
        .eq("company_id", companyId)
        .in("provider", ["dapi", "dapi_official"]);
      const { data: rows } = await (data.instanceName
        ? query.eq("instance_name", data.instanceName).limit(1)
        : query.order("updated_at", { ascending: false }));
      const row = sortInstances(rows ?? [])[0] ?? null;
      if (!row) return { status: "disconnected", state: null, numero: null, qrBase64: null, code: null };

      const { dapiGetStatus, dapiGetQr } = await import("./dapi.server");
      const dStatus = await dapiGetStatus(row.instance_name);
      let currentQr = dStatus.qrcode || null;
      if (dStatus.status === "connecting" && !currentQr && row.provider === "dapi") {
        const qrRes = await dapiGetQr(row.instance_name);
        currentQr = qrRes.qrcode || null;
      }
      if (dStatus.status === "connected") {
        const needsWebhook = !row.webhook_configured_at;
        if (needsWebhook && row.webhook_token) {
          const { dapiSetWebhookConfig } = await import("./dapi.server");
          const webhookUrl = buildWebhookUrl(row.webhook_token, "dapi");
          await dapiSetWebhookConfig(row.instance_name, webhookUrl).catch(() => null);
        }
        if (row.status !== "connected" || (dStatus.numero && dStatus.numero !== row.numero) || needsWebhook) {
          await (sbAdminTok as any)
            .from("whatsapp_instances")
            .update({
              status: "connected",
              numero: dStatus.numero || row.numero,
              webhook_configured_at: row.webhook_configured_at || new Date().toISOString(),
              last_state_at: new Date().toISOString(),
            })
            .eq("instance_name", row.instance_name);
        }
      }
      return {
        status: dStatus.status || row.status || "disconnected",
        state: dStatus.status,
        numero: dStatus.numero || row.numero || null,
        qrBase64: dStatus.status === "connecting" ? currentQr : null,
        code: null,
      };
    };

    if (!useCache) {
      return computeStatus();
    }

    const promise = computeStatus()
      .then((res) => {
        if (res.status !== "connecting") {
          if (statusCheckCache.size >= STATUS_CACHE_MAX_ENTRIES) {
            const oldestKey = statusCheckCache.keys().next().value;
            if (oldestKey) statusCheckCache.delete(oldestKey);
          }
          statusCheckCache.set(companyId, { at: Date.now(), value: res });
        }
        return res;
      })
      .finally(() => {
        statusCheckInflight.delete(companyId);
      });

    statusCheckInflight.set(companyId, promise);
    return promise;
  });

export const listWhatsappInstances = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const { supabaseAdmin: sbAdminTok } = await import("@/integrations/supabase/client.server");

    const { data } = await (sbAdminTok as any)
      .from("whatsapp_instances")
      .select("id,instance_name,display_name,status,numero,updated_at,paused,provider,provider_type")
      .eq("company_id", companyId)
      .order("updated_at", { ascending: false });

    const allRows = (data ?? []) as any[];
    const legacyIds: string[] = [];
    const validInstances: any[] = [];

    for (const instance of allRows) {
      const prov = String(instance.provider || instance.provider_type || "").toLowerCase();
      if (LEGACY_WA_PROVIDERS.has(prov) || !ALLOWED_INSTANCE_PROVIDERS.has(prov)) {
        continue;
      }
      validInstances.push({
        ...instance,
        provider: prov,
        provider_type: prov,
      });
    }

    let webBridgeApproved = process.env.VITE_SHOW_UNOFFICIAL_WA === "true";
    if (!webBridgeApproved) {
      try {
        const { data: hasAddon } = await (sbAdminTok as any).rpc("has_active_addon", {
          _company_id: companyId,
          _tipo: "whatsapp_uazapi",
        });
        webBridgeApproved = Boolean(hasAddon);
      } catch {
        webBridgeApproved = false;
      }
    }

    return { instances: sortInstances(validInstances), webBridgeEnabled: webBridgeApproved };
  });

export const setWhatsappPaused = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { instanceName?: string | null; paused: boolean }) => ({
    instanceName: (typeof d?.instanceName === "string" ? d.instanceName.trim() : "") || null,
    paused: !!d.paused,
  }))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const [{ assertPermission }, { assertCompanyCanWrite }] = await Promise.all([
      import("./permissions.server"),
      import("./billing/access.server"),
    ]);
    await assertPermission(supabase, companyId, userId, "conexao.manage");
    await assertCompanyCanWrite(companyId);
    const q = supabase
      .from("whatsapp_instances")
      .select("instance_name")
      .eq("company_id", companyId);
    const { data: rows } = await (data.instanceName
      ? q.eq("instance_name", data.instanceName).limit(1)
      : q.order("updated_at", { ascending: false }).limit(1));
    const row = (rows ?? [])[0] ?? null;
    if (!row?.instance_name) throw new Error("Instância não encontrada");
    const { supabaseAdmin: sbAdminPaused } = await import("@/integrations/supabase/client.server");
    const { error: pausedErr } = await (sbAdminPaused as any)
      .from("whatsapp_instances")
      .update({ paused: data.paused })
      .eq("company_id", companyId)
      .eq("instance_name", row.instance_name);
    if (pausedErr) {
      console.error("[setWhatsappPaused] Error updating whatsapp_instances:", pausedErr.message);
      throw new Error("No se pudo actualizar el estado de pausa de la instancia.");
    }
    statusCheckCache.delete(companyId);
    return { ok: true, paused: data.paused, instanceName: row.instance_name };
  });

export const reconfigureWebhook = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d?: { instanceName?: string | null }) => ({ instanceName: (typeof d?.instanceName === "string" ? d.instanceName.trim() : "") || null }))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const [{ assertPermission }, { assertCompanyCanWrite }] = await Promise.all([
      import("./permissions.server"),
      import("./billing/access.server"),
    ]);
    await assertPermission(supabase, companyId, userId, "conexao.manage", "Sem permissão para reconfigurar webhooks.");
    await assertCompanyCanWrite(companyId);
    const { supabaseAdmin: sbAdminTok } = await import("@/integrations/supabase/client.server");
    let q = (sbAdminTok as any)
      .from("whatsapp_instances")
      .select("instance_name,webhook_token,provider,provider_type")
      .eq("company_id", companyId)
      .in("provider", ["dapi", "dapi_official"]);
    if (data?.instanceName) {
      q = q.eq("instance_name", data.instanceName);
    } else {
      q = q.eq("status", "connected");
    }
    const { data: row } = await q.order("updated_at", { ascending: false }).limit(1).maybeSingle();
    if (!row?.instance_name || !row?.webhook_token) {
      throw new Error("Instância D-API não encontrada.");
    }
    const webhookUrl = buildWebhookUrl(row.webhook_token, "dapi");

    const { dapiSetWebhookConfig, dapiGetStatus, dapiRestartSession, dapiCreateOfficialConnection } = await import("./dapi.server");
    if (row.provider === "dapi_official") {
      await dapiCreateOfficialConnection({ sessionId: row.instance_name, webhookUrl });
    } else {
      await dapiSetWebhookConfig(row.instance_name, webhookUrl);
    }
    if (row.provider === "dapi") {
      const st = await dapiGetStatus(row.instance_name);
      if (st.status === "disconnected") {
        await dapiRestartSession(row.instance_name).catch(() => null);
      }
    }
    await (sbAdminTok as any)
      .from("whatsapp_instances")
      .update({
        webhook_configured_at: new Date().toISOString(),
        last_state_at: new Date().toISOString(),
      } as any)
      .eq("company_id", companyId)
      .eq("instance_name", row.instance_name);
    return { ok: true };  });

export const disconnectWhatsapp = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d?: { instanceName?: string | null }) => ({ instanceName: (typeof d?.instanceName === "string" ? d.instanceName.trim() : "") || null }))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(supabase, companyId, userId, "conexao.manage");
    const { supabaseAdmin: sbAdminTok } = await import("@/integrations/supabase/client.server");
    const q = (sbAdminTok as any)
      .from("whatsapp_instances")
      .select("id,instance_name,provider,provider_type,waba_id,instance_token,coexistence_enabled")
      .eq("company_id", companyId);
    const { data: rows } = await (data.instanceName
      ? q.eq("instance_name", data.instanceName).limit(1)
      : q.order("updated_at", { ascending: false }).limit(1));
    const row = (rows ?? [])[0] ?? null;
    if (!row?.instance_name) {
      throw new Error("Instância não encontrada nesta empresa.");
    }
    const targetName = row.instance_name;
    if (targetName) {
      const prov = String(row?.provider || row?.provider_type || "dapi");
      if (prov === "oficial_meta") {
        // Desuscribir webhook WABA solo si no quedan otros números activos bajo el mismo waba_id (nunca llamar /deregister en Coexistencia).
        if (row?.waba_id && row?.instance_token) {
          try {
            const { data: siblings } = await (sbAdminTok as any)
              .from("whatsapp_instances")
              .select("id")
              .eq("company_id", companyId)
              .eq("provider", "oficial_meta")
              .eq("waba_id", row.waba_id)
              .neq("status", "disconnected")
              .neq("id", row.id)
              .limit(1);
            if (!siblings || siblings.length === 0) {
              const { metaWaUnsubscribeWaba } = await import("./meta-whatsapp.server");
              await metaWaUnsubscribeWaba(String(row.waba_id), String(row.instance_token));
            }
          } catch (e) {
            console.warn("[oficial_meta.disconnect.unsubscribe]", e);
          }
        }
        try {
          let updQ = (sbAdminTok as any)
            .from("whatsapp_instances")
            .update({ status: "disconnected", instance_token: null, last_state_at: new Date().toISOString() })
            .eq("company_id", companyId);
          updQ = row?.id ? updQ.eq("id", row.id) : updQ.eq("instance_name", targetName);
          const { error: updErr } = await updQ;
          if (updErr) console.warn("[oficial_meta.disconnect.update]", updErr.message);
        } catch (e) {
          console.warn("[oficial_meta.disconnect.update]", e);
        }
        statusCheckCache.delete(companyId);
        return {
          ok: true,
          warning: row?.coexistence_enabled
            ? "Token revocado y webhook desconectado. Para desvincular del celular, retira CapiConversa en Ajustes > Cuenta > Plataforma de WhatsApp Business."
            : "Token revocado y conexión de WhatsApp Oficial desconectada.",
        };
      }
      const { dapiDisconnectSession } = await import("./dapi.server");
      try { await dapiDisconnectSession(targetName); } catch (e) { console.warn("[dapi.disconnect]", e); }
      try {
        let updQ = (sbAdminTok as any)
          .from("whatsapp_instances")
          .update({ status: "disconnected", last_state_at: new Date().toISOString() })
          .eq("company_id", companyId);
        updQ = row?.id ? updQ.eq("id", row.id) : updQ.eq("instance_name", targetName);
        const { error: updErr } = await updQ;
        if (updErr) console.warn("[dapi.disconnect.update]", updErr.message);
      } catch (e) {
        console.warn("[dapi.disconnect.update]", e);
      }
    }
    statusCheckCache.delete(companyId);
    return { ok: true };
  });

export const deleteWhatsapp = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d?: { instanceName?: string | null }) => ({ instanceName: (typeof d?.instanceName === "string" ? d.instanceName.trim() : "") || null }))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(supabase, companyId, userId, "conexao.manage");
    const { supabaseAdmin: sbAdminTok } = await import("@/integrations/supabase/client.server");
    const q = (sbAdminTok as any)
      .from("whatsapp_instances")
      .select("id,instance_name,provider,provider_type")
      .eq("company_id", companyId);
    const { data: row } = await (data.instanceName
      ? q.eq("instance_name", data.instanceName).limit(1)
      : q.order("updated_at", { ascending: false }).limit(1))
      .maybeSingle();

    if (!row?.instance_name) {
      throw new Error("Instância não encontrada nesta empresa.");
    }
    const targetInstanceName = row.instance_name;

    if (targetInstanceName) {      const prov = String(row?.provider || row?.provider_type || "dapi");
      if (prov === "dapi" || prov === "dapi_official" || String(targetInstanceName).startsWith("dapi_")) {
        const { dapiDeleteSession } = await import("./dapi.server");
        try { await dapiDeleteSession(targetInstanceName); } catch (e) { console.warn("[dapi.delete]", e); }
      }
      if (row?.id) {
        try {
          await (sbAdminTok as any)
            .from("company_user_instance")
            .delete()
            .eq("company_id", companyId)
            .eq("instance_id", row.id);
        } catch (e) {
          console.warn("[delete.company_user_instance]", e);
        }
      }
      try {
        let delQ = (sbAdminTok as any)
          .from("whatsapp_instances")
          .delete()
          .eq("company_id", companyId);
        delQ = row?.id ? delQ.eq("id", row.id) : delQ.eq("instance_name", targetInstanceName);
        const { error: delErr } = await delQ;
        if (delErr) console.warn("[delete.whatsapp_instances]", delErr.message);
      } catch (e) {
        console.warn("[delete.whatsapp_instances]", e);
      }
    }
    statusCheckCache.delete(companyId);
    return { ok: true };
  });

export const getWhatsappProvider = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const { data: roleRow } = await (supabase as any)
      .from("user_roles").select("role").eq("user_id", userId).eq("role", "super_admin").maybeSingle();
    return {
      provider: "dapi" as const,
      canChange: !!roleRow,
    };
  });

export const setWhatsappProvider = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((_d: { provider?: string }) => ({ provider: "dapi" as const }))
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const [{ assertPermission }, { assertCompanyCanWrite }] = await Promise.all([
      import("./permissions.server"),
      import("./billing/access.server"),
    ]);
    await assertPermission(supabase, companyId, userId, "conexao.manage", "Sem permissão para alterar o provedor WhatsApp.");
    await assertCompanyCanWrite(companyId);
    await (supabase as any).from("company").update({ wa_provider: "dapi" }).eq("id", companyId);
    const { invalidateCompanyCache } = await import("./company-cache");
    try { invalidateCompanyCache?.(userId); } catch {}
    return { ok: true, provider: "dapi" as const };
  });

async function resolveReplyTargetForOutbound(
  sbAdmin: any,
  companyId: string,
  targetNumero: string,
  replyToMessageId: string | null | undefined,
  isGroup: boolean,
): Promise<{ validReplyId: string | null; whatsappMessageId: string | null; quotedText: string | null; quoted: any }> {
  const empty = { validReplyId: null, whatsappMessageId: null, quotedText: null, quoted: undefined };
  const candidateId = String(replyToMessageId || "").trim();
  if (!candidateId) return empty;
  const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!uuidRe.test(candidateId)) return empty;

  const { data: orig } = await sbAdmin
    .from("mensagens")
    .select("whatsapp_message_id,texto,direcao,numero,midia_tipo")
    .eq("id", candidateId)
    .eq("company_id", companyId)
    .maybeSingle();
  if (!orig) return empty;

  const tail8 = (v: unknown) => String(v || "").replace(/\D/g, "").slice(-8);
  const sameContact =
    orig.numero === targetNumero ||
    (orig.numero &&
      targetNumero &&
      !isGroup &&
      (normalizePhone(orig.numero) === normalizePhone(targetNumero) ||
        phoneVariants(orig.numero).some((v) => phoneVariants(targetNumero).includes(v)) ||
        (tail8(orig.numero).length === 8 && tail8(orig.numero) === tail8(targetNumero))));
  if (!sameContact) return empty;

  const sanitized = stripAiMediaAnalysis(orig.texto);
  const quotedText = sanitized || (orig.midia_tipo ? `[${orig.midia_tipo}]` : null);
  const quoted = orig.whatsapp_message_id
    ? {
        key: {
          id: orig.whatsapp_message_id,
          remoteJid: isGroup ? orig.numero : `${orig.numero}@s.whatsapp.net`,
          fromMe: orig.direcao === "saida",
        },
        message: { conversation: quotedText ?? "" },
      }
    : undefined;

  return {
    validReplyId: candidateId,
    whatsappMessageId: orig.whatsapp_message_id ?? null,
    quotedText,
    quoted,
  };
}

export const sendWhatsappText = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { numero: string; texto: string; contatoNome?: string | null; replyToMessageId?: string | null; instanceId?: string | null }) => ({
    ...d,
    numero: typeof d?.numero === "string" ? d.numero.trim() : "",
    texto: typeof d?.texto === "string" ? d.texto : "",
  }))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const [{ assertPermission }, { assertCompanyCanWrite }] = await Promise.all([
      import("./permissions.server"),
      import("./billing/access.server"),
    ]);
    await assertPermission(supabase, companyId, userId, "conversas.view", "Sem permissão para enviar mensagens no WhatsApp.");
    await assertCompanyCanWrite(companyId);
    const { supabaseAdmin: sbAdmin } = await import("@/integrations/supabase/client.server");
    let inst = await getInstanceForContact(sbAdmin, companyId, data.numero, "id,instance_name,display_name,status,paused,numero,provider,instance_token,phone_number_id,external_connection_id", userId, data.instanceId);
    {
      const { canonicalOutboundNumero } = await import("./phone-thread.server");
      const canon = await canonicalOutboundNumero(sbAdmin, companyId, data.numero, inst as any);
      if (canon && canon !== data.numero) {
        data = { ...data, numero: canon };
      }
    }
    if (!inst?.instance_name) throw new Error("Conexão não disponível para este contato");
    const isInstActive = (inst.status === "connected" || inst.status === "open") && !(inst as any).paused;
    if (!isInstActive) {
      throw new Error(`A linha ${(inst as any).display_name || inst.instance_name} está desconectada. Reconecte em Conexões ou selecione outra linha de WhatsApp.`);
    }

    assertNotSendingToOwnConnectedNumber(data.numero, inst);
    await assertGroupOutboundAllowed(sbAdmin, companyId, data.numero, inst.id);

    {
      const { assinaturaPrefixo, comAssinatura } = await import("./user-scope");
      const prefixo = await assinaturaPrefixo(supabase, userId);
      if (prefixo) data = { ...data, texto: comAssinatura(prefixo, data.texto) };
    }

    const { data: recentOutbound } = await supabase
      .from("mensagens")
      .select("id")
      .eq("company_id", companyId)
      .eq("numero", data.numero)
      .eq("direcao", "saida")
      .eq("autor", "humano")
      .gte("created_at", new Date(Date.now() - 60_000).toISOString())
      .limit(21);
    if ((recentOutbound?.length ?? 0) >= 20) {
      throw new Error("Muitas mensagens seguidas para este contato. Aguarde alguns segundos.");
    }

    // Mensagens em Capiconversa são ilimitadas (sem bloqueio de envio por cota)

    const resolvedReply = await resolveReplyTargetForOutbound(
      sbAdmin,
      companyId,
      data.numero,
      data.replyToMessageId,
      data.numero.includes("@g.us"),
    );
    const validReplyId = resolvedReply.validReplyId;
    const quotedText = resolvedReply.quotedText;
    const quoted = resolvedReply.quoted;

    // Compliance Meta: NUNCA desviar silenciosamente de WhatsApp Oficial a una instancia QR no oficial.
    // Si la ventana de 24h está cerrada, bloquear el texto libre e indicar el envío de plantilla HSM aprobada.
    if (!data.numero.includes("@g.us") && (inst.provider === "dapi_official" || inst.provider === "oficial_meta")) {
      try {
        const { getMetaResponseWindow } = await import("./meta-response-window.server");
        const win = await getMetaResponseWindow(sbAdmin, {
          companyId,
          provider: inst.provider as "dapi_official" | "oficial_meta",
          contactId: data.numero,
        });
        if (!win.open) {
          throw new Error(
            "Ventana oficial de 24 horas cerrada para este contacto. Envía una plantilla HSM aprobada para reabrir la conversación."
          );
        }
      } catch (winErr: any) {
        if (String(winErr?.message || "").includes("Ventana oficial de 24 horas")) {
          throw winErr;
        }
        console.warn("[sendWhatsappText] Verificação de janela Meta:", winErr);
        throw new Error(
          "No se pudo verificar la ventana oficial de 24 horas. Intenta nuevamente o envía una plantilla HSM aprobada.",
        );
      }
    }

    let waId: string | null = null;
    let sendError: string | null = null;
    try {
      const { waSendText } = await import("./wa-dispatch.server");
      const resp: any = await waSendText(
        {
          company_id: companyId,
          instance_name: inst.instance_name,
          instance_token: inst.instance_token,
          provider: inst.provider as any,
          status: inst.status,
          paused: false,
          phone_number_id: (inst as any).phone_number_id ?? null,
          external_connection_id: (inst as any).external_connection_id ?? null,
        },
        data.numero,
        data.texto,
        {
          replyToExternalMessageId: quoted?.key?.id ?? null,
          quoted: quoted ? { quoted } : undefined,
          quotedText,
          allowHumanAgentTag: true,
        },
      );
      waId = extractWhatsappMessageId(resp);
    } catch (e: any) {
      sendError = e?.message ?? String(e);
    }

    const sessionDead = /not reconnectable|não reconect|whatsapp disconnected|desconectad/i.test(sendError ?? "");
    if (sessionDead) {
      try {
        await (sbAdmin as any)
          .from("whatsapp_instances")
          .update({ status: "disconnected", last_state_at: new Date().toISOString() } as any)
          .eq("company_id", companyId)
          .eq("instance_name", inst.instance_name);
      } catch { /* noop */ }
    }
    const permanentFailure = isPermanentMetaSendError(inst.provider, sendError) || sessionDead;
    const senderName = await resolveSenderDisplayName(sbAdmin, userId);
    let insertedId: string | null = null;
    const isGroupText = data.numero.includes("@g.us");
    const { data: inserted, error } = await supabase.from("mensagens").insert({
      company_id: companyId, user_id: userId, remetente_nome: senderName, numero: data.numero,
      ...(isGroupText ? { grupo_jid: data.numero } : {}),
      instance_id: inst.id ?? null, provider: inst.provider,
      contato_nome: data.contatoNome ?? null,
      direcao: "saida", autor: "humano", texto: data.texto,
      whatsapp_message_id: waId,
      reply_to_id: validReplyId ?? null,
      status_envio: permanentFailure ? "falha" : sendError ? "pendente" : waId ? "enviado" : "pendente",
    } as any).select("id").single();

    if (error) {
      if ((error as any).code === "23505" || error.message?.includes("mensagens_company_id_provider_whatsapp_message_id_key") || error.message?.includes("whatsapp_message_id")) {
        // Concorrência: o webhook de entrega gravou primeiro no mesmo milissegundo
        if (waId) {
          const { data: existing } = await sbAdmin
            .from("mensagens")
            .select("id")
            .eq("company_id", companyId)
            .eq("whatsapp_message_id", waId)
            .maybeSingle();
          if (existing?.id) {
            insertedId = existing.id;
            await (sbAdmin as any)
              .from("mensagens")
              .update({
                user_id: userId,
                remetente_nome: senderName,
                autor: "humano",
                ...(validReplyId ? { reply_to_id: validReplyId } : {}),
              })
              .eq("id", existing.id);
          } else {
            throw new Error(`Conflito 23505 não recuperável: ${error.message}`);
          }
        } else {
          throw new Error(error.message);
        }
      } else {
        throw new Error(error.message);
      }
    } else {
      insertedId = inserted?.id ?? null;
    }

    if (!permanentFailure && (sendError || !waId)) {
      const { enqueueOutbound } = await import("./outbound-queue.server");
      await enqueueOutbound({
        companyId, mensagemId: insertedId, kind: "text",
        payload: {
          numero: data.numero,
          texto: data.texto,
          quoted,
          instanceId: inst.id ?? null,
          replyToExternalMessageId: resolvedReply.whatsappMessageId ?? quoted?.key?.id ?? null,
        },
        erro: sendError ?? "D-API não retornou ID da mensagem; reenfileirando.",
      });
    }

    if (isGroupText) {
      void (async () => {
        try {
          await (sbAdmin as any)
            .from("whatsapp_grupo")
            .update({ ultima_em: new Date().toISOString(), instance_id: inst.id ?? null })
            .eq("company_id", companyId)
            .eq("jid", data.numero);
        } catch { /* best-effort */ }
      })();
    } else {
      await supabase.from("contact_pause").upsert(
        { company_id: companyId, user_id: userId, numero: data.numero, pausado: true, pausado_por: "humano", pausado_em: new Date().toISOString() } as any,
        { onConflict: "company_id,numero" },
      );
      try {
        const { cancelActiveWorkflowsForConversation } = await import("./automations/conversation-control.server");
        await cancelActiveWorkflowsForConversation({
          companyId,
          externalConversationId: data.numero,
          instanceId: inst.id ?? null,
          reason: "Asesor humano respondió manualmente",
        });
      } catch {
        // best-effort
      }
    }
    let finalError = sendError;
    if (sessionDead) {
      finalError = "Seu WhatsApp foi desconectado. Vá em Conexões e leia o QR Code novamente para voltar a enviar mensagens.";
    }
    if (permanentFailure && inst.provider?.startsWith("meta") && (sendError?.includes("403") || sendError?.toLowerCase().includes("forbidden"))) {
      finalError = "Falha ao enviar: App em Modo de Desenvolvimento. No Instagram, você só pode enviar mensagens para contas configuradas como 'Testadores' no Painel da Meta até que o App seja aprovado e receba Acesso Avançado.";
    }

    void (async () => {
      try {
        await (sbAdmin as any)
          .from("crm_cards")
          .update({ ultima_em: new Date().toISOString(), updated_at: new Date().toISOString() })
          .eq("company_id", companyId)
          .eq("numero", data.numero);
        const { checkAndAnalyzeLeadCooldown } = await import("./crm-lead-analyzer.server");
        await checkAndAnalyzeLeadCooldown(companyId, data.numero);
      } catch { /* best-effort */ }
    })();

    return { ok: !sendError, queued: !!sendError && !permanentFailure, error: finalError };
  });

export const sendWhatsappLocation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (d: {
      numero: string;
      latitude: number;
      longitude: number;
      name?: string | null;
      address?: string | null;
      contatoNome?: string | null;
      replyToMessageId?: string | null;
      instanceId?: string | null;
    }) => ({
      ...d,
      numero: typeof d?.numero === "string" ? d.numero.trim() : "",
      name: typeof d?.name === "string" ? d.name : null,
      address: typeof d?.address === "string" ? d.address : null,
    }),
  )
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const lat = Number(data.latitude);
    const lng = Number(data.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      throw new Error("Coordenadas inválidas. Verifica la latitud y longitud.");
    }

    const companyId = await resolveCompanyId(supabase, userId);
    const [{ assertPermission }, { assertCompanyCanWrite }] = await Promise.all([
      import("./permissions.server"),
      import("./billing/access.server"),
    ]);
    await assertPermission(supabase, companyId, userId, "conversas.view", "Sem permissão para enviar localização no WhatsApp.");
    await assertCompanyCanWrite(companyId);
    const { supabaseAdmin: sbAdmin } = await import("@/integrations/supabase/client.server");
    const isGroup = String(data.numero || "").includes("@g.us");

    let inst = await getInstanceForContact(
      sbAdmin,
      companyId,
      data.numero,
      "id,instance_name,display_name,status,paused,numero,provider,instance_token,phone_number_id,external_connection_id",
      userId,
      data.instanceId,
    );
    if (!isGroup) {
      const { canonicalOutboundNumero } = await import("./phone-thread.server");
      const canon = await canonicalOutboundNumero(sbAdmin, companyId, data.numero, inst as any);
      if (canon && canon !== data.numero) {
        data = { ...data, numero: canon };
      }
    }
    if (!inst?.instance_name) throw new Error("Conexão não disponível para este contato");
    const isInstActive = (inst.status === "connected" || inst.status === "open") && !(inst as any).paused;
    if (!isInstActive) {
      throw new Error(`A linha ${(inst as any).display_name || inst.instance_name} está desconectada. Reconecte em Conexões ou selecione outra linha de WhatsApp.`);
    }
    assertNotSendingToOwnConnectedNumber(data.numero, inst);
    await assertGroupOutboundAllowed(sbAdmin, companyId, data.numero, inst.id);

    const resolvedReply = await resolveReplyTargetForOutbound(
      sbAdmin,
      companyId,
      data.numero,
      data.replyToMessageId,
      isGroup,
    );
    const validReplyId = resolvedReply.validReplyId;
    const replyExternalId = resolvedReply.whatsappMessageId;

    // Sin fallback silencioso a QR no oficial: si la ventana de 24h está cerrada en canal oficial, bloquear e indicar plantilla HSM.
    if (!isGroup && (inst.provider === "dapi_official" || inst.provider === "oficial_meta")) {
      try {
        const { getMetaResponseWindow } = await import("./meta-response-window.server");
        const win = await getMetaResponseWindow(sbAdmin, {
          companyId,
          provider: inst.provider as "dapi_official" | "oficial_meta",
          contactId: data.numero,
        });
        if (!win.open) {
          throw new Error(
            "Ventana oficial de 24 horas cerrada para este contacto. Envía una plantilla HSM aprobada antes de enviar ubicaciones.",
          );
        }
      } catch (winErr: any) {
        if (String(winErr?.message || "").includes("Ventana oficial de 24 horas")) {
          throw winErr;
        }
        console.warn("[sendWhatsappLocation] Verificación de ventana Meta:", winErr);
        throw new Error(
          "No se pudo verificar la ventana oficial de 24 horas. Intenta nuevamente o envía una plantilla HSM aprobada.",
        );
      }
    }

    const { formatLocationMessageText } = await import("./location-format");
    const locationTexto = formatLocationMessageText({
      latitude: lat,
      longitude: lng,
      name: data.name ?? null,
      address: data.address ?? null,
    });

    let waId: string | null = null;
    let sendError: string | null = null;
    try {
      const { waSendLocation } = await import("./wa-dispatch.server");
      const resp: any = await waSendLocation(
        {
          company_id: companyId,
          instance_name: inst.instance_name,
          instance_token: inst.instance_token,
          provider: inst.provider as any,
          status: inst.status,
          paused: false,
          phone_number_id: (inst as any).phone_number_id ?? null,
          external_connection_id: (inst as any).external_connection_id ?? null,
        },
        data.numero,
        {
          latitude: lat,
          longitude: lng,
          name: data.name ?? null,
          address: data.address ?? null,
          replyToExternalMessageId: replyExternalId,
          allowHumanAgentTag: true,
        },
      );
      waId = extractWhatsappMessageId(resp);
    } catch (e: any) {
      sendError = e?.message ?? String(e);
    }

    const sessionDead = /not reconnectable|não reconect|whatsapp disconnected|desconectad/i.test(sendError ?? "");
    if (sessionDead) {
      try {
        await (sbAdmin as any)
          .from("whatsapp_instances")
          .update({ status: "disconnected", last_state_at: new Date().toISOString() } as any)
          .eq("company_id", companyId)
          .eq("instance_name", inst.instance_name);
      } catch { /* noop */ }
    }
    const permanentFailure = isPermanentMetaSendError(inst.provider, sendError) || sessionDead;
    const senderName = await resolveSenderDisplayName(sbAdmin, userId);

    const { data: inserted, error } = await supabase.from("mensagens").insert({
      company_id: companyId,
      user_id: userId,
      remetente_nome: senderName,
      numero: data.numero,
      ...(isGroup ? { grupo_jid: data.numero } : {}),
      instance_id: inst.id ?? null,
      provider: inst.provider,
      contato_nome: data.contatoNome ?? null,
      direcao: "saida",
      autor: "humano",
      texto: locationTexto,
      whatsapp_message_id: waId,
      reply_to_id: validReplyId ?? null,
      status_envio: permanentFailure ? "falha" : sendError ? "pendente" : waId ? "enviado" : "pendente",
    } as any).select("id").single();

    if (error) {
      if ((error as any).code === "23505" || error.message?.includes("whatsapp_message_id")) {
        if (waId) {
          const { data: existing } = await sbAdmin
            .from("mensagens")
            .select("id")
            .eq("company_id", companyId)
            .eq("whatsapp_message_id", waId)
            .maybeSingle();
          if (existing?.id) {
            await (sbAdmin as any)
              .from("mensagens")
              .update({
                user_id: userId,
                remetente_nome: senderName,
                autor: "humano",
                ...(validReplyId ? { reply_to_id: validReplyId } : {}),
              })
              .eq("id", existing.id);
          }
        }
      } else {
        throw new Error(error.message);
      }
    }

    if (isGroup) {
      void (async () => {
        try {
          await (sbAdmin as any)
            .from("whatsapp_grupo")
            .update({ ultima_em: new Date().toISOString(), instance_id: inst.id })
            .eq("company_id", companyId)
            .eq("jid", data.numero);
        } catch { /* best-effort */ }
      })();
    } else {
      await supabase.from("contact_pause").upsert(
        { company_id: companyId, user_id: userId, numero: data.numero, pausado: true, pausado_por: "humano", pausado_em: new Date().toISOString() } as any,
        { onConflict: "company_id,numero" },
      );
      void (async () => {
        try {
          await (sbAdmin as any)
            .from("crm_cards")
            .update({ ultima_em: new Date().toISOString(), updated_at: new Date().toISOString() })
            .eq("company_id", companyId)
            .eq("numero", data.numero);
        } catch { /* best-effort */ }
      })();
    }

    if (sendError) {
      throw new Error(
        sessionDead
          ? "Seu WhatsApp foi desconectado. Vá em Conexões e leia o QR Code novamente para voltar a enviar mensagens."
          : sendError,
      );
    }

    return { ok: true, id: inserted?.id ?? null, waId };
  });

export const setContactIaActive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { numero: string; ativa: boolean }) => d)
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const [{ assertPermission }, { assertCompanyCanWrite }] = await Promise.all([
      import("./permissions.server"),
      import("./billing/access.server"),
    ]);
    await assertPermission(supabase, companyId, userId, "conversas.view", "Sem permissão para alterar a IA nesta conversa.");
    await assertCompanyCanWrite(companyId);
    const { error } = await supabase.from("contact_pause").upsert(
      { company_id: companyId, user_id: userId, numero: data.numero, pausado: !data.ativa, pausado_por: data.ativa ? "sistema" : "humano", pausado_em: new Date().toISOString() } as any,
      { onConflict: "company_id,numero" },
    );
    if (error) {
      console.error("[setContactIaActive] Error upserting contact_pause:", error.message);
      throw new Error("No se pudo actualizar el estado de la IA para este contacto.");
    }
    try {
      const {
        releaseHumanControlForContact,
        cancelActiveWorkflowsForConversation,
      } = await import("./automations/conversation-control.server");
      if (data.ativa) {
        await releaseHumanControlForContact({
          companyId,
          externalConversationId: data.numero,
        });
      } else {
        await cancelActiveWorkflowsForConversation({
          companyId,
          externalConversationId: data.numero,
          reason: "Asesor pausó la IA manualmente",
        });
      }
    } catch (syncErr: any) {
      console.warn("[setContactIaActive] Aviso sincronizando control de automatizaciones:", syncErr?.message || syncErr);
    }
    return { ok: true };
  });

export const sendWhatsappMedia = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: {
    numero: string; contatoNome?: string | null;
    mediatype: "image" | "video" | "document";
    media: string; mimetype: string; fileName?: string; caption?: string;
    midiaUrl?: string | null; storageKey?: string | null;
    instanceId?: string | null;
    replyToMessageId?: string | null;
  }) => ({
    ...d,
    numero: typeof d?.numero === "string" ? d.numero.trim() : "",
    media: typeof d?.media === "string" ? d.media : "",
    mimetype: typeof d?.mimetype === "string" ? d.mimetype : "",
    caption: typeof d?.caption === "string" ? d.caption : undefined,
    fileName: typeof d?.fileName === "string" ? d.fileName : undefined,
  }))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const [{ assertPermission }, { assertCompanyCanWrite }] = await Promise.all([
      import("./permissions.server"),
      import("./billing/access.server"),
    ]);
    await assertPermission(supabase, companyId, userId, "conversas.view", "Sem permissão para enviar mídia no WhatsApp.");
    await assertCompanyCanWrite(companyId);
    const { supabaseAdmin: sbAdmin } = await import("@/integrations/supabase/client.server");
    let inst = await getInstanceForContact(sbAdmin, companyId, data.numero, "id,instance_name,display_name,status,paused,numero,provider,instance_token,phone_number_id,external_connection_id", userId, (data as any).instanceId);
    {
      const { canonicalOutboundNumero } = await import("./phone-thread.server");
      const canon = await canonicalOutboundNumero(sbAdmin, companyId, data.numero, inst as any);
      if (canon && canon !== data.numero) {
        data = { ...data, numero: canon };
      }
    }
    if (!inst?.instance_name) throw new Error("Conexão não disponível para este contato");
    const isInstActive = (inst.status === "connected" || inst.status === "open") && !(inst as any).paused;
    if (!isInstActive) {
      throw new Error(`A linha ${(inst as any).display_name || inst.instance_name} está desconectada. Reconecte em Conexões ou selecione outra linha de WhatsApp.`);
    }

    assertNotSendingToOwnConnectedNumber(data.numero, inst);
    await assertGroupOutboundAllowed(sbAdmin, companyId, data.numero, inst.id);

    const isGroupMedia = data.numero.includes("@g.us");
    if (!isGroupMedia && (inst.provider === "dapi_official" || inst.provider === "oficial_meta")) {
      try {
        const { getMetaResponseWindow } = await import("./meta-response-window.server");
        const win = await getMetaResponseWindow(sbAdmin, {
          companyId,
          provider: inst.provider as "dapi_official" | "oficial_meta",
          contactId: data.numero,
        });
        if (!win.open) {
          throw new Error(
            "Ventana oficial de 24 horas cerrada para este contacto. Envía una plantilla HSM aprobada antes de enviar archivos."
          );
        }
      } catch (winErr: any) {
        if (String(winErr?.message || "").includes("Ventana oficial de 24 horas")) {
          throw winErr;
        }
        console.warn("[sendWhatsappMedia] Verificação de janela Meta:", winErr);
        throw new Error(
          "No se pudo verificar la ventana oficial de 24 horas. Intenta nuevamente o envía una plantilla HSM aprobada.",
        );
      }
    }

    const resolvedReplyMedia = data.replyToMessageId
      ? await resolveReplyTargetForOutbound(sbAdmin, companyId, data.numero, data.replyToMessageId, isGroupMedia)
      : { validReplyId: null, whatsappMessageId: null, quotedText: null, quoted: null };

    if (data.caption) {
      const { assinaturaPrefixo, comAssinatura } = await import("./user-scope");
      const prefixo = await assinaturaPrefixo(supabase, userId);
      if (prefixo) data = { ...data, caption: comAssinatura(prefixo, data.caption) };
    }

    let waId: string | null = null;
    let sendError: string | null = null;
    try {
      const { waSendMedia } = await import("./wa-dispatch.server");
      const resp: any = await waSendMedia(
        {
          company_id: companyId,
          instance_name: inst.instance_name,
          instance_token: inst.instance_token,
          provider: inst.provider as any,
          status: inst.status,
          paused: false,
          phone_number_id: (inst as any).phone_number_id ?? null,
          external_connection_id: (inst as any).external_connection_id ?? null,
        } as any,
        data.numero,
        {
          type: data.mediatype,
          url: data.media,
          mime: data.mimetype,
          fileName: data.fileName,
          caption: data.caption,
        },
        {
          allowHumanAgentTag: true,
          ...(resolvedReplyMedia.whatsappMessageId ? { replyToExternalMessageId: resolvedReplyMedia.whatsappMessageId } : {}),
        },
      );
      waId = extractWhatsappMessageId(resp);
    } catch (e: any) {
      sendError = e?.message ?? String(e);
    }

    const sessionDead = /not reconnectable|não reconect|whatsapp disconnected|desconectad/i.test(sendError ?? "");
    if (sessionDead) {
      try {
        await (sbAdmin as any)
          .from("whatsapp_instances")
          .update({ status: "disconnected", last_state_at: new Date().toISOString() } as any)
          .eq("company_id", companyId)
          .eq("instance_name", inst.instance_name);
      } catch { /* noop */ }
    }
    const permanentFailure = isPermanentMetaSendError(inst.provider, sendError) || sessionDead;
    const senderName = await resolveSenderDisplayName(sbAdmin, userId);
    let insertedId: string | null = null;
    const { data: inserted, error } = await supabase.from("mensagens").insert({
      company_id: companyId, user_id: userId, remetente_nome: senderName, numero: data.numero,
      ...(isGroupMedia ? { grupo_jid: data.numero } : {}),
      instance_id: inst.id ?? null, provider: inst.provider,
      contato_nome: data.contatoNome ?? null,
      direcao: "saida", autor: "humano",
      texto: data.caption ?? (data.mediatype === "image" ? "📷 Foto" : data.mediatype === "video" ? "🎥 Vídeo" : `📎 ${data.fileName ?? "Documento"}`),
      whatsapp_message_id: waId,
      reply_to_id: resolvedReplyMedia.validReplyId ?? null,
      midia_url: data.storageKey ? null : data.midiaUrl ?? null, midia_tipo: data.mediatype, midia_mime: data.mimetype, midia_nome: data.fileName ?? null,
      status_envio: permanentFailure ? "falha" : sendError ? "pendente" : waId ? "enviado" : "pendente",
    } as any).select("id").single();

    if (error) {
      if ((error as any).code === "23505" || error.message?.includes("mensagens_company_id_provider_whatsapp_message_id_key") || error.message?.includes("whatsapp_message_id")) {
        if (waId) {
          const { data: existing } = await sbAdmin
            .from("mensagens")
            .select("id")
            .eq("company_id", companyId)
            .eq("whatsapp_message_id", waId)
            .maybeSingle();
          if (existing?.id) {
            insertedId = existing.id;
            const cleanText =
              data.caption ??
              (data.mediatype === "image"
                ? "📷 Foto"
                : data.mediatype === "video"
                ? "🎥 Vídeo"
                : `📎 ${data.fileName ?? "Documento"}`);
            await (sbAdmin as any)
              .from("mensagens")
              .update({
                user_id: userId,
                remetente_nome: senderName,
                autor: "humano",
                texto: cleanText,
                midia_tipo: data.mediatype,
                midia_mime: data.mimetype,
                midia_nome: data.fileName ?? null,
              } as any)
              .eq("id", existing.id);
          } else {
            throw new Error(`Conflito 23505 não recuperável: ${error.message}`);
          }
        } else {
          throw new Error(error.message);
        }
      } else {
        throw new Error(error.message);
      }
    } else {
      insertedId = inserted?.id ?? null;
    }

    const directMediaUrl = (!data.storageKey && (data.media || data.midiaUrl)) ? (data.media || data.midiaUrl) : null;

    if (insertedId) {
      const { createHash } = await import("node:crypto");
      const keySeed = data.storageKey || directMediaUrl || insertedId;
      const attachmentKey = createHash("sha256").update(keySeed).digest("hex");
      try {
        await (sbAdmin as any).from("message_attachments").upsert({
          company_id: companyId,
          mensagem_id: insertedId,
          attachment_key: attachmentKey,
          kind: data.mediatype,
          storage_key: data.storageKey ?? null,
          storage_url: directMediaUrl,
          provider_url: directMediaUrl,
          mime_type: data.mimetype,
          file_name: data.fileName ?? null,
        }, { onConflict: "mensagem_id,attachment_key" });
      } catch (attachmentErr: any) {
        console.warn("[sendWhatsappMedia] Erro ao registrar anexo em message_attachments:", attachmentErr?.message);
      }
    }

    if (insertedId) {
      try {
        if (data.storageKey) {
          // Arquivos no Cloudflare R2 privado requerem URL autenticada/proxy
          const { generateMediaToken } = await import("@/routes/api/public/chat-media");
          const { sig, exp } = generateMediaToken(insertedId, companyId);
          const proxiedUrl = `/api/public/chat-media?id=${insertedId}&cid=${companyId}&sig=${sig}&exp=${exp}`;
          await (sbAdmin as any)
            .from("mensagens")
            .update({ midia_url: proxiedUrl })
            .eq("id", insertedId);
        } else if (directMediaUrl) {
          // Garante que a URL direta pública (ex: Supabase Storage do catálogo) permaneça no registro
          await (sbAdmin as any)
            .from("mensagens")
            .update({ midia_url: directMediaUrl })
            .eq("id", insertedId);
        }
      } catch (err) {
        console.warn("[sendWhatsappMedia] Error generating media URL for message:", err);
      }
    }

    if (!permanentFailure && (sendError || !waId)) {
      const { enqueueOutbound } = await import("./outbound-queue.server");
      await enqueueOutbound({
        companyId, mensagemId: insertedId, kind: "media",
        payload: {
          numero: data.numero, mediatype: data.mediatype, media: data.media,
          mimetype: data.mimetype, fileName: data.fileName, caption: data.caption,
          storageKey: data.storageKey ?? null,
          instanceId: inst.id ?? null,
          replyToExternalMessageId: resolvedReplyMedia.whatsappMessageId ?? null,
        },
        erro: sendError ?? "D-API não retornou ID da mensagem; reenfileirando.",
      });
    }

    if (data.numero.includes("@g.us")) {
      void (async () => {
        try {
          await (sbAdmin as any)
            .from("whatsapp_grupo")
            .update({ ultima_em: new Date().toISOString(), instance_id: inst.id ?? null })
            .eq("company_id", companyId)
            .eq("jid", data.numero);
        } catch { /* best-effort */ }
      })();
    } else {
      await supabase.from("contact_pause").upsert(
        { company_id: companyId, user_id: userId, numero: data.numero, pausado: true, pausado_por: "humano", pausado_em: new Date().toISOString() } as any,
        { onConflict: "company_id,numero" },
      );

      void (async () => {
        try {
          await (sbAdmin as any)
            .from("crm_cards")
            .update({ ultima_em: new Date().toISOString(), updated_at: new Date().toISOString() })
            .eq("company_id", companyId)
            .eq("numero", data.numero);
          const { checkAndAnalyzeLeadCooldown } = await import("./crm-lead-analyzer.server");
          await checkAndAnalyzeLeadCooldown(companyId, data.numero);
        } catch { /* best-effort */ }
      })();
    }

    const finalError = sessionDead
      ? "Seu WhatsApp foi desconectado. Vá em Conexões e leia o QR Code novamente para voltar a enviar mensagens."
      : sendError;
    return { ok: !sendError, queued: !!sendError && !permanentFailure, error: finalError };
  });

export const sendWhatsappAudio = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { numero: string; contatoNome?: string | null; audio: string; midiaUrl?: string | null; storageKey?: string | null; mimetype?: string | null; instanceId?: string | null; replyToMessageId?: string | null }) => ({
    ...d,
    numero: typeof d?.numero === "string" ? d.numero.trim() : "",
    audio: typeof d?.audio === "string" ? d.audio : "",
    mimetype: typeof d?.mimetype === "string" ? d.mimetype : null,
  }))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const [{ assertPermission }, { assertCompanyCanWrite }] = await Promise.all([
      import("./permissions.server"),
      import("./billing/access.server"),
    ]);
    await assertPermission(supabase, companyId, userId, "conversas.view", "Sem permissão para enviar áudio no WhatsApp.");
    await assertCompanyCanWrite(companyId);
    const { supabaseAdmin: sbAdmin } = await import("@/integrations/supabase/client.server");
    let inst = await getInstanceForContact(sbAdmin, companyId, data.numero, "id,instance_name,display_name,status,paused,numero,provider,instance_token,phone_number_id,external_connection_id", userId, (data as any).instanceId);
    {
      const { canonicalOutboundNumero } = await import("./phone-thread.server");
      const canon = await canonicalOutboundNumero(sbAdmin, companyId, data.numero, inst as any);
      if (canon && canon !== data.numero) {
        data = { ...data, numero: canon };
      }
    }
    if (!inst?.instance_name) throw new Error("Conexão não disponível para este contato");
    const isInstActive = (inst.status === "connected" || inst.status === "open") && !(inst as any).paused;
    if (!isInstActive) {
      throw new Error(`A linha ${(inst as any).display_name || inst.instance_name} está desconectada. Reconecte em Conexões ou selecione outra linha de WhatsApp.`);
    }

    assertNotSendingToOwnConnectedNumber(data.numero, inst);
    await assertGroupOutboundAllowed(sbAdmin, companyId, data.numero, inst.id);

    // Sin fallback silencioso a QR no oficial: si la ventana de 24h está cerrada en canal oficial, bloquear e indicar plantilla HSM.
    const isGroupAudio = data.numero.includes("@g.us");
    if (!isGroupAudio && (inst.provider === "dapi_official" || inst.provider === "oficial_meta")) {
      try {
        const { getMetaResponseWindow } = await import("./meta-response-window.server");
        const win = await getMetaResponseWindow(sbAdmin, {
          companyId,
          provider: inst.provider as "dapi_official" | "oficial_meta",
          contactId: data.numero,
        });
        if (!win.open) {
          throw new Error(
            "Ventana oficial de 24 horas cerrada para este contacto. Envía una plantilla HSM aprobada antes de enviar audios.",
          );
        }
      } catch (winErr: any) {
        if (String(winErr?.message || "").includes("Ventana oficial de 24 horas")) {
          throw winErr;
        }
        console.warn("[sendWhatsappAudio] Verificación de ventana Meta:", winErr);
        throw new Error(
          "No se pudo verificar la ventana oficial de 24 horas. Intenta nuevamente o envía una plantilla HSM aprobada.",
        );
      }
    }

    const resolvedReplyAudio = data.replyToMessageId
      ? await resolveReplyTargetForOutbound(sbAdmin, companyId, data.numero, data.replyToMessageId, isGroupAudio)
      : { validReplyId: null, whatsappMessageId: null, quotedText: null, quoted: null };

    let waId: string | null = null;
    let sendError: string | null = null;
    let finalAudio = data.audio;
    let finalMime = data.mimetype || "audio/ogg";
    const isAlreadyOgg =
      finalAudio.includes("audio/ogg") ||
      finalAudio.endsWith(".ogg") ||
      finalAudio.includes(".ogg?");

    // Guard SSRF fail-closed: ninguna URL del cliente llega al proveedor.
    // Se valida (HTTPS + host público + DNS), se descarga con tope en streaming
    // revalidando cada redirect, y se entrega como data: URI.
    // assertSafeWebhookUrlWithDns LANZA si no es segura y devuelve URL
    // (http-security.server.ts:71-74); no existe propiedad .ok.
    const MAX_AUDIO_BYTES = 15 * 1024 * 1024;
    if (finalAudio.startsWith("data:")) {
      const rawB64 = finalAudio.split(",")[1] ?? "";
      if (Math.floor((rawB64.length * 3) / 4) > MAX_AUDIO_BYTES) {
        throw new Error("Áudio excede o tamanho máximo permitido (15 MB).");
      }
    } else if (/^https?:\/\//i.test(finalAudio)) {
      const { assertSafeWebhookUrlWithDns } = await import("@/lib/automations/http-security.server");
      let currentUrl = (await assertSafeWebhookUrlWithDns(finalAudio)).toString();
      let audioBuf: Buffer | null = null;
      let audioMime = (finalMime || "audio/ogg").split(";")[0].trim();
      for (let hop = 0; hop <= 3 && !audioBuf; hop++) {
        const fetchRes = await fetch(currentUrl, { redirect: "manual", signal: AbortSignal.timeout(15_000) });
        if (fetchRes.status >= 300 && fetchRes.status < 400) {
          const loc = fetchRes.headers.get("location");
          if (!loc || hop === 3) throw new Error("URL de áudio bloqueada por política de segurança.");
          currentUrl = (await assertSafeWebhookUrlWithDns(new URL(loc, currentUrl).toString())).toString();
          continue;
        }
        if (!fetchRes.ok || !fetchRes.body) throw new Error("Não foi possível baixar o áudio.");
        const ct = (fetchRes.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
        if (/^audio\/[a-z0-9.+-]+$/.test(ct)) audioMime = ct;
        const reader = fetchRes.body.getReader();
        const chunks: Buffer[] = [];
        let total = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          total += value.byteLength;
          if (total > MAX_AUDIO_BYTES) {
            await reader.cancel().catch(() => null);
            throw new Error("Áudio excede o tamanho máximo permitido (15 MB).");
          }
          chunks.push(Buffer.from(value));
        }
        audioBuf = Buffer.concat(chunks);
      }
      if (!audioBuf || audioBuf.byteLength === 0) throw new Error("Não foi possível baixar o áudio.");
      finalAudio = `data:${audioMime};base64,${audioBuf.toString("base64")}`;
      finalMime = audioMime;
    } else {
      throw new Error("Formato de áudio não suportado.");
    }

    // Si el audio proviene de grabación WebM en navegador (Chrome/Edge), intentamos remuxear a OGG Opus nativo
    // para que WhatsApp lo trate como nota de voz PTT impecable sin errores de reproducción en móviles.
    if (!isAlreadyOgg && (finalMime.includes("webm") || finalAudio.includes(".webm") || finalAudio.includes("audio/webm"))) {
      try {
        const { remuxWebmToOggOpus } = await import("./audio-remux.server");
        let inBuf: Buffer | null = null;
        if (finalAudio.startsWith("data:")) {
          const raw = finalAudio.split(",")[1];
          if (raw) inBuf = Buffer.from(raw, "base64");
        }        if (inBuf && inBuf.length > 0) {
          const oggBuf = await remuxWebmToOggOpus(inBuf);
          if (oggBuf && oggBuf.length > 0) {
            finalAudio = `data:audio/ogg;codecs=opus;base64,${oggBuf.toString("base64")}`;
            finalMime = "audio/ogg; codecs=opus";
          }
        }
      } catch (remuxErr: any) {
        console.warn("[sendWhatsappAudio] Remux warning:", remuxErr?.message);
      }
    }

    try {
      const { waSendAudio } = await import("./wa-dispatch.server");
      const waInst = {
        company_id: companyId,
        instance_name: inst.instance_name,
        instance_token: inst.instance_token,
        provider: inst.provider as any,
        status: inst.status,
        paused: false,
        phone_number_id: (inst as any).phone_number_id ?? null,
        external_connection_id: (inst as any).external_connection_id ?? null,
      } as any;
      const resp: any = await waSendAudio(waInst, data.numero, finalAudio, {
        allowHumanAgentTag: true,
        ...(resolvedReplyAudio.whatsappMessageId ? { replyToExternalMessageId: resolvedReplyAudio.whatsappMessageId } : {}),
      });
      waId = extractWhatsappMessageId(resp);
    } catch (e: any) {
      sendError = e?.message ?? String(e);
    }

    const sessionDead = /not reconnectable|não reconect|whatsapp disconnected|desconectad/i.test(sendError ?? "");
    if (sessionDead) {
      try {
        await (sbAdmin as any)
          .from("whatsapp_instances")
          .update({ status: "disconnected", last_state_at: new Date().toISOString() } as any)
          .eq("company_id", companyId)
          .eq("instance_name", inst.instance_name);
      } catch { /* noop */ }
    }
    const permanentFailure = isPermanentMetaSendError(inst.provider, sendError) || sessionDead;
    const senderName = await resolveSenderDisplayName(sbAdmin, userId);
    let insertedId: string | null = null;
    const { data: inserted, error } = await supabase.from("mensagens").insert({
      company_id: companyId, user_id: userId, remetente_nome: senderName, numero: data.numero,
      ...(isGroupAudio ? { grupo_jid: data.numero } : {}),
      instance_id: inst.id ?? null, provider: inst.provider,
      contato_nome: data.contatoNome ?? null,
      direcao: "saida", autor: "humano",
      texto: "🎤 Áudio",
      whatsapp_message_id: waId,
      reply_to_id: resolvedReplyAudio.validReplyId ?? null,
      midia_url: data.storageKey ? null : data.midiaUrl ?? null, midia_tipo: "audio", midia_mime: finalMime, midia_nome: null,
      status_envio: permanentFailure ? "falha" : sendError ? "pendente" : waId ? "enviado" : "pendente",
    } as any).select("id").single();

    if (error) {
      if ((error as any).code === "23505" || error.message?.includes("mensagens_company_id_provider_whatsapp_message_id_key") || error.message?.includes("whatsapp_message_id")) {
        if (waId) {
          const { data: existing } = await sbAdmin
            .from("mensagens")
            .select("id")
            .eq("company_id", companyId)
            .eq("whatsapp_message_id", waId)
            .maybeSingle();
          if (existing?.id) {
            insertedId = existing.id;
            await (sbAdmin as any)
              .from("mensagens")
              .update({
                user_id: userId,
                remetente_nome: senderName,
                autor: "humano",
              } as any)
              .eq("id", existing.id);
          } else {
            throw new Error(`Conflito 23505 não recuperável: ${error.message}`);
          }
        } else {
          throw new Error(error.message);
        }
      } else {
        throw new Error(error.message);
      }
    } else {
      insertedId = inserted?.id ?? null;
    }

    if (insertedId && data.storageKey) {
      const { createHash } = await import("node:crypto");
      const attachmentKey = createHash("sha256").update(data.storageKey).digest("hex");
      const { error: attachmentError } = await (sbAdmin as any).from("message_attachments").upsert({
        company_id: companyId,
        mensagem_id: insertedId,
        attachment_key: attachmentKey,
        kind: "audio",
        storage_key: data.storageKey,
        mime_type: data.mimetype || "audio/ogg",
      }, { onConflict: "mensagem_id,attachment_key" });
      if (attachmentError) throw new Error(`No se pudo registrar el audio enviado: ${attachmentError.message}`);
    }

    if (insertedId) {
      try {
        const { generateMediaToken } = await import("@/routes/api/public/chat-media");
        const { sig, exp } = generateMediaToken(insertedId, companyId);
        const proxiedUrl = `/api/public/chat-media?id=${insertedId}&cid=${companyId}&sig=${sig}&exp=${exp}`;
        await (sbAdmin as any)
          .from("mensagens")
          .update({ midia_url: proxiedUrl })
          .eq("id", insertedId)
          .eq("company_id", companyId);
      } catch (err) {
        console.warn("[sendWhatsappAudio] Error generating proxied media URL:", err);
      }
    }

    if (!permanentFailure && (sendError || !waId)) {
      const { enqueueOutbound } = await import("./outbound-queue.server");
      await enqueueOutbound({
        companyId, mensagemId: insertedId, kind: "audio",
        payload: {
          numero: data.numero,
          audio: finalAudio,          storageKey: data.storageKey ?? null,
          instanceId: inst.id ?? null,
          replyToExternalMessageId: resolvedReplyAudio.whatsappMessageId ?? null,
        },
        erro: sendError ?? "D-API não retornou ID da mensagem; reenfileirando.",
      });
    }

    if (data.numero.includes("@g.us")) {
      void (async () => {
        try {
          await (sbAdmin as any)
            .from("whatsapp_grupo")
            .update({ ultima_em: new Date().toISOString(), instance_id: inst.id ?? null })
            .eq("company_id", companyId)
            .eq("jid", data.numero);
        } catch { /* best-effort */ }
      })();
    } else {
      await supabase.from("contact_pause").upsert(
        { company_id: companyId, user_id: userId, numero: data.numero, pausado: true, pausado_por: "humano", pausado_em: new Date().toISOString() } as any,
        { onConflict: "company_id,numero" },
      );

      void (async () => {
        try {
          await (sbAdmin as any)
            .from("crm_cards")
            .update({ ultima_em: new Date().toISOString(), updated_at: new Date().toISOString() })
            .eq("company_id", companyId)
            .eq("numero", data.numero);
          const { checkAndAnalyzeLeadCooldown } = await import("./crm-lead-analyzer.server");
          await checkAndAnalyzeLeadCooldown(companyId, data.numero);
        } catch { /* best-effort */ }
      })();
    }

    const finalError = sessionDead
      ? "Seu WhatsApp foi desconectado. Vá em Conexões e leia o QR Code novamente para voltar a enviar mensagens."
      : sendError;
    return { ok: !sendError, queued: !!sendError && !permanentFailure, error: finalError };
  });

export const getWhatsappProfilePic = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((_d: { numero: string }) => _d)
  .handler(async () => {
    return { url: null as string | null };
  });

export const testAiReply = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: {
    message: string;
    tipo?: "qualificacao" | "followup" | "posvenda";
    agentId?: string | null;
    draftCfg?: Record<string, any>;
    history?: { role: "user" | "assistant"; content: string }[];
  }) => ({
    ...d,
    message: typeof d?.message === "string" ? d.message : "",
    history: Array.isArray(d?.history) ? d.history : undefined,
  }))
  .handler(async ({ context, data }) => {
    try {
      const { supabase, userId } = context;
      const companyId = await resolveCompanyId(supabase, userId);
      const [{ assertPermission }, { assertCompanyCanWrite, assertCompanyCanUseAi }] = await Promise.all([
        import("./permissions.server"),
        import("./billing/access.server"),
      ]);
      await assertPermission(supabase, companyId, userId, "agente.manage", "Sem permissão para testar o agente de IA.");
      await assertCompanyCanWrite(companyId);
      await assertCompanyCanUseAi(companyId);
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { lovableAiChat } = await import("./lovable-ai.server");
      const { buildSystemPrompt, parseAiOutput } = await import("./ai-prompt");
      const { planTurnContext } = await import("./ai-router.server");
      const { retrieveKnowledgeChunks } = await import("./knowledge-rag.server");
      const { listVerifiedToolsForAgent } = await import("./agent-tools.server");
      const startedAt = Date.now();
      const tipo = data.tipo || "qualificacao";

      let agentQuery = supabase.from("agent_config").select("*");
      if (data.agentId) agentQuery = agentQuery.eq("id", data.agentId);
      else agentQuery = agentQuery.eq("company_id", companyId).eq("tipo", tipo);

      const [{ data: dbCfg }, { data: stagesRows }, { data: prodRows }, { data: fbRows }] = await Promise.all([
        agentQuery.maybeSingle(),
        supabase.from("crm_stage").select("nome, tipo, ordem").eq("company_id", companyId).order("ordem", { ascending: true }),
        supabase.from("produto").select("nome, preco, descricao, sku, tipo, duracao_min, agendavel, ordem").eq("company_id", companyId).eq("ativo", true).order("ordem", { ascending: true }),
        supabase.from("agent_feedback").select("rating, mensagem_texto, nota").eq("company_id", companyId).order("created_at", { ascending: false }).limit(8),
      ]);

      const cfg = data.draftCfg ? { ...(dbCfg || {}), ...data.draftCfg } : dbCfg;
      const resolvedAgentId = data.agentId || (cfg as any)?.id || null;
      const stages = (stagesRows ?? []).map((s: any) => ({ nome: s.nome, tipo: s.tipo }));
      const produtos = (prodRows ?? []).map((p: any) => ({ nome: p.nome, preco: p.preco, descricao: p.descricao, sku: p.sku, tipo: p.tipo, duracao_min: p.duracao_min, agendavel: p.agendavel }));
      const feedback = (fbRows ?? []).map((f: any) => ({ rating: f.rating, texto: f.mensagem_texto || "", nota: f.nota })).filter((f: any) => f.texto);

      const turnPlan = planTurnContext({
        text: data.message,
        activeTask: null,
        catalogCount: produtos.length,
      });

      const [ragChunks, verifiedTools, chunksCountRes] = await Promise.all([
        turnPlan.loadRag && resolvedAgentId
          ? retrieveKnowledgeChunks(supabaseAdmin, {
              companyId,
              agentId: resolvedAgentId,
              query: data.message,
              limit: 5,
            })
          : Promise.resolve([]),
        resolvedAgentId
          ? listVerifiedToolsForAgent(supabaseAdmin, companyId, resolvedAgentId)
          : Promise.resolve([]),
        resolvedAgentId
          ? (supabaseAdmin as any)
              .from("agent_knowledge_chunks")
              .select("id", { count: "exact", head: true })
              .eq("company_id", companyId)
              .eq("agent_id", resolvedAgentId)
              .eq("active", true)
          : Promise.resolve({ count: 0 }),
      ]);

      const hasIndexedRagChunks = Number((chunksCountRes as any)?.count || 0) > 0;
      const ragChunksUsed = (ragChunks || []).map((c) => ({ id: c.id, source_name: c.source_name }));
      const verifiedToolsAvailable = (verifiedTools || []).map((t) => t.name);

      const system = buildSystemPrompt(cfg ?? {}, {
        responderEmPartes: cfg?.responder_em_partes ?? true,
        stages,
        produtos,
        feedbackHints: feedback,
        ragChunks,
        hasIndexedRagChunks,
        receiptDetected: turnPlan.receiptDetected,
        verifiedTools: verifiedTools.map((t) => ({
          name: t.name,
          display_name: t.display_name,
          description: t.description,
          kind: t.kind,
          permission_level: t.permission_level,
          input_schema: t.input_schema,
        })),
      });

      const { getCompanyPlan } = await import("./plan-limits.server");
      const { allowsProvider, PLAN_LABEL } = await import("./plan-features");
      const plan = await getCompanyPlan(companyId, userId);
      const provider = ((cfg as any)?.ai_provider || "drael") as string;
      const model = ((cfg as any)?.ai_model || (provider === "drael" ? "drael-v1" : "gemini-3.5-flash-lite")) as string;
      if (!allowsProvider(plan.slug, provider)) {
        return {
          ok: false as const,
          error: `El proveedor ${provider.toUpperCase()} no está incluido en el plan ${PLAN_LABEL[plan.slug] || plan.slug}.`,
        };
      }

      const history = Array.isArray(data.history)
        ? data.history
            .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
            .slice(-20)
            .map((m) => ({ role: m.role, content: m.content }))
        : [];

      let actualProvider = provider;
      let actualModel = model;
      const raw = await lovableAiChat(
        [
          { role: "system", content: system },
          ...history,
          { role: "user", content: data.message },
        ],
        {
          provider,
          model,
          jsonMode: true,
          reasoningEffort: "low",
          onResolved: (meta) => {
            actualProvider = meta.provider;
            actualModel = meta.model;
          },
          telemetry: {
            companyId,
            userId,
            agentId: resolvedAgentId,
            feature: "agent_playground",
            priority: 1,
          },
        },
      );
      const parsed = parseAiOutput(raw, stages);
      const latencyMs = Math.max(0, Date.now() - startedAt);

      if (parsed.sugestao) {
        try {
          await (supabase as any).from("audit_log").insert({
            company_id: companyId,
            acao: "ai_prompt_suggestion",
            detalhes: {
              numero: "Playground Test",
              inbound_text: data.message.slice(0, 500),
              previous_reply: parsed.parts.join("\n\n").slice(0, 500),
              history: history.slice(-6),
              intent: parsed.intent || "NEUTRA",
              duda: parsed.sugestao.duda,
              regra_sugerida: parsed.sugestao.regra,
              status: "pending",
              created_at: new Date().toISOString(),
            },
          });
        } catch (e: any) {
          console.warn("[testAiReply] error saving suggestion:", e?.message);
        }
      }

      return {
        ok: true as const,
        reply: parsed.parts.join("\n\n"),
        parts: parsed.parts,
        stage: parsed.stage,
        sugestao: parsed.sugestao,
        system,
        xray: {
          route: turnPlan.route,
          latencyMs,
          provider: actualProvider,
          model: actualModel,
          requestedProvider: provider,
          requestedModel: model,
          ragChunksUsed,
          verifiedToolsAvailable,
          receiptDetected: turnPlan.receiptDetected,
          proposedToolCall: parsed.toolCall ?? null,
          proposedMemoryUpdate: parsed.clientMemoryUpdate ?? null,
          proposedActiveTask: parsed.activeTaskUpdate ?? null,
        },
      };
    } catch (err: any) {
      console.error("[testAiReply] error:", err?.message || err);
      return {
        ok: false as const,
        error: String(err?.message || "No se pudo obtener respuesta del agente de IA.").slice(0, 260),
      };
    }
  });

/**
 * Encola una simulación de Probar Agente en agent_async_jobs (ejecución en PM2 VPS sin corte HTTP 524).
 * Nunca almacena API keys en input_json.
 */
export const enqueueAgentPlaygroundJob = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: {
    message: string;
    tipo?: "qualificacao" | "followup" | "posvenda";
    agentId?: string | null;
    draftCfg?: Record<string, any>;
    history?: { role: "user" | "assistant"; content: string }[];
    simulatedPhone?: string | null;
    executeTools?: boolean;
    loadCardContext?: boolean;
  }) => ({
    ...d,
    message: typeof d?.message === "string" ? d.message : "",
    history: Array.isArray(d?.history) ? d.history : undefined,
    simulatedPhone: typeof d?.simulatedPhone === "string" ? d.simulatedPhone.trim() : null,
    executeTools: Boolean(d?.executeTools),
    loadCardContext: Boolean(d?.loadCardContext),
  }))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const [{ assertPermission }, { assertCompanyCanWrite, assertCompanyCanUseAi }] = await Promise.all([
      import("./permissions.server"),
      import("./billing/access.server"),
    ]);
    await assertPermission(supabase, companyId, userId, "agente.manage", "Sem permissão para enfileirar teste do agente de IA.");
    await assertCompanyCanWrite(companyId);
    await assertCompanyCanUseAi(companyId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { buildSystemPrompt } = await import("./ai-prompt");
    const { planTurnContext } = await import("./ai-router.server");
    const { retrieveKnowledgeChunks } = await import("./knowledge-rag.server");
    const { listVerifiedToolsForAgent } = await import("./agent-tools.server");
    const { loadReadOnlySimulationContext, normalizeSimulatedPhone } = await import("./agent-tools-loop.server");
    const startedAtMs = Date.now();
    const tipo = data.tipo || "qualificacao";
    const simulatedPhone = normalizeSimulatedPhone(data.simulatedPhone);
    const simCardCtx =
      data.loadCardContext && simulatedPhone
        ? await loadReadOnlySimulationContext(supabaseAdmin, companyId, simulatedPhone)
        : null;

    let agentQuery = supabase.from("agent_config").select("*");
    if (data.agentId) agentQuery = agentQuery.eq("id", data.agentId);
    else agentQuery = agentQuery.eq("company_id", companyId).eq("tipo", tipo);

    const [{ data: dbCfg }, { data: stagesRows }, { data: prodRows }, { data: fbRows }] = await Promise.all([
      agentQuery.maybeSingle(),
      supabase.from("crm_stage").select("nome, tipo, ordem").eq("company_id", companyId).order("ordem", { ascending: true }),
      supabase.from("produto").select("nome, preco, descricao, sku, tipo, duracao_min, agendavel, ordem").eq("company_id", companyId).eq("ativo", true).order("ordem", { ascending: true }),
      supabase.from("agent_feedback").select("rating, mensagem_texto, nota").eq("company_id", companyId).order("created_at", { ascending: false }).limit(8),
    ]);

    const cfg = data.draftCfg ? { ...(dbCfg || {}), ...data.draftCfg } : dbCfg;
    const resolvedAgentId = data.agentId || (cfg as any)?.id || null;
    const stages = (stagesRows ?? []).map((s: any) => ({ nome: s.nome, tipo: s.tipo }));
    const produtos = (prodRows ?? []).map((p: any) => ({ nome: p.nome, preco: p.preco, descricao: p.descricao, sku: p.sku, tipo: p.tipo, duracao_min: p.duracao_min, agendavel: p.agendavel }));
    const feedback = (fbRows ?? []).map((f: any) => ({ rating: f.rating, texto: f.mensagem_texto || "", nota: f.nota })).filter((f: any) => f.texto);

    const turnPlan = planTurnContext({
      text: data.message,
      activeTask: null,
      catalogCount: produtos.length,
    });

    const [ragChunks, verifiedTools, chunksCountRes] = await Promise.all([
      turnPlan.loadRag && resolvedAgentId
        ? retrieveKnowledgeChunks(supabaseAdmin, {
            companyId,
            agentId: resolvedAgentId,
            query: data.message,
            limit: 5,
          })
        : Promise.resolve([]),
      resolvedAgentId
        ? listVerifiedToolsForAgent(supabaseAdmin, companyId, resolvedAgentId)
        : Promise.resolve([]),
      resolvedAgentId
        ? (supabaseAdmin as any)
            .from("agent_knowledge_chunks")
            .select("id", { count: "exact", head: true })
            .eq("company_id", companyId)
            .eq("agent_id", resolvedAgentId)
            .eq("active", true)
        : Promise.resolve({ count: 0 }),
    ]);

    const hasIndexedRagChunks = Number((chunksCountRes as any)?.count || 0) > 0;
    const ragChunksUsed = (ragChunks || []).map((c) => ({ id: c.id, source_name: c.source_name }));
    const verifiedToolsAvailable = (verifiedTools || []).map((t) => t.name);

    const system = buildSystemPrompt(cfg ?? {}, {
      responderEmPartes: cfg?.responder_em_partes ?? true,
      stages,
      produtos,
      feedbackHints: feedback,
      ragChunks,
      hasIndexedRagChunks,
      receiptDetected: turnPlan.receiptDetected,
      estagioAtual: simCardCtx?.estagioAtual ?? undefined,
      resumoContato: simCardCtx?.resumoContato ?? undefined,
      clientMemory: simCardCtx?.clientMemory ?? undefined,
      activeTask: simCardCtx?.activeTask ?? undefined,
      canal: simCardCtx?.canal ?? undefined,
      verifiedTools: verifiedTools.map((t) => ({
        name: t.name,
        display_name: t.display_name,
        description: t.description,
        kind: t.kind,
        permission_level: t.permission_level,
        input_schema: t.input_schema,
      })),
    });

    const { getCompanyPlan } = await import("./plan-limits.server");
    const { allowsProvider, PLAN_LABEL } = await import("./plan-features");
    const plan = await getCompanyPlan(companyId, userId);
    const provider = ((cfg as any)?.ai_provider || "drael") as string;
    const model = ((cfg as any)?.ai_model || (provider === "drael" ? "drael-v1" : "gemini-3.5-flash-lite")) as string;
    if (!allowsProvider(plan.slug, provider)) {
      return {
        ok: false as const,
        error: `El proveedor ${provider.toUpperCase()} no está incluido en el plan ${PLAN_LABEL[plan.slug] || plan.slug}.`,
      };
    }

    const history = Array.isArray(data.history)
      ? data.history
          .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
          .slice(-20)
          .map((m) => ({ role: m.role, content: m.content }))
      : [];

    const { data: jobRow, error: jobErr } = await (supabaseAdmin as any)
      .from("agent_async_jobs")
      .insert({
        company_id: companyId,
        user_id: userId,
        agent_id: resolvedAgentId || null,
        kind: "agent_playground",
        priority: 1,
        status: "pending",
        input_json: {
          provider,
          model,
          temperature: 0.1,
          maxTokens: 8192,
          jsonMode: true,
          reasoningEffort: "low",
          messages: [
            { role: "system", content: system },
            ...history,
            { role: "user", content: data.message },
          ],
          meta: {
            startedAtMs,
            stages,
            inboundText: data.message,
            historyTail: history.slice(-6),
            systemPrompt: system,
            executeTools: Boolean(data.executeTools),
            simulatedPhone: simulatedPhone || null,
            simulatedCardId: simCardCtx?.cardId ?? null,
            simulatedName: simCardCtx?.nome ?? null,
            simulatedChannel: simCardCtx?.canal || "whatsapp",
            xrayBase: {
              route: turnPlan.route,
              provider,
              model,
              ragChunksUsed,
              verifiedToolsAvailable,
              receiptDetected: turnPlan.receiptDetected,
              simulatedPhone: simulatedPhone || null,
              simulationMode: Boolean(data.executeTools || simulatedPhone),
              loadedCardFound: Boolean(simCardCtx?.found),
            },
          },
        },
      })
      .select("id")
      .single();

    if (jobErr || !jobRow?.id) {
      return {
        ok: false as const,
        error: jobErr?.message || "No se pudo encolar la simulación del agente.",
      };
    }

    return { ok: true as const, jobId: jobRow.id as string };
  });

export const handleChatAction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { numero: string; action: "excluir" | "excluir_local" | "arquivar" | "desarquivar" | "bloquear" | "desbloquear" }) => d)
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const [{ assertPermission }, { assertCompanyCanWrite }] = await Promise.all([
      import("./permissions.server"),
      import("./billing/access.server"),
    ]);
    await assertCompanyCanWrite(companyId);

    if (data.action === "arquivar" || data.action === "desarquivar") {
      await assertPermission(supabase, companyId, userId, "conversas.view", "Sem permissão para arquivar ou desarquivar conversas.");
      const archivedAt = data.action === "arquivar" ? new Date().toISOString() : null;
      const { error: archError } = await supabase
        .from("crm_cards")
        .update({ archived_at: archivedAt } as any)
        .eq("company_id", companyId)
        .eq("numero", data.numero);
      if (archError) {
        console.error("[handleChatAction] Error updating archived_at:", archError.message);
        throw new Error("No se pudo actualizar el estado de archivo de la conversación.");
      }
      return { ok: true, archived_at: archivedAt };
    }
    if (data.action === "excluir" || data.action === "excluir_local") {
      await assertPermission(supabase, companyId, userId, "conversas.delete", "Você não tem permissão para excluir conversas.");
      const { error: delMsgError } = await supabase.from("mensagens").delete().eq("company_id", companyId).eq("numero", data.numero);
      if (delMsgError) {
        console.error("[handleChatAction] Error deleting mensagens:", delMsgError.message);
        throw new Error("No se pudieron eliminar los mensajes de la conversación.");
      }
      const { error: clearOwnerError } = await supabase.from("crm_cards").update({ owner_id: null } as any).eq("company_id", companyId).eq("numero", data.numero);
      if (clearOwnerError) {
        console.error("[handleChatAction] Error clearing card owner:", clearOwnerError.message);
        throw new Error("No se pudo actualizar el lead asociado.");
      }
      const { error: delCardError } = await supabase.from("crm_cards").delete().eq("company_id", companyId).eq("numero", data.numero);
      if (delCardError) {
        console.error("[handleChatAction] Error deleting crm_cards:", delCardError.message);
        throw new Error("No se pudo eliminar el lead de la conversación.");
      }
    } else if (data.action === "bloquear" || data.action === "desbloquear") {
      await assertPermission(supabase, companyId, userId, "conversas.view", "Sem permissão para bloquear ou desbloquear conversas.");
      const { error: pauseError } = await supabase
        .from("contact_pause")
        .upsert({
          company_id: companyId,
          numero: data.numero,
          pausado: data.action === "bloquear",
        } as any, { onConflict: "company_id,numero" });
      if (pauseError) {
        console.error("[handleChatAction] Error updating contact_pause:", pauseError.message);
        throw new Error("No se pudo actualizar el estado del contacto.");
      }
      try {
        const {
          releaseHumanControlForContact,
          cancelActiveWorkflowsForConversation,
        } = await import("./automations/conversation-control.server");
        if (data.action === "bloquear") {
          await cancelActiveWorkflowsForConversation({
            companyId,
            externalConversationId: data.numero,
            reason: "Contacto pausado/bloqueado desde Conversaciones",
          });
        } else {
          await releaseHumanControlForContact({
            companyId,
            externalConversationId: data.numero,
          });
        }
      } catch {
        // best-effort
      }
    }
    return { ok: true };
  });

export const syncWhatsappHistory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { numero: string; instanceName?: string | null }) => d)
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const [{ assertPermission }, { assertCompanyCanWrite }] = await Promise.all([
      import("./permissions.server"),
      import("./billing/access.server"),
    ]);
    await assertPermission(supabase, companyId, userId, "conexao.manage", "Sem permissão para sincronizar histórico do WhatsApp.");
    await assertCompanyCanWrite(companyId);
    const { supabaseAdmin: sbAdminTok } = await import("@/integrations/supabase/client.server");

    let inst: any = null;
    try {
      const q = (sbAdminTok as any)
        .from("whatsapp_instances")
        .select("id, instance_name, external_connection_id, numero, provider")
        .eq("company_id", companyId)
        .in("provider", ["dapi", "dapi_official"]);
      const { data: rows } = await (data.instanceName
        ? q.eq("instance_name", data.instanceName).limit(1)
        : q.eq("status", "connected").order("updated_at", { ascending: false }));
      inst = sortInstances(rows ?? [])[0] ?? null;
    } catch {
      inst = null;
    }

    if (!inst) {
      return { ok: true, synced: 0 };
    }

    const { importDapiStoredMessagesToCrm } = await import("./dapi-history-backfill.server");
    const res = await importDapiStoredMessagesToCrm({
      companyId,
      userId,
      instance: inst,
      phoneFilter: data.numero,
      maxPages: 5,
      daysBack: 180,
    });

    return { ok: true, synced: res.imported, found: res.found };
  });

export const syncDapiCoexistenceHistory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d?: { instanceName?: string | null }) => ({
    instanceName: (typeof d?.instanceName === "string" ? d.instanceName.trim() : "") || null,
  }))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const [{ assertPermission }, { assertCompanyCanWrite }] = await Promise.all([
      import("./permissions.server"),
      import("./billing/access.server"),
    ]);
    await assertPermission(supabase, companyId, userId, "conexao.manage", "Sem permissão para sincronizar histórico de coexistência.");
    await assertCompanyCanWrite(companyId);
    const { runOfficialCoexistenceSync } = await import("./dapi-history-backfill.server");
    return await runOfficialCoexistenceSync({
      companyId,
      userId,
      instanceName: data?.instanceName || null,
      syncTypes: ["history", "smb_app_state_sync"],
    });
  });

export const connectDapiOfficial = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: {
    displayName?: string;
    sessionId?: string;
    connectionId?: string;
    wabaId?: string;
    phoneNumberId?: string;
    accessToken?: string;
    phoneNumber?: string;
    coexistence?: boolean;
  }) => d)
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const [{ assertPermission }, { assertCompanyCanWrite }] = await Promise.all([
      import("./permissions.server"),
      import("./billing/access.server"),
    ]);
    await assertPermission(supabase, companyId, userId, "conexao.manage");
    await assertCompanyCanWrite(companyId);
    const { dapiCreateOfficialConnection, dapiGetCloudAccessToken, dapiGetCloudConnection } = await import("./dapi.server");
    const { supabaseAdmin: sbAdminTok } = await import("@/integrations/supabase/client.server");

    const instanceName =
      (typeof data.connectionId === "string" ? data.connectionId : "").trim() ||
      (typeof data.sessionId === "string" ? data.sessionId : "").trim() ||
      `dapi_meta_${companyId.replace(/-/g, "").slice(0, 8)}_${crypto.randomUUID().slice(0, 4)}`;

    const { data: existingGlobal } = await (sbAdminTok as any)
      .from("whatsapp_instances")
      .select("id, company_id")
      .eq("instance_name", instanceName)
      .maybeSingle();
    if (existingGlobal?.company_id && existingGlobal.company_id !== companyId) {
      throw new Error("Esta instância já está vinculada a outra empresa.");
    }
    if ((typeof data.phoneNumberId === "string" ? data.phoneNumberId : "").trim()) {
      const { data: existingPhoneOwner } = await (sbAdminTok as any)
        .from("whatsapp_instances")
        .select("id, company_id")
        .eq("phone_number_id", (typeof data.phoneNumberId === "string" ? data.phoneNumberId : "").trim())
        .maybeSingle();
      if (existingPhoneOwner?.company_id && existingPhoneOwner.company_id !== companyId) {
        throw new Error("Este número oficial já está vinculado a outra empresa.");
      }
    }
    const existingOfficial = existingGlobal?.company_id === companyId ? existingGlobal : null;

    if (!existingOfficial) {
      const { assertWithinLimit } = await import("./plan-limits.server");
      await assertWithinLimit(companyId, "instancias_oficiais", 1, userId);
    }

    const webhookToken = crypto.randomUUID();
    const webhookUrl = buildWebhookUrl(webhookToken, "dapi_official");

    await dapiCreateOfficialConnection({
      sessionId: instanceName,
      wabaId: data.wabaId,
      phoneNumberId: data.phoneNumberId,
      accessToken: data.accessToken,
      webhookUrl,
    });

    // Hidratar credenciales reales desde D-API si el popup no las envió en postMessage
    const [connInfo, tokInfo] = await Promise.all([
      dapiGetCloudConnection(instanceName).catch(() => null),
      dapiGetCloudAccessToken(instanceName).catch(() => null),
    ]);

    const resolvedConnectionId = connInfo?.connectionId || null;
    const resolvedWabaId = data.wabaId || tokInfo?.wabaId || connInfo?.wabaId || null;
    const resolvedPhoneNumberId = data.phoneNumberId || tokInfo?.phoneNumberId || connInfo?.phoneNumberId || null;
    const resolvedAccessToken = data.accessToken || tokInfo?.accessToken || null;
    const resolvedPhone =
      (data.phoneNumber || connInfo?.displayPhoneNumber || "").replace(/\D/g, "") || null;

    const { data: existingInst } = await (sbAdminTok as any)
      .from("whatsapp_instances")
      .select("company_id")
      .eq("instance_name", instanceName)
      .maybeSingle();
    if (existingInst?.company_id && existingInst.company_id !== companyId) {
      throw new Error("Esta instância já está vinculada a outra empresa.");
    }

    await (sbAdminTok as any).from("whatsapp_instances").upsert(      {
        company_id: companyId,
        user_id: userId,
        instance_name: instanceName,
        display_name: data.displayName || "WhatsApp Oficial Meta",
        status: "connected",
        numero: resolvedPhone,
        webhook_token: webhookToken,
        webhook_configured_at: new Date().toISOString(),
        provider: "dapi_official",
        provider_type: "dapi_official",
        waba_id: resolvedWabaId,
        phone_number_id: resolvedPhoneNumberId,
        external_connection_id: resolvedConnectionId,
        instance_token: resolvedAccessToken,
        last_state_at: new Date().toISOString(),
      },
      { onConflict: "instance_name" },
    );

    // Si es Coexistencia, disparar la sincronización retroactiva de 6 meses y contactos en Meta (/smb_app_data)
    let coexistenceSync: any = null;
    if ((data.coexistence || connInfo?.coexistenceEnabled) && resolvedPhoneNumberId && resolvedAccessToken) {
      try {
        const { runOfficialCoexistenceSync } = await import("./dapi-history-backfill.server");
        coexistenceSync = await runOfficialCoexistenceSync({
          companyId,
          userId,
          instanceName,
          syncTypes: ["history", "smb_app_state_sync"],
        });
      } catch (coexErr: any) {
        console.warn("[connectDapiOfficial] Coexistence sync warning:", coexErr?.message);
      }
    }

    return { success: true, instanceName, coexistenceSync };
  });

export const notifyDisconnectedInstance = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { instanceName: string; displayName?: string | null }) => d)
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyId(supabase, userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(supabase, companyId, userId, "conexao.manage", "Sem permissão para notificar desconexão de instância.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const sinceIso = new Date(Date.now() - 20 * 60_000).toISOString();

    try {
      const { data: recentLogs } = await (supabaseAdmin as any)
        .from("audit_log")
        .select("id, detalhes")
        .eq("company_id", companyId)
        .eq("acao", "notify_disconnected_instance")
        .gte("created_at", sinceIso)
        .order("created_at", { ascending: false })
        .limit(25);
      const already = (recentLogs ?? []).some(
        (r: any) => String(r?.detalhes?.instanceName || "") === String(data.instanceName || ""),
      );
      if (already) return { ok: true, alreadyNotified: true };
    } catch { /* ignore audit lookup errors */ }

    let userName = "Um usuário";
    try {
      const { data: prof } = await (supabaseAdmin as any)
        .from("profiles")
        .select("nome")
        .eq("user_id", userId)
        .maybeSingle();
      if (prof?.nome) {
        userName = String(prof.nome);
      } else {
        const { data: authData } = await supabase.auth.getUser();
        if (authData?.user?.email) userName = authData.user.email.split("@")[0];
      }
    } catch { /* fallback userName */ }

    const label = data.displayName || data.instanceName;
    try {
      await (supabaseAdmin as any).rpc("push_notificacao", {
        _company_id: companyId,
        _tipo: "conexao",
        _titulo: "WhatsApp desconectado",
        _descricao: `${userName} avisou que a linha ${label} está desconectada e precisa ser reconectada.`,
        _link: "/app/conexao",
        _ref_id: null,
      });
    } catch (err: any) {
      throw new Error(err?.message || "Não foi possível notificar o administrador");
    }

    try {
      await (supabaseAdmin as any).from("audit_log").insert({
        company_id: companyId,
        user_id: userId,
        acao: "notify_disconnected_instance",
        recurso: data.instanceName,
        detalhes: { instanceName: data.instanceName, displayName: data.displayName ?? null },
      });
    } catch { /* best-effort audit */ }

    return { ok: true, alreadyNotified: false };
  });
