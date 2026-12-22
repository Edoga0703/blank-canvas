// src/components/automations/palette/AutomationPalette.tsx
import { useMemo, useState } from "react";
import {
  ArrowRightLeft,
  BarChart3,
  Bell,
  Bot,
  CalendarCheck,
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  Clock,
  Clock3,
  Edit,
  FileCode2,
  FileText,
  GitBranch,
  Globe,
  Headphones,
  Image,
  ListChecks,
  Mail,
  Megaphone,
  MessageCircle,
  MessageSquare,
  MessageSquareDashed,
  MessageSquarePlus,
  MessagesSquare,
  MoveRight,
  Reply,
  ScanText,
  Search,
  Send,
  Shuffle,
  Sparkles,
  Split,
  Square,
  Tag,
  Target,
  TextCursorInput,
  UserCheck,
  UserCog,
  UserPlus,
  Users,
  Webhook,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  AUTOMATION_NODE_CATALOG,
  type AutomationCatalogGroup,
  type AutomationLang,
} from "@/lib/automations/node-catalog";

const tr = (lang: AutomationLang, pt: string, es: string, en: string) =>
  lang === "pt" ? pt : lang === "en" ? en : es;

const GROUP_ORDER: AutomationCatalogGroup[] = [
  "triggers_messaging",
  "triggers_crm_external",
  "logic_control",
  "actions_messaging",
  "actions_crm",
  "actions_ai_integrations",
];

function groupTitle(group: AutomationCatalogGroup, lang: AutomationLang): string {
  switch (group) {
    case "triggers_messaging":
      return tr(lang, "Gatilhos de Mensagem", "Disparadores de Mensajería", "Messaging Triggers");
    case "triggers_crm_external":
      return tr(lang, "Gatilhos CRM e Externos", "Disparadores CRM y Externos", "CRM & External Triggers");
    case "logic_control":
      return tr(lang, "Lógica e Controle", "Lógica y Control", "Logic & Control");
    case "actions_messaging":
      return tr(lang, "Ações de Mensagem", "Acciones de Mensajería", "Messaging Actions");
    case "actions_crm":
      return tr(lang, "Ações de CRM", "Acciones CRM", "CRM Actions");
    case "actions_ai_integrations":
      return tr(lang, "IA, Meta e Integrações", "IA, Meta e Integraciones", "AI, Meta & Integrations");
  }
}

const ICONS: Record<string, any> = {
  ArrowRightLeft,
  BarChart3,
  Bell,
  Bot,
  CalendarCheck,
  CalendarPlus,
  Clock,
  Clock3,
  Edit,
  FileCode2,
  FileText,
  GitBranch,
  Globe,
  Headphones,
  Image,
  ListChecks,
  Mail,
  Megaphone,
  MessageCircle,
  MessageSquare,
  MessageSquareDashed,
  MessageSquarePlus,
  MessagesSquare,
  MoveRight,
  Reply,
  ScanText,
  Send,
  Shuffle,
  Sparkles,
  Split,
  Square,
  Tag,
  Target,
  TextCursorInput,
  UserCheck,
  UserCog,
  UserPlus,
  Users,
  Webhook,
};

interface AutomationPaletteProps {
  lang: AutomationLang;
  onAddNode: (type: string, label: string) => void;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
}

export function AutomationPalette({
  lang,
  onAddNode,
  collapsed = false,
  onToggleCollapse,
}: AutomationPaletteProps) {
  const [query, setQuery] = useState("");

  const filteredByGroup = useMemo(() => {
    const q = query.trim().toLowerCase();
    const map = new Map<AutomationCatalogGroup, typeof AUTOMATION_NODE_CATALOG>();
    for (const g of GROUP_ORDER) map.set(g, []);

    for (const item of AUTOMATION_NODE_CATALOG) {
      if (q) {
        const hay = `${item.label[lang]} ${item.description[lang]} ${item.type}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }
      map.get(item.group)?.push(item);
    }
    return map;
  }, [lang, query]);

  if (collapsed) {
    return (
      <aside className="w-10 border-r bg-card/60 backdrop-blur flex flex-col items-center py-3 shrink-0 z-10">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          onClick={onToggleCollapse}
          title={tr(lang, "Expandir paleta", "Expandir paleta", "Expand palette")}
        >
          <ChevronRight className="h-4 w-4" />
        </Button>
      </aside>
    );
  }

  return (
    <aside className="w-64 border-r bg-card/60 backdrop-blur p-3 space-y-3 overflow-y-auto shrink-0 z-10 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-[11px] uppercase tracking-wider text-muted-foreground">
          {tr(lang, "Nós", "Nodos", "Nodes")} ({AUTOMATION_NODE_CATALOG.length})
        </span>
        {onToggleCollapse && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-6 w-6"
            onClick={onToggleCollapse}
            title={tr(lang, "Recolher paleta", "Colapsar paleta", "Collapse palette")}
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
        )}
      </div>

      <div className="relative">
        <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={tr(lang, "Buscar nó...", "Buscar nodo...", "Search node...")}
          className="h-8 pl-8 text-xs"
        />
      </div>

      <div className="space-y-4">
        {GROUP_ORDER.map((group) => {
          const items = filteredByGroup.get(group) || [];
          if (items.length === 0) return null;
          return (
            <div key={group} className="space-y-1.5">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground px-1">
                {groupTitle(group, lang)}
              </div>
              <div className="space-y-1">
                {items.map((item) => {
                  const Icon = ICONS[item.icon] || Sparkles;
                  const label = item.label[lang];
                  return (
                    <button
                      key={item.type}
                      type="button"
                      draggable
                      onDragStart={(e) => {
                        const payload = JSON.stringify({ type: item.type, label });
                        e.dataTransfer.setData("application/reactflow", payload);
                        e.dataTransfer.setData("application/capiversa-node", payload);
                        e.dataTransfer.effectAllowed = "move";
                      }}
                      onClick={() => onAddNode(item.type, label)}
                      title={item.description[lang]}
                      className="w-full flex items-center gap-2 rounded-md border border-transparent hover:border-border bg-background/60 hover:bg-accent/60 px-2 py-1.5 text-left transition-colors cursor-grab active:cursor-grabbing"
                    >
                      <span
                        className={`h-6 w-6 rounded flex items-center justify-center border shrink-0 ${item.accentClass}`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium text-[11px] leading-tight truncate">
                          {label}
                        </span>
                        <span className="block text-[9px] text-muted-foreground truncate">
                          {item.type}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </aside>
  );
}
