import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { parseBrPhone } from "@/lib/br-phone";

export type SignupWelcomeConfig = {
  enabled: boolean;
  company_id: string | null;
  mensagem: string;
};

export const DEFAULT_WELCOME_MESSAGE =
  "Olá {nome}! 👋 Aqui é o Capiconversa. Sua conta foi criada com sucesso. Qualquer dúvida, é só responder por aqui que a gente te ajuda a começar.";

function renderMessage(tpl: string, vars: { nome: string; email: string; telefone: string }) {
  let out = tpl || DEFAULT_WELCOME_MESSAGE;
  for (const [k, v] of Object.entries(vars)) {
    out = out.replaceAll(`{{${k}}}`, () => v || "").replaceAll(`{${k}}`, () => v || "");
  }
  // variáveis das réguas que não se aplicam no cadastro
  return out.replace(/\{\{?\s*(plano|dias|empresa)\s*\}?\}/g, "").trim();
}

/**
 * Fonte única: a régua "boas_vindas" do CRM Admin.
 * Liga/desliga e texto vêm de `admin_automation`; o envio usa a conexão do
 * workspace interno (Capiversa Admin).
 */
async function loadConfig(): Promise<SignupWelcomeConfig> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const [{ data: regua }, { data: interna }] = await Promise.all([
    (supabaseAdmin as any)
      .from("admin_automation")
      .select("ativo, template")
      .eq("trigger_key", "boas_vindas")
      .maybeSingle(),
    (supabaseAdmin as any).from("company").select("id").eq("is_internal", true).limit(1).maybeSingle(),
  ]);
  return {
    enabled: !!regua?.ativo,
    company_id: interna?.id ?? null,
    mensagem: regua?.template || DEFAULT_WELCOME_MESSAGE,
  };
}

async function assertSuper(supabase: any, userId: string) {
  const { data } = await supabase.from("user_roles").select("role").eq("user_id", userId);
  if (!(data ?? []).some((r: any) => r.role === "super_admin")) throw new Error("Acesso restrito.");
}

