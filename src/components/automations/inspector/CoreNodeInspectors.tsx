// src/components/automations/inspector/CoreNodeInspectors.tsx
// Inspectores especializados para nodos núcleo de mensajería, CRM, Telegram, Meta e IA (100% i18n ES/PT/EN).
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useLanguage } from "@/lib/i18n/context";
import {
  listMetaPostsForInstanceFn,
  uploadAutomationMediaFn,
  listApprovedHsmTemplatesFn,
} from "@/lib/automations/functions";
import {
  Bot,
  Check,
  Clock,
  FileCheck2,
  FormInput,
  Image,
  ListChecks,
  Loader2,
  MessageSquareQuote,
  Plus,
  Send,
  ShoppingBag,
  TrendingUp,
  Upload,
  UserPlus,
  X,
  Zap,
} from "lucide-react";

export interface CoreNodeInspectorsProps {
  node: { id: string; data: { type: string; config?: Record<string, any> } };
  auxData: {
    instances: any[];
    stages: any[];
    pipelines: any[];
    owners?: any[];
    products?: Array<{ id: string; nome: string; preco?: number | null; foto_url?: string | null; categoria?: string | null }>;
    quickReplies?: Array<{ id: string; titulo: string; atalho?: string | null; texto?: string; tipo?: string; media_url?: string | null }>;
  };
  approvedHsmTemplates: Array<{
    id: string;
    nome: string;
    idioma: string | null;
    categoria: string | null;
    status: string | null;
  }>;
  hsmLoadError: boolean;
  onHsmReloaded: (
    templates: Array<{ id: string; nome: string; idioma: string | null; categoria: string | null; status: string | null }>,
    failed: boolean
  ) => void;
  updateNodeConfig: (nodeId: string, key: string, value: unknown) => void;
  patchNodeConfig: (nodeId: string, patch: Record<string, unknown>) => void;
  onPortRemoved: (nodeId: string, portId: string) => void;
}

function VariableChips({ onInsert }: { onInsert: (variable: string) => void }) {
  const { tr } = useLanguage();
  const vars: Array<{ label: string; tag: string }> = [
    { label: tr("Nombre Lead", "Nome do Lead", "Lead Name"), tag: "{{lead_name}}" },
    { label: tr("Teléfono / ID", "Telefone / ID", "Phone / ID"), tag: "{{card.numero}}" },
    { label: tr("Correo", "E-mail", "Email"), tag: "{{card.email}}" },
    { label: tr("Valor CRM", "Valor CRM", "CRM Value"), tag: "{{card.valor}}" },
    { label: tr("Msg Disparador", "Msg Gatilho", "Trigger Msg"), tag: "{{trigger.text}}" },
    { label: tr("Última Respuesta", "Última Resposta", "Last Reply"), tag: "{{lastReply.text}}" },
    { label: tr("Autor (Meta)", "Autor (Meta)", "Author (Meta)"), tag: "{{author}}" },
    { label: tr("ID del Post", "ID do Post", "Post ID"), tag: "{{post_id}}" },
  ];
  return (
    <div className="flex flex-wrap items-center gap-1 pt-1">
      <span className="text-[10px] text-muted-foreground mr-1">{tr("Insertar:", "Inserir:", "Insert:")}</span>
      {vars.map((v) => (
        <button
          key={v.tag}
          type="button"
          onClick={() => onInsert(v.tag)}
          className="px-1.5 py-0.5 rounded text-[10px] bg-muted hover:bg-muted/80 text-foreground border transition-colors font-mono"
        >
          {v.label}
        </button>
      ))}
    </div>
  );
}

