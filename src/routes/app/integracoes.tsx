import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  listWebhooks, saveWebhook, deleteWebhook, listWebhookLogs, testWebhook,
  listApiTokens, createApiToken, revokeApiToken,
} from "@/lib/integrations.functions";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import { Loader2, Plus, Trash2, Copy, Webhook, KeyRound, Link2, BookOpen, Bot, Eye, EyeOff } from "lucide-react";
import { IntegracaoGuias } from "@/components/config/integracao-guias";
import { useLanguage } from "@/lib/i18n/context";
import { McpAiGatewayCard } from "@/components/config/mcp-ai-gateway-card";
import { useCapacidadeAtiva } from "@/hooks/use-capacidades";
import { Link } from "@tanstack/react-router";

import { brand } from "@/config/brand";
import { featuresFor } from "@/lib/plan-features";
import { requirePermission } from "@/lib/route-guards";

export const Route = createFileRoute("/app/integracoes")({
  head: () => ({ meta: [{ title: `${brand.name} — Integraciones` }] }),
  beforeLoad: ({ context }) => requirePermission(context, "integracoes.manage"),
  component: IntegracoesPage,
});

function maskSecret(secret: string | null | undefined): string {
  if (!secret) return "••••••••";
  return secret.length > 8 ? `••••••••${secret.slice(-4)}` : "••••••••";
}

function IntegracoesPage() {
  const ctx = Route.useRouteContext();
  return <IntegracoesContent company={ctx.company} />;
}

export function IntegracoesContent({ company }: { company: any }) {
  const { tr } = useLanguage();
  const planSlug = (company as any)?.plan_slug || "starter";
  const features = featuresFor(planSlug);
  const isBusiness = planSlug === "business" || features.apiWebhooks;

  return (
    <div className="space-y-6 max-w-5xl">
      <Tabs defaultValue="mcp">
        <TabsList>
          <TabsTrigger value="mcp"><Bot className="size-4 mr-1.5" /> {tr("Conectar tu IA (MCP)", "Conectar sua IA (MCP)", "Connect your AI (MCP)")}</TabsTrigger>
          <TabsTrigger value="guias"><BookOpen className="size-4 mr-1.5" /> {tr("Guías", "Guias", "Guides")}</TabsTrigger>
          <TabsTrigger value="webhooks"><Webhook className="size-4 mr-1.5" /> Webhooks</TabsTrigger>
          <TabsTrigger value="api"><KeyRound className="size-4 mr-1.5" /> {tr("API pública", "API pública", "Public API")}</TabsTrigger>
          <TabsTrigger value="utm"><Link2 className="size-4 mr-1.5" /> {tr("Enlaces UTM", "Links UTM", "UTM Links")}</TabsTrigger>
        </TabsList>

        <TabsContent value="mcp" className="mt-4"><McpAiGatewayCard /></TabsContent>
        <TabsContent value="guias" className="mt-4"><IntegracaoGuias /></TabsContent>
        <TabsContent value="webhooks" className="mt-4"><WebhooksTab /></TabsContent>
        <TabsContent value="api" className="mt-4"><ApiTab isBusiness={isBusiness} /></TabsContent>
        <TabsContent value="utm" className="mt-4"><UtmTab company={company} /></TabsContent>
      </Tabs>

    </div>
  );
}

