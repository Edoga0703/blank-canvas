// src/lib/automations/functions.ts
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { resolveCompanyIdCached } from "@/lib/company-cache";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  WorkflowGraphSchema,
  validateWorkflowGraphStructure,
  type WorkflowGraph,
} from "./schema";
import { getNodeDefinition } from "./registry.server";

async function assertAutomationEditor(companyId: string, userId: string, fallbackClient?: any) {
  const { assertPermission } = await import("@/lib/permissions.server");
  await assertPermission(fallbackClient, companyId, userId, "automacoes.manage", "Acceso denegado: permisos insuficientes para modificar automatizaciones.");
}

async function assertAutomationWritable(companyId: string, userId: string, fallbackClient?: any) {
  await assertAutomationEditor(companyId, userId, fallbackClient);
  const { assertCompanyCanWrite } = await import("@/lib/billing/access.server");
  await assertCompanyCanWrite(companyId);
}

export const listWorkflowsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    await assertAutomationEditor(companyId, context.userId, context.supabase);
    const { fetchPagedRows } = await import("@/lib/supabase-paging.server");
    const workflows = await fetchPagedRows<any>(
      () =>
        (supabaseAdmin as any)
          .from("automation_workflows")
          .select("id, name, description, status, active_version_id, updated_at, created_at, ui_mode")
          .eq("company_id", companyId)
          .neq("status", "archived")
          .order("updated_at", { ascending: false })
          .order("id", { ascending: true }),
      { maxRows: 5000, pageSize: 1000 },
    );

    return workflows;
  });

export const getWorkflowFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { workflowId: string }) => {
    if (!d?.workflowId) throw new Error("workflowId es requerido");
    return d;
  })
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    await assertAutomationEditor(companyId, context.userId, context.supabase);
    const { data: wf, error } = await (supabaseAdmin as any)
      .from("automation_workflows")
      .select("*")
      .eq("company_id", companyId)
      .eq("id", data.workflowId)
      .maybeSingle();

    if (error || !wf) throw new Error("Flujo de automatización no encontrado");

    // A04: Obter versão ativa e versão de rascunho por separado para evitar falsos "Publicado (vN)"
    let graph: WorkflowGraph | null = null;
    let versionNumber = 1;
    let activeVersionNumber: number | null = null;
    let activeVersion: any = null;

    if (wf.active_version_id) {
      const { data: actVer } = await (supabaseAdmin as any)
        .from("automation_workflow_versions")
        .select("id, graph, version_number, published_at")
        .eq("company_id", companyId)
        .eq("id", wf.active_version_id)
        .maybeSingle();

      if (actVer) {
        activeVersion = actVer;
        activeVersionNumber = actVer.version_number;
      }
    }

    // Carregar o rascunho mais recente (maior version_number)
    const { data: latestVer } = await (supabaseAdmin as any)
      .from("automation_workflow_versions")
      .select("id, graph, version_number, published_at")
      .eq("company_id", companyId)
      .eq("workflow_id", wf.id)
      .order("version_number", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (latestVer) {
      graph = latestVer.graph;
      versionNumber = latestVer.version_number;
    } else if (activeVersion) {
      graph = activeVersion.graph;
      versionNumber = activeVersion.version_number;
    }

    // Calcula se há alterações pendentes de publicação
    const hasUnpublishedChanges =
      !wf.active_version_id ||
      wf.status !== "published" ||
      (latestVer && activeVersion && latestVer.id !== activeVersion.id);

    // Grafo predeterminado se for novo (alinhamento vertical intuitivo)
    if (!graph) {
      graph = {
        schemaVersion: 1,
        nodes: [
          {
            id: "trigger_inbound",
            type: "messaging.inbound_received",
            version: 1,
            position: { x: 250, y: 80 },
            config: {
              connectionMode: "any",
              instanceIds: [],
              channels: ["whatsapp", "instagram_dm", "facebook_messenger", "telegram"],
              keywords: [],
              conversationType: "direct",
            },
          },
          {
            id: "send_welcome",
            type: "messaging.send_text",
            version: 1,
            position: { x: 250, y: 260 },
            config: {
              text: "¡Hola! Gracias por comunicarte con nosotros. ¿En qué podemos ayudarte hoy?",
              connectionPolicy: "same_as_trigger",
            },
          },
        ],
        edges: [
          {
            id: "edge_trigger_welcome",
            source: "trigger_inbound",
            sourcePort: "next",
            target: "send_welcome",
            targetPort: "input",
          },
        ],
        settings: {
          reentry: "deny_while_active",
          maxRuntimeSeconds: 86400 * 7,
          maxSteps: 100,
          ui_mode: "canvas",
          stopOnContactReply: false,
          stopOnStageIds: [],
          timezone: "America/Sao_Paulo",
          cooldownMinutes: 0,
        },
      };
    }

    return {
      workflow: wf,
      graph: graph as any,
      activeVersion,
      draftVersion: latestVer,
      hasUnpublishedChanges,
      versionNumber,
      activeVersionNumber,
    };
  });

export function validateWorkflowNodes(parsedGraph: WorkflowGraph): string[] {
  const nodeValidationErrors: string[] = [];

  for (const node of parsedGraph.nodes) {
    const def = getNodeDefinition(node.type, node.version);
    if (!def) {
      nodeValidationErrors.push(`El nodo "${node.id}" tiene un tipo no registrado: "${node.type}".`);
      continue;
    }

    // 1. Validar dinámicamente la configuración del nodo contra su Zod schema registrado
    const configRes = def.configSchema.safeParse(node.config || {});
    if (!configRes.success) {
      const issues = configRes.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join(", ");
      nodeValidationErrors.push(`Configuración inválida en nodo "${node.id}" (${def.name}): ${issues}`);
    }

    // 2. Resolver y validar puertos de salida de forma estática o dinámica
    const parsedCfg = configRes.success ? configRes.data : (node.config || {});
    const validPorts = def.resolveOutputPorts
      ? def.resolveOutputPorts(parsedCfg)
      : [...def.outputPorts];

    const outgoingEdges = parsedGraph.edges.filter((e) => e.source === node.id);
    for (const edge of outgoingEdges) {
      const port = edge.sourcePort || "next";
      if (!validPorts.includes(port)) {
        nodeValidationErrors.push(
          `El puerto de salida "${port}" usado en el enlace "${edge.id}" no existe en el nodo "${node.id}". Puertos válidos: [${validPorts.join(", ")}].`
        );
      }
    }

    // 3. Validar puertos requeridos en nodos de bifurcación y captura (ramas false/timeout opcionales)
    const nodeLabel = (node as any).name || def.name || node.id;
    if (node.type === "condition.if_else") {
      if (!outgoingEdges.some((e) => e.sourcePort === "true" || e.sourcePort === "false")) {
        nodeValidationErrors.push(`El nodo "${nodeLabel}" requiere conectar al menos una salida ("true" o "false").`);
      }
    } else if (node.type === "messaging.wait_for_reply") {
      if (!outgoingEdges.some((e) => e.sourcePort === "reply")) {
        nodeValidationErrors.push(`El nodo "${nodeLabel}" requiere conectar la salida "reply".`);
      }
    } else if (node.type === "messaging.send_interactive") {
      const options = Array.isArray((parsedCfg as any).options) ? (parsedCfg as any).options : [];
      const hasConnectedOption = options.some((opt: any) =>
        outgoingEdges.some((e) => e.sourcePort === String(opt.id))
      );
      if (options.length > 0 && !hasConnectedOption) {
        nodeValidationErrors.push(
          `El nodo "${node.id}" (${def.name}) requiere que al menos 1 opción tenga salida conectada.`
        );
      }
    } else if (node.type === "messaging.collect_input") {
      if (!outgoingEdges.some((e) => e.sourcePort === "valid" || e.sourcePort === "next")) {
        nodeValidationErrors.push(
          `El nodo "${node.id}" (${def.name}) requiere conectar la salida "valid".`
        );
      }
    } else if (node.type === "condition.router") {
      const branches = Array.isArray((parsedCfg as any).branches) ? (parsedCfg as any).branches : [];
      const hasConnectedBranch = branches.some((b: any) =>
        outgoingEdges.some((e) => e.sourcePort === String(b.id))
      );
      if (branches.length > 0 && !hasConnectedBranch) {
        nodeValidationErrors.push(
          `El nodo "${node.id}" (${def.name}) requiere al menos 1 rama conectada.`
        );
      }
    } else if (node.type === "control.business_hours") {
      const mode = (parsedCfg as any).mode || "branch";
      if (mode === "branch") {
        const hasOpenOrClosed = outgoingEdges.some((e) => e.sourcePort === "open" || e.sourcePort === "closed");
        if (!hasOpenOrClosed) {
          nodeValidationErrors.push(
            `El nodo "${node.id}" (${def.name}) en modo ramificación requiere al menos una salida ("open" o "closed") conectada.`
          );
        }
      }
    } else if (node.type === "control.split_ab") {
      const variants = Array.isArray((parsedCfg as any).variants) ? (parsedCfg as any).variants : [];
      if (variants.length < 2) {
        nodeValidationErrors.push(`El nodo "${node.id}" (${def.name}) requiere al menos 2 variantes.`);
      } else {
        const totalWeight = variants.reduce((sum: number, v: any) => sum + (Number(v.weight) || 0), 0);
        if (totalWeight !== 100) {
          nodeValidationErrors.push(`El nodo "${node.id}" (${def.name}) requiere que la suma de pesos de las variantes sea exactamente 100% (actual: ${totalWeight}%).`);
        }
      }
    } else if ((node.type as string) === "ai.classify_and_route") {
      const intents = Array.isArray((parsedCfg as any).intents) ? (parsedCfg as any).intents : [];
      const hasConnectedIntent = intents.some((i: any) =>
        outgoingEdges.some((e) => (e.sourcePort as string) === String(i.id))
      );
      if (intents.length > 0 && !hasConnectedIntent) {
        nodeValidationErrors.push(
          `El nodo "${node.id}" (${def.name}) requiere al menos 1 intención conectada.`
        );
      }
    }

    const cfg = (node.config || {}) as Record<string, any>;

    // 4. Validaciones de negocio específicas adicionales
    const messagingTypes = new Set([
      "messaging.send_text",
      "messaging.send_media",
      "messaging.send_interactive",
      "messaging.collect_input",
      "messaging.send_template",
    ]);
    if (messagingTypes.has(node.type) && cfg.connectionPolicy === "specific" && !cfg.specificInstanceId) {
      nodeValidationErrors.push(`El nodo "${node.id}" (${def.name}) requiere una conexión específica seleccionada.`);
    }
  }

  return nodeValidationErrors;
}

