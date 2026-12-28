// src/routes/app/automacoes.tsx
import { createFileRoute, Outlet } from "@tanstack/react-router";
import { requirePermission } from "@/lib/route-guards";

export const Route = createFileRoute("/app/automacoes")({
  beforeLoad: ({ context }) => requirePermission(context, "automacoes.manage"),
  head: () => ({
    meta: [
      { title: "Flujos & Automatizaciones — Capiconversa" },
      { name: "description", content: "Crea flujos visuales y automatizaciones omnicanal (WhatsApp, Instagram, Messenger, Telegram y CRM)." },
      { property: "og:title", content: "Flujos & Automatizaciones — Capiconversa" },
      { property: "og:description", content: "Crea flujos visuales y automatizaciones omnicanal (WhatsApp, Instagram, Messenger, Telegram y CRM)." },
      { name: "theme-color", content: "#050505" },
    ],
  }),
  component: () => <Outlet />,
});
