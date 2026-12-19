import type { ToolDefinition } from "../registry.server";

function parseIsoOrThrow(raw: unknown, label: string): Date {
  const s = String(raw || "").trim();
  const d = new Date(s);
  if (!s || Number.isNaN(d.getTime())) throw new Error(`${label} debe ser una fecha/hora ISO-8601 válida.`);
  return d;
}

function hhmmToMinutes(t: string): number {
  const [h, m] = String(t || "00:00").split(":").map((x) => Number(x) || 0);
  return h * 60 + m;
}

export const agendaTools: ToolDefinition[] = [
  {
    name: "list_appointments",
    title: "Listar citas de agenda",
    description: "Lista citas (agendamento) y tipos de cita (agenda_tipo) filtrables por rango de fechas, status o lead (card_id).",
    category: "agenda",
    scope: "agenda:read",
    risk: "read",
    inputSchema: {
      type: "object",
      properties: {
        from_iso: { type: "string", description: "Inicio del rango ISO-8601 (default ahora)." },
        to_iso: { type: "string", description: "Fin del rango ISO-8601 (default +14 días)." },
        status: { type: "string", description: "Filtro opcional (agendado, confirmado, concluido, cancelado)." },
        card_id: { type: "string", description: "UUID opcional del lead." },
        limit: { type: "number", description: "Máximo 100 (default 50)." },
      },
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const fromIso = args.from_iso ? parseIsoOrThrow(args.from_iso, "from_iso").toISOString() : new Date().toISOString();
      const toIso = args.to_iso
        ? parseIsoOrThrow(args.to_iso, "to_iso").toISOString()
        : new Date(Date.now() + 14 * 86_400_000).toISOString();
      const limit = Math.max(1, Math.min(100, Math.floor(Number(args.limit ?? 50) || 50)));

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

      let q = (supabaseAdmin as any)
        .from("agendamento")
        .select("id, card_id, titulo, inicio, fim, status, google_event_id, created_at")
        .eq("company_id", ctx.companyId)
        .gte("inicio", fromIso)
        .lte("inicio", toIso)
        .order("inicio", { ascending: true })
        .limit(limit);

      if (typeof args.status === "string" && args.status.trim()) q = q.eq("status", args.status.trim());
      if (typeof args.card_id === "string" && args.card_id.trim()) q = q.eq("card_id", args.card_id.trim());

      const [{ data: items, error }, { data: types }] = await Promise.all([
        q,
        (supabaseAdmin as any)
          .from("agenda_tipo")
          .select("id, nome, duracao_padrao_min, ativo")
          .eq("company_id", ctx.companyId)
          .eq("ativo", true)
          .limit(50),
      ]);

      if (error) throw new Error(`Error al listar citas: ${error.message}`);
      return { ok: true, count: (items ?? []).length, appointments: items ?? [], appointment_types: types ?? [] };
    },
  },
  {
    name: "check_appointment_availability",
    title: "Consultar horarios disponibles en agenda",
    description:
      "Calcula horarios libres para una fecha YYYY-MM-DD cruzando agenda_disponibilidade, agenda_bloqueio y citas existentes en agendamento.",
    category: "agenda",
    scope: "agenda:read",
    risk: "read",
    inputSchema: {
      type: "object",
      properties: {
        date: { type: "string", description: "Fecha objetivo en formato YYYY-MM-DD." },
        duration_min: { type: "number", description: "Duración deseada en minutos (default 30)." },
      },
      required: ["date"],
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const dateStr = String(args.date || "").trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) throw new Error("date debe tener formato YYYY-MM-DD.");
      const dayStart = new Date(`${dateStr}T00:00:00.000Z`);
      const dayEnd = new Date(`${dateStr}T23:59:59.999Z`);
      const weekday = dayStart.getUTCDay();

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const [{ data: rules }, { data: blocks }, { data: booked }] = await Promise.all([
        (supabaseAdmin as any)
          .from("agenda_disponibilidade")
          .select("weekday, start_time, end_time, interval_start, interval_end, timezone, duracao_padrao_min, folga_min")
          .eq("company_id", ctx.companyId)
          .eq("weekday", weekday)
          .eq("ativo", true)
          .limit(5),
        (supabaseAdmin as any)
          .from("agenda_bloqueio")
          .select("inicio, fim, motivo")
          .eq("company_id", ctx.companyId)
          .lte("inicio", dayEnd.toISOString())
          .gte("fim", dayStart.toISOString()),
        (supabaseAdmin as any)
          .from("agendamento")
          .select("inicio, fim, status")
          .eq("company_id", ctx.companyId)
          .neq("status", "cancelado")
          .lte("inicio", dayEnd.toISOString())
          .gte("fim", dayStart.toISOString()),
      ]);

      const rule = (rules ?? [])[0];
      const durMin = Math.max(10, Math.min(240, Math.floor(Number(args.duration_min ?? rule?.duracao_padrao_min ?? 30) || 30)));
      const gapMin = Math.max(0, Math.min(60, Number(rule?.folga_min ?? 0)));
      const startMin = rule?.start_time ? hhmmToMinutes(rule.start_time) : 9 * 60;
      const endMin = rule?.end_time ? hhmmToMinutes(rule.end_time) : 18 * 60;
      const breakStart = rule?.interval_start ? hhmmToMinutes(rule.interval_start) : null;
      const breakEnd = rule?.interval_end ? hhmmToMinutes(rule.interval_end) : null;

      const busy = [...(blocks ?? []), ...(booked ?? [])].map((b: any) => ({
        start: new Date(b.inicio).getTime(),
        end: new Date(b.fim).getTime(),
      }));

      const slots: Array<{ start_iso: string; end_iso: string }> = [];
      for (let m = startMin; m + durMin <= endMin; m += durMin + gapMin) {
        if (breakStart !== null && breakEnd !== null && m < breakEnd && m + durMin > breakStart) continue;
        const sMs = dayStart.getTime() + m * 60_000;
        const eMs = sMs + durMin * 60_000;
        const overlaps = busy.some((b) => sMs < b.end && eMs > b.start);
        if (!overlaps) {
          slots.push({ start_iso: new Date(sMs).toISOString(), end_iso: new Date(eMs).toISOString() });
        }
      }

      return {
        ok: true,
        date: dateStr,
        timezone: rule?.timezone ?? "UTC",
        duration_min: durMin,
        available_count: slots.length,
        slots: slots.slice(0, 40),
      };
    },
  },
  {
    name: "create_appointment",
    title: "Crear cita en agenda",
    description: "Crea una cita en agendamento verificando solapamiento con citas existentes. Requiere scope agenda:write.",
    category: "agenda",
    scope: "agenda:write",
    risk: "write",
    inputSchema: {
      type: "object",
      properties: {
        titulo: { type: "string", description: "Título de la cita." },
        inicio_iso: { type: "string", description: "Fecha/hora inicio ISO-8601." },
        fim_iso: { type: "string", description: "Fecha/hora fin ISO-8601 (opcional; default +30 min)." },
        card_id: { type: "string", description: "UUID opcional del lead en crm_cards." },
        status: { type: "string", description: "Default 'agendado'." },
      },
      required: ["titulo", "inicio_iso"],
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const titulo = String(args.titulo || "").trim().slice(0, 180);
      if (!titulo) throw new Error("titulo es obligatorio.");
      const start = parseIsoOrThrow(args.inicio_iso, "inicio_iso");
      const end = args.fim_iso ? parseIsoOrThrow(args.fim_iso, "fim_iso") : new Date(start.getTime() + 30 * 60_000);
      if (end.getTime() <= start.getTime()) throw new Error("fim_iso debe ser posterior a inicio_iso.");

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

      const { data: conflict } = await (supabaseAdmin as any)
        .from("agendamento")
        .select("id, titulo, inicio, fim")
        .eq("company_id", ctx.companyId)
        .neq("status", "cancelado")
        .lt("inicio", end.toISOString())
        .gt("fim", start.toISOString())
        .limit(1)
        .maybeSingle();

      if (conflict) {
        throw new Error(`Horario ocupado por la cita '${conflict.titulo}' (${conflict.inicio} - ${conflict.fim}).`);
      }

      const { data, error } = await (supabaseAdmin as any)
        .from("agendamento")
        .insert({
          company_id: ctx.companyId,
          card_id: typeof args.card_id === "string" && args.card_id.trim() ? args.card_id.trim() : null,
          titulo,
          inicio: start.toISOString(),
          fim: end.toISOString(),
          status: typeof args.status === "string" && args.status.trim() ? args.status.trim() : "agendado",
          created_by: ctx.userId,
        })
        .select("id, card_id, titulo, inicio, fim, status, created_at")
        .single();

      if (error) throw new Error(`Error al crear cita: ${error.message}`);
      return { ok: true, appointment: data };
    },
  },
  {
    name: "update_appointment_status",
    title: "Actualizar o cancelar cita",
    description: "Actualiza status, título o reprograma horario de una cita existente. Requiere scope agenda:write.",
    category: "agenda",
    scope: "agenda:write",
    risk: "write",
    inputSchema: {
      type: "object",
      properties: {
        appointment_id: { type: "string", description: "UUID de la cita en agendamento." },
        status: { type: "string", description: "agendado | confirmado | concluido | cancelado" },
        titulo: { type: "string" },
        inicio_iso: { type: "string" },
        fim_iso: { type: "string" },
      },
      required: ["appointment_id"],
      additionalProperties: false,
    },
    handler: async (ctx, args) => {
      const id = String(args.appointment_id || "").trim();
      if (!id) throw new Error("appointment_id es obligatorio.");
      const patch: Record<string, any> = {};
      if (typeof args.status === "string" && args.status.trim()) patch.status = args.status.trim();
      if (typeof args.titulo === "string" && args.titulo.trim()) patch.titulo = args.titulo.trim().slice(0, 180);
      if (args.inicio_iso) patch.inicio = parseIsoOrThrow(args.inicio_iso, "inicio_iso").toISOString();
      if (args.fim_iso) patch.fim = parseIsoOrThrow(args.fim_iso, "fim_iso").toISOString();
      if (Object.keys(patch).length === 0) throw new Error("Debes enviar al menos un campo para actualizar.");

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data, error } = await (supabaseAdmin as any)
        .from("agendamento")
        .update(patch)
        .eq("company_id", ctx.companyId)
        .eq("id", id)
        .select("id, card_id, titulo, inicio, fim, status")
        .maybeSingle();

      if (error) throw new Error(`Error al actualizar cita: ${error.message}`);
      if (!data) throw new Error("Cita no encontrada en esta empresa.");
      return { ok: true, appointment: data };
    },
  },
];
