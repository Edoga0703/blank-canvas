import { createFileRoute } from "@tanstack/react-router";
import type {} from "@tanstack/react-start";

export const Route = createFileRoute("/data-deletion")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const search = new URL(request.url).search || "";
        return new Response(null, { status: 301, headers: { Location: `/exclusao-dados${search}` } });
      },
    },
  },
});
