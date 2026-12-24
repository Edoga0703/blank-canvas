import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { resolveCompanyIdCached } from "./company-cache";
import {
  GRP_PREF_GLOBAL_KEY,
  GRP_PREF_PREFIX,
  normalizeGroupPrefEntry,
  type CompanyGroupPreferences,
} from "./group-prefs";

export type GrupoWhatsapp = {
  jid: string;
  nome: string | null;
  foto_url: string | null;
  participantes: number | null;
  ultima_em: string | null;
  instance_id?: string | null;
  instance_ids?: string[];
  muted?: boolean;
  whatsappMutedUntil?: string | null;
  hidden?: boolean;
  readOnly?: boolean;
};

export type GrupoParticipante = {
  jid: string;
  numero: string | null;
  nome: string | null;
  foto_url: string | null;
  admin: boolean;
  superadmin?: boolean;
};

export type GrupoJoinRequest = {
  jid: string;
  numero: string | null;
  nome: string | null;
  requestedAt: string | null;
};

export type GrupoDetalhe = GrupoWhatsapp & {
  descricao: string | null;
  announce?: boolean;
  locked?: boolean;
  selfIsAdmin?: boolean;
  instance_ids?: string[];
  joinRequests?: GrupoJoinRequest[];
  lista: GrupoParticipante[];
};

async function listarInstanciasDapi(admin: any, companyId: string) {
  const { data } = await admin
    .from("whatsapp_instances")
    .select("id,instance_name,provider,status,paused,instance_token,numero")
    .eq("company_id", companyId)
    .eq("provider", "dapi");
  return (data ?? []) as any[];
}

async function instanciaDapi(admin: any, companyId: string, preferredInstanceId?: string | null) {
  const lista = await listarInstanciasDapi(admin, companyId);
  if (preferredInstanceId) {
    const exact = lista.find((i) => i.id === preferredInstanceId && (i.status === "connected" || i.status === "open") && !i.paused);
    if (exact) return exact;
  }
  return (
    lista.find((i) => (i.status === "connected" || i.status === "open") && !i.paused) ??
    lista.find((i) => i.status === "connected" || i.status === "open") ??
    lista[0] ??
    null
  );
}

function normalizeGroupJid(raw: any): string {
  const s = String(
    raw?.jid ||
      raw?.groupId ||
      raw?.groupInfo?.jid ||
      raw?.data?.jid ||
      raw?.data?.groupId ||
      raw?.id ||
      raw?.remoteJid ||
      raw?.chatId ||
      "",
  ).trim();
  if (!s) return "";
  return s.includes("@") ? s : `${s}@g.us`;
}

function normalizeGroupName(raw: any, fallbackJid: string): string | null {
  const candidate = String(
    raw?.subject || raw?.name || raw?.nome || raw?.groupName || raw?.chatName || raw?.title || "",
  ).trim();
  if (!candidate || candidate === fallbackJid) return null;
  return candidate;
}

function normalizeGroupPhoto(raw: any): string | null {
  const url = String(
    raw?.profilePictureUrl || raw?.picture || raw?.pictureUrl || raw?.foto_url || raw?.avatar || raw?.imgUrl || "",
  ).trim();
  return url && (url.startsWith("http") || url.startsWith("data:")) ? url : null;
}

function normalizeParticipant(p: any): GrupoParticipante {
  if (typeof p === "string") {
    const jid = p.trim();
    const digits = !jid.includes("@lid") ? jid.split("@")[0].split(":")[0].replace(/\D/g, "") : "";
    return { jid, numero: digits || null, nome: null, foto_url: null, admin: false };
  }
  const jid = String(p?.jid || p?.id || p?.lid || p?.phone || p?.number || "").trim();
  const rawPhone =
    p?.phoneNumber ||
    p?.phone ||
    p?.number ||
    p?.pn ||
    p?.senderPn ||
    (!jid.includes("@lid") ? jid.split("@")[0].split(":")[0] : "");
  const cleanDigits = String(rawPhone || "").replace(/\D/g, "");
  const nome = String(p?.name || p?.notify || p?.pushName || p?.nome || "").trim() || null;
  const foto = String(p?.profilePictureUrl || p?.picture || p?.foto_url || p?.avatar || "").trim() || null;
  const adminRole = String(p?.admin || p?.role || "").toLowerCase();
  const isSuper = adminRole === "superadmin" || Boolean(p?.is_super_admin || p?.isSuperAdmin);
  const isAdmin = isSuper || adminRole === "admin" || Boolean(p?.is_admin || p?.isAdmin || p?.admin === true);

  return {
    jid: jid || (cleanDigits ? `${cleanDigits}@s.whatsapp.net` : ""),
    numero: cleanDigits || null,
    nome,
    foto_url: foto,
    admin: isAdmin,
    superadmin: isSuper,
  };
}

