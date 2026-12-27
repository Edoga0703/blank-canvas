/**
 * Helpers puros e testáveis para o Inbox de Conversas e pollers do CRM.
 * Sem dependências de React/Supabase para permitir testes unitários rápidos.
 */

export interface BasicChatMsg {
  id: string;
  numero: string;
  direcao: string;
  texto?: string | null;
  midia_tipo?: string | null;
  midia_url?: string | null;
  created_at: string;
}

/**
 * Aplica jitter aleatório (±ratio) em intervalos de polling para evitar
 * tempestades de requisições sincronizadas ("thundering herd") a 500 usuários.
 */
export function withJitter(baseMs: number, ratio = 0.15, randomFn: () => number = Math.random): number {
  const safeBase = Math.max(250, baseMs);
  const delta = safeBase * Math.max(0, Math.min(0.5, ratio));
  const offset = (randomFn() * 2 - 1) * delta;
  return Math.max(250, Math.round(safeBase + offset));
}

/**
 * Compara timestamps em ordem decrescente (mais recente primeiro).
 * Fast-path lexicográfico para strings ISO-8601 UTC de mesmo formato;
 * fallback seguro para Date.parse caso haja offsets de timezone distintos.
 */
export function compareIsoDesc(a?: string | null, b?: string | null): number {
  const sa = a ?? "";
  const sb = b ?? "";
  if (sa === sb) return 0;
  // Ambos ISO terminando em Z com mesmo comprimento (ex.: mesma precisão de frações): comparação direta O(1)
  if (sa.length >= 20 && sa.length === sb.length && sa.endsWith("Z") && sb.endsWith("Z")) {
    return sb > sa ? 1 : -1;
  }
  const ta = Date.parse(sa) || 0;
  const tb = Date.parse(sb) || 0;
  return tb - ta;
}

/**
 * Insere uma mensagem em uma lista já ordenada por created_at DESC
 * sem re-ordenar o array inteiro (O(1) no caso comum de mensagem mais recente).
 * Faz deduplicação por `id`.
 */
export function insertMessageSorted<T extends { id: string; created_at: string }>(
  list: T[],
  incoming: T,
): T[] {
  if (list.some((x) => x.id === incoming.id)) return list;
  if (list.length === 0) return [incoming];
  // Caso comum (99%): mensagem nova é mais recente ou igual à primeira da lista
  if (compareIsoDesc(incoming.created_at, list[0].created_at) <= 0) {
    return [incoming, ...list];
  }
  // Inserção binária/linear para mensagens fora de ordem
  const next = list.slice();
  let idx = next.length;
  for (let i = 1; i < next.length; i++) {
    if (compareIsoDesc(incoming.created_at, next[i].created_at) <= 0) {
      idx = i;
      break;
    }
  }
  next.splice(idx, 0, incoming);
  return next;
}

/**
 * Reconcilia uma mensagem real recebida via Realtime contra mensagens otimistas (`tmp-*`):
 * - Deduplica por `id`.
 * - Remove APENAS 1 mensagem otimista correspondente (mesmo numero + direcao e texto/mídia compatível),
 *   evitando apagar outros envios rápidos em rajada (`tmp-2`, `tmp-3`).
 * - Revoga `blob:` URL do otimista removido.
 * - Insere a mensagem real na posição correta em ordem DESC.
 */
export function reconcileOptimisticMessage<T extends BasicChatMsg>(
  list: T[],
  incoming: T,
  revokeBlobUrl: (url: string) => void = (u) => {
    try {
      if (typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
        URL.revokeObjectURL(u);
      }
    } catch {
      /* noop */
    }
  },
): T[] {
  if (list.some((x) => x.id === incoming.id)) return list;

  // Encontra o índice do otimista mais antigo (final da lista DESC) que casa com `incoming`
  let matchIdx = -1;
  for (let i = list.length - 1; i >= 0; i--) {
    const x = list[i];
    if (!x.id.startsWith("tmp-")) continue;
    if (x.numero !== incoming.numero || x.direcao !== incoming.direcao) continue;

    const sameText = Boolean(x.texto && incoming.texto && x.texto === incoming.texto);
    const sameMedia = Boolean(x.midia_tipo && incoming.midia_tipo && x.midia_tipo === incoming.midia_tipo);
    const bothEmptyText = !x.texto && !incoming.texto && !x.midia_tipo && !incoming.midia_tipo;
    if (sameText || sameMedia || bothEmptyText) {
      matchIdx = i;
      break;
    }
  }

  let base = list;
  if (matchIdx >= 0) {
    const dropped = list[matchIdx];
    if (dropped.midia_url?.startsWith("blob:")) {
      revokeBlobUrl(dropped.midia_url);
    }
    base = [...list.slice(0, matchIdx), ...list.slice(matchIdx + 1)];
  }

  return insertMessageSorted(base, incoming);
}

/**
 * Janela deslizante de memória para sessões longas (8h+):
 * - Mantém até `maxActive` mensagens mais recentes da conversa ativa.
 * - Para conversas inativas, mantém até `maxPerInactive` mensagens mais recentes (default: 1,
 *   garantindo que o preview da lista lateral nunca suma).
 * - Retorna `droppedNumeros` (conversas que perderam histórico antigo) para que o Inbox
 *   remova esses números de `loadedThreads` e recarregue sob demanda ao reabri-las.
 */
