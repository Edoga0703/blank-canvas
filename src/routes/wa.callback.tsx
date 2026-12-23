import { useEffect, useRef, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { CheckCircle2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { listWhatsappInstances } from "@/lib/whatsapp.functions";
import { useLanguage } from "@/lib/i18n/context";

export const Route = createFileRoute("/wa/callback")({
  head: () => ({
    meta: [
      { title: "Conexión completada · Capiconversa" },
      { name: "description", content: "Retorno de conexión WhatsApp Oficial." },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: WaCallback,
});

function WaCallback() {
  const { tr } = useLanguage();
  const navigate = useNavigate();
  const [pronto, setPronto] = useState(false);
  const [nome, setNome] = useState<string | null>(null);
  const [tentativas, setTentativas] = useState(0);
  const parado = useRef(false);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    async function tick(n: number) {
      if (parado.current) return;
      try {
        const res = await listWhatsappInstances();
        const oficial = (res.instances as any[]).find(
          (i) => i.provider === "dapi_official" || i.provider_type === "dapi_official" || i.provider === "dapi",
        );
        if (oficial && oficial.status === "connected") {
          setNome(oficial.display_name || oficial.numero || "WhatsApp Oficial");
          setPronto(true);
          timer = setTimeout(() => void navigate({ to: "/app/conexao" }), 2500);
          return;
        }
      } catch {}
      setTentativas(n + 1);
      if (n < 40) timer = setTimeout(() => void tick(n + 1), 3000);
    }
    void tick(0);
    return () => {
      parado.current = true;
      clearTimeout(timer);
    };
  }, [navigate]);

  return (
    <div className="min-h-screen grid place-items-center bg-muted/30 p-6">
      <Card className="max-w-md w-full p-8 text-center space-y-4">
        <div
          className={`mx-auto size-14 rounded-full grid place-items-center ${
            pronto ? "bg-emerald-500/15 text-emerald-600" : "bg-primary/10 text-primary"
          }`}
        >
          {pronto ? <CheckCircle2 className="size-8" /> : <Loader2 className="size-8 animate-spin" />}
        </div>
        <h1 className="text-xl font-semibold">
          {pronto
            ? tr("¡Conexión completada!", "Conexão concluída!", "Connection complete!")
            : tr("Conexión en proceso", "Conexão em processamento", "Connection in progress")}
        </h1>
        <p className="text-sm text-muted-foreground">
          {pronto
            ? tr(`${nome} ya está conectado. Te estamos llevando a la lista de Conexiones…`, `${nome} já está conectado. Estamos te levando para a lista de Conexões…`, `${nome} is now connected. Taking you to your Connections list…`)
            : tr("Recibimos la respuesta de Meta. En cuanto llegue la confirmación (normalmente en segundos), tu nueva conexión aparecerá aquí automáticamente.", "Recebemos o retorno da Meta. Assim que a confirmação chegar (geralmente em segundos), sua nova conexão aparece aqui automaticamente.", "We received Meta's callback. As soon as confirmation arrives (usually within seconds), your new connection will appear here automatically.")}
        </p>
        {!pronto && tentativas > 20 && (
          <p className="text-xs text-muted-foreground">
            {tr("Está tardando más de lo normal. Puedes volver y revisar después: el proceso continúa en segundo plano.", "Está demorando mais que o normal. Você pode voltar e conferir depois — o processo continua.", "This is taking longer than usual. You can go back and check later — the process continues in the background.")}
          </p>
        )}
        <Button asChild className="w-full" variant={pronto ? "default" : "outline"}>
          <Link to="/app/conexao">{tr("Volver a Conexiones", "Voltar para Conexões", "Back to Connections")}</Link>
        </Button>
      </Card>
    </div>
  );
}
