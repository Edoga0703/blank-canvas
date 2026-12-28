import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogDescription,
} from "@/components/ui/dialog";
import {
  Popover, PopoverContent, PopoverTrigger,
} from "@/components/ui/popover";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { toast } from "sonner";
import {
  Loader2, UserPlus, Upload, Eye, EyeOff, Pencil, Trash2, ShieldCheck, Shield, User,
  Users as UsersIcon, ShieldAlert, ScrollText, Search, MessageSquare, Filter,
  KeyRound, Circle, ListOrdered, Target, ChevronDown, ChevronUp, Lock, BarChart3,
} from "lucide-react";
import {
  listTeam, inviteMember, updateMember, removeMember, setMemberActive, getMemberOffboardingSummary,
  listCompanyInstances, listCompanyRoles, listCompanyPipelines, type CompanyRole, type OffboardingStrategy,
} from "@/lib/team.functions";
import {
  PERMISSION_GROUPS,
  PERMISSION_PRESETS,
  NON_DELEGABLE_PERMISSIONS,
  resolveEffectivePermissions,
  detectPresetFromPermissions,
  type PermissionPresetId,
} from "@/lib/permissions";
import { listDepartments, type Department } from "@/lib/departments.functions";
import { usePlanFeatures } from "@/hooks/use-plan-features";
import { PlanUsageBadge } from "@/components/plan-usage-badge";
import { FuncoesTab } from "./funcoes-tab";
import { LogsTab } from "./logs-tab";
import { DistribuicaoTab } from "./distribuicao-tab";
import { EquipeDesempenhoTab } from "./equipe-desempenho-tab";
import { useLanguage } from "@/lib/i18n/context";



type Member = {
  id: string;
  user_id: string;
  role: "owner" | "admin" | "atendente";
  ativo: boolean;
  email: string | null;
  nome: string | null;
  avatar_url?: string | null;
  max_chats?: number | null;
  custom_role_id?: string | null;
  permissions_override?: Record<string, boolean> | null;
  last_login_at?: string | null;
  last_login_ip?: string | null;
  last_seen_at?: string | null;
  departments: { id: string; nome: string; cor: string | null }[];
  instances: { id: string; instance_name: string; display_name: string | null; numero: string | null }[];
  pipeline_ids?: string[];
};

const ONLINE_WINDOW_MS = 5 * 60 * 1000;

function formatPhone(n: string | null): string {
  const d = String(n || "").replace(/\D/g, "");
  if (!d) return "";
  if (d.length >= 12) return `+${d.slice(0, 2)} (${d.slice(2, 4)}) ${d.slice(4, d.length - 4)}-${d.slice(-4)}`;
  return `+${d}`;
}

function timeAgo(
  iso: string | null | undefined,
  tr: (es: string, pt: string, en: string) => string,
): string {
  if (!iso) return tr("Nunca", "Nunca", "Never");
  const diff = Date.now() - new Date(iso).getTime();
  if (diff < 60 * 1000) return tr("hace menos de un minuto", "há menos de um minuto", "less than a minute ago");
  const m = Math.floor(diff / 60000);
  if (m < 60) return tr(`hace ${m} min`, `há ${m} min`, `${m}m ago`);
  const h = Math.floor(m / 60);
  if (h < 24) return tr(`hace ${h} h`, `há ${h} h`, `${h}h ago`);
  const d = Math.floor(h / 24);
  return tr(
    `hace ${d} ${d === 1 ? "día" : "días"}`,
    `há ${d} ${d === 1 ? "dia" : "dias"}`,
    `${d} ${d === 1 ? "day" : "days"} ago`,
  );
}

function initials(s: string) {
  return (s || "?").trim().slice(0, 1).toUpperCase();
}

const AVATAR_TONES = ["#ef4444", "#f59e0b", "#10b981", "#3b82f6", "#8b5cf6", "#ec4899", "#0ea5e9", "#14b8a6"];
function toneFor(seed: string) {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return AVATAR_TONES[h % AVATAR_TONES.length];
}

/**
 * Full Usuários module: header + tabs + KPIs + filters + table + dialog.
 * `showHeader` renders the "Usuários" page title and "+ Novo Usuário" action.
 */
export function EquipeTab({ isOwner, role, showHeader = false }: { isOwner: boolean; role?: string; showHeader?: boolean }) {
  const { t, tr } = useLanguage();
  const [tab, setTab] = useState("usuarios");
  const [createSignal, setCreateSignal] = useState(0);

  return (
    <div className="space-y-4 sm:space-y-5">
      {showHeader && (
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight">{t("users.title", undefined, "Usuários")}</h1>
            <p className="text-xs sm:text-sm text-muted-foreground">{t("users.subtitle", undefined, "Gerencie usuários, funções e permissões")}</p>
          </div>
          {tab === "usuarios" && (role === "owner" || role === "admin") && (
            <Button size="sm" className="h-9 shrink-0" onClick={() => setCreateSignal((v) => v + 1)}>
              <UserPlus className="size-4 mr-1.5" /> <span className="hidden sm:inline">{t("users.invite_user", undefined, "Novo Usuário")}</span><span className="sm:hidden">Novo</span>
            </Button>
          )}
        </div>
      )}

      <Tabs value={tab} onValueChange={setTab} className="w-full">
        <TabsList className="w-full sm:w-auto flex flex-wrap sm:flex-nowrap">
          <TabsTrigger value="usuarios" className="text-xs sm:text-sm"><UsersIcon className="size-4 sm:mr-1.5" /> <span className="hidden sm:inline">{tr("Usuarios", "Usuários", "Users")}</span><span className="sm:hidden ml-1">{tr("Usuarios", "Usuários", "Users")}</span></TabsTrigger>
          <TabsTrigger value="distribuicao" className="text-xs sm:text-sm"><ListOrdered className="size-4 sm:mr-1.5" /> <span className="ml-1 sm:ml-0">{tr("Distribución", "Distribuição", "Distribution")}</span></TabsTrigger>
          {(role === "owner" || role === "admin") && (
            <>
              <TabsTrigger value="desempenho" className="text-xs sm:text-sm"><BarChart3 className="size-4 sm:mr-1.5" /> <span className="ml-1 sm:ml-0">{tr("Desempeño", "Desempenho", "Performance")}</span></TabsTrigger>
              <TabsTrigger value="funcoes" className="text-xs sm:text-sm"><ShieldAlert className="size-4 sm:mr-1.5" /> <span className="ml-1 sm:ml-0">{tr("Roles", "Funções", "Roles")}</span></TabsTrigger>
              <TabsTrigger value="logs" className="text-xs sm:text-sm"><ScrollText className="size-4 sm:mr-1.5" /> <span className="ml-1 sm:ml-0">{tr("Registros", "Logs", "Logs")}</span></TabsTrigger>
            </>
          )}
        </TabsList>

        <TabsContent value="usuarios" className="mt-5">
          <UsuariosPanel isOwner={isOwner} userRole={role} createSignal={createSignal} showInlineCreate={!showHeader} />
        </TabsContent>
        <TabsContent value="distribuicao" className="mt-5">
          <DistribuicaoTab />
        </TabsContent>

        {(role === "owner" || role === "admin") && (
          <>
            <TabsContent value="desempenho" className="mt-5">
              <EquipeDesempenhoTab />
            </TabsContent>
            <TabsContent value="funcoes" className="mt-5">
              <FuncoesTab />
            </TabsContent>
            <TabsContent value="logs" className="mt-5">
              <LogsTab />
            </TabsContent>
          </>
        )}
      </Tabs>
    </div>
  );
}