export const createWorkflowFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: {
    name: string;
    description?: string;
    initialGraph?: any;
    ui_mode?: "quick_rule" | "canvas";
    publishImmediately?: boolean;
  }) => {
    if (!(typeof d?.name === "string" ? d?.name : "").trim()) throw new Error("El nombre del flujo es obligatorio");
    return d;
  })
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    await assertAutomationWritable(companyId, context.userId, context.supabase);

    const uiMode = data.ui_mode || "canvas";
    const graphToUse: WorkflowGraph = data.initialGraph
      ? WorkflowGraphSchema.parse({
          ...data.initialGraph,
          settings: {
            reentry: "deny_while_active",
            maxRuntimeSeconds: 86400,
            maxSteps: 100,
            stopOnContactReply: true,
            ...(data.initialGraph.settings || {}),
            ui_mode: uiMode,
          },
        })
      : {
          schemaVersion: 1,
          nodes: [
            {
              id: "trigger_inbound",
              type: "messaging.inbound_received",
              version: 1,
              position: { x: 250, y: 80 },
              config: {
                connectionMode: "any",
                instanceIds: [],
                channels: ["whatsapp", "instagram_dm", "facebook_messenger", "telegram"],
                keywords: [],
                conversationType: "direct",
              },
            },
            {
              id: "send_welcome",
              type: "messaging.send_text",
              version: 1,
              position: { x: 250, y: 260 },
              config: {
                text: "¡Hola! Gracias por comunicarte con nosotros. ¿En qué podemos ayudarte hoy?",
                connectionPolicy: "same_as_trigger",
              },
            },
          ],
          edges: [
            {
              id: "edge_trigger_welcome",
              source: "trigger_inbound",
              sourcePort: "next",
              target: "send_welcome",
              targetPort: "input",
            },
          ],
          settings: {
            reentry: "deny_while_active",
            maxRuntimeSeconds: 86400 * 7,
            maxSteps: 100,
            ui_mode: uiMode,
            stopOnContactReply: true,
            stopOnStageIds: [],
            timezone: "America/Sao_Paulo",
            cooldownMinutes: 0,
          },
        };

    if (data.publishImmediately) {
      const validation = validateWorkflowGraphStructure(graphToUse);
      if (!validation.valid) {
        throw new Error(`Validación de estructura fallida: ${validation.errors.map((e) => e.message).join(" | ")}`);
      }
      const nodeErrors = validateWorkflowNodes(graphToUse);
      if (nodeErrors.length > 0) {
        throw new Error("Não é possível publicar: " + nodeErrors.join("; "));
      }
    }

    const { data: wf, error } = await (supabaseAdmin as any)
      .from("automation_workflows")
      .insert({
        company_id: companyId,
        name: data.name.trim(),
        description: (typeof data.description === "string" ? data.description : "").trim() || null,
        status: data.publishImmediately ? "published" : "draft",
        ui_mode: uiMode,
        created_by: context.userId,
        updated_by: context.userId,
      })
      .select("id")
      .single();

    if (error || !wf) throw new Error(error?.message || "Error al crear flujo");

    // Guardar versión 1
    const { data: ver, error: verErr } = await (supabaseAdmin as any)
      .from("automation_workflow_versions")
      .insert({
        company_id: companyId,
        workflow_id: wf.id,
        version_number: 1,
        graph: graphToUse,
        schema_version: 1,
        published_by: data.publishImmediately ? context.userId : null,
        published_at: data.publishImmediately ? new Date().toISOString() : null,
        created_by: context.userId,
      })
      .select("id")
      .single();

    if (verErr || !ver) {
      throw new Error(`Error al crear versión inicial del flujo: ${verErr?.message}`);
    }

    if (data.publishImmediately) {
      await (supabaseAdmin as any)
        .from("automation_workflows")
        .update({ active_version_id: ver.id })
        .eq("id", wf.id);

      try {
        const { syncWorkflowWebhookEndpoints } = await import("./webhook-endpoints.server");
        await syncWorkflowWebhookEndpoints(supabaseAdmin, companyId, wf.id, graphToUse);
      } catch (err) {
        console.error("Error sincronizando webhook endpoints:", err);
      }

      try {
        const { syncWorkflowTriggerIndex } = await import("./events.server");
        await syncWorkflowTriggerIndex(companyId, wf.id, ver.id, graphToUse, true);
      } catch (err) {
        console.error("Error sincronizando trigger index al crear publicado:", err);
      }
    }

    return { id: wf.id };
  });

export const renameWorkflowFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { workflowId: string; name: string }) => {
    const clean = String(d?.name || "").trim();
    if (!d?.workflowId || !clean) throw new Error("El nombre del flujo es obligatorio.");
    if (clean.length > 120) throw new Error("El nombre no puede superar 120 caracteres.");
    return { workflowId: d.workflowId, name: clean };
  })
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    await assertAutomationWritable(companyId, context.userId, context.supabase);

    const nowIso = new Date().toISOString();
    const { data: updated, error } = await (supabaseAdmin as any)
      .from("automation_workflows")
      .update({ name: data.name, updated_by: context.userId, updated_at: nowIso })
      .eq("id", data.workflowId)
      .eq("company_id", companyId)
      .is("archived_at", null)
      .neq("status", "archived")
      .select("id, name, updated_at")
      .single();

    if (error || !updated) {
      throw new Error(`Error al renombrar flujo: ${error?.message || "no encontrado"}`);
    }
    return { ok: true, id: updated.id, name: updated.name, updatedAt: updated.updated_at };
  });

export const saveWorkflowDraftFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { workflowId: string; graph: any; name?: string; description?: string; switchUiModeToCanvas?: boolean; ui_mode?: "quick_rule" | "canvas"; expectedUpdatedAt?: string | null }) => {
    if (!d?.workflowId || !d?.graph) throw new Error("Datos incompletos");
    return d;
  })
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    await assertAutomationWritable(companyId, context.userId, context.supabase);
    const parsedGraph = WorkflowGraphSchema.parse(data.graph);

    // Verificar que el flujo pertenezca a la empresa
    const { data: wfCheck, error: checkErr } = await (supabaseAdmin as any)
      .from("automation_workflows")
      .select("id, ui_mode, updated_at, status, archived_at")
      .eq("id", data.workflowId)
      .eq("company_id", companyId)
      .maybeSingle();

    if (checkErr || !wfCheck) {
      throw new Error("El flujo no existe o no pertenece a esta empresa.");
    }

    if (wfCheck.archived_at || wfCheck.status === "archived") {
      throw new Error("No se puede guardar un borrador en un flujo archivado.");
    }

    if (
      data.expectedUpdatedAt &&
      wfCheck.updated_at &&
      new Date(wfCheck.updated_at).getTime() !== new Date(data.expectedUpdatedAt).getTime()
    ) {
      throw new Error(
        "CONFLICT_STALE_WORKFLOW: Este flujo fue modificado en otra pestaña o por otro usuario. Recarga el editor antes de guardar para no sobrescribir cambios."
      );
    }

    // El cambio a 'canvas' ocurre exclusivamente si se edita/guarda desde automacoes.$workflowId.tsx (switchUiModeToCanvas: true o graph.settings.ui_mode === 'canvas').
    // Si se guarda o actualiza desde QuickRulesModal, preserva estrictamente 'quick_rule'.
    const targetUiMode =
      data.switchUiModeToCanvas
        ? "canvas"
        : (data.ui_mode || (parsedGraph.settings?.ui_mode === "quick_rule" ? "quick_rule" : (wfCheck.ui_mode || "canvas")));
    parsedGraph.settings.ui_mode = targetUiMode;

    // Obtener última versión existente con reintento ante colisión de versión
    let savedVer: any = null;
    let nextVer = 1;

    for (let attempt = 0; attempt < 3; attempt++) {
      const { data: latestVer } = await (supabaseAdmin as any)
        .from("automation_workflow_versions")
        .select("version_number")
        .eq("company_id", companyId)
        .eq("workflow_id", data.workflowId)
        .order("version_number", { ascending: false })
        .limit(1)
        .maybeSingle();

      nextVer = (latestVer?.version_number || 0) + 1;

      const { data: inserted, error: insErr } = await (supabaseAdmin as any)
        .from("automation_workflow_versions")
        .insert({
          company_id: companyId,
          workflow_id: data.workflowId,
          version_number: nextVer,
          graph: parsedGraph,
          schema_version: 1,
          created_by: context.userId,
        })
        .select("id, version_number")
        .single();

      if (!insErr && inserted) {
        savedVer = inserted;
        break;
      }
    }

    if (!savedVer) {
      throw new Error("No se pudo guardar la versión de borrador tras reintentos.");
    }

    const updatedAtIso = new Date().toISOString();
    const updates: any = {
      updated_at: updatedAtIso,
      updated_by: context.userId,
      ui_mode: targetUiMode,
    };
    if ((typeof data.name === "string" ? data.name : "").trim()) updates.name = (typeof data.name === "string" ? data.name : "").trim();
    if (data.description !== undefined) updates.description = (typeof data.description === "string" ? data.description : "").trim() || null;

    const { error: upErr } = await (supabaseAdmin as any)
      .from("automation_workflows")
      .update(updates)
      .eq("id", data.workflowId)
      .eq("company_id", companyId);

    if (upErr) {
      throw new Error(`Error al actualizar el flujo: ${upErr.message}`);
    }

    return {
      ok: true,
      versionNumber: savedVer.version_number,
      versionId: savedVer.id,
      hasUnpublishedChanges: true,
      ui_mode: targetUiMode,
      updatedAt: updatedAtIso,
    };
  });

export const publishWorkflowFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { workflowId: string; graph: any; name?: string; expectedUpdatedAt?: string | null }) => {
    if (!d?.workflowId || !d?.graph) throw new Error("Datos incompletos");
    return d;
  })
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    await assertAutomationWritable(companyId, context.userId, context.supabase);
    const parsedGraph = WorkflowGraphSchema.parse(data.graph);

    // 1. Validar que el flujo pertenece a la empresa
    const { data: wfCheck, error: checkErr } = await (supabaseAdmin as any)
      .from("automation_workflows")
      .select("id, updated_at, status, archived_at")
      .eq("id", data.workflowId)
      .eq("company_id", companyId)
      .maybeSingle();

    if (checkErr || !wfCheck) {
      throw new Error("El flujo no existe o no pertenece a esta empresa.");
    }

    if (wfCheck.archived_at || wfCheck.status === "archived") {
      throw new Error("No se puede publicar un flujo archivado.");
    }

    // F1: mismo control de conflicto que guardar borrador; sin esto una
    // pestaña vieja publicaba y activaba sobre cambios nuevos sin aviso.
    // expectedUpdatedAt es opcional por compatibilidad con llamadores que
    // aún no lo envían (esos quedan sin protección, como hasta hoy).
    if (
      data.expectedUpdatedAt &&
      wfCheck.updated_at &&
      new Date(wfCheck.updated_at).getTime() !== new Date(data.expectedUpdatedAt).getTime()
    ) {
      throw new Error(
        "CONFLICT_STALE_WORKFLOW: Este flujo fue modificado en otra pestaña o por otro usuario. Recarga el editor antes de publicar para no sobrescribir cambios."
      );
    }

    // 2. Validación exhaustiva de estructura de grafo
    const validation = validateWorkflowGraphStructure(parsedGraph);
    if (!validation.valid) {
      throw new Error(`Validación de estructura fallida: ${validation.errors.map((e) => e.message).join(" | ")}`);
    }

    // 2b. Validación exhaustiva de cada nodo contra su schema y reglas de negocio
    const nodeValidationErrors = validateWorkflowNodes(parsedGraph);
    if (nodeValidationErrors.length > 0) {
      throw new Error("Não é possível publicar: " + nodeValidationErrors.join("; "));
    }

    // 3. Crear versión inmutable
    let publishedVer: any = null;
    let newVersionNumber = 1;

    for (let attempt = 0; attempt < 3; attempt++) {
      const { data: latestVer } = await (supabaseAdmin as any)
        .from("automation_workflow_versions")
        .select("version_number")
        .eq("company_id", companyId)
        .eq("workflow_id", data.workflowId)
        .order("version_number", { ascending: false })
        .limit(1)
        .maybeSingle();

      newVersionNumber = (latestVer?.version_number || 0) + 1;

      const { data: inserted, error: verErr } = await (supabaseAdmin as any)
        .from("automation_workflow_versions")
        .insert({
          company_id: companyId,
          workflow_id: data.workflowId,
          version_number: newVersionNumber,
          graph: parsedGraph,
          schema_version: 1,
          published_by: context.userId,
          published_at: new Date().toISOString(),
          created_by: context.userId,
        })
        .select("id, version_number")
        .single();

      if (!verErr && inserted) {
        publishedVer = inserted;
        break;
      }
    }

    if (!publishedVer) {
      throw new Error("No se pudo crear la versión inmutable de publicación.");
    }

    // 4. Activar versión en el flujo comprobando resultado de la escritura
    const targetUiMode = parsedGraph.settings.ui_mode || "canvas";
    const publishedUpdatedAt = new Date().toISOString();
    const updates: any = {
      status: "published",
      active_version_id: publishedVer.id,
      ui_mode: targetUiMode,
      updated_at: publishedUpdatedAt,
      updated_by: context.userId,
    };
    if ((typeof data.name === "string" ? data.name : "").trim()) {
      updates.name = (typeof data.name === "string" ? data.name : "").trim();
    }
    const { error: pubErr } = await (supabaseAdmin as any)
      .from("automation_workflows")
      .update(updates)
      .eq("id", data.workflowId)
      .eq("company_id", companyId);

    if (pubErr) {
      throw new Error(`Error al activar la versión publicada: ${pubErr.message}`);
    }

    try {
      const { syncWorkflowWebhookEndpoints } = await import("./webhook-endpoints.server");
      await syncWorkflowWebhookEndpoints(supabaseAdmin, companyId, data.workflowId, parsedGraph);
    } catch (err) {
      console.error("Error sincronizando webhook endpoints al publicar:", err);
    }

    try {
      const { syncWorkflowTriggerIndex } = await import("./events.server");
      await syncWorkflowTriggerIndex(
        companyId,
        data.workflowId,
        publishedVer.id,
        parsedGraph,
        true
      );
    } catch (err) {
      console.error("Error sincronizando trigger index al publicar:", err);
    }

    return {
      ok: true,
      versionNumber: publishedVer.version_number,
      versionId: publishedVer.id,
      hasUnpublishedChanges: false,
      updatedAt: publishedUpdatedAt,
    };
  });

export const getWorkflowWebhookEndpointsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { workflowId: string }) => {
    if (!d?.workflowId) throw new Error("workflowId es requerido");
    return d;
  })
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    await assertAutomationEditor(companyId, context.userId, context.supabase);
    const { data: endpoints, error } = await (supabaseAdmin as any)
      .from("automation_webhook_endpoints")
      .select("id, node_id, token, active, last_called_at, created_at, updated_at")
      .eq("company_id", companyId)
      .eq("workflow_id", data.workflowId);

    if (error) throw new Error(error.message);
    return (endpoints || []) as any[];
  });

export const toggleWorkflowStatusFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { workflowId: string; status: "published" | "paused" | "draft" }) => d)
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    await assertAutomationWritable(companyId, context.userId, context.supabase);

    const { data: wf, error: wfErr } = await (supabaseAdmin as any)
      .from("automation_workflows")
      .select("id, active_version_id, status, archived_at")
      .eq("id", data.workflowId)
      .eq("company_id", companyId)
      .maybeSingle();

    if (wfErr || !wf) throw new Error("Flujo no encontrado o no pertenece a esta empresa.");

    if (wf.archived_at || wf.status === "archived") {
      throw new Error("No se puede cambiar el estado de un flujo archivado.");
    }

    if (data.status === "published" && !wf.active_version_id) {
      throw new Error("No se puede activar un flujo sin una versión publicada. Abre el canvas y haz clic en 'Publicar'.");
    }

    const { error: upErr } = await (supabaseAdmin as any)
      .from("automation_workflows")
      .update({ status: data.status, updated_at: new Date().toISOString(), updated_by: context.userId })
      .eq("id", data.workflowId)
      .eq("company_id", companyId);

    if (upErr) throw new Error(`Error actualizando estado del flujo: ${upErr.message}`);

    try {
      const { syncWorkflowTriggerIndex } = await import("./events.server");
      let activeGraph: WorkflowGraph | null = null;
      if (data.status === "published" && wf.active_version_id) {
        const { data: verRow } = await (supabaseAdmin as any)
          .from("automation_workflow_versions")
          .select("graph")
          .eq("id", wf.active_version_id)
          .eq("company_id", companyId)
          .maybeSingle();
        activeGraph = (verRow?.graph as WorkflowGraph) || null;
      }
      await syncWorkflowTriggerIndex(
        companyId,
        data.workflowId,
        wf.active_version_id || null,
        activeGraph,
        data.status === "published"
      );
      await (supabaseAdmin as any)
        .from("automation_webhook_endpoints")
        .update({ active: data.status === "published", updated_at: new Date().toISOString() })
        .eq("company_id", companyId)
        .eq("workflow_id", data.workflowId);

      if (data.status !== "published") {
        const { cancelActiveExecutionsForWorkflow } = await import("./conversation-control.server");
        await cancelActiveExecutionsForWorkflow({
          companyId,
          workflowId: data.workflowId,
          reasonCode: "WORKFLOW_PAUSED",
          reasonSummary: "Flujo pausado por el usuario.",
        });
      }
    } catch (err) {
      console.error("Error sincronizando trigger index al cambiar estado:", err);
    }

    return { ok: true, status: data.status };
  });

export const deleteWorkflowFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { workflowId: string }) => d)
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    await assertAutomationWritable(companyId, context.userId, context.supabase);

    const { error: delErr } = await (supabaseAdmin as any)
      .from("automation_workflows")
      .update({ status: "archived", archived_at: new Date().toISOString(), updated_by: context.userId })
      .eq("id", data.workflowId)
      .eq("company_id", companyId);

    if (delErr) throw new Error(`Error archivando flujo: ${delErr.message}`);

    try {
      const { syncWorkflowTriggerIndex } = await import("./events.server");
      await syncWorkflowTriggerIndex(companyId, data.workflowId, null, null, false);
      await (supabaseAdmin as any)
        .from("automation_webhook_endpoints")
        .update({ active: false, updated_at: new Date().toISOString() })
        .eq("company_id", companyId)
        .eq("workflow_id", data.workflowId);

      const { cancelActiveExecutionsForWorkflow } = await import("./conversation-control.server");
      await cancelActiveExecutionsForWorkflow({
        companyId,
        workflowId: data.workflowId,
        reasonCode: "WORKFLOW_ARCHIVED",
        reasonSummary: "Flujo eliminado/archivado por el usuario.",
      });
    } catch (err) {
      console.error("Error limpiando trigger index al archivar flujo:", err);
    }

    return { ok: true };
  });

export const listExecutionsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d?: { workflowId?: string; limit?: number }) => d || {})
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    await assertAutomationEditor(companyId, context.userId, context.supabase);
    let query = (supabaseAdmin as any)
      .from("automation_executions")
      .select("id, workflow_id, status, source_channel, external_conversation_id, error_code, error_summary, started_at, finished_at, created_at")
      .eq("company_id", companyId)
      .order("created_at", { ascending: false })
      .limit(Math.min(data?.limit || 50, 100));

    if (data?.workflowId) {
      query = query.eq("workflow_id", data.workflowId);
    }

    const { data: list } = await query;
    return (list || []) as any[];
  });

export const getExecutionDetailFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { executionId: string }) => d)
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    await assertAutomationEditor(companyId, context.userId, context.supabase);

    const { data: exec } = await (supabaseAdmin as any)
      .from("automation_executions")
      .select("*")
      .eq("id", data.executionId)
      .eq("company_id", companyId)
      .maybeSingle();

    if (!exec) throw new Error("Ejecución no encontrada");

    const { data: stepRuns } = await (supabaseAdmin as any)
      .from("automation_step_runs")
      .select("*")
      .eq("execution_id", data.executionId)
      .eq("company_id", companyId)
      .order("started_at", { ascending: true });

    return {
      execution: exec,
      exec: exec, // P1.8: Compatibilidade total de contrato em ambas as propriedades
      steps: stepRuns || [],
    };
  });

export const getAvailableChannelsAndConnectionsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    await assertAutomationEditor(companyId, context.userId, context.supabase);

    const [
      { data: instances },
      { data: stages },
      { data: pipelines },
      { data: owners },
      { data: departments },
      { data: products },
      { data: quickReplies },
    ] = await Promise.all([
      (supabaseAdmin as any)
        .from("whatsapp_instances")
        .select("id, instance_name, display_name, provider, status")
        .eq("company_id", companyId)
        .order("created_at", { ascending: false }),
      (supabaseAdmin as any)
        .from("crm_stage")
        .select("id, nome, cor, pipeline_id")
        .eq("company_id", companyId)
        .order("ordem", { ascending: true }),
      (supabaseAdmin as any)
        .from("crm_pipeline")
        .select("id, nome")
        .eq("company_id", companyId)
        .order("ordem", { ascending: true }),
      (supabaseAdmin as any)
        .from("company_user")
        .select("user_id, role")
        .eq("company_id", companyId)
        .eq("ativo", true),
      (supabaseAdmin as any)
        .from("department")
        .select("id, nome, cor")
        .eq("company_id", companyId)
        .eq("ativo", true)
        .order("nome", { ascending: true }),
      (supabaseAdmin as any)
        .from("produto")
        .select("id, nome, preco, foto_url, categoria")
        .eq("company_id", companyId)
        .eq("ativo", true)
        .order("ordem", { ascending: true })
        .limit(200),
      (supabaseAdmin as any)
        .from("quick_reply")
        .select("id, titulo, atalho, texto, tipo, media_url")
        .eq("company_id", companyId)
        .order("ordem", { ascending: true })
        .limit(200),
    ]);

    const ownerIds = (owners || []).map((o: any) => o.user_id).filter(Boolean);
    const profileMap = new Map<string, { nome?: string | null; nome_completo?: string | null; email?: string | null }>();
    if (ownerIds.length > 0) {
      const { data: profiles } = await (supabaseAdmin as any)
        .from("profiles")
        .select("user_id, nome, nome_completo, email")
        .in("user_id", ownerIds);
      for (const p of profiles || []) {
        if (p.user_id) profileMap.set(p.user_id, p);
      }
    }

    return {
      instances: (instances || []) as any[],
      stages: (stages || []) as any[],
      pipelines: (pipelines || []) as any[],
      departments: (departments || []).map((d: any) => ({
        id: d.id,
        nome: d.nome,
        cor: d.cor || null,
      })),
      products: (products || []).map((p: any) => ({
        id: p.id,
        nome: p.nome,
        preco: p.preco ?? null,
        foto_url: p.foto_url || null,
        categoria: p.categoria || null,
      })),
      quickReplies: (quickReplies || []).map((q: any) => ({
        id: q.id,
        titulo: q.titulo || q.atalho || "Respuesta",
        atalho: q.atalho || null,
        texto: q.texto || "",
        tipo: q.tipo || "text",
        media_url: q.media_url || null,
      })),
      owners: (owners || []).map((o: any) => {
        const profile = profileMap.get(o.user_id);
        return {
          id: o.user_id,
          name: profile?.nome_completo || profile?.nome || profile?.email || `Usuario (${o.role})`,
        };
      }),
    };
  });

export const duplicateWorkflowFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { workflowId: string }) => {
    if (!d?.workflowId) throw new Error("workflowId es requerido");
    return d;
  })
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    await assertAutomationWritable(companyId, context.userId, context.supabase);

    const { data: srcWf, error: srcErr } = await (supabaseAdmin as any)
      .from("automation_workflows")
      .select("*")
      .eq("id", data.workflowId)
      .eq("company_id", companyId)
      .maybeSingle();

    if (srcErr || !srcWf) {
      throw new Error("Flujo no encontrado o no pertenece a esta empresa.");
    }

    let clonedGraph: any = null;
    if (srcWf.active_version_id) {
      const { data: actVer } = await (supabaseAdmin as any)
        .from("automation_workflow_versions")
        .select("graph")
        .eq("id", srcWf.active_version_id)
        .eq("company_id", companyId)
        .maybeSingle();
      if (actVer?.graph) clonedGraph = actVer.graph;
    }

    if (!clonedGraph) {
      const { data: latestVer } = await (supabaseAdmin as any)
        .from("automation_workflow_versions")
        .select("graph")
        .eq("workflow_id", srcWf.id)
        .eq("company_id", companyId)
        .order("version_number", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (latestVer?.graph) clonedGraph = latestVer.graph;
    }

    if (!clonedGraph) {
      throw new Error("El flujo origen no contiene versiones válidas para clonar.");
    }

    const newName = `${srcWf.name} (Cópia)`;
    const targetUiMode = srcWf.ui_mode || "canvas";

    const { data: newWf, error: newErr } = await (supabaseAdmin as any)
      .from("automation_workflows")
      .insert({
        company_id: companyId,
        name: newName,
        description: srcWf.description || null,
        status: "draft",
        active_version_id: null,
        ui_mode: targetUiMode,
        created_by: context.userId,
        updated_by: context.userId,
      })
      .select("id")
      .single();

    if (newErr || !newWf) {
      throw new Error(`Error al clonar flujo: ${newErr?.message}`);
    }

    const { error: verErr } = await (supabaseAdmin as any)
      .from("automation_workflow_versions")
      .insert({
        company_id: companyId,
        workflow_id: newWf.id,
        version_number: 1,
        graph: clonedGraph,
        schema_version: 1,
        created_by: context.userId,
      });

    if (verErr) {
      throw new Error(`Error al crear versión clonada: ${verErr.message}`);
    }

    return { success: true, workflowId: newWf.id };
  });

export const listMetaPostsForInstanceFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { instanceId: string; limit?: number }) => data)
  .handler(async ({ data, context }) => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    if (!companyId) throw new Error("Empresa não identificada.");
    await assertAutomationEditor(companyId, context.userId, context.supabase);

    const { data: inst, error: instErr } = await (supabaseAdmin as any)
      .from("whatsapp_instances")
      .select("id, instance_token, phone_number_id, provider, company_id")
      .eq("company_id", companyId)
      .eq("id", data.instanceId)
      .maybeSingle();

    if (instErr || !inst?.instance_token) {
      throw new Error("Instância Meta não encontrada ou sem token de acesso.");
    }
    const pageOrIgId = inst.phone_number_id || inst.id;
    if (!pageOrIgId) {
      throw new Error("Instância Meta sem ID de página ou conta do Instagram vinculada.");
    }

    const { metaListPagePosts } = await import("@/lib/meta.server");
    const isInstagram = String(inst.provider || "").toLowerCase().includes("instagram");
    const rawPosts = await metaListPagePosts(inst.instance_token, pageOrIgId, {
      limit: Math.min(data.limit || 20, 30),
      instagram: isInstagram,
    }).catch((err) => {
      console.warn("[listMetaPostsForInstanceFn] Erro ao listar posts da Meta:", err?.message || err);
      return [];
    });

    const items = Array.isArray(rawPosts) ? rawPosts : (rawPosts as any)?.data || [];
    return {
      posts: items.map((p: any) => ({
        id: String(p.id || ""),
        caption: String(p.caption || p.message || "").trim(),
        thumbnailUrl: p.thumbnail_url || p.media_url || null,
        permalink: p.permalink || null,
        timestamp: p.timestamp || p.created_time || null,
        mediaType: String(p.media_type || "IMAGE"),
      })),
    };
  });

const ALLOWED_AUTOMATION_MEDIA_MIMES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
  "video/mp4",
  "video/quicktime",
  "video/webm",
  "video/3gpp",
  "audio/mpeg",
  "audio/mp3",
  "audio/ogg",
  "audio/opus",
  "audio/webm",
  "audio/wav",
  "audio/x-wav",
  "audio/mp4",
  "audio/x-m4a",
  "audio/aac",
  "audio/amr",
  "application/pdf",
  "text/plain",
  "text/csv",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
]);
const MAX_AUTOMATION_MEDIA_BYTES = 15 * 1024 * 1024;

export const uploadAutomationMediaFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { fileName: string; mimeType: string; base64: string }) => ({
    fileName: typeof data?.fileName === "string" ? data.fileName.trim().slice(0, 200) : "upload.bin",
    mimeType:
      typeof data?.mimeType === "string"
        ? data.mimeType.split(";")[0].trim().toLowerCase().slice(0, 100)
        : "",
    base64: typeof data?.base64 === "string" ? data.base64 : "",
  }))
  .handler(async ({ data, context }) => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    if (!companyId) throw new Error("Empresa não identificada.");
    await assertAutomationWritable(companyId, context.userId, context.supabase);

    if (!data.base64) throw new Error("Nenhum arquivo enviado.");
    if (!ALLOWED_AUTOMATION_MEDIA_MIMES.has(data.mimeType)) {
      throw new Error("Tipo de arquivo não suportado para automações.");
    }
    const cleanBase64 = data.base64.replace(/^data:[^;]+;base64,/i, "").trim();
    const maxBase64Chars = Math.ceil((MAX_AUTOMATION_MEDIA_BYTES * 4) / 3) + 128;
    if (cleanBase64.length > maxBase64Chars) {
      throw new Error("O arquivo excede o limite máximo permitido de 15 MB.");
    }
    const buffer = Buffer.from(cleanBase64, "base64");
    if (!buffer.byteLength) throw new Error("Arquivo vazio ou base64 inválido.");
    if (buffer.byteLength > MAX_AUTOMATION_MEDIA_BYTES) {
      throw new Error("O arquivo excede o limite máximo permitido de 15 MB.");
    }

    const { storeMediaObject, resolveR2DownloadUrlAsync } = await import("@/lib/storage/r2.server");
    const stored = await storeMediaObject({
      companyId,
      bytes: buffer,
      mimeType: data.mimeType || "application/octet-stream",
      fileName: data.fileName || "upload.bin",
    });

    const url =
      stored.storageUrl ||
      (await resolveR2DownloadUrlAsync(stored.storageKey, 86400 * 365, stored.storageAccountId));

    return {
      url,
      storageKey: stored.storageKey,
      fileName: stored.fileName,
      mimeType: stored.mimeType,
    };
  });

// ==========================================
// SPRINT 4: OBSERVABILIDADE, CONTROLE E DRY-RUN
// ==========================================

export const getWorkflowNodeStatsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { workflowId: string; days?: number }) => {
    const workflowId = typeof d?.workflowId === "string" ? d.workflowId.trim().slice(0, 64) : "";
    if (!workflowId) throw new Error("workflowId es requerido");
    const n = Number(d?.days);
    return {
      workflowId,
      days: Number.isFinite(n) && n > 0 ? Math.min(365, Math.max(1, Math.round(n))) : 30,
    };
  })
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    await assertAutomationEditor(companyId, context.userId, context.supabase);
    const days = data.days;
    const cutoffIso = new Date(Date.now() - days * 86_400_000).toISOString();

    const { fetchPagedRows } = await import("@/lib/supabase-paging.server");
    const execs = await fetchPagedRows<any>(
      () =>
        (supabaseAdmin as any)
          .from("automation_executions")
          .select("id")
          .eq("company_id", companyId)
          .eq("workflow_id", data.workflowId)
          .gte("created_at", cutoffIso)
          .order("id", { ascending: true }),
      { maxRows: 50_000, pageSize: 1000 },
    ).catch(() => [] as any[]);

    if (!execs || execs.length === 0) {
      return {};
    }

    const execIds = execs.map((e: any) => e.id);
    const stats: Record<string, { succeeded: number; waiting: number; failed: number }> = {};

    const chunkSize = 200;
    const chunks: string[][] = [];
    for (let i = 0; i < execIds.length; i += chunkSize) {
      chunks.push(execIds.slice(i, i + chunkSize));
    }

    const batchConcurrency = 4;
    for (let b = 0; b < chunks.length; b += batchConcurrency) {
      const batch = chunks.slice(b, b + batchConcurrency);
      const batchResults = await Promise.all(
        batch.map((chunk) =>
          fetchPagedRows<any>(
            () =>
              (supabaseAdmin as any)
                .from("automation_step_runs")
                .select("node_id, status")
                .eq("company_id", companyId)
                .in("execution_id", chunk)
                .order("id", { ascending: true }),
            { maxRows: 50_000, pageSize: 1000 },
          ).catch(() => null),
        ),
      );

      for (const steps of batchResults) {
        if (!steps) continue;
        for (const s of steps) {
          const nid = s.node_id;
          if (!nid) continue;
          if (!stats[nid]) stats[nid] = { succeeded: 0, waiting: 0, failed: 0 };
          if (s.status === "succeeded") stats[nid].succeeded++;
          else if (s.status === "waiting") stats[nid].waiting++;
          else if (s.status === "failed") stats[nid].failed++;
        }
      }
    }

    return stats;
  });

export const retryExecutionFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { executionId: string }) => d)
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    await assertAutomationWritable(companyId, context.userId, context.supabase);

    const { data: exec, error: execErr } = await (supabaseAdmin as any)
      .from("automation_executions")
      .select("id, company_id, status, current_node_id")
      .eq("id", data.executionId)
      .eq("company_id", companyId)
      .maybeSingle();

    if (execErr || !exec) {
      throw new Error("Execução não encontrada.");
    }

    if (!["failed", "needs_review"].includes(exec.status) || !exec.current_node_id) {
      throw new Error("Solo ejecuciones con fallo o revisión pendiente y nodo activo pueden reintentarse.");
    }

    // Evitar doble clic / job duplicado pendiente para la misma ejecución
    const { data: existingJob } = await (supabaseAdmin as any)
      .from("automation_jobs")
      .select("id")
      .eq("company_id", companyId)
      .eq("execution_id", data.executionId)
      .in("status", ["pending", "leased"])
      .limit(1)
      .maybeSingle();

    if (existingJob?.id) {
      return { ok: true, alreadyQueued: true };
    }

    // Calcular próximo attempt sin colisionar contra UNIQUE (execution_id, node_id, attempt)
    const { data: lastStep } = await (supabaseAdmin as any)
      .from("automation_step_runs")
      .select("attempt")
      .eq("company_id", companyId)
      .eq("execution_id", data.executionId)
      .eq("node_id", exec.current_node_id)
      .order("attempt", { ascending: false })
      .limit(1)
      .maybeSingle();

    const prevAttempt = Number(lastStep?.attempt || 0);

    const { error: upExecErr } = await (supabaseAdmin as any)
      .from("automation_executions")
      .update({
        status: "running",
        error_code: null,
        error_summary: null,
        finished_at: null,
      })
      .eq("id", data.executionId)
      .eq("company_id", companyId);

    if (upExecErr) {
      throw new Error(`No se pudo reabrir la ejecución: ${upExecErr.message}`);
    }

    const { error: insJobErr } = await (supabaseAdmin as any)
      .from("automation_jobs")
      .insert({
        company_id: companyId,
        execution_id: data.executionId,
        node_id: exec.current_node_id,
        status: "pending",
        idempotency_key: `retry_${data.executionId}_${exec.current_node_id}_a${prevAttempt + 1}`,
        run_after: new Date().toISOString(),
        attempts: prevAttempt,
        max_attempts: Math.max(5, prevAttempt + 3),
      });

    if (insJobErr && insJobErr.code !== "23505") {
      throw new Error(`No se pudo encolar el reintento: ${insJobErr.message}`);
    }

    try {
      const { drainImmediateAutomationJobs } = await import("@/lib/automations/queue.server");
      await drainImmediateAutomationJobs({ workerId: "manual_retry", maxJobs: 8, maxTimeMs: 3000 });
    } catch (drainErr: any) {
      console.warn("[retryExecutionFn] Aviso drenando jobs imediatos:", drainErr?.message);
    }

    return { ok: true };
  });

export const cancelExecutionFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { executionId: string }) => d)
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    await assertAutomationWritable(companyId, context.userId, context.supabase);

    const { data: exec, error: execErr } = await (supabaseAdmin as any)
      .from("automation_executions")
      .select("id, company_id, status, external_conversation_id, source_channel, source_instance_id")
      .eq("id", data.executionId)
      .eq("company_id", companyId)
      .maybeSingle();

    if (execErr || !exec) {
      throw new Error("Execução não encontrada.");
    }

    if (["queued", "running", "waiting"].includes(exec.status)) {
      await (supabaseAdmin as any)
        .from("automation_executions")
        .update({
          status: "cancelled",
          wake_at: null,
          finished_at: new Date().toISOString(),
          error_code: "CANCELLED_BY_USER",
          error_summary: "Cancelada manualmente pelo operador",
        })
        .eq("id", data.executionId)
        .eq("company_id", companyId);

      await (supabaseAdmin as any)
        .from("automation_jobs")
        .update({ status: "cancelled" })
        .eq("company_id", companyId)
        .eq("execution_id", data.executionId)
        .eq("status", "pending");

      if (exec.external_conversation_id) {
        try {
          const { releaseWorkflowControl } = await import("@/lib/automations/conversation-control.server");
          await releaseWorkflowControl({
            companyId,
            externalConversationId: exec.external_conversation_id,
            executionId: data.executionId,
            instanceId: exec.source_instance_id,
          });
        } catch (relErr: any) {
          console.warn("[cancelExecutionFn] Aviso liberando controle do bot:", relErr?.message);
        }
      }
    }

    return { ok: true };
  });

export const simulateWorkflowDryRunFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (d: {
      graph: any;
      sampleText?: string;
      sampleChannel?: string;
      sampleCardId?: string | null;
    }) => d
  )
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    await assertAutomationEditor(companyId, context.userId, context.supabase);
    const { WorkflowGraphSchema, validateWorkflowGraphStructure, isTriggerNodeType } = await import("@/lib/automations/schema");
    const { interpolateVariables } = await import("@/lib/automations/registry.server");

    const parsedGraph = WorkflowGraphSchema.parse(data.graph);
    const structRes = validateWorkflowGraphStructure(parsedGraph);
    if (!structRes.valid) throw new Error(structRes.errors.map((e) => e.message).join(", "));

    let sampleCard: any = null;
    if (data.sampleCardId) {
      try {
        const { data: c, error: cErr } = await (supabaseAdmin as any)
          .from("crm_cards")
          .select("id, nome, email, numero, valor, tags, campos_extras")
          .eq("id", data.sampleCardId)
          .eq("company_id", companyId)
          .maybeSingle();
        if (cErr) {
          console.warn("[automations.simulate] Erro ao carregar lead real:", cErr.message);
        }
        if (c) sampleCard = { ...c, titulo: c.nome };
      } catch {}
    }

    if (!sampleCard) {
      sampleCard = {
        id: "00000000-0000-0000-0000-000000000001",
        titulo: "Lead Simulado",
        nome: "Lead Simulado",
        numero: "5511999999999",
        email: "teste@exemplo.com",
        tags: ["teste-simulacao"],
        valor: 1500,
        campos_extras: { origem: "simulacao" },
      };
    }

    const sampleText = data.sampleText || "Olá, gostaria de saber mais informações";
    const sampleChannel = data.sampleChannel || "whatsapp";

    const simContext: Record<string, any> = {
      trigger: {
        text: sampleText,
        senderId: sampleCard.numero,
        channel: sampleChannel,
        cardId: sampleCard.id,
      },
      card: sampleCard,
      lastReply: { text: sampleText },
      extracted: {},
    };

    const visitedNodeIds: string[] = [];
    const visitedEdgeIds: string[] = [];
    const steps: Array<{
      nodeId: string;
      nodeName: string;
      nodeType: string;
      portTaken: string | null;
      preview: string;
    }> = [];

    const triggers = parsedGraph.nodes.filter((n) => isTriggerNodeType(n.type));
    let currentNode =
      triggers.find((t) => {
        if (sampleChannel === "instagram_dm" || sampleChannel === "facebook_messenger") {
          return t.type === "meta.comment_received" || t.type === "messaging.inbound_received";
        }
        if (sampleChannel === "telegram") {
          return t.type.startsWith("telegram.") || t.type === "messaging.inbound_received";
        }
        return t.type === "messaging.inbound_received";
      }) || triggers[0] || parsedGraph.nodes[0];

    if (!currentNode) {
      return { ok: true, visitedNodeIds: [], visitedEdgeIds: [], steps: [] };
    }

    let currentStepCount = 0;
    const maxSteps = 25;

    while (currentNode && currentStepCount < maxSteps) {
      currentStepCount++;
      visitedNodeIds.push(currentNode.id);

      const cfg = (currentNode.config as Record<string, any>) || {};
      let portTaken: string | null = "next";
      let preview = "";

      if (isTriggerNodeType(currentNode.type)) {
        portTaken = "next";
        preview = `Disparado com texto: "${sampleText}"`;
      } else if (currentNode.type === "condition.if_else") {
        const rawVar = String(cfg.variable || cfg.field || "trigger.text").trim();
        const templateKey = rawVar.startsWith("{{") ? rawVar : `{{${rawVar}}}`;
        const fieldVal = interpolateVariables(templateKey, simContext) || "";
        const op = cfg.operator || "contains";
        const targetVal = String(cfg.value ?? "").trim();
        const currentNorm = String(fieldVal).trim().toLowerCase();
        const targetNorm = targetVal.toLowerCase();

        let isMatch = false;
        if (op === "contains") isMatch = targetNorm.length > 0 && currentNorm.includes(targetNorm);
        else if (op === "not_contains") isMatch = !currentNorm.includes(targetNorm);
        else if (op === "equals") isMatch = currentNorm === targetNorm;
        else if (op === "not_equals") isMatch = currentNorm !== targetNorm;
        else if (op === "is_empty") isMatch = currentNorm.length === 0;
        else if (op === "is_not_empty") isMatch = currentNorm.length > 0;
        else if (op === "has_tag") {
          const tags = Array.isArray((simContext as any)?.card?.tags) ? (simContext as any).card.tags : [];
          isMatch = tags.some((tag: string) => String(tag).trim().toLowerCase() === targetNorm);
        } else {
          isMatch = false;
        }

        portTaken = isMatch ? "true" : "false";
        preview = `Condição (${rawVar} ${op} "${targetVal}") => ${isMatch ? "Verdadeiro (Sim)" : "Falso (Não)"}`;
      } else if (currentNode.type === "condition.router") {
        const branches = Array.isArray(cfg.branches) ? cfg.branches : [];
        let matchedBranchId: string | null = null;

        for (const b of branches) {
          const logic = b.logic || "AND";
          const rules = Array.isArray(b.rules) ? b.rules : [];
          if (rules.length === 0) continue;

          const results = rules.map((r: any) => {
            const rawVar = String(r.variable || r.field || "trigger.text").trim();
            const templateKey = rawVar.startsWith("{{") ? rawVar : `{{${rawVar}}}`;
            const val = interpolateVariables(templateKey, simContext) || "";
            const op = r.operator || "contains";
            const tVal = String(r.value ?? "").trim();
            const curNorm = String(val).trim().toLowerCase();
            const tgtNorm = tVal.toLowerCase();
            if (op === "contains") return tgtNorm.length > 0 && curNorm.includes(tgtNorm);
            if (op === "not_contains") return !curNorm.includes(tgtNorm);
            if (op === "equals") return curNorm === tgtNorm;
            if (op === "not_equals") return curNorm !== tgtNorm;
            if (op === "is_empty") return curNorm.length === 0;
            if (op === "is_not_empty") return curNorm.length > 0;
            if (op === "has_tag") {
              const tags = Array.isArray((simContext as any)?.card?.tags) ? (simContext as any).card.tags : [];
              return tags.some((tag: string) => String(tag).trim().toLowerCase() === tgtNorm);
            }
            return false;
          });

          const passed = logic === "OR" ? results.some(Boolean) : results.every(Boolean);
          if (passed) {
            matchedBranchId = b.id;
            break;
          }
        }

        if (matchedBranchId) {
          portTaken = matchedBranchId;
          const bObj = branches.find((b: any) => b.id === matchedBranchId);
          preview = `Roteado para porta "${bObj?.label || matchedBranchId}"`;
        } else if (cfg.elseFallback !== false) {
          portTaken = "else";
          preview = "Nenhuma regra satisfeita => Roteado para porta Senão (Else)";
        } else {
          portTaken = null;
          preview = "Nenhum ramo satisfeito e sem fallback => Interrompido";
        }
      } else if (currentNode.type === "ai.classify_and_route") {
        const intents = Array.isArray(cfg.intents) ? cfg.intents : [];
        if (intents.length > 0) {
          const sampleLower = sampleText.toLowerCase();
          const matched = intents.find((i: any) =>
            sampleLower.includes(String(i.label || "").toLowerCase()) ||
            sampleLower.includes(String(i.description || "").toLowerCase())
          );
          if (matched) {
            portTaken = matched.id;
            preview = `IA detectou intenção "${matched.label}" (Simulação)`;
          } else {
            portTaken = intents[0].id;
            preview = `IA selecionou ramo "${intents[0].label}" (Confiança 0.92)`;
          }
        } else {
          portTaken = "fallback";
          preview = "Sem intenções configuradas => Fallback";
        }
      } else if (currentNode.type === "control.business_hours") {
        if (cfg.mode === "wait_until_open") {
          portTaken = "next";
          preview = "Modo Aguardar Abertura => Continuaria na próxima abertura comercial";
        } else {
          portTaken = "open";
          preview = "Modo Horário Comercial => Porta Aberto (Horário de atendimento)";
        }
      } else if (currentNode.type === "control.split_ab") {
        const variants = Array.isArray(cfg.variants) && cfg.variants.length > 0 ? cfg.variants : [{ id: "variant_a", label: "A" }];
        portTaken = variants[0].id;
        preview = `Teste A/B: Selecionou variante "${variants[0].label || variants[0].id}" (50% tráfego)`;
      } else if (currentNode.type === "messaging.send_text") {
        const text = interpolateVariables(cfg.text || "", simContext);
        portTaken = "next";
        preview = `Enviaria mensagem: "${text}"`;
      } else if (currentNode.type === "messaging.send_media") {
        portTaken = "next";
        preview = `Enviaria mídia (${cfg.mediaType || "imagem"}): "${cfg.caption ? interpolateVariables(cfg.caption, simContext) : "Sem legenda"}"`;
      } else if (currentNode.type === "messaging.send_interactive") {
        const options = Array.isArray(cfg.options) && cfg.options.length > 0 ? cfg.options : [{ id: "opt_1", label: "Opção 1" }];
        portTaken = options[0].id;
        preview = `Enviaria menu (${options.length} opções). Avança pela 1ª opção: "${options[0].label}"`;
      } else if (currentNode.type === "messaging.collect_input") {
        portTaken = "valid";
        preview = `Captura de dado (${cfg.targetField || "custom"}). Simula entrada válida.`;
      } else if (currentNode.type === "messaging.wait_for_reply") {
        portTaken = "reply";
        preview = "Aguardar Resposta: Simula resposta recebida pelo lead";
      } else if (currentNode.type === "meta.send_private_reply") {
        const text = interpolateVariables(cfg.message || "", simContext);
        portTaken = "next";
        preview = `Enviaria DM Privado (Instagram/FB): "${text}"`;
      } else if (currentNode.type === "meta.reply_comment") {
        portTaken = "next";
        preview = `Responderia comentário público: "${cfg.message || "Resposta"}" (com delay simulado)`;
      } else if (currentNode.type === "meta.capi_event") {
        portTaken = "next";
        preview = `Enviaria evento Meta CAPI "${cfg.eventName || "QualifiedLead"}" (valor: ${cfg.valueTemplate || "0"} ${cfg.currency || "BRL"})`;
      } else if (currentNode.type === "ai.extract_fields") {
        portTaken = "next";
        const fieldKeys = (cfg.fields || []).map((f: any) => f.key).join(", ");
        preview = `IA extrairia dados para o CRM: [${fieldKeys || "campos"}]`;
      } else if (currentNode.type === "http.webhook") {
        portTaken = "next";
        preview = `Dispararia requisição HTTP ${cfg.method || "POST"} para ${cfg.url || "URL"}`;
      } else if (currentNode.type === "internal.notify") {
        portTaken = "next";
        preview = `Alerta interno: "${cfg.title || "Alerta"}" (nota no card + sininho)`;
      } else if (currentNode.type === "crm.round_robin_assign") {
        portTaken = "next";
        preview = "Distribuiria o lead para o próximo corretor da fila circular";
      } else if (currentNode.type === "crm.update_field") {
        portTaken = "next";
        preview = `Atualizaria campo "${cfg.field}" com valor "${interpolateVariables(cfg.value || "", simContext)}"`;
      } else if (currentNode.type === "crm.add_tag") {
        portTaken = "next";
        preview = `Adicionaria etiqueta CRM: "${cfg.tag || "tag"}"`;
      } else if (currentNode.type === "crm.remove_tag") {
        portTaken = "next";
        preview = `Removeria etiqueta CRM: "${cfg.tag || "tag"}"`;
      } else if (currentNode.type === "crm.move_card_to_stage") {
        portTaken = "next";
        preview = "Moveria cartão no funil de vendas";
      } else if (currentNode.type === "control.wait_duration") {
        portTaken = "next";
        preview = `Pausa simulada de ${cfg.durationValue || 5} ${cfg.durationUnit || "minutes"}`;
      } else if (
        currentNode.type === "messaging.route_to_human" ||
        currentNode.type === "telegram.route_to_human" ||
        currentNode.type === "control.end"
      ) {
        portTaken = null;
        preview = "Ponto terminal do fluxo: Execução concluída.";
      } else {
        portTaken = "next";
        preview = `Ação executada (${currentNode.name || currentNode.type})`;
      }

      steps.push({
        nodeId: currentNode.id,
        nodeName: currentNode.name || currentNode.type,
        nodeType: currentNode.type,
        portTaken,
        preview,
      });

      if (!portTaken) {
        break;
      }

      const nextEdge =
        parsedGraph.edges.find(
          (e) => e.source === currentNode.id && (e.sourcePort || (e as any).sourceHandle || "next") === portTaken
        ) || parsedGraph.edges.find((e) => e.source === currentNode.id);

      if (nextEdge) {
        visitedEdgeIds.push(nextEdge.id);
        const nextNode = parsedGraph.nodes.find((n) => n.id === nextEdge.target);
        if (!nextNode || visitedNodeIds.includes(nextNode.id)) {
          if (visitedNodeIds.includes(nextNode?.id || "")) {
            steps.push({
              nodeId: nextNode?.id || "loop",
              nodeName: "Loop Detectado",
              nodeType: "system.loop",
              portTaken: null,
              preview: "Loop detectado no fluxo. Simulação interrompida.",
            });
          }
          break;
        }
        currentNode = nextNode;
      } else {
        break;
      }
    }

    return {
      ok: true,
      visitedNodeIds,
      visitedEdgeIds,
      steps,
    };
  });

