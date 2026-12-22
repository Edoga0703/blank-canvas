import { getAllTools } from "./registry.server";

export function buildOpenApiSpec(origin: string) {
  const baseUrl = String(origin || "https://capiconversa.com").replace(/\/+$/, "");
  const tools = getAllTools();

  const paths: Record<string, any> = {
    "/api/public/v1/tools": {
      get: {
        operationId: "listAvailableTools",
        summary: "Lista las herramientas disponibles para el token autenticado",
        tags: ["Gateway"],
        responses: {
          "200": {
            description: "Lista de herramientas permitidas",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    ok: { type: "boolean" },
                    tools: { type: "array", items: { type: "object" } },
                  },
                },
              },
            },
          },
          "401": { description: "Token inválido, ausente o revocado" },
        },
      },
    },
  };

  for (const tool of tools) {
    const pathKey = `/api/public/v1/tools/${tool.name}`;
    const entry: Record<string, any> = {
      post: {
        operationId: tool.name,
        summary: tool.title,
        description: `${tool.description}\n\nScope requerido: \`${tool.scope}\` | Riesgo: \`${tool.risk}\`${tool.rateBucket === "ai_test" ? " | Límite adicional: 10 req/min" : ""}`,
        tags: [tool.category],
        requestBody: {
          required: Array.isArray(tool.inputSchema.required) && tool.inputSchema.required.length > 0,
          content: {
            "application/json": {
              schema: tool.inputSchema,
            },
          },
        },
        responses: {
          "200": {
            description: "Resultado de la herramienta",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    ok: { type: "boolean" },
                    tool: { type: "string" },
                    result: { type: "object" },
                  },
                },
              },
            },
          },
          "400": { description: "Parámetros inválidos o JSON malformado" },
          "401": { description: "Token inválido o expirado" },
          "403": { description: `Falta el scope ${tool.scope}` },
          "429": { description: "Rate limit excedido" },
        },
      },
    };

    if (tool.risk === "read") {
      const parameters = Object.entries(tool.inputSchema.properties || {}).map(([name, schema]: [string, any]) => {
        const rawType = Array.isArray(schema?.type)
          ? schema.type.find((t: unknown) => t !== "null") || "string"
          : schema?.type || "string";
        const queryType = rawType === "array" || rawType === "object" ? "string" : rawType;
        return {
          name,
          in: "query",
          required: (tool.inputSchema.required || []).includes(name),
          description: schema?.description || undefined,
          schema: {
            type: queryType,
            ...(schema?.enum ? { enum: schema.enum } : {}),
          },
        };
      });
      entry.get = {
        operationId: `${tool.name}_get`,
        summary: `${tool.title} (GET)`,
        description: tool.description,
        tags: [tool.category],
        parameters,
        responses: entry.post.responses,
      };
    }

    paths[pathKey] = entry;
  }

  return {
    openapi: "3.1.0",
    info: {
      title: "Capiconversa CRM — AI Gateway API (MCP & REST)",
      version: "1.1.0",
      description:
        "API REST y OpenAPI 3.1 generada dinámicamente desde el registro unificado de herramientas MCP de Capiconversa CRM.",
    },
    servers: [{ url: baseUrl, description: "Capiconversa Production / Current Origin" }],
    security: [{ BearerAuth: [] }, { ApiKeyAuth: [] }],
    components: {
      securitySchemes: {
        BearerAuth: {
          type: "http",
          scheme: "bearer",
          bearerFormat: "azp_token",
          description: "Token de API generado en /app/integracoes (formato azp_...).",
        },
        ApiKeyAuth: {
          type: "apiKey",
          in: "header",
          name: "X-API-Key",
          description: "Token de API alternativo vía cabecera X-API-Key (formato azp_...).",
        },
      },
    },
    paths,
  };
}
