import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AlertCircle, CheckCircle2, ExternalLink, Loader2, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { useLanguage } from "@/lib/i18n/context";
import {
  completeMetaWhatsAppCoexistenceFn,
  getMetaWhatsAppPublicConfigFn,
} from "@/lib/meta-whatsapp.functions";

declare global {
  interface Window {
    FB?: any;
    fbAsyncInit?: () => void;
  }
}

type PublicConfig = {
  configured: boolean;
  appId: string;
  configId: string;
  graphVersion: string;
  embeddedSignupVersion: "v4" | "v5";
};

type Props = {
  displayName: string;
  onDisplayNameChange: (v: string) => void;
  onSuccess: () => Promise<void> | void;
  onBack?: () => void;
};

type CoexCopy = {
  title: string;
  subtitle: string;
  lineNameLabel: string;
  lineNamePlaceholder: string;
  defaultDisplayName: string;
  checklistTitle: string;
  checklist: [string, string, string, string];
  checkingConfig: string;
  notConfigured: string;
  back: string;
  connecting: string;
  connectBtn: string;
  sdkLoadError: string;
  cfgLoadError: string;
  metaOnboardingError: string;
  loadingSdk: string;
  waitingPopup: string;
  waitingMetaIds: string;
  oauthCancelled: string;
  missingIds: string;
  linkingAccount: string;
  completeError: string;
  openPopupError: string;
};

const COEX_COPY: Record<"es" | "pt" | "en", CoexCopy> = {
  es: {
    title: "WhatsApp Oficial (Meta Coexistencia)",
    subtitle: "Conexión directa con Meta Cloud API manteniendo la app de WhatsApp Business activa en tu teléfono.",
    lineNameLabel: "Nombre de la línea (interno)",
    lineNamePlaceholder: "Ej: Ventas Principal (Meta Oficial)",
    defaultDisplayName: "WhatsApp Oficial (Meta)",
    checklistTitle: "Checklist antes de conectar:",
    checklist: [
      "WhatsApp Business instalado y actualizado (versión ≥ 2.24.17) con Wi-Fi estable.",
      "Acepta compartir el historial para importar hasta 6 meses de conversaciones.",
      "Mantén la app abierta ~5 minutos después de escanear el código en tu teléfono.",
      "Los dispositivos vinculados (Web/Desktop) se desconectarán una única vez por seguridad de Meta.",
    ],
    checkingConfig: "Verificando configuración oficial de Meta…",
    notConfigured:
      "La integración oficial de WhatsApp Cloud API aún no está habilitada en la plataforma. Contacta al administrador.",
    back: "Volver",
    connecting: "Conectando…",
    connectBtn: "Conectar vía Meta Oficial",
    sdkLoadError: "No se pudo cargar el SDK oficial de Meta.",
    cfgLoadError: "Error al cargar la configuración de Meta.",
    metaOnboardingError: "El onboarding de Meta devolvió un error.",
    loadingSdk: "Cargando SDK oficial de Meta…",
    waitingPopup: "Esperando confirmación en la ventana de Meta…",
    waitingMetaIds: "Confirmando datos de tu cuenta con Meta…",
    oauthCancelled: "Autenticación cancelada o Meta no devolvió el código de autorización.",
    missingIds:
      "Meta no devolvió el WABA ID / Phone Number ID. Completa todos los pasos dentro de la ventana emergente.",
    linkingAccount: "Vinculando cuenta y solicitando sincronización de historial…",
    completeError: "No se pudo finalizar el vínculo con Meta Cloud API.",
    openPopupError: "No se pudo abrir la ventana oficial de Meta.",
  },
  pt: {
    title: "WhatsApp Oficial (Meta Coexistência)",
    subtitle: "Conexão direta com a Meta Cloud API mantendo o app WhatsApp Business ativo no celular.",
    lineNameLabel: "Nome da linha (interno)",
    lineNamePlaceholder: "Ex: Comercial Principal (Meta Oficial)",
    defaultDisplayName: "WhatsApp Oficial (Meta)",
    checklistTitle: "Checklist antes de conectar:",
    checklist: [
      "WhatsApp Business instalado e atualizado (versão ≥ 2.24.17) em Wi-Fi estável.",
      "Aceite o compartilhamento de histórico para importar até 6 meses de conversas.",
      "Mantenha o app aberto por ~5 minutos após concluir o QR/código no celular.",
      "Dispositivos vinculados (Web/Desktop) serão desconectados uma única vez pela Meta.",
    ],
    checkingConfig: "Verificando configuração oficial da Meta…",
    notConfigured:
      "A integração oficial da WhatsApp Cloud API ainda não está habilitada na plataforma. Contate o administrador.",
    back: "Voltar",
    connecting: "Conectando…",
    connectBtn: "Conectar via Meta Oficial",
    sdkLoadError: "Não foi possível carregar o SDK oficial da Meta.",
    cfgLoadError: "Erro ao carregar configuração da Meta.",
    metaOnboardingError: "O onboarding da Meta retornou um erro.",
    loadingSdk: "Carregando SDK oficial da Meta…",
    waitingPopup: "Aguardando conclusão no popup da Meta…",
    waitingMetaIds: "Confirmando dados da conta com a Meta…",
    oauthCancelled: "Autenticação cancelada ou código OAuth não retornado pela Meta.",
    missingIds:
      "A Meta não retornou WABA ID / Phone Number ID. Conclua todo o fluxo dentro do popup.",
    linkingAccount: "Vinculando conta e solicitando sincronização de histórico…",
    completeError: "Falha ao finalizar vínculo com a Meta Cloud API.",
    openPopupError: "Falha ao abrir o popup oficial da Meta.",
  },
  en: {
    title: "Official WhatsApp (Meta Coexistence)",
    subtitle: "Direct connection with Meta Cloud API while keeping the WhatsApp Business app active on your phone.",
    lineNameLabel: "Line name (internal)",
    lineNamePlaceholder: "e.g. Main Sales (Meta Official)",
    defaultDisplayName: "Official WhatsApp (Meta)",
    checklistTitle: "Checklist before connecting:",
    checklist: [
      "WhatsApp Business installed and updated (version ≥ 2.24.17) on stable Wi-Fi.",
      "Accept chat history sharing to import up to 6 months of conversations.",
      "Keep the app open for ~5 minutes after scanning the QR/code on your phone.",
      "Linked devices (Web/Desktop) will be logged out once by Meta during onboarding.",
    ],
    checkingConfig: "Checking official Meta configuration…",
    notConfigured:
      "Official WhatsApp Cloud API integration is not enabled on this platform yet. Please contact the administrator.",
    back: "Back",
    connecting: "Connecting…",
    connectBtn: "Connect via Meta Official",
    sdkLoadError: "Could not load the official Meta SDK.",
    cfgLoadError: "Failed to load Meta configuration.",
    metaOnboardingError: "Meta onboarding returned an error.",
    loadingSdk: "Loading official Meta SDK…",
    waitingPopup: "Waiting for completion in the Meta popup…",
    waitingMetaIds: "Confirming account details with Meta…",
    oauthCancelled: "Authentication canceled or no OAuth code returned by Meta.",
    missingIds:
      "Meta did not return WABA ID / Phone Number ID. Please complete every step inside the popup.",
    linkingAccount: "Linking account and requesting history synchronization…",
    completeError: "Failed to finish linking with Meta Cloud API.",
    openPopupError: "Failed to open the official Meta popup.",
  },
};

