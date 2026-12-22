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

function zonedDateTimeToUtcMs(dateStr: string, minutesFromMidnight: number, timeZone: string): number {
  const [y, mo, d] = dateStr.split("-").map(Number);
  const h = Math.floor(minutesFromMidnight / 60);
  const mi = minutesFromMidnight % 60;
  const utcGuess = Date.UTC(y, mo - 1, d, h, mi, 0, 0);
  try {
    const fmt = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    const parts = Object.fromEntries(fmt.formatToParts(new Date(utcGuess)).map((p) => [p.type, p.value]));
    const zonedAsUtc = Date.UTC(
      Number(parts.year),
      Number(parts.month) - 1,
      Number(parts.day),
      Number(parts.hour) % 24,
      Number(parts.minute),
      Number(parts.second),
    );
    const offsetMs = zonedAsUtc - utcGuess;
    return utcGuess - offsetMs;
  } catch {
    return utcGuess;
  }
}

export const agendaTools: ToolDefinition[] = [
  {
    name: "list_appointments",
    title: "Listar citas de agenda",
    description:
      "Lista citas (mensagem_agendada tipo='compromisso') y tipos de cita (agenda_tipo) filtrables por rango de fechas, status o lead (card_id).",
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
        .from("mensagem_agendada")
        .select("id, card_id, titulo, numero, nome_lead, agendado_para, fim_em, duracao_min, status, google_event_id, created_at")
        .eq("company_id", ctx.companyId)
        .eq("tipo", "compromisso")
        .gte("agendado_para", fromIso)
        .lte("agendado_para", toIso)
        .order("agendado_para", { ascending: true })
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
      const appointments = ((items ?? []) as any[]).map((row) => ({
        ...row,
        inicio: row.agendado_para,
        fim:
          row.fim_em ||
          (row.agendado_para
            ? new Date(new Date(row.agendado_para).getTime() + (Number(row.duracao_min) || 30) * 60_000).toISOString()
            : null),
      }));
      return { ok: true, count: appointments.length, appointments, appointment_types: types ?? [] };
    },
  },
  {
    name: "check_appointment_availability",
    title: "Consultar horarios disponibles en agenda",
    description:
      "Calcula horarios libres para una fecha YYYY-MM-DD cruzando agenda_disponibilidade, agenda_bloqueio y citas existentes en mensagem_agendada.",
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
      const weekday = new Date(`${dateStr}T12:00:00.000Z`).getUTCDay();

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const [{ data: rules }, { data: anyCompanyRule }] = await Promise.all([
        (supabaseAdmin as any)
          .from("agenda_disponibilidade")
          .select("weekday, start_time, end_time, interval_start, interval_end, timezone, duracao_padrao_min, folga_min")
          .eq("company_id", ctx.companyId)
          .eq("weekday", weekday)
          .eq("ativo", true)
          .limit(5),
        (supabaseAdmin as any)
          .from("agenda_disponibilidade")
          .select("timezone, duracao_padrao_min")
          .eq("company_id", ctx.companyId)
          .limit(1)
          .maybeSingle(),
      ]);

      const rule = (rules ?? [])[0];
      const timeZone = String(rule?.timezone || anyCompanyRule?.timezone || "America/Sao_Paulo");
      if (!rule && anyCompanyRule) {
        const durMinClosed = Math.max(
          10,
          Math.min(240, Math.floor(Number(args.duration_min ?? anyCompanyRule?.duracao_padrao_min ?? 30) || 30)),
        );
        return {
          ok: true,
          date: dateStr,
          timezone: timeZone,
          duration_min: durMinClosed,
          closed: true,
          available_count: 0,
          slots: [],
        };
      }
      const dayStartMs = zonedDateTimeToUtcMs(dateStr, 0, timeZone);
      const dayEndMs = zonedDateTimeToUtcMs(dateStr, 24 * 60, timeZone) - 1;
      const dayStartIso = new Date(dayStartMs).toISOString();
      const dayEndIso = new Date(dayEndMs).toISOString();
      // Margen de 24h atrás para detectar citas que empezaron antes de medianoche o sin fim_em
      const windowStartIso = new Date(dayStartMs - 12 * 3600_000).toISOString();

      const [{ data: blocks }, { data: booked }] = await Promise.all([
        (supabaseAdmin as any)
          .from("agenda_bloqueio")
          .select("inicio, fim, motivo")
          .eq("company_id", ctx.companyId)
          .lte("inicio", dayEndIso)
          .gte("fim", dayStartIso),
        (supabaseAdmin as any)
          .from("mensagem_agendada")
          .select("agendado_para, fim_em, duracao_min, status")
          .eq("company_id", ctx.companyId)
          .eq("tipo", "compromisso")
          .neq("status", "cancelado")
          .lte("agendado_para", dayEndIso)
          .gte("agendado_para", windowStartIso),
      ]);

      const durMin = Math.max(10, Math.min(240, Math.floor(Number(args.duration_min ?? rule?.duracao_padrao_min ?? 30) || 30)));
      const gapMin = Math.max(0, Math.min(60, Number(rule?.folga_min ?? 0)));
      const startMin = rule?.start_time ? hhmmToMinutes(rule.start_time) : 9 * 60;
      const endMin = rule?.end_time ? hhmmToMinutes(rule.end_time) : 18 * 60;
      const breakStart = rule?.interval_start ? hhmmToMinutes(rule.interval_start) : null;
      const breakEnd = rule?.interval_end ? hhmmToMinutes(rule.interval_end) : null;

      const busy = [
        ...(blocks ?? []).map((b: any) => ({
          start: new Date(b.inicio).getTime(),
          end: new Date(b.fim).getTime(),
        })),
        ...(booked ?? []).map((b: any) => {
          const s = new Date(b.agendado_para).getTime();
          const e = b.fim_em ? new Date(b.fim_em).getTime() : s + (Number(b.duracao_min) || 30) * 60_000;
          return { start: s, end: e };
        }),
      ];

      const slots: Array<{ start_iso: string; end_iso: string }> = [];
      for (let m = startMin; m + durMin <= endMin; m += durMin + gapMin) {
        if (breakStart !== null && breakEnd !== null && m < breakEnd && m + durMin > breakStart) continue;
        const sMs = zonedDateTimeToUtcMs(dateStr, m, timeZone);
        const eMs = sMs + durMin * 60_000;
        const overlaps = busy.some((b) => sMs < b.end && eMs > b.start);
        if (!overlaps) {
          slots.push({ start_iso: new Date(sMs).toISOString(), end_iso: new Date(eMs).toISOString() });
        }
      }

      return {
        ok: true,
        date: dateStr,
        timezone: timeZone,
        duration_min: durMin,
        available_count: slots.length,
        slots: slots.slice(0, 40),
      };
    },
  },
  {
    name: "create_appointment",
    title: "Crear cita en agenda",
    description:
      "Crea una cita en mensagem_agendada (tipo='compromisso') verificando solapamiento con citas existentes. Requiere scope agenda:write.",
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
        numero: { type: "string", description: "Teléfono opcional del contacto (si no se envía, se intenta resolver desde card_id)." },
        nome_lead: { type: "string", description: "Nombre opcional del contacto." },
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
      const duracaoMin = Math.max(5, Math.round((end.getTime() - start.getTime()) / 60_000));

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

      const windowStartIso = new Date(start.getTime() - 12 * 3600_000).toISOString();
      const [{ data: candidates }, { data: blockConflicts }] = await Promise.all([
        (supabaseAdmin as any)
          .from("mensagem_agendada")
          .select("id, titulo, agendado_para, fim_em, duracao_min, status")
          .eq("company_id", ctx.companyId)
          .eq("tipo", "compromisso")
          .neq("status", "cancelado")
          .lt("agendado_para", end.toISOString())
          .gte("agendado_para", windowStartIso)
          .limit(50),
        (supabaseAdmin as any)
          .from("agenda_bloqueio")
          .select("id, inicio, fim, motivo")
          .eq("company_id", ctx.companyId)
          .lt("inicio", end.toISOString())
          .gt("fim", start.toISOString())
          .limit(1),
      ]);

      const blockHit = (blockConflicts ?? [])[0];
      if (blockHit) {
        throw new Error(
          `Horario bloqueado en agenda${blockHit.motivo ? ` (${blockHit.motivo})` : ""}: ${blockHit.inicio} - ${blockHit.fim}.`,
        );
      }

      const conflict = ((candidates ?? []) as any[]).find((c) => {
        const cStart = new Date(c.agendado_para).getTime();
        const cEnd = c.fim_em ? new Date(c.fim_em).getTime() : cStart + (Number(c.duracao_min) || 30) * 60_000;
        return start.getTime() < cEnd && end.getTime() > cStart;
      });

      if (conflict) {
        throw new Error(
          `Horario ocupado por la cita '${conflict.titulo || "Sin título"}' (${conflict.agendado_para} - ${conflict.fim_em || ""}).`,
        );
      }

      const cardId = typeof args.card_id === "string" && args.card_id.trim() ? args.card_id.trim() : null;
      let numero = typeof args.numero === "string" && args.numero.trim() ? args.numero.trim() : "";
      let nomeLead = typeof args.nome_lead === "string" && args.nome_lead.trim() ? args.nome_lead.trim() : null;

      if (cardId) {
        const { data: card } = await (supabaseAdmin as any)
          .from("crm_cards")
          .select("id, numero, nome")
          .eq("company_id", ctx.companyId)
          .eq("id", cardId)
          .maybeSingle();
        if (!card) throw new Error("Lead (card_id) no encontrado en esta empresa.");
        if (!numero && card.numero) numero = String(card.numero).trim();
        if (!nomeLead && card.nome) nomeLead = String(card.nome).trim();
      }
      if (!numero) numero = "sem-numero";

      const insertPayload: any = {
        company_id: ctx.companyId,
        tipo: "compromisso",
        origem: "ai_gateway",
        titulo,
        mensagem: titulo,
        numero,
        nome_lead: nomeLead,
        card_id: cardId,
        agendado_para: start.toISOString(),
        fim_em: end.toISOString(),
        duracao_min: duracaoMin,
        status: (() => {
          const allowed = ["agendado", "confirmado", "concluido", "cancelado"];
          const s = typeof args.status === "string" && args.status.trim() ? args.status.trim() : "agendado";
          if (!allowed.includes(s)) throw new Error(`status inválido: usa ${allowed.join(", ")}.`);
          return s;
        })(),
        created_by: ctx.userId,
      };

      const { data, error } = await (supabaseAdmin as any)
        .from("mensagem_agendada")
        .insert(insertPayload)
        .select("id, card_id, titulo, numero, nome_lead, agendado_para, fim_em, duracao_min, status, created_at")
        .single();

      if (error) throw new Error(`Error al crear cita: ${error.message}`);
      return {
        ok: true,
        appointment: {
          ...data,
          inicio: data.agendado_para,
          fim: data.fim_em,
        },
      };
    },
  },
  {
    name: "update_appointment_status",
    title: "Actualizar o cancelar cita",
    description:
      "Actualiza status, título o reprograma horario de una cita existente en mensagem_agendada. Requiere scope agenda:write.",
    category: "agenda",
    scope: "agenda:write",
    risk: "write",
    inputSchema: {
      type: "object",
      properties: {
        appointment_id: { type: "string", description: "UUID de la cita en mensagem_agendada." },
        status: {
          type: "string",
          enum: ["agendado", "confirmado", "concluido", "cancelado"],
          description: "agendado | confirmado | concluido | cancelado",
        },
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
      const patch: any = {};
      if (typeof args.status === "string" && args.status.trim()) {
        const allowedStatuses = ["agendado", "confirmado", "concluido", "cancelado"];
        const nextStatus = args.status.trim();
        if (!allowedStatuses.includes(nextStatus)) {
          throw new Error(`status inválido: usa ${allowedStatuses.join(", ")}.`);
        }
        patch.status = nextStatus;
        if (nextStatus === "cancelado") patch.cancelado_em = new Date().toISOString();
        if (nextStatus === "concluido") patch.concluido_em = new Date().toISOString();
      }
      if (typeof args.titulo === "string" && args.titulo.trim()) {
        const t = args.titulo.trim().slice(0, 180);
        patch.titulo = t;
        patch.mensagem = t;
      }
      const hasTimeChange = Boolean(args.inicio_iso || args.fim_iso);
      const parsedStart = args.inicio_iso ? parseIsoOrThrow(args.inicio_iso, "inicio_iso") : null;
      const parsedEnd = args.fim_iso ? parseIsoOrThrow(args.fim_iso, "fim_iso") : null;

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

      if (hasTimeChange) {
        const { data: existingAppt } = await (supabaseAdmin as any)
          .from("mensagem_agendada")
          .select("id, agendado_para, fim_em, duracao_min, status")
          .eq("company_id", ctx.companyId)
          .eq("id", id)
          .eq("tipo", "compromisso")
          .maybeSingle();
        if (!existingAppt) throw new Error("Cita no encontrada en esta empresa.");

        const prevDurMin = Math.max(5, Number(existingAppt.duracao_min) || 30);
        const effStart = parsedStart ?? new Date(existingAppt.agendado_para);
        const effEnd =
          parsedEnd ??
          (parsedStart
            ? new Date(effStart.getTime() + prevDurMin * 60_000)
            : existingAppt.fim_em
              ? new Date(existingAppt.fim_em)
              : new Date(effStart.getTime() + prevDurMin * 60_000));

        const diffMin = Math.round((effEnd.getTime() - effStart.getTime()) / 60_000);
        if (diffMin <= 0) throw new Error("fim_iso debe ser posterior a inicio_iso.");

        const effectiveStatus = patch.status ?? existingAppt.status;
        if (effectiveStatus !== "cancelado") {
          const windowStartIso = new Date(effStart.getTime() - 12 * 3600_000).toISOString();
          const [{ data: candidates }, { data: blockConflicts }] = await Promise.all([
            (supabaseAdmin as any)
              .from("mensagem_agendada")
              .select("id, titulo, agendado_para, fim_em, duracao_min, status")
              .eq("company_id", ctx.companyId)
              .eq("tipo", "compromisso")
              .neq("id", id)
              .neq("status", "cancelado")
              .lt("agendado_para", effEnd.toISOString())
              .gte("agendado_para", windowStartIso)
              .limit(50),
            (supabaseAdmin as any)
              .from("agenda_bloqueio")
              .select("id, inicio, fim, motivo")
              .eq("company_id", ctx.companyId)
              .lt("inicio", effEnd.toISOString())
              .gt("fim", effStart.toISOString())
              .limit(1),
          ]);

          const blockHit = (blockConflicts ?? [])[0];
          if (blockHit) {
            throw new Error(
              `Horario bloqueado en agenda${blockHit.motivo ? ` (${blockHit.motivo})` : ""}: ${blockHit.inicio} - ${blockHit.fim}.`,
            );
          }

          const conflict = ((candidates ?? []) as any[]).find((c) => {
            const cStart = new Date(c.agendado_para).getTime();
            const cEnd = c.fim_em ? new Date(c.fim_em).getTime() : cStart + (Number(c.duracao_min) || 30) * 60_000;
            return effStart.getTime() < cEnd && effEnd.getTime() > cStart;
          });
          if (conflict) {
            throw new Error(
              `Horario ocupado por la cita '${conflict.titulo || "Sin título"}' (${conflict.agendado_para} - ${conflict.fim_em || ""}).`,
            );
          }
        }

        patch.agendado_para = effStart.toISOString();
        patch.fim_em = effEnd.toISOString();
        patch.duracao_min = diffMin;
      }

      if (Object.keys(patch).length === 0) throw new Error("Debes enviar al menos un campo para actualizar.");
      patch.updated_at = new Date().toISOString();

      const { data, error } = await (supabaseAdmin as any)
        .from("mensagem_agendada")
        .update(patch)
        .eq("company_id", ctx.companyId)
        .eq("id", id)
        .eq("tipo", "compromisso")
        .select("id, card_id, titulo, numero, nome_lead, agendado_para, fim_em, duracao_min, status")
        .maybeSingle();

      if (error) throw new Error(`Error al actualizar cita: ${error.message}`);
      if (!data) throw new Error("Cita no encontrada en esta empresa.");
      return {
        ok: true,
        appointment: {
          ...data,
          inicio: data.agendado_para,
          fim: data.fim_em,
        },
      };
    },
  },
];