function ConnectionPolicyFields({
  nodeId,
  cfg,
  instances,
  updateNodeConfig,
}: {
  nodeId: string;
  cfg: Record<string, any>;
  instances: any[];
  updateNodeConfig: (nodeId: string, key: string, value: unknown) => void;
}) {
  const { tr } = useLanguage();
  return (
    <>
      <div className="space-y-1.5 pt-2 border-t">
        <Label className="text-xs">{tr("Política de Conexión de Envío", "Política de Conexão de Envio", "Sending Connection Policy")}</Label>
        <Select
          value={(cfg.connectionPolicy as string) || "same_as_trigger"}
          onValueChange={(val) => updateNodeConfig(nodeId, "connectionPolicy", val)}
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="same_as_trigger">
              {tr("Misma conexión que disparó el flujo", "Mesma conexão que disparou o fluxo", "Same connection as trigger")}
            </SelectItem>
            <SelectItem value="specific">
              {tr("Conexión específica", "Conexão específica", "Specific connection")}
            </SelectItem>
          </SelectContent>
        </Select>
      </div>

      {cfg.connectionPolicy === "specific" && (
        <div className="space-y-1.5">
          <Label className="text-xs">{tr("Línea / Conexión Específica *", "Linha / Conexão Específica *", "Specific Line / Connection *")}</Label>
          <Select
            value={(cfg.specificInstanceId as string) || ""}
            onValueChange={(val) => updateNodeConfig(nodeId, "specificInstanceId", val)}
          >
            <SelectTrigger>
              <SelectValue placeholder={tr("Selecciona la línea...", "Selecione a linha...", "Select line...")} />
            </SelectTrigger>
            <SelectContent>
              {instances.map((inst) => (
                <SelectItem key={inst.id} value={inst.id}>
                  {inst.display_name || inst.instance_name} ({inst.provider})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
    </>
  );
}

export function CoreNodeInspectors({
  node,
  auxData,
  approvedHsmTemplates,
  hsmLoadError,
  onHsmReloaded,
  updateNodeConfig,
  patchNodeConfig,
  onPortRemoved,
}: CoreNodeInspectorsProps) {
  const { currency, currencySymbol, tr } = useLanguage();
  const listMetaPosts = useServerFn(listMetaPostsForInstanceFn);
  const uploadMedia = useServerFn(uploadAutomationMediaFn);
  const listApprovedHsmTemplates = useServerFn(listApprovedHsmTemplatesFn);

  const [loadingMetaPosts, setLoadingMetaPosts] = useState(false);
  const [metaPostsList, setMetaPostsList] = useState<any[]>([]);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [hsmRetrying, setHsmRetrying] = useState(false);

  const type = node.data.type;
  const cfg = (node.data.config as Record<string, any>) || {};

  if (type === "messaging.inbound_received") {
    const curChannels = (cfg.channels as string[]) || [];
    return (
      <>
        <div className="space-y-1.5">
          <Label>{tr("Canales Habilitados", "Canais Habilitados", "Enabled Channels")}</Label>
          <div className="grid grid-cols-2 gap-2 pt-1 pb-2">
            {[
              { id: "whatsapp", label: "WhatsApp" },
              { id: "instagram_dm", label: "Instagram DM" },
              { id: "facebook_messenger", label: "Messenger" },
              { id: "telegram", label: "Telegram" },
            ].map((ch) => (
              <label key={ch.id} className="flex items-center gap-2 cursor-pointer text-xs">
                <input
                  type="checkbox"
                  className="rounded border-gray-300 text-primary"
                  checked={curChannels.includes(ch.id)}
                  onChange={(e) => {
                    const next = e.target.checked
                      ? [...curChannels.filter((c) => c !== ch.id), ch.id]
                      : curChannels.filter((c) => c !== ch.id);
                    updateNodeConfig(node.id, "channels", next);
                  }}
                />
                <span>{ch.label}</span>
              </label>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <Label>{tr("Modo de Conexión", "Modo de Conexão", "Connection Mode")}</Label>
          <Select
            value={(cfg.connectionMode as string) || "any"}
            onValueChange={(val) => updateNodeConfig(node.id, "connectionMode", val)}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="any">{tr("Cualquier conexión de la empresa", "Qualquer conexão da empresa", "Any company connection")}</SelectItem>
              <SelectItem value="selected">{tr("Conexión específica", "Conexão específica", "Specific connection")}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {cfg.connectionMode === "selected" && (
          <div className="space-y-1.5">
            <Label>{tr("Línea / Conexión *", "Linha / Conexão *", "Line / Connection *")}</Label>
            <Select
              value={(cfg.instanceIds?.[0] as string) || ""}
              onValueChange={(val) => updateNodeConfig(node.id, "instanceIds", val ? [val] : [])}
            >
              <SelectTrigger>
                <SelectValue placeholder={tr("Selecciona la línea...", "Selecione a linha...", "Select line...")} />
              </SelectTrigger>
              <SelectContent>
                {auxData.instances.map((inst) => (
                  <SelectItem key={inst.id} value={inst.id}>
                    {inst.display_name || inst.instance_name} ({inst.provider})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        <div className="space-y-1.5">
          <Label>{tr("Palabras clave (opcional, separadas por coma)", "Palavras-chave (opcional, separadas por vírgula)", "Keywords (optional, comma-separated)")}</Label>
          <Input
            placeholder={tr("Ej: precio, presupuesto, comprar, soporte", "Ex: preco, orcamento, comprar, suporte", "e.g. price, quote, buy, support")}
            value={((cfg.keywords as string[]) || []).join(", ")}
            onChange={(e) => {
              const arr = e.target.value.split(",").map((s) => s.trim()).filter(Boolean);
              updateNodeConfig(node.id, "keywords", arr);
            }}
          />
        </div>
      </>
    );
  }

  if (type === "crm.card_created") {
    return (
      <>
        <div className="space-y-1.5">
          <Label>{tr("Embudo / Pipeline", "Funil / Pipeline", "Pipeline")}</Label>
          <Select
            value={(cfg.pipelineId as string) || "all"}
            onValueChange={(val) => updateNodeConfig(node.id, "pipelineId", val === "all" ? null : val)}
          >
            <SelectTrigger>
              <SelectValue placeholder={tr("Cualquier embudo", "Qualquer funil", "Any pipeline")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{tr("Cualquier embudo", "Qualquer funil", "Any pipeline")}</SelectItem>
              {auxData.pipelines.map((p) => (
                <SelectItem key={p.id} value={p.id}>{p.nome}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label>{tr("Etapa Inicial (Opcional)", "Etapa Inicial (Opcional)", "Initial Stage (Optional)")}</Label>
          <Select
            value={(cfg.stageId as string) || "all"}
            onValueChange={(val) => updateNodeConfig(node.id, "stageId", val === "all" ? null : val)}
          >
            <SelectTrigger>
              <SelectValue placeholder={tr("Cualquier etapa inicial", "Qualquer etapa inicial", "Any initial stage")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{tr("Cualquier etapa inicial", "Qualquer etapa inicial", "Any initial stage")}</SelectItem>
              {auxData.stages.map((st) => (
                <SelectItem key={st.id} value={st.id}>{st.nome}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </>
    );
  }

  if (type === "crm.card_stage_changed") {
    return (
      <>
        <div className="space-y-1.5">
          <Label>{tr("Embudo / Pipeline", "Funil / Pipeline", "Pipeline")}</Label>
          <Select
            value={(cfg.pipelineId as string) || "all"}
            onValueChange={(val) => updateNodeConfig(node.id, "pipelineId", val === "all" ? null : val)}
          >
            <SelectTrigger>
              <SelectValue placeholder={tr("Cualquier embudo", "Qualquer funil", "Any pipeline")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{tr("Cualquier embudo", "Qualquer funil", "Any pipeline")}</SelectItem>
              {auxData.pipelines.map((p) => (
                <SelectItem key={p.id} value={p.id}>{p.nome}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label>{tr("Etapa de Origen (Opcional)", "Etapa de Origem (Opcional)", "From Stage (Optional)")}</Label>
          <Select
            value={(cfg.fromStageId as string) || "any"}
            onValueChange={(val) => updateNodeConfig(node.id, "fromStageId", val === "any" ? null : val)}
          >
            <SelectTrigger>
              <SelectValue placeholder={tr("Cualquier etapa anterior", "Qualquer etapa anterior", "Any previous stage")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="any">{tr("Cualquier etapa anterior", "Qualquer etapa anterior", "Any previous stage")}</SelectItem>
              {auxData.stages.map((st) => (
                <SelectItem key={st.id} value={st.id}>{st.nome}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label>{tr("Etapa de Destino *", "Etapa de Destino *", "Destination Stage *")}</Label>
          <Select
            value={(cfg.toStageId as string) || ""}
            onValueChange={(val) => updateNodeConfig(node.id, "toStageId", val)}
          >
            <SelectTrigger>
              <SelectValue placeholder={tr("Selecciona la etapa destino...", "Selecione a etapa destino...", "Select destination stage...")} />
            </SelectTrigger>
            <SelectContent>
              {auxData.stages.map((st) => (
                <SelectItem key={st.id} value={st.id}>{st.nome}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </>
    );
  }

  if (type === "crm.card_owner_changed") {
    return (
      <div className="space-y-1.5">
        <Label>{tr("Nuevo Responsable Asignado", "Novo Responsável Designado", "New Assigned Owner")}</Label>
        <Select
          value={(cfg.toOwnerId as string) || "any"}
          onValueChange={(val) => updateNodeConfig(node.id, "toOwnerId", val === "any" ? null : val)}
        >
          <SelectTrigger>
            <SelectValue placeholder={tr("Cualquier responsable", "Qualquer responsável", "Any owner")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="any">{tr("Cualquier responsable", "Qualquer responsável", "Any owner")}</SelectItem>
            {(auxData.owners || []).map((u) => (
              <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    );
  }

  if (type === "crm.card_tags_changed") {
    return (
      <div className="space-y-1.5">
        <Label>{tr("Filtrar por Etiqueta / Tag (opcional)", "Filtrar por Etiqueta / Tag (opcional)", "Filter by Tag (optional)")}</Label>
        <Input
          placeholder={tr("Ej: interesado, vip", "Ex: interessado, vip", "e.g. interested, vip")}
          value={(cfg.tag as string) || ""}
          onChange={(e) => updateNodeConfig(node.id, "tag", e.target.value)}
        />
      </div>
    );
  }

  if (type === "messaging.send_text") {
    return (
      <>
        <div className="space-y-1.5">
          <Label>{tr("Texto del Mensaje *", "Texto da Mensagem *", "Message Text *")}</Label>
          <Textarea
            rows={4}
            placeholder={tr("Escribe el mensaje... usa {{lead_name}} o {{card.numero}}", "Digite a mensagem... use {{lead_name}} ou {{card.numero}}", "Type message... use {{lead_name}} or {{card.numero}}")}
            value={(cfg.text as string) || ""}
            onChange={(e) => updateNodeConfig(node.id, "text", e.target.value)}
          />
          <VariableChips
            onInsert={(v) => {
              const cur = (cfg.text as string) || "";
              updateNodeConfig(node.id, "text", cur + (cur ? " " : "") + v);
            }}
          />
        </div>
        <ConnectionPolicyFields nodeId={node.id} cfg={cfg} instances={auxData.instances} updateNodeConfig={updateNodeConfig} />
      </>
    );
  }

  if (type === "crm.move_card_to_stage") {
    return (
      <div className="space-y-1.5">
        <Label>{tr("Etapa de Destino *", "Etapa de Destino *", "Target Stage *")}</Label>
        <Select
          value={(cfg.stageId as string) || ""}
          onValueChange={(val) => updateNodeConfig(node.id, "stageId", val)}
        >
          <SelectTrigger>
            <SelectValue placeholder={tr("Selecciona la etapa...", "Selecione a etapa...", "Select stage...")} />
          </SelectTrigger>
          <SelectContent>
            {auxData.stages.map((st) => (
              <SelectItem key={st.id} value={st.id}>{st.nome}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    );
  }

  if (type === "crm.add_tag") {
    return (
      <div className="space-y-1.5">
        <Label>{tr("Nombre de la Etiqueta *", "Nome da Etiqueta *", "Tag Name *")}</Label>
        <Input
          placeholder={tr("Ej: interesado, cotizacion_enviada", "Ex: interessado, cotacao_enviada", "e.g. interested, quote_sent")}
          value={(cfg.tag as string) || ""}
          onChange={(e) => updateNodeConfig(node.id, "tag", e.target.value)}
        />
      </div>
    );
  }

  if (type === "crm.remove_tag") {
    return (
      <div className="space-y-1.5">
        <Label>{tr("Etiqueta a Quitar *", "Nome da Etiqueta a Remover *", "Tag to Remove *")}</Label>
        <Input
          placeholder={tr("Ej: interesado, lead", "Ex: interessado, lead", "e.g. interested, lead")}
          value={(cfg.tag as string) || ""}
          onChange={(e) => updateNodeConfig(node.id, "tag", e.target.value)}
        />
      </div>
    );
  }

  if (type === "crm.assign_card") {
    return (
      <div className="space-y-1.5">
        <Label>{tr("Responsable en CRM *", "Responsável no CRM *", "CRM Owner *")}</Label>
        <Select
          value={(cfg.ownerId as string) || ""}
          onValueChange={(val) => updateNodeConfig(node.id, "ownerId", val)}
        >
          <SelectTrigger>
            <SelectValue placeholder={tr("Selecciona el asesor...", "Selecione o atendente...", "Select agent...")} />
          </SelectTrigger>
          <SelectContent>
            {(auxData.owners || []).map((u) => (
              <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    );
  }

  if (type === "condition.if_else") {
    const firstRule = Array.isArray(cfg.rules) && cfg.rules.length > 0 ? cfg.rules[0] : null;
    const variableVal = firstRule?.variable || cfg.variable || cfg.field || "trigger.text";
    const operatorVal = firstRule?.operator || cfg.operator || "contains";
    const valueVal = firstRule?.value ?? cfg.value ?? "";
    const noValueOp = operatorVal === "is_empty" || operatorVal === "is_not_empty";

    const syncRule = (nextVar: string, nextOp: string, nextVal: string) => {
      patchNodeConfig(node.id, {
        variable: nextVar,
        operator: nextOp,
        value: nextVal,
        logic: "AND",
        rules: [{ variable: nextVar, operator: nextOp, value: nextVal }],
      });
    };

    return (
      <>
        <div className="space-y-1.5">
          <Label>{tr("Variable a Evaluar", "Variável a Avaliar", "Variable to Evaluate")}</Label>
          <Select value={variableVal} onValueChange={(v) => syncRule(v, operatorVal, valueVal)}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="trigger.text">{tr("Texto del Mensaje", "Texto da Mensagem", "Message Text")}</SelectItem>
              <SelectItem value="lastReply.text">{tr("Última Respuesta", "Última Resposta", "Last Reply")}</SelectItem>
              <SelectItem value="card.tags">{tr("Etiquetas del Lead", "Etiquetas do Lead", "Lead Tags")}</SelectItem>
              <SelectItem value="trigger.channel">{tr("Canal (WhatsApp/Instagram)", "Canal (WhatsApp/Instagram)", "Channel")}</SelectItem>
              <SelectItem value="card.email">{tr("Correo del Lead", "E-mail do Lead", "Lead Email")}</SelectItem>
              <SelectItem value="card.valor">{tr("Valor CRM", "Valor CRM", "CRM Value")}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label>{tr("Operador", "Operador", "Operator")}</Label>
          <Select value={operatorVal} onValueChange={(v) => syncRule(variableVal, v, valueVal)}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="contains">{tr("Contiene texto", "Contém texto", "Contains text")}</SelectItem>
              <SelectItem value="not_contains">{tr("No contiene texto", "Não contém texto", "Does not contain")}</SelectItem>
              <SelectItem value="equals">{tr("Igual a", "Igual a", "Equals")}</SelectItem>
              <SelectItem value="not_equals">{tr("Distinto de", "Diferente de", "Not equals")}</SelectItem>
              <SelectItem value="starts_with">{tr("Empieza con", "Começa com", "Starts with")}</SelectItem>
              <SelectItem value="is_not_empty">{tr("No está vacío", "Não está vazio", "Is not empty")}</SelectItem>
              <SelectItem value="is_empty">{tr("Está vacío", "Está vazio", "Is empty")}</SelectItem>
              <SelectItem value="has_tag">{tr("Tiene etiqueta", "Possui tag", "Has tag")}</SelectItem>
              <SelectItem value="not_has_tag">{tr("No tiene etiqueta", "Não possui tag", "Lacks tag")}</SelectItem>
              <SelectItem value="gt">{tr("Mayor que (número)", "Maior que (número)", "Greater than")}</SelectItem>
              <SelectItem value="lt">{tr("Menor que (número)", "Menor que (número)", "Less than")}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {!noValueOp && (
          <div className="space-y-1.5">
            <Label>{tr("Valor de Comparación", "Valor de Comparação", "Comparison Value")}</Label>
            <Input
              placeholder={tr("Ej: precio, cotización", "Ex: preço, cotacao", "e.g. price, quote")}
              value={String(valueVal)}
              onChange={(e) => syncRule(variableVal, operatorVal, e.target.value)}
            />
          </div>
        )}
      </>
    );
  }

  if (type === "control.wait_duration") {
    return (
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1.5">
          <Label>{tr("Tiempo", "Tempo", "Duration")}</Label>
          <Input
            type="number"
            min={1}
            value={(cfg.amount as number) || 10}
            onChange={(e) => updateNodeConfig(node.id, "amount", Math.max(1, Number(e.target.value) || 1))}
          />
        </div>
        <div className="space-y-1.5">
          <Label>{tr("Unidad", "Unidade", "Unit")}</Label>
          <Select
            value={(cfg.unit as string) || "minutes"}
            onValueChange={(val) => {
              const toMinutes: Record<string, number> = { seconds: 1 / 60, minutes: 1, hours: 60, days: 1440 };
              const prevUnit = (cfg.unit as string) || "minutes";
              const prevAmount = Number(cfg.amount) || 10;
              const converted =
                prevUnit === val
                  ? prevAmount
                  : Math.max(1, Math.round((prevAmount * (toMinutes[prevUnit] || 1)) / (toMinutes[val] || 1)));
              patchNodeConfig(node.id, { unit: val, amount: converted });
            }}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="seconds">{tr("Segundos", "Segundos", "Seconds")}</SelectItem>
              <SelectItem value="minutes">{tr("Minutos", "Minutos", "Minutes")}</SelectItem>
              <SelectItem value="hours">{tr("Horas", "Horas", "Hours")}</SelectItem>
              <SelectItem value="days">{tr("Días", "Dias", "Days")}</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
    );
  }

  if (type === "messaging.wait_for_reply") {
    return (
      <div className="space-y-1.5">
        <Label>{tr("Tiempo límite de espera (minutos)", "Tempo Limite de Espera (minutos)", "Wait Timeout (minutes)")}</Label>
        <Input
          type="number"
          min={1}
          value={(cfg.timeoutMinutes as number) || 120}
          onChange={(e) => updateNodeConfig(node.id, "timeoutMinutes", Math.max(1, Number(e.target.value) || 1))}
        />
        <p className="text-[10px] text-muted-foreground">
          {tr(
            "Si el cliente no responde antes de este plazo, el flujo sigue por la salida \"Sin respuesta\". Si queda sin conectar, la ejecución finaliza y libera la conversación automáticamente.",
            "Se o cliente não responder antes desse prazo, o fluxo segue pela saída \"Tempo Esgotado\". Se ficar sem conexão, a execução encerra e libera a conversa automaticamente.",
            "If the contact doesn't reply before this deadline, the flow follows the \"Timeout\" output. If left unconnected, the execution ends and releases the conversation."
          )}
        </p>
      </div>
    );
  }

  if (type === "messaging.route_to_human") {
    return (
      <div className="space-y-1.5">
        <Label>{tr("Motivo de la Derivación", "Motivo da Derivação", "Handoff Reason")}</Label>
        <Input
          placeholder={tr("Ej: Cliente solicitó atención humana", "Ex: Cliente solicitou atendimento humano", "e.g. Contact requested human agent")}
          value={(cfg.reason as string) || tr("Cliente solicitó asesor humano", "Cliente solicitou assessor humano", "Contact requested a human agent")}
          onChange={(e) => updateNodeConfig(node.id, "reason", e.target.value)}
        />
        <p className="text-[10px] text-muted-foreground">
          {tr(
            "Pausa el bot y notifica al equipo en Conversaciones. Este nodo finaliza el flujo automáticamente.",
            "Pausa o bot e notifica a equipe. Este nó encerra o fluxo automaticamente.",
            "Pauses the bot and notifies the team. This terminal node automatically ends the flow."
          )}
        </p>
      </div>
    );
  }

  if (type === "telegram.business_message_received") {
    return (
      <>
        <div className="space-y-1.5">
          <Label>{tr("Modo de Conexión Telegram", "Modo de Conexão Telegram", "Telegram Connection Mode")}</Label>
          <Select
            value={(cfg.connectionMode as string) || "any"}
            onValueChange={(val) => updateNodeConfig(node.id, "connectionMode", val)}
          >
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="any">{tr("Cualquier conexión Telegram de la empresa", "Qualquer conexão Telegram da empresa", "Any Telegram connection")}</SelectItem>
              <SelectItem value="selected">{tr("Conexión Telegram específica", "Conexão Telegram específica", "Specific Telegram connection")}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {cfg.connectionMode === "selected" && (
          <div className="space-y-1.5">
            <Label>{tr("Línea Telegram Business *", "Linha Telegram Business *", "Telegram Business Line *")}</Label>
            <Select
              value={(cfg.instanceIds?.[0] as string) || ""}
              onValueChange={(val) => updateNodeConfig(node.id, "instanceIds", val ? [val] : [])}
            >
              <SelectTrigger>
                <SelectValue placeholder={tr("Selecciona la línea Telegram...", "Selecione a linha Telegram...", "Select Telegram line...")} />
              </SelectTrigger>
              <SelectContent>
                {auxData.instances
                  .filter((i) => i.provider?.toLowerCase().includes("telegram"))
                  .map((inst) => (
                    <SelectItem key={inst.id} value={inst.id}>{inst.display_name || inst.instance_name}</SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>
        )}

        <div className="space-y-1.5">
          <Label>{tr("Tipo de Conversación", "Tipo de Conversa", "Conversation Type")}</Label>
          <Select
            value={(cfg.conversationType as string) || "direct"}
            onValueChange={(val) => updateNodeConfig(node.id, "conversationType", val)}
          >
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="direct">{tr("Solo chats directos (1 a 1)", "Apenas conversas diretas (1 a 1)", "Direct messages only")}</SelectItem>
              <SelectItem value="group">{tr("Solo grupos / supergrupos", "Apenas grupos / supergrupos", "Groups only")}</SelectItem>
              <SelectItem value="all">{tr("Todas las conversaciones", "Todas as conversas", "All conversations")}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label>{tr("Palabras clave (opcional, separadas por coma)", "Palavras-chave (opcional, separadas por vírgula)", "Keywords (optional)")}</Label>
          <Input
            placeholder={tr("Ej: presupuesto, comprar, soporte, catálogo", "Ex: orcamento, comprar, suporte, catalogo", "e.g. quote, buy, support")}
            value={((cfg.keywords as string[]) || []).join(", ")}
            onChange={(e) => {
              const arr = e.target.value.split(",").map((s) => s.trim()).filter(Boolean);
              updateNodeConfig(node.id, "keywords", arr);
            }}
          />
        </div>
      </>
    );
  }

  if (type === "telegram.channel_post_published") {
    return (
      <>
        <div className="space-y-1.5">
          <Label>{tr("ID del Canal (opcional)", "Identificador do Canal (opcional)", "Channel ID (optional)")}</Label>
          <Input
            placeholder={tr("Ej: -1002244668899 o vacío para cualquiera", "Ex: -1002244668899 ou em branco para qualquer canal", "e.g. -1002244668899 or empty for any")}
            value={(cfg.channelId as string) || ""}
            onChange={(e) => updateNodeConfig(node.id, "channelId", e.target.value || null)}
          />
        </div>
        <div className="space-y-1.5">
          <Label>{tr("Formato del Post", "Formato do Post", "Post Format")}</Label>
          <Select value={(cfg.postFormat as string) || "all"} onValueChange={(val) => updateNodeConfig(node.id, "postFormat", val)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{tr("Todos los formatos", "Todos os formatos", "All formats")}</SelectItem>
              <SelectItem value="photo">{tr("Solo Fotos", "Apenas Fotos", "Photos only")}</SelectItem>
              <SelectItem value="video">{tr("Solo Videos", "Apenas Vídeos", "Videos only")}</SelectItem>
              <SelectItem value="text">{tr("Solo Texto", "Apenas Texto", "Text only")}</SelectItem>
              <SelectItem value="carousel">{tr("Solo Carruseles / Álbumes", "Apenas Carrosséis / Álbuns", "Carousels / Albums")}</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </>
    );
  }

  if (type === "telegram.channel_comment_received") {
    return (
      <>
        <div className="space-y-1.5">
          <Label>{tr("ID del Canal (opcional)", "Identificador do Canal (opcional)", "Channel ID (optional)")}</Label>
          <Input
            placeholder={tr("Ej: -1002244668899 o vacío para todos", "Ex: -1002244668899 ou em branco para todos", "e.g. -1002244668899 or empty for all")}
            value={(cfg.channelId as string) || ""}
            onChange={(e) => updateNodeConfig(node.id, "channelId", e.target.value || null)}
          />
        </div>
        <div className="space-y-1.5">
          <Label>{tr("Filtrar palabras clave en comentario (opcional)", "Filtrar palavras-chave no comentário (opcional)", "Filter comment keywords (optional)")}</Label>
          <Input
            placeholder={tr("Ej: valor, comprar, quiero, precio", "Ex: valor, comprar, quero, preco", "e.g. price, buy, info")}
            value={((cfg.keywords as string[]) || []).join(", ")}
            onChange={(e) => {
              const arr = e.target.value.split(",").map((s) => s.trim()).filter(Boolean);
              updateNodeConfig(node.id, "keywords", arr);
            }}
          />
        </div>
      </>
    );
  }

  if (type === "telegram.send_business_reply") {
    const telegramInstances = auxData.instances.filter((inst) =>
      String(inst.provider || "").toLowerCase().includes("telegram")
    );
    return (
      <div className="space-y-3">
        <div className="space-y-1.5">
          <Label>{tr("Texto de la Respuesta Oficial *", "Texto da Resposta Oficial *", "Official Reply Text *")}</Label>
          <Textarea
            rows={4}
            placeholder={tr("¡Hola {{lead_name}}! ¿Cómo podemos ayudarte hoy?", "Olá {{lead_name}}! Como podemos te ajudar hoje?", "Hi {{lead_name}}! How can we help you today?")}
            value={(cfg.text as string) || ""}
            onChange={(e) => updateNodeConfig(node.id, "text", e.target.value)}
          />
          <VariableChips
            onInsert={(v) => {
              const cur = (cfg.text as string) || "";
              updateNodeConfig(node.id, "text", cur + (cur ? " " : "") + v);
            }}
          />
        </div>
        <ConnectionPolicyFields
          nodeId={node.id}
          cfg={cfg}
          instances={telegramInstances.length > 0 ? telegramInstances : auxData.instances}
          updateNodeConfig={updateNodeConfig}
        />
      </div>
    );
  }

  if (type === "telegram.publish_to_channel") {
    return (
      <>
        <div className="space-y-1.5">
          <Label>{tr("Canal de Destino (opcional)", "Canal de Destino (opcional)", "Target Channel (optional)")}</Label>
          <Input
            placeholder={tr("Vacío para usar el canal oficial de la empresa", "Em branco para usar o canal oficial da empresa", "Empty to use company default channel")}
            value={(cfg.channelId as string) || ""}
            onChange={(e) => updateNodeConfig(node.id, "channelId", e.target.value || null)}
          />
        </div>
        <div className="space-y-1.5">
          <Label>{tr("Contenido de la Publicación *", "Conteúdo da Publicação *", "Post Content *")}</Label>
          <Textarea
            rows={4}
            placeholder={tr("Escribe el texto o comunicado para el canal...", "Escreva o texto ou comunicado para o canal...", "Write the text or announcement...")}
            value={(cfg.text as string) || ""}
            onChange={(e) => updateNodeConfig(node.id, "text", e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label>{tr("Tipo de Multimedia", "Tipo de Mídia", "Media Type")}</Label>
          <Select value={(cfg.mediaType as string) || "text"} onValueChange={(val) => updateNodeConfig(node.id, "mediaType", val)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="text">{tr("Solo Texto", "Apenas Texto", "Text only")}</SelectItem>
              <SelectItem value="photo">{tr("Foto con Descripción", "Foto com Legenda", "Photo with Caption")}</SelectItem>
              <SelectItem value="video">{tr("Video con Descripción", "Vídeo com Legenda", "Video with Caption")}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {cfg.mediaType && cfg.mediaType !== "text" && (
          <div className="space-y-1.5">
            <Label>{tr("URL Multimedia (R2 o pública)", "URL da Mídia (R2 ou pública)", "Media URL (R2 or public)")}</Label>
            <Input
              placeholder="https://..."
              value={(cfg.mediaUrl as string) || ""}
              onChange={(e) => updateNodeConfig(node.id, "mediaUrl", e.target.value || null)}
            />
          </div>
        )}
        <label className="flex items-center gap-2 cursor-pointer text-xs pt-1">
          <input
            type="checkbox"
            className="rounded border-gray-300 text-primary"
            checked={Boolean(cfg.pinMessage)}
            onChange={(e) => updateNodeConfig(node.id, "pinMessage", e.target.checked)}
          />
          <span>{tr("Fijar mensaje en la parte superior del canal (Pin)", "Fixar mensagem no topo do canal (Pin)", "Pin message to channel top")}</span>
        </label>
      </>
    );
  }

  if (type === "telegram.route_to_human") {
    return (
      <div className="space-y-1.5">
        <Label>{tr("Motivo de la Derivación Humana", "Motivo da Derivação Humana", "Human Handoff Reason")}</Label>
        <Input
          placeholder={tr("Ej: Cliente solicitó asesor en Telegram", "Ex: Cliente solicitou atendente no Telegram", "e.g. Contact requested Telegram agent")}
          value={(cfg.reason as string) || tr("Solicitud de atención humana vía Telegram", "Solicitação de atendimento humano via Telegram", "Human support requested via Telegram")}
          onChange={(e) => updateNodeConfig(node.id, "reason", e.target.value)}
        />
        <p className="text-[10px] text-muted-foreground">
          {tr(
            "Pausa el bot y agentes IA en Telegram y deriva la conversación. Este nodo es terminal.",
            "Pausa o bot e agentes de IA no Telegram e encaminha o atendimento. Este nó é terminal.",
            "Pauses bot and AI on Telegram and routes to human support. Terminal node."
          )}
        </p>
      </div>
    );
  }

  if (type === "meta.comment_received") {
    return (
      <div className="space-y-4">
        <div className="p-3 bg-fuchsia-500/10 border border-fuchsia-200 dark:border-fuchsia-900 rounded-xl text-xs text-fuchsia-900 dark:text-fuchsia-200 space-y-1">
          <p className="font-semibold flex items-center gap-1.5">
            <MessageSquareQuote className="size-4 text-fuchsia-600" />
            {tr("Comentario en Instagram / Facebook", "Comentário no Instagram / Facebook", "Instagram / Facebook Comment")}
          </p>
          <p className="text-[11px] opacity-90 leading-relaxed">
            {tr(
              "Se dispara cuando un usuario comenta en una publicación o reel oficial de la cuenta conectada.",
              "Dispara quando um usuário comenta em uma publicação ou reel oficial da página conectada.",
              "Triggers when a user comments on a post or reel from the connected account."
            )}
          </p>
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs">{tr("Cuenta de Instagram / Facebook", "Conta do Instagram / Facebook", "Instagram / Facebook Account")}</Label>
          <Select
            value={(cfg.instanceIds?.[0] as string) || (cfg.instanceId as string) || "all"}
            onValueChange={(val) => {
              const instId = val === "all" ? undefined : val;
              const inst = (auxData.instances || []).find((i: any) => i.id === instId);
              const isIg = inst?.provider === "meta_instagram" || inst?.provider === "instagram";
              const isFb = inst?.provider === "meta_messenger" || inst?.provider === "facebook";
              const chs = isIg ? ["instagram"] : isFb ? ["facebook"] : ["instagram", "facebook"];
              patchNodeConfig(node.id, {
                instanceId: instId,
                connectionMode: instId ? "selected" : "any",
                instanceIds: instId ? [instId] : [],
                channels: chs,
              });
            }}
          >
            <SelectTrigger>
              <SelectValue placeholder={tr("Cualquier cuenta Meta", "Qualquer conta Meta", "Any Meta account")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{tr("Todas las cuentas Meta conectadas", "Todas as contas Meta conectadas", "All connected Meta accounts")}</SelectItem>
              {(auxData.instances || [])
                .filter((i: any) => {
                  const p = String(i.provider || "").toLowerCase();
                  return p === "meta_instagram" || p === "meta_messenger" || p === "instagram" || p === "messenger";
                })
                .map((inst: any) => (
                  <SelectItem key={inst.id} value={inst.id}>
                    {inst.display_name || inst.instance_name} ({inst.provider})
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label className="text-xs">{tr("Publicación o Reel Específico (opcional)", "Publicação ou Reel Específico (opcional)", "Specific Post or Reel (optional)")}</Label>
            {Boolean(cfg.postId) && (
              <button
                type="button"
                onClick={() => updateNodeConfig(node.id, "postId", undefined)}
                className="text-[10px] text-primary hover:underline"
              >
                {tr("Limpiar (Cualquier post)", "Limpar (Qualquer post)", "Clear (Any post)")}
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Input
              placeholder={tr("Vacío para cualquier post o busca abajo", "Deixe em branco para qualquer post ou selecione abaixo", "Empty for any post or load below")}
              value={(cfg.postId as string) || ""}
              onChange={(e) => updateNodeConfig(node.id, "postId", e.target.value.trim() || undefined)}
              className="text-xs"
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={loadingMetaPosts}
              onClick={async () => {
                const instId =
                  (cfg.instanceIds?.[0] as string) ||
                  (cfg.instanceId as string) ||
                  auxData.instances.find((i: any) => {
                    const p = String(i.provider || "").toLowerCase();
                    return p === "meta_instagram" || p === "meta_messenger" || p === "instagram" || p === "messenger";
                  })?.id;

                if (!instId) {
                  toast.error(tr("Selecciona una cuenta Meta conectada para listar publicaciones.", "Selecione uma conta Meta conectada para listar publicações.", "Select a connected Meta account to list posts."));
                  return;
                }
                setLoadingMetaPosts(true);
                try {
                  const res = await listMetaPosts({ data: { instanceId: instId, limit: 12 } });
                  setMetaPostsList(res.posts || []);
                  if (!res.posts?.length) {
                    toast.info(tr("No se encontraron publicaciones en esta cuenta.", "Nenhuma publicação encontrada nesta conta.", "No posts found on this account."));
                  } else {
                    toast.success(tr(`${res.posts.length} publicaciones cargadas.`, `${res.posts.length} publicações carregadas!`, `${res.posts.length} posts loaded!`));
                  }
                } catch (err: any) {
                  toast.error(err?.message || tr("Error al buscar publicaciones de Meta.", "Erro ao buscar publicações da Meta.", "Failed to load Meta posts."));
                } finally {
                  setLoadingMetaPosts(false);
                }
              }}
              className="shrink-0 text-xs gap-1"
            >
              {loadingMetaPosts ? <Loader2 className="size-3.5 animate-spin" /> : <Image className="size-3.5" />}
              <span>{tr("Buscar Posts", "Buscar Posts", "Load Posts")}</span>
            </Button>
          </div>

          {metaPostsList.length > 0 && (
            <div className="border rounded-xl p-2 bg-muted/20 space-y-2">
              <span className="text-[10px] font-semibold text-muted-foreground block">
                {tr("Selecciona el post o reel deseado:", "Selecione o post ou reel desejado:", "Select the desired post or reel:")}
              </span>
              <div className="grid grid-cols-3 gap-2 max-h-48 overflow-y-auto pr-1">
                {metaPostsList.map((post) => {
                  const isSelected = cfg.postId === post.id;
                  return (
                    <button
                      key={post.id}
                      type="button"
                      onClick={() => updateNodeConfig(node.id, "postId", post.id)}
                      className={`group relative rounded-lg overflow-hidden border text-left p-1 transition-all ${
                        isSelected ? "ring-2 ring-primary border-primary bg-primary/10" : "hover:border-primary/50 bg-card"
                      }`}
                    >
                      {post.thumbnailUrl ? (
                        <img src={post.thumbnailUrl} alt="Post thumbnail" className="w-full h-14 object-cover rounded" />
                      ) : (
                        <div className="w-full h-14 bg-muted flex items-center justify-center rounded">
                          <Image className="size-5 text-muted-foreground" />
                        </div>
                      )}
                      <p className="text-[9px] line-clamp-2 mt-1 font-medium text-foreground leading-tight">
                        {post.caption || tr("(Sin texto)", "(Sem legenda)", "(No caption)")}
                      </p>
                      {isSelected && (
                        <span className="absolute top-1 right-1 bg-primary text-white rounded-full p-0.5">
                          <Check className="size-2.5" />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs">{tr("Palabras Clave Disparadoras (opcional)", "Palavras-chave Disparadoras (opcional)", "Trigger Keywords (optional)")}</Label>
          <Input
            placeholder={tr("Ej: precio, valor, link, quiero (separadas por coma)", "Ex: preço, valor, link, quero (separadas por vírgula)", "e.g. price, link, info (comma-separated)")}
            value={((cfg.keywords as string[]) || []).join(", ")}
            onChange={(e) => {
              const arr = e.target.value.split(",").map((s) => s.trim()).filter(Boolean);
              updateNodeConfig(node.id, "keywords", arr);
            }}
          />
        </div>

        <div className="pt-2 border-t space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="space-y-0.5">
              <Label className="text-xs">{tr("Ignorar Respuestas Anidadas", "Ignorar Respostas Aninhadas", "Ignore Nested Replies")}</Label>
              <p className="text-[10px] text-muted-foreground">
                {tr("No dispara cuando alguien responde a otro comentario secundario.", "Não dispara quando alguém responde a outro comentário secundário.", "Skips replies to secondary comments.")}
              </p>
            </div>
            <Switch
              checked={cfg.ignoreNestedReplies ?? true}
              onCheckedChange={(checked) => updateNodeConfig(node.id, "ignoreNestedReplies", checked)}
            />
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="space-y-0.5">
              <Label className="text-xs">{tr("Disparar solo 1x por usuario y post", "Disparar apenas 1x por usuário por post", "Once per user per post")}</Label>
              <p className="text-[10px] text-muted-foreground">
                {tr("Aplica cooldown anti-spam por usuario/publicación.", "Aplica cooldown anti-spam por usuário/publicação.", "Prevents duplicate DMs per user/post.")}
              </p>
            </div>
            <Switch
              checked={cfg.oncePerUserPerPost ?? true}
              onCheckedChange={(checked) => updateNodeConfig(node.id, "oncePerUserPerPost", checked)}
            />
          </div>
        </div>
      </div>
    );
  }

  if (type === "crm.ensure_lead") {
    return (
      <div className="space-y-4">
        <div className="p-3 bg-indigo-500/10 border border-indigo-200 dark:border-indigo-900 rounded-xl text-xs text-indigo-900 dark:text-indigo-200 space-y-1">
          <p className="font-semibold flex items-center gap-1.5">
            <UserPlus className="size-4 text-indigo-600" />
            {tr("Asegurar Lead en CRM", "Garantir Lead no CRM", "Ensure CRM Lead")}
          </p>
          <p className="text-[11px] opacity-90 leading-relaxed">
            {tr(
              "Crea o vincula el lead en el CRM de forma idempotente usando el identificador Meta (IGSID/PSID) antes de enviar DMs.",
              "Cria ou vincula o lead no CRM de forma idempotente usando o identificador Meta (IGSID/PSID) antes de enviar mensagens privadas.",
              "Idempotently creates or links the CRM lead before sending private messages."
            )}
          </p>
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs">{tr("Embudo de Ventas", "Funil de Vendas", "Sales Pipeline")}</Label>
          <Select
            value={(cfg.pipelineId as string) || ""}
            onValueChange={(val) => patchNodeConfig(node.id, { pipelineId: val, stageId: undefined })}
          >
            <SelectTrigger>
              <SelectValue placeholder={tr("Selecciona el embudo", "Selecione o funil", "Select pipeline")} />
            </SelectTrigger>
            <SelectContent>
              {(auxData.pipelines || []).map((pipe: any) => (
                <SelectItem key={pipe.id} value={pipe.id}>{pipe.nome}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs">{tr("Etapa de Entrada", "Etapa de Entrada", "Entry Stage")}</Label>
          <Select value={(cfg.stageId as string) || ""} onValueChange={(val) => updateNodeConfig(node.id, "stageId", val)}>
            <SelectTrigger>
              <SelectValue placeholder={tr("Selecciona la etapa", "Selecione a etapa", "Select stage")} />
            </SelectTrigger>
            <SelectContent>
              {(auxData.stages || [])
                .filter((s: any) => !cfg.pipelineId || s.pipeline_id === cfg.pipelineId)
                .map((stage: any) => (
                  <SelectItem key={stage.id} value={stage.id}>{stage.nome}</SelectItem>
                ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs">{tr("Etiqueta del Lead (opcional)", "Etiqueta do Lead (opcional)", "Lead Tag (optional)")}</Label>
          <Input
            placeholder={tr("Ej: lead-comentario, promo-instagram", "Ex: lead-comentario, promo-instagram", "e.g. comment-lead, ig-promo")}
            value={(cfg.tag as string) || ""}
            onChange={(e) => updateNodeConfig(node.id, "tag", e.target.value.trim() || undefined)}
          />
        </div>
      </div>
    );
  }

  if (type === "meta.send_private_reply") {
    return (
      <div className="space-y-4">
        <div className="p-3 bg-fuchsia-500/10 border border-fuchsia-200 dark:border-fuchsia-900 rounded-xl text-xs text-fuchsia-900 dark:text-fuchsia-200 space-y-1">
          <p className="font-semibold flex items-center gap-1.5">
            <Send className="size-4 text-fuchsia-600" />
            {tr("Respuesta Privada Oficial (Meta Private Reply)", "Resposta Privada Oficial (Meta Private Reply)", "Official Private Reply (Meta DM)")}
          </p>
          <p className="text-[11px] opacity-90 leading-relaxed">
            {tr(
              "Envía un mensaje directo (DM en Instagram o Messenger) respondiendo al comentario y unifica el hilo en Conversaciones.",
              "Envia mensagem direta (DM no Instagram ou Messenger) respondendo ao comentário e unifica a conversa em Conversas.",
              "Sends a direct message replying to the comment and unifies the thread in Conversations."
            )}
          </p>
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs">{tr("Mensaje Privado a Enviar *", "Mensagem Privada a Enviar *", "Private Message *")}</Label>
          <Textarea
            rows={4}
            placeholder={tr("Ej: ¡Hola {{lead_name}}! Vi tu comentario y te paso los detalles por aquí...", "Ex: Olá {{lead_name}}! Vi seu comentário e te mandei os detalhes por aqui...", "e.g. Hi {{lead_name}}! Here are the details you asked for...")}
            value={(cfg.message as string) || ""}
            onChange={(e) => updateNodeConfig(node.id, "message", e.target.value)}
          />
          <VariableChips
            onInsert={(v) => {
              const cur = (cfg.message as string) || "";
              updateNodeConfig(node.id, "message", `${cur}${cur ? " " : ""}${v}`);
            }}
          />
        </div>
      </div>
    );
  }

  if (type === "meta.reply_comment") {
    const variants: string[] = Array.isArray(cfg.variants) ? cfg.variants : [];
    return (
      <div className="space-y-4">
        <div className="p-3 bg-pink-500/10 border border-pink-200 dark:border-pink-900 rounded-xl text-xs text-pink-900 dark:text-pink-200 space-y-1">
          <p className="font-semibold flex items-center gap-1.5">
            <MessageSquareQuote className="size-4 text-pink-600" />
            {tr("Responder Comentario Público", "Responder Comentário Público", "Reply Public Comment")}
          </p>
          <p className="text-[11px] opacity-90 leading-relaxed">
            {tr(
              "Publica respuesta en el comentario con rotación aleatoria de variantes y retardo humano no bloqueante.",
              "Publica resposta pública com rotação aleatória de variantes e retardo humano não bloqueante.",
              "Posts a public reply with random variant rotation and non-blocking human delay."
            )}
          </p>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label className="text-xs">{tr("Variaciones de Respuesta Pública", "Variações de Resposta Pública", "Public Reply Variations")}</Label>
            <span className="text-[10px] text-muted-foreground">{tr("Rotación aleatoria", "Rotação aleatória", "Random rotation")}</span>
          </div>

          <div className="space-y-1.5">
            {variants.map((variant, vIdx) => (
              <div key={vIdx} className="flex items-center gap-1.5">
                <Input
                  value={variant}
                  onChange={(e) => {
                    const updated = [...variants];
                    updated[vIdx] = e.target.value;
                    patchNodeConfig(node.id, { variants: updated, message: updated[0] || "" });
                  }}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => {
                    const updated = variants.filter((_, i) => i !== vIdx);
                    patchNodeConfig(node.id, { variants: updated, message: updated[0] || "" });
                  }}
                  className="size-8 text-muted-foreground hover:text-destructive shrink-0"
                >
                  <X className="size-4" />
                </Button>
              </div>
            ))}
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              const updated = [...variants, tr("¡Te envié un mensaje por privado! 🚀", "Te mandei uma mensagem no direct! 🚀", "I sent you a DM! 🚀")];
              patchNodeConfig(node.id, { variants: updated, message: updated[0] || "" });
            }}
            className="w-full text-xs gap-1 mt-1"
          >
            <Plus className="size-3.5" /> {tr("Agregar Variación de Texto", "Adicionar Variação de Texto", "Add Text Variation")}
          </Button>
        </div>

        <div className="p-3 bg-muted/50 rounded-xl space-y-2 border">
          <Label className="text-xs font-semibold flex items-center gap-1.5">
            <Clock className="size-3.5 text-purple-600" />
            {tr("Retardo Humano Diferido (Segundos)", "Retardo Humano Diferido (Segundos)", "Human Delay Jitter (Seconds)")}
          </Label>
          <p className="text-[10px] text-muted-foreground">
            {tr(
              "Intervalo en segundos entre el DM y la respuesta pública para simular escritura natural.",
              "Intervalo em segundos entre o DM e a resposta pública para simular digitação real.",
              "Seconds waited between DM and public reply to simulate natural typing."
            )}
          </p>
          <div className="grid grid-cols-2 gap-3 pt-1">
            <div className="space-y-1">
              <Label className="text-[11px]">{tr("Mínimo (seg)", "Mínimo (seg)", "Min (sec)")}</Label>
              <Input
                type="number"
                min={1}
                max={60}
                value={cfg.minDelaySeconds ?? 5}
                onChange={(e) => updateNodeConfig(node.id, "minDelaySeconds", Number(e.target.value))}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[11px]">{tr("Máximo (seg)", "Máximo (seg)", "Max (sec)")}</Label>
              <Input
                type="number"
                min={1}
                max={120}
                value={cfg.maxDelaySeconds ?? 25}
                onChange={(e) => updateNodeConfig(node.id, "maxDelaySeconds", Number(e.target.value))}
              />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (type === "messaging.send_media") {
    return (
      <div className="space-y-4">
        <div className="p-3 bg-emerald-500/10 border border-emerald-200 dark:border-emerald-900 rounded-xl text-xs text-emerald-900 dark:text-emerald-200 space-y-1">
          <p className="font-semibold flex items-center gap-1.5">
            <Image className="size-4 text-emerald-600" />
            {tr("Envío Multimedia (WhatsApp / Meta / Telegram)", "Envio de Mídia Rica (WhatsApp / Meta / Telegram)", "Rich Media Delivery")}
          </p>
          <p className="text-[11px] opacity-90 leading-relaxed">
            {tr(
              "Envía imágenes, videos, audios o documentos PDF. Soporta subida directa a R2 o URL externa.",
              "Envia imagens, vídeos, áudios ou documentos anexos. Suporta upload direto para R2 ou URL externa.",
              "Sends images, videos, voice notes, or documents via R2 upload or external URL."
            )}
          </p>
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs">{tr("Tipo de Multimedia", "Tipo de Mídia", "Media Type")}</Label>
          <Select value={(cfg.mediaType as string) || "image"} onValueChange={(val) => updateNodeConfig(node.id, "mediaType", val)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="image">{tr("Imagen (JPEG / PNG / WEBP)", "Imagem (JPEG / PNG / WEBP)", "Image (JPEG / PNG / WEBP)")}</SelectItem>
              <SelectItem value="video">{tr("Video (MP4)", "Vídeo (MP4)", "Video (MP4)")}</SelectItem>
              <SelectItem value="audio">{tr("Audio (Nota de voz / OGG)", "Áudio (Mensagem de Voz / OGG)", "Audio (Voice Note / OGG)")}</SelectItem>
              <SelectItem value="document">{tr("Documento (PDF / Archivo)", "Documento (PDF / Arquivo)", "Document (PDF / File)")}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-2">
          <Label className="text-xs">{tr("Archivo Multimedia", "Arquivo de Mídia", "Media File")}</Label>
          <div className="flex items-center gap-2">
            <Input
              placeholder={tr("https://... o sube un archivo", "https://... ou faça upload", "https://... or upload")}
              value={(cfg.mediaUrl as string) || ""}
              onChange={(e) => updateNodeConfig(node.id, "mediaUrl", e.target.value.trim())}
              className="text-xs"
            />
            <label className="cursor-pointer">
              <input
                type="file"
                className="hidden"
                disabled={uploadingMedia}
                accept={
                  cfg.mediaType === "image"
                    ? "image/*"
                    : cfg.mediaType === "video"
                      ? "video/*"
                      : cfg.mediaType === "audio"
                        ? "audio/*"
                        : "*/*"
                }
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  if (file.size > 15 * 1024 * 1024) {
                    toast.error(tr("El archivo supera el límite máximo de 15 MB.", "O arquivo excede o limite máximo de 15 MB.", "File exceeds the 15 MB limit."));
                    return;
                  }
                  setUploadingMedia(true);
                  try {
                    const reader = new FileReader();
                    reader.onload = async () => {
                      try {
                        const base64 = (reader.result as string)?.split(",")?.[1] || "";
                        const res = await uploadMedia({
                          data: {
                            fileName: file.name,
                            base64,
                            mimeType: file.type || "application/octet-stream",
                          },
                        });
                        patchNodeConfig(node.id, { mediaUrl: res.url, ...(file.name ? { fileName: file.name } : {}) });
                        toast.success(tr("¡Archivo subido con éxito!", "Arquivo enviado com sucesso!", "File uploaded!"));
                      } catch (err: any) {
                        toast.error(err?.message || tr("Error al subir archivo.", "Erro no upload do arquivo.", "Upload failed."));
                      } finally {
                        setUploadingMedia(false);
                      }
                    };
                    reader.readAsDataURL(file);
                  } catch {
                    setUploadingMedia(false);
                    toast.error(tr("No se pudo leer el archivo.", "Falha ao ler arquivo local.", "Failed to read file."));
                  }
                }}
              />
              <Button type="button" variant="outline" size="sm" asChild disabled={uploadingMedia} className="text-xs gap-1.5 shrink-0">
                <span>
                  {uploadingMedia ? <Loader2 className="size-3.5 animate-spin" /> : <Upload className="size-3.5" />}
                  {tr("Subir", "Upload", "Upload")}
                </span>
              </Button>
            </label>
          </div>
          <p className="text-[10px] text-muted-foreground">
            {tr("Tamaño máximo: 15 MB. Almacenamiento seguro en R2.", "Tamanho máximo: 15MB. Armazenamento seguro em R2.", "Max size: 15 MB. Stored securely in R2.")}
          </p>
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs">{tr("Descripción / Leyenda (Opcional)", "Legenda da Mensagem (Opcional)", "Caption (Optional)")}</Label>
          <Textarea
            rows={3}
            placeholder={tr("Escribe una leyenda opcional...", "Digite a legenda opcional...", "Enter optional caption...")}
            value={(cfg.caption as string) || ""}
            onChange={(e) => updateNodeConfig(node.id, "caption", e.target.value)}
          />
          <VariableChips
            onInsert={(v) => {
              const cur = (cfg.caption as string) || "";
              updateNodeConfig(node.id, "caption", cur + (cur ? " " : "") + v);
            }}
          />
        </div>

        <ConnectionPolicyFields nodeId={node.id} cfg={cfg} instances={auxData.instances} updateNodeConfig={updateNodeConfig} />
      </div>
    );
  }

  if (type === "messaging.send_interactive") {
    const options: any[] = Array.isArray(cfg.options) ? cfg.options : [];
    return (
      <div className="space-y-4">
        <div className="p-3 bg-indigo-500/10 border border-indigo-200 dark:border-indigo-900 rounded-xl text-xs text-indigo-900 dark:text-indigo-200 space-y-1">
          <p className="font-semibold flex items-center gap-1.5">
            <ListChecks className="size-4 text-indigo-600" />
            {tr("Menú Interactivo y Botones", "Menu Interativo e Botões", "Interactive Menu & Buttons")}
          </p>
          <p className="text-[11px] opacity-90 leading-relaxed">
            {tr(
              "Envía botones nativos (cuando el canal lo soporta) o menú numerado. Cada opción crea una rama de salida independiente.",
              "Apresenta botões nativos (quando suportado) ou menu numerado. Cada opção cria um ramo de saída independente.",
              "Sends native buttons (when supported) or a numbered menu. Each option creates an independent branch."
            )}
          </p>
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs">{tr("Texto Principal / Pregunta *", "Texto Principal / Pergunta *", "Main Text / Question *")}</Label>
          <Textarea
            rows={3}
            placeholder={tr("Ej: ¡Hola! ¿Cómo podemos ayudarte hoy?", "Ex: Olá! Como posso te ajudar hoje?", "e.g. Hi! How can we help you today?")}
            value={(cfg.bodyText as string) || ""}
            onChange={(e) => updateNodeConfig(node.id, "bodyText", e.target.value)}
          />
          <VariableChips
            onInsert={(v) => {
              const cur = (cfg.bodyText as string) || "";
              updateNodeConfig(node.id, "bodyText", cur + (cur ? " " : "") + v);
            }}
          />
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs">{tr("Pie de página (Opcional)", "Rodapé (Opcional)", "Footer (Optional)")}</Label>
          <Input
            placeholder={tr("Ej: Escribe el número o toca un botón", "Ex: Digite o número ou toque no botão", "e.g. Type the number or tap a button")}
            value={(cfg.footerText as string) || ""}
            onChange={(e) => updateNodeConfig(node.id, "footerText", e.target.value)}
          />
        </div>

        <div className="space-y-2 pt-2 border-t">
          <div className="flex items-center justify-between">
            <Label className="text-xs font-semibold">{tr("Opciones de Respuesta (1 a 5)", "Opções de Resposta (1 a 5)", "Reply Options (1 to 5)")}</Label>
            <span className="text-[10px] text-muted-foreground">{options.length}/5 · máx. 24 car.</span>
          </div>

          <div className="space-y-2">
            {options.map((opt: any, idx: number) => {
              const lbl = String(opt.label || "");
              return (
                <div key={opt.id || idx} className="flex items-center gap-2 bg-muted/40 p-2 rounded-lg border">
                  <span className="size-5 rounded-full bg-indigo-600 text-white flex items-center justify-center text-[10px] font-bold shrink-0">
                    {idx + 1}
                  </span>
                  <Input
                    value={lbl}
                    maxLength={24}
                    placeholder={`${tr("Opción", "Opção", "Option")} ${idx + 1}`}
                    onChange={(e) => {
                      const opts = [...options];
                      opts[idx] = { ...opts[idx], label: e.target.value.slice(0, 24) };
                      updateNodeConfig(node.id, "options", opts);
                    }}
                    className="text-xs h-8 flex-1"
                  />
                  <span className={`text-[10px] font-mono shrink-0 ${lbl.length >= 24 ? "text-amber-600 font-semibold" : "text-muted-foreground"}`}>
                    {lbl.length}/24
                  </span>
                  {options.length > 1 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => {
                        const opts = options.filter((_, i) => i !== idx);
                        updateNodeConfig(node.id, "options", opts);
                        onPortRemoved(node.id, opt.id);
                      }}
                      className="size-8 text-muted-foreground hover:text-destructive shrink-0"
                    >
                      <X className="size-3.5" />
                    </Button>
                  )}
                </div>
              );
            })}
          </div>

          {options.length < 5 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                const nextNum = options.length + 1;
                const cur = [...options, { id: `opt_${Date.now().toString(36).slice(-5)}`, label: `${tr("Opción", "Opção", "Option")} ${nextNum}` }];
                updateNodeConfig(node.id, "options", cur);
              }}
              className="w-full text-xs gap-1.5 mt-1"
            >
              <Plus className="size-3.5" /> {tr("Agregar Opción", "Adicionar Opção", "Add Option")}
            </Button>
          )}
        </div>

        <div className="space-y-1.5 pt-2 border-t">
          <Label className="text-xs">{tr("Mensaje si responde algo inválido", "Mensagem de Resposta Inválida", "Invalid Reply Message")}</Label>
          <Input
            value={cfg.invalidReplyText ?? cfg.repromptText ?? ""}
            placeholder={tr("Por favor, selecciona una opción válida escribiendo el número.", "Por favor, selecione uma opção válida digitando o número.", "Please reply with a valid option number.")}
            onChange={(e) => updateNodeConfig(node.id, "invalidReplyText", e.target.value)}
          />
        </div>

        <div className="grid grid-cols-2 gap-3 pt-1">
          <div className="space-y-1">
            <Label className="text-[11px]">{tr("Reintentos", "Tentativas", "Retries")}</Label>
            <Input
              type="number"
              min={0}
              max={3}
              value={cfg.maxInvalidRetries ?? cfg.maxRetries ?? 1}
              onChange={(e) => updateNodeConfig(node.id, "maxInvalidRetries", Number(e.target.value))}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-[11px]">{tr("Tiempo Límite (min)", "Tempo Limite (min)", "Timeout (min)")}</Label>
            <Input
              type="number"
              min={1}
              max={1440}
              value={cfg.timeoutMinutes ?? 60}
              onChange={(e) => updateNodeConfig(node.id, "timeoutMinutes", Number(e.target.value))}
            />
          </div>
        </div>

        <ConnectionPolicyFields nodeId={node.id} cfg={cfg} instances={auxData.instances} updateNodeConfig={updateNodeConfig} />
      </div>
    );
  }

  if (type === "messaging.collect_input") {
    return (
      <div className="space-y-4">
        <div className="p-3 bg-teal-500/10 border border-teal-200 dark:border-teal-900 rounded-xl text-xs text-teal-900 dark:text-teal-200 space-y-1">
          <p className="font-semibold flex items-center gap-1.5">
            <FormInput className="size-4 text-teal-600" />
            {tr("Captura de Datos Validada", "Captura de Dados Validada", "Validated Data Capture")}
          </p>
          <p className="text-[11px] opacity-90 leading-relaxed">
            {tr(
              "Pregunta y valida correo, teléfono, monto o campos extras, guardando el resultado automáticamente en el CRM.",
              "Pergunta e valida e-mail, telefone, valor ou campos extras, salvando automaticamente no cartão CRM.",
              "Prompts and validates email, phone, amount, or custom fields, saving directly to the CRM."
            )}
          </p>
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs">{tr("Pregunta / Solicitud de Dato *", "Pergunta / Solicitação de Dado *", "Prompt Question *")}</Label>
          <Textarea
            rows={3}
            placeholder={tr("Ej: Por favor, escribe tu correo para enviarte la propuesta:", "Ex: Por favor, digite seu e-mail para enviarmos a proposta:", "e.g. Please share your email to receive the proposal:")}
            value={(cfg.promptText as string) || ""}
            onChange={(e) => updateNodeConfig(node.id, "promptText", e.target.value)}
          />
          <VariableChips
            onInsert={(v) => {
              const cur = (cfg.promptText as string) || "";
              updateNodeConfig(node.id, "promptText", cur + (cur ? " " : "") + v);
            }}
          />
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs">{tr("Tipo de Validación *", "Tipo de Validação *", "Validation Type *")}</Label>
          <Select value={(cfg.validationType as string) || "text"} onValueChange={(val) => updateNodeConfig(node.id, "validationType", val)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="text">{tr("Texto Libre (No vacío)", "Texto Livre (Não vazio)", "Free Text (Non-empty)")}</SelectItem>
              <SelectItem value="email">{tr("Correo Válido (usuario@dominio.com)", "E-mail Válido (usuario@dominio.com)", "Valid Email")}</SelectItem>
              <SelectItem value="phone">{tr("Teléfono / WhatsApp (10-15 dígitos)", "Telefone / WhatsApp (10-15 dígitos)", "Phone (10-15 digits)")}</SelectItem>
              <SelectItem value="number">{tr("Número (Entero o Decimal)", "Número (Inteiro ou Decimal)", "Number")}</SelectItem>
              <SelectItem value="currency">{tr(`Monto Monetario (${currencySymbol})`, `Valor Monetário (${currencySymbol})`, `Currency (${currencySymbol})`)}</SelectItem>
              <SelectItem value="date">{tr("Fecha (DD/MM/AAAA)", "Data (DD/MM/AAAA)", "Date (DD/MM/YYYY)")}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs">{tr("Campo Destino en el CRM *", "Campo Destino no CRM *", "CRM Target Field *")}</Label>
          <Select value={(cfg.targetField as string) || "custom"} onValueChange={(val) => updateNodeConfig(node.id, "targetField", val)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="nome">{tr("Nombre del Lead / Contacto", "Nome do Lead / Contato", "Lead Name")}</SelectItem>
              <SelectItem value="email">{tr("Correo Principal", "E-mail Principal", "Primary Email")}</SelectItem>
              <SelectItem value="telefone">{tr("Teléfono / Celular", "Telefone / Celular", "Phone")}</SelectItem>
              <SelectItem value="valor">{tr("Valor del Negocio (CRM)", "Valor do Negócio (Card CRM)", "Deal Value")}</SelectItem>
              <SelectItem value="custom">{tr("Campo Personalizado (campos_extras)", "Campo Personalizado (campos_extras)", "Custom Field")}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {cfg.targetField === "custom" && (
          <div className="space-y-1.5">
            <Label className="text-xs">{tr("Clave del Campo Personalizado *", "Chave do Campo Personalizado *", "Custom Field Key *")}</Label>
            <Input
              placeholder={tr("Ej: cedula, cargo, empresa, ciudad", "Ex: cpf, cargo, empresa, cidade", "e.g. role, company, city")}
              value={(cfg.customFieldKey as string) || ""}
              onChange={(e) => updateNodeConfig(node.id, "customFieldKey", e.target.value.trim().toLowerCase())}
            />
          </div>
        )}

        <div className="space-y-1.5">
          <Label className="text-xs">{tr("Mensaje de Formato Inválido", "Mensagem de Formato Inválido", "Invalid Format Message")}</Label>
          <Input
            value={(cfg.invalidMessage as string) || ""}
            placeholder={tr("Ej: Correo inválido. Por favor, ingrésalo de nuevo:", "Ex: E-mail inválido. Por favor, digite novamente:", "e.g. Invalid email. Please try again:")}
            onChange={(e) => updateNodeConfig(node.id, "invalidMessage", e.target.value)}
          />
        </div>

        <div className="grid grid-cols-2 gap-3 pt-1">
          <div className="space-y-1">
            <Label className="text-[11px]">{tr("Intentos de Corrección", "Tentativas de Correção", "Retries")}</Label>
            <Input
              type="number"
              min={1}
              max={5}
              value={cfg.maxRetries ?? 2}
              onChange={(e) => updateNodeConfig(node.id, "maxRetries", Number(e.target.value))}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-[11px]">{tr("Tiempo Límite (min)", "Tempo Limite (min)", "Timeout (min)")}</Label>
            <Input
              type="number"
              min={1}
              max={1440}
              value={cfg.timeoutMinutes ?? 60}
              onChange={(e) => updateNodeConfig(node.id, "timeoutMinutes", Number(e.target.value))}
            />
          </div>
        </div>

        <ConnectionPolicyFields nodeId={node.id} cfg={cfg} instances={auxData.instances} updateNodeConfig={updateNodeConfig} />
      </div>
    );
  }

  if (type === "messaging.send_template") {
    const bodyParams: string[] = Array.isArray(cfg.bodyParams)
      ? cfg.bodyParams
      : Array.isArray(cfg.bodyParameters)
        ? cfg.bodyParameters
        : Array.isArray(cfg.parameters)
          ? cfg.parameters
          : [];

    return (
      <div className="space-y-4">
        <div className="p-3 bg-emerald-500/10 border border-emerald-200 dark:border-emerald-900 rounded-xl text-xs text-emerald-900 dark:text-emerald-200 space-y-1">
          <p className="font-semibold flex items-center gap-1.5">
            <FileCheck2 className="size-4 text-emerald-600" />
            {tr("Plantilla WhatsApp HSM (Meta Cloud API)", "Modelo WhatsApp HSM (Meta Cloud API)", "WhatsApp HSM Template (Meta Cloud API)")}
          </p>
          <p className="text-[11px] opacity-90 leading-relaxed">
            {tr(
              "Envía plantillas oficiales aprobadas por Meta para abrir la ventana de 24 horas con leads inactivos.",
              "Dispara modelos oficiais aprovados pela Meta para abertura da janela de 24 horas com leads inativos.",
              "Sends Meta-approved templates to open the 24-hour window with inactive leads."
            )}
          </p>
        </div>

        {approvedHsmTemplates.length > 0 && (
          <div className="space-y-1.5">
            <Label className="text-xs">{tr("Seleccionar plantilla aprobada (Meta)", "Selecionar modelo aprovado (Meta)", "Select approved template (Meta)")}</Label>
            <Select
              value={(() => {
                const match = approvedHsmTemplates.find(
                  (tpl) =>
                    tpl.nome === (cfg.templateName as string) &&
                    (tpl.idioma || "es") === ((cfg.languageCode as string) || "es")
                );
                return match ? `${match.nome}::${match.idioma || "es"}` : "";
              })()}
              onValueChange={(tplValue) => {
                const tpl = approvedHsmTemplates.find((t) => `${t.nome}::${t.idioma || "es"}` === tplValue);
                if (!tpl) return;
                patchNodeConfig(node.id, { templateName: tpl.nome, languageCode: tpl.idioma || "es" });
              }}
            >
              <SelectTrigger>
                <SelectValue placeholder={tr("Elige una plantilla aprobada...", "Escolha um modelo aprovado...", "Choose an approved template...")} />
              </SelectTrigger>
              <SelectContent>
                {approvedHsmTemplates.map((tpl) => (
                  <SelectItem key={tpl.id} value={`${tpl.nome}::${tpl.idioma || "es"}`}>
                    {tpl.nome} ({tpl.idioma || "es"}{tpl.categoria ? ` · ${tpl.categoria}` : ""})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        {hsmLoadError && (
          <div className="text-[11px] text-rose-700 bg-rose-500/10 border border-rose-200 rounded-lg px-2.5 py-2 space-y-1.5">
            <p>
              {tr(
                "No se pudieron cargar las plantillas aprobadas. Revisa tu conexión y reintenta.",
                "Não foi possível carregar os modelos aprovados. Verifique sua conexão e tente novamente.",
                "Could not load approved templates. Check your connection and retry."
              )}
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-6 px-2 text-[10px]"
              disabled={hsmRetrying}
              onClick={async () => {
                if (hsmRetrying) return;
                setHsmRetrying(true);
                try {
                  const res = await listApprovedHsmTemplates();
                  onHsmReloaded(Array.isArray(res) ? res : [], false);
                } catch {
                  onHsmReloaded([], true);
                } finally {
                  setHsmRetrying(false);
                }
              }}
            >
              {hsmRetrying ? tr("Reintentando...", "Tentando novamente...", "Retrying...") : tr("Reintentar carga", "Tentar novamente", "Retry")}
            </Button>
          </div>
        )}

        {!hsmLoadError && approvedHsmTemplates.length === 0 && (
          <p className="text-[11px] text-amber-700 bg-amber-500/10 border border-amber-200 rounded-lg px-2.5 py-2">
            {tr(
              "No hay plantillas aprobadas sincronizadas. Puedes escribir el nombre manualmente si ya fue aprobada en Meta.",
              "Nenhum modelo aprovado sincronizado. Você pode digitar o nome manualmente se já estiver aprovado na Meta.",
              "No synced approved templates. You may enter the name manually if approved in Meta."
            )}
          </p>
        )}

        <div className="space-y-1.5">
          <Label className="text-xs">{tr("Nombre de la plantilla *", "Nome do Modelo *", "Template Name *")}</Label>
          <Input
            placeholder={tr("Ej: notificacion_propuesta_v1", "Ex: notificacao_proposta_v1", "e.g. proposal_notice_v1")}
            value={(cfg.templateName as string) || ""}
            onChange={(e) => updateNodeConfig(node.id, "templateName", e.target.value.trim())}
          />
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs">{tr("Código de idioma *", "Código do Idioma *", "Language Code *")}</Label>
          <Input
            placeholder="es"
            value={(cfg.languageCode as string) || "es"}
            onChange={(e) => updateNodeConfig(node.id, "languageCode", e.target.value.trim())}
          />
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs">{tr("URL multimedia del encabezado (Opcional)", "URL da Mídia do Cabeçalho (Opcional)", "Header Media URL (Optional)")}</Label>
          <Input
            placeholder={tr("https://... (para plantillas con imagen o PDF)", "https://... (para templates com imagem ou documento)", "https://... (for media header templates)")}
            value={(cfg.headerMediaUrl as string) || ""}
            onChange={(e) => updateNodeConfig(node.id, "headerMediaUrl", e.target.value.trim() || undefined)}
          />
        </div>

        <div className="space-y-2 pt-2 border-t">
          <div className="flex items-center justify-between">
            <Label className="text-xs font-semibold">
              {tr("Parámetros del Cuerpo ({{1}}, {{2}})", "Parâmetros do Corpo ({{1}}, {{2}})", "Body Parameters ({{1}}, {{2}})")}
            </Label>
            <span className="text-[10px] text-muted-foreground">{bodyParams.length}</span>
          </div>

          <div className="space-y-2">
            {bodyParams.map((param, pIdx) => (
              <div key={pIdx} className="flex items-center gap-2">
                <span className="text-[10px] font-mono text-muted-foreground shrink-0 w-6">{`{{${pIdx + 1}}}`}:</span>
                <Input
                  value={param}
                  placeholder={tr("Ej: {{lead_name}} o valor fijo", "Ex: {{lead_name}} ou valor fixo", "e.g. {{lead_name}} or static text")}
                  onChange={(e) => {
                    const next = [...bodyParams];
                    next[pIdx] = e.target.value;
                    updateNodeConfig(node.id, "bodyParams", next);
                  }}
                  className="text-xs h-8"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => updateNodeConfig(node.id, "bodyParams", bodyParams.filter((_, i) => i !== pIdx))}
                  className="size-8 text-muted-foreground hover:text-destructive shrink-0"
                >
                  <X className="size-3.5" />
                </Button>
              </div>
            ))}
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => updateNodeConfig(node.id, "bodyParams", [...bodyParams, "{{lead_name}}"])}
            className="text-xs gap-1"
          >
            <Plus className="size-3" /> {tr("Agregar Parámetro", "Adicionar Parâmetro", "Add Parameter")}
          </Button>

          <VariableChips onInsert={(v) => updateNodeConfig(node.id, "bodyParams", [...bodyParams, v])} />
        </div>

        <ConnectionPolicyFields nodeId={node.id} cfg={cfg} instances={auxData.instances} updateNodeConfig={updateNodeConfig} />
      </div>
    );
  }

  if (type === "ai.classify_and_route") {
    const intents: Array<{ id: string; label: string; description: string }> = Array.isArray(cfg.intents)
      ? cfg.intents
      : [{ id: "intent_1", label: tr("Ventas / Precios", "Interesse / Preço", "Sales / Pricing"), description: tr("Cliente consulta precios o quiere comprar", "Cliente com dúvida de compra", "Customer asks about pricing") }];

    const updateIntents = (next: typeof intents) => updateNodeConfig(node.id, "intents", next);

    return (
      <div className="space-y-4 pt-2">
        <div className="space-y-1.5">
          <Label className="text-xs">{tr("Texto Base para Clasificación", "Texto Base para Classificação", "Source Text")}</Label>
          <Textarea
            rows={2}
            value={cfg.sourceText ?? "{{trigger.text}}"}
            onChange={(e) => updateNodeConfig(node.id, "sourceText", e.target.value)}
            className="font-mono text-xs"
            placeholder="{{trigger.text}}"
          />
          <VariableChips onInsert={(v) => updateNodeConfig(node.id, "sourceText", (cfg.sourceText || "") + v)} />
        </div>

        <div className="flex items-center justify-between p-2.5 rounded-xl border bg-muted/30">
          <div className="space-y-0.5">
            <Label className="text-xs font-medium">{tr("Incluir Historial Reciente", "Incluir Histórico Recente", "Include Recent History")}</Label>
            <p className="text-[10px] text-muted-foreground">
              {tr("Lee los últimos 6 mensajes del lead para dar contexto a la IA.", "Lê as últimas 6 mensagens do lead para contextualizar a IA.", "Reads the last 6 messages for AI context.")}
            </p>
          </div>
          <Switch checked={cfg.includeRecentHistory ?? true} onCheckedChange={(checked) => updateNodeConfig(node.id, "includeRecentHistory", checked)} />
        </div>

        <div className="space-y-1.5">
          <div className="flex justify-between items-center text-xs">
            <Label className="text-xs">{tr("Confianza Mínima", "Confiança Mínima", "Min Confidence")}</Label>
            <span className="font-mono text-purple-600 font-semibold">{((cfg.minConfidence ?? 0.6) * 100).toFixed(0)}%</span>
          </div>
          <Input
            type="number"
            min="0.1"
            max="1.0"
            step="0.05"
            value={cfg.minConfidence ?? 0.6}
            onChange={(e) => updateNodeConfig(node.id, "minConfidence", parseFloat(e.target.value) || 0.6)}
            className="text-xs"
          />
          <p className="text-[10px] text-muted-foreground">
            {tr("Debajo de este valor, el flujo sigue la rama \"Fallback\".", "Abaixo deste percentual, o fluxo toma o ramo \"Fallback\".", "Below this threshold, flow takes the \"Fallback\" branch.")}
          </p>
        </div>

        <div className="space-y-2 pt-2 border-t">
          <div className="flex justify-between items-center">
            <Label className="text-xs font-semibold">{tr("Intenciones Mapeadas", "Intenções Mapeadas", "Mapped Intents")} ({intents.length}/5)</Label>
            {intents.length < 5 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  const nextId = `intent_${Date.now().toString(36).slice(-5)}`;
                  updateIntents([
                    ...intents,
                    {
                      id: nextId,
                      label: `${tr("Intención", "Intenção", "Intent")} ${intents.length + 1}`,
                      description: tr("Describe lo que busca el cliente...", "Descrição do que o cliente busca...", "Describe what the customer asks for..."),
                    },
                  ]);
                }}
                className="h-6 px-2 text-[10px] gap-1"
              >
                <Plus className="size-3" /> {tr("Agregar", "Adicionar", "Add")}
              </Button>
            )}
          </div>

          {intents.map((it, idx) => (
            <div key={it.id} className="p-2.5 border rounded-xl space-y-2 bg-card">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-xs text-purple-600">
                  {tr("Rama", "Ramo", "Branch")} #{idx + 1}
                </span>
                {intents.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      onPortRemoved(node.id, it.id);
                      updateIntents(intents.filter((_, i) => i !== idx));
                    }}
                    className="text-rose-500 hover:text-rose-700 text-xs"
                  >
                    {tr("Eliminar", "Remover", "Remove")}
                  </button>
                )}
              </div>
              <div className="space-y-1">
                <Label className="text-[10px] text-muted-foreground">{tr("Nombre de la Rama", "Etiqueta do Ramo", "Branch Label")}</Label>
                <Input
                  value={it.label}
                  onChange={(e) => {
                    const updated = [...intents];
                    updated[idx] = { ...updated[idx], label: e.target.value };
                    updateIntents(updated);
                  }}
                  className="h-7 text-xs"
                  placeholder={tr("Ej: Ventas / Precios", "Ex: Compra / Preço", "e.g. Sales / Pricing")}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[10px] text-muted-foreground">{tr("Descripción para la IA", "Descrição da Intenção para o Prompt", "Intent Description")}</Label>
                <Textarea
                  rows={2}
                  value={it.description}
                  onChange={(e) => {
                    const updated = [...intents];
                    updated[idx] = { ...updated[idx], description: e.target.value };
                    updateIntents(updated);
                  }}
                  className="text-xs"
                  placeholder={tr("Ej: El cliente pregunta precios, planes o quiere comprar", "Ex: Cliente pergunta preços, pacotes ou quer contratar", "e.g. Customer asks for pricing or plans")}
                />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (type === "ai.extract_fields") {
    const fields: Array<{ key: string; target: string; description: string }> = Array.isArray(cfg.fields)
      ? cfg.fields
      : [{ key: "nome", target: "nome", description: tr("Nombre completo del lead", "Nome completo do lead", "Full name of the lead") }];

    const updateFields = (next: typeof fields) => updateNodeConfig(node.id, "fields", next);

    return (
      <div className="space-y-4 pt-2">
        <div className="space-y-1.5">
          <Label className="text-xs">{tr("Texto Fuente para Extracción", "Texto Fonte para Extração", "Source Text")}</Label>
          <Textarea
            rows={2}
            value={cfg.sourceText ?? "{{trigger.text}}"}
            onChange={(e) => updateNodeConfig(node.id, "sourceText", e.target.value)}
            className="font-mono text-xs"
            placeholder="{{trigger.text}}"
          />
          <VariableChips onInsert={(v) => updateNodeConfig(node.id, "sourceText", (cfg.sourceText || "") + v)} />
        </div>

        <div className="flex items-center justify-between p-2.5 rounded-xl border bg-muted/30">
          <div className="space-y-0.5">
            <Label className="text-xs font-medium">{tr("Incluir Mensajes Anteriores", "Incluir Mensagens Anteriores", "Include Previous Messages")}</Label>
            <p className="text-[10px] text-muted-foreground">
              {tr("Lee los últimos 6 mensajes para encontrar datos en el historial.", "Lê as últimas 6 mensagens para encontrar dados na conversa.", "Reads the last 6 messages to extract scattered details.")}
            </p>
          </div>
          <Switch checked={cfg.includeRecentHistory ?? true} onCheckedChange={(checked) => updateNodeConfig(node.id, "includeRecentHistory", checked)} />
        </div>

        <div className="space-y-2 pt-2 border-t">
          <div className="flex justify-between items-center">
            <Label className="text-xs font-semibold">{tr("Campos a Extraer", "Campos a Extrair", "Fields to Extract")} ({fields.length}/8)</Label>
            {fields.length < 8 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => updateFields([...fields, { key: "campo_extra", target: "custom", description: tr("Descripción del dato...", "Descrição do dado...", "Field description...") }])}
                className="h-6 px-2 text-[10px] gap-1"
              >
                <Plus className="size-3" /> {tr("Agregar", "Adicionar", "Add")}
              </Button>
            )}
          </div>

          {fields.map((f, idx) => (
            <div key={idx} className="p-2.5 border rounded-xl space-y-2 bg-card">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-xs text-purple-600">{tr("Campo", "Campo", "Field")} #{idx + 1}</span>
                {fields.length > 1 && (
                  <button type="button" onClick={() => updateFields(fields.filter((_, i) => i !== idx))} className="text-rose-500 hover:text-rose-700 text-xs">
                    {tr("Eliminar", "Remover", "Remove")}
                  </button>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label className="text-[10px] text-muted-foreground">{tr("Clave / Nombre", "Chave / Nome", "Key / Name")}</Label>
                  <Input
                    value={f.key}
                    onChange={(e) => {
                      const updated = [...fields];
                      updated[idx] = { ...updated[idx], key: e.target.value };
                      updateFields(updated);
                    }}
                    className="h-7 text-xs font-mono"
                    placeholder="nome, email, valor..."
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[10px] text-muted-foreground">{tr("Destino en CRM", "Destino no CRM", "CRM Target")}</Label>
                  <Select
                    value={f.target}
                    onValueChange={(val) => {
                      const updated = [...fields];
                      updated[idx] = { ...updated[idx], target: val };
                      updateFields(updated);
                    }}
                  >
                    <SelectTrigger className="h-7 text-xs"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="nome">{tr("Nombre del Contacto", "Nome do Contato", "Contact Name")}</SelectItem>
                      <SelectItem value="email">{tr("Correo del Contacto", "E-mail do Contato", "Contact Email")}</SelectItem>
                      <SelectItem value="valor">{tr("Valor del Negocio", "Valor do Negócio", "Deal Value")}</SelectItem>
                      <SelectItem value="custom">{tr("Campo Extra (JSONB)", "Campo Extra (JSONB)", "Custom Field")}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="space-y-1">
                <Label className="text-[10px] text-muted-foreground">{tr("Instrucción para la IA", "Instrução para a IA", "AI Instruction")}</Label>
                <Input
                  value={f.description}
                  onChange={(e) => {
                    const updated = [...fields];
                    updated[idx] = { ...updated[idx], description: e.target.value };
                    updateFields(updated);
                  }}
                  className="h-7 text-xs"
                  placeholder={tr("Ej: Nombre y apellido de la persona", "Ex: Nome próprio e sobrenome da pessoa", "e.g. Person's full name")}
                />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (type === "meta.capi_event") {
    return (
      <div className="space-y-4 pt-2">
        <div className="space-y-1.5">
          <Label className="text-xs">{tr("Nombre del Evento Meta", "Nome do Evento Meta", "Meta Event Name")}</Label>
          <Select value={cfg.eventName || "Lead"} onValueChange={(val) => updateNodeConfig(node.id, "eventName", val)}>
            <SelectTrigger className="text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="Lead">{tr("Lead (Registro Realizado)", "Lead (Cadastro Realizado)", "Lead")}</SelectItem>
              <SelectItem value="Purchase">{tr("Purchase (Compra / Cierre)", "Purchase (Compra / Fechamento)", "Purchase")}</SelectItem>
              <SelectItem value="CompleteRegistration">CompleteRegistration</SelectItem>
              <SelectItem value="Contact">{tr("Contact (Primer Contacto)", "Contact (Primeiro Contato)", "Contact")}</SelectItem>
              <SelectItem value="Schedule">{tr("Schedule (Cita Agendada)", "Schedule (Agendamento)", "Schedule")}</SelectItem>
              <SelectItem value="ViewContent">ViewContent</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs">{tr("Valor de la Conversión (Opcional)", "Valor da Conversão (Opcional)", "Conversion Value (Optional)")}</Label>
          <Input
            value={cfg.valueTemplate ?? "0"}
            onChange={(e) => updateNodeConfig(node.id, "valueTemplate", e.target.value)}
            className="font-mono text-xs"
            placeholder="{{card.valor}} o 150.00"
          />
          <VariableChips onInsert={(v) => updateNodeConfig(node.id, "valueTemplate", (cfg.valueTemplate || "") + v)} />
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs">{tr("Moneda", "Moeda", "Currency")}</Label>
          <Input
            value={cfg.currency || currency || "USD"}
            onChange={(e) => updateNodeConfig(node.id, "currency", e.target.value.toUpperCase())}
            className="font-mono text-xs uppercase"
            placeholder="USD, BRL, EUR..."
          />
        </div>

        <div className="p-3 bg-emerald-500/10 border border-emerald-200 dark:border-emerald-900 rounded-xl text-emerald-800 dark:text-emerald-200 text-[11px] space-y-1">
          <span className="font-semibold flex items-center gap-1">
            <TrendingUp className="size-3.5" /> {tr("Deduplicación y CAPI Nativa", "Deduplicação e CAPI Nativa", "Native CAPI Deduplication")}
          </span>
          <p className="text-[10px] leading-relaxed">
            {tr(
              "El evento se envía directamente a los servidores de Meta asociado al teléfono y correo del lead con clave idempotente.",
              "O evento é enviado diretamente aos servidores da Meta associado ao telefone e e-mail do lead com chave idempotente.",
              "Event is sent directly to Meta servers matched to the lead's phone and email with an idempotent key."
            )}
          </p>
        </div>
      </div>
    );
  }

  if (type === "messaging.send_catalog_product") {
    const products = auxData.products || [];
    const selectedProduct = products.find((p) => p.id === cfg.productId);
    return (
      <div className="space-y-4">
        <div className="space-y-1.5">
          <Label className="text-xs flex items-center gap-1.5">
            <ShoppingBag className="size-3.5 text-emerald-600" />
            {tr("Producto / Servicio del Catálogo *", "Produto / Serviço do Catálogo *", "Catalog Product / Service *")}
          </Label>
          <Select
            value={(cfg.productId as string) || ""}
            onValueChange={(val) => updateNodeConfig(node.id, "productId", val)}
          >
            <SelectTrigger>
              <SelectValue placeholder={tr("Selecciona un producto...", "Selecione um produto...", "Select a product...")} />
            </SelectTrigger>
            <SelectContent>
              {products.length === 0 ? (
                <SelectItem value="__empty__" disabled>
                  {tr("No hay productos activos en el catálogo", "Nenhum produto ativo no catálogo", "No active products in catalog")}
                </SelectItem>
              ) : (
                products.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.nome}{p.preco !== null && p.preco !== undefined ? ` (${currencySymbol}${Number(p.preco).toFixed(2)})` : ""}
                  </SelectItem>
                ))
              )}
            </SelectContent>
          </Select>
          {selectedProduct && (
            <div className="rounded-lg border bg-muted/30 p-2 text-[11px] flex items-center gap-2">
              {selectedProduct.foto_url && (
                <img src={selectedProduct.foto_url} alt={selectedProduct.nome} className="size-9 rounded object-cover shrink-0 border" />
              )}
              <div className="min-w-0">
                <p className="font-semibold truncate">{selectedProduct.nome}</p>
                {selectedProduct.preco !== null && selectedProduct.preco !== undefined && (
                  <p className="text-muted-foreground">{currencySymbol}{Number(selectedProduct.preco).toFixed(2)}</p>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="space-y-2 rounded-lg border bg-muted/20 p-2.5">
          <div className="flex items-center justify-between">
            <Label className="text-xs">{tr("Incluir imagen del producto", "Incluir imagem do produto", "Include product image")}</Label>
            <Switch
              checked={cfg.includeImage !== false}
              onCheckedChange={(v) => updateNodeConfig(node.id, "includeImage", v)}
            />
          </div>
          <div className="flex items-center justify-between">
            <Label className="text-xs">{tr("Incluir precio", "Incluir preço", "Include price")}</Label>
            <Switch
              checked={cfg.includePrice !== false}
              onCheckedChange={(v) => updateNodeConfig(node.id, "includePrice", v)}
            />
          </div>
          <div className="flex items-center justify-between">
            <Label className="text-xs">{tr("Incluir descripción", "Incluir descrição", "Include description")}</Label>
            <Switch
              checked={cfg.includeDescription !== false}
              onCheckedChange={(v) => updateNodeConfig(node.id, "includeDescription", v)}
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs">{tr("Texto de cierre / CTA (opcional)", "Texto de fechamento / CTA (opcional)", "Closing text / CTA (optional)")}</Label>
          <Textarea
            rows={2}
            placeholder={tr("Ej: ¿Te gustaría pedir este producto, {{lead_name}}?", "Ex: Gostaria de pedir este produto, {{lead_name}}?", "e.g. Would you like to order this item, {{lead_name}}?")}
            value={(cfg.customFooter as string) || ""}
            onChange={(e) => updateNodeConfig(node.id, "customFooter", e.target.value)}
          />
          <VariableChips
            onInsert={(v) => updateNodeConfig(node.id, "customFooter", ((cfg.customFooter as string) || "") + v)}
          />
        </div>

        <ConnectionPolicyFields nodeId={node.id} cfg={cfg} instances={auxData.instances} updateNodeConfig={updateNodeConfig} />
      </div>
    );
  }

  if (type === "messaging.send_quick_reply") {
    const quickReplies = auxData.quickReplies || [];
    const selectedQr = quickReplies.find((q) => q.id === cfg.quickReplyId);
    return (
      <div className="space-y-4">
        <div className="space-y-1.5">
          <Label className="text-xs flex items-center gap-1.5">
            <Zap className="size-3.5 text-amber-500" />
            {tr("Respuesta Rápida *", "Resposta Rápida *", "Quick Reply *")}
          </Label>
          <Select
            value={(cfg.quickReplyId as string) || ""}
            onValueChange={(val) => updateNodeConfig(node.id, "quickReplyId", val)}
          >
            <SelectTrigger>
              <SelectValue placeholder={tr("Selecciona una respuesta rápida...", "Selecione uma resposta rápida...", "Select a quick reply...")} />
            </SelectTrigger>
            <SelectContent>
              {quickReplies.length === 0 ? (
                <SelectItem value="__empty__" disabled>
                  {tr("No hay respuestas rápidas creadas", "Nenhuma resposta rápida criada", "No quick replies created")}
                </SelectItem>
              ) : (
                quickReplies.map((q) => (
                  <SelectItem key={q.id} value={q.id}>
                    {q.atalho ? `/${q.atalho} — ` : ""}{q.titulo}
                  </SelectItem>
                ))
              )}
            </SelectContent>
          </Select>
          {selectedQr && (
            <div className="rounded-lg border bg-muted/30 p-2.5 text-[11px] space-y-1">
              <p className="font-semibold text-foreground">{selectedQr.titulo}</p>
              {selectedQr.texto && (
                <p className="text-muted-foreground whitespace-pre-wrap line-clamp-4">{selectedQr.texto}</p>
              )}
              {selectedQr.media_url && (
                <p className="text-[10px] text-emerald-600 font-medium">
                  📎 {tr("Incluye archivo adjunto", "Inclui arquivo anexo", "Includes attachment")} ({selectedQr.tipo || "media"})
                </p>
              )}
            </div>
          )}
        </div>

        <ConnectionPolicyFields nodeId={node.id} cfg={cfg} instances={auxData.instances} updateNodeConfig={updateNodeConfig} />
      </div>
    );
  }

  if (type === "messaging.toggle_ai_agent") {
    return (
      <div className="space-y-4">
        <div className="space-y-1.5">
          <Label className="text-xs flex items-center gap-1.5">
            <Bot className="size-3.5 text-indigo-600" />
            {tr("Acción sobre el Agente IA", "Ação sobre o Agente IA", "AI Agent Action")}
          </Label>
          <Select
            value={(cfg.mode as string) || "pause"}
            onValueChange={(val) => updateNodeConfig(node.id, "mode", val)}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="pause">
                {tr("Pausar Agente IA para este contacto", "Pausar Agente IA para este contato", "Pause AI Agent for this contact")}
              </SelectItem>
              <SelectItem value="resume">
                {tr("Reanudar Agente IA para este contacto", "Retomar Agente IA para este contato", "Resume AI Agent for this contact")}
              </SelectItem>
            </SelectContent>
          </Select>
          <p className="text-[10px] text-muted-foreground">
            {tr(
              "A diferencia de 'Transferir a equipo', este nodo permite que el flujo continúe ejecutando los pasos siguientes.",
              "Diferente de 'Transferir para humano', este nó permite que o fluxo continue executando os próximos passos.",
              "Unlike 'Route to human', this node lets the workflow continue running subsequent steps."
            )}
          </p>
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs">{tr("Motivo / Nota interna (opcional)", "Motivo / Nota interna (opcional)", "Reason / Internal note (optional)")}</Label>
          <Input
            value={(cfg.reason as string) || ""}
            onChange={(e) => updateNodeConfig(node.id, "reason", e.target.value)}
            placeholder={tr("Ej: Cliente en proceso de pago manual", "Ex: Cliente em processo de pagamento manual", "e.g. Customer in manual checkout")}
          />
        </div>
      </div>
    );
  }

  return null;
}