async function sincronizarGruposInternal(admin: any, companyId: string): Promise<{ synced: number; groups: GrupoWhatsapp[] }> {
  const [{ loadGroupPreferencesServer }, { dapiListGroups }] = await Promise.all([
    import("./group-prefs.server"),
    import("./dapi.server"),
  ]);
  const [instancias, prefs] = await Promise.all([
    listarInstanciasDapi(admin, companyId),
    loadGroupPreferencesServer(admin, companyId),
  ]);
  const conectadas = instancias.filter(
    (i) => (i.status === "connected" || i.status === "open") && !i.paused && !prefs.disabledInstanceIds.includes(i.id),
  );
  if (conectadas.length === 0) {
    throw new Error("Nenhuma conexão WhatsApp QR Code (D-API) habilitada para grupos está conectada.");
  }

  const { data: existingRows } = await (admin as any)
    .from("whatsapp_grupo")
    .select("jid,nome,foto_url,participantes,ultima_em")
    .eq("company_id", companyId);
  const existingMap = new Map<string, any>();
  for (const r of existingRows ?? []) {
    if (r?.jid) existingMap.set(r.jid, r);
  }

  let synced = 0;
  const instanceIdsByJid = new Map<string, Set<string>>();
  for (const inst of conectadas) {
    try {
      const apiKey = inst.instance_token || null;
      const rawGroups = await dapiListGroups(inst.instance_name, { participants: true, pictures: true }, apiKey);
      for (const raw of rawGroups) {
        const jid = normalizeGroupJid(raw);
        if (!jid || !jid.endsWith("@g.us")) continue;
        if (!instanceIdsByJid.has(jid)) instanceIdsByJid.set(jid, new Set());
        instanceIdsByJid.get(jid)!.add(inst.id);

        const existing = existingMap.get(jid);
        const nome = normalizeGroupName(raw, jid) ?? existing?.nome ?? jid;
        const foto_url = normalizeGroupPhoto(raw) ?? existing?.foto_url ?? null;
        const partsArray = Array.isArray(raw?.participants) ? raw.participants : null;
        const participantesCount =
          partsArray !== null
            ? partsArray.length
            : typeof raw?.participant_count === "number"
              ? raw.participant_count
              : typeof raw?.size === "number"
                ? raw.size
                : typeof raw?.participantsCount === "number"
                  ? raw.participantsCount
                  : (existing?.participantes ?? null);

        const tsRaw = raw?.lastMessageTimestamp || raw?.conversationTimestamp || raw?.ultima_em || null;
        let ultima_em = existing?.ultima_em ?? null;
        if (tsRaw) {
          const ms = typeof tsRaw === "number" ? (tsRaw < 1e12 ? tsRaw * 1000 : tsRaw) : Date.parse(String(tsRaw));
          if (Number.isFinite(ms) && ms > 0) {
            const iso = new Date(ms).toISOString();
            if (!ultima_em || iso > ultima_em) ultima_em = iso;
          }
        }

        await (admin as any).from("whatsapp_grupo").upsert(
          {
            company_id: companyId,
            instance_id: inst.id,
            jid,
            nome,
            foto_url,
            participantes: participantesCount,
            ultima_em,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "company_id,jid" },
        );
        synced++;
      }
    } catch (err) {
      console.warn(`[sincronizarGrupos] Falha na instância ${inst.instance_name}:`, (err as any)?.message);
    }
  }

  const { data: finalRows } = await (admin as any)
    .from("whatsapp_grupo")
    .select("jid,nome,foto_url,participantes,ultima_em,instance_id")
    .eq("company_id", companyId)
    .order("ultima_em", { ascending: false, nullsFirst: false })
    .limit(500);

  const groups: GrupoWhatsapp[] = (finalRows ?? []).map((r: any) => {
    const set = instanceIdsByJid.get(r.jid) ?? new Set<string>();
    if (r.instance_id) set.add(r.instance_id);
    const p = prefs.groups[r.jid];
    return {
      ...r,
      instance_ids: Array.from(set),
      muted: Boolean(p?.muted),
      whatsappMutedUntil: p?.whatsappMutedUntil ?? null,
      hidden: Boolean(p?.hidden),
      readOnly: Boolean(p?.readOnly),
    };
  });

  return { synced, groups };
}

/** Retorna se o módulo de grupos está ativo e se há conexões D-API QR disponíveis. */
export const getGruposStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyIdCached(supabase, userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { loadGroupPreferencesServer } = await import("./group-prefs.server");
    const [{ data: company }, instancias, prefs] = await Promise.all([
      supabaseAdmin.from("company").select("grupos_ativos").eq("id", companyId).maybeSingle(),
      listarInstanciasDapi(supabaseAdmin, companyId),
      loadGroupPreferencesServer(supabaseAdmin, companyId),
    ]);

    return {
      gruposAtivos: Boolean((company as any)?.grupos_ativos),
      hasDapiUnofficial: instancias.length > 0,
      connectedDapiInstances: instancias.filter((i) => i.status === "connected" || i.status === "open").length,
      prefs,
    };
  });

/** Ativa ou desativa a captura de grupos no WhatsApp (D-API) e configura ignoreGroups na origem. */
export const toggleGruposAtivos = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ ativo: z.boolean() }))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyIdCached(supabase, userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(
      supabase,
      companyId,
      userId,
      "conexao.manage",
      "Sem permissão para alterar configurações de grupos.",
    );

    const { error } = await (supabaseAdmin as any)
      .from("company")
      .update({ grupos_ativos: data.ativo })
      .eq("id", companyId);
    if (error) throw new Error(error.message);

    const [{ loadGroupPreferencesServer }, { dapiSetIgnoreSettings }] = await Promise.all([
      import("./group-prefs.server"),
      import("./dapi.server"),
    ]);
    const [instancias, prefs] = await Promise.all([
      listarInstanciasDapi(supabaseAdmin, companyId),
      loadGroupPreferencesServer(supabaseAdmin, companyId),
    ]);
    await Promise.allSettled(
      instancias.map((inst) =>
        dapiSetIgnoreSettings(
          inst.instance_name,
          {
            ignoreGroups: !data.ativo || prefs.disabledInstanceIds.includes(inst.id),
            ignoreStatus: true,
          },
          inst.instance_token,
        ),
      ),
    );

    let synced = 0;
    if (data.ativo && instancias.some((i) => i.status === "connected" || i.status === "open")) {
      try {
        const res = await sincronizarGruposInternal(supabaseAdmin, companyId);
        synced = res.synced;
      } catch {
        // best-effort sync on enable
      }
    }

    return { ok: true, gruposAtivos: data.ativo, synced };
  });

