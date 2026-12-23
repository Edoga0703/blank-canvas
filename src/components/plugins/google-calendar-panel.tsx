import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  startGoogleOAuth,
  disconnectGoogle,
  getGoogleStatus,
  listGoogleCalendars,
  setGoogleCalendar,
  testGoogleCalendar,
  syncGoogleNow,
  startCalendarSync,
} from "@/lib/google.functions";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { Loader2, RefreshCw, LinkIcon, Unlink, CalendarCheck, RotateCw } from "lucide-react";
import { useLanguage } from "@/lib/i18n/context";
import { useConfirmDialog } from "@/components/ui/confirm-dialog";

type Status = {
  configured: boolean;
  conectado: boolean;
  email: string | null;
  calendarId: string | null;
  ultimaSync?: string | null;
  precisaReconectar?: boolean;
};
type Cal = { id: string; summary: string; primary: boolean };

export function GoogleCalendarPanel() {
  const { tr, localeCode } = useLanguage();
  const { confirm: confirmDialog, ConfirmModal } = useConfirmDialog();
  const status = useServerFn(getGoogleStatus);
  const start = useServerFn(startGoogleOAuth);
  const disconnect = useServerFn(disconnectGoogle);
  const listCals = useServerFn(listGoogleCalendars);
  const setCal = useServerFn(setGoogleCalendar);
  const test = useServerFn(testGoogleCalendar);
  const syncNow = useServerFn(syncGoogleNow);
  const startSync = useServerFn(startCalendarSync);

  const [st, setSt] = useState<Status | null>(null);
  const [cals, setCals] = useState<Cal[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const popupIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    return () => {
      if (popupIntervalRef.current) {
        clearInterval(popupIntervalRef.current);
        popupIntervalRef.current = null;
      }
    };
  }, []);

  async function load() {
    setLoading(true);
    try {
      const s = (await status()) as Status;
      setSt(s);
      if (s.conectado) {
        const r: any = await listCals();
        if (r.ok) setCals(r.items);
      } else setCals([]);
    } catch (e: any) {
      toast.error(e?.message || tr("Error al cargar el estado", "Erro ao carregar status", "Error loading status"));
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { void load(); }, []);

  async function conectar() {
    setBusy("connect");
    try {
      const r: any = await start();
      if (!r.ok) return toast.error(r.error);
      
      // Calculate popup size and position
      const width = 500;
      const height = 600;
      const left = window.screen.width / 2 - width / 2;
      const top = window.screen.height / 2 - height / 2;
      
      const popup = window.open(
        r.url,
        "google-oauth",
        `width=${width},height=${height},top=${top},left=${left},status=no,menubar=no,toolbar=no`
      );

      if (popup) {
        if (popupIntervalRef.current) clearInterval(popupIntervalRef.current);
        popupIntervalRef.current = setInterval(() => {
          if (popup.closed) {
            if (popupIntervalRef.current) {
              clearInterval(popupIntervalRef.current);
              popupIntervalRef.current = null;
            }
            void load();
          }
        }, 1000);
      } else {
        // If popup blocked, fallback to direct redirect
        window.location.href = r.url;
      }
    } catch (e: any) { toast.error(e?.message || tr("Error", "Erro", "Error")); }
    finally { setBusy(null); }
  }

  async function desconectar() {
    const ok = await confirmDialog({
      title: tr("¿Desconectar Google Calendar?", "Desconectar o Google Agenda?", "Disconnect Google Calendar?"),
      description: tr(
        "Se detendrá la sincronización de citas con Google Calendar para esta empresa.",
        "Desconectar o Google Agenda desta empresa?",
        "Event syncing with Google Calendar will stop for this company.",
      ),
      confirmLabel: tr("Desconectar", "Desconectar", "Disconnect"),
      destructive: true,
    });
    if (!ok) return;
    setBusy("disconnect");
    try { await disconnect(); toast.success(tr("Desconectado", "Desconectado", "Disconnected")); await load(); }
    catch (e: any) { toast.error(e?.message || tr("Error", "Erro", "Error")); }
    finally { setBusy(null); }
  }

  async function escolher(id: string) {
    setBusy("cal");
    try {
      await setCal({ data: { calendarId: id } });
      setSt((p) => (p ? { ...p, calendarId: id } : p));
      toast.success(tr("Calendario seleccionado", "Agenda selecionada", "Calendar selected"));
    } catch (e: any) { toast.error(e?.message || tr("Error", "Erro", "Error")); }
    finally { setBusy(null); }
  }

  async function testar() {
    setBusy("test");
    try {
      const r: any = await test();
      if (r.ok) toast.success(tr("Evento de prueba creado en Google Calendar", "Evento de teste criado no Google Agenda", "Test event created in Google Calendar"));
      else toast.error(r.error);
    } catch (e: any) { toast.error(e?.message || tr("Error", "Erro", "Error")); }
    finally { setBusy(null); }
  }

  async function sincronizar() {
    setBusy("sync");
    try {
      const r: any = await syncNow();
      if (r?.ok) {
        toast.success(
          r.atualizados
            ? tr(
                `${r.atualizados} cita(s) actualizada(s)`,
                `${r.atualizados} compromisso(s) atualizado(s)`,
                `${r.atualizados} event(s) updated`,
              )
            : tr("Todo sincronizado", "Tudo sincronizado", "All synced"),
        );
        await startSync().catch(() => {});
        await load();
      } else toast.error(r?.error || tr("Error en la sincronización", "Falha na sincronização", "Sync failed"));
    } catch (e: any) { toast.error(e?.message || tr("Error", "Erro", "Error")); }
    finally { setBusy(null); }
  }


  if (loading) {
    return <div className="grid place-items-center py-8"><Loader2 className="size-5 animate-spin text-muted-foreground" /></div>;
  }

  if (st && !st.configured) {
    return (
      <p className="text-sm text-muted-foreground">
        {tr(
          "Credenciales de Google no configuradas en el servidor.",
          "Credenciais do Google não configuradas no servidor.",
          "Google credentials are not configured on the server.",
        )}
      </p>
    );
  }

  return (
    <div className="space-y-4">
      {ConfirmModal}
      <div className="flex items-center gap-2">
        <Badge variant={st?.conectado ? "default" : "secondary"}>
          {st?.conectado
            ? tr("Conectado", "Conectado", "Connected")
            : tr("Desconectado", "Desconectado", "Disconnected")}
        </Badge>
        {st?.email && <span className="text-xs text-muted-foreground truncate">{st.email}</span>}
        <Button type="button" size="sm" variant="ghost" className="ml-auto" onClick={load}>
          <RefreshCw className="size-3.5 mr-1" /> {tr("Actualizar", "Atualizar", "Refresh")}
        </Button>
      </div>

      {st?.conectado ? (
        <>
          <div>
            <Label htmlFor="google-calendar-select" className="text-xs">
              {tr("Calendario de destino", "Agenda destino", "Target calendar")}
            </Label>
            <select
              id="google-calendar-select"
              value={st.calendarId ?? "primary"}
              disabled={busy === "cal"}
              onChange={(e) => escolher(e.target.value)}
              className="mt-1 w-full h-9 rounded-md border border-input bg-background px-2 text-sm"
            >
              {cals.length === 0 && (
                <option value="primary">{tr("Principal", "Principal", "Primary")}</option>
              )}
              {cals.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.summary}
                  {c.primary ? tr(" (principal)", " (principal)", " (primary)") : ""}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="secondary" disabled={busy === "test"} onClick={testar}>
              {busy === "test" ? <Loader2 className="size-3.5 mr-1.5 animate-spin" /> : <CalendarCheck className="size-3.5 mr-1.5" />}
              {tr("Crear evento de prueba", "Criar evento de teste", "Create test event")}
            </Button>
            <Button type="button" size="sm" variant="secondary" disabled={busy === "sync"} onClick={sincronizar}>
              {busy === "sync" ? <Loader2 className="size-3.5 mr-1.5 animate-spin" /> : <RotateCw className="size-3.5 mr-1.5" />}
              {tr("Sincronizar ahora", "Sincronizar agora", "Sync now")}
            </Button>
            <Button type="button" size="sm" variant="outline" className="text-destructive" disabled={busy === "disconnect"} onClick={desconectar}>
              <Unlink className="size-3.5 mr-1.5" /> {tr("Desconectar", "Desconectar", "Disconnect")}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            {tr(
              "Las citas creadas, editadas o eliminadas en el CRM se sincronizan con este calendario, y los cambios hechos en Google vuelven al CRM automáticamente.",
              "Compromissos criados, editados ou excluídos no CRM sincronizam com esta agenda — e alterações feitas no Google voltam para o CRM automaticamente.",
              "Events created, edited, or deleted in the CRM sync with this calendar, and changes made in Google sync back automatically.",
            )}
            {st?.ultimaSync && (
              <>
                {" "}
                {tr("Última sincronización:", "Última sincronização:", "Last sync:")}{" "}
                {new Date(st.ultimaSync).toLocaleString(localeCode)}.
              </>
            )}
          </p>

        </>
      ) : (
        <Button type="button" size="sm" className="w-full" disabled={busy === "connect"} onClick={conectar}>
          {busy === "connect" ? <Loader2 className="size-3.5 mr-1.5 animate-spin" /> : <LinkIcon className="size-3.5 mr-1.5" />}
          {tr("Conectar con Google", "Conectar com Google", "Connect with Google")}
        </Button>
      )}
    </div>
  );
}
