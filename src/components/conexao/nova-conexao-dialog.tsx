import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useLanguage } from "@/lib/i18n/context";
import {
  CheckCircle2,
  Loader2,
  QrCode,
  Sparkles,
  ArrowLeft,
  ExternalLink,
  Smartphone,
  Cloud,
  AlertCircle,
  HelpCircle,
} from "lucide-react";
import { openDapiOfficialPopup } from "@/lib/dapi-connect";
import { betaConfig } from "@/config/beta";
import { MetaWhatsAppCoexistencePanel } from "./meta-whatsapp-coexistence-dialog";

type ProviderKey = "dapi" | "oficial_meta" | "meta_coexistence";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreateDapi?: (displayName: string) => Promise<void>;
  onCreateDapiOfficial?: (params: {
    displayName: string;
    sessionId?: string;
    connectionId?: string;
    wabaId?: string;
    phoneNumberId?: string;
    accessToken?: string;
    phoneNumber?: string;
    coexistence?: boolean;
  }) => Promise<void>;
  onConnectedMetaCoexistence?: () => Promise<void> | void;
  creating: boolean;
  initialProvider?: ProviderKey | null;
  webBridgeEnabled?: boolean;
  companyId?: string | null;
  userId?: string | null;
};

type ProviderCard = {
  key: ProviderKey;
  name: string;
  price: string;
  desc: string;
  bullets: string[];
  icon: React.ReactNode;
  badge?: { label: string; className: string };
};

