import { createFileRoute, redirect, useNavigate, Link, useSearch } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import { useStandalone } from "@/hooks/use-standalone";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import {
  Sparkles,
  Loader2,
  Bot,
  KanbanSquare,
  ShieldCheck,
  Zap,
  ArrowLeft,
  CheckCircle2,
  MessageCircle,
  TrendingUp,
  Calendar,
  Eye,
  EyeOff,
} from "lucide-react";
import { brand } from "@/config/brand";
import capiversaLogo from "@/assets/capi-conversa-logo-horizontal-black.png.asset.json";
import mascotLogin from "@/assets/capi-conversa-logo-horizontal-black.png.asset.json";
import { getRememberChoice, setRememberChoice } from "@/lib/session-persistence";
import { parseBrPhone } from "@/lib/br-phone";
import { sendSignupWelcome } from "@/lib/signup-welcome.functions";
import { LanguageSwitcher } from "@/components/language-switcher";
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
  head: () => ({ meta: [{ title: `${brand.name} — Começar` }] }),
  validateSearch: (s: Record<string, unknown>): Search => ({
    modo: s.modo === "login" ? "login" : "signup",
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
    } catch (e: any) {
      if (e?.status === 307 || e?.to || e?.href || e?.headers) throw e;
      console.warn("entrar beforeLoad check:", e);
    }
  },
  component: EntrarPage,
});

const PLAN_LABEL: Record<string, { nome: string; precoBrl: string; precoUsd: string }> = {
  starter: { nome: "Starter", precoBrl: "R$ 97/mês", precoUsd: "US$ 19/mo" },
  pro: { nome: "Capi PRO", precoBrl: "R$ 79,90/mês", precoUsd: "US$ 14.90/mo" },
  business: { nome: "Business", precoBrl: "R$ 497/mês", precoUsd: "US$ 97/mo" },
};

import { trackReferralClick } from "@/lib/partners.functions";

const emailSchema = z.string().email();

