import { createFileRoute, redirect } from "@tanstack/react-router";

const TARGET_PATH = "/comparativo/capiconversa-vs-botconversa";
const TARGET_URL = `https://capiconversa.com${TARGET_PATH}`;

export const Route = createFileRoute("/comparativo/capiversa-vs-botconversa")({
  server: {
    handlers: {
      GET: async () =>
        new Response(null, {
          status: 301,
          headers: {
            Location: TARGET_URL,
            "Cache-Control": "public, max-age=86400",
          },
        }),
    },
  },
  beforeLoad: () => {
    throw redirect({ to: TARGET_PATH, statusCode: 301 });
  },
  component: () => null,
});