/**
 * Lista flujos de automatización de comentarios (Comment-to-DM / respuesta pública)
 * junto con canales Meta conectados, pipelines/etapas CRM y estadísticas básicas de ejecución.
 */
export const listCommentAutomationsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    await assertAutomationEditor(companyId, context.userId, context.supabase);
    const admin = supabaseAdmin as any;

    const [{ data: workflows }, { data: instances }, { data: pipelines }, { data: stages }] =
      await Promise.all([
        admin
          .from("automation_workflows")
          .select("id,name,status,active_version_id,ui_mode,updated_at")
          .eq("company_id", companyId)
          .neq("status", "archived")
          .order("updated_at", { ascending: false }),
        admin
          .from("whatsapp_instances")
          .select("id,instance_name,display_name,provider,status")
          .eq("company_id", companyId)
          .in("provider", ["meta_instagram", "meta_messenger"])
          .order("provider"),
        admin
          .from("crm_pipeline")
          .select("id,nome")
          .eq("company_id", companyId)
          .order("ordem", { ascending: true }),
        admin
          .from("crm_stage")
          .select("id,pipeline_id,nome,ordem")
          .eq("company_id", companyId)
          .order("ordem", { ascending: true }),
      ]);

    const wfList = workflows ?? [];
    const activeVersionIds = Array.from(
      new Set(wfList.map((w: any) => w.active_version_id).filter(Boolean)),
    );
    const draftOnlyWfIds = wfList
      .filter((w: any) => !w.active_version_id)
      .map((w: any) => w.id);

    const [activeVerRes, draftVerRes] = await Promise.all([
      activeVersionIds.length > 0
        ? admin
            .from("automation_workflow_versions")
            .select("id,workflow_id,version_number,graph")
            .eq("company_id", companyId)
            .in("id", activeVersionIds)
        : Promise.resolve({ data: [] }),
      draftOnlyWfIds.length > 0
        ? admin
            .from("automation_workflow_versions")
            .select("id,workflow_id,version_number,graph")
            .eq("company_id", companyId)
            .in("workflow_id", draftOnlyWfIds)
            .order("version_number", { ascending: false })
        : Promise.resolve({ data: [] }),
    ]);

    const versionById = new Map<string, any>();
    const latestVersionByWf = new Map<string, any>();
    for (const v of [...(activeVerRes.data ?? []), ...(draftVerRes.data ?? [])]) {
      if (v.id) versionById.set(v.id, v);
      if (v.workflow_id && !latestVersionByWf.has(v.workflow_id)) {
        latestVersionByWf.set(v.workflow_id, v);
      }
    }

    const commentWorkflows: any[] = [];
    for (const wf of workflows ?? []) {
      const ver = (wf.active_version_id ? versionById.get(wf.active_version_id) : null) || latestVersionByWf.get(wf.id);
      const nodes: any[] = Array.isArray(ver?.graph?.nodes) ? ver.graph.nodes : [];
      const triggerNode = nodes.find((n) => n.type === "meta.comment_received");
      if (!triggerNode) continue;

      const dmNode = nodes.find((n) => n.type === "meta.send_private_reply");
      const replyNode = nodes.find((n) => n.type === "meta.reply_comment");
      const leadNode = nodes.find((n) => n.type === "crm.ensure_lead");
      const tCfg = (triggerNode.config || {}) as Record<string, any>;

      commentWorkflows.push({
        id: wf.id,
        name: wf.name,
        status: wf.status,
        ui_mode: wf.ui_mode || "quick_rule",
        updated_at: wf.updated_at,
        trigger: {
          connectionMode: tCfg.connectionMode || "any",
          instanceIds: Array.isArray(tCfg.instanceIds) ? tCfg.instanceIds : [],
          channels: Array.isArray(tCfg.channels) ? tCfg.channels : ["instagram", "facebook"],
          postId: tCfg.postId ? String(tCfg.postId) : null,
          keywords: Array.isArray(tCfg.keywords) ? tCfg.keywords : [],
          ignoreNestedReplies: Boolean(tCfg.ignoreNestedReplies ?? tCfg.ignoreReplies ?? false),
          oncePerUserPerPost: Boolean(tCfg.oncePerUserPerPost ?? true),
        },
        dmMessage: dmNode?.config?.message ? String(dmNode.config.message) : "",
        publicReplies: Array.isArray(replyNode?.config?.variants) && replyNode.config.variants.length > 0
          ? replyNode.config.variants
          : replyNode?.config?.message
            ? [String(replyNode.config.message)]
            : [],
        crmLead: leadNode
          ? {
              pipelineId: leadNode.config?.pipelineId || null,
              stageId: leadNode.config?.stageId || null,
              tag: leadNode.config?.tag || null,
            }
          : null,
        executionsCount: 0,
        lastExecutionAt: null as string | null,
      });
    }

    if (commentWorkflows.length > 0) {
      const wfIds = commentWorkflows.map((w) => w.id);
      const { fetchPagedRows } = await import("@/lib/supabase-paging.server");
      const execs = await fetchPagedRows<any>(
        () =>
          admin
            .from("automation_executions")
            .select("workflow_id,created_at")
            .eq("company_id", companyId)
            .in("workflow_id", wfIds)
            .order("created_at", { ascending: false })
            .order("id", { ascending: true }),
        { maxRows: 50_000, pageSize: 1000 },
      );
      const countMap = new Map<string, { count: number; last: string | null }>();
      for (const ex of execs ?? []) {
        const cur = countMap.get(ex.workflow_id) || { count: 0, last: null };
        cur.count += 1;
        if (!cur.last) cur.last = ex.created_at;
        countMap.set(ex.workflow_id, cur);
      }
      for (const cw of commentWorkflows) {
        const st = countMap.get(cw.id);
        if (st) {
          cw.executionsCount = st.count;
          cw.lastExecutionAt = st.last;
        }
      }
    }

    return {
      workflows: commentWorkflows,
      instances: instances ?? [],
      pipelines: pipelines ?? [],
      stages: stages ?? [],
    };
  });

/**
 * Crea o actualiza y publica un flujo Comment-to-DM directamente desde /app/conteudo (?tab=live o ?tab=comments).
 */
export const upsertCommentAutomationFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: {
    workflowId?: string | null;
    name: string;
    instanceIds?: string[];
    channels?: string[];
    postId?: string | null;
    keywords?: string[];
    dmMessage?: string | null;
    publicReplies?: string[];
    pipelineId?: string | null;
    stageId?: string | null;
    tag?: string | null;
    ignoreNestedReplies?: boolean;
    oncePerUserPerPost?: boolean;
    publish?: boolean;
  }) => {
    const name = String(d?.name ?? "").trim();
    if (!name) throw new Error("El nombre de la regla de automatización es obligatorio.");
    const dmMessage = String(d?.dmMessage ?? "").trim();
    const publicReplies = Array.isArray(d?.publicReplies)
      ? d.publicReplies.map((v) => String(v || "").trim()).filter(Boolean)
      : [];
    if (!dmMessage && publicReplies.length === 0) {
      throw new Error("Configura al menos un mensaje privado (DM) o una respuesta pública al comentario.");
    }
    return {
      workflowId: d?.workflowId ? String(d.workflowId).trim() : null,
      name,
      instanceIds: Array.isArray(d?.instanceIds) ? d.instanceIds.filter(Boolean) : [],
      channels: Array.isArray(d?.channels) && d.channels.length > 0 ? d.channels : ["instagram", "facebook"],
      postId: d?.postId ? String(d.postId).trim() : null,
      keywords: Array.isArray(d?.keywords) ? d.keywords.map((k) => String(k || "").trim()).filter(Boolean) : [],
      dmMessage,
      publicReplies,
      pipelineId: d?.pipelineId ? String(d.pipelineId).trim() : undefined,
      stageId: d?.stageId ? String(d.stageId).trim() : undefined,
      tag: d?.tag ? String(d.tag).trim() : undefined,
      ignoreNestedReplies: d?.ignoreNestedReplies ?? true,
      oncePerUserPerPost: d?.oncePerUserPerPost ?? true,
      publish: d?.publish !== false,
    };
  })
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    await assertAutomationWritable(companyId, context.userId, context.supabase);
    const admin = supabaseAdmin as any;

    const nodes: any[] = [
      {
        id: "node_trigger_comment",
        type: "meta.comment_received",
        name: "Comentario en Instagram/Facebook",
        version: 1,
        position: { x: 250, y: 50 },
        config: {
          connectionMode: data.instanceIds.length > 0 ? "selected" : "any",
          instanceIds: data.instanceIds,
          channels: data.channels,
          postId: data.postId || undefined,
          keywords: data.keywords,
          ignoreNestedReplies: data.ignoreNestedReplies,
          oncePerUserPerPost: data.oncePerUserPerPost,
        },
      },
    ];

    let y = 200;
    if (data.pipelineId || data.stageId || data.tag) {
      nodes.push({
        id: "node_crm_ensure_lead",
        type: "crm.ensure_lead",
        name: "Registrar Lead en CRM",
        version: 1,
        position: { x: 250, y },
        config: {
          pipelineId: data.pipelineId,
          stageId: data.stageId,
          tag: data.tag,
        },
      });
      y += 150;
    }

    if (data.dmMessage) {
      nodes.push({
        id: "node_meta_send_dm",
        type: "meta.send_private_reply",
        name: "Enviar Respuesta Privada (DM Meta)",
        version: 1,
        position: { x: 250, y },
        config: { message: data.dmMessage },
      });
      y += 150;
    }

    if (data.publicReplies.length > 0) {
      nodes.push({
        id: "node_meta_reply_public",
        type: "meta.reply_comment",
        name: "Responder Comentario Público",
        version: 1,
        position: { x: 250, y },
        config: {
          message: data.publicReplies[0],
          variants: data.publicReplies,
          delaySeconds: 0,
          minDelaySeconds: 5,
          maxDelaySeconds: 20,
        },
      });
    }

    const edges = nodes.slice(0, -1).map((node, idx) => ({
      id: `edge_${idx + 1}`,
      source: node.id,
      sourcePort: "next",
      target: nodes[idx + 1].id,
      targetPort: "input",
    }));

    const parsedGraph = WorkflowGraphSchema.parse({
      schemaVersion: 1,
      nodes,
      edges,
      settings: {
        reentry: "allow",
        maxRuntimeSeconds: 86400,
        maxSteps: 100,
        ui_mode: "quick_rule",
        stopOnContactReply: false,
        stopOnStageIds: [],
        timezone: "America/Sao_Paulo",
      },
    });

    const validation = validateWorkflowGraphStructure(parsedGraph);
    if (!validation.valid) {
      throw new Error(`Validación de estructura fallida: ${validation.errors.map((e) => e.message).join(" | ")}`);
    }
    const nodeErrors = validateWorkflowNodes(parsedGraph);
    if (nodeErrors.length > 0) {
      throw new Error(`Configuración inválida: ${nodeErrors.join("; ")}`);
    }

    let workflowId = data.workflowId;
    const nowIso = new Date().toISOString();

    if (!workflowId) {
      const { data: created, error: createErr } = await admin
        .from("automation_workflows")
        .insert({
          company_id: companyId,
          name: data.name,
          status: data.publish ? "published" : "paused",
          ui_mode: "quick_rule",
          created_by: context.userId,
          updated_by: context.userId,
        })
        .select("id")
        .single();
      if (createErr || !created) {
        throw new Error(createErr?.message || "No se pudo crear el flujo de comentarios.");
      }
      workflowId = created.id;
    } else {
      const { data: existing } = await admin
        .from("automation_workflows")
        .select("id")
        .eq("id", workflowId)
        .eq("company_id", companyId)
        .maybeSingle();
      if (!existing) {
        throw new Error("El flujo de automatización no existe o no pertenece a tu empresa.");
      }
    }

    const { data: latestVer } = await admin
      .from("automation_workflow_versions")
      .select("version_number")
      .eq("company_id", companyId)
      .eq("workflow_id", workflowId)
      .order("version_number", { ascending: false })
      .limit(1)
      .maybeSingle();

    const nextVer = (latestVer?.version_number || 0) + 1;
    const { data: savedVer, error: verErr } = await admin
      .from("automation_workflow_versions")
      .insert({
        company_id: companyId,
        workflow_id: workflowId,
        version_number: nextVer,
        graph: parsedGraph,
        schema_version: 1,
        published_by: data.publish ? context.userId : null,
        published_at: data.publish ? nowIso : null,
        created_by: context.userId,
      })
      .select("id,version_number")
      .single();

    if (verErr || !savedVer) {
      throw new Error(verErr?.message || "No se pudo guardar la versión del flujo.");
    }

    const { error: upWfErr } = await admin
      .from("automation_workflows")
      .update({
        name: data.name,
        status: data.publish ? "published" : "paused",
        active_version_id: savedVer.id,
        ui_mode: "quick_rule",
        updated_at: nowIso,
        updated_by: context.userId,
      })
      .eq("id", workflowId)
      .eq("company_id", companyId);

    if (upWfErr) {
      throw new Error(upWfErr.message || "No se pudo actualizar el flujo de comentarios.");
    }

    try {
      const { syncWorkflowTriggerIndex } = await import("./events.server");
      await syncWorkflowTriggerIndex(
        companyId,
        String(workflowId),
        savedVer.id,
        parsedGraph,
        Boolean(data.publish),
      );
    } catch (syncErr) {
      console.warn("[upsertCommentAutomationFn] Aviso sincronizando trigger index:", syncErr);
    }

    return { ok: true, workflowId, versionNumber: savedVer.version_number };
  });

export const listApprovedHsmTemplatesFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    await assertAutomationEditor(companyId, context.userId, context.supabase);

    const { data, error } = await (supabaseAdmin as any)
      .from("message_hsm_template")
      .select("id, nome, idioma, categoria, status")
      .eq("company_id", companyId)
      .in("status", ["aprovado", "APPROVED"])
      .order("nome", { ascending: true })
      .limit(200);

    if (error) throw new Error(`Erro ao listar modelos HSM: ${error.message}`);
    return (data || []) as Array<{
      id: string;
      nome: string;
      idioma: string | null;
      categoria: string | null;
      status: string | null;
    }>;
  });

// ---------------------------------------------------------------------------
// Secretos cifrados de automatizaciones (V22A)
// ---------------------------------------------------------------------------

export const listAutomationSecretsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    await assertAutomationEditor(companyId, context.userId, context.supabase);

    const { data, error } = await (supabaseAdmin as any)
      .from("automation_secrets")
      .select("id, name, key_version, created_at, updated_at")
      .eq("company_id", companyId)
      .order("name", { ascending: true });

    if (error) throw new Error(`Erro ao listar segredos: ${error.message}`);
    return (data || []) as Array<{
      id: string;
      name: string;
      key_version: number;
      created_at: string;
      updated_at: string;
    }>;
  });

export const upsertAutomationSecretFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { name: string; value: string }) => {
    const name = String(d?.name || "").trim().toUpperCase();
    const value = String(d?.value ?? "");
    if (!/^[A-Z0-9_]{2,64}$/.test(name)) {
      throw new Error("Nome de segredo inválido. Use apenas A-Z, 0-9 e _ (2 a 64 caracteres).");
    }
    if (value.length < 1 || value.length > 4096) {
      throw new Error("O valor do segredo deve ter entre 1 e 4096 caracteres.");
    }
    return { name, value };
  })
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    await assertAutomationWritable(companyId, context.userId, context.supabase);

    const { encryptSecretValue } = await import("./secrets.server");
    const { ciphertext, iv } = await encryptSecretValue(data.value);
    const nowIso = new Date().toISOString();

    const { data: saved, error } = await (supabaseAdmin as any)
      .from("automation_secrets")
      .upsert(
        {
          company_id: companyId,
          name: data.name,
          ciphertext,
          iv,
          key_version: 1,
          updated_by: context.userId,
          updated_at: nowIso,
        },
        { onConflict: "company_id,name" }
      )
      .select("id, name, key_version, created_at, updated_at")
      .single();

    if (error) throw new Error(`Erro ao salvar segredo: ${error.message}`);
    return saved as {
      id: string;
      name: string;
      key_version: number;
      created_at: string;
      updated_at: string;
    };
  });

export const deleteAutomationSecretFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { secretId: string }) => {
    if (!d?.secretId) throw new Error("secretId é obrigatório.");
    return d;
  })
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    await assertAutomationWritable(companyId, context.userId, context.supabase);

    const { error } = await (supabaseAdmin as any)
      .from("automation_secrets")
      .delete()
      .eq("id", data.secretId)
      .eq("company_id", companyId);

    if (error) throw new Error(`Erro ao excluir segredo: ${error.message}`);
    return { ok: true };
  });

// ---------------------------------------------------------------------------
// Sandbox de Pruebas Gobernado (V23A)
// ---------------------------------------------------------------------------

export const listTestNumbersFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    await assertAutomationEditor(companyId, context.userId, context.supabase);

    const { MAX_LIVE_TESTS_PER_HOUR } = await import("./test-runner.server");
    const oneHourAgoIso = new Date(Date.now() - 60 * 60 * 1000).toISOString();

    const [{ data: numbers, error: numErr }, { count: usedLastHour }] = await Promise.all([
      (supabaseAdmin as any)
        .from("automation_test_numbers")
        .select("id, phone, label, created_at")
        .eq("company_id", companyId)
        .order("created_at", { ascending: true }),
      (supabaseAdmin as any)
        .from("automation_test_dispatch_log")
        .select("id", { count: "exact", head: true })
        .eq("company_id", companyId)
        .gte("created_at", oneHourAgoIso),
    ]);

    if (numErr) throw new Error(`Erro ao listar números de teste: ${numErr.message}`);
    return {
      numbers: (numbers || []) as Array<{ id: string; phone: string; label: string | null; created_at: string }>,
      usedLastHour: Number(usedLastHour || 0),
      hourlyLimit: MAX_LIVE_TESTS_PER_HOUR,
    };
  });

export const addTestNumberFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { phone: string; label?: string }) => d)
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    await assertAutomationWritable(companyId, context.userId, context.supabase);

    const { MAX_TEST_NUMBERS_PER_COMPANY, normalizeTestPhone } = await import("./test-runner.server");
    const phone = normalizeTestPhone(data.phone);

    const { count } = await (supabaseAdmin as any)
      .from("automation_test_numbers")
      .select("id", { count: "exact", head: true })
      .eq("company_id", companyId);

    if (Number(count || 0) >= MAX_TEST_NUMBERS_PER_COMPANY) {
      throw new Error(`Límite máximo de ${MAX_TEST_NUMBERS_PER_COMPANY} números de prueba por empresa.`);
    }

    const { data: saved, error } = await (supabaseAdmin as any)
      .from("automation_test_numbers")
      .upsert(
        {
          company_id: companyId,
          phone,
          label: (typeof data.label === "string" ? data.label : "").trim().slice(0, 80) || null,
          created_by: context.userId,
        },
        { onConflict: "company_id,phone" }
      )
      .select("id, phone, label, created_at")
      .single();

    if (error) throw new Error(`Erro ao salvar número de teste: ${error.message}`);
    return saved as { id: string; phone: string; label: string | null; created_at: string };
  });

export const removeTestNumberFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => {
    if (!d?.id) throw new Error("id é obrigatório.");
    return d;
  })
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    await assertAutomationWritable(companyId, context.userId, context.supabase);

    const { error } = await (supabaseAdmin as any)
      .from("automation_test_numbers")
      .delete()
      .eq("id", data.id)
      .eq("company_id", companyId);

    if (error) throw new Error(`Erro ao remover número de teste: ${error.message}`);
    return { ok: true };
  });

export const runInteractiveSimulationFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: {
    graph: any;
    sampleText: string;
    channel: "whatsapp" | "instagram_dm" | "facebook_messenger" | "telegram";
    leadName?: string;
    tags?: string[];
    branchOverrides?: Record<string, string>;
  }) => d)
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    await assertAutomationEditor(companyId, context.userId, context.supabase);

    const { simulateWorkflowInteractive } = await import("./test-runner.server");
    const parsedGraph = WorkflowGraphSchema.parse(data.graph);
    return simulateWorkflowInteractive({
      graph: parsedGraph,
      sampleText: data.sampleText || "Hola",
      channel: data.channel || "whatsapp",
      leadName: data.leadName,
      tags: data.tags,
      branchOverrides: data.branchOverrides,
    });
  });

export const runLiveTestOnAuthorizedNumberFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: {
    workflowId: string;
    graph: any;
    phone: string;
    instanceId: string;
    sampleText: string;
    leadName?: string;
    tags?: string[];
    branchOverrides?: Record<string, string>;
  }) => d)
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    await assertAutomationWritable(companyId, context.userId, context.supabase);

    const {
      MAX_LIVE_TESTS_PER_HOUR,
      MAX_MESSAGES_PER_LIVE_TEST,
      normalizeTestPhone,
      simulateWorkflowInteractive,
    } = await import("./test-runner.server");

    const phone = normalizeTestPhone(data.phone);

    // 1. Verificar que el número esté en la lista blanca
    const { data: allowed } = await (supabaseAdmin as any)
      .from("automation_test_numbers")
      .select("id")
      .eq("company_id", companyId)
      .eq("phone", phone)
      .maybeSingle();

    if (!allowed) {
      throw new Error("Este número no está autorizado para pruebas. Agrégalo primero a la lista blanca.");
    }

    // 2. Verificar cuota horaria anti-spam
    const oneHourAgoIso = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const { count: usedLastHour } = await (supabaseAdmin as any)
      .from("automation_test_dispatch_log")
      .select("id", { count: "exact", head: true })
      .eq("company_id", companyId)
      .gte("created_at", oneHourAgoIso);

    if (Number(usedLastHour || 0) >= MAX_LIVE_TESTS_PER_HOUR) {
      throw new Error(`Cuota alcanzada: máximo ${MAX_LIVE_TESTS_PER_HOUR} pruebas por hora.`);
    }

    // 3. Verificar instancia WhatsApp activa de la empresa
    const { data: instanceRow, error: instErr } = await (supabaseAdmin as any)
      .from("whatsapp_instances")
      .select("*")
      .eq("id", data.instanceId)
      .eq("company_id", companyId)
      .maybeSingle();

    if (instErr || !instanceRow) {
      throw new Error("Conexión WhatsApp no encontrada.");
    }
    if (instanceRow.paused || !["open", "connected"].includes(String(instanceRow.status || "").toLowerCase())) {
      throw new Error("La conexión WhatsApp seleccionada no está activa/conectada.");
    }

    // 4. Simular sin mutar CRM ni métricas reales
    const parsedGraph = WorkflowGraphSchema.parse(data.graph);
    const simulation = simulateWorkflowInteractive({
      graph: parsedGraph,
      sampleText: data.sampleText || "Hola",
      channel: "whatsapp",
      leadName: data.leadName,
      tags: data.tags,
      branchOverrides: data.branchOverrides,
    });

    const outMessages = simulation.messages
      .filter((m) => m.direction === "out" && m.text?.trim())
      .slice(0, MAX_MESSAGES_PER_LIVE_TEST);

    const { waSendText } = await import("@/lib/wa-dispatch.server");
    let sent = 0;
    for (const msg of outMessages) {
      try {
        await waSendText(instanceRow, phone, `[TEST] ${msg.text}`);
        sent++;
      } catch (err: any) {
        console.warn("[runLiveTestOnAuthorizedNumberFn] Error enviando mensaje de prueba:", err?.message || err);
      }
    }

    // 5. Registrar auditoría anti-spam
    await (supabaseAdmin as any).from("automation_test_dispatch_log").insert({
      company_id: companyId,
      workflow_id: data.workflowId,
      user_id: context.userId,
      phone,
      messages_sent: sent,
    });

    return {
      ok: true,
      messagesSent: sent,
      remainingThisHour: Math.max(0, MAX_LIVE_TESTS_PER_HOUR - Number(usedLastHour || 0) - 1),
      simulation,
    };
  });