/** Sincroniza manualmente todos os grupos da conexão D-API para a tabela whatsapp_grupo. */
export const sincronizarGrupos = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyIdCached(supabase, userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: company } = await supabaseAdmin
      .from("company")
      .select("grupos_ativos")
      .eq("id", companyId)
      .maybeSingle();
    if (!(company as any)?.grupos_ativos) {
      throw new Error("Ative os Grupos de WhatsApp em Conexões antes de sincronizar.");
    }

    return sincronizarGruposInternal(supabaseAdmin, companyId);
  });

/** Grupos da conexão WhatsApp da empresa. */
export const listarGrupos = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<GrupoWhatsapp[]> => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyIdCached(supabase, userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: company } = await supabaseAdmin
      .from("company")
      .select("grupos_ativos")
      .eq("id", companyId)
      .maybeSingle();
    if (!(company as any)?.grupos_ativos) return [];

    const { loadGroupPreferencesServer } = await import("./group-prefs.server");
    const [{ data }, { data: msgInsts }, prefs] = await Promise.all([
      (supabaseAdmin as any)
        .from("whatsapp_grupo")
        .select("jid,nome,foto_url,participantes,ultima_em,instance_id")
        .eq("company_id", companyId)
        .order("ultima_em", { ascending: false, nullsFirst: false })
        .limit(500),
      (supabaseAdmin as any)
        .from("mensagens")
        .select("numero,instance_id")
        .eq("company_id", companyId)
        .like("numero", "%@g.us")
        .not("instance_id", "is", null)
        .order("created_at", { ascending: false })
        .limit(500),
      loadGroupPreferencesServer(supabaseAdmin, companyId),
    ]);

    const msgMap = new Map<string, Set<string>>();
    for (const row of msgInsts ?? []) {
      if (!row?.numero || !row?.instance_id) continue;
      if (!msgMap.has(row.numero)) msgMap.set(row.numero, new Set());
      msgMap.get(row.numero)!.add(row.instance_id);
    }

    return ((data ?? []) as any[]).map((g) => {
      const set = new Set<string>(msgMap.get(g.jid) ?? []);
      if (g.instance_id) set.add(g.instance_id);
      const p = prefs.groups[g.jid];
      return {
        ...g,
        instance_ids: Array.from(set),
        muted: Boolean(p?.muted),
        whatsappMutedUntil: p?.whatsappMutedUntil ?? null,
        hidden: Boolean(p?.hidden),
        readOnly: Boolean(p?.readOnly),
      } as GrupoWhatsapp;
    });
  });

/** Envia uma mensagem de texto para um grupo do WhatsApp via D-API. */
export const enviarMensagemGrupo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      jid: z.string().min(5).max(128),
      texto: z.string().min(1).max(10000),
      replyToMessageId: z.string().max(128).nullable().optional(),
      instanceId: z.string().max(64).nullable().optional(),
    }),
  )
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyIdCached(supabase, userId);
    const [{ assertPermission }, { assertCompanyCanWrite }] = await Promise.all([
      import("./permissions.server"),
      import("./billing/access.server"),
    ]);
    await assertPermission(supabase, companyId, userId, "conversas.view");
    await assertCompanyCanWrite(companyId);
    const [{ supabaseAdmin }, { loadGroupPreferencesServer }, { dapiSendText }] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./group-prefs.server"),
      import("./dapi.server"),
    ]);

    const { data: company } = await supabaseAdmin
      .from("company")
      .select("grupos_ativos")
      .eq("id", companyId)
      .maybeSingle();
    if (!(company as any)?.grupos_ativos) throw new Error("Grupos não estão habilitados nesta conta.");
    if (!data.jid.includes("@g.us")) throw new Error("Destino inválido: não é um grupo.");

    const [{ data: grpRow }, prefs] = await Promise.all([
      (supabaseAdmin as any)
        .from("whatsapp_grupo")
        .select("instance_id")
        .eq("company_id", companyId)
        .eq("jid", data.jid)
        .maybeSingle(),
      loadGroupPreferencesServer(supabaseAdmin, companyId),
    ]);
    if (prefs.groups[data.jid]?.readOnly) {
      throw new Error("Este grupo está configurado como solo lectura en el CRM.");
    }

    const inst = await instanciaDapi(supabaseAdmin, companyId, data.instanceId || grpRow?.instance_id);
    if (!inst) throw new Error("Nenhuma conexão de WhatsApp QR Code (D-API) disponível para enviar ao grupo.");
    if (prefs.disabledInstanceIds.includes(inst.id)) {
      throw new Error("Los grupos están desactivados en esta línea. Habilítalos en Conexiones.");
    }
    if (inst.status !== "connected" && inst.status !== "open") {
      throw new Error("A conexão WhatsApp está desconectada. Reconecte em Conexões.");
    }

    const { assinaturaPrefixo } = await import("./user-scope");
    const prefixo = await assinaturaPrefixo(supabaseAdmin, userId, companyId);
    const texto = `${prefixo}${data.texto}`;

    let quotedWaId: string | null = null;
    if (data.replyToMessageId) {
      const { data: quotedMsg } = await supabaseAdmin
        .from("mensagens")
        .select("whatsapp_message_id")
        .eq("id", data.replyToMessageId)
        .eq("company_id", companyId)
        .maybeSingle();
      quotedWaId = quotedMsg?.whatsapp_message_id ?? null;
    }

    const res: any = await dapiSendText(inst.instance_name, data.jid, texto, quotedWaId, undefined, inst.instance_token);

    let senderName: string | null = null;
    try {
      const { data: prof } = await (supabaseAdmin as any)
        .from("team_profiles")
        .select("nome")
        .eq("user_id", userId)
        .maybeSingle();
      const nome = String(prof?.nome ?? "").trim();
      if (nome) {
        senderName = nome;
      } else {
        const { data: authUser } = await supabaseAdmin.auth.admin.getUserById(userId);
        const email = String(authUser?.user?.email ?? "").trim();
        if (email) senderName = email.split("@")[0];
      }
    } catch {}

    const { data: msg } = await supabaseAdmin
      .from("mensagens")
      .insert({
        company_id: companyId,
        user_id: userId,
        instance_id: inst.id,
        provider: "dapi",
        remetente_nome: senderName,
        numero: data.jid,
        direcao: "saida",
        autor: "humano",
        texto,
        grupo_jid: data.jid,
        reply_to_id: data.replyToMessageId ?? null,
        status_envio: "enviado",
        whatsapp_message_id: res?.id ?? null,
        created_at: new Date().toISOString(),
      } as any)
      .select("id")
      .maybeSingle();

    await (supabaseAdmin as any)
      .from("whatsapp_grupo")
      .update({ ultima_em: new Date().toISOString(), instance_id: inst.id })
      .eq("company_id", companyId)
      .eq("jid", data.jid);

    return { ok: true, id: msg?.id ?? null };
  });

