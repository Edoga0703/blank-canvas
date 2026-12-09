import { useEffect, useState } from "react";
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
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { AvatarViewer } from "@/components/ui/avatar-viewer";
import { ConversationMediaTab } from "@/components/chat/conversation-media-panel";
import {
  atualizarConfigGrupo,
  detalhesGrupo,
  gerenciarParticipanteGrupo,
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

  const [info, setInfo] = useState<GrupoDetalhe | null>(null);
  const [loading, setLoading] = useState(false);
  const [busca, setBusca] = useState("");
  const [novoNumero, setNovoNumero] = useState("");
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [inviteLink, setInviteLink] = useState<string | null>(null);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState("");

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
    setInviteLink(null);
    setEditingName(false);
    void carregar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jid]);

  const nome = info?.nome || nomeFallback || t("chat.whatsapp_group", undefined, "Grupo de WhatsApp");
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

  return (
    <div className="flex-1 overflow-y-auto overflow-x-hidden p-4 min-w-0 space-y-5">
      {/* Encabezado */}
      <div className="flex items-center gap-3 min-w-0">
        <AvatarViewer name={nome} size={44} src={info?.foto_url ?? undefined} />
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
              <button
                type="button"
                onClick={() => { setNameDraft(nome); setEditingName(true); }}
                className="text-muted-foreground hover:text-foreground shrink-0"
                title={t("common.edit", undefined, "Editar")}
              >
                <Pencil className="size-3" />
              </button>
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

      {info?.descricao && (
        <div className="space-y-1">
          <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{t("chat.group_description", undefined, "Descripción")}</p>
          <p className="text-xs whitespace-pre-wrap break-words">{info.descricao}</p>
        </div>
      )}

      {/* Gestión del grupo (Enlace + Solo admins) */}
      <div className="space-y-2.5 rounded-xl border border-[var(--border)] p-3 bg-muted/20">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Lock className="size-3.5 text-muted-foreground shrink-0" />
            <span className="text-xs font-medium truncate">
              {t("chat.group_only_admins_send", undefined, "Solo admins envían mensajes")}
            </span>
          </div>
          <Switch
            checked={Boolean(info?.announce)}
            disabled={busyAction === "announce" || loading}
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
            disabled={busyAction === "revoke"}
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

      {/* Agregar participante */}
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
              const targetId = p.jid || numero;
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
                  {targetId && !p.superadmin && (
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