export function NovaConexaoDialog({
  open,
  onOpenChange,
  onCreateDapi,
  onCreateDapiOfficial,
  onConnectedMetaCoexistence,
  creating,
  initialProvider = null,
  webBridgeEnabled = false,
  companyId = null,
  userId = null,
}: Props) {
  const { t, tr } = useLanguage();
  const [selected, setSelected] = useState<ProviderKey | null>(null);
  const [officialMode, setOfficialMode] = useState<"popup" | "manual">("popup");
  const [signupMode, setSignupMode] = useState<"coexistence" | "standard">("coexistence");
  const [popupLoading, setPopupLoading] = useState(false);
  const [popupError, setPopupError] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [accountId, setAccountId] = useState("");
  const [phoneNumberId, setPhoneNumberId] = useState("");

  const showWebBridge = betaConfig.unofficialWhatsAppEnabled || webBridgeEnabled;

  const ALL_PROVIDERS: ProviderCard[] = [
    ...(showWebBridge
      ? [
          {
            key: "dapi" as ProviderKey,
            name: t("connection.dapi_provider_name", undefined, tr("Web Bridge (Conexión Directa)", "Web Bridge (Conexão Direta)", "Web Bridge (Direct Link)")),
            price: t("connection.dapi_provider_price", undefined, tr("Inmediato", "Instantâneo", "Instant")),
            desc: t("connection.dapi_provider_desc", undefined, tr("Vincula tu dispositivo en segundos escaneando el código o ingresando el código de 8 dígitos.", "Vincule seu dispositivo em segundos escaneando o código ou digitando o código de 8 dígitos.", "Link your device in seconds by scanning the code or entering an 8-digit pairing code.")),
            bullets: [
              t("connection.dapi_bullet_1", undefined, tr("Configuración rápida en pocos pasos", "Configuração rápida em poucos passos", "Fast setup in just a few steps")),
              t("connection.dapi_bullet_2", undefined, tr("Vinculación por código QR o código de 8 dígitos", "Pareamento por código QR ou código de 8 dígitos", "Pairing via QR code or 8-digit code")),
              t("connection.dapi_bullet_3", undefined, tr("Envío de mensajes, audios PTT y multimedia", "Envio de mensagens, áudios PTT e mídias", "Send messages, PTT audio notes and media")),
              t("connection.dapi_bullet_4", undefined, tr("Reconexión automática con proxy dedicado", "Reconexão automática com proxy dedicado", "Automatic reconnection with dedicated proxy")),
            ],
            icon: <QrCode className="size-6" />,
            badge: { label: t("connection.dapi_badge", undefined, "Web Bridge"), className: "bg-emerald-500/15 text-emerald-700 border-emerald-500/30" },
          },
        ]
      : []),
    {
      key: "meta_coexistence",
      name: t("connection.meta_coex_provider_name", undefined, tr("WhatsApp Oficial (Meta Coexistencia)", "WhatsApp Oficial (Meta Coexistência)", "Official WhatsApp (Meta Coexistence)")),
      price: t("connection.meta_coex_provider_price", undefined, tr("Directo Meta", "Direto Meta", "Direct Meta")),
      desc: t("connection.meta_coex_provider_desc", undefined, tr("Embedded Signup directo en la App oficial de Meta. Mantiene activo WhatsApp Business en tu celular junto con la API.", "Embedded Signup direto na App oficial da Meta. Mantém o WhatsApp Business no celular ativo junto com a API.", "Direct Embedded Signup with Meta's official App. Keeps WhatsApp Business active on your phone alongside Cloud API.")),
      bullets: [
        t("connection.meta_coex_bullet_1", undefined, tr("Sin intermediarios (conexión directa Meta Cloud API)", "Sem intermediários (conexão direta Meta Cloud API)", "No middlemen (direct Meta Cloud API connection)")),
        t("connection.meta_coex_bullet_2", undefined, tr("Coexistencia real: celular y CRM sincronizados", "Coexistência real: celular + CRM sincronizados", "True Coexistence: phone and CRM synced")),
        t("connection.meta_coex_bullet_3", undefined, tr("Historial de hasta 6 meses y plantillas HSM", "Histórico de até 6 meses e templates HSM", "Up to 6 months history sync & HSM templates")),
        t("connection.meta_coex_bullet_4", undefined, tr("Webhooks HMAC-SHA256 dedicados", "Webhooks HMAC-SHA256 dedicados", "Dedicated HMAC-SHA256 webhooks")),
      ],
      icon: <Cloud className="size-6" />,
      badge: { label: t("connection.meta_coex_badge", undefined, tr("Directo Meta", "Direto Meta", "Direct Meta")), className: "bg-indigo-500/15 text-indigo-700 border-indigo-500/30" },
    },
    {
      key: "oficial_meta",
      name: t("connection.official_provider_name", undefined, tr("WhatsApp API Oficial Meta (Cloud API)", "WhatsApp API Oficial Meta (Cloud API)", "WhatsApp Official Meta API (Cloud API)")),
      price: t("connection.official_provider_price", undefined, tr("Oficial Meta", "Oficial Meta", "Official Meta")),
      desc: t("connection.official_provider_desc", undefined, tr("WhatsApp Business Cloud API oficial. Conexión corporativa directa con Meta, con soporte a Coexistencia y verificación.", "WhatsApp Business Cloud API oficial. Conexão corporativa direta com a Meta, com suporte a Coexistência e selo de verificação.", "Official WhatsApp Business Cloud API. Direct Meta connection with Coexistence support and verified badge.")),
      bullets: [
        t("connection.official_bullet_1", undefined, tr("Soporte de Coexistencia (celular + API oficial juntos)", "Suporte a Coexistência (celular + API oficial juntos)", "Coexistence support (phone + official API together)")),
        t("connection.official_bullet_2", undefined, tr("Embedded Signup oficial en 1 clic", "Embedded Signup oficial em 1 clique", "1-click official Embedded Signup")),
        t("connection.official_bullet_3", undefined, tr("Sin riesgo de bloqueo o suspensión de número", "Sem risco de bloqueio ou banimento de número", "Zero risk of ban or blocked number")),
        t("connection.official_bullet_4", undefined, tr("Compatible con envíos masivos y plantillas HSM", "Compatível com envio em massa e templates HSM", "Compatible with bulk messaging and HSM templates")),
      ],
      icon: <Sparkles className="size-6" />,
      badge: { label: t("connection.official_badge", undefined, tr("API Oficial Meta", "API Oficial Meta", "Official Meta API")), className: "bg-blue-500/15 text-blue-700 border-blue-500/30" },
    },
  ];
  const PROVIDERS = ALL_PROVIDERS;

  useEffect(() => {
    if (!open) return;
    if (initialProvider) {
      setSelected(initialProvider === "dapi" && !showWebBridge ? "meta_coexistence" : initialProvider);
    }
  }, [open, initialProvider, showWebBridge]);

  function close() {
    if (creating || popupLoading) return;
    setSelected(null);
    setOfficialMode("popup");
    setSignupMode("coexistence");
    setPopupError(null);
    setPopupLoading(false);
    setName("");
    setApiKey("");
    setAccountId("");
    setPhoneNumberId("");
    onOpenChange(false);
  }

  async function handleConnectWithMeta() {
    if (!onCreateDapiOfficial) return;
    setPopupLoading(true);
    setPopupError(null);

    try {
      const result = await openDapiOfficialPopup({
        mode: signupMode,
        metadata: {
          displayName: name.trim() || undefined,
          ...(companyId ? { companyId } : {}),
          ...(userId ? { userId } : {}),
        },
      });

      const effectiveName =
        name.trim() ||
        (result.phoneNumber
          ? `WhatsApp Oficial (${result.phoneNumber})`
          : signupMode === "coexistence"
          ? tr("WhatsApp Oficial (Coexistencia)", "WhatsApp Oficial (Coexistência)", "WhatsApp Official (Coexistence)")
          : tr("WhatsApp Oficial Meta", "WhatsApp Oficial Meta", "Meta Official WhatsApp"));

      await onCreateDapiOfficial({
        displayName: effectiveName,
        sessionId: result.connectionId,
        connectionId: result.connectionId,
        phoneNumber: result.phoneNumber || undefined,
        accessToken: result.accessToken,
        wabaId: result.wabaId,
        phoneNumberId: result.phoneNumberId,
        coexistence: signupMode === "coexistence",
      });

      close();
    } catch (err: any) {
      setPopupError(err?.message || tr("No se pudo completar la autenticación con Meta.", "Não foi possível concluir a autenticação com a Meta.", "Could not complete Meta authentication."));
    } finally {
      setPopupLoading(false);
    }
  }

  const provider = selected ? PROVIDERS.find((p) => p.key === selected) : null;
  const nameOk = name.trim().length >= 2;
  const officialManualOk =
    name.trim().length >= 2 &&
    accountId.trim().length >= 3 &&
    phoneNumberId.trim().length >= 3 &&
    apiKey.trim().length >= 10;

  return (
    <Dialog open={open} onOpenChange={(v) => (v ? onOpenChange(true) : close())}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t("connection.dialog_title", undefined, tr("Nueva Conexión de WhatsApp", "Nova Conexão WhatsApp", "New WhatsApp Connection"))}</DialogTitle>
          <DialogDescription>
            {t("connection.dialog_desc", undefined, tr("Conecta tu cuenta de WhatsApp Business mediante la API Oficial de Meta (Cloud API y Coexistencia).", "Conecte sua conta do WhatsApp Business pela API Oficial da Meta (Cloud API e Coexistência).", "Connect your WhatsApp Business account through Meta's Official Cloud API and Coexistence."))}
          </DialogDescription>
        </DialogHeader>

        <div className={`grid grid-cols-1 ${showWebBridge ? "sm:grid-cols-3" : "sm:grid-cols-2"} gap-1 rounded-lg bg-muted p-1`}>
          {showWebBridge && (
            <button
              type="button"
              aria-pressed={selected === "dapi"}
              onClick={() => {
                setSelected("dapi");
                setPopupError(null);
              }}
              className={`flex items-center justify-center gap-1.5 rounded-md px-3 py-2 text-xs font-medium transition-colors ${
                selected === "dapi"
                  ? "bg-background shadow-xs text-foreground font-semibold"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <QrCode className="size-3.5" /> {t("connection.tab_qr", undefined, "Web Bridge")}
            </button>
          )}
          <button
            type="button"
            aria-pressed={selected === "meta_coexistence"}
            onClick={() => {
              setSelected("meta_coexistence");
              setPopupError(null);
            }}
            className={`flex items-center justify-center gap-1.5 rounded-md px-3 py-2 text-xs font-medium transition-colors ${
              selected === "meta_coexistence"
                ? "bg-background shadow-xs text-foreground font-semibold"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Cloud className="size-3.5" /> {t("connection.tab_meta_coex", undefined, tr("Meta Coexistencia", "Meta Coexistência", "Meta Coexistence"))}
          </button>
          <button
            type="button"
            aria-pressed={selected === "oficial_meta"}
            onClick={() => {
              setSelected("oficial_meta");
              setPopupError(null);
            }}
            className={`flex items-center justify-center gap-1.5 rounded-md px-3 py-2 text-xs font-medium transition-colors ${
              selected === "oficial_meta"
                ? "bg-background shadow-xs text-foreground font-semibold"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Sparkles className="size-3.5" /> {t("connection.tab_official", undefined, tr("Cloud API Oficial", "Cloud API Oficial", "Official Cloud API"))}
          </button>
        </div>

        {!selected && (
          <div className={`grid gap-3 ${showWebBridge ? "md:grid-cols-3" : "md:grid-cols-2"}`}>
            {PROVIDERS.map((p) => (
              <button
                key={p.key}
                type="button"
                onClick={() => setSelected(p.key)}
                className="text-left rounded-xl border p-4 transition-all hover:border-primary hover:shadow-sm cursor-pointer"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="size-11 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
                    {p.icon}
                  </div>
                  {p.badge && (
                    <Badge variant="outline" className={`text-[10px] ${p.badge.className}`}>
                      {p.badge.label}
                    </Badge>
                  )}
                </div>
                <div className="mt-3 font-semibold">{p.name}</div>
                <div className="mt-1">
                  <span className="text-xl font-bold">{p.price}</span>
                </div>
                <p className="text-xs text-muted-foreground mt-2">{p.desc}</p>
                <ul className="mt-3 space-y-1">
                  {p.bullets.map((b) => (
                    <li key={b} className="text-xs flex items-center gap-1.5 text-muted-foreground">
                      <CheckCircle2 className="size-3 text-emerald-500 shrink-0" /> {b}
                    </li>
                  ))}
                </ul>
              </button>
            ))}
          </div>
        )}

        {provider && provider.key === "dapi" && (
          <div className="space-y-4">
            <Card className="p-4 bg-muted/30">
              <div className="flex items-center gap-3">
                <div className="size-10 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
                  {provider.icon}
                </div>
                <div>
                  <div className="font-semibold">{provider.name}</div>
                  <div className="text-xs text-muted-foreground">
                    {tr("Al guardar, creamos la sesión y generamos el código de vinculación para conectar tu dispositivo.", "Ao salvar, criamos a sessão e geramos o código de pareamento para vincular seu dispositivo.", "When you save, we create the session and generate the pairing code to link your device.")}
                  </div>
                </div>
              </div>
            </Card>

            <div className="space-y-2">
              <Label htmlFor="conn-name">{t("connection.conn_name_label", undefined, tr("Nombre de la conexión", "Nome da conexão", "Connection name"))}</Label>
              <Input
                id="conn-name"
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={tr("Ej.: Atención, Ventas, Soporte…", "Ex.: Atendimento, Comercial, Suporte…", "E.g. Support, Sales, Helpdesk…")}
                maxLength={60}
                disabled={creating}
              />
              <p className="text-xs text-muted-foreground">
                {tr("Este es el nombre que aparecerá en la lista de conexiones para identificar cada número.", "Este é o nome que aparecerá na lista de conexões para você identificar cada número.", "This name appears in your connections list so you can identify each number.")}
              </p>
            </div>

            <div className="flex justify-between gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={() => setSelected(null)} disabled={creating}>
                <ArrowLeft className="size-4 mr-1" /> {t("connection.back", undefined, tr("Volver", "Voltar", "Back"))}
              </Button>
              <Button
                type="button"
                onClick={async () => {
                  if (onCreateDapi) {
                    await onCreateDapi(name.trim());
                  }
                  setSelected(null);
                  setName("");
                }}
                disabled={creating || !nameOk}
              >
                {creating ? (
                  <>
                    <Loader2 className="size-4 mr-1.5 animate-spin" /> {t("common.loading", undefined, "Criando…")}
                  </>
                ) : (
                  t("connection.create_connection", undefined, "Salvar e gerar QR")
                )}
              </Button>
            </div>
          </div>
        )}

        {provider && provider.key === "oficial_meta" && (
          <div className="space-y-4">
            <Card className="p-4 bg-muted/30">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-3">
                  <div className="size-10 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
                    {provider.icon}
                  </div>
                  <div>
                    <div className="font-semibold">{t("connection.official_provider_name", undefined, "WhatsApp API Oficial Meta (Cloud API)")}</div>
                    <div className="text-xs text-muted-foreground">
                      {t("connection.dialog_desc", undefined, "Conecte via Popup Oficial da Meta ou informe as credenciais WABA manualmente.")}
                    </div>
                  </div>
                </div>
                <div className="flex gap-1 rounded-lg bg-muted p-1">
                  <button
                    type="button"
                    aria-pressed={officialMode === "popup"}
                    onClick={() => {
                      setOfficialMode("popup");
                      setPopupError(null);
                    }}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                      officialMode === "popup" ? "bg-background shadow-sm" : "text-muted-foreground"
                    }`}
                  >
                    {t("connection.subtab_quick", undefined, tr("Conexión rápida (Popup)", "Conexão Rápida (Popup)", "Quick Connect (Popup)"))}
                  </button>
                  <button
                    type="button"
                    aria-pressed={officialMode === "manual"}
                    onClick={() => {
                      setOfficialMode("manual");
                      setPopupError(null);
                    }}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                      officialMode === "manual" ? "bg-background shadow-sm" : "text-muted-foreground"
                    }`}
                  >
                    {t("connection.subtab_waba", undefined, tr("Credenciales WABA", "Credenciais WABA", "WABA Credentials"))}
                  </button>
                </div>
              </div>
            </Card>

            <div className="space-y-1.5">
              <Label htmlFor="off-name">{t("connection.conn_name_label", undefined, tr("Nombre de la conexión", "Nome da conexão", "Connection name"))}</Label>
              <Input
                id="off-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={tr("Ej.: WhatsApp Oficial Ventas", "Ex.: WhatsApp Oficial Comercial", "E.g. Official Sales WhatsApp")}
                disabled={creating || popupLoading}
              />
            </div>

            {officialMode === "popup" ? (
              <div className="space-y-3">
                <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  {tr("Elige el modo de conexión oficial", "Escolha o modo de conexão oficial", "Choose official connection mode")}
                </div>

                <div className="grid gap-2.5 sm:grid-cols-2">
                  <button
                    type="button"
                    aria-pressed={signupMode === "coexistence"}
                    disabled={popupLoading}
                    onClick={() => !popupLoading && setSignupMode("coexistence")}
                    className={`text-left rounded-xl border p-3.5 cursor-pointer transition-all ${
                      signupMode === "coexistence"
                        ? "border-primary bg-primary/5 ring-1 ring-primary"
                        : "border-border hover:border-muted-foreground/40 bg-card"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-semibold flex items-center gap-1.5 text-foreground">
                        <Smartphone className="size-4 text-emerald-600 shrink-0" /> {tr("Coexistencia", "Coexistência", "Coexistence")}
                      </span>
                      <Badge
                        variant="outline"
                        className="text-[10px] bg-emerald-500/10 text-emerald-700 border-emerald-500/30"
                      >
                        {tr("Recomendado", "Recomendado", "Recommended")}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground mt-2 leading-relaxed">
                      <b>{tr("Mantiene WhatsApp Business activo en tu teléfono", "Mantém o WhatsApp Business ativo no seu celular", "Keeps WhatsApp Business active on your phone")}</b>{" "}
                      {tr("y se conecta a la API Oficial al mismo tiempo. Escaneas un QR durante el popup de Meta y se conserva tu historial.", "e conecta à API Oficial ao mesmo tempo. Você escaneia um QR Code no celular durante o popup da Meta e todo o histórico é mantido.", "while connecting to the Official API at the same time. Scan a QR code during Meta's popup to keep your chat history.")}
                    </p>
                  </button>

                  <button
                    type="button"
                    aria-pressed={signupMode === "standard"}
                    disabled={popupLoading}
                    onClick={() => !popupLoading && setSignupMode("standard")}
                    className={`text-left rounded-xl border p-3.5 cursor-pointer transition-all ${
                      signupMode === "standard"
                        ? "border-primary bg-primary/5 ring-1 ring-primary"
                        : "border-border hover:border-muted-foreground/40 bg-card"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-semibold flex items-center gap-1.5 text-foreground">
                        <Cloud className="size-4 text-blue-600 shrink-0" /> Embedded Signup
                      </span>
                      <Badge variant="outline" className="text-[10px] bg-blue-500/10 text-blue-700 border-blue-500/30">
                        {tr("100% Nube", "100% Nuvem", "100% Cloud")}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground mt-2 leading-relaxed">
                      {tr("Conecta o registra un número corporativo directo en la Cloud API de Meta (sin aplicación activa en el teléfono físico).", "Conecta ou registra um número corporativo direto na Cloud API da Meta (sem aplicativo ativo no celular físico).", "Connects or registers a business number directly on Meta's Cloud API (no active app on a physical phone).")}
                    </p>
                  </button>
                </div>

                {popupError && (
                  <div className="rounded-lg bg-destructive/10 border border-destructive/20 p-3 text-xs text-destructive flex items-center gap-2">
                    <AlertCircle className="size-4 shrink-0" />
                    <span>{popupError}</span>
                  </div>
                )}

                <Card className="p-3 bg-muted/40 border-dashed text-xs text-muted-foreground space-y-1.5">
                  <div className="font-medium text-foreground flex items-center gap-1.5">
                    <HelpCircle className="size-3.5 text-primary" /> {t("connection.embedded_title", undefined, tr("Embedded Signup · Meta Cloud API", "Embedded Signup · Meta Cloud API", "Embedded Signup · Meta Cloud API"))}
                  </div>
                  <p className="text-[11px] leading-relaxed">
                    {t("connection.embedded_desc", undefined, tr("Al hacer clic en Conectar con Meta, se abrirá la ventana oficial de Meta para autenticar tu cuenta de Facebook Business y seleccionar el número. Al finalizar, la conexión se registrará automáticamente.", "Ao clicar em Conectar com a Meta, abrirá a janela oficial da Meta para autenticar sua conta do Facebook Business e selecionar o número. Ao concluir, a conexão será registrada automaticamente.", "Clicking Connect with Meta opens Meta's official popup to authenticate your Facebook Business and select your number. Once completed, the connection is registered automatically."))}
                  </p>
                </Card>
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="off-waba">WABA ID (WhatsApp Business Account ID)</Label>
                  <Input
                    id="off-waba"
                    value={accountId}
                    onChange={(e) => setAccountId(e.target.value)}
                    placeholder={tr("Ej.: 109283746512345", "Ex.: 109283746512345", "E.g. 109283746512345")}
                    disabled={creating}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="off-phone-id">Phone Number ID</Label>
                  <Input
                    id="off-phone-id"
                    value={phoneNumberId}
                    onChange={(e) => setPhoneNumberId(e.target.value)}
                    placeholder={tr("Ej.: 102938475610293", "Ex.: 102938475610293", "E.g. 102938475610293")}
                    disabled={creating}
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="off-token">{tr("Token de acceso permanente (Meta Graph API)", "Access Token Permanente (Meta Graph API)", "Permanent Access Token (Meta Graph API)")}</Label>
                  <Input
                    id="off-token"
                    type="password"
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder="EAAG..."
                    disabled={creating}
                  />
                </div>
              </div>
            )}

            <div className="flex justify-between gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setSelected(null)}
                disabled={creating || popupLoading}
              >
                <ArrowLeft className="size-4 mr-1" /> {t("connection.back", undefined, tr("Volver", "Voltar", "Back"))}
              </Button>
              {officialMode === "popup" ? (
                <Button
                  type="button"
                  onClick={handleConnectWithMeta}
                  disabled={creating || popupLoading}
                  className="gap-1.5 bg-blue-600 hover:bg-blue-700 text-white"
                >
                  {popupLoading ? (
                    <>
                      <Loader2 className="size-4 animate-spin" /> {tr("Conectando con Meta…", "Conectando com a Meta…", "Connecting with Meta…")}
                    </>
                  ) : (
                    <>
                      {t("connection.connect_meta_popup", undefined, tr("Conectar con Meta (Popup)", "Conectar com a Meta (Popup)", "Connect with Meta (Popup)"))} <ExternalLink className="size-4 ml-1" />
                    </>
                  )}
                </Button>
              ) : (
                <Button
                  type="button"
                  onClick={async () => {
                    if (onCreateDapiOfficial) {
                      await onCreateDapiOfficial({
                        displayName: name.trim() || tr("WhatsApp Oficial Meta", "WhatsApp Oficial Meta", "Meta Official WhatsApp"),
                        wabaId: accountId.trim(),
                        phoneNumberId: phoneNumberId.trim(),
                        accessToken: apiKey.trim(),
                      });
                      close();
                    }
                  }}
                  disabled={creating || !officialManualOk}
                >
                  {creating ? (
                    <>
                      <Loader2 className="size-4 mr-1.5 animate-spin" /> {tr("Conectando…", "Conectando…", "Connecting…")}
                    </>
                  ) : (
                    <>
                      {t("connection.create_connection", undefined, tr("Guardar credenciales oficiales", "Salvar Credenciais Oficiais", "Save official credentials"))} <ExternalLink className="size-4 ml-1.5" />
                    </>
                  )}
                </Button>
              )}
            </div>
          </div>
        )}

        {provider && provider.key === "meta_coexistence" && (
          <MetaWhatsAppCoexistencePanel
            displayName={name}
            onDisplayNameChange={setName}
            onBack={() => setSelected(null)}
            onSuccess={async () => {
              await onConnectedMetaCoexistence?.();
              close();
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
