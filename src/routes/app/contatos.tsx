import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { HelpTip } from "@/components/help-tip";
import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { brand } from "@/config/brand";
import { useLanguage } from "@/lib/i18n/context";
import { toast } from "sonner";
import { InitialsAvatar } from "@/components/ui/initials-avatar";
import { LeadDrawer, type LeadCard, type Stage, type Member } from "@/components/crm/lead-drawer";
import { ContactsImportDialog } from "@/components/crm/contacts-import-dialog";
import { Plus, Upload, Search, Filter, MoreVertical, ShieldOff, Shield, Users, UserCheck, UserX, ChevronsUpDown, ArrowUp, ArrowDown, ChevronLeft, ChevronRight, MessageSquare } from "lucide-react";
import Papa from "papaparse";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { createContact } from "@/lib/plan.functions";
import { addBlock, removeBlock, listBlocklist } from "@/lib/campaigns.functions";
import {
  buildBlockedNumeroCandidates,
  combinePostgrestOrClauses,
  contactBlockKey,
  formatPostgrestInList,
} from "@/lib/contacts-filter";
import { backfillLeadPhotos } from "@/lib/lead-photos.functions";
import { assertAndLogContactsExport } from "@/lib/team.functions";
import { hasPermission } from "@/lib/permissions";
import { PlanUsageBadge } from "@/components/plan-usage-badge";
import { Download, RefreshCw } from "lucide-react";

import { usePlanFeatures } from "@/hooks/use-plan-features";
import { requirePermission } from "@/lib/route-guards";

export const Route = createFileRoute("/app/contatos")({
  beforeLoad: ({ context }) => requirePermission(context, "crm.view"),
  head: () => ({ meta: [{ title: `${brand.name} — Contactos` }] }),
  component: ContatosPage,
});

type SortKey = "nome" | "ultima_em" | "valor";
type SortDir = "asc" | "desc";

const PAGE_SIZE = 25;

// Clave canónica de bloqueo compartida con contacts-filter.ts
const blockKey = contactBlockKey;