export function pruneMessagesMemory<T extends { numero: string; created_at: string }>(
  list: T[],
  activeNumero: string | null,
  maxActive = 250,
  maxPerInactive = 1,
  triggerThreshold = 600,
): { pruned: T[]; droppedNumeros: string[]; didPrune: boolean } {
  if (list.length <= triggerThreshold) {
    return { pruned: list, droppedNumeros: [], didPrune: false };
  }

  const activeCount = { n: 0 };
  const inactiveCounts = new Map<string, number>();
  const droppedSet = new Set<string>();
  const pruned: T[] = [];

  for (const m of list) {
    if (activeNumero && m.numero === activeNumero) {
      if (activeCount.n < maxActive) {
        activeCount.n++;
        pruned.push(m);
      } else {
        droppedSet.add(m.numero);
      }
    } else {
      const c = inactiveCounts.get(m.numero) ?? 0;
      if (c < maxPerInactive) {
        inactiveCounts.set(m.numero, c + 1);
        pruned.push(m);
      } else {
        droppedSet.add(m.numero);
      }
    }
  }

  return {
    pruned,
    droppedNumeros: Array.from(droppedSet),
    didPrune: pruned.length < list.length,
  };
}

/**
 * Aplica em lote eventos INSERT e UPDATE recebidos via Realtime sobre a lista de mensagens.
 * - Ignora UPDATEs cujo `id` não está carregado em memória (evita re-renders fantasmas em recibos).
 * - Ignora UPDATEs sem mudança real de valores (shallow compare por chave).
 * - Preserva a referência exata do array `list` quando nada mudou (0 re-renders).
 */
export function applyMessageUpdatesBatch<T extends BasicChatMsg>(
  list: T[],
  inserts: T[],
  updates: Array<Partial<T> & { id: string }>,
): T[] {
  let next = list;

  for (const ins of inserts) {
    next = reconcileOptimisticMessage(next, ins);
  }

  if (updates.length === 0) return next;

  let cloned = next !== list;
  const idxById = new Map<string, number>();
  for (let i = 0; i < next.length; i++) {
    idxById.set(next[i].id, i);
  }

  for (const upd of updates) {
    const idx = idxById.get(upd.id);
    if (idx === undefined) continue;
    const cur = next[idx];
    let changed = false;
    for (const k of Object.keys(upd) as Array<keyof T>) {
      if (upd[k] !== undefined && cur[k] !== upd[k]) {
        changed = true;
        break;
      }
    }
    if (!changed) continue;
    if (!cloned) {
      next = next.slice();
      cloned = true;
    }
    next[idx] = { ...cur, ...upd };
  }

  return next;
}

export type CardBatchOp<T extends Record<string, any>> =
  | { type: "upsert"; row: T }
  | { type: "delete"; id?: string | null; numero?: string | null };

/**
 * Aplica em ordem cronológica eventos UPSERT e DELETE de `crm_cards` recebidos via Realtime.
 * - Preserva a ordem exata de chegada (evita ressuscitar um card se UPDATE + DELETE chegam no mesmo lote de 80 ms).
 * - Evita clonar o mapa inteiro quando um UPDATE não altera nenhum campo já armazenado.
 * - Preserva a referência exata de `prev` quando nada mudou (0 re-renders).
 */
export function applyCardUpdatesBatch<T extends Record<string, any>>(
  prev: Record<string, T>,
  ops: Array<CardBatchOp<T>>,
): Record<string, T> {
  if (ops.length === 0) return prev;
  let next: Record<string, T> | null = null;
  const getTarget = () => {
    if (!next) next = { ...prev };
    return next;
  };

  for (const op of ops) {
    const current = next ?? prev;
    if (op.type === "delete") {
      if (op.numero && current[op.numero]) {
        delete getTarget()[op.numero];
      } else if (op.id) {
        for (const [k, v] of Object.entries(current)) {
          if (v?.id === op.id) {
            delete getTarget()[k];
          }
        }
      }
      continue;
    }

    const row = op.row;
    const key = row?.numero;
    if (!key) continue;
    const old = current[key];
    if (old) {
      let changed = false;
      for (const k of Object.keys(row)) {
        if (old[k] !== row[k]) {
          changed = true;
          break;
        }
      }
      if (!changed) continue;
    }
    getTarget()[key] = old ? { ...old, ...row } : row;
  }

  return next ?? prev;
}

/**
 * Retorna o `created_at` da mensagem de entrada MAIS RECENTE do thread ativo
 * (ordenado cronologicamente ASC), respeitando a instância de envio quando aplicável.
 * Quando `strictInstance` é true (ex.: linha alternativa selecionada), exige `m.instance_id === activeInstanceId`.
 */
export function findLatestIncomingMessageAt<
  T extends { direcao: string; created_at: string; instance_id?: string | null },
>(threadAsc: T[], activeInstanceId: string | null, strictInstance = false): string | null {
  for (let i = threadAsc.length - 1; i >= 0; i--) {
    const m = threadAsc[i];
    if (m.direcao !== "entrada") continue;
    if (!activeInstanceId) return m.created_at;
    if (strictInstance) {
      if (m.instance_id === activeInstanceId) return m.created_at;
    } else if (!m.instance_id || m.instance_id === activeInstanceId) {
      return m.created_at;
    }
  }
  return null;
}
