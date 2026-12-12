import { useCallback, useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  Bell,
  BellOff,
  Eye,
  EyeOff,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { AvatarViewer } from "@/components/ui/avatar-viewer";
import { GrupoDetailsPanel } from "@/components/chat/grupo-details-panel";
import {
  criarGrupoWhatsapp,
  getGroupPreferences,
  listarGrupos,
  saveGlobalGroupPreferences,
  saveGroupPreference,
  sincronizarGrupos,
  type GrupoWhatsapp,
} from "@/lib/grupos.functions";
import {
  EMPTY_GROUP_PREFERENCES,
  setCachedGroupPreferences,
  type CompanyGroupPreferences,
} from "@/lib/group-prefs";

type DapiConnSummary = {
  id: string;
  instance_name: string;
  display_name?: string | null;
  numero?: string | null;
  status?: string | null;
};

export function GroupManagerDialog({
  open,
  onOpenChange,
  companyId,
  gruposAtivos,
  dapiAccounts,
  initialInstanceId = null,
  onPrefsUpdated,
  onGroupsSynced,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companyId?: string | null;
  gruposAtivos: boolean;
  dapiAccounts: DapiConnSummary[];
  initialInstanceId?: string | null;
  onPrefsUpdated?: (prefs: CompanyGroupPreferences) => void;
  onGroupsSynced?: () => void;
}) {
  const fetchGrupos = useServerFn(listarGrupos);
  const fetchPrefs = useServerFn(getGroupPreferences);
  const syncGruposFn = useServerFn(sincronizarGrupos);
  const saveGlobalFn = useServerFn(saveGlobalGroupPreferences);
  const saveGroupPrefFn = useServerFn(saveGroupPreference);
  const criarGrupoFn = useServerFn(criarGrupoWhatsapp);

  const [grupos, setGrupos] = useState<GrupoWhatsapp[]>([]);
  const [prefs, setPrefs] = useState<CompanyGroupPreferences>(EMPTY_GROUP_PREFERENCES);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [instanceFilter, setInstanceFilter] = useState<string>(initialInstanceId || "all");
  const [selectedJid, setSelectedJid] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [newGroupName, setNewGroupName] = useState("");
  const [newGroupNumbers, setNewGroupNumbers] = useState("");
  const [newGroupDesc, setNewGroupDesc] = useState("");
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    setInstanceFilter(initialInstanceId || "all");
  }, [initialInstanceId, open]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [gList, gPrefs] = await Promise.all([
        gruposAtivos ? fetchGrupos() : Promise.resolve([] as GrupoWhatsapp[]),
        fetchPrefs(),
      ]);
      const list = Array.isArray(gList) ? gList : [];
      setGrupos(list);
      if (gPrefs) {
        setPrefs(gPrefs);
        if (companyId) setCachedGroupPreferences(companyId, gPrefs);
      }
      setSelectedJid((prev) => {
        if (prev && list.some((g) => g.jid === prev)) return prev;
        return list[0]?.jid ?? null;
      });
    } catch {
      /* ignore transient fetch errors */
    } finally {
      setLoading(false);
    }
  }, [gruposAtivos, fetchGrupos, fetchPrefs, companyId]);

  useEffect(() => {
    if (!open) return;
    void loadData();
  }, [open, loadData]);

  const applyPrefs = useCallback(
    (next: CompanyGroupPreferences) => {
      setPrefs(next);
      if (companyId) setCachedGroupPreferences(companyId, next);
      onPrefsUpdated?.(next);
    },
    [companyId, onPrefsUpdated],
  );

  const instanceNameById = useMemo(() => {
    const m = new Map<string, string>();
    for (const inst of dapiAccounts) {
      m.set(inst.id, inst.display_name || (inst.numero ? `+${inst.numero}` : inst.instance_name));
    }
    return m;
  }, [dapiAccounts]);

  const filteredGrupos = useMemo(() => {
    const q = search.trim().toLowerCase();
    return grupos.filter((g) => {
      if (instanceFilter !== "all") {
        const ids = g.instance_ids?.length ? g.instance_ids : g.instance_id ? [g.instance_id] : [];
        if (!ids.includes(instanceFilter)) return false;
      }
      if (!q) return true;
      return (g.nome || "").toLowerCase().includes(q) || g.jid.toLowerCase().includes(q);
    });
  }, [grupos, instanceFilter, search]);

  const selectedGroup = useMemo(
    () => grupos.find((g) => g.jid === selectedJid) ?? null,
    [grupos, selectedJid],
  );

  async function handleSync() {
    setSyncing(true);
    try {
      const res = await syncGruposFn();
      const list = Array.isArray(res?.groups) ? res.groups : [];
      setGrupos(list);
      if (!selectedJid && list[0]?.jid) setSelectedJid(list[0].jid);
      onGroupsSynced?.();
      toast.success(`${res.synced ?? list.length} grupo(s) sincronizado(s).`);
    } catch (e: any) {
      toast.error(e?.message || "No se pudo sincronizar grupos.");
    } finally {
      setSyncing(false);
    }
  }

  async function handleToggleGlobalSilence(checked: boolean) {
    setBusyKey("global_silence");
    try {
      const next = await saveGlobalFn({ data: { silenceGroupNotifications: checked } });
      applyPrefs(next);
      toast.success(
        checked
          ? "Notificaciones y sonidos de grupos silenciados en el CRM."
          : "Notificaciones de grupos reactivadas.",
      );
    } catch (e: any) {
      toast.error(e?.message || "Error al guardar preferencia.");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleToggleInstanceGroups(instanceId: string, enabled: boolean) {
    setBusyKey(`inst:${instanceId}`);
    try {
      const next = await saveGlobalFn({ data: { instanceId, instanceGroupsEnabled: enabled } });
      applyPrefs(next);
      toast.success(
        enabled
          ? "Captura de grupos activada en esta línea."
          : "Captura de grupos desactivada en esta línea.",
      );
      if (enabled && gruposAtivos) {
        void loadData();
      }
    } catch (e: any) {
      toast.error(e?.message || "Error al actualizar la conexión.");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleQuickPref(jid: string, patch: { muted?: boolean; hidden?: boolean }) {
    setBusyKey(`grp:${jid}`);
    try {
      const next = await saveGroupPrefFn({ data: { jid, ...patch } });
      applyPrefs(next);
      setGrupos((prev) =>
        prev.map((g) => (g.jid === jid ? { ...g, ...patch } : g)),
      );
    } catch (e: any) {
      toast.error(e?.message || "No se pudo guardar el ajuste.");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleCreateGroup() {
    const nums = Array.from(
      new Set(
        newGroupNumbers
          .split(/[\n,;]+/)
          .map((s) => s.replace(/\D/g, ""))
          .filter((d) => d.length >= 7),
      ),
    );
    if (!newGroupName.trim() || nums.length === 0) {
      toast.error("Indica el nombre y al menos un número participante con código de país.");
      return;
    }
    setCreating(true);
    try {
      const res = await criarGrupoFn({
        data: {
          nome: newGroupName.trim(),
          participantes: nums,
          descricao: newGroupDesc.trim() || undefined,
        },
      });
      toast.success(`Grupo "${res.nome}" creado.`);
      setCreateOpen(false);
      setNewGroupName("");
      setNewGroupNumbers("");
      setNewGroupDesc("");
      await loadData();
      if (res.jid) setSelectedJid(res.jid);
      onGroupsSynced?.();
    } catch (e: any) {
      toast.error(e?.message || "No se pudo crear el grupo.");
    } finally {
      setCreating(false);
    }
  }

  const hasConnectedDapi = dapiAccounts.some((i) => i.status === "connected" || i.status === "open");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[95vw] sm:max-w-5xl max-h-[90vh] flex flex-col p-0 overflow-hidden gap-0">
        <DialogHeader className="px-5 py-4 border-b border-border shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-3 pr-6">
            <div className="flex items-center gap-2.5">
              <div className="size-9 rounded-xl bg-emerald-500/10 text-emerald-600 grid place-items-center shrink-0">
                <Settings2 className="size-4.5" />
              </div>
              <div>
                <DialogTitle className="text-base">Configuración y Gestión de Grupos</DialogTitle>
                <p className="text-xs text-muted-foreground">
                  Controla qué líneas reciben grupos, silencia notificaciones y administra miembros.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 text-xs gap-1.5"
                disabled={syncing || !gruposAtivos || !hasConnectedDapi}
                onClick={() => void handleSync()}
              >
                <RefreshCw className={`size-3.5 ${syncing ? "animate-spin" : ""}`} />
                Sincronizar
              </Button>
              <Button
                type="button"
                size="sm"
                className="h-8 text-xs gap-1.5"
                disabled={!gruposAtivos || !hasConnectedDapi}
                onClick={() => setCreateOpen((v) => !v)}
              >
                {createOpen ? <X className="size-3.5" /> : <Plus className="size-3.5" />}
                {createOpen ? "Cerrar" : "Nuevo grupo"}
              </Button>
            </div>
          </div>
        </DialogHeader>

        {/* Controles globales + por conexión */}
        <div className="px-5 py-3 bg-muted/25 border-b border-border space-y-2.5 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              {prefs.silenceGroupNotifications ? (
                <BellOff className="size-4 text-amber-600 shrink-0" />
              ) : (
                <Bell className="size-4 text-muted-foreground shrink-0" />
              )}
              <div>
                <div className="text-xs font-semibold">Silenciar notificaciones y sonidos de todos los grupos</div>
                <div className="text-[11px] text-muted-foreground">
                  Apaga timbres y alertas de escritorio en mensajes de grupo sin silenciar chats 1-a-1.
                </div>
              </div>
            </div>
            <Switch
              checked={prefs.silenceGroupNotifications}
              disabled={busyKey === "global_silence"}
              onCheckedChange={(c) => void handleToggleGlobalSilence(c)}
            />
          </div>

          {dapiAccounts.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border/60">
              <span className="text-[11px] font-medium text-muted-foreground mr-1">
                Captura por línea QR:
              </span>
              {dapiAccounts.map((inst) => {
                const enabledHere = !prefs.disabledInstanceIds.includes(inst.id);
                const label = inst.display_name || (inst.numero ? `+${inst.numero}` : inst.instance_name);
                return (
                  <div
                    key={inst.id}
                    className="inline-flex items-center gap-2 rounded-full border border-border bg-background px-2.5 py-1 text-xs"
                  >
                    <span className="truncate max-w-[140px] font-medium">{label}</span>
                    <Switch
                      checked={enabledHere}
                      disabled={busyKey === `inst:${inst.id}` || !gruposAtivos}
                      onCheckedChange={(checked) => void handleToggleInstanceGroups(inst.id, checked)}
                    />
                  </div>
                );
              })}
            </div>
          )}

          {createOpen && (
            <div className="rounded-xl border border-border bg-background p-3 space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <Input
                  placeholder="Nombre del grupo (ej. Soporte VIP)"
                  value={newGroupName}
                  onChange={(e) => setNewGroupName(e.target.value)}
                  className="h-8 text-xs"
                />
                <Input
                  placeholder="Números con código de país (separados por coma)"
                  value={newGroupNumbers}
                  onChange={(e) => setNewGroupNumbers(e.target.value)}
                  className="h-8 text-xs font-mono"
                />
              </div>
              <div className="flex items-center gap-2">
                <Input
                  placeholder="Descripción opcional"
                  value={newGroupDesc}
                  onChange={(e) => setNewGroupDesc(e.target.value)}
                  className="h-8 text-xs flex-1"
                />
                <Button size="sm" className="h-8 text-xs" disabled={creating} onClick={() => void handleCreateGroup()}>
                  {creating ? "Creando..." : "Crear grupo"}
                </Button>
              </div>
            </div>
          )}
        </div>

        {/* Contenido en 2 columnas */}
        {!gruposAtivos ? (
          <div className="p-8 text-center text-sm text-muted-foreground">
            Activa primero el interruptor <strong>Grupos de WhatsApp</strong> en Conexiones para sincronizar y administrar tus grupos.
          </div>
        ) : (
          <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-[340px_1fr] divide-y md:divide-y-0 md:divide-x divide-border overflow-hidden">
            {/* Lista izquierda */}
            <div className="flex flex-col min-h-0 overflow-hidden bg-muted/10">
              <div className="p-3 space-y-2 border-b border-border shrink-0">
                <div className="relative">
                  <Search className="size-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Buscar grupo..."
                    className="pl-8 h-8 text-xs bg-background"
                  />
                </div>
                {dapiAccounts.length > 1 && (
                  <select
                    value={instanceFilter}
                    onChange={(e) => setInstanceFilter(e.target.value)}
                    className="w-full h-7 rounded-md border border-input bg-background px-2 text-xs"
                  >
                    <option value="all">Todas las líneas QR ({grupos.length})</option>
                    {dapiAccounts.map((inst) => (
                      <option key={inst.id} value={inst.id}>
                        {inst.display_name || inst.numero || inst.instance_name}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="flex-1 overflow-y-auto divide-y divide-border/70">
                {loading && grupos.length === 0 ? (
                  <div className="p-6 text-center text-xs text-muted-foreground">Cargando grupos...</div>
                ) : filteredGrupos.length === 0 ? (
                  <div className="p-6 text-center text-xs text-muted-foreground space-y-2">
                    <Users className="size-6 mx-auto opacity-40" />
                    <p>No se encontraron grupos. Pulsa Sincronizar.</p>
                  </div>
                ) : (
                  filteredGrupos.map((g) => {
                    const entry = prefs.groups[g.jid];
                    const isMuted = Boolean(entry?.muted || g.muted || entry?.whatsappMutedUntil);
                    const isHidden = Boolean(entry?.hidden || g.hidden);
                    const isReadOnly = Boolean(entry?.readOnly || g.readOnly);
                    const activeRow = selectedJid === g.jid;
                    const lineLabel = g.instance_id ? instanceNameById.get(g.instance_id) : null;
                    return (
                      <div
                        key={g.jid}
                        onClick={() => setSelectedJid(g.jid)}
                        className={`flex items-center gap-2.5 px-3 py-2.5 cursor-pointer transition-colors ${
                          activeRow ? "bg-primary/10" : "hover:bg-muted/60"
                        }`}
                      >
                        <AvatarViewer name={g.nome || g.jid} size={36} src={g.foto_url ?? undefined} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className={`text-xs font-semibold truncate ${isHidden ? "opacity-60" : ""}`}>
                              {g.nome || g.jid}
                            </span>
                            {isReadOnly && (
                              <span title="Solo lectura" className="shrink-0">
                                <Lock className="size-3 text-amber-600" />
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 text-[10.5px] text-muted-foreground truncate">
                            {g.participantes != null && <span>{g.participantes} miembros</span>}
                            {lineLabel && <span className="truncate">· {lineLabel}</span>}
                            {isHidden && (
                              <Badge variant="outline" className="text-[9px] h-3.5 px-1 py-0">
                                Oculto
                              </Badge>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-0.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className={`size-7 ${isMuted ? "text-amber-600" : "text-muted-foreground"}`}
                            title={isMuted ? "Reactivar notificaciones CRM" : "Silenciar notificaciones CRM"}
                            onClick={() => void handleQuickPref(g.jid, { muted: !isMuted })}
                          >
                            {isMuted ? <BellOff className="size-3.5" /> : <Bell className="size-3.5" />}
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className={`size-7 ${isHidden ? "text-foreground" : "text-muted-foreground"}`}
                            title={isHidden ? "Mostrar en Inbox" : "Ocultar del Inbox"}
                            onClick={() => void handleQuickPref(g.jid, { hidden: !isHidden })}
                          >
                            {isHidden ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                          </Button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Panel de configuración derecha */}
            <div className="flex flex-col min-h-0 overflow-hidden bg-background">
              {selectedGroup ? (
                <GrupoDetailsPanel
                  jid={selectedGroup.jid}
                  companyId={companyId ?? undefined}
                  nomeFallback={selectedGroup.nome}
                  hideMediaTab
                  onPrefsChanged={(next) => {
                    applyPrefs(next);
                  }}
                  onGroupUpdated={() => {
                    void loadData();
                    onGroupsSynced?.();
                  }}
                  onLeftGroup={(leftJid) => {
                    setGrupos((prev) => prev.filter((x) => x.jid !== leftJid));
                    setSelectedJid(null);
                    onGroupsSynced?.();
                  }}
                />
              ) : (
                <div className="flex-1 grid place-items-center p-6 text-center text-xs text-muted-foreground">
                  Selecciona un grupo de la izquierda para añadir miembros, silenciar notificaciones, editar permisos o salir del grupo.
                </div>
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