/** Detalhes completos de um grupo: nome, foto, descrição, ajustes e lista de participantes via D-API. */
export const detalhesGrupo = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ jid: z.string().min(5).max(128) }))
  .handler(async ({ context, data }): Promise<GrupoDetalhe | null> => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyIdCached(supabase, userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(supabase, companyId, userId, "conversas.view", "Sem permissão para visualizar detalhes do grupo.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: company } = await supabaseAdmin
      .from("company")
      .select("grupos_ativos")
      .eq("id", companyId)
      .maybeSingle();
    if (!(company as any)?.grupos_ativos) return null;

    const { data: row } = await (supabaseAdmin as any)
      .from("whatsapp_grupo")
      .select("jid,nome,foto_url,participantes,ultima_em,instance_id")
      .eq("company_id", companyId)
      .eq("jid", data.jid)
      .maybeSingle();

    const [{ dapiGetGroupInfo, dapiListGroups, dapiListGroupJoinRequests }, { loadGroupPreferencesServer }] = await Promise.all([
      import("./dapi.server"),
      import("./group-prefs.server"),
    ]);
    const instancias = await listarInstanciasDapi(supabaseAdmin, companyId);
    const conectadas = instancias.filter((i) => (i.status === "connected" || i.status === "open") && !i.paused);
    const preferredInst = await instanciaDapi(supabaseAdmin, companyId, row?.instance_id);
    let remote: any = null;
    const memberInstanceIds = new Set<string>();

    if (conectadas.length > 0) {
      const checks = await Promise.allSettled(
        conectadas.map(async (inst) => {
          const info = await dapiGetGroupInfo(inst.instance_name, data.jid, inst.instance_token);
          return { inst, info };
        }),
      );
      for (const r of checks) {
        if (r.status === "fulfilled" && r.value.info) {
          memberInstanceIds.add(r.value.inst.id);
          if (!remote || r.value.inst.id === preferredInst?.id) {
            remote = r.value.info;
          }
        }
      }
    }
    if (memberInstanceIds.size === 0 && row?.instance_id) {
      memberInstanceIds.add(row.instance_id);
    }

    if (!remote && preferredInst && (preferredInst.status === "connected" || preferredInst.status === "open")) {
      try {
        const all = await dapiListGroups(preferredInst.instance_name, { participants: true, pictures: true }, preferredInst.instance_token);
        const found = all.find((g) => normalizeGroupJid(g) === data.jid) ?? null;
        if (found) {
          remote = found;
          memberInstanceIds.add(preferredInst.id);
        }
      } catch {
        remote = null;
      }
    }

    if (!row && !remote) return null;

    const nome = normalizeGroupName(remote, data.jid) ?? row?.nome ?? data.jid;
    const foto_url = normalizeGroupPhoto(remote) ?? row?.foto_url ?? null;
    const rawList = Array.isArray(remote?.participants) ? remote.participants : [];
    const lista: GrupoParticipante[] = rawList
      .map(normalizeParticipant)
      .filter((p: GrupoParticipante) => Boolean(p.jid || p.numero))
      .sort((a: GrupoParticipante, b: GrupoParticipante) => Number(b.admin) - Number(a.admin));

    const participantes =
      lista.length > 0
        ? lista.length
        : typeof remote?.participant_count === "number"
          ? remote.participant_count
          : typeof remote?.size === "number"
            ? remote.size
            : (row?.participantes ?? null);

    const primaryInstId =
      (row?.instance_id && memberInstanceIds.has(row.instance_id) ? row.instance_id : null) ??
      Array.from(memberInstanceIds)[0] ??
      preferredInst?.id ??
      null;

    if (remote) {
      try {
        const { error: grpErr } = await (supabaseAdmin as any)
          .from("whatsapp_grupo")
          .upsert(
            {
              company_id: companyId,
              instance_id: primaryInstId,
              jid: data.jid,
              nome,
              foto_url,
              participantes,
              ultima_em: row?.ultima_em ?? new Date().toISOString(),
              updated_at: new Date().toISOString(),
            },
            { onConflict: "company_id,jid" },
          );
        if (grpErr) console.warn("[grupos] upsert whatsapp_grupo aviso:", grpErr.message);
      } catch {}
    }

    const selfRole = String(remote?.self_role || "").toLowerCase();
    const activeInst = (primaryInstId ? instancias.find((i) => i.id === primaryInstId) : null) ?? preferredInst;
    const selfDigits = String(activeInst?.numero || preferredInst?.numero || "").replace(/\D/g, "");
    const selfInList = selfDigits ? lista.find((p) => p.numero === selfDigits) : undefined;
    const selfIsAdmin =
      selfRole === "admin" || selfRole === "superadmin"
        ? true
        : selfRole === "member"
          ? false
          : selfInList
            ? selfInList.admin
            : undefined;

    const inlineJoinReqsRaw =
      (Array.isArray(remote?.joinRequests) && remote.joinRequests) ||
      (Array.isArray(remote?.pendingParticipants) && remote.pendingParticipants) ||
      (Array.isArray(remote?.join_requests) && remote.join_requests) ||
      [];
    let joinRequests: GrupoJoinRequest[] = inlineJoinReqsRaw
      .map((item: any) => {
        const jidVal = String(item?.jid || item?.participant || item?.id || "").trim();
        const digits = String(item?.phone || item?.numero || jidVal.split("@")[0] || "").replace(/\D/g, "");
        return {
          jid: jidVal || (digits ? `${digits}@s.whatsapp.net` : ""),
          numero: digits ? `+${digits}` : null,
          nome: item?.name || item?.nome || item?.pushName || null,
          requestedAt: item?.requestedAt || item?.timestamp || null,
        };
      })
      .filter((r: GrupoJoinRequest) => Boolean(r.jid));

    if (
      joinRequests.length === 0 &&
      selfIsAdmin !== false &&
      activeInst &&
      (activeInst.status === "connected" || activeInst.status === "open")
    ) {
      joinRequests = await dapiListGroupJoinRequests(activeInst.instance_name, data.jid, activeInst.instance_token);
    }

    const prefs = await loadGroupPreferencesServer(supabaseAdmin, companyId);
    const grpPref = prefs.groups[data.jid];

    return {
      jid: data.jid,
      nome,
      foto_url,
      participantes,
      ultima_em: row?.ultima_em ?? null,
      instance_id: primaryInstId,
      instance_ids: Array.from(memberInstanceIds),
      descricao: remote?.description || remote?.desc || null,
      announce: typeof remote?.announce === "boolean" ? remote.announce : undefined,
      locked: typeof remote?.locked === "boolean" ? remote.locked : typeof remote?.restrict === "boolean" ? remote.restrict : undefined,
      muted: Boolean(grpPref?.muted),
      whatsappMutedUntil: grpPref?.whatsappMutedUntil ?? null,
      hidden: Boolean(grpPref?.hidden),
      readOnly: Boolean(grpPref?.readOnly),
      selfIsAdmin,
      joinRequests,
      lista,
    };
  });

/** Cria um novo grupo no WhatsApp via D-API e registra no banco. */
export const criarGrupoWhatsapp = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      nome: z.string().min(1).max(100),
      participantes: z.array(z.string().min(6).max(64)).min(1).max(1024),
      descricao: z.string().max(512).optional(),
    }),
  )
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyIdCached(supabase, userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(supabase, companyId, userId, "conexao.manage");
    const { assertCompanyCanWrite } = await import("./billing/access.server");
    await assertCompanyCanWrite(companyId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: company } = await supabaseAdmin
      .from("company")
      .select("grupos_ativos")
      .eq("id", companyId)
      .maybeSingle();
    if (!(company as any)?.grupos_ativos) throw new Error("Grupos não estão habilitados nesta conta.");

    const inst = await instanciaDapi(supabaseAdmin, companyId);
    if (!inst || (inst.status !== "connected" && inst.status !== "open")) {
      throw new Error("Nenhuma conexão WhatsApp QR Code conectada para criar grupo.");
    }

    const { dapiCreateGroup } = await import("./dapi.server");
    const created = await dapiCreateGroup(
      inst.instance_name,
      { name: data.nome, participants: data.participantes, description: data.descricao },
      inst.instance_token,
    );
    const jid = normalizeGroupJid(created);
    if (!jid) throw new Error("D-API não retornou o identificador do grupo criado.");

    const nowIso = new Date().toISOString();
    await (supabaseAdmin as any).from("whatsapp_grupo").upsert(
      {
        company_id: companyId,
        instance_id: inst.id,
        jid,
        nome: data.nome.trim(),
        foto_url: normalizeGroupPhoto(created),
        participantes: data.participantes.length + 1,
        ultima_em: nowIso,
        updated_at: nowIso,
      },
      { onConflict: "company_id,jid" },
    );

    return { ok: true, jid, nome: data.nome.trim() };
  });

