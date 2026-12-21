import { createFileRoute, redirect, useNavigate, Link, useSearch } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import { useStandalone } from "@/hooks/use-standalone";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { ArrowRight, CheckCircle2, Loader2, Mail, UserRound } from "lucide-react";
import { brand } from "@/config/brand";
import { AuthShell, PasswordField } from "@/components/auth-shell";
import { getRememberChoice, setRememberChoice } from "@/lib/session-persistence";
import { parseBrPhone } from "@/lib/br-phone";
import { sendSignupWelcome } from "@/lib/signup-welcome.functions";
import { InternationalPhoneInput } from "@/components/ui/international-phone-input";
import { useLanguage } from "@/lib/i18n/context";

type Search = {
  modo?: "login" | "signup";
  plano?: string;
  moeda?: "BRL" | "USD";
  ciclo?: "month" | "annual";
  next?: string;
  ref?: string;
};

function safeNext(v: unknown): string | undefined {
  if (typeof v !== "string" || !v.startsWith("/") || v.startsWith("//")) return undefined;
  return v;
}

export const Route = createFileRoute("/entrar")({
  ssr: false,
  head: () => ({ meta: [{ title: brand.name }] }),
  validateSearch: (s: Record<string, unknown>): Search => ({
    modo:
      s.modo === "signup" || s.modo === "registro" || (s.modo !== "login" && (s.ref || s.plano))
        ? "signup"
        : "login",
    plano: typeof s.plano === "string" ? s.plano : undefined,
    moeda: s.moeda === "USD" ? "USD" : s.moeda === "BRL" ? "BRL" : undefined,
    ciclo: s.ciclo === "annual" ? "annual" : s.ciclo === "month" ? "month" : undefined,
    next: safeNext(s.next),
    ref: typeof s.ref === "string" ? s.ref : undefined,
  }),
  beforeLoad: async ({ search }) => {
    try {
      const { data } = await supabase.auth.getUser();
      if (data?.user) {
        const dest = search.next ?? "/app/dashboard";
        throw redirect({ href: dest });
      }
    } catch (e) {
      const reason = e as { status?: number; to?: string; href?: string; headers?: Headers } | null;
      if (reason?.status === 307 || reason?.to || reason?.href || reason?.headers) throw e;
      console.warn("entrar beforeLoad check:", e);
    }
  },
  component: EntrarPage,
});

import { trackReferralClick } from "@/lib/partners.functions";

const emailSchema = z.string().email();

