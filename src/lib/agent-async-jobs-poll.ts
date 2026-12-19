// src/lib/agent-async-jobs.client.ts
// Polling ligero en navegador para agent_async_jobs (inmune a cortes HTTP 524 de Cloudflare).

export async function pollAgentAsyncJob<T = any>(
  fetchJob: (args: { data: { jobId: string } }) => Promise<{
    status: "pending" | "processing" | "completed" | "failed";
    result: any;
    error: string | null;
  }>,
  jobId: string,
  options?: { intervalMs?: number; maxWaitMs?: number },
): Promise<T> {
  const intervalMs = options?.intervalMs ?? 2_000;
  const maxWaitMs = options?.maxWaitMs ?? 6 * 60_000;
  const deadline = Date.now() + maxWaitMs;

  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, intervalMs));
    const res = await fetchJob({ data: { jobId } });
    if (res.status === "completed" && res.result) {
      return res.result as T;
    }
    if (res.status === "failed") {
      throw new Error(res.error || "No se pudo obtener respuesta de la IA.");
    }
  }

  throw new Error("La respuesta sigue procesándose en el servidor. Recarga en unos segundos para verla.");
}