/** Adiciona, remove, promove ou rebaixa participantes em um grupo. */
export const gerenciarParticipanteGrupo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      jid: z.string().min(5).max(128),
      action: z.enum(["add", "remove", "promote", "demote"]),
      participantes: z.array(z.string().min(5).max(64)).min(1).max(1024),
    }),
  )
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyIdCached(supabase, userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(supabase, companyId, userId, "conexao.manage");
    const { assertCompanyCanWrite } = await import("./billing/access.server");
    await assertCompanyCanWrite(companyId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: grpRow } = await (supabaseAdmin as any)
      .from("whatsapp_grupo")
      .select("instance_id")
      .eq("company_id", companyId)
      .eq("jid", data.jid)
      .maybeSingle();

    const inst = await instanciaDapi(supabaseAdmin, companyId, grpRow?.instance_id);
    if (!inst || (inst.status !== "connected" && inst.status !== "open")) {
      throw new Error("Conexão WhatsApp desconectada.");
    }

    const { dapiManageGroupParticipants } = await import("./dapi.server");
    await dapiManageGroupParticipants(
      inst.instance_name,
      data.jid,
      { action: data.action, participants: data.participantes },
      inst.instance_token,
    );
    return { ok: true };
  });

/** Obtém ou revoga o link de convite de um grupo. */
export const linkConviteGrupo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ jid: z.string().min(5).max(128), revogar: z.boolean().optional() }))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyIdCached(supabase, userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(supabase, companyId, userId, "conexao.manage");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: grpRow } = await (supabaseAdmin as any)
      .from("whatsapp_grupo")
      .select("instance_id")
      .eq("company_id", companyId)
      .eq("jid", data.jid)
      .maybeSingle();

    const inst = await instanciaDapi(supabaseAdmin, companyId, grpRow?.instance_id);
    if (!inst || (inst.status !== "connected" && inst.status !== "open")) {
      throw new Error("Conexão WhatsApp desconectada.");
    }

    const { dapiRevokeGroupInvite, dapiGetGroupInvite } = await import("./dapi.server");
    const link = data.revogar
      ? await dapiRevokeGroupInvite(inst.instance_name, data.jid, inst.instance_token)
      : await dapiGetGroupInvite(inst.instance_name, data.jid, inst.instance_token);

    if (!link) throw new Error("Não foi possível obter o link de convite deste grupo.");
    return { ok: true, link };
  });

