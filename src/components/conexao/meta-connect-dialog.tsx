import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Facebook, Instagram, Loader2, AlertTriangle, Plug, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { startMetaOAuth } from "@/lib/meta-oauth.functions";
import { useLanguage } from "@/lib/i18n/context";

type Mode = "facebook" | "instagram";

/**
 * Flujo de conexión de canales Meta ("elige ruta + paso a paso").
 * - Facebook: va directo al paso a paso e inicia el login OAuth.
 * - Instagram Business: muestra elección inicial antes del paso a paso.
 */
export function MetaConnectDialog({
  open, mode, onOpenChange,
}: {
  open: boolean;
  mode: Mode;
  onOpenChange: (v: boolean) => void;
}) {
  const { tr } = useLanguage();
  const startOAuth = useServerFn(startMetaOAuth);
  const [step, setStep] = useState<"choice" | "steps">("steps");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (open) setStep(mode === "instagram" ? "choice" : "steps");
  }, [open, mode]);

  async function handleContinue() {
    setLoading(true);
    try {
      const r: any = await startOAuth({ data: { origin: window.location.origin } } as any);
      if (!r?.ok || !r.authUrl) {
        toast.error(
          r?.error ||
            tr(
              "No fue posible iniciar el login de Meta.",
              "Não foi possível iniciar o login da Meta.",
              "Could not start Meta login.",
            ),
        );
        return;
      }
      window.location.href = r.authUrl;
    } catch (e: any) {
      toast.error(
        e?.message ||
          tr(
            "No fue posible iniciar el login de Meta.",
            "Não foi possível iniciar o login da Meta.",
            "Could not start Meta login.",
          ),
      );
    } finally {
      setLoading(false);
    }
  }

  const title =
    mode === "instagram"
      ? "Instagram Business"
      : tr("Facebook (Messenger y Páginas)", "Facebook (Messenger e Páginas)", "Facebook (Messenger & Pages)");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        {step === "choice" ? (
          <>
            <DialogHeader>
              <DialogTitle className="text-primary">
                {tr(
                  "¿Cómo deseas conectar Instagram Business?",
                  "Como você deseja conectar o Instagram Business?",
                  "How would you like to connect Instagram Business?",
                )}
              </DialogTitle>
              <DialogDescription>
                {tr(
                  "Elige abajo la mejor forma de integrar tu cuenta.",
                  "Escolha abaixo a melhor forma de integrar sua conta.",
                  "Choose the best way to integrate your account below.",
                )}
              </DialogDescription>
            </DialogHeader>

            <div className="flex items-start gap-2 rounded-lg bg-amber-500/10 text-amber-800 dark:text-amber-300 p-3 text-sm">
              <AlertTriangle className="size-4 mt-0.5 shrink-0" />
              <span>
                {tr(
                  "Solo cuentas profesionales (empresa o creador) son compatibles. No es posible integrar cuentas personales.",
                  "Apenas contas comerciais ou de criadores de conteúdo são compatíveis. Não é possível integrar contas pessoais.",
                  "Only Business or Creator accounts are supported. Personal accounts cannot be connected.",
                )}
              </span>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={() => setStep("steps")}
                className="w-full text-left flex items-start gap-3 rounded-xl border p-3 hover:bg-muted/40 transition-colors"
              >
                <span className="size-9 rounded-full bg-[#1877F2]/10 flex items-center justify-center shrink-0">
                  <Facebook className="size-4 text-[#1877F2]" />
                </span>
                <span className="min-w-0">
                  <span className="block font-medium text-sm">
                    {tr("Integrar vía Facebook", "Integrar via Facebook", "Connect via Facebook")}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {tr(
                      "Conecta una cuenta de Instagram vinculada a una Página de Facebook.",
                      "Conecte uma conta do Instagram vinculada a uma Página do Facebook.",
                      "Connect an Instagram account linked to a Facebook Page.",
                    )}
                  </span>
                  <span className="block text-xs font-medium mt-0.5">
                    {tr(
                      "Recomendado para publicaciones, comentarios e inbox.",
                      "Recomendado para publicações, comentários e inbox.",
                      "Recommended for publishing, comments, and inbox.",
                    )}
                  </span>
                </span>
              </button>

              <button
                type="button"
                onClick={() => setStep("steps")}
                className="w-full text-left flex items-start gap-3 rounded-xl border p-3 hover:bg-muted/40 transition-colors"
              >
                <span className="size-9 rounded-full bg-[#E4405F]/10 flex items-center justify-center shrink-0">
                  <Instagram className="size-4 text-[#E4405F]" />
                </span>
                <span className="min-w-0">
                  <span className="block font-medium text-sm">
                    {tr("Integrar vía Instagram Direct", "Integrar via Instagram Direct", "Connect via Instagram Direct")}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {tr(
                      "Conecta tu cuenta profesional de Instagram mediante Meta OAuth oficial.",
                      "Conecte sua conta profissional do Instagram via Meta OAuth oficial.",
                      "Connect your professional Instagram account via official Meta OAuth.",
                    )}
                  </span>
                  <span className="block text-xs font-medium mt-0.5">
                    {tr(
                      "Recomendado para cuentas comerciales y creadores.",
                      "Recomendado para contas comerciais e criadores.",
                      "Recommended for business and creator accounts.",
                    )}
                  </span>
                </span>
              </button>
            </div>

            <div className="flex justify-start">
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                {tr("Cancelar", "Cancelar", "Cancel")}
              </Button>
            </div>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle className="text-primary">
                {tr(
                  `Paso a paso de integración (${title})`,
                  `Passo a passo de integração (${title})`,
                  `Integration walkthrough (${title})`,
                )}
              </DialogTitle>
              <DialogDescription>
                {tr(
                  "Sigue los pasos siguientes para que mensajes, comentarios y publicaciones funcionen sin bloqueos de Meta:",
                  "Siga os passos abaixo para que mensagens, comentários e publicações funcionem sem bloqueios da Meta:",
                  "Follow the steps below so messages, comments, and posts work without Meta blocks:",
                )}
              </DialogDescription>
            </DialogHeader>

            {mode === "instagram" && (
              <div className="flex items-start gap-2.5 rounded-xl border border-rose-500/20 bg-rose-500/10 p-3 text-xs text-rose-900 dark:text-rose-200">
                <Smartphone className="size-4 mt-0.5 shrink-0 text-rose-600" />
                <div className="space-y-1">
                  <span className="font-semibold block">
                    {tr(
                      "Configuración obligatoria en la App de Instagram:",
                      "Configuração obrigatória no App do Instagram:",
                      "Required setting in the Instagram App:",
                    )}
                  </span>
                  <span>
                    {tr(
                      'En el celular, abre Instagram > Configuración y privacidad > Mensajes y respuestas a historias > Controles de mensajes > Activa "Permitir acceso a los mensajes". Sin esto, Meta bloquea la entrega de webhooks.',
                      'No celular, abra o Instagram > Configurações e privacidade > Mensagens e respostas a stories > Controles de mensagens > Ative "Permitir acesso às mensagens". Sem isso, a Meta bloqueia a entrega de webhooks.',
                      'On mobile, open Instagram > Settings and privacy > Messages and story replies > Message controls > Enable "Allow access to messages". Without this, Meta blocks webhook delivery.',
                    )}
                  </span>
                </div>
              </div>
            )}

            <ol className="rounded-xl bg-primary/5 p-4 space-y-3 text-sm">
              {[
                tr(
                  "Verifica que la cuenta de Instagram sea Profesional (Empresa o Creador) y esté vinculada a tu Página de Facebook.",
                  "Verifique se a conta do Instagram é Profissional (Comercial ou Criador) e está vinculada à sua Página do Facebook.",
                  "Confirm your Instagram account is Professional (Business or Creator) and linked to your Facebook Page.",
                ),
                tr(
                  "Inicia sesión en Facebook con la cuenta que administra la Página que deseas integrar.",
                  "Acesse o Facebook com a conta que gerencia a Página que você deseja integrar.",
                  "Sign in to Facebook with the account that manages the Page you want to connect.",
                ),
                tr(
                  'En la ventana que mostrará Meta, haz clic en "Editar configuración anterior" si ya conectaste antes.',
                  'Na janela que será exibida pela Meta, clique em "Editar configurações anteriores" se já conectou antes.',
                  'In the Meta popup window, click "Edit previous settings" if you have connected before.',
                ),
                tr(
                  'En todas las pantallas de permisos, marca "Aceptar en todas las páginas y cuentas actuales y futuras".',
                  'Em todas as telas de permissão, marque "Aceitar em todas as páginas e contas atuais e futuras".',
                  'On all permission screens, select "Opt in to all current and future Pages and accounts".',
                ),
              ].map((txt, i) => (
                <li key={i} className="flex gap-3">
                  <span className="size-6 rounded-full bg-primary text-primary-foreground text-xs font-semibold flex items-center justify-center shrink-0">
                    {i + 1}
                  </span>
                  <span className="text-foreground/80">{txt}</span>
                </li>
              ))}
            </ol>

            <p className="text-xs text-muted-foreground">
              {tr(
                "Si tienes dudas, contáctanos por el chat de soporte del sistema.",
                "Em caso de dúvida, entre em contato com o suporte pelo chat do sistema.",
                "If you need help, reach out via the in-app support chat.",
              )}
            </p>

            <div className="flex items-center justify-between gap-2">
              <Button
                variant="outline"
                onClick={() => (mode === "instagram" ? setStep("choice") : onOpenChange(false))}
              >
                {tr("Volver", "Voltar", "Back")}
              </Button>
              <Button onClick={handleContinue} disabled={loading}>
                {loading ? <Loader2 className="size-4 mr-2 animate-spin" /> : <Plug className="size-4 mr-2" />}
                {tr("Continuar", "Continuar", "Continue")}
              </Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
