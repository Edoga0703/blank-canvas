import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { Loader2, Send } from "lucide-react";
import { previewAdminBroadcast, sendAdminBroadcastNow } from "@/lib/admin-crm.functions";
import { useMasterT } from "@/lib/i18n/master-translations";
import { useLanguage } from "@/lib/i18n/context";

export function DisparosTab({ temConexao, onDone }: { temConexao: boolean; onDone: () => void }) {
  const { mt } = useMasterT();
  const { tr, localeCode } = useLanguage();
  const preview = useServerFn(previewAdminBroadcast);
  const enviar = useServerFn(sendAdminBroadcastNow);

  const [seg, setSeg] = useState("todos");
  const [texto, setTexto] = useState("");
  const [alvos, setAlvos] = useState<{ total: number; exemplos: string[] } | null>(null);
  const [previewError, setPreviewError] = useState(false);
  const [sending, setSending] = useState(false);
  const previewReqRef = useRef(0);

  const segmentos = [
    { id: "todos", label: tr("Toda la base", "Toda a base", "Entire base") },
    { id: "trial", label: tr("En prueba", "Em teste", "On trial") },
    { id: "ativos", label: tr("Activos", "Ativos", "Active") },
    { id: "inadimplentes", label: tr("Con pago pendiente", "Inadimplentes", "Past due") },
    { id: "inativos", label: tr("Inactivos (15+ días)", "Inativos (15+ dias)", "Inactive (15+ days)") },
  ];

  useEffect(() => {
    const reqId = ++previewReqRef.current;
    setAlvos(null);
    setPreviewError(false);
    void preview({ data: { segmento: seg } })
      .then((res) => {
        if (reqId === previewReqRef.current) setAlvos(res);
      })
      .catch(() => {
        if (reqId === previewReqRef.current) {
          setAlvos(null);
          setPreviewError(true);
        }
      });
    return () => {
      previewReqRef.current += 1;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seg]);

  return (
    <Card className="p-4 space-y-3">
      <div className="flex items-center gap-2 font-medium">
        <Send className="h-4 w-4" aria-hidden="true" /> {mt("Disparo para a base")}
      </div>

      <div className="flex flex-wrap gap-2">
        {segmentos.map((s) => (
          <button
            key={s.id}
            type="button"
            aria-pressed={seg === s.id}
            onClick={() => setSeg(s.id)}
            className={`px-3 py-1.5 rounded-full text-xs border transition-colors ${
              seg === s.id ? "text-white" : "text-muted-foreground border-[color:var(--hairline)]"
            }`}
            style={seg === s.id ? { background: "var(--brand)", borderColor: "var(--brand)" } : undefined}
          >
            {s.label}
          </button>
        ))}
      </div>

      <Textarea
        rows={5}
        aria-label={tr("Mensaje para envío masivo", "Mensagem para disparo", "Broadcast message")}
        placeholder={tr("Hola {{nome}}, tenemos novedades en Capiconversa…", "Olá {{nome}}, novidade no Capiconversa…", "Hi {{nome}}, news from Capiconversa…")}
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
      />

      {!temConexao && (
        <p className="text-xs text-amber-600">
          {tr(
            "Conecta un número en el espacio interno para habilitar el envío.",
            "Conecte um número no espaço interno para liberar o envio.",
            "Connect a number in the internal workspace to enable sending."
          )}
        </p>
      )}

      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">
          {previewError
            ? tr("No se pudo calcular el segmento.", "Não foi possível calcular o segmento.", "Could not calculate segment.")
            : alvos
              ? `${alvos.total.toLocaleString(localeCode)} ${tr("destinatario(s)", "destinatário(s)", "recipient(s)")}`
              : tr("calculando…", "calculando…", "calculating…")}
          {alvos?.exemplos.length ? ` · ${tr("ej.:", "ex.:", "e.g.:")} ${alvos.exemplos.join(", ")}` : ""}
        </p>
        <Button
          type="button"
          disabled={sending || !texto.trim() || !temConexao}
          onClick={async () => {
            setSending(true);
            try {
              const r = await enviar({ data: { segmento: seg, texto } });
              toast.success(
                tr(
                  `Envío completado: ${r.enviados} enviado(s), ${r.erros} error(es)`,
                  `Disparo concluído: ${r.enviados} enviado(s), ${r.erros} erro(s)`,
                  `Broadcast finished: ${r.enviados} sent, ${r.erros} failed`
                )
              );
              setTexto("");
              onDone();
            } catch (e: any) {
              toast.error(
                e?.message ||
                  tr("Error al enviar el mensaje masivo", "Erro ao enviar disparo", "Failed to send broadcast")
              );
            } finally {
              setSending(false);
            }
          }}
        >
          {sending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} {mt("Enviar")}
        </Button>
      </div>
    </Card>
  );
}