function EntrarPage() {
  const { t, language, currency } = useLanguage();
  const navigate = useNavigate();
  const search = useSearch({ from: "/entrar" }) as Search;
  const isStandalone = useStandalone();
  const mode = isStandalone ? "login" : (search.modo ?? "login");
  const setMode = (modo: "login" | "signup") => {
    void navigate({ to: "/entrar", search: { ...search, modo }, replace: true });
  };

  // Registra a abertura do link de indicação (uma vez por sessão/código).
  useEffect(() => {
    const code = search.ref;
    if (!code) return;
    const key = `ref_click_${code}`;
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, "1");
    } catch {
      /* sessionStorage indisponível */
    }
    void trackReferralClick({
      data: { codigo: code, referer: document.referrer || undefined },
    }).catch(() => {});
  }, [search.ref]);

  const [nome, setNome] = useState("");
  const [telefone, setTelefone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPwd, setShowPwd] = useState(false);
  const [showConfirmPwd, setShowConfirmPwd] = useState(false);
  const [loading, setLoading] = useState(false);
  const [signupSentTo, setSignupSentTo] = useState<string | null>(null);
  const [remember, setRemember] = useState(() => getRememberChoice());

  async function routeAfterAuth(referralCode?: string | null) {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return;

    if (search.next) {
      navigate({ href: search.next, replace: true });
      return;
    }

    const { data: roles } = await supabase.from("user_roles").select("role").eq("user_id", user.id);
    if (roles?.some((r) => r.role === "super_admin")) {
      navigate({ to: "/master/painel", replace: true });
      return;
    }

    // Identifica se o usuário já tem uma empresa vinculada
    const { data: cu } = await supabase
      .from("company_user")
      .select("company_id")
      .eq("user_id", user.id)
      .eq("ativo", true)
      .maybeSingle();

    // Process referral if exists AND user already has a company
    if (referralCode && cu?.company_id) {
      try {
        const { data: partner } = await supabase
          .from("parceiro")
          .select("id")
          .eq("codigo_indicacao", referralCode)
          .eq("status", "ativo")
          .maybeSingle();

        if (partner) {
          const { data: existing } = await supabase
            .from("parceiro_indicacao")
            .select("id")
            .eq("company_id", cu.company_id)
            .maybeSingle();

          if (!existing) {
            await supabase.from("parceiro_indicacao").insert({
              parceiro_id: partner.id,
              company_id: cu.company_id,
              status: "ativo",
            });
          }
        }
      } catch (e) {
        console.error("Referral linking failed:", e);
      }
    }

    // Opción A: usuario nuevo entra directo a /app/dashboard -> app.tsx provisiona la empresa en trial y abre onboarding.
    navigate({ href: "/app/dashboard", replace: true });
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    const v = emailSchema.safeParse(email);
    if (!v.success) return toast.error(t("auth.err_invalid_email", undefined, "Correo inválido"));
    if (!password)
      return toast.error(t("auth.err_password_required", undefined, "Ingresa tu contraseña."));
    setRememberChoice(remember);
    setLoading(true);

    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setLoading(false);
    if (error)
      return toast.error(
        t("auth.err_invalid_login", undefined, "Correo o contraseña incorrectos."),
      );
    toast.success(t("auth.welcome_back", undefined, "¡Bienvenido de nuevo!"));
    routeAfterAuth(search.ref);
  }

  async function handleSignup(e: React.FormEvent) {
    e.preventDefault();
    if (!nome.trim())
      return toast.error(t("auth.err_name_required", undefined, "Ingresa tu nombre."));
    const fone = parseBrPhone(telefone);
    if (!fone.valid) {
      return toast.error(
        t(
          "auth.err_whatsapp_invalid",
          undefined,
          "WhatsApp inválido: incluye el código de país (ej. +58, +57, +52, +1).",
        ),
      );
    }
    const v = emailSchema.safeParse(email);
    if (!v.success) return toast.error(t("auth.err_invalid_email", undefined, "Correo inválido"));
    if (scorePassword(password, t).score < 2) {
      return toast.error(
        t(
          "auth.err_password_weak",
          undefined,
          "Tu contraseña es muy débil. Usa al menos 8 caracteres con letras y números.",
        ),
      );
    }
    if (password !== confirmPassword)
      return toast.error(
        t("auth.err_passwords_mismatch", undefined, "Las contraseñas no coinciden."),
      );

    setRememberChoice(true);
    setLoading(true);

    const effectiveCurrency = search.moeda ?? (language === "pt" ? "BRL" : currency || "USD");

    const { data: signUpData, error: signUpErr } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          full_name: nome.trim(),
          telefone: fone.numero,
          selected_plan_slug: search.plano ?? null,
          preferred_currency: effectiveCurrency,
          preferred_language: language,
          referral_code: search.ref ?? null,
        },
        emailRedirectTo: window.location.origin + "/app/dashboard",
      },
    });

    if (signUpErr) {
      setLoading(false);
      const msg = (signUpErr.message || "").toLowerCase();
      if (msg.includes("already") || msg.includes("registered") || msg.includes("exists")) {
        setMode("login");
        toast.message(
          t("auth.err_account_exists", undefined, "Ya existe una cuenta con ese correo."),
          {
            description: t(
              "auth.err_account_exists_desc",
              undefined,
              "Inicia sesión para continuar.",
            ),
          },
        );
        return;
      }
      return toast.error(signUpErr.message);
    }

    const triggerSignupWelcome = (userId: string | null) => {
      void sendSignupWelcome({
        data: { nome: nome.trim(), email, telefone: fone.numero, userId },
      }).catch(() => {});
    };

    if (signUpData.session) {
      triggerSignupWelcome(signUpData.session.user?.id ?? signUpData.user?.id ?? null);
      setLoading(false);
      toast.success(t("auth.signup_success", undefined, "¡Cuenta creada!"));
      return routeAfterAuth(search.ref);
    }

    // Try immediate sign-in (auto-confirm scenarios)
    const { data: signInData, error: signInErr } = await supabase.auth.signInWithPassword({
      email,
      password,
    });
    setLoading(false);
    if (signInErr) {
      setSignupSentTo(email);
      return;
    }
    triggerSignupWelcome(signInData?.user?.id ?? signUpData.user?.id ?? null);
    toast.success(t("auth.signup_success", undefined, "¡Cuenta creada!"));
    routeAfterAuth(search.ref);
  }

  const isLogin = mode === "login";
  return (
    <AuthShell
      entry
      title={
        signupSentTo
          ? t("auth.verify_email")
          : isLogin
            ? t("auth.welcome_back")
            : t("auth.create_account")
      }
      subtitle={
        signupSentTo ? undefined : isLogin ? t("auth.login_subtitle") : t("auth.signup_subtitle")
      }
      beforeTitle={signupSentTo && <CheckCircle2 className="mb-4 size-10 text-emerald-700" />}
      footer={
        <p>
          {t("auth.terms_agree")} <Link to="/termos">{t("auth.terms_link")}</Link>{" "}
          {t("auth.and_word")} <Link to="/privacidade">{t("auth.privacy_link")}</Link>.
        </p>
      }
    >
      {signupSentTo ? (
        <div role="status" className="space-y-4 text-sm">
          <p>
            {t("auth.we_sent_link")} <strong className="break-all">{signupSentTo}</strong>
          </p>
          <p>{t("auth.check_spam")}</p>
          <Button
            type="button"
            onClick={() => {
              setSignupSentTo(null);
              setMode("login");
              setPassword("");
              setConfirmPassword("");
            }}
            className="access-primary"
          >
            {t("auth.go_to_login")}
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={async () => {
              setLoading(true);
              const { error } = await supabase.auth.resend({ type: "signup", email: signupSentTo });
              setLoading(false);
              if (error) return toast.error(t("auth.err_resend_failed"));
              toast.success(t("auth.resend_sent"));
            }}
            disabled={loading}
            className="w-full whitespace-normal text-sm"
          >
            {loading && <Loader2 className="size-4 animate-spin" />}
            {t("auth.resend_link")}
          </Button>
        </div>
      ) : (
        <>
          <form
            onSubmit={isLogin ? handleLogin : handleSignup}
            className={isLogin ? "access-login" : "access-signup"}
          >
            {!isLogin && (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="nome">{t("auth.name_label")}</Label>
                  <div className="access-input">
                    <UserRound size={17} aria-hidden="true" />
                    <Input
                      id="nome"
                      value={nome}
                      onChange={(e) => setNome(e.target.value)}
                      required
                      placeholder={t("auth.name_placeholder")}
                      autoComplete="name"
                    />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="telefone">{t("auth.whatsapp_label")}</Label>
                  <InternationalPhoneInput
                    id="telefone"
                    value={telefone}
                    onChange={setTelefone}
                    required
                  />
                  <p className="text-xs text-muted-foreground">{t("auth.whatsapp_welcome_hint")}</p>
                </div>
              </>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="email">{t("auth.email")}</Label>
              <div className="access-input">
                <Mail size={17} aria-hidden="true" />
                <Input
                  id="email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  placeholder={t("auth.email_placeholder")}
                  autoComplete="email"
                />
              </div>
            </div>
            <div className="space-y-2">
              <PasswordField
                id="pwd"
                label={t("auth.password")}
                value={password}
                onChange={setPassword}
                show={showPwd}
                toggle={() => setShowPwd((v) => !v)}
                placeholder={
                  isLogin
                    ? t("auth.password_your_placeholder")
                    : t("auth.password_create_placeholder")
                }
                autoComplete={isLogin ? "current-password" : "new-password"}
                rightSlot={isLogin && <Link to="/esqueci-senha">{t("auth.forgot_password")}</Link>}
              />
              {!isLogin && <PasswordStrength value={password} t={t} />}
            </div>
            {isLogin ? (
              <label className="access-remember">
                <input
                  type="checkbox"
                  checked={remember}
                  onChange={(e) => setRemember(e.target.checked)}
                />
                <span>
                  {t("auth.keep_connected")}
                  <small>
                    {remember ? t("auth.keep_connected_yes") : t("auth.keep_connected_no")}
                  </small>
                </span>
              </label>
            ) : (
              <PasswordField
                id="pwd2"
                label={t("auth.new_confirm")}
                value={confirmPassword}
                onChange={setConfirmPassword}
                show={showConfirmPwd}
                toggle={() => setShowConfirmPwd((v) => !v)}
                placeholder={t("auth.password_repeat_placeholder")}
                autoComplete="new-password"
              />
            )}
            <Button type="submit" disabled={loading} className="access-primary">
              {isLogin ? t("auth.enter") : t("auth.create_account")}
              {loading ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <ArrowRight aria-hidden="true" />
              )}
            </Button>
          </form>
          {!isStandalone && (
            <p className="access-switch">
              {isLogin ? t("auth.no_account") : t("auth.have_account")}{" "}
              <button
                type="button"
                disabled={loading}
                onClick={() => {
                  setMode(isLogin ? "signup" : "login");
                  setPassword("");
                  setConfirmPassword("");
                  setShowPwd(false);
                  setShowConfirmPwd(false);
                }}
              >
                {isLogin ? t("auth.create_account") : t("auth.sign_in")}
              </button>
            </p>
          )}
        </>
      )}
    </AuthShell>
  );
}

