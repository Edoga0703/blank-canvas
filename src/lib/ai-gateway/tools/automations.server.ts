import { createHash } from "node:crypto";
import type { ToolDefinition } from "../registry.server";

const MAX_ACTIVE_WORKFLOWS_PER_COMPANY = 50;

function computeGraphChecksum(graph: any): string {
  return createHash("sha256").update(JSON.stringify(graph || {})).digest("hex").slice(0, 16);
}

function summarizeConfigSchema(schema: any): { fields: string[] } {
  try {
    const shape = schema?.shape || schema?._def?.shape?.() || schema?._zod?.def?.shape;
    if (shape && typeof shape === "object") {
      return { fields: Object.keys(shape) };
    }
  } catch {
    // ignore
  }
  return { fields: [] };
}

function redactSummaryValue(val: any): any {
  if (!val || typeof val !== "object") return val;
  if (Array.isArray(val)) return val.slice(0, 20).map(redactSummaryValue);
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(val)) {
    if (/(token|secret|password|apikey|api_key|authorization|credential)/i.test(k)) {
      out[k] = "[REDACTED]";
    } else {
      out[k] = redactSummaryValue(v);
    }
  }
  return out;
}

const GRAPH_SECRET_KEY_RE = /(token|secret|password|passwd|apikey|api[-_]?key|authorization|credential|private[-_]?key)/i;
const GRAPH_SECRET_HEADER_RE = /^(authorization|proxy-authorization|x-api-key|api-key|x-auth-token|x-webhook-secret|cookie)$/i;
const GRAPH_META_KEYS = new Set(["requireSecret", "secretHeader"]);

function redactWorkflowGraphSecrets(val: any, depth = 0): any {
  if (depth > 12 || val === null || val === undefined || typeof val !== "object") return val;
  if (Array.isArray(val)) return val.map((item) => redactWorkflowGraphSecrets(item, depth + 1));
  const obj = val as Record<string, any>;
  if (
    typeof obj.key === "string" &&
    typeof obj.value === "string" &&
    (GRAPH_SECRET_HEADER_RE.test(obj.key.trim()) || GRAPH_SECRET_KEY_RE.test(obj.key.trim()))
  ) {
    const trimmed = obj.value.trim();
    const isPlaceholder = /^\{\{\s*secret[:.][^}]+\}\}$/i.test(trimmed);
    return { ...obj, value: trimmed && !isPlaceholder ? "[REDACTED]" : obj.value };
  }
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (!GRAPH_META_KEYS.has(k) && GRAPH_SECRET_KEY_RE.test(k) && typeof v === "string" && v.trim()) {
      const isPlaceholder = /^\{\{\s*secret[:.][^}]+\}\}$/i.test(v.trim());
      out[k] = isPlaceholder ? v : "[REDACTED]";
    } else {
      out[k] = redactWorkflowGraphSecrets(v, depth + 1);
    }
  }
  return out;
}

