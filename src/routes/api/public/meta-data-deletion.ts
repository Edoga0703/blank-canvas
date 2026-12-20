import { createFileRoute } from "@tanstack/react-router";
import { createHash, randomBytes } from "node:crypto";
import {
  extractSignedRequestFromBody,
  verifyMetaSignedRequest,
} from "@/lib/meta-signed-request.server";

const INSTRUCTIONS_BASE_URL = "https://capiconversa.com/exclusao-dados";

export const Route = createFileRoute("/api/public/meta-data-deletion")({
  server: {
    handlers: {
      GET: async () => {
        return new Response(
          JSON.stringify({
            ok: true,
            endpoint: "meta-data-deletion",
            instructions_url: INSTRUCTIONS_BASE_URL,
          }),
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

        const seed = result.payload.user_id
          ? `${result.payload.user_id}:${result.payload.issued_at || Date.now()}`
          : randomBytes(16).toString("hex");
        const confirmationCode = `capi_del_${createHash("sha256").update(seed).digest("hex").slice(0, 16)}`;

        console.info(`[meta-data-deletion] Solicitação registrada (code=${confirmationCode})`);

        return new Response(
          JSON.stringify({
            url: `${INSTRUCTIONS_BASE_URL}?code=${confirmationCode}`,
            confirmation_code: confirmationCode,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      },
    },
  },
});
