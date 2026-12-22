import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  listApiTokens,
  createApiToken,
  rotateApiToken,
  revokeApiToken,
} from "@/lib/integrations.functions";
import {
  MCP_SCOPE_PRESETS,
  detectPresetKey,
  type McpScopePresetKey,
} from "@/lib/ai-gateway/scopes";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";
import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  Activity,
  Bot,
  Check,
  Copy,
  KeyRound,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Trash2,
  AlertTriangle,
} from "lucide-react";

type ApiTokenRow = {
  id: string;
  label: string;
  token_prefix: string | null;
  scopes: string[] | null;
  rpm_limit: number;
  ultimo_uso_em: string | null;
  revogado: boolean;
  expires_at: string | null;
  created_at: string;
};

const PRESET_ORDER: McpScopePresetKey[] = ["lead_capture", "readonly", "trainer", "full"];

export function McpAiGatewayCard({ onTokenChange }: { onTokenChange?: () => void }) {
  const { confirm: confirmAction, ConfirmModal } = useConfirmDialog();
  const listFn = useServerFn(listApiTokens);
  const createFn = useServerFn(createApiToken);
  const rotateFn = useServerFn(rotateApiToken);
  const revokeFn = useServerFn(revokeApiToken);

  const [tokens, setTokens] = useState<ApiTokenRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [testingMcp, setTestingMcp] = useState(false);

  const [label, setLabel] = useState("Conectar IA externa");
  const [preset, setPreset] = useState<McpScopePresetKey>("trainer");
  const [revealedToken, setRevealedToken] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const origin =
    typeof window !== "undefined" ? window.location.origin : "https://capiconversa.com";

  async function refresh() {
    setLoading(true);
    try {
      const data = ((await listFn()) as ApiTokenRow[]) ?? [];
      setTokens(data);
    } catch (e: any) {
      toast.error(e?.message ?? "No se pudieron cargar los tokens.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  const activeToken = useMemo(
    () =>
      tokens.find(
        (t) => !t.revogado && (!t.expires_at || new Date(t.expires_at).getTime() > Date.now()),
      ) ?? null,
    [tokens],
  );

  useEffect(() => {
    if (!activeToken) return;
    const detected = detectPresetKey(activeToken.scopes);
    if (detected !== "custom") {
      setPreset(detected);
    }
  }, [activeToken?.id]);
  const tokenPlaceholder = revealedToken || "<TU_TOKEN_AZP>";

  const mcpSnippet = useMemo(
    () =>
      JSON.stringify(
        {
          mcpServers: {
            capiconversa: {
              url: `${origin}/mcp`,
              headers: {
                Authorization: `Bearer ${tokenPlaceholder}`,
              },
            },
          },
        },
        null,
        2,
      ),
    [origin, tokenPlaceholder],
  );

  const curlSnippet = useMemo(
    () =>
      `# OpenAPI 3.1 (público para ChatGPT Actions / n8n / Postman)
curl ${origin}/api/public/v1/openapi.json

# Listar herramientas permitidas
curl ${origin}/api/public/v1/tools \\
  -H "Authorization: Bearer ${tokenPlaceholder}"

# Ejemplo: listar agentes
curl ${origin}/api/public/v1/tools/list_agents \\
  -H "Authorization: Bearer ${tokenPlaceholder}"`,
    [origin, tokenPlaceholder],
  );

  function copy(text: string, key: string) {
    navigator.clipboard
      .writeText(text)
      .then(() => {
        setCopiedKey(key);
        toast.success("Copiado al portapapeles");
        setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
      })
      .catch(() => toast.error("No se pudo copiar"));
  }

  async function handleTestMcp() {
    setTestingMcp(true);
    const t0 = performance.now();
    try {
      if (revealedToken) {
        const res = await fetch(`${origin}/mcp`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${revealedToken}`,
          },
          body: JSON.stringify([
            { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} },
            { jsonrpc: "2.0", id: 2, method: "resources/list", params: {} },
          ]),
        });
        const ms = Math.round(performance.now() - t0);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json: any = await res.json();
        const arr = Array.isArray(json) ? json : [json];
        const toolsRes = arr.find((x: any) => x?.id === 1);
        const resRes = arr.find((x: any) => x?.id === 2);
        const rpcErr = toolsRes?.error || resRes?.error;
        if (rpcErr) {
          throw new Error(rpcErr?.message || "JSON-RPC error");
        }
        const toolCount = Array.isArray(toolsRes?.result?.tools) ? toolsRes.result.tools.length : 0;
        const resourceCount = Array.isArray(resRes?.result?.resources) ? resRes.result.resources.length : 0;
        toast.success(`MCP conectado en ${ms} ms (${toolCount} tools, ${resourceCount} recursos disponibles).`);
      } else {
        const res = await fetch(`${origin}/mcp`, { headers: { Accept: "application/json" } });
        const ms = Math.round(performance.now() - t0);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json: any = await res.json();
        toast.success(`Gateway MCP activo (${json?.version || "v1.1.0"}) en ${ms} ms.`);
      }
    } catch (e: any) {
      toast.error(`Error al probar MCP: ${e?.message ?? "sin respuesta"}`);
    } finally {
      setTestingMcp(false);
    }
  }

  async function handleCreateOrRotate(isRotate: boolean, preserveCurrentScopes = false) {
    const cleanLabel = label.trim() || activeToken?.label || "Conectar IA externa";
    const scopes =
      preserveCurrentScopes && Array.isArray(activeToken?.scopes) && activeToken.scopes.length > 0
        ? activeToken.scopes
        : MCP_SCOPE_PRESETS[preset].scopes;
    if (isRotate) {
      const ok = await confirmAction({
        title: "¿Rotar el token activo?",
        description:
          "El token anterior dejará de funcionar de inmediato y recibirás uno nuevo una sola vez.",
        confirmLabel: "Rotar token",
        cancelLabel: "Cancelar",
        destructive: true,
      });
      if (!ok) return;
    }

    setSubmitting(true);
    try {
      const res: any = isRotate
        ? await rotateFn({ data: { label: cleanLabel, scopes } })
        : await createFn({ data: { label: cleanLabel, scopes, rotateExisting: false } });

      if (res?.plainToken) {
        setRevealedToken(res.plainToken);
      }
      toast.success(isRotate ? "Token rotado correctamente" : "Token creado correctamente");
      await refresh();
      onTokenChange?.();
    } catch (e: any) {
      toast.error(e?.message ?? "No se pudo guardar el token.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRevoke(id: string) {
    const ok = await confirmAction({
      title: "¿Revocar el token activo?",
      description:
        "Claude, Cursor, n8n o integraciones que lo usen dejarán de funcionar de inmediato.",
      confirmLabel: "Revocar",
      cancelLabel: "Cancelar",
      destructive: true,
    });
    if (!ok) return;
    setSubmitting(true);
    try {
      await revokeFn({ data: { id } });
      setRevealedToken(null);
      toast.success("Token revocado");
      await refresh();
      onTokenChange?.();
    } catch (e: any) {
      toast.error(e?.message ?? "No se pudo revocar el token.");
    } finally {
      setSubmitting(false);
    }
  }

  const activePresetKey = activeToken ? detectPresetKey(activeToken.scopes) : null;

  return (
    <Card className="min-w-0 overflow-hidden border-primary/20">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="space-y-1">
            <CardTitle className="flex items-center gap-2 text-base sm:text-lg">
              <Bot className="size-5 text-primary" />
              Conectar tu IA (MCP y API REST)
            </CardTitle>
            <CardDescription className="text-xs sm:text-sm">
              Conecta Claude, Cursor, Antigravity, ChatGPT Actions o n8n a bots, CRM, redes sociales, automatizaciones, agenda, analíticas 360° y finanzas solo lectura (70+ tools, 3 recursos MCP y 6 prompts). Disponible en todos los planes.
            </CardDescription>
          </div>
          <Badge variant={activeToken ? "default" : "secondary"} className="shrink-0">
            <KeyRound className="size-3 mr-1" />
            {activeToken ? "1/1 token activo" : "0/1 token activo"}
          </Badge>
        </div>
      </CardHeader>

      <CardContent className="space-y-4 min-w-0">
        {loading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground py-4">
            <Loader2 className="size-4 animate-spin" /> Cargando estado del gateway...
          </div>
        ) : (
          <>
            {/* Estado del token activo */}
            {activeToken && (
              <div className="rounded-lg border bg-muted/30 p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold">{activeToken.label}</span>
                      <Badge variant="outline" className="text-emerald-600 border-emerald-200 bg-emerald-50/60">
                        Activo
                      </Badge>
                      {activePresetKey && activePresetKey !== "custom" && (
                        <Badge variant="secondary" className="text-[11px]">
                          {MCP_SCOPE_PRESETS[activePresetKey].label}
                        </Badge>
                      )}
                    </div>
                    <div className="text-xs font-mono text-muted-foreground">
                      {activeToken.token_prefix ? `${activeToken.token_prefix}••••••••••••` : "Token legacy"}
                      {" · "}
                      {activeToken.rpm_limit || 60} req/min
                      {" · "}
                      {activeToken.ultimo_uso_em
                        ? `Último uso: ${new Date(activeToken.ultimo_uso_em).toLocaleString()}`
                        : "Sin uso aún"}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={submitting}
                      onClick={() => void handleCreateOrRotate(true, true)}
                    >
                      {submitting ? (
                        <Loader2 className="size-3.5 mr-1 animate-spin" />
                      ) : (
                        <RefreshCw className="size-3.5 mr-1" />
                      )}
                      Rotar token
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-destructive hover:text-destructive"
                      disabled={submitting}
                      onClick={() => void handleRevoke(activeToken.id)}
                    >
                      <Trash2 className="size-3.5 mr-1" />
                      Revocar
                    </Button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1">
                  {(activeToken.scopes ?? []).map((sc) => (
                    <Badge key={sc} variant="outline" className="text-[10px] font-mono">
                      {sc}
                    </Badge>
                  ))}
                </div>
              </div>
            )}

            {/* Selector de preset + crear/rotar */}
            <div className="space-y-3 rounded-lg border p-3.5">
              <div className="space-y-1.5">
                <Label htmlFor="mcp-token-label" className="text-xs font-medium">
                  Nombre de la conexión
                </Label>
                <Input
                  id="mcp-token-label"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="Ej: Claude Entrenamiento Bots"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-medium flex items-center gap-1.5">
                  <ShieldCheck className="size-3.5 text-primary" />
                  Nivel de permisos (Preset)
                </Label>
                <div className="grid gap-2 sm:grid-cols-2">
                  {PRESET_ORDER.map((key) => {
                    const p = MCP_SCOPE_PRESETS[key];
                    const selected = preset === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setPreset(key)}
                        className={`text-left rounded-lg border p-2.5 transition-colors ${
                          selected
                            ? "border-primary bg-primary/5 ring-1 ring-primary/30"
                            : "border-border hover:bg-muted/40"
                        }`}
                      >
                        <div className="text-xs font-semibold flex items-center justify-between gap-1">
                          <span>{p.label}</span>
                          {selected && <Check className="size-3.5 text-primary shrink-0" />}
                        </div>
                        <p className="text-[11px] text-muted-foreground mt-1 leading-snug">
                          {p.description}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void handleTestMcp()}
                  disabled={testingMcp}
                >
                  {testingMcp ? (
                    <Loader2 className="size-4 mr-1.5 animate-spin" />
                  ) : (
                    <Activity className="size-4 mr-1.5" />
                  )}
                  Probar conexión MCP
                </Button>
                <Button
                  onClick={() => void handleCreateOrRotate(Boolean(activeToken))}
                  disabled={submitting}
                >
                  {submitting && <Loader2 className="size-4 mr-1.5 animate-spin" />}
                  {activeToken ? "Rotar y aplicar preset" : "Generar token MCP"}
                </Button>
              </div>
            </div>

            {/* Tarjeta de una sola vez al crear/rotar */}
            {revealedToken && (
              <div className="rounded-lg border border-amber-300 bg-amber-50/70 dark:bg-amber-950/30 p-3.5 space-y-2">
                <div className="flex items-start gap-2 text-amber-900 dark:text-amber-200">
                  <AlertTriangle className="size-4 shrink-0 mt-0.5" />
                  <div className="text-xs leading-relaxed">
                    <strong>Copia tu token ahora.</strong> Por seguridad se almacena cifrado (SHA-256) y no volverá a mostrarse al salir de esta pantalla.
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <code className="flex-1 min-w-0 truncate rounded bg-slate-900 text-slate-100 px-3 py-2 text-xs font-mono">
                    {revealedToken}
                  </code>
                  <Button size="sm" onClick={() => copy(revealedToken, "plain")}>
                    {copiedKey === "plain" ? (
                      <Check className="size-3.5 mr-1" />
                    ) : (
                      <Copy className="size-3.5 mr-1" />
                    )}
                    Copiar
                  </Button>
                </div>
              </div>
            )}

            {/* Snippets listos para pegar */}
            <Tabs defaultValue="mcp" className="min-w-0">
              <TabsList className="w-full justify-start overflow-x-auto">
                <TabsTrigger value="mcp">Claude / Cursor / Antigravity (MCP)</TabsTrigger>
                <TabsTrigger value="rest">API REST / n8n / ChatGPT</TabsTrigger>
              </TabsList>

              <TabsContent value="mcp" className="mt-2.5 space-y-2">
                <SnippetPre
                  code={mcpSnippet}
                  copied={copiedKey === "mcp"}
                  onCopy={() => copy(mcpSnippet, "mcp")}
                />
                <p className="text-[11px] text-muted-foreground">
                  Endpoint MCP Streamable HTTP: <code>{origin}/mcp</code>. Límite: 60 req/min general y 10 req/min para <code>test_agent_reply</code>.
                </p>
              </TabsContent>

              <TabsContent value="rest" className="mt-2.5 space-y-2">
                <SnippetPre
                  code={curlSnippet}
                  copied={copiedKey === "rest"}
                  onCopy={() => copy(curlSnippet, "rest")}
                />
                <p className="text-[11px] text-muted-foreground">
                  OpenAPI 3.1 público en{" "}
                  <a
                    href={`${origin}/api/public/v1/openapi.json`}
                    target="_blank"
                    rel="noreferrer"
                    className="underline text-primary"
                  >
                    {origin}/api/public/v1/openapi.json
                  </a>
                  .
                </p>
              </TabsContent>
            </Tabs>
          </>
        )}
      </CardContent>
      {ConfirmModal}
    </Card>
  );
}

function SnippetPre({
  code,
  copied,
  onCopy,
}: {
  code: string;
  copied: boolean;
  onCopy: () => void;
}) {
  return (
    <div className="relative min-w-0">
      <pre className="text-[10px] sm:text-[11px] leading-relaxed bg-slate-900 text-slate-100 p-3 pt-10 sm:pt-3 rounded-lg overflow-x-auto max-w-full whitespace-pre">
        {code}
      </pre>
      <Button size="sm" variant="secondary" className="absolute top-2 right-2 h-7" onClick={onCopy}>
        {copied ? <Check className="size-3 mr-1" /> : <Copy className="size-3 mr-1" />}
        {copied ? "Copiado" : "Copiar"}
      </Button>
    </div>
  );
}