type PwCheck = { label: string; ok: boolean };
function scorePassword(
  pw: string,
  t: ReturnType<typeof useLanguage>["t"],
): { score: 0 | 1 | 2 | 3 | 4; checks: PwCheck[] } {
  const checks: PwCheck[] = [
    { label: t("auth.pw_min8", undefined, "Al menos 8 caracteres"), ok: pw.length >= 8 },
    { label: t("auth.pw_upper", undefined, "Letra mayúscula (A-Z)"), ok: /[A-Z]/.test(pw) },
    { label: t("auth.pw_lower", undefined, "Letra minúscula (a-z)"), ok: /[a-z]/.test(pw) },
    { label: t("auth.pw_number", undefined, "Número (0-9)"), ok: /\d/.test(pw) },
    { label: t("auth.pw_symbol", undefined, "Símbolo (!@#$...)"), ok: /[^A-Za-z0-9]/.test(pw) },
  ];
  const passed = checks.filter((c) => c.ok).length;
  let score: 0 | 1 | 2 | 3 | 4 = 0;
  if (pw.length === 0) score = 0;
  else if (passed <= 2) score = 1;
  else if (passed === 3) score = 2;
  else if (passed === 4) score = 3;
  else score = 4;
  return { score, checks };
}

function PasswordStrength({ value, t }: { value: string; t: ReturnType<typeof useLanguage>["t"] }) {
  const { score, checks } = scorePassword(value, t);
  const labels = [
    "",
    t("auth.pw_very_weak", undefined, "Muy débil"),
    t("auth.pw_weak", undefined, "Débil"),
    t("auth.pw_good", undefined, "Buena"),
    t("auth.pw_strong", undefined, "Fuerte"),
  ];
  const colors = ["bg-gray-200", "bg-red-500", "bg-orange-500", "bg-yellow-500", "bg-emerald-500"];
  const textColors = [
    "text-gray-500",
    "text-red-600",
    "text-orange-600",
    "text-yellow-700",
    "text-emerald-600",
  ];
  if (!value) return null;
  return (
    <div className="space-y-2">
      <div className="flex gap-1">
        {[1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className={`h-1.5 flex-1 rounded-full transition-colors ${i <= score ? colors[score] : "bg-gray-200"}`}
          />
        ))}
      </div>
      <div className={`text-[11.5px] font-semibold ${textColors[score]}`}>
        {t("auth.pw_strength", undefined, "Seguridad")}: {labels[score]}
      </div>
      <ul className="space-y-1">
        {checks.map((c) => (
          <li
            key={c.label}
            className={`text-[11.5px] flex items-center gap-1.5 ${c.ok ? "text-emerald-600" : "text-[#12263A]/50"}`}
          >
            <span
              className="inline-block size-3.5 rounded-full grid place-items-center text-[9px] leading-none"
              style={{
                background: c.ok ? "#10b981" : "#e5e7eb",
                color: c.ok ? "white" : "#9ca3af",
              }}
            >
              {c.ok ? "✓" : "•"}
            </span>
            {c.label}
          </li>
        ))}
      </ul>
    </div>
  );
}
