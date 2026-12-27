import { useState, useEffect, useRef } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  getMetaCapiConfigFn,
  saveMetaCapiConfigFn,
  testMetaCapiConnectionFn,
  listMetaCapiLogsFn,
} from "@/lib/meta-capi.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { toast } from "sonner";
import { Loader2, CheckCircle2, AlertCircle, ExternalLink, Send, ShieldCheck, RefreshCw } from "lucide-react";
import { useLanguage } from "@/lib/i18n/context";

export function MetaCapiCard() {
  const { currency: activeCurrency, tr, localeCode } = useLanguage();
  const mountedRef = useRef(true);
  const getConfig = useServerFn(getMetaCapiConfigFn);
  const saveConfig = useServerFn(saveMetaCapiConfigFn);
  const testConnection = useServerFn(testMetaCapiConnectionFn);
  const listLogs = useServerFn(listMetaCapiLogsFn);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [logs, setLogs] = useState<any[]>([]);
  const [config, setConfig] = useState({
    ativo: false,
    modo_conexao: "hibrido",
    dataset_id: "",
    access_token: "",
    waba_id: "",
    test_event_code: "",
    moeda_padrao: activeCurrency || "USD",
    enviar_somente_com_clique: false,
    has_access_token: false,
    access_token_masked: "",
  });

  async function loadData() {
    setLoading(true);
    try {
      const [cfg, logList] = await Promise.all([
        getConfig(),
        listLogs().catch(() => []),
      ]);
      if (!mountedRef.current) return;
      if (cfg) {
        setConfig({
          ativo: !!cfg.ativo,
          modo_conexao: cfg.modo_conexao || "hibrido",
          dataset_id: cfg.dataset_id || "",
          access_token: "",
          waba_id: cfg.waba_id || "",
          test_event_code: cfg.test_event_code || "",
          moeda_padrao: cfg.currency || (cfg as any).moeda_padrao || activeCurrency || "USD",
          enviar_somente_com_clique: !!cfg.enviar_somente_com_clique,
          has_access_token: Boolean((cfg as any).has_access_token),
          access_token_masked: (cfg as any).access_token_masked || "",
        });
      }
      setLogs(logList || []);
    } catch (e: any) {
      if (mountedRef.current) {
        toast.error(e?.message || tr("Error al cargar la configuración de Meta.", "Erro ao carregar configurações da Meta.", "Failed to load Meta settings."));
      }
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }

  useEffect(() => {
    mountedRef.current = true;
    void loadData();
    return () => {
      mountedRef.current = false;
    };
  }, []);

  async function handleSave() {
    setSaving(true);
    try {
      const saved = await saveConfig({ data: { ...config, currency: config.moeda_padrao } as any });
      if (!mountedRef.current) return;
      if (saved) {
        setConfig((prev) => ({
          ...prev,
          access_token: "",
          has_access_token: Boolean((saved as any).has_access_token),
          access_token_masked: (saved as any).access_token_masked || "",
        }));
      }
      toast.success(tr("¡Configuración de Meta CAPI guardada con éxito!", "Configurações do Meta CAPI salvas com sucesso!", "Meta CAPI settings saved successfully!"));
    } catch (e: any) {
      if (mountedRef.current) {
        toast.error(e?.message || tr("Error al guardar la configuración.", "Erro ao salvar configuração.", "Failed to save settings."));
      }
    } finally {
      if (mountedRef.current) setSaving(false);
    }
  }

  async function handleTest() {
    if ((!config.access_token.trim() && !config.has_access_token) || (!config.dataset_id && !config.waba_id)) {
      toast.error(
        tr(
          "Completa el Access Token y el Pixel/Dataset ID (o WABA ID) antes de probar.",
          "Preencha o Access Token e o Pixel/Dataset ID (ou WABA ID) antes de testar.",
          "Fill in the Access Token and Pixel/Dataset ID (or WABA ID) before testing.",
        ),
      );
      return;
    }
    setTesting(true);
    try {
      const res = await testConnection({
        data: {
          testEventCode: config.test_event_code,
          accessToken: config.access_token,
          datasetId: config.dataset_id,
          wabaId: config.waba_id,
          modoConexao: config.modo_conexao as any,
          currency: config.moeda_padrao,
        },
      });
      if (!mountedRef.current) return;
      toast.success(
        tr(
          `¡Evento de prueba recibido por Meta! Trace ID: ${res.fbtraceId || "OK"}`,
          `Evento de teste recebido pela Meta! Trace ID: ${res.fbtraceId || "OK"}`,
          `Test event received by Meta! Trace ID: ${res.fbtraceId || "OK"}`,
        ),
      );
      const refreshedLogs = await listLogs().catch(() => []);
      if (mountedRef.current) setLogs(refreshedLogs);
    } catch (e: any) {
      if (mountedRef.current) {
        toast.error(e?.message || tr("Error al enviar la prueba a Meta.", "Falha no envio do teste para a Meta.", "Failed to send test event to Meta."));
      }
    } finally {
      if (mountedRef.current) setTesting(false);
    }
  }

  if (loading) {
    return (
      <Card className="p-8 text-center border-border">
        <Loader2 className="size-6 animate-spin mx-auto text-primary mb-2" />
        <p className="text-xs text-muted-foreground">
          {tr("Cargando integración Meta CAPI...", "Carregando integração Meta CAPI...", "Loading Meta CAPI integration...")}
        </p>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <Card className="border-border">
        <CardHeader className="pb-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="space-y-1">
              <CardTitle className="text-base flex items-center gap-2">
                <span className="size-2 rounded-full bg-blue-600 animate-pulse" />
                Meta Conversions API (CAPI) & Pixel
              </CardTitle>
              <CardDescription className="text-xs">
                {tr(
                  "Optimiza tus anuncios de Meta Ads enviando eventos de conversión (Leads, Calificados, Ventas) vía servidor con rastreo avanzado de WhatsApp y Web.",
                  "Otimize seus anúncios do Meta Ads enviando eventos de conversão (Leads, Qualificados, Vendas) via servidor com rastreamento avançado de WhatsApp e Web.",
                  "Optimize your Meta Ads by sending server-side conversion events (Leads, Qualified, Sales) with advanced WhatsApp and Web tracking.",
                )}
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground font-medium">
                {tr("Integración activa", "Integração Ativa", "Integration active")}
              </span>
              <Switch
                checked={config.ativo}
                onCheckedChange={(val) => setConfig((prev) => ({ ...prev, ativo: val }))}
              />
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">
                {tr("ID del Conjunto de Datos / Pixel (Dataset ID)", "ID do Conjunto de Dados / Pixel (Dataset ID)", "Dataset / Pixel ID")} <span className="text-destructive">*</span>
              </Label>
              <Input
                placeholder={tr("Ej: 123456789012345", "Ex: 123456789012345", "e.g. 123456789012345")}
                value={config.dataset_id}
                onChange={(e) => setConfig((prev) => ({ ...prev, dataset_id: e.target.value.trim() }))}
                className="text-xs"
              />
              <p className="text-[11px] text-muted-foreground">
                {tr(
                  "Encuéntralo en Meta Events Manager → Tu Conjunto de Datos → Configuración.",
                  "Encontre em Meta Events Manager → Seu Conjunto de Dados → Configurações.",
                  "Find it in Meta Events Manager → Your Dataset → Settings.",
                )}
              </p>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">
                {tr("Modo de transmisión CAPI", "Modo de Transmissão CAPI", "CAPI transmission mode")}
              </Label>
              <select
                className="w-full h-9 rounded-md border border-input bg-background px-3 text-xs"
                value={config.modo_conexao}
                onChange={(e) => setConfig((prev) => ({ ...prev, modo_conexao: e.target.value }))}
              >
                <option value="hibrido">
                  {tr("Híbrido Inteligente (Recomendado: WABA Oficial + Pixel Web)", "Híbrido Inteligente (Recomendado: WABA Oficial + Pixel Web)", "Smart Hybrid (Recommended: WABA Official + Web Pixel)")}
                </option>
                <option value="waba_official">
                  {tr("WhatsApp Business Messaging (Solo Meta Cloud API / WABA)", "WhatsApp Business Messaging (Apenas Meta Cloud API / WABA)", "WhatsApp Business Messaging (Meta Cloud API / WABA only)")}
                </option>
                <option value="pixel_tradicional">
                  {tr("Pixel / Conversiones Tradicionales (Sitio Web & Hash SHA-256)", "Pixel / Conversões Tradicionais (Website & Hash SHA-256)", "Pixel / Traditional Conversions (Website & SHA-256 Hash)")}
                </option>
              </select>
              <p className="text-[11px] text-muted-foreground">
                {tr(
                  "El modo inteligente elige la mejor ruta de atribución para cada lead.",
                  "O modo inteligente escolhe a melhor rota de atribuição para cada lead.",
                  "Smart mode selects the best attribution route for each lead.",
                )}
              </p>
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <Label className="text-xs font-semibold">
                {tr("Token de Acceso del Sistema de Meta (Access Token)", "Token de Acesso do Sistema da Meta (Access Token)", "Meta System User Access Token")} <span className="text-destructive">*</span>
              </Label>
              <Input
                type="password"
                placeholder={
                  config.access_token_masked
                    ? tr(
                        `Token guardado (${config.access_token_masked}) — escribe solo para reemplazarlo`,
                        `Token salvo (${config.access_token_masked}) — digite apenas para substituir`,
                        `Saved token (${config.access_token_masked}) — type only to replace`,
                      )
                    : "EAAB..."
                }
                value={config.access_token}
                onChange={(e) => setConfig((prev) => ({ ...prev, access_token: e.target.value.trim() }))}
                className="text-xs font-mono"
              />
              <p className="text-[11px] text-muted-foreground">
                {tr(
                  "Genera un token permanente en Meta Events Manager (Configuración → Conversions API → Generar token de acceso) o crea un usuario del sistema en el Administrador Comercial.",
                  "Gere um token permanente em Meta Events Manager (Configurações → Conversions API → Gerar token de acesso) ou crie um usuário do sistema no Gerenciador de Negócios.",
                  "Generate a permanent token in Meta Events Manager (Settings → Conversions API → Generate access token) or create a System User in Business Manager.",
                )}
              </p>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">
                {tr("WABA ID (Opcional - WhatsApp Business Account)", "WABA ID (Opcional - WhatsApp Business Account)", "WABA ID (Optional - WhatsApp Business Account)")}
              </Label>
              <Input
                placeholder={tr("Ej: 109876543210987", "Ex: 109876543210987", "e.g. 109876543210987")}
                value={config.waba_id}
                onChange={(e) => setConfig((prev) => ({ ...prev, waba_id: e.target.value.trim() }))}
                className="text-xs"
              />
              <p className="text-[11px] text-muted-foreground">
                {tr(
                  "Necesario si usas la API Oficial de Cloud de WhatsApp para envíos Business Messaging.",
                  "Necessário caso utilize a API Oficial de Cloud do WhatsApp para envio Business Messaging.",
                  "Required if you use the official WhatsApp Cloud API for Business Messaging events.",
                )}
              </p>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">
                {tr("Código de Evento de Prueba (Test Event Code)", "Código de Evento de Teste (Test Event Code)", "Test Event Code")}
              </Label>
              <Input
                placeholder={tr("Ej: TEST12345 (déjalo vacío en producción)", "Ex: TEST12345 (deixe vazio em produção)", "e.g. TEST12345 (leave blank in production)")}
                value={config.test_event_code}
                onChange={(e) => setConfig((prev) => ({ ...prev, test_event_code: e.target.value.trim() }))}
                className="text-xs font-mono"
              />
              <p className="text-[11px] text-muted-foreground">
                {tr(
                  "Tómalo de la pestaña 'Probar eventos' en Meta Events Manager para inspeccionar en tiempo real.",
                  "Pegue na aba 'Testar Eventos' do Meta Events Manager para inspecionar em tempo real.",
                  "Get it from the 'Test Events' tab in Meta Events Manager to inspect in real time.",
                )}
              </p>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">{tr("Moneda predeterminada de ventas", "Moeda Padrão de Vendas", "Default sales currency")}</Label>
              <select
                className="w-full h-9 rounded-md border border-input bg-background px-3 text-xs"
                value={config.moeda_padrao}
                onChange={(e) => setConfig((prev) => ({ ...prev, moeda_padrao: e.target.value }))}
              >
                <option value="BRL">{tr("BRL (R$ - Real Brasileño)", "BRL (R$ - Real Brasileiro)", "BRL (R$ - Brazilian Real)")}</option>
                <option value="USD">{tr("USD ($ - Dólar Estadounidense)", "USD ($ - Dólar Americano)", "USD ($ - US Dollar)")}</option>
                <option value="EUR">EUR (€ - Euro)</option>
                <option value="COP">{tr("COP ($ - Peso Colombiano)", "COP ($ - Peso Colombiano)", "COP ($ - Colombian Peso)")}</option>
                <option value="MXN">{tr("MXN ($ - Peso Mexicano)", "MXN ($ - Peso Mexicano)", "MXN ($ - Mexican Peso)")}</option>
              </select>
            </div>

            <div className="space-y-1.5 flex flex-col justify-center">
              <div className="flex items-center justify-between rounded-md border border-border p-2.5 bg-muted/20">
                <div className="space-y-0.5 pr-2">
                  <Label className="text-xs font-medium">
                    {tr("Solo leads con clic (CTWA/UTM)", "Apenas Leads com Clique (CTWA/UTM)", "Click-attributed leads only (CTWA/UTM)")}
                  </Label>
                  <p className="text-[10px] text-muted-foreground">
                    {tr(
                      "Si lo activas, no envía conversiones de leads orgánicos manuales para evitar ruido.",
                      "Se ativado, não envia conversões de leads orgânicos manuais para evitar ruído.",
                      "When enabled, skips conversions for manual organic leads to avoid signal noise.",
                    )}
                  </p>
                </div>
                <Switch
                  checked={config.enviar_somente_com_clique}
                  onCheckedChange={(val) => setConfig((prev) => ({ ...prev, enviar_somente_com_clique: val }))}
                />
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-blue-500/20 bg-blue-50/40 dark:bg-blue-950/20 p-3.5 text-xs text-muted-foreground flex gap-3">
            <ShieldCheck className="size-5 text-blue-600 shrink-0 mt-0.5" />
            <div className="space-y-1 leading-relaxed">
              <strong className="text-foreground">
                {tr("Privacidad y Protección de Datos (LGPD / GDPR):", "Privacidade e Proteção de Dados (LGPD / GDPR):", "Privacy & Data Protection (LGPD / GDPR):")}
              </strong>
              <p>
                {tr(
                  "Todos los datos de contacto (teléfono, correo, nombre y ubicación derivada del código de área) se convierten en hash SHA-256 irreversible en el servidor antes de enviarse a Meta. El token nunca se expone al navegador del visitante.",
                  "Todos os dados de contato (telefone, e-mail, nome, estado brasileiro derivado do DDD) são convertidos em hash SHA-256 irreversível no servidor antes do envio à Meta. O token nunca é exposto ao navegador do visitante.",
                  "All contact data (phone, email, name, and region derived from area code) is irreversibly SHA-256 hashed on the server before being sent to Meta. The token is never exposed to the visitor's browser.",
                )}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-border">
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={handleTest}
                disabled={testing || (!config.access_token.trim() && !config.has_access_token)}
                className="gap-1.5 text-xs"
              >
                {testing ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
                {tr("Enviar evento de prueba", "Disparar Evento de Teste", "Send test event")}
              </Button>
              <a
                href="https://adsmanager.facebook.com/events_manager2"
                target="_blank"
                rel="noreferrer"
                className="text-[11px] text-primary hover:underline flex items-center gap-1 ml-2"
              >
                {tr("Abrir Meta Events Manager", "Abrir Meta Events Manager", "Open Meta Events Manager")} <ExternalLink className="size-3" />
              </a>
            </div>

            <Button
              onClick={handleSave}
              disabled={saving || !/^\d{5,25}$/.test(config.dataset_id.trim()) || (!config.access_token.trim() && !config.has_access_token)}
              className="gap-1.5 text-xs"
            >
              {saving ? <Loader2 className="size-3.5 animate-spin" /> : <CheckCircle2 className="size-3.5" />}
              {tr("Guardar configuración CAPI", "Salvar Configurações CAPI", "Save CAPI settings")}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Histórico Recente de Disparos */}
      <Card className="border-border">
        <CardHeader className="py-3 px-4 border-b border-border flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-xs font-semibold">
              {tr("Registro reciente de envíos CAPI", "Registro Recente de Disparos CAPI", "Recent CAPI dispatch log")}
            </CardTitle>
            <CardDescription className="text-[11px]">
              {tr("Últimos eventos enviados a los servidores de Meta", "Últimos eventos enviados aos servidores da Meta", "Latest events sent to Meta servers")}
            </CardDescription>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={async () => {
              const res = await listLogs().catch(() => []);
              if (!mountedRef.current) return;
              setLogs(res);
              toast.success(tr("Registros actualizados", "Logs atualizados", "Logs refreshed"));
            }}
            className="h-7 px-2 text-xs gap-1"
          >
            <RefreshCw className="size-3" /> {tr("Actualizar", "Atualizar", "Refresh")}
          </Button>
        </CardHeader>
        <CardContent className="p-0">
          {logs.length === 0 ? (
            <div className="p-6 text-center text-xs text-muted-foreground">
              {tr(
                "Aún no hay eventos registrados. Mueve un lead a una etapa con conversión Meta o haz clic en 'Enviar evento de prueba'.",
                "Nenhum evento registrado ainda. Mova um lead para uma etapa com conversão Meta ou clique em 'Disparar Evento de Teste'.",
                "No events logged yet. Move a lead to a Meta conversion stage or click 'Send test event'.",
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-border bg-muted/40 text-muted-foreground text-[11px] text-left">
                    <th className="py-2 px-3">{tr("Fecha/Hora", "Data/Hora", "Date/Time")}</th>
                    <th className="py-2 px-3">{tr("Evento", "Evento", "Event")}</th>
                    <th className="py-2 px-3">{tr("Origen", "Origem", "Source")}</th>
                    <th className="py-2 px-3">{tr("Estado", "Status", "Status")}</th>
                    <th className="py-2 px-3">{tr("Trace ID / Error", "Trace ID / Erro", "Trace ID / Error")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {logs.map((log: any) => (
                    <tr key={log.id} className="hover:bg-muted/20">
                      <td className="py-2 px-3 text-muted-foreground whitespace-nowrap">
                        {new Date(log.created_at).toLocaleTimeString(localeCode, { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                        <span className="text-[10px] block opacity-70">
                          {new Date(log.created_at).toLocaleDateString(localeCode)}
                        </span>
                      </td>
                      <td className="py-2 px-3 font-semibold text-foreground">
                        {log.event_name}
                      </td>
                      <td className="py-2 px-3 text-muted-foreground">
                        {log.action_source === "business_messaging" ? "WhatsApp (WABA)" : "Website / Pixel"}
                      </td>
                      <td className="py-2 px-3">
                        {log.status === "sent" ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 px-2 py-0.5 text-[10px] font-medium">
                            <CheckCircle2 className="size-2.5" /> {tr("Enviado", "Enviado", "Sent")}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/10 text-rose-600 dark:text-rose-400 px-2 py-0.5 text-[10px] font-medium">
                            <AlertCircle className="size-2.5" /> {tr("Error", "Falha", "Failed")}
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-3 font-mono text-[10px] text-muted-foreground max-w-[200px] truncate" title={log.fbtrace_id || log.error_message || ""}>
                        {log.fbtrace_id || log.error_message || "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
