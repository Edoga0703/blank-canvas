import {
  EMPTY_GROUP_PREFERENCES,
  GRP_PREF_GLOBAL_KEY,
  GRP_PREF_PREFIX,
  normalizeGroupPrefEntry,
  type CompanyGroupPreferences,
  type GroupMuteEntry,
} from "./group-prefs";

/**
 * Loads company group settings & per-group mute/hide/readOnly preferences stored in
 * chat_internal_notes without requiring separate schema migrations.
 */
export async function loadGroupPreferencesServer(
  supabaseAdmin: any,
  companyId: string,
): Promise<CompanyGroupPreferences> {
  const result: CompanyGroupPreferences = {
    silenceGroupNotifications: false,
    disabledInstanceIds: [],
    groups: {},
  };

  try {
    const { data: rows } = await supabaseAdmin
      .from("chat_internal_notes")
      .select("numero, body, created_at")
      .eq("company_id", companyId)
      .like("numero", `${GRP_PREF_PREFIX}%`)
      .order("created_at", { ascending: true })
      .limit(500);

    for (const row of rows ?? []) {
      const key = String(row?.numero || "");
      let parsed: any = null;
      try {
        parsed = JSON.parse(String(row?.body || ""));
      } catch {
        continue;
      }
      if (!parsed || typeof parsed !== "object") continue;

      if (key === GRP_PREF_GLOBAL_KEY) {
        result.silenceGroupNotifications = Boolean(parsed.silenceGroupNotifications);
        result.disabledInstanceIds = Array.isArray(parsed.disabledInstanceIds)
          ? Array.from(new Set(parsed.disabledInstanceIds.map(String).filter(Boolean)))
          : [];
      } else if (key.startsWith(GRP_PREF_PREFIX)) {
        const jid = key.slice(GRP_PREF_PREFIX.length);
        if (jid) {
          result.groups[jid] = normalizeGroupPrefEntry(parsed);
        }
      }
    }
  } catch {
    return { ...EMPTY_GROUP_PREFERENCES };
  }

  return result;
}

export async function saveGroupPrefRowServer(
  supabaseAdmin: any,
  companyId: string,
  actorUserId: string,
  keyNumero: string,
  payload: Record<string, any> | GroupMuteEntry,
): Promise<void> {
  await supabaseAdmin
    .from("chat_internal_notes")
    .delete()
    .eq("company_id", companyId)
    .eq("numero", keyNumero);

  const body = JSON.stringify(payload);
  const { error } = await supabaseAdmin.from("chat_internal_notes").insert({
    company_id: companyId,
    numero: keyNumero,
    author_id: actorUserId,
    author_name: "__system__",
    body,
    mentioned_user_ids: [],
  });
  if (error) throw new Error(error.message);
}

export async function deleteGroupPrefRowServer(
  supabaseAdmin: any,
  companyId: string,
  keyNumero: string,
): Promise<void> {
  await supabaseAdmin
    .from("chat_internal_notes")
    .delete()
    .eq("company_id", companyId)
    .eq("numero", keyNumero);
}

/** Checks if both company groups flag and specific instance are enabled. */
export async function isGroupInstanceEnabledServer(
  supabaseAdmin: any,
  companyId: string,
  instanceId?: string | null,
): Promise<boolean> {
  const { data: co } = await supabaseAdmin
    .from("company")
    .select("grupos_ativos")
    .eq("id", companyId)
    .maybeSingle();
  if (!Boolean((co as any)?.grupos_ativos)) return false;
  if (!instanceId) return true;
  const prefs = await loadGroupPreferencesServer(supabaseAdmin, companyId);
  return !prefs.disabledInstanceIds.includes(instanceId);
}
