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
  detalhesGrupo,
  gerenciarParticipanteGrupo,
  gerenciarSolicitacoesGrupo,
  linkConviteGrupo,
  type GrupoDetalhe,
} from "@/lib/grupos.functions";
import { useLanguage } from "@/lib/i18n/context";

function numeroParticipante(numero: string | null, jid: string) {
  return numero || (!jid.includes("@lid") ? jid.split("@")[0]?.replace(/\D/g, "") : "") || "";
}

export function GrupoDetailsPanel({
  jid,
  nomeFallback,
  onOpenPrivate,
  onGroupUpdated,
}: {
  jid: string;
  nomeFallback?: string | null;
  onOpenPrivate: (numero: string, nome: string | null) => void;
  onGroupUpdated?: () => void;
}) {
  const { t } = useLanguage();
  const fetchDetalhes = useServerFn(detalhesGrupo);
  const gerenciarParticipanteFn = useServerFn(gerenciarParticipanteGrupo);
  const linkConviteFn = useServerFn(linkConviteGrupo);
  const atualizarConfigFn = useServerFn(atualizarConfigGrupo);
  const atualizarFotoFn = useServerFn(atualizarFotoGrupo);
  const gerenciarSolicitacoesFn = useServerFn(gerenciarSolicitacoesGrupo);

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
    void carregar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jid]);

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

  async function handleAddParticipant() {
    const clean = novoNumero.replace(/\D/g, "");
    if (clean.length < 7) {
      toast.error(t("chat.group_invalid_phone", undefined, "Ingresa un número válido con código de país."));
      return;
    }
    setBusyAction("add");
    try {
      await gerenciarParticipanteFn({ data: { jid, action: "add", participantes: [clean] } });
      setNovoNumero("");
      toast.success(t("chat.group_participant_added", undefined, "Participante agregado al grupo."));
      await carregar();
    } catch (e: any) {
      toast.error(e?.message || t("chat.group_action_error", undefined, "No se pudo completar la acción (¿eres admin del grupo?)."));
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

      {/* Gestión del grupo (Enlace + Solo admins) */}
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
      <div className="space-y-1.5">
        <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{t("chat.group_add_participant", undefined, "Agregar participante")}</p>
        <div className="flex items-center gap-1.5">
          <Input
            placeholder="573001234567"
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
                      <Button variant="ghost" size="icon" className="size-7 shrink-0" title={t("chat.group_open_private", undefined, "Conversar en privado")} onClick={() => onOpenPrivate(numero, p.nome)}>
                        <MessageCircle className="size-3.5" />
                      </Button>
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
      <div className="space-y-2">
        <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{t("chat.group_media", undefined, "Archivos del grupo")}</p>
        <ConversationMediaTab numero={jid} contatoNome={nome} />
      </div>
    </div>
  );
}
