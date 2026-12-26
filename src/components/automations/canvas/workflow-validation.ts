// src/components/automations/canvas/workflow-validation.ts
import type { Edge, Node } from "@xyflow/react";
import { isTriggerNodeType } from "@/lib/automations/schema";
import type { AutomationLang } from "@/lib/automations/node-catalog";

export interface WorkflowValidationReport {
  valid: boolean;
  globalErrors: string[];
  nodeErrors: Record<string, string[]>;
  warnings: string[];
}

const msg = (lang: AutomationLang, es: string, pt: string, en: string) =>
  lang === "pt" ? pt : lang === "en" ? en : es;

export function validateCanvasWorkflow(
  nodes: Node[],
  edges: Edge[],
  lang: AutomationLang
): WorkflowValidationReport {
  const globalErrors: string[] = [];
  const nodeErrors: Record<string, string[]> = {};
  const warnings: string[] = [];

  const addNodeError = (nodeId: string, text: string) => {
    if (!nodeErrors[nodeId]) nodeErrors[nodeId] = [];
    if (!nodeErrors[nodeId].includes(text)) nodeErrors[nodeId].push(text);
  };

  if (nodes.length === 0) {
    globalErrors.push(
      msg(lang, "El flujo debe tener al menos un nodo.", "O fluxo deve ter ao menos um nó.", "Workflow must have at least one node.")
    );
    return { valid: false, globalErrors, nodeErrors, warnings };
  }

  const nodeMap = new Map<string, Node>(nodes.map((n) => [n.id, n]));
  const adj = new Map<string, string[]>();
  const outEdgeCount = new Map<string, number>();
  const triggers: Node[] = [];

  for (const n of nodes) {
    adj.set(n.id, []);
    outEdgeCount.set(n.id, 0);
    const t = String(n.data?.type || "");
    if (isTriggerNodeType(t)) triggers.push(n);
  }

  if (triggers.length === 0) {
    globalErrors.push(
      msg(
        lang,
        "Falta un nodo disparador (Trigger) para iniciar el flujo.",
        "Falta um nó disparador (Gatilho) para iniciar o fluxo.",
        "Missing a Trigger node to start the workflow."
      )
    );
  }

  for (const e of edges) {
    if (!nodeMap.has(e.source) || !nodeMap.has(e.target)) continue;
    adj.get(e.source)!.push(e.target);
    outEdgeCount.set(e.source, (outEdgeCount.get(e.source) || 0) + 1);
  }

  // BFS reachability from triggers
  const reachable = new Set<string>();
  const q: string[] = triggers.map((t) => t.id);
  triggers.forEach((t) => reachable.add(t.id));
  while (q.length > 0) {
    const curr = q.shift()!;
    for (const nxt of adj.get(curr) || []) {
      if (!reachable.has(nxt)) {
        reachable.add(nxt);
        q.push(nxt);
      }
    }
  }

  for (const n of nodes) {
    const type = String(n.data?.type || "");
    const cfg = (n.data?.config as Record<string, any>) || {};

    if (triggers.length > 0 && !reachable.has(n.id)) {
      addNodeError(
        n.id,
        msg(
          lang,
          "Nodo desconectado: no es alcanzable desde ningún disparador.",
          "Nó desconectado: não é alcançável a partir de nenhum gatilho.",
          "Disconnected node: not reachable from any trigger."
        )
      );
    }

    if (isTriggerNodeType(type) && (outEdgeCount.get(n.id) || 0) === 0) {
      addNodeError(
        n.id,
        msg(
          lang,
          "El disparador no tiene ningún paso conectado.",
          "O gatilho não possui nenhum passo conectado.",
          "Trigger has no outgoing step connected."
        )
      );
    }

    if (
      (type === "messaging.inbound_received" || type === "meta.comment_received" || type === "telegram.business_message_received") &&
      cfg.connectionMode === "selected" &&
      (!Array.isArray(cfg.instanceIds) || cfg.instanceIds.length === 0)
    ) {
      addNodeError(
        n.id,
        msg(
          lang,
          "Modo 'Conexión específica' activo sin ninguna línea seleccionada.",
          "Modo 'Conexão específica' ativo sem nenhuma linha selecionada.",
          "'Specific connection' mode enabled without selecting a line."
        )
      );
    }

    if (type === "messaging.send_text" && !String(cfg.text || "").trim()) {
      addNodeError(
        n.id,
        msg(lang, "El texto del mensaje está vacío.", "O texto da mensagem está vazio.", "Message text is empty.")
      );
    }

    if (type === "messaging.send_media" && !String(cfg.mediaUrl || cfg.url || "").trim()) {
      addNodeError(
        n.id,
        msg(lang, "Falta la URL o archivo multimedia.", "Falta a URL ou arquivo de mídia.", "Media URL or file is required.")
      );
    }

    if (type === "messaging.send_template" && !String(cfg.templateName || "").trim()) {
      addNodeError(
        n.id,
        msg(lang, "Selecciona una plantilla HSM aprobada.", "Selecione um template HSM aprovado.", "Select an approved HSM template.")
      );
    }

    if (type === "messaging.send_catalog_product" && !String(cfg.productId || "").trim()) {
      addNodeError(
        n.id,
        msg(lang, "Selecciona un producto del catálogo.", "Selecione um produto do catálogo.", "Select a catalog product.")
      );
    }

    if (type === "messaging.send_quick_reply" && !String(cfg.quickReplyId || "").trim()) {
      addNodeError(
        n.id,
        msg(lang, "Selecciona una respuesta rápida.", "Selecione uma resposta rápida.", "Select a quick reply.")
      );
    }

    if (type === "messaging.send_interactive") {
      if (!String(cfg.bodyText || cfg.body || "").trim()) {
        addNodeError(
          n.id,
          msg(lang, "El mensaje del menú interactivo está vacío.", "A mensagem do menu interativo está vazia.", "Interactive menu message is empty.")
        );
      }
      const opts = Array.isArray(cfg.options)
        ? cfg.options
        : Array.isArray(cfg.buttons)
          ? cfg.buttons
          : [];
      if (opts.length === 0) {
        addNodeError(
          n.id,
          msg(lang, "Agrega al menos 1 opción al menú.", "Adicione ao menos 1 opção ao menu.", "Add at least 1 menu option.")
        );
      }
      if (opts.some((o: any) => String(o?.label || o?.title || "").trim().length > 24)) {
        addNodeError(
          n.id,
          msg(
            lang,
            "Una opción supera el máximo de 24 caracteres.",
            "Uma opção excede o máximo de 24 caracteres.",
            "An option exceeds the 24-character limit."
          )
        );
      }
    }

    if (type === "crm.move_card_to_stage" && !String(cfg.stageId || "").trim()) {
      addNodeError(
        n.id,
        msg(lang, "Selecciona la etapa destino del CRM.", "Selecione a etapa destino do CRM.", "Select the target CRM stage.")
      );
    }

    if (type === "http.webhook") {
      const url = String(cfg.url || "").trim();
      if (!url || url === "https://" || !url.startsWith("https://")) {
        addNodeError(
          n.id,
          msg(lang, "Ingresa una URL HTTPS válida para el webhook.", "Informe uma URL HTTPS válida para o webhook.", "Enter a valid HTTPS URL for the webhook.")
        );
      }
    }

    if (
      (type === "messaging.send_text" ||
        type === "messaging.send_media" ||
        type === "messaging.send_interactive" ||
        type === "messaging.collect_input" ||
        type === "messaging.send_template" ||
        type === "messaging.send_catalog_product" ||
        type === "messaging.send_quick_reply" ||
        type === "telegram.send_business_reply") &&
      cfg.connectionPolicy === "specific" &&
      !String(cfg.specificInstanceId || "").trim()
    ) {
      addNodeError(
        n.id,
        msg(
          lang,
          "Política 'Conexión específica' sin línea seleccionada.",
          "Política 'Conexão específica' sem linha selecionada.",
          "'Specific connection' policy has no line selected."
        )
      );
    }

    if (type === "condition.if_else" || type === "condition.router") {
      if ((outEdgeCount.get(n.id) || 0) === 0) {
        warnings.push(
          msg(
            lang,
            `El nodo "${n.data?.name || type}" no tiene salidas conectadas.`,
            `O nó "${n.data?.name || type}" não possui saídas conectadas.`,
            `Node "${n.data?.name || type}" has no connected branches.`
          )
        );
      }
    }
  }

  // DFS cycle detection
  const visited = new Set<string>();
  const rec = new Set<string>();
  const hasCycle = (id: string): boolean => {
    visited.add(id);
    rec.add(id);
    for (const nxt of adj.get(id) || []) {
      if (!visited.has(nxt)) {
        if (hasCycle(nxt)) return true;
      } else if (rec.has(nxt)) {
        return true;
      }
    }
    rec.delete(id);
    return false;
  };
  for (const n of nodes) {
    if (!visited.has(n.id) && hasCycle(n.id)) {
      globalErrors.push(
        msg(
          lang,
          "El flujo contiene un bucle (ciclo infinito). Elimina la conexión circular.",
          "O fluxo contém um loop (ciclo infinito). Remova a conexão circular.",
          "Workflow contains an infinite loop. Remove the circular connection."
        )
      );
      break;
    }
  }

  const totalNodeErrors = Object.values(nodeErrors).reduce((s, list) => s + list.length, 0);
  return {
    valid: globalErrors.length === 0 && totalNodeErrors === 0,
    globalErrors,
    nodeErrors,
    warnings,
  };
}
