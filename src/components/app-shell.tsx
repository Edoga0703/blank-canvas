import { Link, useLocation, useNavigate, useRouterState } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useServerFn } from "@tanstack/react-start";
import { isUserPartner } from "@/lib/partners.functions";

import {
  LayoutDashboard, Bot, KanbanSquare, LogOut, Smartphone, Shield,
  Inbox, Users, BarChart3, Settings, Contact, Megaphone, Webhook, Wallet,
  ChevronsLeft, ChevronsRight, Zap, ChevronDown, CalendarClock, Zap as Bolt, Bell, Volume2, VolumeX,
  PanelLeft, User as UserIcon, Package, Puzzle, MoreHorizontal, Workflow, TrendingUp, FileText,
  GraduationCap, CreditCard, Radar, Share2, Images,
  Activity, Check, Globe
} from "lucide-react";
import { LanguageSwitcher } from "@/components/language-switcher";
import { ThemeToggle } from "@/components/theme-toggle";
const AgentAvatar = lazy(() =>
  import("@/components/agente/agent-avatar").then((m) => ({ default: m.AgentAvatar }))
);

import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";



import { supabase } from "@/integrations/supabase/client";
import { brand } from "@/config/brand";
import { NotificationsBell } from "@/components/notifications-bell";
import { BrandMark } from "@/components/brand-mark";
import logoFull from "@/assets/capi-conversa-logo-horizontal-black.png.asset.json";


import { MobileBottomNav, type MobileNavItem } from "@/components/mobile-bottom-nav";
import { toast } from "sonner";
import type { CompanyRow, Membership } from "@/lib/tenant";
import { useWhatsappStatus } from "@/hooks/use-whatsapp-status";
import { useUnreadConversations } from "@/hooks/use-unread-conversations";
import { useRealtimeSounds, useSoundsMuted } from "@/hooks/use-realtime-sounds";
import { TrialBanner } from "@/components/trial-banner";
const OnboardingTour = lazy(() =>
  import("@/components/onboarding-tour").then((m) => ({ default: m.OnboardingTour }))
);
import { useFeatureFlags, type FlagEntry } from "@/hooks/use-feature-flags";
import { useCapacidades } from "@/hooks/use-capacidades";
import { useLanguage } from "@/lib/i18n/context";

const PATH_TO_NAV_KEY: Record<string, string> = {
  "/app/dashboard": "nav.dashboard",
  "/app/conversas": "nav.conversations",
  "/app/crm": "nav.crm",
  "/app/automacoes": "nav.automations",
  "/app/comercial": "nav.sales",
  "/app/contatos": "nav.contacts",
  "/app/prospeccao": "nav.prospecting",
  "/app/agente": "nav.ai_agent",
  "/app/respostas-rapidas": "nav.quick_replies",
  "/app/agendamentos": "nav.schedules",
  "/app/campanhas": "nav.campaigns",
  "/app/templates": "nav.templates",
  "/app/catalogo": "nav.catalog",
  "/app/publicacoes": "nav.publications",
  "/app/conteudo": "nav.content",
  "/app/treinamentos": "nav.academy",
  "/app/usuarios": "nav.users",
  "/app/conexao": "nav.connection",
  "/app/plugins": "nav.plugins",
  "/app/configuracoes": "nav.settings",
  "/app/relatorios": "nav.reports",
  "/app/parceiro": "nav.partner_portal",
};




import { hasPermission, resolveEffectivePermissions, type GranularPermissionKey } from "@/lib/permissions";

type NavItem = {
  to?: string;
  search?: Record<string, any>;
  label: string;
  icon: any;
  adminOnly?: boolean;
  superOnly?: boolean;
  permission?: GranularPermissionKey;
  tag?: string;
  badge?: boolean;
  capacidade?: string;
  children?: NavItem[];
  operationalOnly?: boolean;
};


const sections: { label: string; items: (NavItem & { flag?: string })[] }[] = [
  {
    label: "Atendimento",
    items: [
      { to: "/app/dashboard", label: "Dashboard", icon: LayoutDashboard, flag: "module.dashboard" },
      { to: "/app/conversas", label: "Conversas", icon: Inbox, badge: true, flag: "module.conversas", permission: "conversas.view" },
      { to: "/app/crm", label: "CRM Kanban", icon: KanbanSquare, flag: "module.crm", permission: "crm.view" },
      { to: "/app/automacoes", label: "Flujos", icon: Workflow, flag: "module.automacoes", permission: "automacoes.manage" },
      { to: "/app/comercial", label: "Comercial", icon: TrendingUp, flag: "module.comercial", permission: "relatorios.view" },
      { to: "/app/contatos", label: "Contatos", icon: Contact, flag: "module.contatos", permission: "crm.view" },
      { to: "/app/prospeccao", label: "Prospecção", icon: Radar, capacidade: "prospeccao", permission: "prospeccao.view" },
      { to: "/app/agente", label: "Agente IA", icon: Bot, tag: "IA", flag: "module.agente", permission: "agente.manage" },
      { to: "/app/respostas-rapidas", label: "Respostas Rápidas", icon: Bolt, flag: "module.respostas", permission: "conversas.view" },
      { to: "/app/agendamentos", label: "Agendamentos", icon: CalendarClock, flag: "module.agendamentos", permission: "crm.view" },
      { to: "/app/campanhas", label: "Campanhas", icon: Megaphone, flag: "module.campanhas", permission: "campanhas.manage" },
      { to: "/app/templates", label: "Templates", icon: FileText, tag: "Meta", flag: "module.templates", permission: "campanhas.manage" },
      { to: "/app/catalogo", label: "Catálogo", icon: Package, flag: "module.catalogo", permission: "catalogo.manage" },
      { to: "/app/publicacoes", label: "Publicações", icon: Share2, tag: "Meta", flag: "module.publicacoes", permission: "conteudo.publish" },
      { to: "/app/conteudo", label: "Conteúdo", icon: Images, tag: "Social", permission: "conteudo.publish" },
      { to: "/app/treinamentos", label: "Capiconversa Academy", icon: GraduationCap, tag: "Interno", superOnly: true, flag: "module.treinamentos" },
    ],
  },
  {
    label: "Gestão",
    items: [
      { to: "/app/usuarios", label: "Usuários", icon: Users, flag: "module.usuarios", permission: "configuracoes.team" },
      { to: "/app/conexao", label: "Conexão", icon: Smartphone, flag: "module.conexao", permission: "conexao.manage" },
      { to: "/app/conexao", search: { tab: "tracking" }, label: "Tracking", icon: Activity, tag: "Meta", flag: "module.conexao", permission: "conexao.manage" },
      { to: "/app/plugins", label: "Plugins", icon: Puzzle, flag: "module.plugins", permission: "integracoes.manage" },
      { to: "/app/configuracoes", label: "Configurações", icon: Settings, flag: "module.configuracoes" },
      { to: "/app/relatorios", label: "Relatórios", icon: BarChart3, permission: "relatorios.view" },
      { to: "/app/parceiro", label: "Portal do Parceiro", icon: Users, capacidade: "parceiro" },
    ],
  },
];