function EntrarPage() {
  const { t, language, currency } = useLanguage();
  const navigate = useNavigate();
  const search = useSearch({ from: "/entrar" }) as Search;
  const [mode, setMode] = useState<"login" | "signup">(search.modo === "login" ? "login" : "signup");
  const isStandalone = useStandalone();
  useEffect(() => {
    if (isStandalone) setMode("login");
  }, [isStandalone]);

  // Registra a abertura do link de indicação (uma vez por sessão/código).
  useEffect(() => {
    const code = search.ref;
    if (!code) return;
    const key = `ref_click_${code}`;
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, "1");
    } catch { /* sessionStorage indisponível */ }
    void trackReferralClick({ data: { codigo: code, referer: document.referrer || undefined } }).catch(() => {});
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


  const planInfo = search.plano ? PLAN_LABEL[search.plano] : null;

  async function routeAfterAuth(referralCode?: string | null) {
    const { data: { user } } = await supabase.auth.getUser();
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
    const { data: cu } = await supabase.from("company_user")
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
              status: "ativo"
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
    if (!password) return toast.error(t("auth.err_password_required", undefined, "Ingresa tu contraseña."));
    setRememberChoice(remember);
    setLoading(true);

    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setLoading(false);
    if (error) return toast.error(t("auth.err_invalid_login", undefined, "Correo o contraseña incorrectos."));
    toast.success(t("auth.welcome_back", undefined, "¡Bienvenido de nuevo!"));
    routeAfterAuth(search.ref);
  }

  async function handleSignup(e: React.FormEvent) {
    e.preventDefault();
    if (!nome.trim()) return toast.error(t("auth.err_name_required", undefined, "Ingresa tu nombre."));
    const fone = parseBrPhone(telefone);
    if (!fone.valid) {
      return toast.error(t("auth.err_whatsapp_invalid", undefined, "WhatsApp inválido: incluye el código de país (ej. +58, +57, +52, +1)."));
    }
    const v = emailSchema.safeParse(email);
    if (!v.success) return toast.error(t("auth.err_invalid_email", undefined, "Correo inválido"));
    if (scorePassword(password, t).score < 2) {
      return toast.error(t("auth.err_password_weak", undefined, "Tu contraseña es muy débil. Usa al menos 8 caracteres con letras y números."));
    }
    if (password !== confirmPassword) return toast.error(t("auth.err_passwords_mismatch", undefined, "Las contraseñas no coinciden."));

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
        toast.message(t("auth.err_account_exists", undefined, "Ya existe una cuenta con ese correo."), {
          description: t("auth.err_account_exists_desc", undefined, "Inicia sesión para continuar."),
        });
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
    const { data: signInData, error: signInErr } = await supabase.auth.signInWithPassword({ email, password });
    setLoading(false);
    if (signInErr) {
      setSignupSentTo(email);
      return;
    }
    triggerSignupWelcome(signInData?.user?.id ?? signUpData.user?.id ?? null);
    toast.success(t("auth.signup_success", undefined, "¡Cuenta creada!"));
    routeAfterAuth(search.ref);
  }

  return (
    <div className="public-surface min-h-screen w-full relative overflow-hidden bg-white text-[#12263A]">
      {/* Subtle grid + blue glow bg */}
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <div
          className="absolute inset-0"
          style={{
            backgroundImage:
              "linear-gradient(to right, rgba(11,34,254,0.05) 1px, transparent 1px), linear-gradient(to bottom, rgba(11,34,254,0.05) 1px, transparent 1px)",
            backgroundSize: "56px 56px",
            maskImage: "radial-gradient(ellipse at center, rgba(0,0,0,1) 30%, rgba(0,0,0,0) 85%)",
            WebkitMaskImage: "radial-gradient(ellipse at center, rgba(0,0,0,1) 30%, rgba(0,0,0,0) 85%)",
          }}
        />
        <div
          className="absolute -top-40 -left-40 h-[600px] w-[600px] rounded-full blur-3xl opacity-40"
          style={{ background: "radial-gradient(circle, var(--brand-soft) 0%, transparent 60%)" }}
        />
        <div
          className="absolute bottom-[-200px] -right-40 h-[600px] w-[600px] rounded-full blur-3xl opacity-30"
          style={{ background: "radial-gradient(circle, #334155 0%, transparent 65%)" }}
        />
      </div>

      <div className="relative z-10 min-h-screen grid lg:grid-cols-[1.05fr_1fr]">
        {/* LEFT — mascot & brand */}
        <aside className="hidden lg:flex flex-col justify-between p-10 xl:p-14 relative">
          <div className="flex items-center justify-between gap-4">
            <Link to="/" className="inline-flex items-center gap-2 text-sm text-[#12263A]/60 hover:text-[#334155] transition-colors">
              <ArrowLeft className="size-4" />
              {t("common.back_to_site", undefined, "voltar ao site")}
            </Link>
          </div>

          <div className="absolute top-8 right-8 xl:top-10 xl:right-10 z-20">
            <img src={capiversaLogo.url} alt="Capiconversa" className="h-16 xl:h-20 w-auto drop-shadow-sm" />
          </div>

          <div className="relative flex-1 flex items-center justify-center">
            <div aria-hidden className="absolute inset-0 flex items-center justify-center">
              <div className="absolute w-[85%] aspect-square rounded-full border border-dashed border-[#334155]/15" />
              <div className="absolute w-[65%] aspect-square rounded-full border border-dashed border-[#334155]/25" />
              <div className="absolute w-[45%] aspect-square rounded-full border border-dashed border-[#334155]/35" />
              <div className="absolute w-[70%] aspect-square rounded-full bg-[#334155]/10 blur-3xl" />
            </div>

            <img
              src={mascotLogin.url}
              alt="Mascote Capiconversa"
              className="relative w-[78%] max-w-md h-auto object-contain drop-shadow-2xl"
              loading="eager"
            />

            <div className="absolute top-6 left-2 flex items-center gap-2 bg-white rounded-xl shadow-lg shadow-[#334155]/10 px-3 py-2 border border-[#334155]/10 animate-[float_6s_ease-in-out_infinite]">
              <div className="w-8 h-8 rounded-lg bg-[#334155] flex items-center justify-center text-white shrink-0">
                <MessageCircle className="w-4 h-4" />
              </div>
              <div className="text-left">
                <div className="text-xs font-bold">{t("landing.card_new_chat", undefined, "Nueva conversación")}</div>
                <div className="text-[10px] text-[#12263A]/60">{t("landing.card_new_chat_sub", undefined, "WhatsApp · hace 2s")}</div>
              </div>
            </div>

            <div className="absolute top-24 right-4 flex items-center gap-2 bg-white rounded-xl shadow-lg shadow-[#334155]/10 px-3 py-2 border border-[#334155]/10 animate-[float_7s_ease-in-out_infinite_0.8s]">
              <div className="w-8 h-8 rounded-lg bg-[#334155]/10 flex items-center justify-center text-[#334155] shrink-0">
                <TrendingUp className="w-4 h-4" />
              </div>
              <div className="text-left">
                <div className="text-xs font-bold">{t("landing.card_rev_val", undefined, "+$ 12,480 hoy")}</div>
                <div className="text-[10px] text-[#12263A]/60">{t("landing.card_rev_sub", undefined, "↑ 23% vs ayer")}</div>
              </div>
            </div>

            <div className="absolute bottom-10 left-4 flex items-center gap-2 bg-white rounded-xl shadow-lg shadow-[#334155]/10 px-3 py-2 border border-[#334155]/10 animate-[float_8s_ease-in-out_infinite_1.4s]">
              <div className="w-8 h-8 rounded-lg bg-[#334155] flex items-center justify-center text-white shrink-0">
                <Sparkles className="w-4 h-4" />
              </div>
              <div className="text-left">
                <div className="text-xs font-bold">{t("landing.card_ai_title", undefined, "La IA respondió")}</div>
                <div className="text-[10px] text-[#12263A]/60">{t("landing.card_ai_sub", undefined, "Lead calificado")}</div>
              </div>
            </div>

            <div className="absolute bottom-24 right-2 flex items-center gap-2 bg-white rounded-xl shadow-lg shadow-[#334155]/10 px-3 py-2 border border-[#334155]/10 animate-[float_6.5s_ease-in-out_infinite_0.4s]">
              <div className="w-8 h-8 rounded-lg bg-[#334155]/10 flex items-center justify-center text-[#334155] shrink-0">
                <Calendar className="w-4 h-4" />
              </div>
              <div className="text-left">
                <div className="text-xs font-bold">{t("landing.card_meeting_title", undefined, "Reunión agendada")}</div>
                <div className="text-[10px] text-[#12263A]/60">{t("landing.card_meeting_sub", undefined, "Mañana, 14h")}</div>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-5 text-xs text-[#12263A]/60">
            <span className="inline-flex items-center gap-1.5"><ShieldCheck className="size-3.5 text-[#334155]" /> {t("auth.badge_lgpd", undefined, "Datos protegidos")}</span>
            <span className="inline-flex items-center gap-1.5"><CheckCircle2 className="size-3.5 text-[#334155]" /> {t("auth.badge_no_card", undefined, "Sin tarjeta para probar")}</span>
            <span className="inline-flex items-center gap-1.5"><CheckCircle2 className="size-3.5 text-[#334155]" /> {t("auth.badge_cancel", undefined, "Cancela cuando quieras")}</span>
          </div>
        </aside>

        {/* RIGHT — form */}
        <main className="flex flex-col items-center justify-center px-4 py-6 sm:px-8 sm:py-10 md:px-12">
          <div className="lg:hidden w-full max-w-md mb-5 flex items-center justify-between">
            <Link to="/" className="inline-flex items-center gap-2 text-sm text-[#12263A]/60 hover:text-[#334155]">
              <ArrowLeft className="size-4" /> {t("common.back", undefined, "Volver")}
            </Link>
            <img src={capiversaLogo.url} alt="Capiconversa" className="h-9 sm:h-11 w-auto" />
          </div>

          <div className="lg:hidden mb-3 sm:mb-5 relative">
            <div aria-hidden className="absolute inset-0 flex items-center justify-center">
              <div className="w-40 sm:w-56 aspect-square rounded-full bg-[#334155]/10 blur-3xl" />
            </div>
            <img
              src={mascotLogin.url}
              alt="Mascote Capiconversa"
              className="relative w-28 sm:w-40 md:w-48 h-auto object-contain drop-shadow-xl"
            />
          </div>

          <div className="w-full max-w-md">
            <div className="flex justify-end mb-3">
              <LanguageSwitcher variant="pill" />
            </div>

            <div className="relative rounded-2xl bg-white border border-[#334155]/10 shadow-xl shadow-[#334155]/10 p-5 sm:p-7 overflow-hidden">
              <div
                aria-hidden
                className="absolute -top-24 -right-24 size-56 rounded-full blur-3xl opacity-40"
                style={{ background: "radial-gradient(circle, rgba(11,34,254,.35) 0%, transparent 70%)" }}
              />

              <div className="relative">
                {planInfo && (
                  <div className="mb-5 rounded-xl border border-[#334155]/20 bg-[#334155]/5 p-4">
                    <div className="flex items-center gap-2 text-[11px] uppercase font-bold tracking-[0.14em] text-[#334155]">
                      <Sparkles className="size-3.5" /> {t("auth.chosen_plan", undefined, "Plan seleccionado")}
                    </div>
                    <div className="mt-1 flex items-baseline justify-between">
                      <div className="font-display text-lg font-bold">{planInfo.nome}</div>
                      <div className="text-sm font-semibold">
                        {(search.moeda ?? (language === "pt" ? "BRL" : "USD")) === "BRL" ? planInfo.precoBrl : planInfo.precoUsd}
                      </div>
                    </div>
                    <div className="text-xs text-[#12263A]/60 mt-1">{t("auth.free_trial_note", undefined, "7 días gratis • cancela antes y no pagas nada")}</div>
                  </div>
                )}

                {signupSentTo ? (
                  <div className="text-center py-2">
                    <div className="mx-auto mb-5 flex size-16 items-center justify-center rounded-full bg-[#334155]/10">
                      <CheckCircle2 className="size-8 text-[#334155]" />
                    </div>
                    <h1 className="font-display text-[22px] sm:text-[26px] font-black leading-tight tracking-tight">
                      {t("auth.verify_email", undefined, "Verifica tu correo")}
                    </h1>
                    <p className="text-sm text-[#12263A]/70 mt-2 leading-relaxed">
                      {t("auth.we_sent_link", undefined, "Enviamos un enlace de confirmación a")}
                      <br />
                      <span className="font-semibold text-[#12263A]">{signupSentTo}</span>
                    </p>
                    <p className="text-xs text-[#12263A]/55 mt-3">
                      {t("auth.check_spam", undefined, "Haz clic en el enlace del correo para activar tu cuenta. Revisa también tu carpeta de spam.")}
                    </p>
                    <div className="mt-6 space-y-3">
                      <Button
                        type="button"
                        size="lg"
                        onClick={() => { setSignupSentTo(null); setMode("login"); setPassword(""); setConfirmPassword(""); }}
                        className="w-full h-12 bg-[#334155] hover:bg-[#1E293B] text-white font-semibold rounded-full shadow-sm"
                      >
                        {t("auth.go_to_login", undefined, "Ir al inicio de sesión")}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={async () => {
                          setLoading(true);
                          const { error } = await supabase.auth.resend({ type: "signup", email: signupSentTo });
                          setLoading(false);
                          if (error) return toast.error(t("auth.err_resend_failed", undefined, "No pudimos reenviar ahora. Intenta en unos instantes."));
                          toast.success(t("auth.resend_sent", undefined, "¡Enlace reenviado! Revisa tu correo."));
                        }}
                        disabled={loading}
                        className="w-full h-10 text-sm text-[#12263A]/70 hover:text-[#334155]"
                      >
                        {loading && <Loader2 className="size-4 mr-2 animate-spin" />}
                        {t("auth.resend_link", undefined, "Reenviar enlace de confirmación")}
                      </Button>
                    </div>
                  </div>
                ) : (
                <>
                {/* Tabs */}
                <div className={`${isStandalone ? "hidden" : "grid"} grid-cols-2 gap-1 p-1 rounded-full bg-[#334155]/5 border border-[#334155]/10 mb-6`}>
                  <button
                    type="button"
                    onClick={() => setMode("signup")}
                    className={`h-10 rounded-full text-sm font-semibold transition-colors ${
                      mode === "signup" ? "bg-primary text-primary-foreground shadow-md shadow-[#334155]/25" : "text-[#12263A]/60 hover:text-[#334155]"
                    }`}
                  >
                    {t("auth.create_account", undefined, "Crear cuenta")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode("login")}
                    className={`h-10 rounded-full text-sm font-semibold transition-colors ${
                      mode === "login" ? "bg-primary text-primary-foreground shadow-md shadow-[#334155]/25" : "text-[#12263A]/60 hover:text-[#334155]"
                    }`}
                  >
                    {t("auth.enter", undefined, "Entrar")}
                  </button>
                </div>

                <h1 className="font-display text-[24px] sm:text-[28px] font-black leading-tight tracking-tight">
                  {mode === "login" ? t("auth.welcome_back", undefined, "¡Bienvenido de nuevo!") : t("auth.title_signup", undefined, "Crear Cuenta")}
                </h1>
                <p className="text-sm text-[#12263A]/60 mt-1.5 mb-6">
                  {mode === "login"
                    ? t("auth.login_subtitle", undefined, "Ingresa con tu correo y contraseña para continuar.")
                    : t("auth.signup_subtitle", undefined, "Completa tus datos para comenzar tu prueba gratis de 7 días.")}
                </p>

                {mode === "signup" ? (
                  <form onSubmit={handleSignup} className="space-y-4">
                    <div className="space-y-1.5">
                      <Label htmlFor="nome">{t("auth.name_label", undefined, "Nombre completo")}</Label>
                      <Input id="nome" type="text" value={nome} onChange={(e) => setNome(e.target.value)} required placeholder={t("auth.name_placeholder", undefined, "Tu nombre")} className="h-11" autoComplete="name" />
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="telefone">{t("auth.whatsapp_label", undefined, "WhatsApp")}</Label>
                      <InternationalPhoneInput
                        id="telefone"
                        value={telefone}
                        onChange={setTelefone}
                        required
                      />
                      <p className="text-xs text-[#12263A]/50">{t("auth.whatsapp_welcome_hint", undefined, "Acepta cualquier país (+código y número).")}</p>
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="email">{t("auth.email", undefined, "Correo Electrónico")}</Label>
                      <Input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required placeholder={t("auth.email_placeholder", undefined, "tu@empresa.com")} className="h-11" autoComplete="email" />
                    </div>

                    <div className="space-y-2">
                      <PasswordField
                        id="pwd"
                        label={t("auth.password", undefined, "Contraseña")}
                        value={password}
                        onChange={setPassword}
                        show={showPwd}
                        toggle={() => setShowPwd((v) => !v)}
                        placeholder={t("auth.password_create_placeholder", undefined, "Crea una contraseña segura")}
                        autoComplete="new-password"
                        t={t}
                      />
                      <PasswordStrength value={password} t={t} />
                    </div>

                    <PasswordField
                      id="pwd2"
                      label={t("config.confirm_password", undefined, "Confirmar contraseña")}
                      value={confirmPassword}
                      onChange={setConfirmPassword}
                      show={showConfirmPwd}
                      toggle={() => setShowConfirmPwd((v) => !v)}
                      placeholder={t("auth.password_repeat_placeholder", undefined, "Repite la contraseña")}
                      autoComplete="new-password"
                      t={t}
                    />

                    <Button type="submit" disabled={loading} size="lg" className="w-full h-12 bg-[#334155] hover:bg-[#1E293B] text-white font-semibold rounded-full shadow-sm">
                      {loading && <Loader2 className="size-4 mr-2 animate-spin" />}
                      {planInfo ? t("auth.create_and_continue", undefined, "Crear cuenta y comenzar") : t("auth.create_free_account", undefined, "Crear cuenta gratis")}
                    </Button>

                    <p className="text-[11.5px] text-[#12263A]/60 text-center pt-1 leading-relaxed">
                      {t("auth.no_card_trial_note", undefined, "Sin tarjeta para comenzar tus")}{" "}
                      <span className="font-semibold text-[#12263A]">{t("auth.trial_7_days_bold", undefined, "7 días gratis")}</span>.{" "}
                      {t("auth.cancel_anytime_short", undefined, "Cancela cuando quieras.")}
                    </p>
                  </form>
                ) : (
                  <form onSubmit={handleLogin} className="space-y-4">
                    <div className="space-y-1.5">
                      <Label htmlFor="email">{t("auth.email", undefined, "Correo Electrónico")}</Label>
                      <Input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required placeholder={t("auth.email_placeholder", undefined, "tu@empresa.com")} className="h-11" autoComplete="email" />
                    </div>

                    <PasswordField
                      id="pwd"
                      label={t("auth.password", undefined, "Contraseña")}
                      value={password}
                      onChange={setPassword}
                      show={showPwd}
                      toggle={() => setShowPwd((v) => !v)}
                      placeholder={t("auth.password_your_placeholder", undefined, "Tu contraseña")}
                      autoComplete="current-password"
                      t={t}
                      rightSlot={
                        <Link to="/esqueci-senha" className="text-[11.5px] font-medium text-[#12263A]/60 hover:text-[#334155] transition-colors">
                          {t("auth.forgot_password", undefined, "¿Olvidaste tu contraseña?")}
                        </Link>
                      }
                    />

                    <label className="flex items-start gap-2.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={remember}
                        onChange={(e) => setRemember(e.target.checked)}
                        className="mt-0.5 size-4 rounded border-[#12263A]/25 accent-[#334155]"
                      />
                      <span className="text-[12.5px] leading-snug text-[#12263A]/70">
                        {t("auth.keep_connected", undefined, "Mantener sesión iniciada")}
                        <span className="block text-[11px] text-[#12263A]/45">
                          {remember
                            ? t("auth.keep_connected_yes", undefined, "No necesitarás escribir tu correo y contraseña nuevamente en este navegador.")
                            : t("auth.keep_connected_no", undefined, "Por seguridad, pediremos iniciar sesión de nuevo tras 12h sin uso.")}
                        </span>
                      </span>
                    </label>

                    <Button type="submit" disabled={loading} size="lg" className="w-full h-12 bg-[#334155] hover:bg-[#1E293B] text-white font-semibold rounded-full shadow-sm">
                      {loading && <Loader2 className="size-4 mr-2 animate-spin" />}
                      {t("auth.enter", undefined, "Entrar")}
                    </Button>


                    <p className={`${isStandalone ? "hidden" : "block"} text-[12px] text-[#12263A]/60 text-center pt-1`}>
                      {t("auth.no_account", undefined, "¿No tienes una cuenta?")}{" "}
                      <button type="button" onClick={() => setMode("signup")} className="font-semibold text-[#334155] hover:underline">
                        {t("auth.create_now", undefined, "Crear ahora")}
                      </button>
                    </p>
                  </form>
                )}
                </>
                )}
              </div>
            </div>

            <div className="lg:hidden grid gap-2.5 mt-6">
              <MiniFeature icon={<Bot className="size-4" />} text={t("auth.mini_ai", undefined, "IA entrenada para tu negocio")} />
              <MiniFeature icon={<KanbanSquare className="size-4" />} text={t("auth.mini_crm", undefined, "CRM Kanban inteligente")} />
              <MiniFeature icon={<Zap className="size-4" />} text={t("auth.mini_fast", undefined, "Listo en 2 minutos")} />
            </div>

            <p className="text-[11.5px] text-[#12263A]/60 text-center mt-5">
              {t("auth.terms_agree", undefined, "Al continuar, aceptas nuestros")}{" "}
              <Link to="/termos" className="underline underline-offset-2 hover:text-[#334155]">{t("auth.terms_link", undefined, "Términos")}</Link>{" "}
              {t("auth.and_word", undefined, "y")}{" "}
              <Link to="/privacidade" className="underline underline-offset-2 hover:text-[#334155]">{t("auth.privacy_link", undefined, "Política de privacidad")}</Link>.
            </p>

            <div className="lg:hidden mt-5 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-[11px] text-[#12263A]/60">
              <span className="inline-flex items-center gap-1.5"><ShieldCheck className="size-3.5 text-[#334155]" /> {t("auth.badge_lgpd", undefined, "Datos protegidos")}</span>
              <span className="inline-flex items-center gap-1.5"><CheckCircle2 className="size-3.5 text-[#334155]" /> {t("auth.badge_no_card", undefined, "Sin tarjeta para probar")}</span>
              <span className="inline-flex items-center gap-1.5"><CheckCircle2 className="size-3.5 text-[#334155]" /> {t("auth.badge_cancel", undefined, "Cancela cuando quieras")}</span>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}

function PasswordField({
  id,
  label,
  value,
  onChange,
  show,
  toggle,
  placeholder,
  autoComplete,
  rightSlot,
  t,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  show: boolean;
  toggle: () => void;
  placeholder?: string;
  autoComplete?: string;
  rightSlot?: React.ReactNode;
  t: (k: string, p?: any, f?: string) => string;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <Label htmlFor={id}>{label}</Label>
        {rightSlot}
      </div>
      <div className="relative">
        <Input
          id={id}
          type={show ? "text" : "password"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          required
          placeholder={placeholder}
          autoComplete={autoComplete}
          className="h-11 pr-11"
        />
        <button
          type="button"
          onClick={toggle}
          aria-label={show ? t("auth.hide_pwd", undefined, "Ocultar contraseña") : t("auth.show_pwd", undefined, "Mostrar contraseña")}
          className="absolute right-2 top-1/2 -translate-y-1/2 size-8 grid place-items-center rounded-md text-[#12263A]/50 hover:text-[#334155] hover:bg-[#334155]/5 transition-colors"
          tabIndex={-1}
        >
          {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      </div>
    </div>
  );
}

function MiniFeature({ icon, text }: { icon: React.ReactNode; text: string }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-[#334155]/10 bg-white p-3">
      <div className="size-8 rounded-lg grid place-items-center bg-[#334155]/10 text-[#334155] shrink-0">
        {icon}
      </div>
      <div className="font-semibold text-[13.5px]">{text}</div>
    </div>
  );
}

type PwCheck = { label: string; ok: boolean };
function scorePassword(pw: string, t: (k: string, p?: any, f?: string) => string): { score: 0 | 1 | 2 | 3 | 4; checks: PwCheck[] } {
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

function PasswordStrength({ value, t }: { value: string; t: (k: string, p?: any, f?: string) => string }) {
  const { score, checks } = scorePassword(value, t);
  const labels = [
    "",
    t("auth.pw_very_weak", undefined, "Muy débil"),
    t("auth.pw_weak", undefined, "Débil"),
    t("auth.pw_good", undefined, "Buena"),
    t("auth.pw_strong", undefined, "Fuerte"),
  ];
  const colors = ["bg-gray-200", "bg-red-500", "bg-orange-500", "bg-yellow-500", "bg-emerald-500"];
  const textColors = ["text-gray-500", "text-red-600", "text-orange-600", "text-yellow-700", "text-emerald-600"];
  if (!value) return null;
  return (
    <div className="space-y-2">
      <div className="flex gap-1">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className={`h-1.5 flex-1 rounded-full transition-colors ${i <= score ? colors[score] : "bg-gray-200"}`} />
        ))}
      </div>
      <div className={`text-[11.5px] font-semibold ${textColors[score]}`}>{t("auth.pw_strength", undefined, "Seguridad")}: {labels[score]}</div>
      <ul className="space-y-1">
        {checks.map((c) => (
          <li key={c.label} className={`text-[11.5px] flex items-center gap-1.5 ${c.ok ? "text-emerald-600" : "text-[#12263A]/50"}`}>
            <span className="inline-block size-3.5 rounded-full grid place-items-center text-[9px] leading-none" style={{ background: c.ok ? "#10b981" : "#e5e7eb", color: c.ok ? "white" : "#9ca3af" }}>
              {c.ok ? "✓" : "•"}
            </span>
            {c.label}
          </li>
        ))}
      </ul>
    </div>
  );
}