/** Atualiza configurações ou metadados do grupo (apenas admins, nome, descrição). */
export const atualizarConfigGrupo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      jid: z.string().min(5).max(128),
      announce: z.boolean().optional(),
      locked: z.boolean().optional(),
      nome: z.string().min(1).max(100).optional(),
      descricao: z.string().max(512).optional(),
    }),
  )
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyIdCached(supabase, userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(supabase, companyId, userId, "conexao.manage");
    const { assertCompanyCanWrite } = await import("./billing/access.server");
    await assertCompanyCanWrite(companyId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: grpRow } = await (supabaseAdmin as any)
      .from("whatsapp_grupo")
      .select("instance_id")
      .eq("company_id", companyId)
      .eq("jid", data.jid)
      .maybeSingle();

    const inst = await instanciaDapi(supabaseAdmin, companyId, grpRow?.instance_id);
    if (!inst || (inst.status !== "connected" && inst.status !== "open")) {
      throw new Error("Conexão WhatsApp desconectada.");
    }

    const { dapiUpdateGroupSettings, dapiUpdateGroupMeta } = await import("./dapi.server");
    if (data.announce !== undefined || data.locked !== undefined) {
      await dapiUpdateGroupSettings(
        inst.instance_name,
        data.jid,
        {
          ...(data.announce !== undefined ? { announce: data.announce } : {}),
          ...(data.locked !== undefined ? { locked: data.locked } : {}),
        },
        inst.instance_token,
      );
    }

    if (data.nome !== undefined || data.descricao !== undefined) {
      await dapiUpdateGroupMeta(
        inst.instance_name,
        data.jid,
        {
          ...(data.nome !== undefined ? { name: data.nome } : {}),
          ...(data.descricao !== undefined ? { description: data.descricao } : {}),
        },
        inst.instance_token,
      );
      if (data.nome !== undefined) {
        await (supabaseAdmin as any)
          .from("whatsapp_grupo")
          .update({ nome: data.nome.trim(), updated_at: new Date().toISOString() })
          .eq("company_id", companyId)
          .eq("jid", data.jid);
      }
    }

    return { ok: true };
  });

/** Atualiza a foto de perfil de um grupo via D-API (URL HTTPS ou Data URI base64). */
export const atualizarFotoGrupo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      jid: z.string().min(5).max(128),
      picture: z.string().min(10).max(4_500_000),
    }),
  )
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyIdCached(supabase, userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(supabase, companyId, userId, "conexao.manage");
    const { assertCompanyCanWrite } = await import("./billing/access.server");
    await assertCompanyCanWrite(companyId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: grpRow } = await (supabaseAdmin as any)
      .from("whatsapp_grupo")
      .select("instance_id")
      .eq("company_id", companyId)
      .eq("jid", data.jid)
      .maybeSingle();

    const inst = await instanciaDapi(supabaseAdmin, companyId, grpRow?.instance_id);
    if (!inst || (inst.status !== "connected" && inst.status !== "open")) {
      throw new Error("Conexão WhatsApp desconectada.");
    }

    const { dapiUpdateGroupPicture, dapiGetGroupInfo } = await import("./dapi.server");
    await dapiUpdateGroupPicture(inst.instance_name, data.jid, data.picture, inst.instance_token);

    let updatedFotoUrl: string | null = data.picture.startsWith("http") ? data.picture.trim() : null;
    try {
      const refreshed = await dapiGetGroupInfo(inst.instance_name, data.jid, inst.instance_token);
      const remoteFoto = normalizeGroupPhoto(refreshed);
      if (remoteFoto) updatedFotoUrl = remoteFoto;
    } catch {
      /* mejor esfuerzo */
    }

    if (updatedFotoUrl) {
      await (supabaseAdmin as any)
        .from("whatsapp_grupo")
        .update({ foto_url: updatedFotoUrl, updated_at: new Date().toISOString() })
        .eq("company_id", companyId)
        .eq("jid", data.jid);
    }

    return { ok: true, foto_url: updatedFotoUrl };
  });

