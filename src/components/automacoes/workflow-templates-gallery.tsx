import { useLanguage } from "@/lib/i18n/context";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Sparkles,
  ArrowRight,
  Clock,
  MessageSquare,
  MessageSquareQuote,
  Bot,
} from "lucide-react";

interface WorkflowTemplatesGalleryProps {
  connections: { instances: any[]; stages: any[]; pipelines: any[] };
  onSelectTemplate: (tpl: any) => void;
}

export function WorkflowTemplatesGallery({ connections, onSelectTemplate }: WorkflowTemplatesGalleryProps) {
  const { t, tr } = useLanguage();

  const templates = [
    {
      id: "comment_to_dm",
      title: t("automations.tpl_comment_to_dm_title", undefined, "Comment-to-DM Instagram/Facebook"),
      description: t(
        "automations.tpl_comment_to_dm_desc",
        undefined,
        "Converta comentários em vendas: envie DM privado instantâneo e responda publicamente com retardo humano."
      ),
      icon: MessageSquareQuote,
      channelRequired: "meta",
      channelLabel: "Instagram & Facebook",
      color: "from-fuchsia-500/10 via-pink-500/10 to-rose-500/10 border-pink-200/60 dark:border-pink-900/40",
      badgeColor: "bg-pink-500/10 text-pink-700 dark:text-pink-400 border-pink-200",
      badge: tr("Alta conversión", "Alta Conversão", "High Conversion"),
    },
    {
      id: "keyword_responder",
      title: t("automations.tpl_keyword_title", undefined, "Auto-resposta por Palavra-Chave"),
      description: t(
        "automations.tpl_keyword_desc",
        undefined,
        "Detecte palavras como 'preço', 'catálogo' ou 'info' no WhatsApp/Direct e envie resposta imediata."
      ),
      icon: MessageSquare,
      channelRequired: "whatsapp_or_meta",
      channelLabel: "WhatsApp & Instagram",
      color: "from-emerald-500/10 via-teal-500/10 to-cyan-500/10 border-emerald-200/60 dark:border-emerald-900/40",
      badgeColor: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-200",
      badge: "Inbound 24/7",
    },
    {
      id: "welcome_triage",
      title: t("automations.tpl_welcome_title", undefined, "Boas-vindas e Triagem de Leads"),
      description: t(
        "automations.tpl_welcome_desc",
        undefined,
        "Receba novos contatos cordialmente, cadastre no CRM e transfira o atendimento ao Agente de IA."
      ),
      icon: Bot,
      channelRequired: "any",
      channelLabel: tr("Todos los canales", "Todos os Canais", "All Channels"),
      color: "from-blue-500/10 via-indigo-500/10 to-violet-500/10 border-blue-200/60 dark:border-blue-900/40",
      badgeColor: "bg-blue-500/10 text-blue-700 dark:text-blue-400 border-blue-200",
      badge: tr("Triaje inteligente", "Triagem Inteligente", "Smart Triage"),
    },
    {
      id: "followup_24h",
      title: t("automations.tpl_followup_title", undefined, "Follow-up 24h de Propostas"),
      description: t(
        "automations.tpl_followup_desc",
        undefined,
        "Envie um lembrete automático 24h após enviar orçamento para reaquecer negociações frias."
      ),
      icon: Clock,
      channelRequired: "whatsapp_or_meta",
      channelLabel: "CRM & WhatsApp",
      color: "from-amber-500/10 via-orange-500/10 to-amber-600/10 border-amber-200/60 dark:border-amber-900/40",
      badgeColor: "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-200",
      badge: tr("Cierre", "Fechamento", "Closing"),
    },
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
        <div>
          <h2 className="text-lg font-semibold tracking-tight flex items-center gap-2">
            <Sparkles className="size-5 text-[var(--brand)]" />
            {t("automations.templates_gallery", undefined, "Modelos Prontos em 1 Clique")}
          </h2>
          <p className="text-xs text-muted-foreground">
            {t("automations.templates_desc", undefined, "Inicie com automações validadas para vendas, resposta a comentários e triagem.")}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {templates.map((tpl) => {
          const Icon = tpl.icon;
          return (
            <div
              key={tpl.id}
              className={`rounded-2xl border p-4 bg-gradient-to-b ${tpl.color} flex flex-col justify-between space-y-4 hover:shadow-md transition-all`}
            >
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="p-2 rounded-xl bg-card shadow-xs">
                    <Icon className="size-5 text-foreground" />
                  </div>
                  <Badge variant="outline" className={`text-[10px] font-semibold ${tpl.badgeColor}`}>
                    {tpl.badge}
                  </Badge>
                </div>

                <div>
                  <h3 className="font-semibold text-sm leading-snug">{tpl.title}</h3>
                  <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                    {tpl.description}
                  </p>
                </div>
              </div>

              <div className="pt-2 border-t border-border/40 flex items-center justify-between">
                <span className="text-[11px] font-medium text-muted-foreground">
                  {tpl.channelLabel}
                </span>
                <Button
                  size="sm"
                  onClick={() => onSelectTemplate(tpl)}
                  className="h-8 text-xs font-semibold bg-[var(--brand)] text-white hover:bg-[var(--brand)]/90 gap-1.5"
                >
                  {t("automations.use_template", undefined, "Usar")}
                  <ArrowRight className="size-3" />
                </Button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ============================================================================
