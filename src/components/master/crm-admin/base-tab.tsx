import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { Loader2, MessageCircle, RefreshCw } from "lucide-react";
import {
  listAdminBaseRows,
  syncAdminContactsNow,
  type AdminBaseRow,
  type AdminCrmStatus,
} from "@/lib/admin-crm.functions";
import { useMasterT } from "@/lib/i18n/master-translations";
import { useLanguage } from "@/lib/i18n/context";

export function BaseTab({ workspace }: { workspace: AdminCrmStatus["workspace"] }) {
  const { mt } = useMasterT();
  const { tr, localeCode } = useLanguage();
  const listar = useServerFn(listAdminBaseRows);
  const sync = useServerFn(syncAdminContactsNow);

  const [filtro, setFiltro] = useState("todos");
  const [busca, setBusca] = useState("");
  const [rows, setRows] = useState<AdminBaseRow[] | null>(null);
  const [syncing, setSyncing] = useState(false);
  const loadReqRef = useRef(0);

  const filtros = [
    { id: "todos", label: tr("Todos", "Todos", "All") },
    { id: "trial", label: tr("En prueba", "Em teste", "On trial") },
    { id: "ativos", label: tr("Activos", "Ativos", "Active") },
    { id: "inadimplentes", label: tr("Con pago pendiente", "Inadimplentes", "Past due") },
    { id: "inativos", label: tr("Inactivos", "Inativos", "Inactive") },
  ];

  const formatRowStatus = (s: string) => {
    const low = (s ?? "").toLowerCase();
    if (low === "ativo") return tr("Activo", "Ativo", "Active");
    if (low === "trial") return tr("Prueba", "Teste", "Trial");
    if (low === "inadimplente" || low === "past_due") return tr("Pago pendiente", "Inadimplente", "Past due");
    if (low === "inativo" || low === "cancelado") return tr("Inactivo", "Inativo", "Inactive");
    return s;
  };

  const load = async (f = filtro, b = busca) => {
    const reqId = ++loadReqRef.current;
    setRows(null);
    try {
      const data = await listar({ data: { filtro: f, busca: b } });
      if (reqId === loadReqRef.current) setRows(data);
    } catch (e: any) {
      if (reqId === loadReqRef.current) {
        toast.error(
          e?.message ||
            tr("Error al cargar la base de clientes", "Erro ao carregar a base de clientes", "Failed to load client base")
        );
        setRows([]);
      }
    }
  };

  useEffect(() => {
    void load(filtro, busca);
    return () => {
      loadReqRef.current += 1;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtro]);

  function abrirConversa(telefone: string | null) {
    if (!workspace || !telefone) return;
    try {
      sessionStorage.setItem("master_impersonate_company", workspace.id);
    } catch {
      /* ignore */
    }
    window.location.href = `/app/conversas?numero=${encodeURIComponent(telefone)}`;
  }

  return (
    <Card className="p-4 space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {filtros.map((f) => (
          <button
            key={f.id}
            type="button"
            aria-pressed={filtro === f.id}
            onClick={() => setFiltro(f.id)}
            className={`px-3 py-1.5 rounded-full text-xs border transition-colors ${
              filtro === f.id ? "text-white" : "text-muted-foreground border-[color:var(--hairline)]"
            }`}
            style={filtro === f.id ? { background: "var(--brand)", borderColor: "var(--brand)" } : undefined}
          >
            {f.label}
          </button>
        ))}
        <div className="flex-1 min-w-[180px]" />
        <Input
          type="search"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && void load()}
          placeholder={mt("Buscar cliente…")}
          aria-label={mt("Buscar cliente…")}
          className="h-9 w-56"
        />
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={syncing}
          onClick={async () => {
            setSyncing(true);
            try {
              await sync();
              toast.success(
                tr("Base sincronizada con el CRM", "Base sincronizada com o CRM", "Client base synced with CRM")
              );
              await load();
            } catch (e: any) {
              toast.error(
                e?.message ||
                  tr("Error al sincronizar la base", "Erro ao sincronizar a base", "Failed to sync client base")
              );
            } finally {
              setSyncing(false);
            }
          }}
        >
          {syncing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <RefreshCw className="h-4 w-4" aria-hidden="true" />}
          {mt("Sincronizar")}
        </Button>
      </div>

      {rows === null ? (
        <div className="py-10 grid place-items-center">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden="true" />
        </div>
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground py-6 text-center">{mt("Nenhum cliente neste filtro.")}</p>
      ) : (
        <div className="divide-y rounded-md border border-[color:var(--hairline)]">
          {rows.map((r) => {
            const accessDate = r.ultimo_acesso ? new Date(r.ultimo_acesso) : null;
            const accessLabel =
              accessDate && !Number.isNaN(accessDate.getTime())
                ? ` · ${tr("último acceso", "último acesso", "last access")} ${accessDate.toLocaleDateString(localeCode)}`
                : ` · ${tr("sin acceso registrado", "sem acesso registrado", "no access recorded")}`;
            return (
              <div key={r.id} className="p-3 flex flex-wrap items-center gap-3 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="font-medium truncate">{r.nome}</p>
                  <p className="text-xs text-muted-foreground truncate">
                    {r.telefone ?? tr("sin teléfono", "sem telefone", "no phone")}
                    {r.plano ? ` · ${r.plano}` : ""}
                    {accessLabel}
                  </p>
                </div>
                <Badge variant={r.status === "ativo" ? "secondary" : "outline"}>{formatRowStatus(r.status)}</Badge>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!workspace || !r.telefone}
                  onClick={() => abrirConversa(r.telefone)}
                >
                  <MessageCircle className="h-4 w-4" aria-hidden="true" /> {tr("Conversación", "Conversa", "Conversation")}
                </Button>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}
