// Client-safe definitions for Gateway MCP + REST scopes and presets (Fase 1 + Fase 2 + Fase 3).

export const MCP_SCOPES = [
  "agents:read",
  "agents:write",
  "agents:test",
  "agents:publish",
  "catalog:read",
  "catalog:write",
  "chats:read",
  "chats:write",
  "chats:send",
  "crm:read",
  "crm:write",
  "leads:capture",
  "social:read",
  "social:write",
  "social:publish",
  "automations:read",
  "automations:write",
  "automations:publish",
  "analytics:read",
  "agenda:read",
  "agenda:write",
  "finance:read",
] as const;

export type McpScope = (typeof MCP_SCOPES)[number];

export type McpScopePresetKey = "lead_capture" | "readonly" | "trainer" | "full";

export const MCP_SCOPE_PRESETS: Record<
  McpScopePresetKey,
  { key: McpScopePresetKey; label: string; description: string; scopes: McpScope[] }
> = {
  lead_capture: {
    key: "lead_capture",
    label: "Solo captación de leads (Web / Formularios)",
    description:
      "Token aislado y seguro para formularios públicos o landing pages: únicamente permite crear leads entrantes vía /api/public/lead-capture, sin acceso de lectura ni envío de mensajes.",
    scopes: ["leads:capture"],
  },
  readonly: {
    key: "readonly",
    label: "Solo lectura / Analista",
    description:
      "Consulta agentes, catálogo, conversaciones, CRM, redes, automatizaciones, agenda, analíticas y finanzas sin modificar nada.",
    scopes: [
      "agents:read",
      "catalog:read",
      "chats:read",
      "crm:read",
      "social:read",
      "automations:read",
      "analytics:read",
      "agenda:read",
      "finance:read",
    ],
  },
  trainer: {
    key: "trainer",
    label: "Entrenador de Bots + Borradores",
    description:
      "Recomendado: edita borradores de bots, posts y flujos, prueba agentes, consulta analíticas/agenda y gestiona CRM/catálogo. No envía mensajes, no publica ni modifica citas/finanzas.",
    scopes: [
      "agents:read",
      "agents:write",
      "agents:test",
      "agents:publish",
      "catalog:read",
      "catalog:write",
      "chats:read",
      "chats:write",
      "crm:read",
      "crm:write",
      "social:read",
      "social:write",
      "automations:read",
      "automations:write",
      "analytics:read",
      "agenda:read",
    ],
  },
  full: {
    key: "full",
    label: "Acceso completo",
    description:
      "Incluye todos los permisos anteriores más envío real de mensajes (chats:send), publicación en redes (social:publish), activación de flujos (automations:publish), edición de agenda (agenda:write) y lectura financiera (finance:read).",
    scopes: [...MCP_SCOPES],
  },
};

export const MCP_DEFAULT_SCOPES: McpScope[] = [...MCP_SCOPE_PRESETS.trainer.scopes];

export function sanitizeMcpScopes(input: unknown): McpScope[] {
  if (!Array.isArray(input)) {
    throw new Error("Selecione ao menos um escopo válido para o token de API.");
  }
  const allowed = new Set<string>(MCP_SCOPES);
  const cleaned = input.map((s) => String(s || "").trim()).filter(Boolean);
  const invalid = cleaned.filter((s) => !allowed.has(s));
  if (invalid.length > 0) {
    throw new Error(`Escopo(s) inválido(s): ${invalid.join(", ")}`);
  }
  const unique = Array.from(new Set(cleaned)) as McpScope[];
  if (unique.length === 0) {
    throw new Error("Selecione ao menos um escopo válido para o token de API.");
  }
  return unique;
}
export function detectPresetKey(scopes: string[] | null | undefined): McpScopePresetKey | "custom" {
  const arr = Array.isArray(scopes) ? [...scopes].sort() : [];
  const match = (preset: McpScopePresetKey) => {
    const target = [...MCP_SCOPE_PRESETS[preset].scopes].sort();
    return arr.length === target.length && arr.every((v, i) => v === target[i]);
  };
  if (match("lead_capture")) return "lead_capture";
  if (match("readonly")) return "readonly";
  if (match("trainer")) return "trainer";
  if (match("full")) return "full";
  return "custom";
}
