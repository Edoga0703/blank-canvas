import { safeTokenEqual } from "./public-security.server";

function matches(a: string, b: string): boolean {
  return safeTokenEqual(a, b);
}

/**
 * Autorização compartilhada para endpoints /api/public/hooks/* chamados por pg_cron.
 * Confirma exclusivamente os headers `x-cron-secret` ou `Authorization: Bearer`
 * contra CRON_SECRET obrigatório configurado no ambiente do servidor.
 */
export function assertCronRequest(request: Request): Response | null {
  const authHeader = request.headers.get("authorization") ?? "";
  const bearer = authHeader.replace(/^Bearer\s+/i, "").trim();
  const cronHeader = (request.headers.get("x-cron-secret") ?? "").trim();
  const provided = cronHeader || bearer;

  const cronSecret = (process.env.CRON_SECRET || "").trim();

  if (!cronSecret) {
    return new Response(JSON.stringify({ ok: false, error: "CRON_SECRET não configurado no servidor" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }

  if (provided && matches(provided, cronSecret)) {
    return null;
  }

  return new Response(JSON.stringify({ ok: false, error: "Unauthorized" }), {
    status: 401,
    headers: { "Content-Type": "application/json" },
  });
}