let sdkLoadPromise: Promise<void> | null = null;

function loadFacebookSdk(appId: string, version: string, loadErrorMsg: string): Promise<void> {
  if (window.FB) {
    try {
      window.FB.init({ appId, autoLogAppEvents: true, xfbml: true, version });
      return Promise.resolve();
    } catch (e) {
      return Promise.reject(e);
    }
  }
  if (sdkLoadPromise) {
    return sdkLoadPromise.then(() => {
      if (window.FB) {
        window.FB.init({ appId, autoLogAppEvents: true, xfbml: true, version });
      }
    });
  }

  sdkLoadPromise = new Promise<void>((resolve, reject) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      sdkLoadPromise = null;
      reject(new Error(loadErrorMsg));
    }, 15_000);

    const finishOk = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve();
    };
    const finishErr = (err: unknown) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      sdkLoadPromise = null;
      reject(err instanceof Error ? err : new Error(loadErrorMsg));
    };

    const existing = document.getElementById("facebook-jssdk");
    if (existing) {
      existing.remove();
    }

    window.fbAsyncInit = () => {
      try {
        window.FB.init({ appId, autoLogAppEvents: true, xfbml: true, version });
        finishOk();
      } catch (e) {
        finishErr(e);
      }
    };

    const js = document.createElement("script");
    js.id = "facebook-jssdk";
    js.src = "https://connect.facebook.net/en_US/sdk.js";
    js.async = true;
    js.defer = true;
    js.crossOrigin = "anonymous";
    js.onerror = () => finishErr(new Error(loadErrorMsg));
    document.body.appendChild(js);
  });

  return sdkLoadPromise;
}

