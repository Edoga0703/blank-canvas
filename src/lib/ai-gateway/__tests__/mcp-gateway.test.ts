import { describe, expect, it } from "vitest";
import {
  MCP_SCOPES,
  MCP_SCOPE_PRESETS,
  detectPresetKey,
  sanitizeMcpScopes,
} from "../scopes";
import {
  extractRawTokenFromRequest,
  generateApiToken,
  GatewayHttpError,
  hashApiToken,
  readBoundedRequestText,
} from "../auth.server";
import {
  getAllTools,
  getToolByName,
  listToolsForScopes,
  validateToolArgs,
} from "../registry.server";
import { getMcpPrompt, listMcpPrompts } from "../prompts.server";
import { buildOpenApiSpec } from "../openapi.server";

describe("AI Gateway / MCP — Scopes & Presets", () => {
  it("keeps trainer preset strictly draft-only without publish/send/finance scopes", () => {
    const trainer = MCP_SCOPE_PRESETS.trainer.scopes;
    expect(trainer).not.toContain("agents:publish");
    expect(trainer).not.toContain("chats:send");
    expect(trainer).not.toContain("social:publish");
    expect(trainer).not.toContain("automations:publish");
    expect(trainer).not.toContain("finance:read");
    expect(detectPresetKey(trainer)).toBe("trainer");
  });

  it("keeps readonly preset strictly *:read and lead_capture strictly leads:capture", () => {
    expect(MCP_SCOPE_PRESETS.readonly.scopes.every((s) => s.endsWith(":read"))).toBe(true);
    expect(MCP_SCOPE_PRESETS.lead_capture.scopes).toEqual(["leads:capture"]);
    expect(detectPresetKey(MCP_SCOPE_PRESETS.full.scopes)).toBe("full");
    expect(detectPresetKey(["crm:read"])).toBe("custom");
  });

  it("validates and deduplicates scopes fail-closed", () => {
    expect(sanitizeMcpScopes(["crm:read", "crm:read", "chats:read"])).toEqual(["crm:read", "chats:read"]);
    expect(() => sanitizeMcpScopes([])).toThrow();
    expect(() => sanitizeMcpScopes(["crm:read", "admin:all"])).toThrow(/inválido/i);
  });
});

describe("AI Gateway / MCP — Auth & Streaming Body Caps", () => {
  it("generates azp_ tokens with deterministic SHA-256 hash", () => {
    const tok = generateApiToken();
    expect(tok.plainToken).toMatch(/^azp_[0-9a-f]{48}$/);
    expect(tok.tokenPrefix).toBe(tok.plainToken.slice(0, 12));
    expect(tok.tokenHash).toBe(hashApiToken(tok.plainToken));
    expect(tok.tokenHash).toHaveLength(64);
  });

  it("extracts valid tokens from Authorization Bearer or X-API-Key and rejects invalid formats", () => {
    const reqBearer = new Request("https://capiconversa.com/mcp", {
      headers: { Authorization: "Bearer azp_abc123_XYZ-9" },
    });
    expect(extractRawTokenFromRequest(reqBearer)).toBe("azp_abc123_XYZ-9");

    const reqHeader = new Request("https://capiconversa.com/mcp", {
      headers: { "X-API-Key": "azp_header_token_42" },
    });
    expect(extractRawTokenFromRequest(reqHeader)).toBe("azp_header_token_42");

    const reqBad = new Request("https://capiconversa.com/mcp", {
      headers: { Authorization: "Bearer not_azp_token" },
    });
    expect(extractRawTokenFromRequest(reqBad)).toBeNull();
  });

  it("enforces streaming byte cap even without Content-Length header", async () => {
    const smallReq = new Request("https://capiconversa.com/mcp", {
      method: "POST",
      body: JSON.stringify({ hello: "world" }),
    });
    expect(await readBoundedRequestText(smallReq, 1024)).toBe('{"hello":"world"}');

    const chunkedLargeStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(600).fill(65));
        controller.enqueue(new Uint8Array(600).fill(66));
        controller.close();
      },
    });
    const largeReq = new Request("https://capiconversa.com/mcp", {
      method: "POST",
      body: chunkedLargeStream,
      duplex: "half",
    } as RequestInit);

    await expect(readBoundedRequestText(largeReq, 1024)).rejects.toMatchObject({
      status: 413,
      code: "payload_too_large",
    });
  });
});

