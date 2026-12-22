// src/lib/automations/analytics.server.ts

export interface DailyStatRowInput {
  node_id: string;
  selected_port?: string | null;
  entered_count: number;
  succeeded_count: number;
  failed_count: number;
  waiting_count: number;
}

export interface NodePortMetric {
  count: number;
  pct: number;
}

export interface NodeHeatmapMetric {
  nodeId: string;
  entered: number;
  succeeded: number;
  failed: number;
  waiting: number;
  successRate: number;
  errorRate: number;
  heatLevel: "healthy" | "warning" | "critical";
  ports: Record<string, NodePortMetric>;
}

export function computeNodeHeatmapMetrics(
  rows: DailyStatRowInput[],
): Record<string, NodeHeatmapMetric> {
  const buckets = new Map<
    string,
    {
      entered: number;
      succeeded: number;
      failed: number;
      waiting: number;
      portCounts: Record<string, number>;
    }
  >();

  for (const r of rows || []) {
    const nodeId = String(r.node_id || "").trim();
    if (!nodeId) continue;
    let b = buckets.get(nodeId);
    if (!b) {
      b = { entered: 0, succeeded: 0, failed: 0, waiting: 0, portCounts: {} };
      buckets.set(nodeId, b);
    }
    const entered = Number(r.entered_count || 0);
    const succeeded = Number(r.succeeded_count || 0);
    const failed = Number(r.failed_count || 0);
    const waiting = Number(r.waiting_count || 0);

    b.entered += entered;
    b.succeeded += succeeded;
    b.failed += failed;
    b.waiting += waiting;

    const port = String(r.selected_port || "").trim();
    if (port && port !== "__none__") {
      b.portCounts[port] = (b.portCounts[port] || 0) + (entered > 0 ? entered : succeeded);
    }
  }

  const result: Record<string, NodeHeatmapMetric> = {};

  for (const [nodeId, b] of buckets.entries()) {
    const base = b.entered > 0 ? b.entered : b.succeeded + b.failed + b.waiting;
    const successRate = base > 0 ? Math.round((b.succeeded / base) * 100) : 0;
    const errorRate = base > 0 ? Math.round((b.failed / base) * 100) : 0;
    const heatLevel: "healthy" | "warning" | "critical" =
      errorRate >= 35 ? "critical" : errorRate >= 10 ? "warning" : "healthy";

    const totalPortHits = Object.values(b.portCounts).reduce((acc, v) => acc + v, 0);
    const ports: Record<string, NodePortMetric> = {};
    if (totalPortHits > 0) {
      for (const [portName, count] of Object.entries(b.portCounts)) {
        ports[portName] = {
          count,
          pct: Math.round((count / totalPortHits) * 100),
        };
      }
    }

    result[nodeId] = {
      nodeId,
      entered: base,
      succeeded: b.succeeded,
      failed: b.failed,
      waiting: b.waiting,
      successRate,
      errorRate,
      heatLevel,
      ports,
    };
  }

  return result;
}
