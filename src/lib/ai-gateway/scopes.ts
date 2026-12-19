// Client-safe definitions for Gateway MCP + REST scopes and presets.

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
] as const;

export type McpScope = (typeof MCP_SCOPES)[number];

export type McpScopePresetKey = "readonly" | "trainer" | "full";

export const MCP_SCOPE_PRESETS: Record<
  McpScopePresetKey,
  { key: McpScopePresetKey; label: string; description: string; scopes: McpScope[] }
> = {
  readonly: {
    key: "readonly",
    label: "Solo lectura / Analista",
    description: "Consulta agentes, catálogo, conversaciones y CRM sin modificar nada.",
    scopes: ["agents:read", "catalog:read", "chats:read", "crm:read"],
  },
  trainer: {
    key: "trainer",
    label: "Entrenador de Bots",
    description: "Recomendado: edita borradores, prueba agentes, gestiona catálogo, notas y CRM. No envía mensajes reales.",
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
    ],
  },
  full: {
    key: "full",
    label: "Acceso completo",
    description: "Incluye todos los permisos anteriores más envío real de mensajes (chats:send).",
    scopes: [...MCP_SCOPES],
  },
};

export const MCP_DEFAULT_SCOPES: McpScope[] = [...MCP_SCOPE_PRESETS.trainer.scopes];

export function sanitizeMcpScopes(input: unknown): McpScope[] {
  if (!Array.isArray(input)) return [...MCP_DEFAULT_SCOPES];
  const allowed = new Set<string>(MCP_SCOPES);
  const unique = Array.from(
    new Set(
      input
        .map((s) => String(s || "").trim())
        .filter((s): s is McpScope => allowed.has(s)),
    ),
  );
  return unique.length > 0 ? unique : [...MCP_DEFAULT_SCOPES];
}

export function detectPresetKey(scopes: string[] | null | undefined): McpScopePresetKey | "custom" {
  const arr = Array.isArray(scopes) ? [...scopes].sort() : [];
  const match = (preset: McpScopePresetKey) => {
    const target = [...MCP_SCOPE_PRESETS[preset].scopes].sort();
    return arr.length === target.length && arr.every((v, i) => v === target[i]);
  };
  if (match("readonly")) return "readonly";
  if (match("trainer")) return "trainer";
  if (match("full")) return "full";
  return "custom";
}