function ContatosPage() {
  const { t, formatCurrency, formatDate, formatNumber, currencySymbol, localeCode, tr } = useLanguage();
  const ctx = Route.useRouteContext();
  const companyId = ctx.company?.id;
  const canExport = hasPermission((ctx as any).permissions, "crm.import_export");
  const assertExport = useServerFn(assertAndLogContactsExport);
  const navigate = useNavigate();
  const plan = usePlanFeatures();
  const [exportBusy, setExportBusy] = useState(false);

  const createContactFn = useServerFn(createContact);
  const addBlockFn = useServerFn(addBlock);
  const removeBlockFn = useServerFn(removeBlock);
  const listBlocklistFn = useServerFn(listBlocklist);
  const backfillPhotosFn = useServerFn(backfillLeadPhotos);
  const [photosBusy, setPhotosBusy] = useState(false);

  const [cards, setCards] = useState<LeadCard[]>([]);
  const [total, setTotal] = useState(0);
  const [totalActive, setTotalActive] = useState(0);
  const [stages, setStages] = useState<Stage[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [blockMap, setBlockMap] = useState<Map<string, { id: string; tipo: "optout" | "blocklist" }>>(new Map());
  const [blockedRawNumbers, setBlockedRawNumbers] = useState<string[]>([]);
  const [metaLoaded, setMetaLoaded] = useState(false);
  const [blockedCount, setBlockedCount] = useState(0);

  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [stageId, setStageId] = useState<string>("todos");
  const [ownerId, setOwnerId] = useState<string>("todos");
  const [statusFilter, setStatusFilter] = useState<"todos" | "ativos" | "bloqueados" | "internos">("todos");
  const [sortKey, setSortKey] = useState<SortKey>("ultima_em");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [page, setPage] = useState(0);

  const [active, setActive] = useState<LeadCard | null>(null);
  const [newOpen, setNewOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [novoNome, setNovoNome] = useState("");
  const [novoNumero, setNovoNumero] = useState("");
  const [loading, setLoading] = useState(true);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [confirmExportMode, setConfirmExportMode] = useState<"meta" | "completo" | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => { setPage(0); }, [debounced, stageId, ownerId, statusFilter, sortKey, sortDir]);

  const loadMeta = useCallback(async () => {
    if (!companyId) return;
    try {
      const [{ data: st }, { data: cu }, bl] = await Promise.all([
        supabase.from("crm_stage").select("id,nome,cor,ordem,tipo").eq("company_id", companyId).order("ordem", { ascending: true }),
        supabase.from("company_user").select("user_id").eq("company_id", companyId).eq("ativo", true),
        listBlocklistFn().catch(() => ({ blocklist: [], optouts: [] })),
      ]);
      const memberRows = (cu ?? []) as { user_id: string }[];
      const memberIds = memberRows.map((m) => m.user_id);
      const [{ data: teamProfiles }, { data: profiles }] = memberIds.length
        ? await Promise.all([
            supabase.from("team_profiles").select("user_id,nome").in("user_id", memberIds),
            supabase.from("profiles").select("user_id,nome,email").in("user_id", memberIds),
          ])
        : [{ data: [] }, { data: [] }];
      const profileById = new Map<string, any>();
      for (const tp of teamProfiles ?? []) {
        if (!tp.user_id) continue;
        profileById.set(tp.user_id, { user_id: tp.user_id, nome: tp.nome ?? null, email: null });
      }
      for (const p of profiles ?? []) {
        const prev = profileById.get(p.user_id);
        profileById.set(p.user_id, { user_id: p.user_id, nome: p.nome ?? prev?.nome ?? null, email: p.email ?? null });
      }
      setStages((st ?? []) as any);
      setMembers(memberRows.map((m) => ({
        user_id: m.user_id,
        email: profileById.get(m.user_id)?.email ?? null,
        nome: profileById.get(m.user_id)?.nome ?? null,
      })));
      const m = new Map<string, { id: string; tipo: "optout" | "blocklist" }>();
      // Primeira ocorrência vence (listBlocklist vem created_at desc) e
      // blocklist tem precedência sobre opt-out, como antes; variantes do
      // mesmo número agora colapsam numa chave só (KPI = únicos reais).
      for (const b of (bl.blocklist ?? []) as any[]) {
        const key = blockKey(b.numero);
        if (key && !m.has(key)) m.set(key, { id: b.id, tipo: "blocklist" });
      }
      for (const o of (bl.optouts ?? []) as any[]) {
        const key = blockKey(o.numero);
        if (key && !m.has(key)) m.set(key, { id: o.id, tipo: "optout" });
      }
      const rawBlockEntries = [
        ...((bl.blocklist ?? []) as any[]),
        ...((bl.optouts ?? []) as any[]),
      ];
      setBlockMap(m);
      setBlockedRawNumbers(buildBlockedNumeroCandidates(rawBlockEntries));
      setBlockedCount(m.size);
    } catch (err: any) {
      console.warn("[contatos] Falha ao carregar metadados:", err?.message || err);
    } finally {
      setMetaLoaded(true);
    }
  }, [companyId, listBlocklistFn]);

  const loadPage = useCallback(async () => {
    if (!companyId || !metaLoaded) return;
    setLoading(true);
    try {
      const CONTACT_LIST_COLS =
        "id,company_id,numero,nome,foto_url,origem,canal_chat,stage_id,pipeline_id,owner_id,department_id,tags,valor,email,status,ultima_em,ultima_mensagem,observacao,proxima_acao,tipo_contato,transfer_para_user_id,transfer_de_user_id,transfer_status,created_at";
      const cutoff30d = new Date(Date.now() - 30 * 86400_000).toISOString();
      const blockedSqlSlice = blockedRawNumbers.slice(0, 200);

      if (statusFilter === "bloqueados" && blockedRawNumbers.length === 0) {
        setCards([]);
        setTotal(0);
      } else {
        let q = supabase
          .from("crm_cards")
          .select(CONTACT_LIST_COLS, { count: "exact" })
          .eq("company_id", companyId)
          .is("archived_at", null);

        const orClauses: string[] = [];

        if (statusFilter === "internos") {
          q = q.eq("tipo_contato", "interno");
        } else if (statusFilter === "ativos") {
          // Activos (30d): coincide con el KPI "Activos (30d)", excluye internos y bloqueados en SQL antes de paginar
          orClauses.push("tipo_contato.is.null,tipo_contato.neq.interno");
          q = q.gte("ultima_em", cutoff30d);
          if (blockedSqlSlice.length > 0) {
            q = q.not("numero", "in", formatPostgrestInList(blockedSqlSlice));
          }
        } else if (statusFilter === "bloqueados") {
          // Bloqueados filtrados en SQL antes de .range() para evitar páginas vacías
          orClauses.push("tipo_contato.is.null,tipo_contato.neq.interno");
          q = q.in("numero", blockedSqlSlice);
        }

        if (stageId !== "todos") q = q.eq("stage_id", stageId);
        if (ownerId !== "todos") q = ownerId === "sem" ? q.is("owner_id", null) : q.eq("owner_id", ownerId);
        const safeQ = debounced.replace(/[,()*]/g, " ").trim().replace(/[\\%_]/g, (m: string) => `\\${m}`);
        if (safeQ) orClauses.push(`nome.ilike.%${safeQ}%,numero.ilike.%${safeQ}%`);

        const combinedOr = combinePostgrestOrClauses(orClauses);
        if (combinedOr) q = q.or(combinedOr);

        q = q.order(sortKey, { ascending: sortDir === "asc", nullsFirst: false });
        const from = page * PAGE_SIZE;
        q = q.range(from, from + PAGE_SIZE - 1);
        const { data, count, error } = await q;
        if (error) {
          console.error("[contatos] Falha ao carregar crm_cards:", error.message);
          setCards([]);
          setTotal(0);
        } else {
          setCards((data ?? []) as any);
          setTotal(count ?? 0);
        }
      }

      // KPI Activos (30d): excluye archivados, internos y bloqueados (coherente con el filtro Activos)
      let activeQuery = supabase
        .from("crm_cards")
        .select("id", { count: "exact", head: true })
        .eq("company_id", companyId)
        .is("archived_at", null)
        .or("tipo_contato.is.null,tipo_contato.neq.interno")
        .gte("ultima_em", cutoff30d);
      if (blockedSqlSlice.length > 0) {
        activeQuery = activeQuery.not("numero", "in", formatPostgrestInList(blockedSqlSlice));
      }

      const { count: act } = await activeQuery;
      setTotalActive(act ?? 0);
    } finally {
      setLoading(false);
      setHasLoadedOnce(true);
    }
  }, [companyId, metaLoaded, blockedRawNumbers, stageId, ownerId, debounced, statusFilter, sortKey, sortDir, page]);

  useEffect(() => { void loadMeta(); }, [loadMeta]);
  useEffect(() => { void loadPage(); }, [loadPage]);

  // Atualização automática das fotos (1x por sessão, em segundo plano).
  useEffect(() => {
    if (!companyId || photosBusy) return;
    const key = `photos-sync:${companyId}`;
    if (typeof sessionStorage !== "undefined" && sessionStorage.getItem(key)) return;
    sessionStorage?.setItem(key, "1");
    setPhotosBusy(true);
    (async () => {
      try {
        const r: any = await backfillPhotosFn({ data: { companyId } });
        if (r?.ok && (r.updated ?? 0) > 0) void loadPage();
      } catch { /* silencioso */ }
      finally { setPhotosBusy(false); }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId]);


  const filteredCards = useMemo(() => {
    // El filtrado principal ya corre en SQL antes de .range(); mantenemos este filtro ligero
    // solo como red de seguridad para empresas con >200 variantes bloqueadas.
    if (statusFilter === "todos" || statusFilter === "internos") return cards;
    if (statusFilter === "bloqueados") return cards.filter((c) => blockMap.has(blockKey(c.numero)));
    return cards.filter((c) => !blockMap.has(blockKey(c.numero)));
  }, [cards, statusFilter, blockMap]);

  function stageOf(card: LeadCard) { return stages.find((s) => s.id === card.stage_id) ?? null; }
  function memberOf(id: string | null) { return members.find((m) => m.user_id === id) ?? null; }

  function abrirConversa(numero: string) {
    navigate({ to: "/app/conversas", search: { n: numero } });
  }

  async function criarNovo(abrirChat = false) {
    const numero = novoNumero.replace(/\D/g, "");
    if (
      numero.length < 10 ||
      numero.length > 15 ||
      /^(\d)\1+$/.test(numero) ||
      /^0+$/.test(numero)
    ) {
      toast.error(
        tr(
          "Número inválido. Ingresa entre 10 y 15 dígitos reales (sin ceros repetidos).",
          "Número inválido. Informe entre 10 e 15 dígitos reais (sem zeros repetidos).",
          "Invalid number. Enter 10 to 15 real digits (no repeated zeros)."
        )
      );
      return;
    }
    try {
      await createContactFn({ data: { numero, nome: novoNome.trim() || null } });
      toast.success(tr("Contacto creado correctamente", "Contato criado com sucesso!", "Contact created successfully"));
      setNovoNome(""); setNovoNumero(""); setNewOpen(false);
      await Promise.all([loadPage(), plan.refresh()]);
      if (abrirChat) abrirConversa(numero);
    } catch (e: any) { toast.error(e?.message || tr("Error al crear contacto", "Falha ao criar contato", "Failed to create contact")); }
  }

  /** Baixa todos os contatos que atendem aos filtros atuais (sem paginação). */
  async function fetchAllForExport(): Promise<any[]> {
    if (!companyId) return [];
    if (statusFilter === "bloqueados" && blockedRawNumbers.length === 0) return [];
    const out: any[] = [];
    const CHUNK = 1000;
    const cutoff30d = new Date(Date.now() - 30 * 86400_000).toISOString();
    const blockedSqlSlice = blockedRawNumbers.slice(0, 200);
    for (let i = 0; i < 50; i++) {
      let q = supabase
        .from("crm_cards")
        .select("nome,numero,email,valor,ultima_em,stage_id,owner_id,tipo_contato,campos_extras,tags")
        .eq("company_id", companyId)
        .is("archived_at", null);
      const orClauses: string[] = [];
      if (statusFilter === "internos") {
        q = q.eq("tipo_contato", "interno");
      } else if (statusFilter === "ativos") {
        orClauses.push("tipo_contato.is.null,tipo_contato.neq.interno");
        q = q.gte("ultima_em", cutoff30d);
        if (blockedSqlSlice.length > 0) {
          q = q.not("numero", "in", formatPostgrestInList(blockedSqlSlice));
        }
      } else if (statusFilter === "bloqueados") {
        orClauses.push("tipo_contato.is.null,tipo_contato.neq.interno");
        q = q.in("numero", blockedSqlSlice);
      }
      if (stageId !== "todos") q = q.eq("stage_id", stageId);
      if (ownerId !== "todos") q = ownerId === "sem" ? q.is("owner_id", null) : q.eq("owner_id", ownerId);
      const safeQ = debounced.replace(/[,()*]/g, " ").trim().replace(/[\\%_]/g, (m: string) => `\\${m}`);
      if (safeQ) orClauses.push(`nome.ilike.%${safeQ}%,numero.ilike.%${safeQ}%`);
      const combinedOr = combinePostgrestOrClauses(orClauses);
      if (combinedOr) q = q.or(combinedOr);
      const { data, error } = await q
        .order("ultima_em", { ascending: false, nullsFirst: false })
        .order("id", { ascending: true })
        .range(i * CHUNK, i * CHUNK + CHUNK - 1);
      if (error) throw error;
      const rows = data ?? [];
      out.push(...rows);
      if (rows.length < CHUNK) break;
    }
    if (statusFilter === "bloqueados") return out.filter((c) => blockMap.has(blockKey(c.numero)));
    if (statusFilter === "ativos") return out.filter((c) => !blockMap.has(blockKey(c.numero)));
    return out;
  }



  function baixarCSV(nomeArquivo: string, csv: string) {
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = nomeArquivo; a.click();
    URL.revokeObjectURL(url);
  }

  /** Telefone em E.164 (padrão exigido pelo Meta). Assume Brasil quando sem DDI. */
  function toE164(numero: string) {
    let d = String(numero || "").replace(/\D/g, "");
    if (!d) return "";
    if (d.length <= 11) d = `55${d}`;
    return `+${d}`;
  }

  async function exportar(formato: "meta" | "completo") {
    if (!canExport) {
      toast.error("Sem permissão para exportar contatos.");
      return;
    }
    if (exportBusy) return;
    setExportBusy(true);
    const t = toast.loading("Preparando exportação…");
    try {
      await assertExport({ data: { formato } });
      const rows = await fetchAllForExport();
      if (!rows.length) { toast.error("Nenhum contato para exportar", { id: t }); return; }
      const stamp = new Date().toISOString().slice(0, 10);

      const ExcelJS = (await import("exceljs")).default;
      const wb = new ExcelJS.Workbook();
      wb.creator = "Capiconversa";
      const fmtBR = (n: string) => {
        const d = String(n || "").replace(/\D/g, "");
        if (!d) return "";
        const full = d.length <= 11 ? `55${d}` : d;
        if (!full.startsWith("55")) return `+${full}`;
        const l = full.slice(2);
        if (l.length === 11) return `+55 (${l.slice(0, 2)}) ${l.slice(2, 7)}-${l.slice(7)}`;
        if (l.length === 10) return `+55 (${l.slice(0, 2)}) ${l.slice(2, 6)}-${l.slice(6)}`;
        return `+${full}`;
      };
      const montar = (nome: string, cols: { header: string; key: string; width: number; numFmt?: string }[], data: any[], zebra: boolean) => {
        const ws = wb.addWorksheet(nome, { views: [{ state: "frozen", ySplit: 1 }] });
        ws.columns = cols.map((c) => ({ header: c.header, key: c.key, width: c.width }));
        data.forEach((r) => ws.addRow(r));
        const head = ws.getRow(1);
        head.height = 24;
        head.eachCell((cell) => {
          cell.font = { bold: true, color: { argb: "FFFFFFFF" }, name: "Arial", size: 11 };
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0B22FE" } };
          cell.alignment = { vertical: "middle", horizontal: "center" };
        });
        ws.eachRow((row, i) => {
          if (i === 1) return;
          row.height = 20;
          row.eachCell({ includeEmpty: true }, (cell, ci) => {
            cell.font = { name: "Arial", size: 10 };
            cell.alignment = { vertical: "middle", wrapText: false };
            cell.border = { bottom: { style: "thin", color: { argb: "FFE3E6EF" } } };
            if (zebra && i % 2 === 0) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF4F5F9" } };
            const f = cols[ci - 1]?.numFmt; if (f) cell.numFmt = f;
          });
        });
        ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
      };
      const baixar = async (arq: string) => {
        const buf = await wb.xlsx.writeBuffer();
        const url = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
        const a = document.createElement("a"); a.href = url; a.download = arq; a.click(); URL.revokeObjectURL(url);
      };

      if (formato === "meta") {
        const data = rows.map((c) => {
          const partes = String(c.nome ?? "").trim().split(/\s+/).filter(Boolean);
          return {
            phone: toE164(c.numero).replace("+", ""),
            email: (c.email ?? "").toString().trim().toLowerCase(),
            fn: (partes[0] ?? "").toLowerCase(),
            ln: (partes.length > 1 ? partes.slice(1).join(" ") : "").toLowerCase(),
            // Country dinámico o universal\n            country: (c.numero || "").startsWith("58") ? "ve" : (c.numero || "").startsWith("57") ? "co" : (c.numero || "").startsWith("1") ? "us" : (c.numero || "").startsWith("55") ? "br" : "intl",
          };
        }).filter((r) => r.phone || r.email);
        montar("Público Meta", [
          { header: "phone", key: "phone", width: 20, numFmt: "@" },
          { header: "email", key: "email", width: 34 },
          { header: "fn", key: "fn", width: 18 },
          { header: "ln", key: "ln", width: 24 },
          { header: "country", key: "country", width: 10 },
        ], data, false);
        await baixar(`meta-publico-personalizado-${stamp}.xlsx`);
        toast.success(
          tr(
            `${data.length} contacto(s) exportados en formato Meta Ads`,
            `${data.length} contato(s) exportados no formato Meta Ads`,
            `${data.length} contact(s) exported in Meta Ads format`,
          ),
          { id: t },
        );
      } else {
        const data = rows.map((c: any) => ({
          nome: c.nome ?? "",
          telefone: fmtBR(c.numero),
          email: c.email ?? "",
          tags: (c.tags ?? []).join(", "),
          etapa: stages.find((s) => s.id === c.stage_id)?.nome ?? "",
          responsavel: members.find((m) => m.user_id === c.owner_id)?.nome ?? members.find((m) => m.user_id === c.owner_id)?.email ?? "",
          valor: c.valor != null && c.valor !== "" ? Number(c.valor) : null,
          ultima: c.ultima_em ? new Date(c.ultima_em).toLocaleString(localeCode) : "",
          bloqueado: blockMap.has(blockKey(c.numero)) ? tr("Sí", "Sim", "Yes") : tr("No", "Não", "No"),
          extras: (c.campos_extras?.respostas ?? []).map((r: any) => `${r.label}: ${r.valor}`).join(" | "),
        }));
        montar(tr("Contactos", "Contatos", "Contacts"), [
          { header: tr("Nombre", "Nome", "Name"), key: "nome", width: 30 },
          { header: tr("Teléfono", "Telefone", "Phone"), key: "telefone", width: 22 },
          { header: tr("Correo", "E-mail", "Email"), key: "email", width: 32 },
          { header: tr("Etiquetas", "Tags", "Tags"), key: "tags", width: 28 },
          { header: tr("Etapa", "Etapa", "Stage"), key: "etapa", width: 20 },
          { header: tr("Responsable", "Responsável", "Owner"), key: "responsavel", width: 24 },
          { header: tr("Valor", "Valor", "Value"), key: "valor", width: 15, numFmt: `"${currencySymbol}" #,##0.00` },
          { header: tr("Última interacción", "Última interação", "Last interaction"), key: "ultima", width: 22 },
          { header: tr("Bloqueado", "Bloqueado", "Blocked"), key: "bloqueado", width: 12 },
          { header: tr("Información extra", "Informações extras", "Extra info"), key: "extras", width: 50 },
        ], data, true);
        await baixar(`contactos-${stamp}.xlsx`);
        toast.success(
          tr(
            `${data.length} contacto(s) exportados`,
            `${data.length} contato(s) exportados`,
            `${data.length} contact(s) exported`,
          ),
          { id: t },
        );
      }
    } catch (e: any) {
      toast.error(e?.message || tr("Error al exportar", "Falha ao exportar", "Export failed"), { id: t });
    } finally { setExportBusy(false); }
  }



  async function toggleBlock(c: LeadCard) {
    const entry = blockMap.get(blockKey(c.numero));
    try {
      if (entry) {
        await removeBlockFn({ data: { id: entry.id, tipo: entry.tipo } });
        toast.success(tr("Contacto desbloqueado", "Contato desbloqueado", "Contact unblocked"));
      } else {
        await addBlockFn({ data: { numero: c.numero, motivo: "Bloqueado manualmente" } });
        toast.success(tr("Contacto bloqueado", "Contato bloqueado", "Contact blocked"));
      }
      await loadMeta();
    } catch (e: any) { toast.error(e?.message || tr("Error al actualizar", "Falha", "Failed")); }
  }

  function toggleSort(k: SortKey) {
    if (sortKey === k) setSortDir(sortDir === "asc" ? "desc" : "asc");
    else { setSortKey(k); setSortDir("desc"); }
  }

  const sortIcon = (k: SortKey) => sortKey !== k
    ? <ChevronsUpDown className="size-3 opacity-40" />
    : sortDir === "asc" ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />;

  const displayTotal = total;

  const totalPages = Math.max(1, Math.ceil(displayTotal / PAGE_SIZE));
  const activeFilters = (stageId !== "todos" ? 1 : 0) + (ownerId !== "todos" ? 1 : 0) + (statusFilter !== "todos" ? 1 : 0);

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Title */}
      <div>
        <h1 className="font-display text-[20px] sm:text-[26px] font-extrabold tracking-tight flex items-center gap-2">
          {t("contacts.title", undefined, "Contatos")} <HelpTip text={t("contacts.helptip", undefined, "Sua base de clientes. Cada contato representa um número de WhatsApp e guarda todo o histórico de conversa e dados do CRM.")} />
        </h1>
        <p className="text-xs sm:text-sm text-muted-foreground">{t("contacts.subtitle", undefined, "Todos os leads gerados pelo WhatsApp.")}</p>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <KpiCard
          icon={<Users className="size-4" />}
          label={activeFilters > 0 || debounced.trim().length > 0 ? tr("En filtro", "No filtro", "Filtered") : tr("Total", "Total", "Total")}
          value={displayTotal}
          loading={!hasLoadedOnce && loading}
          tone="brand"
        />
        <KpiCard icon={<UserCheck className="size-4" />} label={tr("Activos (30d)", "Ativos (30d)", "Active (30d)")} value={totalActive} loading={!hasLoadedOnce && loading} tone="ok" />
        <KpiCard icon={<UserX className="size-4" />} label={tr("Bloqueados", "Bloqueados", "Blocked")} value={blockedCount} loading={!metaLoaded} tone="warn" />
      </div>

      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[160px] max-w-full sm:max-w-lg order-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
          <Input
            placeholder={tr("Buscar por nombre o número…", "Buscar nome ou número…", "Search by name or number…")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 h-9 sm:h-10"
          />
        </div>

        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline" size="sm" className="gap-2 h-9 sm:h-10 order-2 shrink-0">
              <Filter className="size-4" /> <span className="hidden xs:inline sm:inline">{tr("Filtros", "Filtros", "Filters")}</span>
              {activeFilters > 0 && <span className="ml-1 rounded-full bg-primary text-primary-foreground text-[10px] font-bold px-1.5 py-0.5 leading-none">{activeFilters}</span>}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-[calc(100vw-2rem)] sm:w-72 space-y-3">
            <div className="space-y-1.5">
              <Label className="text-xs">{tr("Etapa", "Etapa", "Stage")}</Label>
              <Select value={stageId} onValueChange={setStageId}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos">{tr("Todas las etapas", "Todas as etapas", "All stages")}</SelectItem>
                  {stages.map((s) => <SelectItem key={s.id} value={s.id}>{s.nome}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">{tr("Responsable", "Responsável", "Owner")}</Label>
              <Select value={ownerId} onValueChange={setOwnerId}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos">{tr("Todos", "Todos", "All")}</SelectItem>
                  <SelectItem value="sem">{tr("Sin responsable", "Sem responsável", "Unassigned")}</SelectItem>
                  {members.map((m) => <SelectItem key={m.user_id} value={m.user_id}>{m.nome || m.email || "—"}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">{tr("Estado", "Status", "Status")}</Label>
              <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v as any)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos">{tr("Todos", "Todos", "All")}</SelectItem>
                  <SelectItem value="ativos">{tr("Activos", "Ativos", "Active")}</SelectItem>
                  <SelectItem value="bloqueados">{tr("Bloqueados", "Bloqueados", "Blocked")}</SelectItem>
                  <SelectItem value="internos">{tr("Internos / Socios", "Internos / Parceiros", "Internal / Partners")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {activeFilters > 0 && (
              <Button variant="ghost" size="sm" className="w-full"
                onClick={() => { setStageId("todos"); setOwnerId("todos"); setStatusFilter("todos"); }}>
                {tr("Limpiar filtros", "Limpar filtros", "Clear filters")}
              </Button>
            )}
          </PopoverContent>
        </Popover>

        <div className="order-4 sm:order-3 w-full sm:w-auto sm:ml-auto flex items-center gap-2">



          {canExport && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="h-9 sm:h-10 flex-1 sm:flex-none" disabled={exportBusy}>
                  <Download className="size-4 sm:mr-2" /> <span className="ml-2 sm:ml-0">{tr("Exportar", "Exportar", "Export")}</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64">
                <DropdownMenuItem onClick={() => setConfirmExportMode("meta")}>
                  <div>
                    <div className="font-medium">Meta Ads (remarketing)</div>
                    <div className="text-[11px] text-muted-foreground">
                      {tr("Planilla (.xlsx) lista para Público Personalizado", "Planilha (.xlsx) pronta para Público Personalizado", "Spreadsheet (.xlsx) ready for Custom Audiences")}
                    </div>
                  </div>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => setConfirmExportMode("completo")}>
                  <div>
                    <div className="font-medium">{tr("Planilla completa", "Planilha completa", "Full spreadsheet")}</div>
                    <div className="text-[11px] text-muted-foreground">
                      {tr("Nombre, teléfono, etapa, responsable, valor", "Nome, telefone, etapa, responsável, valor", "Name, phone, stage, owner, value")}
                    </div>
                  </div>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}

          <Button variant="outline" size="sm" className="h-9 sm:h-10 flex-1 sm:flex-none" onClick={() => setImportOpen(true)}>
            <Upload className="size-4 sm:mr-2" /> <span className="ml-2 sm:ml-0">{tr("Importar / Sincronizar", "Importar / Sincronizar", "Import / Sync")}</span>
          </Button>
          <Button size="sm" className="h-9 sm:h-10 flex-1 sm:flex-none" onClick={() => setNewOpen(true)}>
            <Plus className="size-4 sm:mr-2" /> <span className="ml-2 sm:ml-0">{tr("Nuevo contacto", "Novo contato", "New contact")}</span>
          </Button>
        </div>
      </div>


      {/* Table */}
      <div className="rounded-2xl border border-[color:var(--hairline)] bg-[color:var(--panel)] overflow-hidden">
        <div className="hidden lg:grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)_minmax(0,2.5fr)_minmax(0,2fr)_minmax(0,2fr)_minmax(0,1.5fr)_minmax(0,2fr)_80px] text-[11px] font-semibold uppercase tracking-wider text-muted-foreground bg-[color:var(--panel-2)] px-5 py-3 border-b border-[color:var(--hairline)]">
          <button className="flex items-center gap-1 text-left" onClick={() => toggleSort("nome")}>{tr("Contacto", "Contato", "Contact")} {sortIcon("nome")}</button>
          <div>{tr("Número", "Número", "Number")}</div>
          <div>{tr("Etiquetas", "Tags", "Tags")}</div>
          <div>{tr("Etapa", "Etapa", "Stage")}</div>
          <div>{tr("Responsable", "Responsável", "Owner")}</div>
          <button className="flex items-center gap-1 text-left" onClick={() => toggleSort("valor")}>{tr("Valor", "Valor", "Value")} {sortIcon("valor")}</button>
          <button className="flex items-center gap-1 text-left" onClick={() => toggleSort("ultima_em")}>{tr("Última actividad", "Última atividade", "Last activity")} {sortIcon("ultima_em")}</button>
          <div />
        </div>

        {loading ? (
          <div className="p-10 text-center text-sm text-muted-foreground">{tr("Cargando…", "Carregando…", "Loading…")}</div>
        ) : filteredCards.length === 0 ? (
          <div className="p-10 text-center text-sm text-muted-foreground">{tr("Ningún contacto encontrado.", "Nenhum contato encontrado.", "No contacts found.")}</div>
        ) : (
          <ul className="divide-y divide-[color:var(--hairline)]">
            {filteredCards.map((c) => {
              const st = stageOf(c);
              const owner = memberOf(c.owner_id);
              const blocked = blockMap.has(blockKey(c.numero));
              const valor = (c.valor ?? 0) > 0 ? formatCurrency(Number(c.valor)) : null;
              const data = new Date(c.ultima_em).toLocaleString(localeCode, { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
              return (
                <li key={c.id} className="group">
                  {/* Desktop */}
                  <div className="hidden lg:grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)_minmax(0,2.5fr)_minmax(0,2fr)_minmax(0,2fr)_minmax(0,1.5fr)_minmax(0,2fr)_80px] px-5 py-3 items-center text-[14px] hover:bg-[color:var(--panel-2)] transition-colors">
                    <button onClick={() => setActive(c)} className="flex items-center gap-3 min-w-0 text-left">
                      <InitialsAvatar name={c.nome || c.numero} size={36} src={c.foto_url ?? undefined} />
                      <div className="min-w-0">
                        <div className="font-semibold truncate flex items-center gap-2">
                          {c.nome || "—"}
                          {blocked && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-red-50 text-red-700 ring-1 ring-red-200">
                              <ShieldOff className="size-2.5" /> Bloqueado
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-muted-foreground truncate">{c.origem || "—"}</div>
                      </div>
                    </button>
                    <button onClick={() => setActive(c)} className="text-muted-foreground font-mono text-[12.5px] truncate text-left">
                      {String(c.numero || "").startsWith("manual:")
                        ? tr("Sin teléfono", "Sem telefone", "No phone")
                        : c.numero}
                    </button>
                    <div className="flex flex-wrap gap-1 min-w-0">
                      {(c.tags ?? []).length ? (
                        <>
                          {(c.tags as string[]).slice(0, 3).map((t) => (
                            <span key={t} className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-secondary text-secondary-foreground truncate max-w-[120px]" title={t}>{t}</span>
                          ))}
                          {(c.tags as string[]).length > 3 && <span className="text-[11px] text-muted-foreground" title={(c.tags as string[]).slice(3).join(", ")}>+{(c.tags as string[]).length - 3}</span>}
                        </>
                      ) : <span className="text-xs text-muted-foreground">—</span>}
                    </div>
                    <div>
                      {st ? (
                        <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold px-2.5 py-1 rounded-full ring-1"
                          style={{ background: `color-mix(in oklab, ${st.cor} 18%, transparent)`, color: st.cor, borderColor: `color-mix(in oklab, ${st.cor} 35%, transparent)` } as any}>
                          <span className="size-1.5 rounded-full" style={{ background: st.cor }} />
                          {st.nome}
                        </span>
                      ) : <span className="text-xs text-muted-foreground">—</span>}
                    </div>
                    <div className="flex items-center gap-2 min-w-0">
                      {owner ? (
                        <>
                          <InitialsAvatar name={owner.nome || owner.email || "?"} size={24} />
                          <span className="text-[13px] truncate">{owner.nome || owner.email}</span>
                        </>
                      ) : <span className="text-xs text-muted-foreground">{tr("Sin responsable", "Sem responsável", "Unassigned")}</span>}
                    </div>
                    <div className="font-semibold">{valor ?? <span className="text-muted-foreground font-normal">—</span>}</div>
                    <div className="text-muted-foreground text-[12.5px] truncate">{data}</div>
                    <div className="flex items-center justify-end gap-0.5">
                      <Button variant="ghost" size="icon" className="size-8 shrink-0" title={tr("Abrir conversación", "Abrir conversa", "Open conversation")}
                        onClick={(e) => { e.stopPropagation(); abrirConversa(c.numero); }}>
                        <MessageSquare className="size-4" />
                      </Button>
                      <RowMenu blocked={blocked} onOpen={() => setActive(c)} onChat={() => abrirConversa(c.numero)} onToggleBlock={() => toggleBlock(c)} />
                    </div>
                  </div>

                  {/* Mobile */}
                  <div className="lg:hidden flex items-start gap-3 px-4 py-3">
                    <button onClick={() => setActive(c)} className="flex-1 flex items-start gap-3 text-left min-w-0">
                      <InitialsAvatar name={c.nome || c.numero} size={40} src={c.foto_url ?? undefined} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <div className="font-semibold truncate text-[14px] flex items-center gap-1.5">
                            {c.nome || "—"}
                            {blocked && <ShieldOff className="size-3 text-red-600" />}
                          </div>
                          <div className="text-[11px] text-muted-foreground shrink-0">{data}</div>
                        </div>
                        <div className="text-[12px] text-muted-foreground font-mono truncate mt-0.5">
                          {String(c.numero || "").startsWith("manual:")
                            ? tr("Sin teléfono", "Sem telefone", "No phone")
                            : c.numero}
                        </div>
                        <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                          {st && (
                            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2 py-0.5 rounded-full ring-1"
                              style={{ background: `color-mix(in oklab, ${st.cor} 18%, transparent)`, color: st.cor, borderColor: `color-mix(in oklab, ${st.cor} 35%, transparent)` } as any}>
                              <span className="size-1.5 rounded-full" style={{ background: st.cor }} />
                              {st.nome}
                            </span>
                          )}
                          {valor && <span className="text-[12px] font-semibold">{valor}</span>}
                        </div>
                      </div>
                    </button>
                    <div className="flex items-center justify-end gap-0.5">
                      <Button variant="ghost" size="icon" className="size-8 shrink-0" title={tr("Abrir conversación", "Abrir conversa", "Open conversation")}
                        onClick={(e) => { e.stopPropagation(); abrirConversa(c.numero); }}>
                        <MessageSquare className="size-4" />
                      </Button>
                      <RowMenu blocked={blocked} onOpen={() => setActive(c)} onChat={() => abrirConversa(c.numero)} onToggleBlock={() => toggleBlock(c)} />
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {/* Pagination */}
        {total > PAGE_SIZE && (
          <div className="flex items-center justify-between gap-2 px-3 sm:px-5 py-3 border-t border-[color:var(--hairline)] text-xs sm:text-sm">
            <div className="text-muted-foreground truncate">
              {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, total)} {tr("de", "de", "of")} {total}
            </div>

            <div className="flex items-center gap-1">
              <Button variant="outline" size="sm" disabled={page === 0} onClick={() => setPage((p) => Math.max(0, p - 1))}>
                <ChevronLeft className="size-4" />
              </Button>
              <span className="px-1 sm:px-2 text-muted-foreground whitespace-nowrap">
                <span className="hidden sm:inline">{tr("Página ", "Página ", "Page ")}</span>{page + 1}/{totalPages}
              </span>
              <Button variant="outline" size="sm" disabled={page + 1 >= totalPages} onClick={() => setPage((p) => p + 1)}>
                <ChevronRight className="size-4" />
              </Button>
            </div>
          </div>
        )}
      </div>

      {companyId && (
        <LeadDrawer
          card={active} stages={stages} members={members} companyId={companyId}
          onClose={() => setActive(null)}
          onChanged={() => { void loadPage(); }}
        />
      )}

      <Dialog open={newOpen} onOpenChange={setNewOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>{tr("Nuevo contacto", "Novo contato", "New contact")}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>{tr("Nombre", "Nome", "Name")}</Label>
              <Input
                value={novoNome}
                onChange={(e) => setNovoNome(e.target.value)}
                placeholder={tr("Nombre del contacto", "Nome do contato", "Contact name")}
              />
            </div>
            <div className="space-y-1.5">
              <Label>{tr("Teléfono (con código de país)", "Telefone (com DDI)", "Phone (with country code)")}</Label>
              <Input
                value={novoNumero}
                onChange={(e) => setNovoNumero(e.target.value)}
                placeholder={tr("Ej.: 5215512345678", "Ex.: 5511999998888", "e.g. 14155552671")}
                inputMode="numeric"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setNewOpen(false)}>{tr("Cancelar", "Cancelar", "Cancel")}</Button>
            <Button variant="outline" onClick={() => criarNovo(false)} disabled={!novoNumero.trim()}>{tr("Crear", "Criar", "Create")}</Button>
            <Button onClick={() => criarNovo(true)} disabled={!novoNumero.trim()}>
              <MessageSquare className="size-4 mr-2" /> {tr("Crear y chatear", "Criar e conversar", "Create and chat")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ContactsImportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        onSuccess={async () => {
          await Promise.all([loadPage(), plan.refresh()]);
        }}
      />
      <Dialog open={confirmExportMode !== null} onOpenChange={(o) => { if (!o) setConfirmExportMode(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{tr("Confirmar exportación de contactos", "Confirmar exportação de contatos", "Confirm contacts export")}</DialogTitle>
            <DialogDescription>
              {confirmExportMode === "meta"
                ? tr(
                    `Se descargará una planilla (.xlsx) para Meta Ads con hasta ${formatNumber(displayTotal)} contactos del filtro actual.`,
                    `Será baixada uma planilha (.xlsx) para Meta Ads com até ${formatNumber(displayTotal)} contatos do filtro atual.`,
                    `An .xlsx spreadsheet for Meta Ads will be downloaded with up to ${formatNumber(displayTotal)} contacts from the current filter.`,
                  )
                : tr(
                    `Se descargará la planilla completa (.xlsx) con ${formatNumber(displayTotal)} contactos del filtro actual (datos personales incluidos).`,
                    `Será baixada a planilha completa (.xlsx) com ${formatNumber(displayTotal)} contatos do filtro atual (dados pessoais incluídos).`,
                    `The full spreadsheet (.xlsx) with ${formatNumber(displayTotal)} contacts from the current filter (including personal data) will be downloaded.`,
                  )}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmExportMode(null)}>
              {tr("Cancelar", "Cancelar", "Cancel")}
            </Button>
            <Button
              disabled={exportBusy}
              onClick={() => {
                const mode = confirmExportMode;
                setConfirmExportMode(null);
                if (mode) void exportar(mode);
              }}
            >
              <Download className="size-4 mr-1.5" />
              {tr("Descargar .xlsx", "Baixar .xlsx", "Download .xlsx")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function KpiCard({ icon, label, value, tone, loading = false }: { icon: React.ReactNode; label: string; value: number; tone: "brand" | "ok" | "warn"; loading?: boolean }) {
  const { formatNumber } = useLanguage();
  const styles = {
    brand: "bg-primary/10 text-primary",
    ok: "bg-emerald-50 text-emerald-700",
    warn: "bg-red-50 text-red-700",
  }[tone];
  return (
    <div className="rounded-xl sm:rounded-2xl border border-[color:var(--hairline)] bg-[color:var(--panel)] p-2.5 sm:p-4 flex flex-col sm:flex-row items-start sm:items-center gap-1.5 sm:gap-3">
      <div className={`size-7 sm:size-10 rounded-lg sm:rounded-xl grid place-items-center shrink-0 ${styles}`}>{icon}</div>
      <div className="min-w-0">
        <div className="text-[10px] sm:text-xs text-muted-foreground truncate">{label}</div>
        {loading ? (
          <div className="h-6 sm:h-7 w-14 mt-0.5 rounded bg-muted animate-pulse" />
        ) : (
          <div className="text-lg sm:text-2xl font-extrabold tabular-nums leading-tight">{formatNumber(value)}</div>
        )}
      </div>

    </div>
  );
}

function RowMenu({ blocked, onOpen, onChat, onToggleBlock }: { blocked: boolean; onOpen: () => void; onChat: () => void; onToggleBlock: () => void }) {
  const { tr } = useLanguage();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="size-8 shrink-0" onClick={(e) => e.stopPropagation()}>
          <MoreVertical className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={onChat}><MessageSquare className="size-4 mr-2" /> {tr("Abrir conversación", "Abrir conversa", "Open conversation")}</DropdownMenuItem>
        <DropdownMenuItem onClick={onOpen}>{tr("Ver detalles", "Abrir detalhes", "Open details")}</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={onToggleBlock} className={blocked ? "" : "text-red-600 focus:text-red-600"}>
          {blocked ? (<><Shield className="size-4 mr-2" /> {tr("Desbloquear", "Desbloquear", "Unblock")}</>) : (<><ShieldOff className="size-4 mr-2" /> {tr("Bloquear", "Bloquear", "Block")}</>)}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
