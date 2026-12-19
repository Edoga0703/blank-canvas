// Native MCP Streamable HTTP endpoint (JSON-RPC 2.0) — zero external MCP deps.
import { createFileRoute } from "@tanstack/react-router";

async function dispatch(request: Request) {
  const { handleMcpRequest } = await import("@/lib/ai-gateway/mcp-protocol.server");
  return handleMcpRequest(request);
}

export const Route = createFileRoute("/mcp")({
  server: {
    handlers: {
      GET: ({ request }) => dispatch(request),
      POST: ({ request }) => dispatch(request),
      DELETE: ({ request }) => dispatch(request),
      OPTIONS: ({ request }) => dispatch(request),
    },
  },
});