/** Aprueba o rechaza solicitudes pendientes de ingreso a un grupo. */
export const gerenciarSolicitacoesGrupo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      jid: z.string().min(5).max(128),
      action: z.enum(["approve", "reject"]),
      participantes: z.array(z.string().min(5).max(64)).min(1).max(1024),
    }),
  )
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyIdCached(supabase, userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(supabase, companyId, userId, "conexao.manage");
    const { assertCompanyCanWrite } = await import("./billing/access.server");
    await assertCompanyCanWrite(companyId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: grpRow } = await (supabaseAdmin as any)
      .from("whatsapp_grupo")
      .select("instance_id")
      .eq("company_id", companyId)
      .eq("jid", data.jid)
      .maybeSingle();

    const inst = await instanciaDapi(supabaseAdmin, companyId, grpRow?.instance_id);
    if (!inst || (inst.status !== "connected" && inst.status !== "open")) {
      throw new Error("Conexão WhatsApp desconectada.");
    }

    const normalized = data.participantes
      .map((p) => (p.includes("@") ? p.trim() : p.replace(/\D/g, "")))
      .filter((p) => p.length >= 6);
    if (normalized.length === 0) {
      throw new Error("Número de participante inválido.");
    }

    const { dapiHandleGroupJoinRequests } = await import("./dapi.server");
    await dapiHandleGroupJoinRequests(
      inst.instance_name,
      data.jid,
      data.action,
      normalized,
      inst.instance_token,
    );

    return { ok: true };
  });

/** Retorna preferências globais e por grupo da empresa. */
export const getGroupPreferences = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<CompanyGroupPreferences> => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyIdCached(supabase, userId);
    const [{ supabaseAdmin }, { loadGroupPreferencesServer }] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./group-prefs.server"),
    ]);
    return loadGroupPreferencesServer(supabaseAdmin, companyId);
  });

/** Salva preferências globais de grupos (silenciar notificações de grupos e captura por conexão). */
export const saveGlobalGroupPreferences = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      silenceGroupNotifications: z.boolean().optional(),
      instanceId: z.string().max(64).optional(),
      instanceGroupsEnabled: z.boolean().optional(),
    }),
  )
  .handler(async ({ context, data }): Promise<CompanyGroupPreferences> => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyIdCached(supabase, userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(
      supabase,
      companyId,
      userId,
      "conexao.manage",
      "Sem permissão para alterar configurações de grupos.",
    );

    const [{ loadGroupPreferencesServer, saveGroupPrefRowServer }, { dapiSetIgnoreSettings }] = await Promise.all([
      import("./group-prefs.server"),
      import("./dapi.server"),
    ]);
    const current = await loadGroupPreferencesServer(supabaseAdmin, companyId);
    const nextDisabled = new Set(current.disabledInstanceIds);
    if (data.instanceId && data.instanceGroupsEnabled !== undefined) {
      if (data.instanceGroupsEnabled) nextDisabled.delete(data.instanceId);
      else nextDisabled.add(data.instanceId);
    }

    const nextGlobal = {
      silenceGroupNotifications:
        data.silenceGroupNotifications !== undefined
          ? data.silenceGroupNotifications
          : current.silenceGroupNotifications,
      disabledInstanceIds: Array.from(nextDisabled),
    };

    await saveGroupPrefRowServer(supabaseAdmin, companyId, userId, GRP_PREF_GLOBAL_KEY, nextGlobal);

    if (data.instanceId && data.instanceGroupsEnabled !== undefined) {
      const [{ data: company }, { data: inst }] = await Promise.all([
        supabaseAdmin.from("company").select("grupos_ativos").eq("id", companyId).maybeSingle(),
        (supabaseAdmin as any)
          .from("whatsapp_instances")
          .select("id,instance_name,instance_token,status,paused")
          .eq("company_id", companyId)
          .eq("id", data.instanceId)
          .maybeSingle(),
      ]);
      const globalOn = Boolean((company as any)?.grupos_ativos);
      if (inst?.instance_name) {
        try {
          await dapiSetIgnoreSettings(
            inst.instance_name,
            {
              ignoreGroups: !globalOn || !data.instanceGroupsEnabled,
              ignoreStatus: true,
            },
            inst.instance_token,
          );
        } catch {}
        if (globalOn && data.instanceGroupsEnabled && (inst.status === "connected" || inst.status === "open") && !inst.paused) {
          try {
            await sincronizarGruposInternal(supabaseAdmin, companyId);
          } catch {}
        }
      }
    }

    return {
      ...current,
      ...nextGlobal,
    };
  });

/** Atualiza preferências no CRM para um grupo específico (silenciar, ocultar do inbox, solo lectura). */
export const saveGroupPreference = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      jid: z.string().min(5).max(128),
      muted: z.boolean().optional(),
      hidden: z.boolean().optional(),
      readOnly: z.boolean().optional(),
      whatsappMutedUntil: z.string().max(64).nullable().optional(),
    }),
  )
  .handler(async ({ context, data }): Promise<CompanyGroupPreferences> => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyIdCached(supabase, userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(
      supabase,
      companyId,
      userId,
      "conexao.manage",
      "Sem permissão para alterar configurações de grupos.",
    );
    const [{ supabaseAdmin }, { loadGroupPreferencesServer, deleteGroupPrefRowServer, saveGroupPrefRowServer }] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./group-prefs.server"),
    ]);
    const current = await loadGroupPreferencesServer(supabaseAdmin, companyId);
    const existing = current.groups[data.jid] ?? {};
    const merged = normalizeGroupPrefEntry({
      ...existing,
      ...(data.muted !== undefined ? { muted: data.muted } : {}),
      ...(data.hidden !== undefined ? { hidden: data.hidden } : {}),
      ...(data.readOnly !== undefined ? { readOnly: data.readOnly } : {}),
      ...(data.whatsappMutedUntil !== undefined ? { whatsappMutedUntil: data.whatsappMutedUntil } : {}),
    });

    const key = `${GRP_PREF_PREFIX}${data.jid}`;
    if (!merged.muted && !merged.hidden && !merged.readOnly && !merged.whatsappMutedUntil) {
      await deleteGroupPrefRowServer(supabaseAdmin, companyId, key);
      const nextGroups = { ...current.groups };
      delete nextGroups[data.jid];
      return { ...current, groups: nextGroups };
    }

    await saveGroupPrefRowServer(supabaseAdmin, companyId, userId, key, merged);
    return {
      ...current,
      groups: {
        ...current.groups,
        [data.jid]: merged,
      },
    };
  });