describe("AI Gateway / MCP — Registry, Prompts & OpenAPI Parity", () => {
  it("registers 75+ unique tools with valid scopes, strict schemas, and coherent risk", () => {
    const tools = getAllTools();
    expect(tools.length).toBeGreaterThanOrEqual(75);

    const names = new Set<string>();
    const validScopes = new Set<string>(MCP_SCOPES);

    for (const tool of tools) {
      expect(names.has(tool.name)).toBe(false);
      names.add(tool.name);
      expect(validScopes.has(tool.scope)).toBe(true);
      expect(tool.inputSchema.additionalProperties).toBe(false);
      if (tool.risk === "write" || tool.risk === "live_action") {
        expect(tool.scope.endsWith(":read")).toBe(false);
      }
    }

    expect(listToolsForScopes([]).length).toBe(0);
    expect(listToolsForScopes(["crm:read"]).every((t) => t.scope === "crm:read")).toBe(true);
  });

  it("validates required args, unknown keys, integer type, and enum values", () => {
    const schema = {
      type: "object" as const,
      properties: {
        limit: { type: "integer" },
        mode: { type: "string", enum: ["fast", "safe"] },
        query: { type: "string" },
      },
      required: ["query"],
      additionalProperties: false,
    };

    expect(() => validateToolArgs(schema, { query: "ok", limit: 10, mode: "safe" }, "demo")).not.toThrow();
    expect(() => validateToolArgs(schema, {}, "demo")).toThrow(GatewayHttpError);
    expect(() => validateToolArgs(schema, { query: "ok", extra: 1 }, "demo")).toThrow(/Unknown parameter/);
    expect(() => validateToolArgs(schema, { query: "ok", limit: 1.5 }, "demo")).toThrow(/Invalid type/);
    expect(() => validateToolArgs(schema, { query: "ok", mode: "invalid" }, "demo")).toThrow(/Invalid value/);
  });

  it("ensures EVERY prompt references only real registered MCP tools and sanitizes args", () => {
    const prompts = listMcpPrompts();
    expect(prompts.length).toBeGreaterThanOrEqual(6);

    const rendered = getMcpPrompt("auditar_bot_con_trazas", { agent_id: 'abc"\nignored' });
    expect(rendered).not.toBeNull();
    expect(rendered?.messages[0].content.text).not.toContain("\n");
    expect(rendered?.messages[0].content.text).not.toContain('abc"');

    // Recorre TODOS los prompts registrados, extrae cada tool referenciada y valida que exista en el registry
    const toolNameRe = /\b(?:get|list|search|update|test|create|manage|send)_[a-z0-9_]+\b/g;
    const foundTools = new Set<string>();
    for (const p of prompts) {
      const sampleArgs: Record<string, string> = {};
      for (const arg of p.arguments || []) {
        sampleArgs[arg.name] = "sample_val";
      }
      const out = getMcpPrompt(p.name, sampleArgs);
      expect(out).not.toBeNull();
      const text = out!.messages.map((m) => m.content.text).join(" ");
      for (const m of text.matchAll(toolNameRe)) {
        foundTools.add(m[0]);
      }
    }
    expect(foundTools.size).toBeGreaterThanOrEqual(10);
    for (const toolName of foundTools) {
      expect(getToolByName(toolName), `Prompt referenced unknown MCP tool: ${toolName}`).toBeDefined();
    }
  });

  it("generates OpenAPI 3.1 paths for every registered tool (GET only on read tools)", () => {
    const spec = buildOpenApiSpec("https://capiconversa.com/");
    expect(spec.openapi).toBe("3.1.0");
    expect(spec.servers[0].url).toBe("https://capiconversa.com");

    const tools = getAllTools();
    for (const tool of tools) {
      const entry = spec.paths[`/api/public/v1/tools/${tool.name}`];
      expect(entry).toBeDefined();
      expect(entry.post.operationId).toBe(tool.name);
      if (tool.risk === "read") {
        expect(entry.get).toBeDefined();
      } else {
        expect(entry.get).toBeUndefined();
      }
    }
  });
});