const flatNavItems = sections.flatMap((section) => section.items.flatMap((item) => item.children ?? item));

// Listas legadas desativadas para permitir visão completa de todas as ferramentas
const MODULOS_RESTRITOS: string[] = [];
const MODULOS_OCULTOS_MODO_OPERACIONAL: string[] = [];

const routeSubtitles: Record<string, string> = {
  "/app/dashboard": "Visão geral do atendimento",
  "/app/conversas": "Central de mensagens",
  "/app/publicacoes": "Crie e gerencie postagens no Instagram e Facebook",
  "/app/conteudo": "Publicações multicanal, comentários e redes sociais",
  "/app/crm": "Pipeline de oportunidades",
  "/app/automacoes": "Fluxos e automações de atendimento",
  "/app/comercial": "Resultados, metas e desempenho da equipe",
  "/app/contatos": "Sua base de leads e clientes",
  "/app/agente": "Configuração da IA",
  
  "/app/respostas-rapidas": "Mensagens prontas para a equipe",
  "/app/agendamentos": "Agenda e compromissos",
  "/app/campanhas": "Disparos em massa",
  "/app/templates": "Modelos HSM aprovados pela Meta",
  "/app/catalogo": "Produtos e serviços",
  "/app/treinamentos": "Centro de treinamento e vídeo aulas do Capiconversa Academy",
  "/app/conexao": "Status do WhatsApp",
  "/app/usuarios": "Gerencie usuários, funções e permissões",
  "/app/configuracoes": "Preferências da conta",
  "/app/relatorios": "Relatório diário dos atendimentos",
};

function getNavLabel(path: string) {
  return flatNavItems.find((item) => item.to && path.startsWith(item.to))?.label ?? "Carregando";
}

function getRouteSubtitle(path: string) {
  const key = Object.keys(routeSubtitles).find((k) => path.startsWith(k));
  return key ? routeSubtitles[key] : "";
}



