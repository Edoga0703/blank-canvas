import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AlertCircle, CheckCircle2, ExternalLink, Loader2, ShieldCheck } from "lucide-react";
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

function loadFacebookSdk(appId: string, version: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (window.FB) {
      try {
        window.FB.init({ appId, autoLogAppEvents: true, xfbml: true, version });
        resolve();
        return;
      } catch (e) {
        reject(e);
        return;
      }
    }

    const existing = document.getElementById("facebook-jssdk");
    window.fbAsyncInit = () => {
      try {
        window.FB.init({ appId, autoLogAppEvents: true, xfbml: true, version });
        resolve();
      } catch (e) {
        reject(e);
      }
    };

    if (!existing) {
      const js = document.createElement("script");
      js.id = "facebook-jssdk";
      js.src = "https://connect.facebook.net/en_US/sdk.js";
      js.async = true;
      js.defer = true;
      js.crossOrigin = "anonymous";
      js.onerror = () => reject(new Error("Não foi possível carregar o SDK oficial da Meta."));
      document.body.appendChild(js);
    }
  });
}

export function MetaWhatsAppCoexistencePanel({
  displayName,
  onDisplayNameChange,
  onSuccess,
  onBack,
}: Props) {
  const getConfig = useServerFn(getMetaWhatsAppPublicConfigFn);
  const completeFn = useServerFn(completeMetaWhatsAppCoexistenceFn);

  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [loadingCfg, setLoadingCfg] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const signupDataRef = useRef<{ wabaId?: string; phoneNumberId?: string }>({});

  useEffect(() => {
    let alive = true;
    void getConfig()
      .then((res) => {
        if (alive) setConfig(res as PublicConfig);
      })
      .catch((err: any) => {
        if (alive) setError(err?.message || "Erro ao carregar configuração da Meta.");
      })
      .finally(() => {
        if (alive) setLoadingCfg(false);
      });
    return () => {
      alive = false;
    };
  }, [getConfig]);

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
          const wabaId = String(parsed?.data?.waba_id || "").trim();
          const phoneNumberId = String(parsed?.data?.phone_number_id || "").trim();
          if (wabaId) signupDataRef.current.wabaId = wabaId;
          if (phoneNumberId) signupDataRef.current.phoneNumberId = phoneNumberId;
        } else if (parsed?.event === "ERROR") {
          setError(parsed?.data?.error_message || "O onboarding da Meta retornou um erro.");
        }
      } catch {
        // Ignora mensagens não JSON
      }
    }
    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, []);

  async function startEmbeddedSignup() {
    if (!config?.configured) return;
    setBusy(true);
    setError(null);
    setStatusMsg("Carregando SDK oficial da Meta…");
    signupDataRef.current = {};

    try {
      await loadFacebookSdk(config.appId, config.graphVersion || "v25.0");
      setStatusMsg("Aguardando conclusão no popup da Meta…");

      const extras =
        config.embeddedSignupVersion === "v5"
          ? { setup: {}, featureType: "whatsapp_business_app_onboarding", sessionInfoVersion: "3" }
          : {
              feature: "whatsapp_embedded_signup",
              featureType: "whatsapp_business_app_onboarding",
              sessionInfoVersion: 3,
            };

      window.FB.login(
        async (response: any) => {
          const code = String(response?.authResponse?.code || "").trim();
          if (!code) {
            setBusy(false);
            setStatusMsg(null);
            setError("Autenticação cancelada ou código OAuth não retornado pela Meta.");
            return;
          }

          const { wabaId, phoneNumberId } = signupDataRef.current;
          if (!wabaId || !phoneNumberId) {
            setBusy(false);
            setStatusMsg(null);
            setError(
              "A Meta não retornou WABA ID / Phone Number ID. Conclua todo o fluxo dentro do popup.",
            );
            return;
          }

          try {
            setStatusMsg("Vinculando conta e solicitando sincronização de histórico…");
            await completeFn({
              data: {
                code,
                wabaId,
                phoneNumberId,
                displayName: displayName.trim() || "WhatsApp Oficial (Meta)",
              },
            });
            setStatusMsg(null);
            await onSuccess();
          } catch (err: any) {
            setStatusMsg(null);
            setError(err?.message || "Falha ao finalizar vínculo com a Meta Cloud API.");
          } finally {
            setBusy(false);
          }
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
      setError(err?.message || "Falha ao abrir o popup oficial da Meta.");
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
            <div className="font-semibold">WhatsApp Oficial (Meta Coexistência)</div>
            <div className="text-xs text-muted-foreground">
              Conexão direta com a App Meta Cloud API mantendo o app WhatsApp Business ativo no celular.
            </div>
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="meta-coex-display-name">Nome da linha (interno)</Label>
          <Input
            id="meta-coex-display-name"
            placeholder="Ex: Comercial Principal (Meta Direto)"
            value={displayName}
            onChange={(e) => onDisplayNameChange(e.target.value)}
            disabled={busy}
          />
        </div>

        <div className="rounded-lg border bg-background p-3 space-y-1.5 text-xs">
          <div className="font-medium text-foreground">Checklist antes de conectar:</div>
          <ul className="space-y-1 text-muted-foreground">
            <li className="flex items-start gap-1.5">
              <CheckCircle2 className="size-3.5 text-emerald-600 mt-0.5 shrink-0" />
              WhatsApp Business instalado e atualizado (versão ≥ 2.24.17) em Wi-Fi estável.
            </li>
            <li className="flex items-start gap-1.5">
              <CheckCircle2 className="size-3.5 text-emerald-600 mt-0.5 shrink-0" />
              Aceite o compartilhamento de histórico para importar até 6 meses de conversas.
            </li>
            <li className="flex items-start gap-1.5">
              <CheckCircle2 className="size-3.5 text-emerald-600 mt-0.5 shrink-0" />
              Mantenha o app aberto por ~5 minutos após concluir o QR/código no celular.
            </li>
            <li className="flex items-start gap-1.5">
              <CheckCircle2 className="size-3.5 text-emerald-600 mt-0.5 shrink-0" />
              Dispositivos vinculados (Web/Desktop) serão desconectados uma única vez pela Meta.
            </li>
          </ul>
        </div>

        {loadingCfg && (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" /> Verificando configuração da App Meta…
          </div>
        )}

        {!loadingCfg && !config?.configured && (
          <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200">
            <AlertCircle className="size-4 shrink-0 mt-0.5" />
            <span>
              App #2 de WhatsApp ainda não configurada. Cadastre <code>app_id</code>,{" "}
              <code>app_secret</code>, <code>config_id</code> e <code>webhook_verify_token</code> em{" "}
              <code>master_settings.meta_whatsapp_config</code>.
            </span>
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
            Voltar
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
              <Loader2 className="size-4 mr-1.5 animate-spin" /> Conectando…
            </>
          ) : (
            <>
              Conectar via Meta Oficial <ExternalLink className="size-4 ml-1.5" />
            </>
          )}
        </Button>
      </div>
    </div>
  );
}