export const automationTools: ToolDefinition[] = [
  {
    name: "list_automation_node_types",
    title: "Listar tipos de nodos válidos",
    description:
      "Devuelve el catálogo vivo desde getAllNodeDefinitions() (tipo, categoría, puertos de salida y campos de configuración) para diseñar grafos válidos sin errores.",
    category: "automations",
    scope: "automations:read",
    risk: "read",
    inputSchema: {
      type: "object",
      properties: {
        category: { type: "string", description: "Filtro opcional: trigger | action | condition | control | ai." },
      },
      additionalProperties: false,
    },
    handler: async (_ctx, args) => {
      const { getAllNodeDefinitions } = await import("@/lib/automations/registry.server");
      const filterCat = typeof args.category === "string" && args.category.trim()
        ? args.category.trim().toLowerCase()
        : null;

      let defs = getAllNodeDefinitions();
      if (filterCat) {
        defs = defs.filter((d) => String(d.category || "").toLowerCase() === filterCat);
      }

      const nodes = defs.map((d) => ({
        type: d.type,
        version: d.version,
        name: d.name,
        category: d.category,
        description: d.description ?? "",
        output_ports: d.outputPorts,
        config_fields: summarizeConfigSchema(d.configSchema).fields,
      }));

      return { ok: true, count: nodes.length, nodes };
    },
  },
  {
    name: "list_workflows",
    title: "Listar flujos de automatización",
    description: "Lista automation_workflows de la empresa excluyendo archivados por defecto.",
    category: "automations",
    scope: "automations:read",
    risk: "read",
    inputSchema: {
      type: "object",
      properties: {
        include_archived: { type: "boolean", description: "Default false." },
        status: { type: "string", description: "Filtro opcional: draft | published | paused." },
      },
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      let q = (supabaseAdmin as any)
        .from("automation_workflows")
        .select("id, name, description, status, ui_mode, active_version_id, updated_at, archived_at")
        .eq("company_id", ctx.companyId)
        .order("updated_at", { ascending: false });

      if (args.include_archived !== true) {
        q = q.is("archived_at", null).neq("status", "archived");
      }
      if (typeof args.status === "string" && args.status.trim()) {
        q = q.eq("status", args.status.trim());
      }

      const { data, error } = await q;
      if (error) throw new Error(`Error al listar workflows: ${error.message}`);
      return { ok: true, count: (data ?? []).length, workflows: data ?? [] };
    },
  },
  {
    name: "get_workflow",
    title: "Obtener workflow y grafo",
    description:
      "Devuelve el workflow, su última versión (borrador o publicada) con el grafo completo y el conteo de ejecuciones recientes.",
    category: "automations",
    scope: "automations:read",
    risk: "read",
    inputSchema: {
      type: "object",
      properties: {
        workflow_id: { type: "string", description: "UUID del workflow." },
      },
      required: ["workflow_id"],
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const workflowId = String(args.workflow_id || "").trim();
      if (!workflowId) throw new Error("workflow_id es obligatorio.");

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const admin = supabaseAdmin as any;

      const [{ data: wf, error: wfErr }, { data: versions }, { count: execCount }] = await Promise.all([
        admin
          .from("automation_workflows")
          .select("id, name, description, status, ui_mode, active_version_id, created_at, updated_at, archived_at")
          .eq("company_id", ctx.companyId)
          .eq("id", workflowId)
          .maybeSingle(),
        admin
          .from("automation_workflow_versions")
          .select("id, version_number, graph, schema_version, published_at, created_at, checksum")
          .eq("company_id", ctx.companyId)
          .eq("workflow_id", workflowId)
          .order("version_number", { ascending: false })
          .limit(5),
        admin
          .from("automation_executions")
          .select("id", { count: "exact", head: true })
          .eq("company_id", ctx.companyId)
          .eq("workflow_id", workflowId),
      ]);

      if (wfErr) throw new Error(`Error al leer workflow: ${wfErr.message}`);
      if (!wf) throw new Error("Workflow no encontrado en esta empresa.");

      const latestVersion = versions?.[0]
        ? { ...versions[0], graph: redactWorkflowGraphSecrets(versions[0].graph) }
        : null;

      return {
        ok: true,
        workflow: wf,
        latest_version: latestVersion,
        recent_versions: (versions ?? []).map((v: any) => ({
          id: v.id,
          version_number: v.version_number,
          published_at: v.published_at,
          created_at: v.created_at,
          checksum: v.checksum,
        })),
        recent_executions_count: Number(execCount || 0),
      };
    },
  },
  {
    name: "create_workflow_draft",
    title: "Crear workflow en borrador",
    description:
      "Valida el grafo (estructura + nodos registrados) y crea el workflow en status='draft' con versión 1. Tope: 50 workflows activos/empresa.",
    category: "automations",
    scope: "automations:write",
    risk: "write",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string" },
        description: { type: "string" },
        ui_mode: { type: "string", enum: ["canvas", "quick_rule"] },
        graph: { type: "object", description: "Grafo JSON conforme a WorkflowGraphSchema." },
      },
      required: ["name", "graph"],
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const name = String(args.name || "").trim();
      if (!name) throw new Error("name es obligatorio.");
      if (!args.graph || typeof args.graph !== "object") throw new Error("graph es obligatorio.");

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { WorkflowGraphSchema, validateWorkflowGraphStructure } = await import("@/lib/automations/schema");
      const { validateWorkflowNodes } = await import("@/lib/automations/functions");
      const admin = supabaseAdmin as any;

      const { count } = await admin
        .from("automation_workflows")
        .select("id", { count: "exact", head: true })
        .eq("company_id", ctx.companyId)
        .is("archived_at", null)
        .neq("status", "archived");
      if (Number(count || 0) >= MAX_ACTIVE_WORKFLOWS_PER_COMPANY) {
        throw new Error(`Límite máximo alcanzado (${MAX_ACTIVE_WORKFLOWS_PER_COMPANY} workflows por empresa).`);
      }

      const parsedGraph = WorkflowGraphSchema.parse(args.graph);
      const structRes = validateWorkflowGraphStructure(parsedGraph);
      if (!structRes.valid) {
        throw new Error(`Grafo inválido: ${structRes.errors.map((e) => e.message).join("; ")}`);
      }
      const nodeErrors = validateWorkflowNodes(parsedGraph);
      if (nodeErrors.length > 0) {
        throw new Error(`Nodos inválidos: ${nodeErrors.join("; ")}`);
      }

      const uiMode = args.ui_mode === "quick_rule" ? "quick_rule" : "canvas";
      const { data: wf, error: wfErr } = await admin
        .from("automation_workflows")
        .insert({
          company_id: ctx.companyId,
          name: name.slice(0, 120),
          description: typeof args.description === "string" ? args.description.trim().slice(0, 500) : null,
          status: "draft",
          ui_mode: uiMode,
          created_by: ctx.userId,
          updated_by: ctx.userId,
        })
        .select("id, name, description, status, ui_mode, created_at")
        .single();

      if (wfErr || !wf) throw new Error(`Error al crear workflow: ${wfErr?.message}`);

      const { data: ver, error: verErr } = await admin
        .from("automation_workflow_versions")
        .insert({
          company_id: ctx.companyId,
          workflow_id: wf.id,
          version_number: 1,
          graph: parsedGraph,
          schema_version: 1,
          created_by: ctx.userId,
          checksum: computeGraphChecksum(parsedGraph),
        })
        .select("id, version_number, created_at")
        .single();

      if (verErr || !ver) {
        await admin.from("automation_workflows").delete().eq("id", wf.id).eq("company_id", ctx.companyId);
        throw new Error(`Error al guardar versión 1: ${verErr?.message}`);
      }

      return { ok: true, workflow: wf, version: ver };
    },
  },
  {
    name: "save_workflow_draft",
    title: "Guardar nueva versión en borrador",
    description:
      "Valida el grafo actualizado y crea una nueva fila incremental en automation_workflow_versions sin afectar active_version_id.",
    category: "automations",
    scope: "automations:write",
    risk: "write",
    inputSchema: {
      type: "object",
      properties: {
        workflow_id: { type: "string" },
        graph: { type: "object" },
        name: { type: "string", description: "Nombre opcional actualizado." },
        description: { type: "string", description: "Descripción opcional actualizada." },
      },
      required: ["workflow_id", "graph"],
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const workflowId = String(args.workflow_id || "").trim();
      if (!workflowId) throw new Error("workflow_id es obligatorio.");

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { WorkflowGraphSchema, validateWorkflowGraphStructure } = await import("@/lib/automations/schema");
      const { validateWorkflowNodes } = await import("@/lib/automations/functions");
      const admin = supabaseAdmin as any;

      const { data: wf } = await admin
        .from("automation_workflows")
        .select("id, name, description, status, archived_at")
        .eq("company_id", ctx.companyId)
        .eq("id", workflowId)
        .maybeSingle();
      if (!wf) throw new Error("Workflow no encontrado en esta empresa.");
      if (wf.archived_at || wf.status === "archived") {
        throw new Error("No se puede guardar un borrador en un workflow archivado.");
      }

      const parsedGraph = WorkflowGraphSchema.parse(args.graph);
      const structRes = validateWorkflowGraphStructure(parsedGraph);
      if (!structRes.valid) {
        throw new Error(`Grafo inválido: ${structRes.errors.map((e) => e.message).join("; ")}`);
      }
      const nodeErrors = validateWorkflowNodes(parsedGraph);
      if (nodeErrors.length > 0) {
        throw new Error(`Nodos inválidos: ${nodeErrors.join("; ")}`);
      }

      const { data: lastVer } = await admin
        .from("automation_workflow_versions")
        .select("version_number")
        .eq("company_id", ctx.companyId)
        .eq("workflow_id", workflowId)
        .order("version_number", { ascending: false })
        .limit(1)
        .maybeSingle();

      const nextVersionNumber = Number(lastVer?.version_number || 0) + 1;

      const { data: ver, error: verErr } = await admin
        .from("automation_workflow_versions")
        .insert({
          company_id: ctx.companyId,
          workflow_id: workflowId,
          version_number: nextVersionNumber,
          graph: parsedGraph,
          schema_version: 1,
          created_by: ctx.userId,
          checksum: computeGraphChecksum(parsedGraph),
        })
        .select("id, version_number, checksum, created_at")
        .single();

      if (verErr || !ver) throw new Error(`Error al guardar borrador: ${verErr?.message}`);

      const wfPatch: Record<string, any> = { updated_at: new Date().toISOString(), updated_by: ctx.userId };
      if (typeof args.name === "string" && args.name.trim()) wfPatch.name = args.name.trim().slice(0, 120);
      if (typeof args.description === "string") wfPatch.description = args.description.trim().slice(0, 500);
      await admin.from("automation_workflows").update(wfPatch).eq("id", workflowId).eq("company_id", ctx.companyId);

      return { ok: true, workflow_id: workflowId, version: ver };
    },
  },
  {
    name: "simulate_workflow_dry_run",
    title: "Simular workflow (dry-run)",
    description:
      "Ejecuta una simulación sin efectos secundarios ni envíos reales sobre un grafo o versión de workflow.",
    category: "automations",
    scope: "automations:write",
    risk: "write",
    inputSchema: {
      type: "object",
      properties: {
        workflow_id: { type: "string", description: "Opcional si se envía graph directamente." },
        version_id: { type: "string", description: "Opcional; si se omite usa la última versión." },
        graph: { type: "object", description: "Opcional si se envía workflow_id." },
        phone: { type: "string", description: "Número simulado." },
        text: { type: "string", description: "Mensaje de entrada simulado." },
        channel: { type: "string", description: "whatsapp | instagram_dm | facebook_messenger | telegram." },
      },
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { WorkflowGraphSchema, validateWorkflowGraphStructure, isTriggerNodeType } = await import("@/lib/automations/schema");
      const { interpolateVariables } = await import("@/lib/automations/registry.server");
      const admin = supabaseAdmin as any;

      let rawGraph: any = args.graph ?? null;
      if (!rawGraph && args.workflow_id) {
        let verQ = admin
          .from("automation_workflow_versions")
          .select("graph")
          .eq("company_id", ctx.companyId)
          .eq("workflow_id", String(args.workflow_id).trim());
        verQ = args.version_id
          ? verQ.eq("id", String(args.version_id).trim())
          : verQ.order("version_number", { ascending: false }).limit(1);
        const { data: ver } = await verQ.maybeSingle();
        rawGraph = ver?.graph ?? null;
      }
      if (!rawGraph) throw new Error("Debes enviar graph o workflow_id con al menos una versión.");

      const parsedGraph = WorkflowGraphSchema.parse(rawGraph);
      const structRes = validateWorkflowGraphStructure(parsedGraph);
      if (!structRes.valid) {
        throw new Error(`Grafo inválido: ${structRes.errors.map((e) => e.message).join("; ")}`);
      }

      const sampleText = String(args.text || "Hola, quiero más información");
      const sampleChannel = String(args.channel || "whatsapp");
      const samplePhone = String(args.phone || "584120000000");

      const simContext: Record<string, any> = {
        trigger: { text: sampleText, senderId: samplePhone, channel: sampleChannel },
        card: { nome: "Lead Simulado", numero: samplePhone, email: "demo@example.com", tags: ["dry-run"], valor: 100 },
        lastReply: { text: sampleText },
        extracted: {},
      };

      const triggers = parsedGraph.nodes.filter((n) => isTriggerNodeType(n.type));
      let currentNode: any = triggers[0] || parsedGraph.nodes[0];
      const steps: Array<{ node_id: string; type: string; port_taken: string | null; preview: string }> = [];

      let guard = 0;
      while (currentNode && guard < 25) {
        guard++;
        const curId = String(currentNode.id);
        const curType = String(currentNode.type);
        const cfg: Record<string, any> = (currentNode.config as Record<string, any>) || {};
        let portTaken: string | null = "next";
        let preview = `Nodo ${curType}`;

        if (isTriggerNodeType(currentNode.type)) {
          preview = `Disparado en ${sampleChannel}: "${sampleText}"`;
        } else if (currentNode.type === "condition.if_else") {
          const val = interpolateVariables(cfg.field || "{{trigger.text}}", simContext);
          const op = cfg.operator || "contains";
          const target = cfg.value || "";
          let matched = true;
          if (op === "contains") matched = String(val).toLowerCase().includes(String(target).toLowerCase());
          else if (op === "not_contains") matched = !String(val).toLowerCase().includes(String(target).toLowerCase());
          else if (op === "equals") matched = String(val).toLowerCase() === String(target).toLowerCase();
          else if (op === "not_equals") matched = String(val).toLowerCase() !== String(target).toLowerCase();
          else if (op === "is_empty") matched = !val;
          else if (op === "is_not_empty") matched = Boolean(val);
          portTaken = matched ? "true" : "false";
          preview = `Condición (${op} "${target}") => ${portTaken}`;
        } else if (currentNode.type === "messaging.send_text") {
          preview = `Enviaría texto: "${interpolateVariables(cfg.text || "", simContext)}"`;
        } else if (currentNode.type === "messaging.send_interactive") {
          const opts = Array.isArray(cfg.options) && cfg.options.length > 0 ? cfg.options : [{ id: "opt_1", label: "Opción 1" }];
          portTaken = opts[0].id;
          preview = `Enviaría menú (${opts.length} opciones)`;
        } else if (currentNode.type === "messaging.collect_input") {
          portTaken = "valid";
          preview = `Capturaría campo: ${cfg.targetField || "custom"}`;
        } else if (currentNode.type === "messaging.wait_for_reply") {
          portTaken = "reply";
          preview = "Esperaría respuesta del contacto";
        } else if (currentNode.type === "meta.send_private_reply") {
          preview = `Enviaría DM privado: "${interpolateVariables(cfg.message || "", simContext)}"`;
        } else if (currentNode.type === "meta.reply_comment") {
          preview = `Respondería comentario: "${cfg.message || ""}"`;
        } else if (currentNode.type === "http.webhook") {
          preview = `HTTP ${cfg.method || "POST"} -> ${cfg.url || "URL"} (no ejecutado en dry-run)`;
        } else if (currentNode.type === "condition.router") {
          const branches = Array.isArray(cfg.branches) ? cfg.branches : [];
          portTaken = branches[0]?.id ? String(branches[0].id) : "fallback";
          preview = `Router (${branches.length} ramas) => ${portTaken}`;
        } else if (currentNode.type === "control.split_ab") {
          const variants = Array.isArray(cfg.variants) ? cfg.variants : [];
          portTaken = variants[0]?.id ? String(variants[0].id) : "variant_a";
          preview = `Split A/B (${variants.length} variantes) => ${portTaken}`;
        } else if (currentNode.type === "ai.classify_and_route") {
          const intents = Array.isArray(cfg.intents) ? cfg.intents : [];
          portTaken = intents[0]?.id ? String(intents[0].id) : "fallback";
          preview = `Clasificación IA (${intents.length} intenciones) => ${portTaken}`;
        } else if (
          currentNode.type === "control.end" ||
          currentNode.type === "messaging.route_to_human" ||
          currentNode.type === "telegram.route_to_human"
        ) {
          portTaken = null;
          preview = `Nodo terminal (${curType})`;
        }

        steps.push({ node_id: curId, type: curType, port_taken: portTaken, preview });
        if (!portTaken) break;

        const nextEdge: any = parsedGraph.edges.find(
          (e: any) => e.source === curId && (e.sourcePort || "next") === portTaken,
        );
        if (!nextEdge) break;
        const nextNode: any = parsedGraph.nodes.find((n: any) => n.id === nextEdge.target);
        if (!nextNode) break;
        currentNode = nextNode;
      }

      return { ok: true, dry_run: true, steps_count: steps.length, steps };
    },
  },
  {
    name: "publish_workflow",
    title: "Publicar versión de workflow",
    description:
      "Revalida la versión objetivo; si no tiene errores actualiza active_version_id y cambia el workflow a status='published'.",
    category: "automations",
    scope: "automations:publish",
    risk: "live_action",
    inputSchema: {
      type: "object",
      properties: {
        workflow_id: { type: "string" },
        version_id: { type: "string", description: "Opcional; si se omite publica la última versión." },
      },
      required: ["workflow_id"],
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const workflowId = String(args.workflow_id || "").trim();
      if (!workflowId) throw new Error("workflow_id es obligatorio.");

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { WorkflowGraphSchema, validateWorkflowGraphStructure } = await import("@/lib/automations/schema");
      const { validateWorkflowNodes } = await import("@/lib/automations/functions");
      const admin = supabaseAdmin as any;

      const { data: wfCheck } = await admin
        .from("automation_workflows")
        .select("id, status, archived_at")
        .eq("company_id", ctx.companyId)
        .eq("id", workflowId)
        .maybeSingle();
      if (!wfCheck) throw new Error("Workflow no encontrado en esta empresa.");
      if (wfCheck.archived_at || wfCheck.status === "archived") {
        throw new Error("No se puede publicar un workflow archivado.");
      }

      let verQ = admin
        .from("automation_workflow_versions")
        .select("id, version_number, graph")
        .eq("company_id", ctx.companyId)
        .eq("workflow_id", workflowId);
      verQ = args.version_id
        ? verQ.eq("id", String(args.version_id).trim())
        : verQ.order("version_number", { ascending: false }).limit(1);

      const { data: ver, error: vErr } = await verQ.maybeSingle();
      if (vErr || !ver) throw new Error("Versión del workflow no encontrada.");

      const parsedGraph = WorkflowGraphSchema.parse(ver.graph);
      const structRes = validateWorkflowGraphStructure(parsedGraph);
      if (!structRes.valid) {
        return { ok: false, error: "Errores de estructura al publicar.", validation_errors: structRes.errors };
      }
      const nodeErrors = validateWorkflowNodes(parsedGraph);
      if (nodeErrors.length > 0) {
        return { ok: false, error: "Errores de nodos al publicar.", validation_errors: nodeErrors };
      }

      const nowIso = new Date().toISOString();
      await admin
        .from("automation_workflow_versions")
        .update({ published_by: ctx.userId, published_at: nowIso })
        .eq("id", ver.id)
        .eq("company_id", ctx.companyId);

      const { data: wf, error: wfErr } = await admin
        .from("automation_workflows")
        .update({
          active_version_id: ver.id,
          status: "published",
          updated_by: ctx.userId,
          updated_at: nowIso,
        })
        .eq("id", workflowId)
        .eq("company_id", ctx.companyId)
        .select("id, name, status, active_version_id, updated_at")
        .single();

      if (wfErr || !wf) throw new Error(`Error al publicar workflow: ${wfErr?.message}`);

      try {
        const { syncWorkflowWebhookEndpoints } = await import("@/lib/automations/webhook-endpoints.server");
        await syncWorkflowWebhookEndpoints(admin, ctx.companyId, workflowId, parsedGraph);
      } catch (whErr: any) {
        console.warn("[mcp publish_workflow] syncWorkflowWebhookEndpoints warning:", whErr?.message);
      }

      try {
        const { syncWorkflowTriggerIndex } = await import("@/lib/automations/events.server");
        await syncWorkflowTriggerIndex(ctx.companyId, workflowId, ver.id, parsedGraph, true);
      } catch (tiErr: any) {
        console.warn("[mcp publish_workflow] syncWorkflowTriggerIndex warning:", tiErr?.message);
      }

      return { ok: true, workflow: wf, published_version_number: ver.version_number };
    },
  },
  {
    name: "set_workflow_status",
    title: "Encender/pausar workflow",
    description: "Cambia el estado de un workflow entre 'published' y 'paused', verificando active_version_id antes de activar.",
    category: "automations",
    scope: "automations:publish",
    risk: "live_action",
    inputSchema: {
      type: "object",
      properties: {
        workflow_id: { type: "string" },
        status: { type: "string", enum: ["published", "paused"] },
      },
      required: ["workflow_id", "status"],
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const workflowId = String(args.workflow_id || "").trim();
      const status = args.status === "published" ? "published" : args.status === "paused" ? "paused" : "";
      if (!workflowId || !status) throw new Error("workflow_id y status ('published' | 'paused') son obligatorios.");

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const admin = supabaseAdmin as any;

      const { data: existing } = await admin
        .from("automation_workflows")
        .select("id, active_version_id, status, archived_at")
        .eq("company_id", ctx.companyId)
        .eq("id", workflowId)
        .maybeSingle();
      if (!existing) throw new Error("Workflow no encontrado en esta empresa.");
      if (existing.archived_at || existing.status === "archived") {
        throw new Error("No se puede cambiar el estado de un workflow archivado.");
      }

      if (status === "published" && !existing.active_version_id) {
        throw new Error("No se puede activar un workflow sin versión publicada. Usa publish_workflow primero.");
      }

      const { data: updated, error } = await admin
        .from("automation_workflows")
        .update({ status, updated_by: ctx.userId, updated_at: new Date().toISOString() })
        .eq("id", workflowId)
        .eq("company_id", ctx.companyId)
        .select("id, name, status, active_version_id, updated_at")
        .single();

      if (error || !updated) throw new Error(`Error al actualizar estado: ${error?.message}`);

      try {
        const { syncWorkflowTriggerIndex } = await import("@/lib/automations/events.server");
        let activeGraph: any = null;
        if (status === "published" && existing.active_version_id) {
          const { data: verRow } = await admin
            .from("automation_workflow_versions")
            .select("graph")
            .eq("id", existing.active_version_id)
            .eq("company_id", ctx.companyId)
            .maybeSingle();
          activeGraph = verRow?.graph || null;
        }
        await syncWorkflowTriggerIndex(
          ctx.companyId,
          workflowId,
          existing.active_version_id || null,
          activeGraph,
          status === "published",
        );
      } catch (tiErr: any) {
        console.warn("[mcp set_workflow_status] syncWorkflowTriggerIndex warning:", tiErr?.message);
      }

      return { ok: true, workflow: updated };
    },
  },
  {
    name: "list_workflow_executions",
    title: "Listar ejecuciones",
    description: "Lista automation_executions de la empresa ordenadas por created_at DESC (máx 50).",
    category: "automations",
    scope: "automations:read",
    risk: "read",
    inputSchema: {
      type: "object",
      properties: {
        workflow_id: { type: "string" },
        status: { type: "string" },
        subject_id: { type: "string" },
        limit: { type: "number", description: "Máximo 50 (default 20)." },
      },
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const limit = Math.max(1, Math.min(50, Math.floor(Number(args.limit ?? 20) || 20)));
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      let q = (supabaseAdmin as any)
        .from("automation_executions")
        .select(
          "id, workflow_id, workflow_version_id, subject_type, subject_id, source_channel, status, current_node_id, error_code, error_summary, started_at, finished_at, created_at",
        )
        .eq("company_id", ctx.companyId)
        .order("created_at", { ascending: false })
        .limit(limit);

      if (typeof args.workflow_id === "string" && args.workflow_id.trim()) q = q.eq("workflow_id", args.workflow_id.trim());
      if (typeof args.status === "string" && args.status.trim()) q = q.eq("status", args.status.trim());
      if (typeof args.subject_id === "string" && args.subject_id.trim()) q = q.eq("subject_id", args.subject_id.trim());

      const { data, error } = await q;
      if (error) throw new Error(`Error al listar ejecuciones: ${error.message}`);
      return { ok: true, count: (data ?? []).length, executions: data ?? [] };
    },
  },
  {
    name: "get_execution_detail",
    title: "Detalle de ejecución y pasos",
    description:
      "Devuelve la ejecución y sus pasos en automation_step_runs ordenados por started_at ASC (con input/output redactados).",
    category: "automations",
    scope: "automations:read",
    risk: "read",
    inputSchema: {
      type: "object",
      properties: {
        execution_id: { type: "string" },
      },
      required: ["execution_id"],
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const executionId = String(args.execution_id || "").trim();
      if (!executionId) throw new Error("execution_id es obligatorio.");

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const admin = supabaseAdmin as any;

      const [{ data: exec, error: eErr }, { data: steps, error: sErr }] = await Promise.all([
        admin
          .from("automation_executions")
          .select(
            "id, workflow_id, workflow_version_id, subject_type, subject_id, source_channel, status, current_node_id, error_code, error_summary, started_at, wake_at, finished_at, created_at",
          )
          .eq("company_id", ctx.companyId)
          .eq("id", executionId)
          .maybeSingle(),
        admin
          .from("automation_step_runs")
          .select(
            "id, node_id, attempt, status, selected_port, error_code, error_summary, duration_ms, input_redacted, output_redacted, started_at, finished_at",
          )
          .eq("company_id", ctx.companyId)
          .eq("execution_id", executionId)
          .order("started_at", { ascending: true })
          .limit(100),
      ]);

      if (eErr) throw new Error(`Error al leer ejecución: ${eErr.message}`);
      if (!exec) throw new Error("Ejecución no encontrada en esta empresa.");
      if (sErr) throw new Error(`Error al leer pasos: ${sErr.message}`);

      const sanitizedSteps = (steps ?? []).map((st: any) => ({
        ...st,
        input_redacted: redactSummaryValue(st.input_redacted),
        output_redacted: redactSummaryValue(st.output_redacted),
      }));

      return { ok: true, execution: exec, steps: sanitizedSteps };
    },
  },
];