export function AppShell({
  children,
  company,
  membership,
  permissions,
  email,
  userId,
  isSuperAdmin,
}: {
  children: ReactNode;
  company: CompanyRow | null;
  membership?: Membership | null;
  permissions?: Record<string, boolean>;
  email?: string | null;
  userId?: string | null;
  isSuperAdmin?: boolean;
}) {
  const loc = useLocation();
  const navigate = useNavigate();
  const { t } = useLanguage();
  
  const routerBusy = useRouterState({ select: (s) => s.status === 'pending' || s.isLoading });
  const [optimisticPath, setOptimisticPath] = useState<string | null>(null);
  const checkPartner = useServerFn(isUserPartner);
  const [isPartner, setIsPartner] = useState(false);

  useEffect(() => {
    if (!userId) return;
    checkPartner().then(setIsPartner).catch(() => setIsPartner(false));
  }, [userId, checkPartner]);


  const pendingPath = optimisticPath && optimisticPath !== loc.pathname ? optimisticPath : null;
  const activePath = pendingPath ?? loc.pathname;

  function startModuleNavigation(to?: string) {
    if (!to || to === loc.pathname) return;
    setOptimisticPath(to);
  }


  useEffect(() => {
    if (!optimisticPath) return;
    if (loc.pathname === optimisticPath) {
      setOptimisticPath(null);
      return;
    }
    const timer = window.setTimeout(() => setOptimisticPath(null), 2500);
    return () => window.clearTimeout(timer);
  }, [loc.pathname, optimisticPath]);

  async function signOut() {
    await supabase.auth.signOut();
    toast.success(t("auth.session_ended", undefined, "Sessão encerrada"));
    navigate({ to: "/entrar", replace: true });
  }

  // Mantém a identidade do produto no layout compartilhado.
  const LEGACY_COLORS = ["#22c55e", "#25d366", "#16a34a", "#10b981"];
  const rawPrimary = (company?.primary_color || "").trim().toLowerCase();
  const primary = !rawPrimary || LEGACY_COLORS.includes(rawPrimary) ? brand.primary : company!.primary_color;
  const isAdmin = membership?.role === "owner" || membership?.role === "admin";
  const roleLabel =
    membership?.role === "owner" ? t("roles.owner", undefined, "Dono")
    : membership?.role === "admin" ? t("roles.admin", undefined, "Admin")
    : membership?.role === "atendente" ? t("roles.attendant", undefined, "Atendente")
    : t("roles.member", undefined, "Membro");
  const fallbackName = (email || "Você").split("@")[0];
  const [profile, setProfile] = useState<{ nome: string; avatar_url: string }>({ nome: "", avatar_url: "" });
  const [companyBrand, setCompanyBrand] = useState<{ nome: string; logo_url: string }>({
    nome: company?.nome ?? "",
    logo_url: (company as any)?.logo_url ?? "",
  });
  useEffect(() => {
    setCompanyBrand({ nome: company?.nome ?? "", logo_url: (company as any)?.logo_url ?? "" });
  }, [company?.id, company?.nome, (company as any)?.logo_url]);
  useEffect(() => {
    if (!userId) return;
    void (async () => {
      const { data } = await supabase.from("profiles").select("nome, avatar_url").eq("user_id", userId).maybeSingle();
      if (data) setProfile({ nome: (data as any).nome ?? "", avatar_url: (data as any).avatar_url ?? "" });
    })();
  }, [userId]);
  useEffect(() => {
    function onProfile(e: Event) {
      const d = (e as CustomEvent).detail || {};
      setProfile((p) => ({
        nome: d.nome ?? p.nome,
        avatar_url: d.avatar_url ?? p.avatar_url,
      }));
    }
    function onCompany(e: Event) {
      const d = (e as CustomEvent).detail || {};
      setCompanyBrand((p) => ({
        nome: d.nome ?? p.nome,
        logo_url: d.logo_url ?? p.logo_url,
      }));
    }
    window.addEventListener("profile:updated", onProfile);
    window.addEventListener("company:updated", onCompany);
    return () => {
      window.removeEventListener("profile:updated", onProfile);
      window.removeEventListener("company:updated", onCompany);
    };
  }, []);
  const userName = profile.nome || fallbackName;
  const companyName = companyBrand.nome || "Sua empresa";
  const companyLogo = companyBrand.logo_url || "";

  const effectivePerms =
    permissions && typeof permissions === "object"
      ? permissions
      : resolveEffectivePermissions({
          role: membership?.role,
          isSuperAdmin: Boolean(isSuperAdmin),
          customRolePermissions: membership?.custom_permissions ?? null,
          permissionsOverride: membership?.permissions_override ?? null,
        });
  const canUsePerm = (key?: GranularPermissionKey) =>
    !key || Boolean(isSuperAdmin) || hasPermission(effectivePerms, key);

  const [moreOpen, setMoreOpen] = useState(false);
  const { capacidades: capsAtivas, carregando: capsCarregando } = useCapacidades();
  const capOk = (slug?: string) => !slug || capsCarregando || capsAtivas.includes(slug);
  const rawMoreItems: { to: string; label: string; icon: any; adminOnly?: boolean; permission?: GranularPermissionKey; capacidade?: string; mobileHidden?: boolean; search?: Record<string, any> }[] = [
    { to: "/app/dashboard", label: "Dashboard", icon: LayoutDashboard },
    { to: "/app/conversas", label: "Conversas", icon: Inbox, permission: "conversas.view" },
    { to: "/app/crm", label: "CRM Kanban", icon: KanbanSquare, permission: "crm.view" },
    { to: "/app/automacoes", label: "Flujos", icon: Workflow, permission: "automacoes.manage" },
    { to: "/app/contatos", label: "Contatos", icon: Contact, permission: "crm.view" },
    { to: "/app/agendamentos", label: "Agendamentos", icon: CalendarClock, permission: "crm.view" },
    { to: "/app/respostas-rapidas", label: "Respostas Rápidas", icon: Bolt, permission: "conversas.view" },
    { to: "/app/configuracoes", label: "Configurações", icon: Settings },
    { to: "/app/comercial", label: "Comercial", icon: TrendingUp, permission: "relatorios.view" },
    { to: "/app/agente", label: "Agente IA", icon: Bot, mobileHidden: true, permission: "agente.manage" },
    { to: "/app/campanhas", label: "Campanhas", icon: Megaphone, mobileHidden: true, permission: "campanhas.manage" },
    { to: "/app/conteudo", label: "Conteúdo", icon: Images, permission: "conteudo.publish" },
    { to: "/app/templates", label: "Templates", icon: FileText, mobileHidden: true, permission: "campanhas.manage" },
    { to: "/app/catalogo", label: "Catálogo", icon: Package, mobileHidden: true, permission: "catalogo.manage" },
    { to: "/app/usuarios", label: "Usuários", icon: Users, mobileHidden: true, permission: "configuracoes.team" },
    { to: "/app/conexao", label: "Conexão", icon: Smartphone, mobileHidden: true, permission: "conexao.manage" },
    { to: "/app/plugins", label: "Plugins", icon: Puzzle, mobileHidden: true, permission: "integracoes.manage" },
  ];
  const moreItems = rawMoreItems
    .filter((i) => (i.adminOnly ? isAdmin : true))
    .filter((i) => canUsePerm(i.permission))
    .filter((i) => capOk(i.capacidade))
    .filter((i) => !i.mobileHidden);


  // Usuários sem 'conversas.view_all' só contam as conversas designadas a eles.
  const soMinhasConversas = !isSuperAdmin && !hasPermission(effectivePerms, "conversas.view_all");
  const unreadConversationsCount = useUnreadConversations(company?.id, {
    onlyOwnerId: soMinhasConversas ? userId ?? null : null,
  });

  const crmOculto =
    !canUsePerm("crm.view") ||
    (!!(company as any)?.funcoes_individuais && (company as any)?.atendimento_operacional !== true && !isAdmin && !isSuperAdmin);
  const mobileItems: MobileNavItem[] = [
    { to: "/app/dashboard", label: t("nav.dashboard", undefined, "Início"), icon: LayoutDashboard },
    ...(canUsePerm("conversas.view")
      ? [{ to: "/app/conversas", label: t("nav.conversations", undefined, "Conversas"), icon: Inbox, badge: unreadConversationsCount } as MobileNavItem]
      : []),
    ...(crmOculto ? [] : [{ to: "/app/crm", label: t("nav.crm", undefined, "CRM"), icon: KanbanSquare } as MobileNavItem]),
    ...(canUsePerm("crm.view")
      ? [{ to: "/app/contatos", label: t("nav.contacts", undefined, "Contatos"), icon: Contact } as MobileNavItem]
      : []),
    { label: t("common.more", undefined, "Mais"), icon: MoreHorizontal, onClick: () => setMoreOpen(true), active: moreOpen },
  ];


  // Sidebar collapse lifted here so the top bar toggle controls it
  const pathForLayout = pendingPath ?? loc.pathname;
  const isConversasPath = pathForLayout.startsWith("/app/conversas");
  const isCrmPath = pathForLayout.startsWith("/app/crm");
  const isTrainingPath = loc.pathname.startsWith("/app/treinamentos");
  const isAutomacoesCanvasPath =
    pathForLayout.startsWith("/app/automacoes/") &&
    pathForLayout !== "/app/automacoes" &&
    pathForLayout !== "/app/automacoes/";
  const isContainedPath = isConversasPath || isCrmPath || isAutomacoesCanvasPath;
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    if (typeof window !== "undefined") {
      const saved = localStorage.getItem("sidebar_collapsed");
      if (saved !== null) return saved === "true";
    }
    return false;
  });
  const unreadConversations = unreadConversationsCount;
  useRealtimeSounds(company?.id);
  const { muted: soundsMuted, toggle: toggleSounds } = useSoundsMuted();


  const shellRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const shell = shellRef.current;
    const viewport = window.visualViewport;
    if (!isConversasPath || !shell || !viewport) return;

    // Desktop-mode Android may use a fractional page scale even without pinch zoom.
    // Ignore actual magnification, not a scaled viewport that still spans the layout.
    const fitInbox = () => {
      if (
        !viewport.height ||
        (viewport.scale > 1 && viewport.width < document.documentElement.clientWidth - 2)
      )
        return;
      shell.style.setProperty("--inbox-height", viewport.height + "px");
      shell.style.setProperty("--inbox-top", viewport.offsetTop + "px");
      shell.toggleAttribute(
        "data-inbox-resized",
        viewport.offsetTop > 0 || viewport.height < window.innerHeight - 1,
      );
    };
    fitInbox();
    viewport.addEventListener("resize", fitInbox);
    viewport.addEventListener("scroll", fitInbox);
    window.addEventListener("resize", fitInbox);
    window.addEventListener("pageshow", fitInbox);
    return () => {
      viewport.removeEventListener("resize", fitInbox);
      viewport.removeEventListener("scroll", fitInbox);
      window.removeEventListener("resize", fitInbox);
      window.removeEventListener("pageshow", fitInbox);
      shell.style.removeProperty("--inbox-height");
      shell.style.removeProperty("--inbox-top");
      shell.removeAttribute("data-inbox-resized");
    };
  }, [isConversasPath]);

  const mobileControls = (
    <div
      className={
        isConversasPath
          ? "flex items-center justify-between gap-1 rounded-xl bg-muted px-2 py-1.5 [&_button]:min-h-11 [&_button]:min-w-10"
          : "flex items-center gap-1.5 shrink-0"
      }
    >
      <ThemeToggle />
      <LanguageSwitcher variant="compact" />
      <NotificationsBell companyId={company?.id} onNavigate={() => setMoreOpen(false)} />
      <button
        onClick={toggleSounds}
        title={
          soundsMuted
            ? t("common.unmute_sounds", undefined, "Ativar sons")
            : t("common.mute_sounds", undefined, "Silenciar sons")
        }
        className="size-9 grid place-items-center rounded-lg text-muted-foreground hover:text-foreground"
      >
        {soundsMuted ? <VolumeX className="size-[18px]" /> : <Volume2 className="size-[18px]" />}
      </button>
      <button
        onClick={signOut}
        title={t("nav.logout", undefined, "Sair")}
        className="size-9 grid place-items-center rounded-lg text-muted-foreground hover:text-foreground"
      >
        <LogOut className="size-[18px]" />
      </button>
    </div>
  );

  return (
    <div
      ref={shellRef}
      data-inbox-shell={isConversasPath || undefined}
      className="h-screen overflow-hidden flex flex-col bg-background text-foreground"
    >
      <TrialBanner company={company} isSuperAdmin={isSuperAdmin} />

      {/* Mobile / tablet-portrait top bar */}
      {!isConversasPath && (
        <header
          className="lg:hidden sticky top-0 z-30 flex items-center justify-between gap-3 px-4 py-3 text-foreground bg-card border-b border-border"
          style={{
            paddingTop: "max(0.75rem, env(safe-area-inset-top))",
            paddingLeft: "max(1rem, env(safe-area-inset-left))",
            paddingRight: "max(1rem, env(safe-area-inset-right))",
          }}
        >
          <div className="flex items-center min-w-0">
            <img
              src={logoFull.url}
              alt={brand.name}
              className="h-10 w-auto object-contain dark:brightness-0 dark:invert"
              loading="eager"
              decoding="async"
            />
          </div>
          {mobileControls}
        </header>
      )}

      <div className="flex flex-col lg:flex-row flex-1 min-h-0">
        {!isTrainingPath && (
          <Sidebar
            activePath={activePath}
            company={company}
            isSuperAdmin={isSuperAdmin}
            isAdmin={isAdmin}
            permissions={effectivePerms}
            isPartner={isPartner}
            primary={primary}
            companyName={companyName}
            companyLogo={companyLogo}
            signOut={signOut}
            collapsed={collapsed}
            onToggleCollapsed={() => setCollapsed((v) => {
              const next = !v;
              try { localStorage.setItem("sidebar_collapsed", String(next)); } catch {}
              return next;
            })}
            unreadConversations={unreadConversations}
            onNavigateStart={startModuleNavigation}
            userName={userName}
            userEmail={email}
            userAvatar={profile.avatar_url}
            userId={userId}
          />
        )}

        <div className="flex-1 min-w-0 min-h-0 flex flex-col">




          <main
            className={
              isTrainingPath
                 ? "relative flex-1 min-w-0 min-h-0 w-full overflow-y-auto bg-background"
                 : isConversasPath || isAutomacoesCanvasPath
                   ? "relative flex-1 min-w-0 min-h-0 w-full overflow-hidden"
                  : isCrmPath
                    ? "relative flex-1 min-w-0 min-h-0 w-full max-w-[1600px] 2xl:max-w-[1920px] mx-auto overflow-hidden px-3 pt-3 pb-24 sm:px-4 sm:pt-4 md:px-8 md:pt-6 lg:pb-6"
                   : "relative flex-1 min-w-0 min-h-0 overflow-y-auto px-3 pt-4 pb-28 sm:px-5 sm:pt-6 md:px-8 md:pt-8 lg:pb-10 w-full"
            }
          >
            {(pendingPath || routerBusy) && (
              <div className="absolute left-0 right-0 top-0 z-30 h-[2px] overflow-hidden bg-transparent" aria-hidden>
                 <div className="h-full w-full animate-pulse rounded-full bg-primary" />
              </div>
            )}
            <div className={isConversasPath || isCrmPath || isTrainingPath || isAutomacoesCanvasPath ? "contents" : "max-w-[1600px] 2xl:max-w-[1920px] w-full mx-auto"}>
              {children}
            </div>
          </main>
        </div>
      </div>

      {!isTrainingPath && (
        <MobileBottomNav items={mobileItems} onNavigateStart={startModuleNavigation} activePath={activePath} />
      )}
      <LazyOnboardingTour userId={userId} />


      <Sheet open={moreOpen} onOpenChange={setMoreOpen}>
        <SheetContent side="bottom" className="lg:hidden rounded-t-2xl max-h-[80vh] overflow-y-auto pb-[max(1rem,env(safe-area-inset-bottom))]">
          <SheetHeader className="text-left">
            <SheetTitle>{t("nav.more_modules", undefined, "Mais módulos")}</SheetTitle>
          </SheetHeader>
          {isConversasPath && mobileControls}
          <p className="mt-1 text-[11px] text-muted-foreground">
            {t("nav.more_modules_tip", undefined, "Módulos administrativos estão disponíveis no desktop.")}
          </p>

          <div className="mt-3 grid grid-cols-3 gap-2.5">
            {moreItems.map((it) => {
              const Icon = it.icon;
              const isTrackingItem = it.search?.tab === "tracking";
              const currentSearchTab = (loc.search as any)?.tab;
              const active = isTrackingItem
                ? activePath === it.to && currentSearchTab === "tracking"
                : activePath.startsWith(it.to);
              return (
                <Link
                  key={it.to + (it.search?.tab ? "?tab=" + it.search.tab : "")}
                  to={it.to}
                  search={it.search}
                  preload="intent"
                  onClick={() => {
                    startModuleNavigation(it.to);
                    setMoreOpen(false);
                  }}
                  className="flex min-h-[86px] flex-col items-center justify-center gap-1.5 rounded-2xl border border-[color:var(--hairline)] bg-[color:var(--panel)] px-2 py-3 text-center transition-colors active:scale-[.98] hover:bg-[color:var(--panel-2)]"
                   style={active ? { color: "var(--primary)", borderColor: "var(--primary)", background: "var(--accent)" } : undefined}
                >
                  <span
                    className="grid size-9 shrink-0 place-items-center rounded-xl"
                     style={{ background: active ? "var(--primary)" : "var(--muted)", color: active ? "var(--primary-foreground)" : undefined }}
                  >
                    <Icon className="size-[18px]" strokeWidth={2} />
                  </span>
                  <span className="text-[11px] font-semibold leading-tight line-clamp-2">{PATH_TO_NAV_KEY[it.to] ? t(PATH_TO_NAV_KEY[it.to], undefined, it.label) : it.label}</span>
                </Link>
              );
            })}
          </div>
        </SheetContent>
      </Sheet>

    </div>
  );
}

