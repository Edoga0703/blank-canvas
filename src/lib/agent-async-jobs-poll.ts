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
  let consecutiveErrors = 0;

  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, intervalMs));
    let res: {
      status: "pending" | "processing" | "completed" | "failed";
      result: any;
      error: string | null;
    };
    try {
      res = await fetchJob({ data: { jobId } });
      consecutiveErrors = 0;
    } catch (err) {
      consecutiveErrors += 1;
      if (consecutiveErrors >= 3) {
        throw err instanceof Error
          ? err
          : new Error("No se pudo consultar el estado de la respuesta por un error de red.");
      }
      continue;
    }
    if (res.status === "completed" && res.result) {
      return res.result as T;
    }
    if (res.status === "failed") {
      throw new Error(res.error || "No se pudo obtener respuesta de la IA.");
    }
  }

  throw new Error("La respuesta sigue procesándose en el servidor. Recarga en unos segundos para verla.");
}
