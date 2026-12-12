import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  Users,
  RefreshCw,
  Copy,
  MessageCircle,
  Link2,
  UserPlus,
  UserMinus,
  Shield,
  ShieldOff,
  Lock,
  Pencil,
  Check,
  X,
  Camera,
  SlidersHorizontal,
  UserCheck,
  BellOff,
  Bell,
  EyeOff,
  LogOut,
  Clock,
  BookUser,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { AvatarViewer } from "@/components/ui/avatar-viewer";
import { ConversationMediaTab } from "@/components/chat/conversation-media-panel";
import {
  atualizarConfigGrupo,
  atualizarFotoGrupo,
  buscarContatosParaGrupo,
  detalhesGrupo,
  gerenciarParticipanteGrupo,
  gerenciarSolicitacoesGrupo,
  linkConviteGrupo,
  sairDoGrupo,
  saveGroupPreference,
  silenciarGrupoWhatsapp,
  type GrupoDetalhe,
} from "@/lib/grupos.functions";
import { setCachedGroupPreferences, type CompanyGroupPreferences } from "@/lib/group-prefs";
import { useLanguage } from "@/lib/i18n/context";

function numeroParticipante(numero: string | null, jid: string) {
  return numero || (!jid.includes("@lid") ? jid.split("@")[0]?.replace(/\D/g, "") : "") || "";
}

function parseMultiplePhones(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(/[\n,;]+/)
        .map((part) => part.replace(/\D/g, ""))
        .filter((d) => d.length >= 7),
    ),
  );
}