function Sidebar({
  activePath, company, isSuperAdmin, isAdmin, permissions, isPartner, primary, companyName, companyLogo, signOut, collapsed, onToggleCollapsed, unreadConversations, onNavigateStart, userName, userEmail, userAvatar, userId,
}: any) {
  const loc = useLocation();
  const { t, language, setLanguage, languages } = useLanguage();
  const flags = useFeatureFlags();
  const { muted: soundsMuted, toggle: toggleSounds } = useSoundsMuted();
  const [activeAgent, setActiveAgent] = useState<any>(null);

  useEffect(() => {
    if (!userId || !activePath.startsWith("/app/agente")) {
      setActiveAgent(null);
      return;
    }
    const fetchActiveAgent = async () => {
      const { data } = await supabase
        .from("agent_config")
        .select("avatar_traits, avatar_url, nome_agente")
        .eq("company_id", company?.id)
        .eq("tipo", "qualificacao") // ou logica para pegar o selecionado
        .limit(1)
        .maybeSingle();
      if (data) setActiveAgent(data);
    };
    fetchActiveAgent();
  }, [userId, company?.id, activePath]);

  const isFeatureVisible = (key?: string) => {
    if (!key) return true;
    if (isSuperAdmin) return true;
    const f = flags.find((x: FlagEntry) => x.key === key);
    if (!f) return true;
    return f.enabled;
  };
  const { capacidades: capsSidebar, carregando: capsSidebarCarregando } = useCapacidades();
  const isCapacidadeVisible = (slug?: string) => {
    if (!slug) return true;
    if (slug === "parceiro") return isPartner;
    return capsSidebarCarregando || capsSidebar.includes(slug);
  };



  const width = collapsed ? "w-[72px]" : "w-[248px]";

  return (
     <aside
      data-main-sidebar
      className={`hidden lg:flex ${width} shrink-0 h-full min-h-0 flex-col transition-[width] duration-200 bg-card text-foreground border-r border-border shadow-sm`}
     >
       <div className={`h-[72px] shrink-0 flex items-center border-b border-border ${collapsed ? "justify-center" : "gap-1 px-3"}`}>
         <Link to="/app/dashboard" title="Capiconversa" className={collapsed ? "grid size-11 place-items-center rounded-xl bg-muted overflow-hidden" : "flex-1 min-w-0 flex items-center justify-center"}>
           {collapsed ? <img src="/favicon.png" alt="Capiconversa" className="size-9 object-contain" /> : <img src={logoFull.url} alt={brand.name} className="h-11 w-full object-contain dark:brightness-0 dark:invert" />}
         </Link>
         {!collapsed && <button type="button" onClick={onToggleCollapsed} title={t("nav.collapse_menu", undefined, "Recolher menu")} aria-label={t("nav.collapse_menu", undefined, "Recolher menu")} className="grid size-9 shrink-0 place-items-center rounded-full bg-muted text-foreground hover:bg-accent"><ChevronsLeft className="size-5" /></button>}
       </div>


        <nav aria-label="Menu principal" className={`${collapsed ? "px-2" : "px-3"} py-3 flex-1 overflow-y-auto overflow-x-hidden space-y-4`}>
        {sections.map((sec, i) => {
          const visibleItems = sec.items.filter(
            (it: any) =>
              (!it.adminOnly || isAdmin) &&
              (!it.superOnly || isSuperAdmin) &&
              (!it.permission || Boolean(isSuperAdmin) || hasPermission(permissions, it.permission)) &&
              isFeatureVisible(it.flag) &&
              isCapacidadeVisible(it.capacidade),
          );
          if (visibleItems.length === 0) return null;
          return (
          <div key={sec.label}>
            {i > 0 && <div className="h-px bg-border mx-2 mb-3" />}
             {!collapsed && <div className="px-3 pb-2 text-[10px] font-bold uppercase text-muted-foreground">{sec.label === "Atendimento" ? t("nav.attendance", undefined, "Atendimento") : sec.label === "Gestão" ? t("nav.management", undefined, "Gestão") : sec.label}</div>}
            <div className="flex flex-col gap-[3px]">
              {visibleItems.map((item: any) => {
                const itemKey = (item.to || "") + (item.search?.tab ? "?tab=" + item.search.tab : "") + item.label;
                const isTrackingItem = item.search?.tab === "tracking";
                const isConexaoItem = item.to === "/app/conexao" && !isTrackingItem;
                const currentSearchTab = (loc.search as any)?.tab;
                const isAct = isTrackingItem
                  ? activePath === item.to && currentSearchTab === "tracking"
                  : isConexaoItem
                  ? activePath === item.to && currentSearchTab !== "tracking"
                  : activePath.startsWith(item.to!);
                return item.children
                  ? <NavGroup key={itemKey} item={item} activePath={activePath} primary={primary} collapsed={collapsed} isAdmin={isAdmin} onNavigateStart={onNavigateStart} />
                  : <NavLink key={itemKey} item={item} active={isAct} primary={primary} collapsed={collapsed} badgeCount={item.to === "/app/conversas" ? unreadConversations : 0} onNavigateStart={onNavigateStart} />;
              })}
            </div>
          </div>
          );
        })}
      </nav>

       <div className={`shrink-0 border-t border-border ${collapsed ? "p-3" : "p-3"}`}>
        {collapsed && <button type="button" onClick={onToggleCollapsed} title={t("nav.expand_menu", undefined, "Expandir menu")} aria-label={t("nav.expand_menu", undefined, "Expandir menu")} className="mb-3 grid size-10 place-items-center rounded-full bg-muted text-foreground hover:bg-accent"><ChevronsRight className="size-5" /></button>}

        {/* Seletor rápido de Idioma e Tema acessível direto na barra lateral */}
        <div className={`mb-2.5 flex ${collapsed ? "flex-col items-center gap-1.5" : "items-center gap-1.5 px-0.5"}`}>
          <LanguageSwitcher variant={collapsed ? "compact" : "segmented"} className={collapsed ? "justify-center" : "flex-1 justify-center"} />
          <ThemeToggle className={collapsed ? "size-9" : "size-8 rounded-xl"} />
        </div>

        <DropdownMenu>


          <DropdownMenuTrigger asChild>
            <button
              className={`w-full flex items-center gap-3 ${collapsed ? "px-0 justify-center" : "px-1"} py-1 rounded-lg hover:bg-muted transition-colors outline-none`}
              title={collapsed ? userName : undefined}
            >
              <div className="relative shrink-0">
                {activePath.startsWith("/app/agente") && (activeAgent?.avatar_traits || activeAgent?.avatar_url) ? (
                  <Suspense fallback={<div className="size-10 rounded-full bg-accent animate-pulse ring-2 ring-white/25" />}>
                    <AgentAvatar 
                      traits={activeAgent.avatar_traits} 
                      avatarUrl={activeAgent.avatar_url} 
                      size={40} 
                      className="ring-2 ring-white/25"
                    />
                  </Suspense>
                ) : (
                  <div
                    className="size-10 rounded-full grid place-items-center text-[13px] font-bold text-foreground bg-accent overflow-hidden ring-2 ring-border"
                  >
                    {userAvatar ? (
                      <img src={userAvatar} alt={userName} className="size-full object-cover" />
                    ) : (
                      (userName || "U").slice(0, 1).toUpperCase()
                    )}
                  </div>
                )}
                {unreadConversations > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-[16px] px-1 rounded-full bg-destructive text-destructive-foreground text-[9px] font-bold grid place-items-center ring-2 ring-card">
                    {unreadConversations > 9 ? "9+" : unreadConversations}
                  </span>
                )}
              </div>
              {!collapsed && (
                <>
                  <div className="min-w-0 flex-1 text-left">
                    <div className="text-[13px] font-semibold truncate text-foreground leading-tight" title={(activePath.startsWith("/app/agente") && activeAgent?.nome_agente) || userName}>
                      {(activePath.startsWith("/app/agente") && activeAgent?.nome_agente) || userName}
                    </div>
                    <div className="text-[11px] text-muted-foreground truncate leading-tight" title={userEmail}>{userEmail}</div>
                  </div>
                  <ChevronDown className="size-4 text-muted-foreground shrink-0" />
                </>
              )}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start" className="w-60 mb-1">
            <DropdownMenuLabel>
              <div className="flex flex-col">
                <span className="text-sm font-semibold truncate">{userName}</span>
                <span className="text-xs text-muted-foreground truncate">{userEmail}</span>
              </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <div className="px-1 py-0.5">
              <NotificationsBell companyId={company?.id} variant="menu" />
            </div>
            <DropdownMenuItem onClick={(e) => { e.preventDefault(); toggleSounds(); }}>
              {soundsMuted ? <VolumeX className="size-4 mr-2" /> : <Volume2 className="size-4 mr-2" />}
              {soundsMuted ? t("common.unmute_sounds", undefined, "Ativar sons") : t("common.mute_sounds", undefined, "Silenciar sons")}
            </DropdownMenuItem>
            <div className="px-1 py-0.5">
              <ThemeToggle variant="menu" />
            </div>



            <DropdownMenuItem asChild>
              <Link to="/app/configuracoes"><UserIcon className="size-4 mr-2" />{t("nav.my_profile", undefined, "Meu perfil")}</Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link to="/app/configuracoes"><Settings className="size-4 mr-2" />{t("nav.settings", undefined, "Configurações")}</Link>
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => window.dispatchEvent(new Event("tour:start"))}>
              <Zap className="size-4 mr-2" />{t("common.retake_tour", undefined, "Fazer tour novamente")}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="text-[11px] font-semibold uppercase text-muted-foreground flex items-center gap-1.5 py-1">
              <Globe className="size-3.5 text-primary" /> {t("common.language", undefined, "Idioma")}
            </DropdownMenuLabel>
            {languages.map((l) => (
              <DropdownMenuItem
                key={l.code}
                onClick={() => setLanguage(l.code)}
                className="flex items-center justify-between cursor-pointer text-xs py-1.5"
              >
                <span className="flex items-center gap-2">
                  <span className="text-sm">{l.flag}</span>
                  <span className={l.code === language ? "font-bold text-primary" : ""}>{l.nativeName}</span>
                </span>
                {l.code === language && <Check className="size-3.5 text-primary" />}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={signOut} className="text-destructive focus:text-destructive">
              <LogOut className="size-4 mr-2" />{t("nav.logout", undefined, "Sair")}
            </DropdownMenuItem>

          </DropdownMenuContent>
        </DropdownMenu>
       </div>
    </aside>
  );
}



function NavLink({ item, active, primary, collapsed, badgeCount, onNavigateStart }: { item: NavItem; active: boolean; primary: string; collapsed?: boolean; badgeCount?: number; onNavigateStart?: (to?: string) => void }) {
  const Icon = item.icon;
  const { t } = useLanguage();
  const navKey = item.search?.tab === "tracking" ? "nav.tracking" : item.to ? PATH_TO_NAV_KEY[item.to] : undefined;
  const displayLabel = navKey ? t(navKey, undefined, item.label) : item.label;
  return (
    <Link
      to={item.to}
      search={item.search as any}
      preload="intent"
      onPointerDown={() => onNavigateStart?.(item.to)}
      onClick={(event) => {
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        onNavigateStart?.(item.to);
      }}
      title={collapsed ? displayLabel : undefined}
      className={`group relative flex items-center ${collapsed ? "justify-center px-0 py-2.5 [@media(max-height:820px)]:py-1.5" : "gap-3 px-3 py-2 [@media(max-height:820px)]:py-1.5"} rounded-lg text-[13.5px] font-medium whitespace-nowrap transition-colors ${
        active
           ? "bg-accent text-primary font-bold"
          : "text-foreground hover:bg-muted"
      }`}
    >
      <div className="relative shrink-0">
        <Icon
          className="size-[17px] transition-colors"
          strokeWidth={active ? 2.2 : 1.9}
        />
        {collapsed && !!badgeCount && badgeCount > 0 && (
          <span className="absolute -top-1.5 -right-1.5 min-w-[15px] h-[15px] px-1 rounded-full bg-red-500 text-white text-[9px] font-bold grid place-items-center ring-2 ring-[color:var(--brand)]">
            {badgeCount > 9 ? "9+" : badgeCount}
          </span>
        )}
      </div>
      {!collapsed && (
        <>
          <span className="flex-1 truncate">{displayLabel}</span>
          {!!badgeCount && badgeCount > 0 && (
          <span className="min-w-[18px] h-[18px] px-1.5 rounded-full bg-destructive text-destructive-foreground text-[10px] font-bold grid place-items-center">
              {badgeCount > 99 ? "99+" : badgeCount}
            </span>
          )}
          {item.tag && (
            <span
              className={`text-[9.5px] font-bold px-1.5 py-0.5 rounded ${
                active ? "bg-card text-foreground" : "bg-muted text-muted-foreground"
              }`}
            >
              {item.tag}
            </span>
          )}
        </>
      )}
    </Link>
  );
}


function NavGroup({ item, activePath, primary, collapsed, isAdmin, onNavigateStart }: { item: NavItem; activePath: string; primary: string; collapsed?: boolean; isAdmin?: boolean; onNavigateStart?: (to?: string) => void }) {
  const { t } = useLanguage();
  const navKey = item.to ? PATH_TO_NAV_KEY[item.to] : undefined;
  const displayLabel = navKey ? t(navKey, undefined, item.label) : item.label;
  const children = (item.children || []).filter((c) => !c.adminOnly || isAdmin);
  const anyActive = useMemo(() => children.some((c) => c.to && activePath.startsWith(c.to)), [children, activePath]);
  const [open, setOpen] = useState<boolean>(() => {
    if (typeof window === "undefined") return anyActive;
    const saved = localStorage.getItem(`navgroup_${item.label}`);
    return saved === null ? anyActive : saved === "1";
  });
  useEffect(() => { if (anyActive) setOpen(true); }, [anyActive]);
  useEffect(() => { try { localStorage.setItem(`navgroup_${item.label}`, open ? "1" : "0"); } catch {} }, [open, item.label]);

  const Icon = item.icon;

  if (collapsed) {
    // Em modo colapsado, mostra apenas os filhos como ícones diretos
    return (
      <>
        {children.map((c) => (
          <NavLink key={c.to} item={c} active={!!c.to && activePath.startsWith(c.to)} primary={primary} collapsed onNavigateStart={onNavigateStart} />
        ))}
      </>
    );
  }

  return (
    <div className="flex flex-col">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`relative flex items-center gap-3 px-3 py-2 rounded-lg text-[13.5px] font-medium whitespace-nowrap transition-colors ${
           anyActive ? "bg-accent text-primary" : "text-foreground hover:bg-muted"
        }`}
      >
        <Icon className="size-[17px] shrink-0" strokeWidth={anyActive ? 2.2 : 1.9} />
        <span className="flex-1 text-left truncate">{displayLabel}</span>
        <ChevronDown className={`size-3.5 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="ml-3 pl-3 mt-0.5 border-l border-border flex flex-col gap-[2px]">
          {children.map((c) => (
            <NavLink key={c.to} item={c} active={!!c.to && activePath.startsWith(c.to)} primary={primary} onNavigateStart={onNavigateStart} />
          ))}
        </div>
      )}
    </div>
  );
}



function WhatsappStatusPill() {
  const { t } = useLanguage();
  const status = useWhatsappStatus();
  const connected = status === "connected";
  const connecting = status === "connecting";
  const label = connected ? t("connection.connected", undefined, "WhatsApp conectado") : connecting ? t("connection.connecting", undefined, "Conectando…") : t("connection.disconnected", undefined, "WhatsApp desconectado");
  const color = connected ? "#16a34a" : connecting ? "#f59e0b" : "#dc2626";
  return (
    <div
      className="flex items-center gap-2 text-[13.5px] font-medium px-3 py-1.5 rounded-full bg-[color:var(--panel)] border border-[color:var(--hairline)]"
      style={{ color }}
    >
      <span className="size-1.5 rounded-full" style={{ background: color, boxShadow: `0 0 10px ${color}` }} />
      {label}
    </div>
  );
}

function WhatsappDisconnectedBanner() {
  const { t } = useLanguage();
  const status = useWhatsappStatus();
  if (status !== "disconnected") return null;
  return (
    <div className="flex items-center justify-between gap-3 px-4 lg:px-6 py-2 bg-red-50 border-b border-red-200 text-red-700 text-[13px]">
      <div className="flex items-center gap-2">
        <span className="size-2 rounded-full bg-red-600 animate-pulse" />
        <span className="font-medium">{t("connection.disconnected", undefined, "WhatsApp desconectado.")} </span>
        <span className="hidden sm:inline text-red-600/80">{t("connection.check_battery", undefined, "Verifique internet/bateria do celular e reconecte.")}</span>
      </div>
      <Link to="/app/conexao" search={{ tab: undefined }} className="text-[12.5px] font-semibold underline underline-offset-2 hover:text-red-800">
        {t("connection.go_to_connection", undefined, "Ir para Conexão")}
      </Link>
    </div>
  );
}

function LazyOnboardingTour({ userId }: { userId?: string | null }) {
  const [mountTour, setMountTour] = useState(() => {
    if (!userId || typeof window === "undefined") return false;
    try {
      return !localStorage.getItem(`capiversa_tour_done_${userId}`);
    } catch {
      return false;
    }
  });
  const [startImmediately, setStartImmediately] = useState(false);

  useEffect(() => {
    if (!userId || mountTour) return;
    try {
      if (!localStorage.getItem(`capiversa_tour_done_${userId}`)) {
        setMountTour(true);
        return;
      }
    } catch { /* ignore */ }
    const onStart = () => {
      setStartImmediately(true);
      setMountTour(true);
    };
    window.addEventListener("tour:start", onStart, { once: true });
    return () => window.removeEventListener("tour:start", onStart);
  }, [userId, mountTour]);

  if (!mountTour) return null;
  return (
    <Suspense fallback={null}>
      <OnboardingTour userId={userId} startImmediately={startImmediately} />
    </Suspense>
  );
}

