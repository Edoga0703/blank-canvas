import { createFileRoute } from "@tanstack/react-router";
import { createHash } from "node:crypto";
import {
  extractSignedRequestFromBody,
  verifyMetaSignedRequest,
} from "@/lib/meta-signed-request.server";

export const Route = createFileRoute("/api/public/meta-deauthorize")({
  server: {
    handlers: {
      GET: async () => {
        return new Response(
          JSON.stringify({ ok: true, endpoint: "meta-deauthorize" }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      },

      POST: async ({ request }) => {
        const signedRequest = await extractSignedRequestFromBody(request);
        const result = await verifyMetaSignedRequest(signedRequest);

        if (!result.ok) {
          return new Response(
            JSON.stringify({ ok: false, error: result.error }),
            { status: 400, headers: { "Content-Type": "application/json" } },
          );
        }

        const userHash = result.payload.user_id
          ? createHash("sha256").update(String(result.payload.user_id)).digest("hex").slice(0, 12)
          : "unknown";
        console.info(`[meta-deauthorize] Revogação recebida (user_hash=${userHash})`);

        return new Response(
          JSON.stringify({ ok: true, status: "deauthorized" }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      },
    },
  },
});
