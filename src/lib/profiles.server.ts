/**
 * Garante que o usuário em auth.users possua registro correspondente em public.profiles
 * antes de qualquer inserção em public.company_user (FK company_user_user_id_profiles_fkey).
 */
export async function ensureUserProfile(
  supabaseAdmin: any,
  userId: string,
  fallback?: { email?: string | null; nome?: string | null },
): Promise<void> {
  if (!userId) return;

  const { data: existing } = await supabaseAdmin
    .from("profiles")
    .select("user_id")
    .eq("user_id", userId)
    .maybeSingle();

  if (existing?.user_id) return;

  let email = fallback?.email ?? null;
  let nome = fallback?.nome ?? null;

  try {
    const { data: authRes } = await supabaseAdmin.auth.admin.getUserById(userId);
    const authUser = authRes?.user;
    if (authUser) {
      if (!email) email = authUser.email ?? null;
      const meta = (authUser.user_metadata || {}) as Record<string, any>;
      if (!nome) {
        nome =
          meta.full_name ||
          meta.name ||
          meta.nome_completo ||
          meta.nome ||
          (email ? email.split("@")[0] : null);
      }
    }
  } catch {
    /* fallback seguro caso auth.admin falhe */
  }

  const displayName = (nome || (email ? email.split("@")[0] : null) || "Usuário").trim().slice(0, 120);

  const { error } = await supabaseAdmin
    .from("profiles")
    .upsert(
      {
        user_id: userId,
        email,
        nome: displayName,
        nome_completo: displayName,
      },
      { onConflict: "user_id", ignoreDuplicates: true },
    );

  if (error) {
    console.warn(`[ensureUserProfile] Falha ao criar profile para ${userId}:`, error.message);
  }
}