/** Silencia ou reativa o grupo diretamente no WhatsApp (D-API) e espelha nas preferências do CRM. */
export const silenciarGrupoWhatsapp = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      jid: z.string().min(5).max(128),
      mute: z.boolean(),
      durationSeconds: z.number().int().min(0).max(31_622_400).optional(),
    }),
  )
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyIdCached(supabase, userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(
      supabase,
      companyId,
      userId,
      "conexao.manage",
      "Sem permissão para silenciar grupos.",
    );
    const [{ supabaseAdmin }, { dapiMuteChat }, { loadGroupPreferencesServer, saveGroupPrefRowServer }] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./dapi.server"),
      import("./group-prefs.server"),
    ]);

    const { data: grpRow } = await (supabaseAdmin as any)
      .from("whatsapp_grupo")
      .select("instance_id")
      .eq("company_id", companyId)
      .eq("jid", data.jid)
      .maybeSingle();

    const inst = await instanciaDapi(supabaseAdmin, companyId, grpRow?.instance_id);
    if (!inst || (inst.status !== "connected" && inst.status !== "open")) {
      throw new Error("Conexão WhatsApp desconectada.");
    }

    await dapiMuteChat(
      inst.instance_name,
      data.jid,
      { mute: data.mute, durationSeconds: data.durationSeconds },
      inst.instance_token,
    );

    const whatsappMutedUntil = !data.mute
      ? null
      : data.durationSeconds && data.durationSeconds > 0
        ? new Date(Date.now() + data.durationSeconds * 1000).toISOString()
        : "forever";

    const current = await loadGroupPreferencesServer(supabaseAdmin, companyId);
    const existing = current.groups[data.jid] ?? {};
    const merged = normalizeGroupPrefEntry({
      ...existing,
      muted: data.mute,
      whatsappMutedUntil,
    });
    await saveGroupPrefRowServer(supabaseAdmin, companyId, userId, `${GRP_PREF_PREFIX}${data.jid}`, merged);

    return {
      ok: true,
      prefs: {
        ...current,
        groups: { ...current.groups, [data.jid]: merged },
      },
    };
  });

/** Sai do grupo no WhatsApp via D-API e remove o registro local do CRM. */
export const sairDoGrupo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ jid: z.string().min(5).max(128) }))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyIdCached(supabase, userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(supabase, companyId, userId, "conexao.manage");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: grpRow } = await (supabaseAdmin as any)
      .from("whatsapp_grupo")
      .select("instance_id")
      .eq("company_id", companyId)
      .eq("jid", data.jid)
      .maybeSingle();

    const inst = await instanciaDapi(supabaseAdmin, companyId, grpRow?.instance_id);
    if (!inst || (inst.status !== "connected" && inst.status !== "open")) {
      throw new Error("Conexão WhatsApp desconectada.");
    }

    const [{ dapiLeaveGroup }, { deleteGroupPrefRowServer }] = await Promise.all([
      import("./dapi.server"),
      import("./group-prefs.server"),
    ]);
    await dapiLeaveGroup(inst.instance_name, data.jid, inst.instance_token);
    await Promise.allSettled([
      (supabaseAdmin as any)
        .from("whatsapp_grupo")
        .delete()
        .eq("company_id", companyId)
        .eq("jid", data.jid),
      deleteGroupPrefRowServer(supabaseAdmin, companyId, `${GRP_PREF_PREFIX}${data.jid}`),
    ]);

    return { ok: true };
  });

/** Lista contatos/leads do CRM com telefone válido para adicionar rapidamente a grupos. */
export const buscarContatosParaGrupo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ search: z.string().max(100).optional() }))
  .handler(async ({ context, data }): Promise<Array<{ numero: string; nome: string | null }>> => {
    const { supabase, userId } = context;
    const companyId = await resolveCompanyIdCached(supabase, userId);
    const { assertPermission } = await import("./permissions.server");
    await assertPermission(supabase, companyId, userId, "conexao.manage");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const q = (typeof data?.search === "string" ? data.search : "").trim();
    let query = (supabaseAdmin as any)
      .from("crm_cards")
      .select("numero, nome")
      .eq("company_id", companyId)
      .not("numero", "is", null)
      .order("ultima_em", { ascending: false, nullsFirst: false })
      .limit(80);

    if (q) {
      const safe = q.replace(/[,()*]/g, " ").trim().replace(/[\\%_]/g, (m: string) => `\\${m}`);
      if (safe) {
        query = query.or(`nome.ilike.%${safe}%,numero.ilike.%${safe}%`);
      }
    }

    const { data: rows } = await query;
    const seen = new Set<string>();
    const out: Array<{ numero: string; nome: string | null }> = [];
    for (const r of rows ?? []) {
      const rawNum = String(r?.numero || "").trim();
      if (!rawNum || rawNum.includes("@g.us")) continue;
      const digits = rawNum.replace(/\D/g, "");
      if (digits.length < 8 || seen.has(digits)) continue;
      seen.add(digits);
      out.push({ numero: digits, nome: r?.nome || null });
    }
    return out;
  });
