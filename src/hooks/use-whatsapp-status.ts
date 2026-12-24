import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { checkWhatsappStatus } from "@/lib/whatsapp.functions";
import { supabase } from "@/integrations/supabase/client";
import { useLanguage } from "@/lib/i18n/context";
import { withJitter } from "@/lib/conversas-helpers";

type Status = "connected" | "connecting" | "disconnected" | "unknown";

const VISIBILITY_COOLDOWN_MS = 15_000;

export function useWhatsappStatus(intervalMs = 60000) {
  const check = useServerFn(checkWhatsappStatus);
  const { tr } = useLanguage();
  const trRef = useRef(tr);
  trRef.current = tr;
  const [status, setStatus] = useState<Status>("unknown");
  const prevRef = useRef<Status>("unknown");
  const toastIdRef = useRef<string | number | null>(null);
  const lastRunAtRef = useRef(0);
  const inflightRef = useRef(false);

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | null = null;

    async function run(respectCooldown = false) {
      if (typeof document !== "undefined" && document.hidden) return;
      if (inflightRef.current) return;
      const now = Date.now();
      if (respectCooldown && now - lastRunAtRef.current < VISIBILITY_COOLDOWN_MS) return;

      inflightRef.current = true;
      lastRunAtRef.current = now;
      try {
        // sem sessão ativa não há bearer token: evita 401 no server fn
        const { data } = await supabase.auth.getSession();
        if (!data.session) return;
        const r = await check({ data: { instanceName: null } });
        if (!alive) return;
        const next = ((r.status as Status) || "disconnected") as Status;
        setStatus(next);

        const prev = prevRef.current;
        // Notifica transições relevantes
        if (prev !== next) {
          if (next === "disconnected" && prev !== "unknown") {
            toastIdRef.current = toast.error(
              trRef.current("WhatsApp desconectado", "WhatsApp desconectado", "WhatsApp disconnected"),
              {
                description: trRef.current(
                  "Verifica el teléfono (internet/batería) y reconecta en Conexión.",
                  "Verifique o celular (internet/bateria) e reconecte em Conexão.",
                  "Check your phone (internet/battery) and reconnect in Connection.",
                ),
                duration: Infinity,
                id: "wpp-disconnected",
              },
            );
          } else if (next === "connected" && prev === "disconnected") {
            if (toastIdRef.current) toast.dismiss(toastIdRef.current);
            toastIdRef.current = null;
            toast.success(
              trRef.current("WhatsApp reconectado", "WhatsApp reconectado", "WhatsApp reconnected"),
            );
          }
          prevRef.current = next;
        }
      } catch {
        // erro transitório: NÃO derruba o status
      } finally {
        inflightRef.current = false;
      }
    }

    function scheduleNext() {
      if (!alive) return;
      timer = setTimeout(() => {
        void run(false).finally(() => {
          scheduleNext();
        });
      }, withJitter(intervalMs));
    }

    void run(false).finally(() => {
      scheduleNext();
    });

    const onVis = () => {
      if (!document.hidden) void run(true);
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [check, intervalMs]);

  return status;
}
