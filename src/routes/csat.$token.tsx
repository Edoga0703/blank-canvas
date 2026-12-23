import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { getCsatByToken, submitCsat } from "@/lib/csat.functions";
import { Star, Loader2, CheckCircle2, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useLanguage } from "@/lib/i18n/context";

export const Route = createFileRoute("/csat/$token")({
  head: ({ params }) => ({
    meta: [
      { title: "Califica nuestra atención" },
      { name: "description", content: "Toma menos de 1 minuto: deja tu calificación y un breve comentario." },
      { name: "robots", content: "noindex, nofollow" },
      { property: "og:title", content: "Califica nuestra atención" },
      { property: "og:description", content: "Toma menos de 1 minuto: deja tu calificación y un breve comentario." },
      { property: "og:type", content: "website" },
      { property: "og:url", content: `https://capiconversa.com/csat/${params.token}` },
      { name: "twitter:card", content: "summary" },
    ],
    links: [{ rel: "canonical", href: `https://capiconversa.com/csat/${params.token}` }],
  }),
  component: CsatPage,
});


function CsatPage() {
  const { tr } = useLanguage();
  const { token } = Route.useParams();
  const get = useServerFn(getCsatByToken);
  const submit = useServerFn(submitCsat);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const [state, setState] = useState<{ found: boolean; respondido?: boolean; empresa?: string; primaryColor?: string } | null>(null);
  const [score, setScore] = useState(0);
  const [hover, setHover] = useState(0);
  const [comentario, setComentario] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(false);
    void (async () => {
      try {
        const res = (await get({ data: { token } })) as any;
        if (active) setState(res);
      } catch {
        if (active) setLoadError(true);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [token, reloadTick]);

  async function handleSubmit() {
    if (score < 1) {
      setError(tr("Selecciona una calificación.", "Selecione uma avaliação.", "Please select a rating."));
      return;
    }
    setSending(true);
    setError(null);
    try {
      await submit({ data: { token, score, comentario: comentario.trim() || undefined } });
      setSubmitted(true);
    } catch (e: any) {
      setError(e?.message ?? tr("Error al enviar la calificación.", "Erro ao enviar a avaliação.", "Failed to submit your rating."));
    } finally {
      setSending(false);
    }
  }

  const accent = state?.primaryColor || "#0B22FE";

  // Shell with subtle themed background using the company's primary color
  const Shell = ({ children }: { children: React.ReactNode }) => (
    <div className="relative min-h-screen w-full overflow-hidden bg-[#F8F9FB] text-[#0A0A0F] flex items-center justify-center px-5 py-10 sm:py-14">
      <div className="absolute inset-0 -z-10 pointer-events-none">
        <div
          className="absolute inset-0 opacity-50"
          style={{
            backgroundImage:
              `linear-gradient(to right, ${accent}0D 1px, transparent 1px), linear-gradient(to bottom, ${accent}0D 1px, transparent 1px)`,
            backgroundSize: "56px 56px",
            maskImage:
              "radial-gradient(ellipse at center, rgba(0,0,0,1) 30%, rgba(0,0,0,0) 80%)",
            WebkitMaskImage:
              "radial-gradient(ellipse at center, rgba(0,0,0,1) 30%, rgba(0,0,0,0) 80%)",
          }}
        />
        <div
          className="absolute -top-40 -left-40 h-[500px] w-[500px] rounded-full blur-3xl opacity-30"
          style={{ background: `radial-gradient(circle, ${accent} 0%, transparent 60%)` }}
        />
        <div
          className="absolute -bottom-40 -right-40 h-[500px] w-[500px] rounded-full blur-3xl opacity-20"
          style={{ background: `radial-gradient(circle, ${accent} 0%, transparent 65%)` }}
        />
      </div>
      {children}
    </div>
  );

  if (loading) {
    return (
      <Shell>
        <div role="status" aria-live="polite" aria-label={tr("Cargando encuesta...", "Carregando pesquisa...", "Loading survey...")}>
          <Loader2 className="size-8 animate-spin" style={{ color: accent }} />
        </div>
      </Shell>
    );
  }

  if (loadError) {
    return (
      <Shell>
        <div role="alert" className="w-full max-w-md rounded-3xl border border-black/5 bg-white p-8 sm:p-10 text-center shadow-[0_20px_60px_-30px_rgba(0,0,0,0.15)]">
          <div className="mx-auto grid size-16 place-items-center rounded-2xl bg-black/5">
            <AlertCircle aria-hidden="true" className="size-8 text-black/40" />
          </div>
          <h1 className="mt-5 text-xl font-bold">
            {tr("No se pudo cargar la encuesta", "Não foi possível carregar a pesquisa", "Could not load the survey")}
          </h1>
          <p className="mt-2 text-sm text-black/60">
            {tr("Revisa tu conexión e intenta nuevamente.", "Verifique sua conexão e tente novamente.", "Check your connection and try again.")}
          </p>
          <Button
            type="button"
            className="mt-5 rounded-xl"
            onClick={() => setReloadTick((n) => n + 1)}
            style={{ background: accent, color: "white" }}
          >
            {tr("Reintentar", "Tentar novamente", "Try again")}
          </Button>
        </div>
      </Shell>
    );
  }

  if (!state?.found) {
    return (
      <Shell>
        <div className="w-full max-w-md rounded-3xl border border-black/5 bg-white p-8 sm:p-10 text-center shadow-[0_20px_60px_-30px_rgba(0,0,0,0.15)]">
          <div className="mx-auto grid size-16 place-items-center rounded-2xl bg-black/5">
            <AlertCircle aria-hidden="true" className="size-8 text-black/40" />
          </div>
          <h1 className="mt-5 text-xl font-bold">
            {tr("Encuesta no disponible", "Pesquisa indisponível", "Survey unavailable")}
          </h1>
          <p className="mt-2 text-sm text-black/60">
            {tr(
              "Este enlace de calificación no fue encontrado o ya expiró.",
              "Este link de avaliação não foi encontrado ou já expirou.",
              "This rating link was not found or has expired.",
            )}
          </p>
        </div>
      </Shell>
    );
  }

  if (state.respondido || submitted) {
    return (
      <Shell>
        <div role="status" aria-live="polite" className="w-full max-w-md rounded-3xl border border-black/5 bg-white p-8 sm:p-10 text-center shadow-[0_20px_60px_-30px_rgba(0,0,0,0.15)]">
          <div
            className="mx-auto grid size-20 place-items-center rounded-full"
            style={{ background: `${accent}15` }}
          >
            <CheckCircle2 aria-hidden="true" className="size-11" style={{ color: accent }} />
          </div>
          <h1 className="mt-6 text-2xl sm:text-3xl font-black tracking-tight">
            {tr("¡Gracias!", "Obrigado!", "Thank you!")}
          </h1>
          <p className="mt-3 text-base text-black/60 max-w-xs mx-auto">
            {tr(
              "Tu calificación fue registrada con éxito. Esto nos ayuda mucho a mejorar.",
              "Sua avaliação foi registrada com sucesso. Isso nos ajuda muito a melhorar.",
              "Your rating was recorded successfully. This helps us improve.",
            )}
          </p>
        </div>
      </Shell>
    );
  }

  const labels = [
    "",
    tr("Muy malo", "Muito ruim", "Very poor"),
    tr("Malo", "Ruim", "Poor"),
    tr("Regular", "Regular", "Average"),
    tr("Bueno", "Bom", "Good"),
    tr("Excelente", "Excelente", "Excellent"),
  ];
  const active = hover || score;

  return (
    <Shell>
      <div className="w-full max-w-lg rounded-3xl border border-black/5 bg-white p-6 sm:p-10 shadow-[0_20px_60px_-30px_rgba(0,0,0,0.18)]">
        <div className="text-center">
          <div
            className="inline-flex items-center gap-2 rounded-full px-3 py-1 text-[11px] font-semibold uppercase tracking-wider"
            style={{ background: `${accent}12`, color: accent }}
          >
            {tr("Encuesta de satisfacción", "Pesquisa de satisfação", "Satisfaction survey")}
          </div>
          <h1 className="mt-4 text-2xl sm:text-3xl font-black tracking-tight text-[#0A0A0F]">
            {tr("¿Cómo fue tu atención", "Como foi seu atendimento", "How was your support experience")}
            {state.empresa ? (
              <>
                <br className="hidden sm:block" />
                <span> {tr("en", "em", "at")} {state.empresa}</span>
              </>
            ) : null}?
          </h1>
          <p className="mt-2 text-sm text-black/55">
            {tr("Tu opinión nos ayuda a mejorar.", "Sua opinião nos ajuda a melhorar.", "Your feedback helps us improve.")}
          </p>
        </div>

        <div
          role="radiogroup"
          aria-label={tr("Calificación de 1 a 5 estrellas", "Avaliação de 1 a 5 estrelas", "Rating from 1 to 5 stars")}
          className="mt-8 flex items-center justify-center gap-1.5 sm:gap-2"
        >
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={score === n}
              onClick={() => setScore(n)}
              onMouseEnter={() => setHover(n)}
              onMouseLeave={() => setHover(0)}
              aria-label={`${tr("Calificación", "Avaliação", "Rating")} ${n}: ${labels[n]}`}
              className="p-1.5 rounded-xl transition-all hover:scale-110 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
            >
              <Star
                aria-hidden="true"
                className="size-10 sm:size-12 transition-colors"
                fill={n <= active ? accent : "transparent"}
                stroke={n <= active ? accent : "#0A0A0F33"}
                strokeWidth={1.75}
              />
            </button>
          ))}
        </div>

        <div className="mt-3 h-6 text-center" aria-live="polite">
          {active > 0 && (
            <p className="text-sm font-semibold" style={{ color: accent }}>
              {labels[active]}
            </p>
          )}
        </div>

        <div className="mt-5">
          <label
            htmlFor="csat-comentario"
            className="block text-xs font-semibold uppercase tracking-wider text-black/50 mb-2"
          >
            {tr("Comentario (opcional)", "Comentário (opcional)", "Comment (optional)")}
          </label>
          <Textarea
            id="csat-comentario"
            placeholder={tr("Cuéntanos un poco más sobre tu experiencia...", "Conte um pouco mais sobre sua experiência...", "Tell us a little more about your experience...")}
            value={comentario}
            onChange={(e) => setComentario(e.target.value)}
            rows={4}
            className="resize-none rounded-xl border-black/10 focus-visible:border-transparent focus-visible:ring-2"
            style={{ ["--tw-ring-color" as any]: accent }}
          />
        </div>

        {error && (
          <p role="alert" className="mt-3 text-sm font-medium text-red-600 flex items-center gap-2">
            <AlertCircle aria-hidden="true" className="size-4" /> {error}
          </p>
        )}

        <Button
          type="button"
          className="w-full mt-6 h-12 rounded-xl text-base font-semibold shadow-lg transition-all hover:brightness-110 hover:shadow-xl disabled:opacity-60"
          onClick={handleSubmit}
          disabled={sending}
          style={{ background: accent, color: "white", boxShadow: `0 10px 30px -10px ${accent}80` }}
        >
          {sending ? <Loader2 className="size-4 animate-spin mr-2" /> : null}
          {tr("Enviar calificación", "Enviar avaliação", "Submit rating")}
        </Button>

        <p className="mt-5 text-center text-[11px] text-black/40">
          Powered by <span className="font-semibold">Capiconversa</span>
        </p>
      </div>
    </Shell>
  );
}
