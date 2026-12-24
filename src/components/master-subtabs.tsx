import { Link, useLocation } from "@tanstack/react-router";
import { useMasterT } from "@/lib/i18n/master-translations";
import { useLanguage } from "@/lib/i18n/context";

export type MasterTab = { to: string; label: string; search?: Record<string, string> };


/** Grupos do painel master: 6 itens no menu, sub-abas dentro de cada grupo. */
export const masterGroups: { id: string; tabs: MasterTab[] }[] = [
  {
    id: "clientes",
    tabs: [{ to: "/master/clientes", label: "Clientes" }],
  },

  {
    id: "financeiro",
    tabs: [{ to: "/master/financeiro", label: "Financeiro" }],
  },
  {
    id: "crm-admin",
    tabs: [{ to: "/master/crm-admin", label: "CRM Admin" }],
  },

  {
    id: "catalogo",
    tabs: [
      { to: "/master/planos", label: "Planos" },
      { to: "/master/addons", label: "Upgrades" },
      { to: "/master/plugins", label: "Plugins" },
    ],
  },
  {
    id: "suporte",
    tabs: [
      { to: "/master/suporte", label: "Tickets" },
      { to: "/master/suporte", label: "Métricas", search: { v: "metricas" } },
      { to: "/master/suporte", label: "Automação", search: { v: "automacao" } },
      { to: "/master/suporte", label: "Respostas rápidas", search: { v: "macros" } },
    ],
  },

  {
    id: "sistema",
    tabs: [
      { to: "/master/diagnostico", label: "Monitoramento WhatsApp" },
      { to: "/master/sistema", label: "Inteligência Artificial" },
      { to: "/master/sistema", label: "Armazenamento", search: { v: "armazenamento" } },
      { to: "/master/sistema", label: "Popups e Avisos", search: { v: "popups" } },
      { to: "/master/configuracoes", label: "Webhooks" },
      { to: "/master/feature-flags", label: "Feature flags" },
      { to: "/master/notificacoes", label: "Notificações" },
    ],
  },
  {
    id: "sugestoes",
    tabs: [{ to: "/master/sugestoes", label: "Sugestões" }],
  },
];

function matchesTabPath(pathname: string, to: string) {
  return pathname === to || pathname.startsWith(`${to}/`);
}

export function groupForPath(pathname: string) {
  return masterGroups.find((g) => g.tabs.some((t) => matchesTabPath(pathname, t.to))) ?? null;
}

export function MasterSubTabs() {
  const { mt } = useMasterT();
  const { tr } = useLanguage();
  const loc = useLocation();
  const group = groupForPath(loc.pathname);
  if (!group || group.tabs.length < 2) return null;

  return (
    <nav
      aria-label={tr("Subsecciones del panel master", "Subseções do painel master", "Master panel subsections")}
      className="border-b border-[color:var(--hairline)] bg-card px-3 sm:px-4 md:px-8"
    >
      <div className="max-w-[1600px] 2xl:max-w-[1920px] mx-auto flex items-center gap-1 overflow-x-auto no-scrollbar">
        {group.tabs.map((t) => {
          const currentV = (loc.search as Record<string, unknown> | undefined)?.v as string | undefined;
          const tabV = t.search?.v;
          const active = matchesTabPath(loc.pathname, t.to) && (currentV ?? "") === (tabV ?? "");
          return (
            <Link
              key={`${t.to}-${tabV ?? ""}`}
              to={t.to}
              search={(t.search ?? {}) as never}
              aria-current={active ? "page" : undefined}
              className={`relative shrink-0 px-3 py-2.5 text-[13px] font-medium whitespace-nowrap transition-colors ${
                active ? "text-[color:var(--brand-text)]" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {mt(t.label)}
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute left-2 right-2 -bottom-px h-[2px] rounded-full"
                  style={{ background: "var(--brand)" }}
                />
              )}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