export function GrupoDetailsPanel({
  jid,
  companyId,
  nomeFallback,
  onOpenPrivate,
  onGroupUpdated,
  onPrefsChanged,
  onLeftGroup,
  hideMediaTab = false,
}: {
  jid: string;
  companyId?: string;
  nomeFallback?: string | null;
  onOpenPrivate?: (numero: string, nome: string | null) => void;
  onGroupUpdated?: () => void;
  onPrefsChanged?: (prefs: CompanyGroupPreferences) => void;
  onLeftGroup?: (jid: string) => void;
  hideMediaTab?: boolean;
}) {
  const { t } = useLanguage();
  const fetchDetalhes = useServerFn(detalhesGrupo);
  const gerenciarParticipanteFn = useServerFn(gerenciarParticipanteGrupo);
  const linkConviteFn = useServerFn(linkConviteGrupo);
  const atualizarConfigFn = useServerFn(atualizarConfigGrupo);
  const atualizarFotoFn = useServerFn(atualizarFotoGrupo);
  const gerenciarSolicitacoesFn = useServerFn(gerenciarSolicitacoesGrupo);
  const saveGroupPrefFn = useServerFn(saveGroupPreference);
  const silenciarWhatsappFn = useServerFn(silenciarGrupoWhatsapp);
  const sairGrupoFn = useServerFn(sairDoGrupo);
  const buscarContatosFn = useServerFn(buscarContatosParaGrupo);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [info, setInfo] = useState<GrupoDetalhe | null>(null);
  const [loading, setLoading] = useState(false);
  const [busca, setBusca] = useState("");
  const [novoNumero, setNovoNumero] = useState("");
  const [manualJoinPhone, setManualJoinPhone] = useState("");
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [inviteLink, setInviteLink] = useState<string | null>(null);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [editingDesc, setEditingDesc] = useState(false);
  const [descDraft, setDescDraft] = useState("");
  const [crmPickerOpen, setCrmPickerOpen] = useState(false);
  const [crmSearch, setCrmSearch] = useState("");
  const [crmContacts, setCrmContacts] = useState<Array<{ numero: string; nome: string | null }>>([]);
  const [crmLoading, setCrmLoading] = useState(false);
  const [selectedCrmPhones, setSelectedCrmPhones] = useState<string[]>([]);

  async function carregar() {
    setLoading(true);
    try {
      const d = await fetchDetalhes({ data: { jid } });
      setInfo(d ?? null);
    } catch {
      /* mantém o que já existe */
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setInfo(null);
    setBusca("");
    setManualJoinPhone("");
    setInviteLink(null);
    setEditingName(false);
    setEditingDesc(false);
    setCrmPickerOpen(false);
    setSelectedCrmPhones([]);
    void carregar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jid]);

  useEffect(() => {
    if (!crmPickerOpen) return;
    let cancelled = false;
    setCrmLoading(true);
    void buscarContatosFn({ data: { search: crmSearch } })
      .then((rows) => {
        if (!cancelled) setCrmContacts(Array.isArray(rows) ? rows : []);
      })
      .catch(() => {
        if (!cancelled) setCrmContacts([]);
      })
      .finally(() => {
        if (!cancelled) setCrmLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [crmPickerOpen, crmSearch, buscarContatosFn]);

  const nome = info?.nome || nomeFallback || t("chat.whatsapp_group", undefined, "Grupo de WhatsApp");
  const canEditInfo = info?.selfIsAdmin !== false || info?.locked === false;
  const lista = (info?.lista ?? []).filter((p) => {
    const q = busca.trim().toLowerCase();
    if (!q) return true;
    return (
      (p.nome ?? "").toLowerCase().includes(q) ||
      numeroParticipante(p.numero, p.jid).includes(q.replace(/\D/g, ""))
    );
  });

  async function addParticipantsBatch(phones: string[], clearManual = false) {
    if (phones.length === 0) {
      toast.error(t("chat.group_invalid_phone", undefined, "Ingresa uno o más números válidos con código de país."));
      return;
    }
    setBusyAction("add");
    try {
      await gerenciarParticipanteFn({ data: { jid, action: "add", participantes: phones } });
      if (clearManual) setNovoNumero("");
      setSelectedCrmPhones([]);
      setCrmPickerOpen(false);
      toast.success(
        phones.length > 1
          ? `${phones.length} participantes agregados al grupo.`
          : t("chat.group_participant_added", undefined, "Participante agregado al grupo."),
      );
      await carregar();
      onGroupUpdated?.();
    } catch (e: any) {
      toast.error(e?.message || t("chat.group_action_error", undefined, "No se pudo completar la acción (¿eres admin del grupo?)."));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleAddParticipant() {
    const phones = parseMultiplePhones(novoNumero);
    await addParticipantsBatch(phones, true);
  }

  async function handleToggleCrmPref(patch: { muted?: boolean; hidden?: boolean; readOnly?: boolean }, busyKey: string) {
    setBusyAction(busyKey);
    try {
      const nextPrefs = await saveGroupPrefFn({ data: { jid, ...patch } });
      if (companyId) setCachedGroupPreferences(companyId, nextPrefs);
      setInfo((prev) => (prev ? { ...prev, ...patch } : prev));
      onPrefsChanged?.(nextPrefs);
      onGroupUpdated?.();
      toast.success(t("chat.group_updated", undefined, "Grupo actualizado."));
    } catch (e: any) {
      toast.error(e?.message || "No se pudo guardar la preferencia.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleWhatsappMute(mute: boolean, durationSeconds?: number) {
    setBusyAction("wa_mute");
    try {
      const res = await silenciarWhatsappFn({ data: { jid, mute, durationSeconds } });
      if (companyId && res?.prefs) setCachedGroupPreferences(companyId, res.prefs);
      const until = !mute
        ? null
        : durationSeconds && durationSeconds > 0
          ? new Date(Date.now() + durationSeconds * 1000).toISOString()
          : "forever";
      setInfo((prev) => (prev ? { ...prev, muted: mute, whatsappMutedUntil: until } : prev));
      if (res?.prefs) onPrefsChanged?.(res.prefs);
      onGroupUpdated?.();
      toast.success(mute ? "Grupo silenciado en WhatsApp y CRM." : "Notificaciones reactivadas.");
    } catch (e: any) {
      toast.error(e?.message || "No se pudo actualizar el silencio en WhatsApp.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleLeaveGroup() {
    if (!confirm(`¿Seguro que deseas salir del grupo "${nome}"?\n\nLa sesión de WhatsApp abandonará este grupo y desaparecerá del CRM.`)) {
      return;
    }
    setBusyAction("leave");
    try {
      await sairGrupoFn({ data: { jid } });
      toast.success(`Saliste del grupo "${nome}".`);
      onLeftGroup?.(jid);
      onGroupUpdated?.();
    } catch (e: any) {
      toast.error(e?.message || "No se pudo salir del grupo.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleParticipantAction(action: "remove" | "promote" | "demote", target: string) {
    setBusyAction(`${action}:${target}`);
    try {
      await gerenciarParticipanteFn({ data: { jid, action, participantes: [target] } });
      toast.success(t("chat.group_updated", undefined, "Grupo actualizado."));
      await carregar();
    } catch (e: any) {
      toast.error(e?.message || t("chat.group_action_error", undefined, "No se pudo completar la acción (¿eres admin del grupo?)."));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleGetInvite(revogar = false) {
    setBusyAction(revogar ? "revoke" : "invite");
    try {
      const res = await linkConviteFn({ data: { jid, revogar } });
      setInviteLink(res.link);
      await navigator.clipboard.writeText(res.link).catch(() => {});
      toast.success(
        revogar
          ? t("chat.group_invite_revoked", undefined, "Enlace revocado y nuevo enlace copiado.")
          : t("chat.group_invite_copied", undefined, "Enlace de invitación copiado."),
      );
    } catch (e: any) {
      toast.error(e?.message || t("chat.group_action_error", undefined, "No se pudo obtener el enlace (¿eres admin del grupo?)."));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSaveName() {
    const trimmed = nameDraft.trim();
    if (!trimmed || trimmed === nome) {
      setEditingName(false);
      return;
    }
    setBusyAction("rename");
    try {
      await atualizarConfigFn({ data: { jid, nome: trimmed } });
      setEditingName(false);
      toast.success(t("chat.group_updated", undefined, "Grupo actualizado."));
      await carregar();
      onGroupUpdated?.();
    } catch (e: any) {
      toast.error(e?.message || t("chat.group_action_error", undefined, "No se pudo actualizar el nombre."));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSaveDescription() {
    const trimmed = descDraft.trim();
    if (trimmed === (info?.descricao ?? "").trim()) {
      setEditingDesc(false);
      return;
    }
    setBusyAction("description");
    try {
      await atualizarConfigFn({ data: { jid, descricao: trimmed } });
      setInfo((prev) => (prev ? { ...prev, descricao: trimmed || null } : prev));
      setEditingDesc(false);
      toast.success(t("chat.group_updated", undefined, "Grupo actualizado."));
      await carregar();
    } catch (e: any) {
      toast.error(e?.message || t("chat.group_action_error", undefined, "No se pudo actualizar la descripción."));
    } finally {
      setBusyAction(null);
    }
  }

  async function handlePictureFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) {
      toast.error(t("chat.group_picture_too_large", undefined, "La imagen debe pesar menos de 4 MB."));
      return;
    }
    setBusyAction("picture");
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error("File read failed"));
        reader.readAsDataURL(file);
      });
      const res = await atualizarFotoFn({ data: { jid, picture: dataUrl } });
      if (res.foto_url) {
        setInfo((prev) => (prev ? { ...prev, foto_url: res.foto_url } : prev));
      }
      toast.success(t("chat.group_picture_updated", undefined, "Foto del grupo actualizada."));
      await carregar();
      onGroupUpdated?.();
    } catch (err: any) {
      toast.error(err?.message || t("chat.group_action_error", undefined, "No se pudo actualizar la foto del grupo."));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleJoinRequest(action: "approve" | "reject", target: string, isManual = false) {
    const clean = target.includes("@") ? target.trim() : target.replace(/\D/g, "");
    if (clean.length < 7) {
      toast.error(t("chat.group_invalid_phone", undefined, "Ingresa un número válido con código de país."));
      return;
    }
    setBusyAction(`join:${action}:${clean}`);
    try {
      await gerenciarSolicitacoesFn({ data: { jid, action, participantes: [clean] } });
      if (isManual) setManualJoinPhone("");
      toast.success(
        action === "approve"
          ? t("chat.group_join_approved", undefined, "Solicitud aprobada.")
          : t("chat.group_join_rejected", undefined, "Solicitud rechazada."),
      );
      await carregar();
    } catch (err: any) {
      toast.error(err?.message || t("chat.group_action_error", undefined, "No se pudo procesar la solicitud."));
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <div className="flex-1 overflow-y-auto overflow-x-hidden p-4 min-w-0 space-y-5">
      {/* Encabezado */}
      <div className="flex items-center gap-3 min-w-0">
        <div className="relative shrink-0">
          <AvatarViewer name={nome} size={44} src={info?.foto_url ?? undefined} />
          {canEditInfo && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => void handlePictureFile(e)}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={busyAction === "picture"}
                title={t("chat.group_change_picture", undefined, "Cambiar foto del grupo")}
                className="absolute -bottom-1 -right-1 flex size-5 items-center justify-center rounded-full border border-[var(--border)] bg-background text-muted-foreground shadow-sm hover:text-foreground disabled:opacity-50"
              >
                <Camera className={`size-3 ${busyAction === "picture" ? "animate-pulse" : ""}`} />
              </button>
            </>
          )}
        </div>
        <div className="min-w-0 flex-1">
          {editingName ? (
            <div className="flex items-center gap-1">
              <Input
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                className="h-7 text-xs"
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === "Enter") void handleSaveName();
                  if (e.key === "Escape") setEditingName(false);
                }}
              />
              <Button variant="ghost" size="icon" className="size-7 shrink-0" onClick={() => void handleSaveName()} disabled={busyAction === "rename"}>
                <Check className="size-3.5 text-emerald-600" />
              </Button>
              <Button variant="ghost" size="icon" className="size-7 shrink-0" onClick={() => setEditingName(false)}>
                <X className="size-3.5" />
              </Button>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 min-w-0">
              <div className="truncate text-sm font-semibold">{nome}</div>
              {canEditInfo && (
                <button
                  type="button"
                  onClick={() => { setNameDraft(nome); setEditingName(true); }}
                  className="text-muted-foreground hover:text-foreground shrink-0"
                  title={t("common.edit", undefined, "Editar")}
                >
                  <Pencil className="size-3" />
                </button>
              )}
            </div>
          )}
          <div className="text-[11px] text-muted-foreground flex items-center gap-1">
            <Users className="size-3" />
            {info?.participantes ?? lista.length} {t("chat.group_participants_label", undefined, "participantes")}
          </div>
        </div>
        <Button variant="ghost" size="sm" className="h-7 px-2" onClick={() => void carregar()} disabled={loading} title={t("common.refresh", undefined, "Actualizar")}>
          <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} />
        </Button>
      </div>

      {/* Descripción editable */}
      {(info?.descricao || canEditInfo) && (
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
              {t("chat.group_description", undefined, "Descripción")}
            </p>
            {canEditInfo && !editingDesc && (
              <button
                type="button"
                onClick={() => {
                  setDescDraft(info?.descricao ?? "");
                  setEditingDesc(true);
                }}
                className="text-muted-foreground hover:text-foreground"
                title={t("chat.group_edit_description", undefined, "Editar descripción")}
              >
                <Pencil className="size-3" />
              </button>
            )}
          </div>
          {editingDesc ? (
            <div className="space-y-1.5">
              <textarea
                value={descDraft}
                onChange={(e) => setDescDraft(e.target.value)}
                rows={3}
                maxLength={512}
                autoFocus
                placeholder={t("chat.group_description_placeholder", undefined, "Escribe la descripción del grupo…")}
                className="w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-ring"
              />
              <div className="flex items-center justify-end gap-1">
                <Button variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={() => setEditingDesc(false)}>
                  {t("common.cancel", undefined, "Cancelar")}
                </Button>
                <Button
                  size="sm"
                  className="h-6 px-2.5 text-xs gap-1"
                  disabled={busyAction === "description"}
                  onClick={() => void handleSaveDescription()}
                >
                  <Check className="size-3" />
                  {t("common.save", undefined, "Guardar")}
                </Button>
              </div>
            </div>
          ) : (
            <p className="text-xs whitespace-pre-wrap break-words text-foreground/90">
              {info?.descricao || (
                <span className="text-muted-foreground italic">
                  {t("chat.group_no_description", undefined, "Sin descripción")}
                </span>
              )}
            </p>
          )}
        </div>
      )}

      {/* Notificaciones y control del CRM */}
      <div className="space-y-2.5 rounded-xl border border-[var(--border)] p-3 bg-muted/20">
        <p className="text-[10px] uppercase tracking-wide text-muted-foreground font-medium">
          {t("chat.group_crm_controls", undefined, "Notificaciones y control en CRM")}
        </p>

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {info?.muted ? <BellOff className="size-3.5 text-amber-600 shrink-0" /> : <Bell className="size-3.5 text-muted-foreground shrink-0" />}
            <span className="text-xs font-medium truncate">
              {t("chat.group_mute_crm", undefined, "Silenciar notificaciones del grupo")}
            </span>
          </div>
          <Switch
            checked={Boolean(info?.muted)}
            disabled={Boolean(busyAction) || loading}
            onCheckedChange={(checked) => void handleToggleCrmPref({ muted: checked }, "mute")}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <span className="text-[11px] text-muted-foreground">
            {info?.whatsappMutedUntil
              ? `Silenciado en WhatsApp (${info.whatsappMutedUntil === "forever" ? "siempre" : new Date(info.whatsappMutedUntil).toLocaleDateString()})`
              : "Silenciar también en el teléfono:"}
          </span>
          <div className="flex items-center gap-1">
            {info?.whatsappMutedUntil ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-6 px-2 text-[10.5px]"
                disabled={Boolean(busyAction)}
                onClick={() => void handleWhatsappMute(false)}
              >
                Reactivar WA
              </Button>
            ) : (
              <>
                <Button type="button" variant="outline" size="sm" className="h-6 px-2 text-[10.5px]" disabled={Boolean(busyAction)} onClick={() => void handleWhatsappMute(true, 28_800)}>8h</Button>
                <Button type="button" variant="outline" size="sm" className="h-6 px-2 text-[10.5px]" disabled={Boolean(busyAction)} onClick={() => void handleWhatsappMute(true, 604_800)}>1 sem</Button>
                <Button type="button" variant="outline" size="sm" className="h-6 px-2 text-[10.5px]" disabled={Boolean(busyAction)} onClick={() => void handleWhatsappMute(true, 0)}>Siempre</Button>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--border)]/60">
          <div className="flex items-center gap-2 min-w-0">
            <EyeOff className="size-3.5 text-muted-foreground shrink-0" />
            <span className="text-xs font-medium truncate">
              {t("chat.group_hide_inbox", undefined, "Ocultar del Inbox de Conversaciones")}
            </span>
          </div>
          <Switch
            checked={Boolean(info?.hidden)}
            disabled={Boolean(busyAction) || loading}
            onCheckedChange={(checked) => void handleToggleCrmPref({ hidden: checked }, "hidden")}
          />
        </div>

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Lock className="size-3.5 text-muted-foreground shrink-0" />
            <span className="text-xs font-medium truncate">
              {t("chat.group_readonly", undefined, "Solo lectura (bloquear envíos CRM)")}
            </span>
          </div>
          <Switch
            checked={Boolean(info?.readOnly)}
            disabled={Boolean(busyAction) || loading}
            onCheckedChange={(checked) => void handleToggleCrmPref({ readOnly: checked }, "readOnly")}
          />
        </div>
      </div>

      {/* Gestión del grupo (Enlace + Solo admins + Temporales) */}
      <div className="space-y-2.5 rounded-xl border border-[var(--border)] p-3 bg-muted/20">
        {info?.selfIsAdmin === false && (
          <div className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-lg px-2.5 py-1.5">
            {t("chat.group_not_admin_hint", undefined, "Tu número no es administrador de este grupo. Solo los administradores pueden cambiar ajustes o gestionar miembros.")}
          </div>
        )}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Lock className="size-3.5 text-muted-foreground shrink-0" />
            <span className="text-xs font-medium truncate">
              {t("chat.group_only_admins_send", undefined, "Solo admins envían mensajes")}
            </span>
          </div>
          <Switch
            checked={Boolean(info?.announce)}
            disabled={busyAction === "announce" || loading || info?.selfIsAdmin === false}
            onCheckedChange={async (checked) => {
              setBusyAction("announce");
              try {
                await atualizarConfigFn({ data: { jid, announce: checked } });
                setInfo((prev) => (prev ? { ...prev, announce: checked } : prev));
                toast.success(t("chat.group_updated", undefined, "Grupo actualizado."));
              } catch (e: any) {
                toast.error(e?.message || t("chat.group_action_error", undefined, "No se pudo cambiar el ajuste (requiere ser admin)."));
              } finally {
                setBusyAction(null);
              }
            }}
          />
        </div>

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <SlidersHorizontal className="size-3.5 text-muted-foreground shrink-0" />
            <span className="text-xs font-medium truncate">
              {t("chat.group_only_admins_edit", undefined, "Solo admins editan info del grupo")}
            </span>
          </div>
          <Switch
            checked={Boolean(info?.locked)}
            disabled={busyAction === "locked" || loading || info?.selfIsAdmin === false}
            onCheckedChange={async (checked) => {
              setBusyAction("locked");
              try {
                await atualizarConfigFn({ data: { jid, locked: checked } });
                setInfo((prev) => (prev ? { ...prev, locked: checked } : prev));
                toast.success(t("chat.group_updated", undefined, "Grupo actualizado."));
              } catch (e: any) {
                toast.error(e?.message || t("chat.group_action_error", undefined, "No se pudo cambiar el ajuste (requiere ser admin)."));
              } finally {
                setBusyAction(null);
              }
            }}
          />
        </div>

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Clock className="size-3.5 text-muted-foreground shrink-0" />
            <span className="text-xs font-medium truncate">
              {t("chat.group_ephemeral", undefined, "Mensajes temporales")}
            </span>
          </div>
          <select
            value={String(info?.ephemeral ?? 0)}
            disabled={busyAction === "ephemeral" || loading || info?.selfIsAdmin === false}
            onChange={async (e) => {
              const ephemeral = Number(e.target.value) || 0;
              setBusyAction("ephemeral");
              try {
                await atualizarConfigFn({ data: { jid, ephemeral } });
                setInfo((prev) => (prev ? { ...prev, ephemeral } : prev));
                toast.success(t("chat.group_updated", undefined, "Grupo actualizado."));
              } catch (err: any) {
                toast.error(err?.message || t("chat.group_action_error", undefined, "No se pudo cambiar los mensajes temporales."));
              } finally {
                setBusyAction(null);
              }
            }}
            className="h-7 rounded-md border border-input bg-background px-2 text-[11px]"
          >
            <option value="0">Desactivados</option>
            <option value="86400">24 horas</option>
            <option value="604800">7 días</option>
            <option value="7776000">90 días</option>
          </select>
        </div>

        <div className="flex items-center gap-2 pt-1">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 text-xs flex-1 gap-1.5"
            disabled={busyAction === "invite"}
            onClick={() => void handleGetInvite(false)}
          >
            <Link2 className="size-3.5" />
            {t("chat.group_copy_invite", undefined, "Copiar enlace")}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 text-xs px-2 text-muted-foreground"
            disabled={busyAction === "revoke" || info?.selfIsAdmin === false}
            onClick={() => void handleGetInvite(true)}
            title={t("chat.group_revoke_invite", undefined, "Revocar y generar nuevo enlace")}
          >
            <RefreshCw className={`size-3.5 ${busyAction === "revoke" ? "animate-spin" : ""}`} />
          </Button>
        </div>
        {inviteLink && (
          <div className="text-[11px] font-mono bg-background border border-[var(--border)] rounded px-2 py-1 truncate select-all">
            {inviteLink}
          </div>
        )}
      </div>

      {/* Solicitudes de ingreso pendientes */}
      {info?.selfIsAdmin !== false && (
        <div className="space-y-2 rounded-xl border border-[var(--border)] p-3 bg-muted/10">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <UserCheck className="size-3.5 text-muted-foreground shrink-0" />
              <span className="text-[10px] uppercase tracking-wide text-muted-foreground font-medium truncate">
                {t("chat.group_join_requests", undefined, "Solicitudes de ingreso")}
              </span>
            </div>
            {(info?.joinRequests?.length ?? 0) > 0 && (
              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-primary/10 text-primary">
                {info?.joinRequests?.length}
              </span>
            )}
          </div>

          {(info?.joinRequests?.length ?? 0) > 0 && (
            <div className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)] bg-background overflow-hidden">
              {info?.joinRequests?.map((req) => (
                <div key={req.jid} className="flex items-center justify-between gap-2 px-2.5 py-1.5">
                  <div className="min-w-0">
                    <div className="text-xs font-medium truncate">{req.nome || req.numero || req.jid}</div>
                    {req.numero && req.nome && (
                      <div className="text-[10px] text-muted-foreground font-mono truncate">{req.numero}</div>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-6 text-emerald-600"
                      disabled={Boolean(busyAction)}
                      title={t("chat.group_approve_request", undefined, "Aprobar")}
                      onClick={() => void handleJoinRequest("approve", req.jid)}
                    >
                      <Check className="size-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-6 text-destructive"
                      disabled={Boolean(busyAction)}
                      title={t("chat.group_reject_request", undefined, "Rechazar")}
                      onClick={() => void handleJoinRequest("reject", req.jid)}
                    >
                      <X className="size-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="flex items-center gap-1.5">
            <Input
              placeholder="573001234567"
              value={manualJoinPhone}
              onChange={(e) => setManualJoinPhone(e.target.value)}
              className="h-7 text-xs font-mono"
            />
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="size-7 shrink-0 text-emerald-600"
              disabled={Boolean(busyAction) || !manualJoinPhone.trim()}
              title={t("chat.group_approve_request", undefined, "Aprobar")}
              onClick={() => void handleJoinRequest("approve", manualJoinPhone, true)}
            >
              <Check className="size-3.5" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="size-7 shrink-0 text-destructive"
              disabled={Boolean(busyAction) || !manualJoinPhone.trim()}
              title={t("chat.group_reject_request", undefined, "Rechazar")}
              onClick={() => void handleJoinRequest("reject", manualJoinPhone, true)}
            >
              <X className="size-3.5" />
            </Button>
          </div>
          <p className="text-[10px] text-muted-foreground leading-snug">
            {t("chat.group_join_requests_manual_hint", undefined, "Aprueba o rechaza por número solicitudes pendientes cuando el grupo exige aprobación de ingreso.")}
          </p>
        </div>
      )}

      {/* Agregar participante */}
      {info?.selfIsAdmin !== false && (
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{t("chat.group_add_participant", undefined, "Agregar miembros")}</p>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-6 px-2 text-[11px] gap-1 text-primary"
            onClick={() => setCrmPickerOpen((v) => !v)}
          >
            <BookUser className="size-3" />
            {crmPickerOpen ? "Cerrar contactos" : "Desde contactos CRM"}
          </Button>
        </div>

        {crmPickerOpen && (
          <div className="space-y-2 rounded-xl border border-[var(--border)] bg-muted/20 p-2.5">
            <Input
              placeholder="Buscar contacto o teléfono del CRM..."
              value={crmSearch}
              onChange={(e) => setCrmSearch(e.target.value)}
              className="h-7 text-xs bg-background"
            />
            <div className="max-h-40 overflow-y-auto divide-y divide-[var(--border)] rounded-lg border border-[var(--border)] bg-background">
              {crmLoading ? (
                <div className="p-2.5 text-[11px] text-muted-foreground text-center">Cargando contactos...</div>
              ) : crmContacts.length === 0 ? (
                <div className="p-2.5 text-[11px] text-muted-foreground text-center">Sin contactos coincidentes.</div>
              ) : (
                crmContacts.map((c) => {
                  const checked = selectedCrmPhones.includes(c.numero);
                  return (
                    <label key={c.numero} className="flex items-center gap-2 px-2.5 py-1.5 text-xs cursor-pointer hover:bg-muted/50">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          setSelectedCrmPhones((prev) =>
                            e.target.checked ? [...prev, c.numero] : prev.filter((x) => x !== c.numero),
                          );
                        }}
                        className="rounded border-input"
                      />
                      <span className="truncate font-medium flex-1">{c.nome || c.numero}</span>
                      <span className="text-[10px] text-muted-foreground font-mono">+{c.numero}</span>
                    </label>
                  );
                })
              )}
            </div>
            {selectedCrmPhones.length > 0 && (
              <Button
                type="button"
                size="sm"
                className="w-full h-7 text-xs gap-1.5"
                disabled={busyAction === "add"}
                onClick={() => void addParticipantsBatch(selectedCrmPhones)}
              >
                <UserPlus className="size-3.5" />
                Agregar {selectedCrmPhones.length} seleccionado{selectedCrmPhones.length > 1 ? "s" : ""}
              </Button>
            )}
          </div>
        )}

        <div className="flex items-center gap-1.5">
          <Input
            placeholder="573001234567, 5511999999999..."
            value={novoNumero}
            onChange={(e) => setNovoNumero(e.target.value)}
            className="h-8 text-xs font-mono"
            onKeyDown={(e) => { if (e.key === "Enter") void handleAddParticipant(); }}
          />
          <Button
            type="button"
            size="sm"
            className="h-8 px-2.5 gap-1 text-xs shrink-0"
            disabled={busyAction === "add" || !novoNumero.trim()}
            onClick={() => void handleAddParticipant()}
          >
            <UserPlus className="size-3.5" />
            {t("common.add", undefined, "Agregar")}
          </Button>
        </div>
        <p className="text-[10px] text-muted-foreground">Puedes pegar varios números separados por coma.</p>
      </div>
      )}

      {/* Participantes */}
      <div className="space-y-2">
        <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{t("chat.group_participants_label", undefined, "Participantes")}</p>
        {lista.length > 5 && (
          <Input
            placeholder={t("chat.group_search_participant", undefined, "Buscar participante")}
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            className="h-7 text-xs"
          />
        )}
        {lista.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            {loading
              ? t("chat.group_loading_participants", undefined, "Cargando participantes…")
              : t("chat.group_participants_unavailable", undefined, "Lista de participantes no disponible en esta conexión.")}
          </p>
        ) : (
          <div className="overflow-hidden rounded-lg border border-[var(--border)] divide-y divide-[var(--border)] max-h-72 overflow-y-auto">
            {lista.map((p) => {
              const numero = numeroParticipante(p.numero, p.jid);
              const targetId = numero || p.jid;
              const identificacao = p.nome || numero || "Participante";
              return (
                <div key={p.jid || numero} className="flex items-center gap-2 px-2.5 py-2">
                  <AvatarViewer name={identificacao} size={30} src={p.foto_url ?? undefined} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-medium">{identificacao}</div>
                    <div className="text-[10px] text-muted-foreground font-mono truncate">
                      {numero || t("chat.group_number_hidden", undefined, "Número oculto")}
                    </div>
                  </div>
                  {p.admin && (
                    <span className="text-[9px] uppercase rounded px-1.5 py-0.5 bg-muted text-muted-foreground shrink-0">
                      {p.superadmin ? "dono" : "admin"}
                    </span>
                  )}
                  {numero && (
                    <>
                      {onOpenPrivate && (
                        <Button variant="ghost" size="icon" className="size-7 shrink-0" title={t("chat.group_open_private", undefined, "Conversar en privado")} onClick={() => onOpenPrivate(numero, p.nome)}>
                          <MessageCircle className="size-3.5" />
                        </Button>
                      )}
                      <Button variant="ghost" size="icon" className="size-7 shrink-0" title={t("chat.copy_number", undefined, "Copiar número")} onClick={() => { navigator.clipboard.writeText(numero); toast.success(t("common.copied", undefined, "Copiado")); }}>
                        <Copy className="size-3" />
                      </Button>
                    </>
                  )}
                  {targetId && !p.superadmin && info?.selfIsAdmin !== false && (
                    <>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-7 shrink-0"
                        disabled={Boolean(busyAction)}
                        title={p.admin ? t("chat.group_demote", undefined, "Quitar admin") : t("chat.group_promote", undefined, "Hacer admin")}
                        onClick={() => void handleParticipantAction(p.admin ? "demote" : "promote", targetId)}
                      >
                        {p.admin ? <ShieldOff className="size-3 text-amber-600" /> : <Shield className="size-3 text-blue-600" />}
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-7 shrink-0 text-destructive"
                        disabled={Boolean(busyAction)}
                        title={t("chat.group_remove_participant", undefined, "Quitar del grupo")}
                        onClick={() => void handleParticipantAction("remove", targetId)}
                      >
                        <UserMinus className="size-3" />
                      </Button>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Medios del grupo */}
      {!hideMediaTab && (
        <div className="space-y-2">
          <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{t("chat.group_media", undefined, "Archivos del grupo")}</p>
          <ConversationMediaTab numero={jid} contatoNome={nome} />
        </div>
      )}

      {/* Salir del grupo */}
      <div className="pt-2 border-t border-[var(--border)]">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="w-full h-8 text-xs text-destructive border-destructive/30 hover:bg-destructive/10 hover:text-destructive gap-1.5"
          disabled={Boolean(busyAction)}
          onClick={() => void handleLeaveGroup()}
        >
          <LogOut className="size-3.5" />
          {t("chat.group_leave", undefined, "Salir de este grupo")}
        </Button>
      </div>
    </div>
  );
}