/** Envia a mensagem de boas-vindas. Nunca lança para o cliente: sempre registra o resultado. */
export const sendSignupWelcome = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { nome?: string; email?: string; telefone: string; userId?: string | null }) => d)
  .handler(async ({ context, data }) => {
    if (data.userId && data.userId !== context.userId) {
      throw new Error("Acesso negado.");
    }
    const effectiveUserId = context.userId;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const nome = (typeof data.nome === "string" ? data.nome : "").replace(/[\r\n]+/g, " ").trim().slice(0, 80);
    const email = (typeof data.email === "string" ? data.email : "").replace(/[\r\n]+/g, " ").trim().slice(0, 160);
    const parsed = parseBrPhone(typeof data.telefone === "string" ? data.telefone : String(data.telefone ?? ""));
    const telefone = parsed.numero;
    const log = async (status: string, erro?: string) => {
      await (supabaseAdmin as any).from("signup_welcome_log").insert({
        user_id: effectiveUserId,
        email: email || null,
        nome: nome || null,
        telefone: telefone || (data.telefone ?? null),
        status,
        erro: erro ?? null,
      });
    };

    try {
      if (!parsed.valid || !telefone) {
        await log("invalido", parsed.reason || "Número inválido");
        return { ok: false as const, reason: "numero_invalido" };
      }

      const cfg = await loadConfig();
      if (!cfg.enabled || !cfg.company_id) {
        await log("desativado");
        return { ok: false as const, reason: "desativado" };
      }

      // Anti-abuso fail-closed atado à identidade (effectiveUserId = JWT):
      // destino é o telefone do perfil; sem telefone no perfil, não envia.
      const { data: profileRow, error: profileErr } = await (supabaseAdmin as any)
        .from("profiles")
        .select("telefone, nome, email")
        .eq("user_id", effectiveUserId)
        .maybeSingle();
      if (profileErr) {
        await log("falha", `profiles.select: ${profileErr.message}`);
        return { ok: false as const, reason: "erro" };
      }
      const profileParsed = profileRow?.telefone ? parseBrPhone(String(profileRow.telefone)) : null;
      if (!profileParsed?.valid || !profileParsed.numero) {
        await log("bloqueado", "Sem telefone válido no perfil do usuário");
        return { ok: false as const, reason: "telefone_nao_cadastrado" };
      }
      const destino = profileParsed.numero;
      if (destino !== telefone) {
        await log("bloqueado", "Telefone diverge do perfil do usuário");
        return { ok: false as const, reason: "telefone_divergente" };
      }
      const nomeFinal = String(profileRow?.nome || nome).replace(/[\r\n]+/g, " ").trim().slice(0, 80);
      const emailFinal = String(profileRow?.email || email).replace(/[\r\n]+/g, " ").trim().slice(0, 160);

      const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const [{ data: userSent }, { count: userAttempts24h }, { data: recent }] = await Promise.all([
        (supabaseAdmin as any)
          .from("signup_welcome_log")
          .select("id")
          .eq("user_id", effectiveUserId)
          .in("status", ["pendente", "enviado"])
          .limit(1),
        (supabaseAdmin as any)
          .from("signup_welcome_log")
          .select("id", { count: "exact", head: true })
          .eq("user_id", effectiveUserId)
          .in("status", ["pendente", "enviado", "falha", "bloqueado"])
          .gte("created_at", since),
        (supabaseAdmin as any)
          .from("signup_welcome_log")
          .select("id")
          .eq("telefone", destino)
          .eq("status", "enviado")
          .gte("created_at", since)
          .limit(1),
      ]);
      if ((userSent ?? []).length || (recent ?? []).length) {
        return { ok: true as const, reason: "duplicado" };
      }
      if ((userAttempts24h ?? 0) >= 3) {
        return { ok: false as const, reason: "limite_excedido" };
      }

      const { getActiveInstance, waSendText } = await import("@/lib/wa-dispatch.server");
      const inst = await getActiveInstance(cfg.company_id);
      if (!inst) {
        await log("falha", "Nenhuma conexão de WhatsApp ativa na empresa configurada.");
        return { ok: false as const, reason: "sem_conexao" };
      }

      // Reserva atômica ANTES do envio: os índices únicos parciais
      // (user_id / telefone WHERE status IN ('pendente','enviado')) fazem
      // exatamente um processo ganhar; 23505 = já reservado/enviado.
      const { data: claim, error: claimErr } = await (supabaseAdmin as any)
        .from("signup_welcome_log")
        .insert({
          user_id: effectiveUserId,
          email: emailFinal || null,
          nome: nomeFinal || null,
          telefone: destino,
          status: "pendente",
          erro: null,
        })
        .select("id")
        .single();
      if (claimErr) {
        if (claimErr.code === "23505") return { ok: true as const, reason: "duplicado" };
        console.error("[signup-welcome] claim falhou:", claimErr.message);
        return { ok: false as const, reason: "erro" };
      }

      try {
        await waSendText(inst, destino, renderMessage(cfg.mensagem, { nome: nomeFinal, email: emailFinal, telefone: destino }));
      } catch (sendErr: any) {
        await (supabaseAdmin as any)
          .from("signup_welcome_log")
          .update({ status: "falha", erro: String(sendErr?.message || sendErr).slice(0, 500) })
          .eq("id", claim.id)
          .eq("status", "pendente");
        return { ok: false as const, reason: "erro" };
      }
      const { error: doneErr } = await (supabaseAdmin as any)
        .from("signup_welcome_log")
        .update({ status: "enviado" })
        .eq("id", claim.id)
        .eq("status", "pendente");
      if (doneErr) {
        // Mensagem já saiu; a linha 'pendente' continua bloqueando reenvio (fail-closed).
        console.error("[signup-welcome] transição para enviado falhou:", doneErr.message);
      }
      return { ok: true as const };    } catch (e: any) {
      try { await log("falha", String(e?.message || e).slice(0, 500)); } catch {}
      return { ok: false as const, reason: "erro" };
    }
  });

export const getSignupWelcomeConfig = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertSuper(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const cfg = await loadConfig();
    const { data: conns } = await (supabaseAdmin as any)
      .from("whatsapp_instances")
      .select("company_id, instance_name, status, company:company(nome)")
      .in("status", ["connected", "open"]);
    const conexoes = (conns ?? []).map((c: any) => ({
      company_id: c.company_id,
      nome: c.company?.nome || c.instance_name,
    }));
    return { config: cfg, conexoes };
  });

export const testSignupWelcome = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { telefone: string; nome?: string }) => d)
  .handler(async ({ context, data }) => {
    await assertSuper(context.supabase, context.userId);
    const cfg = await loadConfig();
    if (!cfg.company_id) throw new Error("Escolha a conexão de WhatsApp que fará o envio.");
    const parsed = parseBrPhone(typeof data.telefone === "string" ? data.telefone : String(data.telefone ?? ""));
    if (!parsed.valid) throw new Error(parsed.reason || "Número inválido");
    const { getActiveInstance, waSendText } = await import("@/lib/wa-dispatch.server");
    const inst = await getActiveInstance(cfg.company_id);
    if (!inst) throw new Error("Nenhuma conexão de WhatsApp ativa na empresa escolhida.");
    await waSendText(
      inst,
      parsed.numero,
      renderMessage(cfg.mensagem, { nome: data.nome || "Teste", email: "teste@capiconversa.com", telefone: parsed.numero }),
    );
    return { ok: true };
  });

export const listSignupWelcomeLogs = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertSuper(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await (supabaseAdmin as any)
      .from("signup_welcome_log")
      .select("id, nome, email, telefone, status, erro, created_at")
      .order("created_at", { ascending: false })
      .limit(30);
    return { logs: data ?? [] };
  });