function UsuariosPanel({
  isOwner,
  userRole,
  createSignal,
  showInlineCreate,
}: {
  isOwner: boolean;
  userRole?: string;
  createSignal: number;
  showInlineCreate: boolean;
}) {
  const { t, tr } = useLanguage();
  const list = useServerFn(listTeam);
  const invite = useServerFn(inviteMember);
  const update = useServerFn(updateMember);
  const remove = useServerFn(removeMember);
  const toggleActive = useServerFn(setMemberActive);
  const listInst = useServerFn(listCompanyInstances);
  const listRoles = useServerFn(listCompanyRoles);
  const listDeps = useServerFn(listDepartments);
  const listPipes = useServerFn(listCompanyPipelines);
  const plan = usePlanFeatures();

  const [members, setMembers] = useState<Member[]>([]);
  const [seatsInfo, setSeatsInfo] = useState<{ used: number; max: number }>({ used: 0, max: 0 });
  const [instances, setInstances] = useState<any[]>([]);
  const [roles, setRoles] = useState<CompanyRole[]>([]);
  const [deps, setDeps] = useState<Department[]>([]);
  const [pipes, setPipes] = useState<{ id: string; nome: string }[]>([]);
  const [depPipes, setDepPipes] = useState<{ department_id: string; pipeline_id: string }[]>([]);
  const [loading, setLoading] = useState(true);

  const [q, setQ] = useState("");
  const [filterRole, setFilterRole] = useState<string>("todos");
  const [filterStatus, setFilterStatus] = useState<string>("todos");
  const [filterDep, setFilterDep] = useState<string>("todos");

  const fetchOffboardingSummary = useServerFn(getMemberOffboardingSummary);
  const [dlgOpen, setDlgOpen] = useState(false);
  const [editing, setEditing] = useState<Member | null>(null);
  const [offboardTarget, setOffboardTarget] = useState<{ member: Member; mode: "deactivate" | "remove" } | null>(null);
  const [offboardSummary, setOffboardSummary] = useState<{
    assignedCards: number;
    pendingTransfers: number;
    activeQueueMemberships: number;
  } | null>(null);
  const [offboardLoading, setOffboardLoading] = useState(false);
  const [offboardStrategy, setOffboardStrategy] = useState<OffboardingStrategy>("unassign");
  const [offboardAssigneeId, setOffboardAssigneeId] = useState<string>("");
  const [offboardBusy, setOffboardBusy] = useState(false);

  async function openOffboard(member: Member, mode: "deactivate" | "remove") {
    setOffboardTarget({ member, mode });
    setOffboardSummary(null);
    setOffboardStrategy("unassign");
    setOffboardAssigneeId("");
    setOffboardLoading(true);
    try {
      const res = await fetchOffboardingSummary({ data: { memberId: member.id } });
      setOffboardSummary({
        assignedCards: res.assignedCards,
        pendingTransfers: res.pendingTransfers,
        activeQueueMemberships: res.activeQueueMemberships,
      });
    } catch (e: any) {
      toast.error(e?.message || tr("Error al consultar la cartera del miembro", "Erro ao consultar carteira do membro", "Error loading member portfolio"));
    } finally {
      setOffboardLoading(false);
    }
  }

  async function confirmOffboard() {
    if (!offboardTarget) return;
    if (offboardStrategy === "user" && !offboardAssigneeId) {
      toast.error(tr("Selecciona al miembro que recibirá la cartera.", "Selecione o membro que receberá a carteira.", "Select the member who will receive the portfolio."));
      return;
    }
    setOffboardBusy(true);
    try {
      const { member, mode } = offboardTarget;
      const payload = {
        memberId: member.id,
        reassignStrategy: offboardStrategy,
        targetAssigneeUserId: offboardStrategy === "user" ? offboardAssigneeId : null,
      };
      const res = mode === "deactivate"
        ? await toggleActive({ data: { ...payload, ativo: false } })
        : await remove({ data: payload });
      const count = Number((res as any)?.reassignedCount ?? 0);
      toast.success(
        mode === "deactivate"
          ? tr(`Usuario desactivado (${count} lead(s) reasignado(s)).`, `Usuário desativado (${count} lead(s) reatribuído(s)).`, `User deactivated (${count} lead(s) reassigned).`)
          : tr(`Usuario eliminado (${count} lead(s) reasignado(s)).`, `Usuário removido (${count} lead(s) reatribuído(s)).`, `User removed (${count} lead(s) reassigned).`),
      );
      setOffboardTarget(null);
      await Promise.all([reload(), plan.refresh()]);
    } catch (e: any) {
      toast.error(e?.message || tr("Error al completar la baja del miembro", "Falha ao concluir offboarding", "Failed to complete offboarding"));
    } finally {
      setOffboardBusy(false);
    }
  }

  // Form state
  const [nome, setNome] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPwd, setShowPwd] = useState(false);
  const [role, setRole] = useState<PermissionPresetId>("atendente");
  const [customRoleId, setCustomRoleId] = useState<string>("__none__");
  const [permOverride, setPermOverride] = useState<Record<string, boolean>>(() => ({
    ...PERMISSION_PRESETS.atendente.permissions,
  }));
  const [permsExpanded, setPermsExpanded] = useState(false);
  const [maxChats, setMaxChats] = useState<number>(5);
  const [selDeps, setSelDeps] = useState<string[]>([]);
  const [selInsts, setSelInsts] = useState<string[]>([]);
  const [selPipes, setSelPipes] = useState<string[]>([]);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [existingAvatar, setExistingAvatar] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function reload() {
    setLoading(true);
    try {
      const [r, i, cr, dp, pp] = await Promise.all([list(), listInst(), listRoles(), listDeps(), listPipes()]);
      setMembers((r as any).members as any);
      setSeatsInfo({
        used: Number((r as any).usedSeats ?? (r as any).members?.filter((m: any) => m.ativo !== false).length ?? 0),
        max: Number((r as any).maxSeats ?? plan.limites.usuarios ?? 1),
      });
      setInstances((i as any).instances || []);
      setRoles(cr as any);
      setDeps(dp as any);
      setPipes(((pp as any)?.pipelines ?? []) as any);
      setDepPipes(((pp as any)?.departmentPipelines ?? []) as any);
    } catch (e: any) { toast.error(e?.message); }
    finally { setLoading(false); }
  }

  useEffect(() => {
    void reload();
    const onUpdate = () => { void reload(); };
    window.addEventListener("profile:updated", onUpdate);
    return () => window.removeEventListener("profile:updated", onUpdate);
  }, []);

  function resetForm() {
    setEditing(null);
    setNome(""); setEmail(""); setPassword(""); setRole("atendente");
    setCustomRoleId("__none__");
    setPermOverride({ ...PERMISSION_PRESETS.atendente.permissions });
    setPermsExpanded(false);
    setMaxChats(5); setSelDeps([]); setSelInsts([]); setSelPipes([]);
    setAvatarPreview(null); setExistingAvatar(null);
    if (fileRef.current) fileRef.current.value = "";
  }

  function applyPreset(presetId: PermissionPresetId) {
    setRole(presetId);
    setPermOverride({ ...PERMISSION_PRESETS[presetId].permissions });
  }

  function openCreate() {
    const used = seatsInfo.max > 0 ? seatsInfo.used : plan.usage.usuarios;
    const limit = seatsInfo.max > 0 ? seatsInfo.max : plan.limites.usuarios;
    if (limit < 999999 && used >= limit) {
      toast.error(
        tr(
          "Límite de usuarios del plan alcanzado. Sube de plan en Configuración → Plan.",
          "Limite de usuários do plano atingido. Faça upgrade em Configurações → Plano.",
          "Plan user limit reached. Upgrade in Settings → Plan.",
        ),
      );
      return;
    }
    resetForm();
    setDlgOpen(true);
  }
  function openEdit(m: Member) {
    resetForm();
    setEditing(m);
    setNome(m.nome || "");
    setEmail(m.email || "");
    const detected = detectPresetFromPermissions(m.role, m.permissions_override);
    const customRolePerms = roles.find((r) => r.id === m.custom_role_id)?.permissions ?? null;
    setRole(detected);
    setPermOverride(
      resolveEffectivePermissions({
        role: m.role,
        customRolePermissions: customRolePerms,
        permissionsOverride: m.permissions_override ?? null,
      }),
    );
    setCustomRoleId(m.custom_role_id || "__none__");
    setMaxChats(m.max_chats ?? 5);
    setSelDeps(m.departments.map((d) => d.id));
    setSelInsts(m.instances.map((i) => i.id));
    setSelPipes(m.pipeline_ids ?? []);
    setExistingAvatar(m.avatar_url || null);
    setDlgOpen(true);
  }

  // External create trigger from page header
  useEffect(() => {
    if (createSignal > 0) openCreate();
  }, [createSignal]);

  function onPickPhoto(f: File | null) {
    if (!f) return;
    if (f.size > 3 * 1024 * 1024) return toast.error(tr("Foto máx. 3 MB", "Foto máx. 3MB", "Max photo size 3 MB"));
    const r = new FileReader();
    r.onload = () => setAvatarPreview(r.result as string);
    r.readAsDataURL(f);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const payload = {
        nome, role,
        avatarBase64: avatarPreview,
        max_chats: maxChats,
        custom_role_id: customRoleId === "__none__" ? null : customRoleId,
        permissions_override: role === "admin" ? {} : permOverride,
        department_ids: selDeps,
        instance_ids: selInsts,
        pipeline_ids: selPipes,
      };
      if (editing) {
        await update({ data: { memberId: editing.id, password: password || undefined, ...payload } });
        toast.success(tr("Usuario actualizado", "Usuário atualizado", "User updated"));
      } else {
        await invite({ data: { email, password, ...payload } });
        toast.success(tr("Usuario registrado", "Usuário cadastrado", "User created"));
      }
      setDlgOpen(false); resetForm();
      await Promise.all([reload(), plan.refresh()]);
    } catch (e: any) { toast.error(e?.message); }
    finally { setBusy(false); }
  }

  const isOnline = (m: Member) => {
    if (!m.ativo) return false;
    const lastSeen = m.last_seen_at || m.last_login_at;
    if (!lastSeen) return false;
    return Date.now() - new Date(lastSeen).getTime() < ONLINE_WINDOW_MS;
  };

  const kpis = useMemo(() => ({
    total: members.length,
    online: members.filter(isOnline).length,
    admins: members.filter((m) => m.role === "owner" || m.role === "admin").length,
    atendentes: members.filter((m) => m.role === "atendente").length,
  }), [members]);

  const filtered = members.filter((m) => {
    if (filterStatus === "ativos" && !m.ativo) return false;
    if (filterStatus === "inativos" && m.ativo) return false;
    if (filterStatus === "online" && !isOnline(m)) return false;
    if (filterRole !== "todos") {
      if (filterRole === "admin" && !(m.role === "owner" || m.role === "admin")) return false;
      if (filterRole === "atendente" && m.role !== "atendente") return false;
    }
    if (filterDep !== "todos" && !m.departments.some((d) => d.id === filterDep)) return false;
    if (q) {
      const s = q.toLowerCase();
      if (!(m.nome || "").toLowerCase().includes(s) && !(m.email || "").toLowerCase().includes(s)) return false;
    }
    return true;
  });

  function toggleFromArray(arr: string[], v: string, setter: (a: string[]) => void) {
    setter(arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);
  }

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-3">
        <KpiCard label="Total" value={kpis.total} loading={loading}
          icon={<UsersIcon className="size-4" />} tone="bg-muted text-muted-foreground" />
        <KpiCard label={tr("En línea", "Online", "Online")} value={kpis.online} loading={loading}
          icon={<Circle className="size-3 fill-emerald-500 text-emerald-500" />} tone="bg-emerald-500/10 text-emerald-600" />
        <KpiCard label="Admins" value={kpis.admins} loading={loading}
          icon={<ShieldCheck className="size-4" />} tone="bg-violet-500/10 text-violet-600" />
        <KpiCard label={tr("Agentes", "Atendentes", "Agents")} value={kpis.atendentes} loading={loading}
          icon={<User className="size-4" />} tone="bg-primary/10 text-primary" />
      </div>

      {/* Filters bar */}
      <div className="flex items-center gap-2 flex-wrap">
        <div className="relative flex-1 min-w-0 sm:min-w-[240px] max-w-full sm:max-w-md">
          <Search className="size-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input className="pl-9 h-9 sm:h-10 rounded-xl bg-background" placeholder={t("users.search_placeholder", undefined, "Buscar usuário...")} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>

        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline" className="h-9 sm:h-10 rounded-xl shrink-0 px-3">
              <Filter className="size-4 sm:mr-1.5" /> <span className="hidden sm:inline">{t("users.filters", undefined, "Filtros")}</span>
            </Button>
          </PopoverTrigger>

          <PopoverContent className="w-64 p-3 space-y-3">
            <div>
              <Label className="text-xs">{tr("Rol / Función", "Função", "Role")}</Label>
              <Select value={filterRole} onValueChange={setFilterRole}>
                <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos">{tr("Todas", "Todas", "All")}</SelectItem>
                  <SelectItem value="admin">Admins</SelectItem>
                  <SelectItem value="atendente">{tr("Agentes", "Atendentes", "Agents")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs">{tr("Estado", "Status", "Status")}</Label>
              <Select value={filterStatus} onValueChange={setFilterStatus}>
                <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos">{tr("Todos", "Todos", "All")}</SelectItem>
                  <SelectItem value="online">{tr("En línea", "Online", "Online")}</SelectItem>
                  <SelectItem value="ativos">{tr("Activos", "Ativos", "Active")}</SelectItem>
                  <SelectItem value="inativos">{tr("Inactivos", "Inativos", "Inactive")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs">Departamento</Label>
              <Select value={filterDep} onValueChange={setFilterDep}>
                <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos">Todos</SelectItem>
                  {deps.map((d) => <SelectItem key={d.id} value={d.id}>{d.nome}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </PopoverContent>
        </Popover>

        <div className="ml-auto flex items-center gap-2 sm:gap-3 flex-wrap">
          {(() => {
            const used = seatsInfo.max > 0 ? seatsInfo.used : plan.usage.usuarios;
            const limit = seatsInfo.max > 0 ? seatsInfo.max : plan.limites.usuarios;
            const atLimit = limit < 999999 && used >= limit;
            return (
              <>
                <div className="flex items-center gap-2">
                  <Badge variant={atLimit ? "destructive" : "outline"} className="text-xs font-medium">
                    {used} / {limit >= 999999 ? "∞" : limit} {tr("usuarios utilizados", "usuários utilizados", "users used")}
                  </Badge>
                  {atLimit && (
                    <Link to="/app/configuracoes" search={{ tab: "plano" } as any} className="text-xs text-primary underline font-medium">
                      {tr("Ampliar plan", "Ampliar plano", "Upgrade plan")}
                    </Link>
                  )}
                </div>
                {showInlineCreate && (userRole === "owner" || userRole === "admin") && (
                  <Button size="sm" className="h-9 sm:h-10" disabled={atLimit} onClick={openCreate}>
                    <UserPlus className="size-4 sm:mr-1.5" /> <span className="hidden sm:inline">{tr("Nuevo Usuario", "Novo Usuário", "New User")}</span>
                  </Button>
                )}
              </>
            );
          })()}
        </div>

      </div>

      {/* Table */}
      <Card className="overflow-hidden">
        {loading ? (
          <div className="p-12 grid place-items-center"><Loader2 className="animate-spin text-muted-foreground" /></div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center text-sm text-muted-foreground">
            {tr("No se encontraron usuarios.", "Nenhum usuário encontrado.", "No users found.")}
          </div>
        ) : (
          <>
          {/* Mobile cards */}
          <div className="md:hidden divide-y">
            {filtered.map((m) => {
              const isOwnerRow = m.role === "owner";
              const customRole = roles.find((r) => r.id === m.custom_role_id);
              const online = isOnline(m);
              const tone = toneFor(m.email || m.id);
              return (
                <div key={m.id} className="p-3 flex items-start gap-3">
                  <div className="relative shrink-0">
                    <Avatar className="size-10">
                      {m.avatar_url ? <AvatarImage src={m.avatar_url} /> : null}
                      <AvatarFallback style={{ background: tone, color: "white" }}>
                        {initials(m.nome || m.email || "?")}
                      </AvatarFallback>
                    </Avatar>
                    <span className={`absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full ring-2 ring-background ${online ? "bg-emerald-500" : "bg-slate-300"}`} aria-hidden />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="font-medium text-[14px] truncate">{m.nome || m.email?.split("@")[0] || tr("Sin nombre", "Sem nome", "No name")}</div>
                    <div className="text-[12px] text-muted-foreground truncate">{m.email}</div>
                    <div className="flex flex-wrap items-center gap-1 mt-1.5">
                      <span className="inline-flex items-center gap-1 text-[11px] px-1.5 py-0.5 rounded-full bg-muted text-muted-foreground">
                        {(() => {
                          const pId = detectPresetFromPermissions(m.role, m.permissions_override);
                          if (isOwnerRow) return <><ShieldCheck className="size-3 text-primary" /> {tr("Propietario", "Proprietário", "Owner")}</>;
                          if (m.role === "admin") return <><ShieldCheck className="size-3 text-primary" /> Admin</>;
                          if (pId === "supervisor") return <><Shield className="size-3 text-amber-600" /> Supervisor</>;
                          if (pId === "marketing") return <><Target className="size-3 text-violet-600" /> Marketing</>;
                          return <><User className="size-3" /> {tr("Agente", "Atendente", "Agent")}</>;
                        })()}
                      </span>
                      {m.instances.length > 0 && (
                        <span className="inline-flex items-center gap-1 text-[11px] px-1.5 py-0.5 rounded-full bg-blue-500/10 text-blue-600">
                          <MessageSquare className="size-3" /> {m.instances[0].display_name || m.instances[0].instance_name}
                        </span>
                      )}
                      <span className={`inline-flex items-center gap-1 text-[11px] font-medium px-1.5 py-0.5 rounded-full ${
                        online ? "bg-emerald-500/10 text-emerald-600" : m.ativo ? "bg-slate-500/10 text-slate-600" : "bg-red-500/10 text-red-600"
                      }`}>
                        {online ? tr("En línea", "Online", "Online") : m.ativo ? tr("Desconectado", "Offline", "Offline") : tr("Inactivo", "Inativo", "Inactive")}
                      </span>
                      {customRole && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-primary bg-primary/10 rounded-full px-1.5 py-0.5">
                          <KeyRound className="size-3" /> {customRole.nome}
                        </span>
                      )}
                      {m.departments.slice(0, 2).map((d) => (
                        <span key={d.id} className="text-[11px] px-1.5 py-0.5 rounded-full font-medium"
                          style={{ background: (d.cor || "#94a3b8") + "22", color: d.cor || "#475569" }}>
                          {d.nome}
                        </span>
                      ))}
                      {m.departments.length > 2 && (
                        <span className="text-[11px] px-1.5 py-0.5 rounded-full bg-muted text-muted-foreground">+{m.departments.length - 2}</span>
                      )}
                    </div>
                    <div className="text-[11px] text-muted-foreground mt-1">{tr("Último acceso", "Último acesso", "Last login")}: {timeAgo(m.last_login_at, tr)}</div>
                  </div>
                  <div className="flex flex-col items-center gap-0.5 shrink-0">
                    {(userRole === "owner" || userRole === "admin") && (
                      <button aria-label={tr("Editar", "Editar", "Edit")} onClick={() => openEdit(m)}
                        className="size-8 rounded-md grid place-items-center hover:bg-muted text-muted-foreground">
                        <Pencil className="size-4" />
                      </button>
                    )}
                    {!isOwnerRow && (userRole === "owner" || userRole === "admin") && (
                      <button aria-label={m.ativo ? tr("Desactivar", "Desativar", "Deactivate") : tr("Activar", "Ativar", "Activate")}
                        onClick={() => {
                          if (m.ativo) void openOffboard(m, "deactivate");
                          else void toggleActive({ data: { memberId: m.id, ativo: true } }).then(reload).catch((e) => toast.error(e?.message));
                        }}
                        className="size-8 rounded-md grid place-items-center hover:bg-muted text-muted-foreground">
                        <ShieldAlert className="size-4" />
                      </button>
                    )}
                    {!isOwnerRow && (userRole === "owner" || userRole === "admin") && (
                      <button aria-label={tr("Eliminar", "Excluir", "Delete")} onClick={() => void openOffboard(m, "remove")}
                        className="size-8 rounded-md grid place-items-center hover:bg-destructive/10 text-muted-foreground hover:text-destructive">
                        <Trash2 className="size-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="hidden md:block overflow-x-auto">

            <table className="w-full text-sm">
              <thead>
                <tr className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground border-b bg-muted/30">
                  <th className="text-left px-5 py-3">{tr("Usuario", "Usuário", "User")}</th>
                  <th className="text-left px-5 py-3">{tr("Departamentos", "Departamentos", "Departments")}</th>
                  <th className="text-left px-5 py-3">{tr("Conexión", "Conexão", "Connection")}</th>
                  <th className="text-left px-5 py-3">{tr("Rol / Función", "Função", "Role")}</th>
                  <th className="text-left px-5 py-3">{tr("Estado", "Status", "Status")}</th>
                  <th className="text-left px-5 py-3">{tr("Último acceso", "Último acesso", "Last login")}</th>
                  <th className="text-right px-5 py-3">{tr("Acciones", "Ações", "Actions")}</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {filtered.map((m) => {
                  const isOwnerRow = m.role === "owner";
                  const customRole = roles.find((r) => r.id === m.custom_role_id);
                  const online = isOnline(m);
                  const tone = toneFor(m.email || m.id);
                  return (
                    <tr key={m.id} className="hover:bg-muted/30 transition-colors">
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-3">
                          <div className="relative">
                            <Avatar className="size-9">
                              {m.avatar_url ? <AvatarImage src={m.avatar_url} /> : null}
                              <AvatarFallback style={{ background: tone, color: "white" }}>
                                {initials(m.nome || m.email || "?")}
                              </AvatarFallback>
                            </Avatar>
                            <span
                              className={`absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full ring-2 ring-background ${online ? "bg-emerald-500" : "bg-slate-300"}`}
                              aria-hidden
                            />
                          </div>
                          <div className="min-w-0">
                            <div className="font-medium truncate">{m.nome || m.email?.split("@")[0] || "Sem nome"}</div>
                            <div className="text-xs text-muted-foreground truncate">✉ {m.email}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-3">
                        {m.departments.length === 0 ? (
                          <span className="text-xs text-muted-foreground">—</span>
                        ) : (
                          <div className="flex flex-wrap gap-1 max-w-[220px]">
                            {m.departments.slice(0, 2).map((d) => (
                              <span key={d.id} className="text-[11px] px-2 py-0.5 rounded-full font-medium"
                                style={{
                                  background: (d.cor || "#94a3b8") + "22",
                                  color: d.cor || "#475569",
                                }}>
                                {d.nome}
                              </span>
                            ))}
                            {m.departments.length > 2 && (
                              <span className="text-[11px] px-2 py-0.5 rounded-full bg-muted text-muted-foreground">
                                +{m.departments.length - 2}
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-5 py-3">
                        {m.instances.length === 0 ? (
                          <span className="text-xs text-muted-foreground">—</span>
                        ) : (
                          <div className="flex flex-wrap gap-1 max-w-[200px]">
                            {m.instances.slice(0, 1).map((inst) => (
                              <span key={inst.id} className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full font-medium bg-blue-500/10 text-blue-600">
                                <MessageSquare className="size-3" />
                                {inst.display_name || inst.instance_name}
                              </span>
                            ))}
                            {m.instances.length > 1 && (
                              <span className="text-[11px] px-2 py-0.5 rounded-full bg-muted text-muted-foreground">
                                +{m.instances.length - 1}
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-5 py-3">
                        <div className="flex flex-col gap-1">
                          {(() => {
                            const pId = detectPresetFromPermissions(m.role, m.permissions_override);
                            return (
                              <span className="inline-flex items-center gap-1.5 text-xs">
                                {(isOwnerRow || m.role === "admin")
                                  ? <ShieldCheck className="size-3.5 text-primary" />
                                  : pId === "supervisor"
                                  ? <Shield className="size-3.5 text-amber-600" />
                                  : <User className="size-3.5 text-muted-foreground" />}
                                {isOwnerRow
                                  ? tr("Propietario", "Proprietário", "Owner")
                                  : m.role === "admin"
                                  ? "Admin"
                                  : pId === "supervisor"
                                  ? "Supervisor"
                                  : pId === "marketing"
                                  ? "Marketing"
                                  : tr("Agente", "Atendente", "Agent")}
                              </span>
                            );
                          })()}
                          {customRole && (
                            <span className="inline-flex items-center gap-1 text-[11px] text-primary bg-primary/10 rounded px-1.5 py-0.5 w-fit">
                              <KeyRound className="size-3" /> {customRole.nome}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-5 py-3">
                        <span className={`inline-flex items-center gap-1.5 text-xs font-medium px-2 py-1 rounded-full ${
                          online ? "bg-emerald-500/10 text-emerald-600"
                          : m.ativo ? "bg-slate-500/10 text-slate-600"
                          : "bg-red-500/10 text-red-600"
                        }`}>
                          <span className={`size-1.5 rounded-full ${online ? "bg-emerald-500" : m.ativo ? "bg-slate-400" : "bg-red-500"}`} />
                          {online ? tr("En línea", "Online", "Online") : m.ativo ? tr("Desconectado", "Offline", "Offline") : tr("Inactivo", "Inativo", "Inactive")}
                        </span>
                      </td>
                      <td className="px-5 py-3 text-xs text-muted-foreground whitespace-nowrap">
                        {timeAgo(m.last_login_at, tr)}
                      </td>
                      <td className="px-5 py-3">
                        <div className="flex items-center justify-end gap-0.5">
                          {!isOwnerRow && (userRole === "owner" || userRole === "admin") && (
                            <button
                              title={m.ativo ? tr("Desactivar", "Desativar", "Deactivate") : tr("Activar", "Ativar", "Activate")}
                              aria-label={m.ativo ? tr("Desactivar", "Desativar", "Deactivate") : tr("Activar", "Ativar", "Activate")}
                              onClick={() => {
                                if (m.ativo) void openOffboard(m, "deactivate");
                                else void toggleActive({ data: { memberId: m.id, ativo: true } }).then(reload).catch((e) => toast.error(e?.message));
                              }}
                              className="size-8 rounded-md grid place-items-center hover:bg-muted text-muted-foreground hover:text-foreground"
                            >
                              <ShieldAlert className="size-4" />
                            </button>
                          )}
                          {(userRole === "owner" || userRole === "admin") && (
                            <button
                              title={tr("Editar", "Editar", "Edit")}
                              aria-label={tr("Editar", "Editar", "Edit")}
                              onClick={() => openEdit(m)}
                              className="size-8 rounded-md grid place-items-center hover:bg-muted text-muted-foreground hover:text-foreground"
                            >
                              <Pencil className="size-4" />
                            </button>
                          )}
                          {!isOwnerRow && (userRole === "owner" || userRole === "admin") && (
                            <button
                              title={tr("Eliminar", "Excluir", "Delete")}
                              aria-label={tr("Eliminar", "Excluir", "Delete")}
                              onClick={() => void openOffboard(m, "remove")}
                              className="size-8 rounded-md grid place-items-center hover:bg-destructive/10 text-muted-foreground hover:text-destructive"
                            >
                              <Trash2 className="size-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          </>
        )}

      </Card>

      {/* Dialog Novo/Editar */}
      <Dialog open={dlgOpen} onOpenChange={(o) => { setDlgOpen(o); if (!o) resetForm(); }}>
        <DialogContent className="max-w-[95vw] sm:max-w-2xl max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editing
                ? tr("Editar usuario", "Editar usuário", "Edit user")
                : tr("Nuevo usuario", "Novo usuário", "New user")}
            </DialogTitle>
            <DialogDescription>
              {tr(
                "Vincula al usuario a una o más conexiones y departamentos.",
                "Vincule o usuário a uma ou mais conexões e departamentos.",
                "Link the user to one or more connections and departments.",
              )}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={submit} className="space-y-5">
            <div className="flex items-center gap-4">
              <Avatar className="size-16">
                {(avatarPreview || existingAvatar) ? <AvatarImage src={avatarPreview || existingAvatar || ""} /> : null}
                <AvatarFallback>{initials(nome)}</AvatarFallback>
              </Avatar>
              <input ref={fileRef} type="file" accept="image/*" className="hidden"
                onChange={(e) => onPickPhoto(e.target.files?.[0] ?? null)} />
              <Button type="button" size="sm" variant="outline" onClick={() => fileRef.current?.click()}>
                <Upload className="size-3.5 mr-1.5" /> {tr("Foto (opcional)", "Foto (opcional)", "Photo (optional)")}
              </Button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <Label>{tr("Nombre", "Nome", "Name")}</Label>
                <Input required value={nome} onChange={(e) => setNome(e.target.value)} />
              </div>
              <div className="sm:col-span-2">
                <Label>{tr("Correo electrónico", "E-mail", "Email")}</Label>
                <Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} disabled={!!editing} />
              </div>
              <div className="sm:col-span-2">
                <Label>
                  {editing
                    ? tr("Nueva contraseña (opcional)", "Nova senha (opcional)", "New password (optional)")
                    : tr("Contraseña", "Senha", "Password")}
                </Label>
                <div className="relative">
                  <Input type={showPwd ? "text" : "password"} required={!editing} minLength={editing ? undefined : 8}
                    value={password} onChange={(e) => setPassword(e.target.value)}
                    placeholder={
                      editing
                        ? tr("Déjalo en blanco para mantenerla", "Deixe em branco para manter", "Leave blank to keep current")
                        : tr("Mínimo 8 caracteres", "Mínimo 8 caracteres", "Minimum 8 characters")
                    } className="pr-9" />
                  <button type="button" onClick={() => setShowPwd((v) => !v)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground">
                    {showPwd ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
              </div>

              <div>
                <Label>{tr("Perfil rápido (preset)", "Perfil Rápido (Preset)", "Quick Profile (Preset)")}</Label>
                <Select
                  value={role}
                  disabled={editing?.role === "owner"}
                  onValueChange={(v) => applyPreset(v as PermissionPresetId)}
                >
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="atendente">{tr("Agente / Vendedor", "Atendente / Vendedor", "Agent / Sales")}</SelectItem>
                    <SelectItem value="supervisor">{tr("Supervisor comercial", "Supervisor Comercial", "Sales Supervisor")}</SelectItem>
                    <SelectItem value="marketing">Marketing &amp; Social</SelectItem>
                    <SelectItem value="admin" disabled={!isOwner}>{tr("Administrador de la empresa", "Administrador da Empresa", "Company Admin")}</SelectItem>
                  </SelectContent>
                </Select>
                <p className="text-[11px] text-muted-foreground mt-1">
                  {role === "atendente"
                    ? tr(
                        "Atiende sus propios chats, transfiere y sigue sus leads en el CRM.",
                        PERMISSION_PRESETS.atendente?.description || "Atende seus próprios chats, transfere e acompanha seus leads no CRM.",
                        "Handles assigned chats, transfers conversations and tracks leads in CRM.",
                      )
                    : role === "supervisor"
                      ? tr(
                          "Ve todos los chats/leads del equipo, edita embudos, sigue reportes y conexiones.",
                          PERMISSION_PRESETS.supervisor?.description || "Vê todos os chats/leads da equipe, edita funis, acompanha relatórios e conexões.",
                          "Sees all team chats/leads, edits funnels, tracks reports and connections.",
                        )
                      : role === "marketing"
                        ? tr(
                            "Gestiona campañas masivas, publicaciones, catálogo, automatizaciones y reportes.",
                            PERMISSION_PRESETS.marketing?.description || "Gerencia campanhas, publicações, catálogo, automações e relatórios.",
                            "Manages campaigns, social posts, catalog, automations and reports.",
                          )
                        : tr(
                            "Acceso total a todos los módulos, equipo, facturación y configuraciones.",
                            PERMISSION_PRESETS[role]?.description || "Acesso total a todos os módulos, equipe, faturamento e configurações.",
                            "Full access to all modules, team, billing and settings.",
                          )}
                </p>
              </div>

              <div>
                <Label>{tr("Rol personalizado", "Função personalizada", "Custom role")}</Label>
                <Select value={customRoleId} onValueChange={setCustomRoleId}>
                  <SelectTrigger><SelectValue placeholder={tr("Ninguno", "Nenhuma", "None")} /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">{tr("Ninguno", "Nenhuma", "None")}</SelectItem>
                    {roles.filter((r) => r.ativo).map((r) => (
                      <SelectItem key={r.id} value={r.id}>{r.nome}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label className="flex items-center gap-1.5">
                  <MessageSquare className="size-3.5" />{" "}
                  {tr("Máx. atenciones simultáneas", "Máx. atendimentos simultâneos", "Max concurrent chats")}
                </Label>
                <Input type="number" min={1} max={999} value={maxChats}
                  onChange={(e) => setMaxChats(Math.max(1, Number(e.target.value) || 1))} />
              </div>
            </div>

            {/* Departamentos */}
            <div>
              <Label>{tr("Departamentos", "Departamentos", "Departments")}</Label>
              {deps.length === 0 ? (
                <p className="text-xs text-muted-foreground mt-1">
                  {tr("Ningún departamento registrado.", "Nenhum departamento cadastrado.", "No departments registered.")}
                </p>
              ) : (
                <div className="mt-2 flex flex-wrap gap-1.5 p-3 border rounded-md">
                  {deps.map((d) => {
                    const active = selDeps.includes(d.id);
                    return (
                      <button type="button" key={d.id}
                        onClick={() => {
                          const willAdd = !active;
                          toggleFromArray(selDeps, d.id, setSelDeps);
                          const pid = depPipes.find((x) => x.department_id === d.id)?.pipeline_id;
                          if (willAdd && pid && !selPipes.includes(pid)) setSelPipes([...selPipes, pid]);
                        }}
                        className={`text-xs px-3 py-1 rounded-full border transition ${active ? "bg-primary text-primary-foreground border-primary" : "hover:bg-muted"}`}>
                        {d.nome}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Conexões */}
            <div>
              <Label>{tr("Conexiones vinculadas", "Conexões vinculadas", "Linked connections")}</Label>
              {instances.length === 0 ? (
                <p className="text-xs text-muted-foreground mt-1">
                  {tr("Ninguna conexión disponible.", "Nenhuma conexão disponível.", "No connections available.")}
                </p>
              ) : (
                <div className="mt-2 flex flex-wrap gap-1.5 p-3 border rounded-md">
                  {instances.map((i: any) => {
                    const active = selInsts.includes(i.id);
                    const label = i.display_name || formatPhone(i.numero) || i.instance_name;
                    return (
                      <button type="button" key={i.id}
                        onClick={() => toggleFromArray(selInsts, i.id, setSelInsts)}
                        className={`text-xs px-3 py-1 rounded-full border transition ${active ? "bg-primary text-primary-foreground border-primary" : "hover:bg-muted"}`}>
                        {label}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Funis */}
            <div>
              <Label>{tr("Embudos con acceso", "Funis com acesso", "Accessible funnels")}</Label>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                {tr(
                  "Si no marcas ninguno, el usuario ve todos los embudos. Los dueños y administradores siempre ven todos.",
                  "Se nenhum for marcado, o usuário vê todos os funis. Donos e administradores sempre veem todos.",
                  "If none is selected, the user sees all funnels. Owners and administrators always see all.",
                )}
              </p>
              {pipes.length === 0 ? (
                <p className="text-xs text-muted-foreground mt-1">
                  {tr("Ningún embudo registrado.", "Nenhum funil cadastrado.", "No funnels registered.")}
                </p>
              ) : (
                <div className="mt-2 flex flex-wrap gap-1.5 p-3 border rounded-md">
                  {pipes.map((p) => {
                    const active = selPipes.includes(p.id);
                    return (
                      <button type="button" key={p.id}
                        onClick={() => toggleFromArray(selPipes, p.id, setSelPipes)}
                        className={`text-xs px-3 py-1 rounded-full border transition ${active ? "bg-primary text-primary-foreground border-primary" : "hover:bg-muted"}`}>
                        {p.nome}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Permissões individuais colapsáveis */}
            <div className="rounded-lg border">
              <button
                type="button"
                onClick={() => setPermsExpanded((v) => !v)}
                className="w-full flex items-center justify-between px-3.5 py-2.5 text-left text-xs font-semibold hover:bg-muted/40 transition-colors"
              >
                <span className="flex items-center gap-2">
                  <KeyRound className="size-3.5 text-primary" />
                  {tr("Permisos individuales de este usuario", "Permissões individuais deste usuário", "Individual user permissions")}
                </span>
                {permsExpanded ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
              </button>

              {permsExpanded && (
                <div className="p-3.5 border-t space-y-3 bg-muted/15">
                  <div className="rounded-md bg-amber-500/10 border border-amber-500/25 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-300 flex items-start gap-2">
                    <Lock className="size-3.5 mt-0.5 shrink-0" />
                    <span>
                      {tr(
                        "Plan / Facturación, Gestión de Equipo y Restablecer Sistema están siempre restringidos al Propietario y Administradores.",
                        "Plano / Faturamento, Gestão de Equipe e Resetar Sistema ficam sempre restritos ao Proprietário e Administradores.",
                        "Plan / Billing, Team Management and Reset System are always restricted to Owners and Administrators.",
                      )}
                    </span>
                  </div>

                  {PERMISSION_GROUPS.map((group) => (
                    <div key={group.id} className="space-y-1.5">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                        {group.label}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {group.items.map((item) => {
                          const isLocked =
                            Boolean(item.adminOnly) ||
                            NON_DELEGABLE_PERMISSIONS.includes(item.key) ||
                            role === "admin" ||
                            editing?.role === "owner";
                          const checked =
                            role === "admin" || editing?.role === "owner"
                              ? true
                              : isLocked
                              ? false
                              : Boolean(permOverride[item.key]);
                          return (
                            <label
                              key={item.key}
                              className={`flex items-start gap-2 rounded-md border px-2.5 py-2 text-xs bg-background ${
                                isLocked ? "opacity-65 cursor-not-allowed" : "cursor-pointer hover:bg-muted/30"
                              }`}
                            >
                              <Checkbox
                                checked={checked}
                                disabled={isLocked}
                                onCheckedChange={(val) => {
                                  setPermOverride((prev) => ({
                                    ...prev,
                                    [item.key]: Boolean(val),
                                  }));
                                }}
                                className="mt-0.5"
                              />
                              <div className="min-w-0 leading-tight">
                                <div className="font-medium">{item.label}</div>
                                <div className="text-[10px] text-muted-foreground mt-0.5">{item.description}</div>
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setDlgOpen(false)}>
                {tr("Cancelar", "Cancelar", "Cancel")}
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? <Loader2 className="size-4 mr-1.5 animate-spin" /> : null}
                {editing
                  ? tr("Guardar", "Salvar", "Save")
                  : tr("Registrar", "Cadastrar", "Create")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={!!offboardTarget} onOpenChange={(o) => !o && !offboardBusy && setOffboardTarget(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {offboardTarget?.mode === "deactivate"
                ? tr("Desactivar miembro con seguridad", "Desativar membro com segurança", "Safely deactivate member")
                : tr("Eliminar miembro con seguridad", "Remover membro com segurança", "Safely remove member")}
            </DialogTitle>
            <DialogDescription>
              {offboardTarget?.member.nome || offboardTarget?.member.email}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-1 text-sm">
            {offboardLoading ? (
              <div className="flex items-center gap-2 text-muted-foreground py-3">
                <Loader2 className="size-4 animate-spin" /> {tr("Consultando cartera asignada...", "Consultando carteira atribuída...", "Checking assigned portfolio...")}
              </div>
            ) : offboardSummary ? (
              <div className="rounded-lg border bg-muted/40 p-3 text-xs leading-relaxed">
                <strong>{offboardTarget?.member.nome || offboardTarget?.member.email}</strong>{" "}
                {tr("tiene", "possui", "has")}{" "}
                <strong>{offboardSummary.assignedCards}</strong>{" "}
                {tr("lead(s)/chat(s) asignado(s) y", "lead(s)/chat(s) atribuído(s) e", "assigned lead(s)/chat(s) and")}{" "}
                <strong>{offboardSummary.pendingTransfers}</strong>{" "}
                {tr("transferencia(s) pendiente(s).", "transferência(s) pendente(s).", "pending transfer(s).")}
              </div>
            ) : null}

            <div className="space-y-2">
              <Label>{tr("Destino de la cartera (crm_cards)", "Destino da carteira (crm_cards)", "Portfolio destination (crm_cards)")}</Label>
              <Select
                value={offboardStrategy}
                onValueChange={(v) => setOffboardStrategy(v as OffboardingStrategy)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="user">{tr("Transferir a otro miembro", "Transferir para outro membro", "Transfer to another member")}</SelectItem>
                  <SelectItem value="round_robin">{tr("Distribuir automáticamente (Round-Robin)", "Distribuir automaticamente (Round-Robin)", "Distribute automatically (Round-Robin)")}</SelectItem>
                  <SelectItem value="unassign">{tr('Devolver a "Sin responsable"', 'Devolver para "Sem responsável"', 'Return to "Unassigned"')}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {offboardStrategy === "user" && (
              <div className="space-y-2">
                <Label>{tr("Miembro destinatario", "Membro destinatário", "Target member")}</Label>
                <Select value={offboardAssigneeId} onValueChange={setOffboardAssigneeId}>
                  <SelectTrigger>
                    <SelectValue placeholder={tr("Selecciona un miembro activo", "Selecione um membro ativo", "Select an active member")} />
                  </SelectTrigger>
                  <SelectContent>
                    {members
                      .filter((x) => x.ativo && x.user_id !== offboardTarget?.member.user_id)
                      .map((x) => (
                        <SelectItem key={x.user_id} value={x.user_id}>
                          {x.nome || x.email}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            <p className="text-xs text-muted-foreground">
              {tr(
                "La sesión activa se revocará de inmediato y el historial de mensajes y ventas se conservará.",
                "A sessão ativa será revogada imediatamente e o histórico de mensagens/vendas será preservado.",
                "The active session will be revoked immediately and message/sales history will be preserved.",
              )}
            </p>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOffboardTarget(null)} disabled={offboardBusy}>
              {tr("Cancelar", "Cancelar", "Cancel")}
            </Button>
            <Button
              type="button"
              variant={offboardTarget?.mode === "remove" ? "destructive" : "default"}
              onClick={() => void confirmOffboard()}
              disabled={offboardBusy || offboardLoading}
            >
              {offboardBusy ? <Loader2 className="size-4 mr-1.5 animate-spin" /> : null}
              {offboardTarget?.mode === "deactivate"
                ? tr("Confirmar desactivación", "Confirmar desativação", "Confirm deactivation")
                : tr("Confirmar eliminación", "Confirmar remoção", "Confirm removal")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function KpiCard({ label, value, icon, tone, loading = false }: { label: string; value: number; icon: React.ReactNode; tone: string; loading?: boolean }) {
  return (
    <Card className="p-4">
      <div className="flex items-center gap-3">
        <div className={`size-10 rounded-lg grid place-items-center ${tone}`}>{icon}</div>
        <div>
          {loading ? (
            <div className="h-6 w-10 rounded bg-muted animate-pulse" />
          ) : (
            <div className="text-2xl font-bold leading-none">{value}</div>
          )}
          <div className="text-xs text-muted-foreground mt-1">{label}</div>
        </div>
      </div>
    </Card>
  );
}