function WebhooksTab() {
  const { tr, localeCode } = useLanguage();
  const events = [
    { id: "message.received", label: tr("Mensaje recibido", "Mensagem recebida", "Message received") },
    { id: "message.sent", label: tr("Mensaje enviado", "Mensagem enviada", "Message sent") },
    { id: "lead.created", label: tr("Lead creado", "Lead criado", "Lead created") },
    { id: "lead.won", label: tr("Venta ganada", "Venda ganha", "Deal won") },
    { id: "lead.lost", label: tr("Lead perdido", "Lead perdido", "Lead lost") },
    { id: "csat.responded", label: tr("CSAT respondido", "CSAT respondido", "CSAT submitted") },
  ];
  const ativo = useCapacidadeAtiva("webhooks-out");
  const list = useServerFn(listWebhooks);
  const save = useServerFn(saveWebhook);
  const del = useServerFn(deleteWebhook);
  const logsFn = useServerFn(listWebhookLogs);
  const testFn = useServerFn(testWebhook);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [revealedSecrets, setRevealedSecrets] = useState<Record<string, boolean>>({});
  const [rows, setRows] = useState<any[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [logsLoaded, setLogsLoaded] = useState(false);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<any | null>(null);

  async function loadLogs() {
    setLoadingLogs(true);
    try {
      const l = await logsFn();
      setLogs(l as any);
      setLogsLoaded(true);
    } finally {
      setLoadingLogs(false);
    }
  }

  async function refresh() {
    setLoading(true);
    try {
      const r = await list();
      setRows(r as any);
      if (logsLoaded) {
        const l = await logsFn();
        setLogs(l as any);
      }
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { if (ativo) void refresh(); else setLoading(false); }, [ativo]);

  if (!ativo) {
    return (
      <Card className="p-8 text-center space-y-3">
        <p className="text-sm text-muted-foreground">
          {tr("Para enviar eventos a Zapier, Make, n8n o tu propio servidor, instala el plugin ", "Para enviar eventos para Zapier, Make, n8n ou seu servidor, instale o plugin ", "To send events to Zapier, Make, n8n, or your own server, install the ")}
          <b>Webhooks</b>
          {tr(" en la Tienda de Plugins.", " na Loja de Plugins.", " plugin in the Plugin Store.")}
        </p>
        <Button asChild>
          <Link to="/app/plugins">{tr("Abrir Tienda de Plugins", "Abrir Loja de Plugins", "Open Plugin Store")}</Link>
        </Button>
      </Card>
    );
  }

  function openNew() { setEditing({ nome: "", url: "", eventos: [], ativo: true }); setOpen(true); }

  async function handleSave() {
    if (!editing.nome || !editing.url) {
      toast.error(tr("El nombre y la URL son obligatorios", "Nome e URL obrigatórios", "Name and URL are required"));
      return;
    }
    try {
      await save({ data: { id: editing.id, nome: editing.nome, url: editing.url, eventos: editing.eventos, ativo: editing.ativo } });
      toast.success(tr("Guardado", "Salvo", "Saved"));
      setOpen(false);
      await refresh();
    } catch (e: any) { toast.error(e?.message ?? tr("Error al guardar", "Erro ao salvar", "Failed to save")); }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <p className="text-sm text-muted-foreground">
          {tr("Envía eventos de atención a Zapier, Make, n8n o tu propio servidor. Firma HMAC-SHA256 en el encabezado ", "Envie eventos do atendimento para Zapier, Make, n8n ou seu próprio servidor. Assinatura HMAC-SHA256 no header ", "Send support events to Zapier, Make, n8n, or your own server. HMAC-SHA256 signature in the ")}
          <code>X-Capiconversa-Signature</code>.
        </p>
        <Button type="button" onClick={openNew}><Plus className="size-4 mr-1" /> {tr("Nuevo webhook", "Novo webhook", "New webhook")}</Button>
      </div>

      {loading ? <Loader2 className="size-5 animate-spin mx-auto my-10" /> : rows.length === 0 ? (
        <Card className="p-8 text-center text-sm text-muted-foreground">{tr("No hay webhooks configurados.", "Nenhum webhook configurado.", "No webhooks configured.")}</Card>
      ) : (
        <div className="space-y-2">
          {rows.map((w) => {
            const isRevealed = !!revealedSecrets[w.id];
            return (
              <Card key={w.id} className="p-4 flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-semibold">{w.nome}</h3>
                    {w.ativo
                      ? <Badge variant="outline" className="text-emerald-600">{tr("activo", "ativo", "active")}</Badge>
                      : <Badge variant="outline">{tr("inactivo", "inativo", "inactive")}</Badge>}
                    {(w.eventos ?? []).map((e: string) => <Badge key={e} variant="secondary" className="text-xs">{e}</Badge>)}
                  </div>
                  <p className="text-xs text-muted-foreground font-mono mt-1 truncate">{w.url}</p>
                  <div className="flex items-center gap-1.5 text-xs text-muted-foreground mt-1">
                    <span>{tr("Secreto:", "Secret:", "Secret:")}</span>
                    <code className="text-[10px]">{isRevealed ? w.secret : maskSecret(w.secret)}</code>
                    {w.secret && (
                      <>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="size-6"
                          aria-label={isRevealed ? tr("Ocultar secreto", "Ocultar segredo", "Hide secret") : tr("Mostrar secreto", "Mostrar segredo", "Show secret")}
                          onClick={() => setRevealedSecrets((prev) => ({ ...prev, [w.id]: !prev[w.id] }))}
                        >
                          {isRevealed ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="size-6"
                          aria-label={tr("Copiar secreto", "Copiar segredo", "Copy secret")}
                          onClick={() => {
                            navigator.clipboard
                              .writeText(String(w.secret))
                              .then(() => toast.success(tr("Secreto copiado", "Segredo copiado", "Secret copied")))
                              .catch(() => toast.error(tr("No se pudo copiar", "Não foi possível copiar", "Could not copy")));
                          }}
                        >
                          <Copy className="size-3.5" />
                        </Button>
                      </>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={testingId === w.id}
                    onClick={async () => {
                      setTestingId(w.id);
                      try {
                        const r: any = await testFn({ data: { id: w.id } });
                        if (r?.ok) toast.success(`${tr("Prueba enviada", "Teste enviado", "Test sent")} (HTTP ${r.status})`);
                        else toast.error(r?.erro ?? `${tr("Error en el envío", "Falha no envio", "Delivery failed")}${r?.status ? ` (HTTP ${r.status})` : ""}`);
                        await Promise.all([refresh(), loadLogs()]);
                      } catch (e: any) { toast.error(e?.message ?? tr("Error en la prueba", "Erro no teste", "Test failed")); }
                      finally { setTestingId(null); }
                    }}
                  >
                    {testingId === w.id ? <Loader2 className="size-4 animate-spin" /> : tr("Probar", "Testar", "Test")}
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => { setEditing(w); setOpen(true); }}>{tr("Editar", "Editar", "Edit")}</Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    aria-label={tr("Eliminar webhook", "Excluir webhook", "Delete webhook")}
                    onClick={async () => {
                      if (confirm(tr("¿Eliminar webhook?", "Excluir webhook?", "Delete webhook?"))) {
                        try {
                          await del({ data: { id: w.id } });
                          await refresh();
                        } catch (e: any) {
                          toast.error(e?.message || tr("Error al eliminar webhook.", "Erro ao excluir webhook.", "Failed to delete webhook."));
                        }
                      }
                    }}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {rows.length > 0 && (
        !logsLoaded ? (
          <div className="flex justify-end">
            <Button type="button" variant="outline" size="sm" onClick={() => void loadLogs()} disabled={loadingLogs}>
              {loadingLogs && <Loader2 className="size-3.5 mr-1.5 animate-spin" />}
              {tr("Últimas entregas (registros)", "Últimas entregas (logs)", "Recent deliveries (logs)")}
            </Button>
          </div>
        ) : (
          <Card className="p-4">
            <div className="flex items-center justify-between mb-2">
              <h3 className="font-semibold text-sm">{tr("Últimas entregas", "Últimas entregas", "Recent deliveries")}</h3>
              <Button type="button" variant="ghost" size="sm" className="h-7 text-xs" onClick={() => void loadLogs()} disabled={loadingLogs}>
                {loadingLogs ? <Loader2 className="size-3.5 animate-spin" /> : tr("Actualizar", "Atualizar", "Refresh")}
              </Button>
            </div>
            {logs.length === 0 ? (
              <p className="text-xs text-muted-foreground">{tr("No hay entregas registradas.", "Nenhuma entrega registrada.", "No deliveries recorded.")}</p>
            ) : (
              <div className="space-y-1 max-h-60 overflow-auto">
                {logs.map((l) => (
                  <div key={l.id} className="text-xs flex items-center gap-2 font-mono">
                    <span className="text-muted-foreground">{new Date(l.created_at).toLocaleString(localeCode)}</span>
                    <span>{l.evento}</span>
                    <span className={l.status_code >= 200 && l.status_code < 300 ? "text-emerald-600" : "text-red-600"}>
                      {l.status_code ?? "ERR"}
                    </span>
                    {l.erro && <span className="text-red-500 truncate">{l.erro}</span>}
                  </div>
                ))}
              </div>
            )}
          </Card>
        )
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editing?.id
                ? tr("Editar webhook", "Editar webhook", "Edit webhook")
                : tr("Nuevo webhook", "Novo webhook", "New webhook")}
            </DialogTitle>
          </DialogHeader>
          {editing && (
            <div className="space-y-3">
              <div>
                <Label htmlFor="wh-name">{tr("Nombre", "Nome", "Name")}</Label>
                <Input id="wh-name" value={editing.nome} onChange={(e) => setEditing({ ...editing, nome: e.target.value })} placeholder={tr("Notificar CRM", "Notificar CRM", "Notify CRM")} />
              </div>
              <div>
                <Label htmlFor="wh-url">URL</Label>
                <Input id="wh-url" value={editing.url} onChange={(e) => setEditing({ ...editing, url: e.target.value })} placeholder="https://hooks.zapier.com/..." />
              </div>
              <div>
                <Label>{tr("Eventos (vacío = todos)", "Eventos (vazio = todos)", "Events (empty = all)")}</Label>
                <div className="grid grid-cols-2 gap-1.5 mt-1">
                  {events.map((ev) => {
                    const on = editing.eventos.includes(ev.id);
                    return (
                      <button
                        key={ev.id}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setEditing({ ...editing, eventos: on ? editing.eventos.filter((x: string) => x !== ev.id) : [...editing.eventos, ev.id] })}
                        className={`text-xs px-2 py-1.5 rounded border text-left ${on ? "bg-primary text-primary-foreground border-primary" : "border-input"}`}
                      >
                        {ev.label}
                      </button>
                    );
                  })}
                </div>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <Switch checked={editing.ativo} onCheckedChange={(v) => setEditing({ ...editing, ativo: v })} /> {tr("Activo", "Ativo", "Active")}
              </label>
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>{tr("Cancelar", "Cancelar", "Cancel")}</Button>
            <Button type="button" onClick={handleSave}>{tr("Guardar", "Salvar", "Save")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ApiTab({ isBusiness }: { isBusiness: boolean }) {
  const { tr } = useLanguage();
  const list = useServerFn(listApiTokens);
  const create = useServerFn(createApiToken);
  const revoke = useServerFn(revokeApiToken);
  const [rows, setRows] = useState<any[]>([]);
  const [label, setLabel] = useState("");
  const [loading, setLoading] = useState(true);
  const [lastPlainToken, setLastPlainToken] = useState<string | null>(null);

  async function refresh() { setLoading(true); try { setRows(await list() as any); } finally { setLoading(false); } }
  useEffect(() => { void refresh(); }, []);

  async function handleCreate() {
    if (!label.trim()) return;
    try {
      const created: any = await create({ data: { label: label.trim(), scopes: ["crm:read", "chats:read"] } });
      if (created?.plainToken) setLastPlainToken(created.plainToken);
      setLabel("");
      toast.success(tr("Token creado", "Token criado", "Token created"));
      await refresh();
    } catch (e: any) { toast.error(e?.message ?? tr("Error al crear token", "Erro ao criar token", "Failed to create token")); }
  }

  if (!isBusiness) {
    return (
      <Card className="p-8 text-center">
        <KeyRound className="size-10 mx-auto mb-3 text-muted-foreground" />
        <p className="font-medium">{tr("API pública disponible en el plan Business", "API pública disponível no plano Business", "Public API available on the Business plan")}</p>
        <p className="text-sm text-muted-foreground">{tr("Mejora tu plan para generar tokens y acceder a endpoints REST.", "Faça upgrade para gerar tokens e acessar endpoints REST.", "Upgrade your plan to generate tokens and access REST endpoints.")}</p>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <h3 className="font-semibold mb-1">{tr("URL base", "Base URL", "Base URL")}</h3>
        <code className="text-xs">{typeof window !== "undefined" ? window.location.origin : ""}/api/public/v1/?resource=contacts</code>
        <p className="text-xs text-muted-foreground mt-2">
          {tr("Autentica con ", "Autentique com ", "Authenticate with ")}
          <code>Authorization: Bearer &lt;token&gt;</code>. {tr("Recursos:", "Recursos:", "Resources:")} <code>contacts</code> (GET), <code>messages</code> (GET).
        </p>
      </Card>

      <div className="flex gap-2">
        <Input
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          aria-label={tr("Nombre del token", "Nome do token", "Token name")}
          placeholder={tr("Nombre del token (ej. integración CRM)", "Nome do token (ex: integração CRM)", "Token name (e.g. CRM integration)")}
        />
        <Button type="button" onClick={handleCreate}><Plus className="size-4 mr-1" /> {tr("Generar", "Gerar", "Generate")}</Button>
      </div>

      {lastPlainToken && (
        <Card className="p-3 border-emerald-500/40 bg-emerald-500/5 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
              {tr("Copia tu nuevo token ahora; no volverá a mostrarse completo.", "Copie seu novo token agora; ele não será exibido novamente.", "Copy your new token now; it won't be shown in full again.")}
            </p>
            <code className="text-xs break-all">{lastPlainToken}</code>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              navigator.clipboard
                .writeText(lastPlainToken)
                .then(() => toast.success(tr("Token copiado", "Token copiado", "Token copied")))
                .catch(() => toast.error(tr("No se pudo copiar", "Não foi possível copiar", "Could not copy")));
            }}
          >
            <Copy className="size-4 mr-1" /> {tr("Copiar", "Copiar", "Copy")}
          </Button>
        </Card>
      )}

      {loading ? <Loader2 className="size-5 animate-spin mx-auto my-10" /> : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground text-center">{tr("Aún no hay tokens.", "Nenhum token ainda.", "No tokens yet.")}</p>
      ) : (
        <div className="space-y-2">
          {rows.map((t) => (
            <Card key={t.id} className="p-3 flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <strong>{t.label}</strong>
                  {t.revogado && <Badge variant="outline" className="text-red-600">{tr("revocado", "revogado", "revoked")}</Badge>}
                </div>
                <code className="text-xs text-muted-foreground break-all">{t.token_prefix ? `${t.token_prefix}••••••••` : "cap_••••"}</code>
              </div>
              {!t.revogado && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  aria-label={tr("Revocar token", "Revogar token", "Revoke token")}
                  onClick={async () => {
                    if (confirm(tr("¿Revocar token?", "Revogar token?", "Revoke token?"))) {
                      try {
                        await revoke({ data: { id: t.id } });
                        await refresh();
                      } catch (e: any) {
                        toast.error(e?.message || tr("Error al revocar token.", "Erro ao revogar token.", "Failed to revoke token."));
                      }
                    }
                  }}
                >
                  <Trash2 className="size-4" />
                </Button>
              )}
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

function UtmTab({ company }: { company: any }) {
  const { tr } = useLanguage();
  const [numero, setNumero] = useState(company?.telefone ?? "");
  const [mensagem, setMensagem] = useState(tr("¡Hola! Vi tu anuncio.", "Olá! Vi seu anúncio.", "Hi! I saw your ad."));
  const [source, setSource] = useState("meta-ads");
  const [medium, setMedium] = useState("cpc");
  const [campaign, setCampaign] = useState("black-friday");

  const num = numero.replace(/\D/g, "");
  const text = encodeURIComponent(`${mensagem} [utm:${source}/${medium}/${campaign}]`);
  const link = num ? `https://wa.me/${num}?text=${text}` : "";

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <p className="text-sm text-muted-foreground">
          {tr("Genera enlaces rastreables para WhatsApp con parámetros UTM. Cuando el lead envíe el primer mensaje, el sistema captura el origen (detecta el patrón ", "Gere links rastreáveis para WhatsApp com parâmetros UTM. Quando o lead enviar a primeira mensagem, o sistema captura a origem (procure pelo padrão ", "Generate trackable WhatsApp links with UTM parameters. When the lead sends the first message, the system captures the source (detecting ")}
          <code>[utm:...]</code>
          {tr(" en el texto inicial y registra ", " no texto inicial e registra ", " in the initial text and saving ")}
          <code>utm_source/medium/campaign</code>
          {tr(" en el contacto del CRM).", " no contato do CRM).", " on the CRM contact).")}
        </p>
      </Card>
      <div className="grid sm:grid-cols-2 gap-3">
        <div><Label htmlFor="utm-phone">{tr("Número (con código de país)", "Número (com DDI)", "Number (with country code)")}</Label><Input id="utm-phone" value={numero} onChange={(e) => setNumero(e.target.value)} placeholder={tr("584121234567", "5511999999999", "15551234567")} /></div>
        <div><Label htmlFor="utm-msg">{tr("Mensaje inicial", "Mensagem inicial", "Initial message")}</Label><Input id="utm-msg" value={mensagem} onChange={(e) => setMensagem(e.target.value)} /></div>
        <div><Label htmlFor="utm-src">utm_source</Label><Input id="utm-src" value={source} onChange={(e) => setSource(e.target.value)} /></div>
        <div><Label htmlFor="utm-med">utm_medium</Label><Input id="utm-med" value={medium} onChange={(e) => setMedium(e.target.value)} /></div>
        <div className="sm:col-span-2"><Label htmlFor="utm-camp">utm_campaign</Label><Input id="utm-camp" value={campaign} onChange={(e) => setCampaign(e.target.value)} /></div>
      </div>
      {link && (
        <Card className="p-4 space-y-2">
          <p className="text-xs text-muted-foreground">{tr("Tu enlace:", "Seu link:", "Your link:")}</p>
          <code className="block text-xs break-all">{link}</code>
          <Button
            type="button"
            size="sm"
            onClick={() => {
              navigator.clipboard
                .writeText(link)
                .then(() => toast.success(tr("Enlace copiado", "Link copiado", "Link copied")))
                .catch(() => toast.error(tr("No se pudo copiar el enlace", "Não foi possível copiar o link", "Could not copy link")));
            }}
          >
            <Copy className="size-4 mr-1" /> {tr("Copiar", "Copiar", "Copy")}
          </Button>
        </Card>
      )}
    </div>
  );
}
