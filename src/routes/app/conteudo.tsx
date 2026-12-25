import { useEffect, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  Send,
  MessageSquare,
  BarChart3,
  Layers,
  Activity,
  Stethoscope,
  Sparkles,
} from "lucide-react";
import { MetaContentCenter } from "@/components/content/meta-content-center";
import { MetaContentHistory, MetaDiagnosticsPanel } from "@/components/content/meta-content-history";
import { OmnichannelPublisher } from "@/components/content/omnichannel-publisher";
import { OmnichannelCommentsInbox } from "@/components/content/omnichannel-comments-inbox";
import { OmnichannelAnalytics } from "@/components/content/omnichannel-analytics";
import { listSocialAccounts } from "@/lib/omnichannel-content.functions";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { brand } from "@/config/brand";
import { useLanguage } from "@/lib/i18n/context";
import type { SocialAccount } from "@/lib/social-content.types";
import { requirePermission } from "@/lib/route-guards";

type ContentSearch = {
  tab?: string;
  channel?: string;
  post?: string;
};

export const Route = createFileRoute("/app/conteudo")({
  beforeLoad: ({ context }) => requirePermission(context, "conteudo.publish"),
  validateSearch: (search: Record<string, unknown>): ContentSearch => ({
    tab: typeof search.tab === "string" && search.tab ? search.tab : undefined,
    channel: typeof search.channel === "string" && search.channel ? search.channel : undefined,
    post: typeof search.post === "string" && search.post ? search.post : undefined,
  }),
  head: () => ({ meta: [{ title: `${brand.name} — Contenido Multicanal` }] }),
  component: ConteudoPage,
});

function ConteudoPage() {
  const { t, tr } = useLanguage();
  const search = Route.useSearch();
  const navigate = useNavigate({ from: "/app/conteudo" });
  const listAccountsFn = useServerFn(listSocialAccounts);

  const [accounts, setAccounts] = useState<SocialAccount[]>([]);
  const [accountsLoading, setAccountsLoading] = useState(true);
  const initialTab = search.tab || (search.channel || search.post ? "live" : "publish");
  const [activeTab, setActiveTab] = useState<string>(initialTab);

  useEffect(() => {
    if (search.tab && search.tab !== activeTab) {
      setActiveTab(search.tab);
    } else if (!search.tab && (search.channel || search.post) && activeTab !== "live") {
      setActiveTab("live");
    }
  }, [search.tab, search.channel, search.post]);

  useEffect(() => {
    let alive = true;
    setAccountsLoading(true);
    listAccountsFn()
      .then((res) => {
        if (alive && res?.accounts) {
          setAccounts(res.accounts);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setAccountsLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [listAccountsFn]);

  const handleTabChange = (val: string) => {
    setActiveTab(val);
    void navigate({
      search: { ...search, tab: val },
      replace: true,
      resetScroll: false,
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-[26px] font-extrabold tracking-tight text-foreground flex items-center gap-2">
            <span>{t("content.title", undefined, tr("Central de Contenido y Redes", "Central de Conteúdo & Redes", "Content & Social Hub"))}</span>
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20 font-bold uppercase tracking-wider">
              {t("content.multichannel", undefined, "Multicanal")}
            </span>
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            {t("content.subtitle", undefined, "Publique, agende, responda comentários públicos e acompanhe estatísticas no Instagram, Facebook, TikTok e YouTube.")}
          </p>
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={handleTabChange} className="space-y-6">
        <TabsList className="bg-muted/50 p-1 rounded-2xl border border-[color:var(--hairline)] flex-wrap h-auto gap-1">
          <TabsTrigger value="publish" className="rounded-xl text-xs font-semibold gap-1.5 py-2">
            <Send className="size-3.5 text-primary" />
            <span>{t("content.tab_publish", undefined, "Publicar e Programar")}</span>
          </TabsTrigger>
          <TabsTrigger value="comments" className="rounded-xl text-xs font-semibold gap-1.5 py-2">
            <MessageSquare className="size-3.5 text-amber-500" />
            <span>{t("content.tab_comments", undefined, "Comentários e Vendas")}</span>
          </TabsTrigger>
          <TabsTrigger value="analytics" className="rounded-xl text-xs font-semibold gap-1.5 py-2">
            <BarChart3 className="size-3.5 text-emerald-500" />
            <span>{t("content.tab_analytics", undefined, "Estatísticas & IA")}</span>
          </TabsTrigger>
          <TabsTrigger value="live" className="rounded-xl text-xs font-semibold gap-1.5 py-2">
            <Layers className="size-3.5" />
            <span>{t("content.tab_live", undefined, "Feeds de Perfis")}</span>
          </TabsTrigger>
          <TabsTrigger value="history" className="rounded-xl text-xs font-semibold gap-1.5 py-2">
            <Activity className="size-3.5" />
            <span>{t("content.tab_history", undefined, "Histórico Bruto")}</span>
          </TabsTrigger>
          <TabsTrigger value="diagnostics" className="rounded-xl text-xs font-semibold gap-1.5 py-2">
            <Stethoscope className="size-3.5 text-blue-500" />
            <span>{t("content.tab_diagnostics", undefined, "Diagnóstico")}</span>
          </TabsTrigger>
        </TabsList>

        {/* 1. Publicador e Agendador Multicanal */}
        <TabsContent value="publish" className="mt-0 focus-visible:outline-none">
          <OmnichannelPublisher
            accounts={accounts}
            accountsLoading={accountsLoading}
            onPublished={() => setActiveTab("history")}
          />
        </TabsContent>

        {/* 2. Bandeja Unificada de Comentários */}
        <TabsContent value="comments" className="mt-0 focus-visible:outline-none">
          <OmnichannelCommentsInbox initialPostId={search.post} />
        </TabsContent>

        {/* 3. Painel de Estatísticas & Métricas Propietárias */}
        <TabsContent value="analytics" className="mt-0 focus-visible:outline-none">
          <OmnichannelAnalytics accounts={accounts} />
        </TabsContent>

        {/* 4. Feeds dos Perfis ao Vivo */}
        <TabsContent value="live" className="mt-0 focus-visible:outline-none">
          <MetaContentCenter
            requestedChannel={search.channel}
            requestedPost={search.post}
            onRouteSelection={(channel, post) => {
              void navigate({
                search: { ...search, channel: channel || undefined, post: post || undefined },
                replace: true,
                resetScroll: false,
              });
            }}
          />
        </TabsContent>

        {/* 5. Histórico e Auditoria */}
        <TabsContent value="history" className="mt-0 focus-visible:outline-none">
          <MetaContentHistory />
        </TabsContent>

        {/* 6. Diagnóstico Técnico de Conexões */}
        <TabsContent value="diagnostics" className="mt-0 focus-visible:outline-none">
          <MetaDiagnosticsPanel />
        </TabsContent>
      </Tabs>
    </div>
  );
}
