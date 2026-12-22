import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2, Search, LogIn, ShieldAlert, ChevronLeft, ChevronRight } from "lucide-react";
import { toast } from "sonner";
import { useLanguage } from "@/lib/i18n/context";
import { listAuthLogs, listAuditLogs } from "@/lib/team.functions";

type Row = {
  id: string;
  user_id: string;
  ip: string | null;
  user_agent: string | null;
  event: string;
  created_at: string;
  nome: string | null;
  email: string | null;
};

type AuditRow = {
  id: string;
  user_id: string | null;
  actor_email: string | null;
  acao: string;
  recurso: string | null;
  detalhes: any;
  ip: string | null;
  user_agent: string | null;
  created_at: string;
  nome: string | null;
  email: string | null;
};

function formatDate(iso: string, locale: string) {
  try { return new Date(iso).toLocaleString(locale); } catch { return iso; }
}
function shortUA(ua: string | null) {
  if (!ua) return "—";
  const m = ua.match(/(Chrome|Firefox|Safari|Edge|Opera)\/[\d.]+/);
  const os = ua.match(/(Windows|Mac OS|Linux|Android|iPhone|iPad)/);
  return [os?.[1], m?.[1]].filter(Boolean).join(" · ") || ua.slice(0, 40);
}

export function LogsTab() {
  const { tr, localeCode } = useLanguage();
  const load = useServerFn(listAuthLogs);
  const loadAudit = useServerFn(listAuditLogs);

  const [subTab, setSubTab] = useState<"auth" | "audit">("auth");
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");

  // Estado da sub-aba Auditoria de ações
  const [auditRows, setAuditRows] = useState<AuditRow[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditTotal, setAuditTotal] = useState(0);
  const [auditPage, setAuditPage] = useState(0);
  const [auditActionFilter, setAuditActionFilter] = useState<string>("all");
  const [auditSearch, setAuditSearch] = useState("");
  const [auditFrom, setAuditFrom] = useState("");
  const [auditTo, setAuditTo] = useState("");
  const PAGE_SIZE = 50;

  async function reload() {
    setLoading(true);
    try { setRows((await load({ data: { limit: 300 } })) as any); }
    catch (e: any) { toast.error(e?.message); }
    finally { setLoading(false); }
  }

  async function reloadAudit(pageOverride?: number) {
    const targetPage = pageOverride ?? auditPage;
    setAuditLoading(true);
    try {
      const acao = auditSearch.trim() || (auditActionFilter !== "all" ? auditActionFilter : undefined);
      const res = await loadAudit({
        data: {
          acao,
          from: auditFrom || undefined,
          to: auditTo || undefined,
          page: targetPage,
          pageSize: PAGE_SIZE,
        },
      });
      setAuditRows((res as any)?.rows ?? []);
      setAuditTotal(Number((res as any)?.total ?? 0));
    } catch (e: any) {
      toast.error(e?.message || tr("Error al cargar la auditoría", "Erro ao carregar auditoria", "Failed to load audit logs"));
    } finally {
      setAuditLoading(false);
    }
  }

  useEffect(() => { void reload(); }, []);
  useEffect(() => {
    if (subTab === "audit") void reloadAudit();
  }, [subTab, auditPage, auditActionFilter, auditFrom, auditTo]);

  const filtered = rows.filter((r) => {
    if (!q) return true;
    const s = q.toLowerCase();
    return (r.nome || "").toLowerCase().includes(s)
      || (r.email || "").toLowerCase().includes(s)
      || (r.ip || "").toLowerCase().includes(s);
  });

  const totalPages = Math.max(1, Math.ceil(auditTotal / PAGE_SIZE));

  return (
    <Tabs value={subTab} onValueChange={(v) => setSubTab(v as "auth" | "audit")} className="space-y-4">
      <TabsList>
        <TabsTrigger value="auth">{tr("Registros de acceso", "Logs de acesso", "Access logs")}</TabsTrigger>
        <TabsTrigger value="audit">{tr("Auditoría de acciones", "Auditoria de ações", "Action audit")}</TabsTrigger>
      </TabsList>

      <TabsContent value="auth" className="space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <h2 className="text-lg font-semibold">{tr("Registros de acceso", "Logs de acesso", "Access logs")}</h2>
            <p className="text-sm text-muted-foreground">
              {tr("Historial de inicios de sesión de los miembros en esta empresa.", "Histórico de logins dos membros nesta empresa.", "Sign-in history for members of this company.")}
            </p>
          </div>
          <div className="relative">
            <Search className="size-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="pl-8 w-64"
              placeholder={tr("Buscar por nombre, correo o IP", "Buscar por nome, email ou IP", "Search by name, email or IP")}
              aria-label={tr("Buscar registros de acceso por nombre, correo o IP", "Buscar logs de acesso por nome, email ou IP", "Search access logs by name, email or IP")}
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
        </div>

        {loading ? (
          <div className="p-10 grid place-items-center"><Loader2 className="animate-spin text-muted-foreground" /></div>
        ) : filtered.length === 0 ? (
          <Card className="p-10 text-center text-sm text-muted-foreground">
            {tr("Aún no hay eventos de inicio de sesión registrados.", "Nenhum evento de login registrado ainda.", "No sign-in events recorded yet.")}
          </Card>
        ) : (
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-xs uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="text-left px-4 py-2.5">{tr("Usuario", "Usuário", "User")}</th>
                    <th className="text-left px-4 py-2.5">{tr("Evento", "Evento", "Event")}</th>
                    <th className="text-left px-4 py-2.5">IP</th>
                    <th className="text-left px-4 py-2.5">{tr("Dispositivo", "Dispositivo", "Device")}</th>
                    <th className="text-left px-4 py-2.5">{tr("Fecha", "Data", "Date")}</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((r) => (
                    <tr key={r.id} className="border-t border-border hover:bg-muted/30">
                      <td className="px-4 py-2.5">
                        <div className="font-medium">{r.nome || "—"}</div>
                        <div className="text-xs text-muted-foreground">{r.email}</div>
                      </td>
                      <td className="px-4 py-2.5">
                        <Badge variant="outline" className="gap-1"><LogIn className="size-3" /> {r.event}</Badge>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-xs">{r.ip || "—"}</td>
                      <td className="px-4 py-2.5 text-xs text-muted-foreground">{shortUA(r.user_agent)}</td>
                      <td className="px-4 py-2.5 text-xs">{formatDate(r.created_at, localeCode)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )}
      </TabsContent>

      <TabsContent value="audit" className="space-y-4">
        <div className="flex items-end justify-between flex-wrap gap-3">
          <div>
            <h2 className="text-lg font-semibold">{tr("Auditoría de acciones", "Auditoria de ações", "Action audit")}</h2>
            <p className="text-sm text-muted-foreground">
              {tr(
                "Registro de acciones críticas (desactivaciones, eliminaciones, exportaciones y cambios).",
                "Registro de ações críticas (desativações, exclusões, exportações e alterações).",
                "Log of critical actions (deactivations, deletions, exports and updates)."
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={auditActionFilter}
              onValueChange={(v) => { setAuditPage(0); setAuditActionFilter(v); }}
            >
              <SelectTrigger className="w-48" aria-label={tr("Filtrar por acción", "Filtrar ação", "Filter by action")}>
                <SelectValue placeholder={tr("Filtrar acción", "Filtrar ação", "Filter action")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{tr("Todas", "Todas", "All")}</SelectItem>
                <SelectItem value="member_deactivated">member_deactivated</SelectItem>
                <SelectItem value="member_removed">member_removed</SelectItem>
                <SelectItem value="export">export</SelectItem>
                <SelectItem value="delete">delete</SelectItem>
                <SelectItem value="ia_pause">ia_pause</SelectItem>
                <SelectItem value="stage_change">stage_change</SelectItem>
              </SelectContent>
            </Select>
            <div className="relative">
              <Search className="size-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="pl-8 w-52"
                placeholder={tr("Buscar acción...", "Buscar ação...", "Search action...")}
                aria-label={tr("Buscar acción de auditoría", "Buscar ação de auditoria", "Search audit action")}
                value={auditSearch}
                onChange={(e) => setAuditSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    setAuditPage(0);
                    void reloadAudit(0);
                  }
                }}
              />
            </div>
            <Input
              type="date"
              className="w-36"
              value={auditFrom}
              onChange={(e) => { setAuditPage(0); setAuditFrom(e.target.value); }}
              title={tr("Desde", "Desde", "From")}
              aria-label={tr("Fecha desde", "Data inicial", "From date")}
            />
            <Input
              type="date"
              className="w-36"
              value={auditTo}
              onChange={(e) => { setAuditPage(0); setAuditTo(e.target.value); }}
              title={tr("Hasta", "Até", "To")}
              aria-label={tr("Fecha hasta", "Data final", "To date")}
            />
          </div>
        </div>

        {auditLoading ? (
          <div className="p-10 grid place-items-center"><Loader2 className="animate-spin text-muted-foreground" /></div>
        ) : auditRows.length === 0 ? (
          <Card className="p-10 text-center text-sm text-muted-foreground">
            {tr("No se encontraron registros de auditoría.", "Nenhum registro de auditoria encontrado.", "No audit records found.")}
          </Card>
        ) : (
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-xs uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="text-left px-4 py-2.5">{tr("Usuario", "Usuário", "User")}</th>
                    <th className="text-left px-4 py-2.5">{tr("Acción", "Ação", "Action")}</th>
                    <th className="text-left px-4 py-2.5">{tr("Recurso", "Recurso", "Resource")}</th>
                    <th className="text-left px-4 py-2.5">{tr("Detalles", "Detalhes", "Details")}</th>
                    <th className="text-left px-4 py-2.5">IP</th>
                    <th className="text-left px-4 py-2.5">{tr("Fecha", "Data", "Date")}</th>
                  </tr>
                </thead>
                <tbody>
                  {auditRows.map((r) => {
                    const detailsJson = r.detalhes ? JSON.stringify(r.detalhes) : "—";
                    return (
                      <tr key={r.id} className="border-t border-border hover:bg-muted/30">
                        <td className="px-4 py-2.5">
                          <div className="font-medium">{r.nome || "—"}</div>
                          <div className="text-xs text-muted-foreground">{r.email || "—"}</div>
                        </td>
                        <td className="px-4 py-2.5">
                          <Badge variant="outline" className="gap-1">
                            <ShieldAlert className="size-3" /> {r.acao}
                          </Badge>
                        </td>
                        <td className="px-4 py-2.5 text-xs">{r.recurso || "—"}</td>
                        <td className="px-4 py-2.5 max-w-[260px]">
                          <span className="font-mono text-[11px] block truncate text-muted-foreground" title={detailsJson}>
                            {detailsJson}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-xs">{r.ip || "—"}</td>
                        <td className="px-4 py-2.5 text-xs">{formatDate(r.created_at, localeCode)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        )}

        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>
            {tr("Página", "Página", "Page")} {auditPage + 1} {tr("de", "de", "of")} {totalPages} · {auditTotal}{" "}
            {tr("registro(s)", "registro(s)", "record(s)")}
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={auditPage <= 0 || auditLoading}
              onClick={() => setAuditPage((p) => Math.max(0, p - 1))}
            >
              <ChevronLeft className="size-4 mr-1" /> {tr("Anterior", "Anterior", "Previous")}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={auditPage + 1 >= totalPages || auditLoading}
              onClick={() => setAuditPage((p) => p + 1)}
            >
              {tr("Siguiente", "Próxima", "Next")} <ChevronRight className="size-4 ml-1" />
            </Button>
          </div>
        </div>
      </TabsContent>
    </Tabs>
  );
}