export function MetaWhatsAppCoexistencePanel({
  displayName,
  onDisplayNameChange,
  onSuccess,
  onBack,
}: Props) {
  const { language, tr } = useLanguage();
  const copy = COEX_COPY[language === "en" || language === "pt" ? language : "es"];

  const getConfig = useServerFn(getMetaWhatsAppPublicConfigFn);
  const completeFn = useServerFn(completeMetaWhatsAppCoexistenceFn);

  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [loadingCfg, setLoadingCfg] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const signupDataRef = useRef<{ wabaId?: string; phoneNumberId?: string }>({});
  const signupWaiterRef = useRef<(() => void) | null>(null);
  const signupTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (signupTimerRef.current !== null) {
        window.clearTimeout(signupTimerRef.current);
        signupTimerRef.current = null;
      }
      signupWaiterRef.current = null;
    };
  }, []);

  useEffect(() => {
    let alive = true;
    void getConfig()
      .then((res) => {
        if (alive) setConfig(res as PublicConfig);
      })
      .catch((err: any) => {
        if (alive) setError(err?.message || copy.cfgLoadError);
      })
      .finally(() => {
        if (alive) setLoadingCfg(false);
      });
    return () => {
      alive = false;
    };
  }, [getConfig, copy.cfgLoadError]);

  useEffect(() => {
    function handleMessage(event: MessageEvent) {
      if (
        event.origin !== "https://www.facebook.com" &&
        event.origin !== "https://web.facebook.com"
      ) {
        return;
      }
      try {
        const parsed = typeof event.data === "string" ? JSON.parse(event.data) : event.data;
        if (parsed?.type !== "WA_EMBEDDED_SIGNUP") return;
        if (
          parsed?.event === "FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING" ||
          parsed?.event === "FINISH"
        ) {
          const rawMessagingAccounts = Array.isArray(parsed?.data?.messaging_account_ids)
            ? parsed.data.messaging_account_ids
            : [];
          const wabaId = String(
            parsed?.data?.waba_id || rawMessagingAccounts[0] || "",
          ).trim();
          const phoneNumberId = String(parsed?.data?.phone_number_id || "").trim();
          if (wabaId) signupDataRef.current.wabaId = wabaId;
          if (phoneNumberId) signupDataRef.current.phoneNumberId = phoneNumberId;
          if (signupDataRef.current.wabaId && signupWaiterRef.current) {
            const resolveWaiter = signupWaiterRef.current;
            signupWaiterRef.current = null;
            resolveWaiter();
          }
        } else if (parsed?.event === "ERROR") {
          setError(parsed?.data?.error_message || copy.metaOnboardingError);
        }
      } catch {
        // Ignora mensajes no JSON
      }
    }
    window.addEventListener("message", handleMessage);
    return () => {
      window.removeEventListener("message", handleMessage);
      signupWaiterRef.current = null;
    };
  }, [copy.metaOnboardingError]);

  function waitForSignupData(timeoutMs = 5000): Promise<void> {
    if (signupDataRef.current.wabaId && signupDataRef.current.phoneNumberId) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      if (signupTimerRef.current !== null) {
        window.clearTimeout(signupTimerRef.current);
      }
      const timer = window.setTimeout(() => {
        signupTimerRef.current = null;
        signupWaiterRef.current = null;
        resolve();
      }, timeoutMs);
      signupTimerRef.current = timer;
      signupWaiterRef.current = () => {
        if (signupTimerRef.current !== null) {
          window.clearTimeout(signupTimerRef.current);
          signupTimerRef.current = null;
        }
        resolve();
      };
    });
  }

  async function startEmbeddedSignup() {
    if (!config?.configured) return;
    setBusy(true);
    setError(null);
    setStatusMsg(copy.loadingSdk);
    signupDataRef.current = {};
    signupWaiterRef.current = null;

    try {
      await loadFacebookSdk(config.appId, config.graphVersion || "v25.0", copy.sdkLoadError);
      if (!mountedRef.current) return;
      setStatusMsg(copy.waitingPopup);

      const extras =
        config.embeddedSignupVersion === "v5"
          ? { version: "v5", setup: {}, featureType: "whatsapp_business_app_onboarding" }
          : {
              setup: {},
              featureType: "whatsapp_business_app_onboarding",
              sessionInfoVersion: "3",
            };

      window.FB.login(
        (response: any) => {
          void (async () => {
            if (!mountedRef.current) return;
            const code = String(response?.authResponse?.code || "").trim();
            if (!code) {
              setBusy(false);
              setStatusMsg(null);
              setError(copy.oauthCancelled);
              return;
            }

            if (!signupDataRef.current.wabaId || !signupDataRef.current.phoneNumberId) {
              setStatusMsg(copy.waitingMetaIds);
              await waitForSignupData(5000);
              if (!mountedRef.current) return;
            }

            const { wabaId, phoneNumberId } = signupDataRef.current;
            if (!wabaId) {
              setBusy(false);
              setStatusMsg(null);
              setError(copy.missingIds);
              return;
            }

            try {
              setStatusMsg(copy.linkingAccount);
              const res = await completeFn({
                data: {
                  code,
                  wabaId,
                  phoneNumberId: phoneNumberId || "",
                  displayName: displayName.trim() || copy.defaultDisplayName,
                },
              });
              if (!mountedRef.current) return;
              if (res?.registerResult && !res.registerResult.ok) {
                toast.warning(
                  tr(
                    "Número vinculado, pero Meta requirió confirmación manual de registro/PIN 2FA en WhatsApp Manager.",
                    "Número vinculado, mas a Meta exigiu confirmação manual de registro/PIN 2FA no WhatsApp Manager.",
                    "Number linked, but Meta required manual registration/2FA PIN confirmation in WhatsApp Manager.",
                  ),
                );
              }
              setStatusMsg(null);
              await onSuccess();
            } catch (err: any) {
              if (!mountedRef.current) return;
              setStatusMsg(null);
              setError(err?.message || copy.completeError);
            } finally {
              if (mountedRef.current) setBusy(false);
            }
          })();
        },
        {
          config_id: config.configId,
          response_type: "code",
          override_default_response_type: true,
          extras,
        },
      );
    } catch (err: any) {
      setBusy(false);
      setStatusMsg(null);
      setError(err?.message || copy.openPopupError);
    }
  }

  return (
    <div className="space-y-4">
      <Card className="p-4 bg-muted/30 space-y-3">
        <div className="flex items-start gap-3">
          <div className="size-10 rounded-lg bg-indigo-500/15 text-indigo-600 flex items-center justify-center shrink-0">
            <ShieldCheck className="size-5" />
          </div>
          <div>
            <div className="font-semibold">{copy.title}</div>
            <div className="text-xs text-muted-foreground">{copy.subtitle}</div>
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="meta-coex-display-name">{copy.lineNameLabel}</Label>
          <Input
            id="meta-coex-display-name"
            placeholder={copy.lineNamePlaceholder}
            value={displayName}
            onChange={(e) => onDisplayNameChange(e.target.value)}
            disabled={busy}
          />
        </div>

        <div className="rounded-lg border bg-background p-3 space-y-1.5 text-xs">
          <div className="font-medium text-foreground">{copy.checklistTitle}</div>
          <ul className="space-y-1 text-muted-foreground">
            {copy.checklist.map((item) => (
              <li key={item} className="flex items-start gap-1.5">
                <CheckCircle2 className="size-3.5 text-emerald-600 mt-0.5 shrink-0" />
                {item}
              </li>
            ))}
          </ul>
        </div>

        {loadingCfg && (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" /> {copy.checkingConfig}
          </div>
        )}

        {!loadingCfg && !config?.configured && (
          <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200">
            <AlertCircle className="size-4 shrink-0 mt-0.5" />
            <span>{copy.notConfigured}</span>
          </div>
        )}

        {error && (
          <div className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
            <AlertCircle className="size-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {statusMsg && (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" /> {statusMsg}
          </div>
        )}
      </Card>

      <div className="flex items-center justify-between gap-2">
        {onBack ? (
          <Button type="button" variant="ghost" onClick={onBack} disabled={busy}>
            {copy.back}
          </Button>
        ) : (
          <span />
        )}
        <Button
          type="button"
          onClick={() => void startEmbeddedSignup()}
          disabled={busy || loadingCfg || !config?.configured}
        >
          {busy ? (
            <>
              <Loader2 className="size-4 mr-1.5 animate-spin" /> {copy.connecting}
            </>
          ) : (
            <>
              {copy.connectBtn} <ExternalLink className="size-4 ml-1.5" />
            </>
          )}
        </Button>
      </div>
    </div>
  );
}
