import { createFileRoute, redirect } from "@tanstack/react-router";
import { requirePermission } from "@/lib/route-guards";

// O módulo "Meu plano" agora vive dentro de Configurações → Plano.
// Mantemos a rota antiga funcionando redirecionando para lá.
export const Route = createFileRoute("/app/meu-plano")({
  beforeLoad: ({ context }) => {
    requirePermission(context, "configuracoes.billing");
    throw redirect({ to: "/app/configuracoes", search: { tab: "plano" } });
  },
  component: () => null,
});