// ---------------------------------------------------------------------------
// Generador IA de Flujos en Borrador & Mapa de Calor (V23B)
// ---------------------------------------------------------------------------

export const generateWorkflowDraftWithAiFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: {
    prompt: string;
    channel?: "whatsapp" | "instagram_dm" | "facebook_messenger" | "telegram";
    language?: string | null;
  }) => {
    const prompt = String(d?.prompt || "").trim();
    if (prompt.length < 10) throw new Error("Describe tu flujo con al menos 10 caracteres.");
    if (prompt.length > 1500) throw new Error("La descripción no puede superar 1.500 caracteres.");
    return { prompt, channel: d?.channel || "whatsapp", language: d?.language || null };
  })
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    await assertAutomationEditor(companyId, context.userId, context.supabase);
    const { assertCompanyCanUseAi } = await import("@/lib/billing/access.server");
    await assertCompanyCanUseAi(companyId);

    const { generateWorkflowWithAi } = await import("./ai-generator.server");
    const generated = await generateWorkflowWithAi({
      supabase: context.supabase,
      companyId,
      userId: context.userId,
      prompt: data.prompt,
      channel: data.channel,
      language: data.language,
    });

    const nowIso = new Date().toISOString();
    const { data: wf, error: wfErr } = await (supabaseAdmin as any)
      .from("automation_workflows")
      .insert({
        company_id: companyId,
        name: generated.name,
        description: generated.description || null,
        status: "draft",
        active_version_id: null,
        ui_mode: "canvas",
        created_by: context.userId,
        updated_by: context.userId,
        updated_at: nowIso,
      })
      .select("id, name")
      .single();

    if (wfErr || !wf) {
      throw new Error(`Error creando borrador IA: ${wfErr?.message || "desconocido"}`);
    }

    const { error: verErr } = await (supabaseAdmin as any)
      .from("automation_workflow_versions")
      .insert({
        company_id: companyId,
        workflow_id: wf.id,
        version_number: 1,
        graph: generated.graph,
        schema_version: 1,
        created_by: context.userId,
      });

    if (verErr) {
      throw new Error(`Error guardando versión IA: ${verErr.message}`);
    }

    return {
      workflowId: wf.id as string,
      name: wf.name as string,
      nodeCount: generated.graph.nodes.length,
    };
  });

export const getWorkflowAnalyticsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { workflowId: string; days?: 7 | 30 | 90 }) => {
    if (!d?.workflowId) throw new Error("workflowId requerido");
    const days = d.days === 7 || d.days === 90 ? d.days : 30;
    return { workflowId: d.workflowId, days };
  })
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    await assertAutomationEditor(companyId, context.userId, context.supabase);

    const cutoffDate = new Date(Date.now() - data.days * 86_400_000);
    const cutoffIso = cutoffDate.toISOString();
    const cutoffDay = cutoffIso.slice(0, 10);

    const [{ fetchPagedRows }, { computeNodeHeatmapMetrics }] = await Promise.all([
      import("@/lib/supabase-paging.server"),
      import("./analytics.server"),
    ]);

    // 1. Leer rollup diario histórico (paginado para evitar corte PGRST_DB_MAX_ROWS=1000)
    const dailyRows = await fetchPagedRows<any>(
      () =>
        (supabaseAdmin as any)
          .from("automation_node_daily_stats")
          .select("node_id, selected_port, entered_count, succeeded_count, failed_count, waiting_count")
          .eq("company_id", companyId)
          .eq("workflow_id", data.workflowId)
          .gte("day", cutoffDay)
          .order("day", { ascending: false })
          .order("id", { ascending: true }),
      { maxRows: 5000, pageSize: 1000 },
    ).catch(() => [] as any[]);

    // 2. Leer ejecuciones no-test del periodo para resumen global y conversiones
    const execs = await fetchPagedRows<any>(
      () =>
        (supabaseAdmin as any)
          .from("automation_executions")
          .select("id, status, card_id")
          .eq("company_id", companyId)
          .eq("workflow_id", data.workflowId)
          .eq("is_test", false)
          .gte("created_at", cutoffIso)
          .order("id", { ascending: true }),
      { maxRows: 5000, pageSize: 1000 },
    ).catch(() => [] as any[]);

    let heatmapRows = Array.isArray(dailyRows) ? dailyRows : [];

    // Fallback automático si aún no corrió el rollup diario (paginado PGRST_DB_MAX_ROWS=1000)
    if (heatmapRows.length === 0 && execs.length > 0) {
      const execIds = execs.map((e: any) => e.id).slice(0, 500);
      const stepRows = await fetchPagedRows<any>(
        () =>
          (supabaseAdmin as any)
            .from("automation_step_runs")
            .select("node_id, selected_port, status")
            .eq("company_id", companyId)
            .in("execution_id", execIds)
            .order("id", { ascending: true }),
        { maxRows: 5000, pageSize: 1000 },
      ).catch(() => [] as any[]);

      heatmapRows = (stepRows || []).map((s: any) => ({
        node_id: s.node_id,
        selected_port: s.selected_port || "__none__",
        entered_count: 1,
        succeeded_count: s.status === "succeeded" ? 1 : 0,
        failed_count: s.status === "failed" ? 1 : 0,
        waiting_count: s.status === "waiting" ? 1 : 0,
      }));
    }

    const nodes = computeNodeHeatmapMetrics(heatmapRows);

    const totalExecutions = execs.length;
    const succeededExecs = execs.filter((e: any) => e.status === "succeeded").length;
    const failedExecs = execs.filter((e: any) => e.status === "failed").length;
    const completionRate = totalExecutions > 0 ? Math.round((succeededExecs / totalExecutions) * 100) : 0;
    const errorRate = totalExecutions > 0 ? Math.round((failedExecs / totalExecutions) * 100) : 0;

    // 3. Atribución de conversiones (etapas tipo='ganho' + meta_capi_event_log status='sent')
    const cardIds = Array.from(new Set(execs.map((e: any) => e.card_id).filter(Boolean))) as string[];
    let wonLeads = 0;
    let capiEventsSent = 0;

    if (cardIds.length > 0) {
      const sampleCards = cardIds.slice(0, 500);
      const [{ data: wonStages }, { data: cards }, { data: capiLogs }] = await Promise.all([
        (supabaseAdmin as any)
          .from("crm_stage")
          .select("id")
          .eq("company_id", companyId)
          .eq("tipo", "ganho"),
        (supabaseAdmin as any)
          .from("crm_cards")
          .select("id, stage_id")
          .eq("company_id", companyId)
          .in("id", sampleCards),
        (supabaseAdmin as any)
          .from("meta_capi_event_log")
          .select("id")
          .eq("company_id", companyId)
          .eq("status", "sent")
          .in("card_id", sampleCards)
          .gte("created_at", cutoffIso),
      ]);

      const wonStageSet = new Set((wonStages || []).map((s: any) => s.id));
      wonLeads = (cards || []).filter((c: any) => c.stage_id && wonStageSet.has(c.stage_id)).length;
      capiEventsSent = (capiLogs || []).length;
    }

    return {
      days: data.days,
      summary: {
        totalExecutions,
        completionRate,
        errorRate,
        wonLeads,
        capiEventsSent,
      },
      nodes,
    };
  });

export const listWorkflowVersionsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { workflowId: string }) => {
    if (!d?.workflowId) throw new Error("workflowId requerido");
    return { workflowId: String(d.workflowId).trim() };
  })
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    await assertAutomationEditor(companyId, context.userId, context.supabase);

    const [{ data: wf }, { data: versions, error }] = await Promise.all([
      (supabaseAdmin as any)
        .from("automation_workflows")
        .select("id, active_version_id")
        .eq("id", data.workflowId)
        .eq("company_id", companyId)
        .maybeSingle(),
      (supabaseAdmin as any)
        .from("automation_workflow_versions")
        .select("id, version_number, published_at, created_at, graph")
        .eq("workflow_id", data.workflowId)
        .eq("company_id", companyId)
        .order("version_number", { ascending: false })
        .limit(20),
    ]);

    if (error) throw new Error(error.message);

    return (versions || []).map((v: any) => ({
      id: String(v.id),
      versionNumber: Number(v.version_number || 0),
      publishedAt: v.published_at || null,
      createdAt: v.created_at || null,
      isActive: Boolean(wf?.active_version_id && wf.active_version_id === v.id),
      nodeCount: Array.isArray(v.graph?.nodes) ? v.graph.nodes.length : 0,
    }));
  });

export const restoreWorkflowVersionFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { workflowId: string; versionId: string }) => {
    if (!d?.workflowId || !d?.versionId) throw new Error("workflowId y versionId son requeridos");
    return { workflowId: String(d.workflowId).trim(), versionId: String(d.versionId).trim() };
  })
  .handler(async ({ context, data }) => {
    const companyId = await resolveCompanyIdCached(context.supabase, context.userId);
    await assertAutomationWritable(companyId, context.userId, context.supabase);

    const { data: srcVer, error: srcErr } = await (supabaseAdmin as any)
      .from("automation_workflow_versions")
      .select("id, version_number, graph")
      .eq("id", data.versionId)
      .eq("workflow_id", data.workflowId)
      .eq("company_id", companyId)
      .maybeSingle();

    if (srcErr || !srcVer?.graph) {
      throw new Error("Versión no encontrada para este flujo.");
    }

    const { data: latest } = await (supabaseAdmin as any)
      .from("automation_workflow_versions")
      .select("version_number")
      .eq("workflow_id", data.workflowId)
      .eq("company_id", companyId)
      .order("version_number", { ascending: false })
      .limit(1)
      .maybeSingle();

    const nextVer = Number(latest?.version_number || 0) + 1;
    const { data: createdVer, error: insErr } = await (supabaseAdmin as any)
      .from("automation_workflow_versions")
      .insert({
        company_id: companyId,
        workflow_id: data.workflowId,
        version_number: nextVer,
        graph: srcVer.graph,
        schema_version: 1,
        created_by: context.userId,
      })
      .select("id, version_number, graph")
      .single();

    if (insErr || !createdVer) {
      throw new Error(insErr?.message || "No se pudo restaurar la versión como borrador.");
    }

    return {
      ok: true,
      restoredFromVersion: Number(srcVer.version_number || 0),
      newDraftVersionNumber: Number(createdVer.version_number || nextVer),
      graph: createdVer.graph as any,
    };
  });


