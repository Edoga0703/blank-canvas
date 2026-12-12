import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Loader2, Wand2, MessageSquareQuote, Sparkles, SlidersHorizontal, Check, RotateCcw } from "lucide-react";
import {
  assistenteChatDisponivel,
  sugerirProximaMensagem,
  estruturarMensagem,
  obterConfigAssistenteChat,
  salvarConfigAssistenteChat,
} from "@/lib/chat-assist.functions";
import { useLanguage } from "@/lib/i18n/context";

/**
 * Assistente de IA do chat (copiloto humano com contexto real do negócio + instruções rápidas).
 * Gera o texto no idioma do cliente e devolve para o campo de digitação — o envio continua manual.
 */
export function AiAssistButton({
  numero,
  rascunho,
  onTexto,
  disabled,
}: {
  numero: string;
  rascunho: string;
  onTexto: (texto: string) => void;
  disabled?: boolean;
}) {
  const { t, language } = useLanguage();
  const checar = useServerFn(assistenteChatDisponivel);
  const sugerir = useServerFn(sugerirProximaMensagem);
  const estruturar = useServerFn(estruturarMensagem);
  const getCfgFn = useServerFn(obterConfigAssistenteChat);
  const saveCfgFn = useServerFn(salvarConfigAssistenteChat);

  const [liberado, setLiberado] = useState(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<"sugerir" | "estruturar" | null>(null);
  const [instrucao, setInstrucao] = useState("");
  const [showRuleEditor, setShowRuleEditor] = useState(false);
  const [defaultRule, setDefaultRule] = useState("");
  const [ruleLoaded, setRuleLoaded] = useState(false);
  const [savingRule, setSavingRule] = useState(false);
  const [prevDraft, setPrevDraft] = useState<string | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setPrevDraft(null);
  }, [numero]);

  useEffect(() => {
    let vivo = true;
    void checar().then((v) => { if (vivo) setLiberado(!!v); }).catch(() => {});
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!open || ruleLoaded || !liberado) return;
    let vivo = true;
    void getCfgFn()
      .then((res) => {
        if (vivo) {
          setDefaultRule(res?.defaultInstruction || "");
          setRuleLoaded(true);
        }
      })
      .catch(() => {
        if (vivo) setRuleLoaded(true);
      });
    return () => { vivo = false; };
  }, [open, ruleLoaded, liberado, getCfgFn]);

  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  if (!liberado) return null;

  async function run(tipo: "sugerir" | "estruturar", overrideInstruction?: string) {
    if (busy) return;
    if (tipo === "estruturar" && rascunho.trim().length < 2) {
      toast.error(t("chat.assist_idea_required", "Escribe una idea rápida en el campo para que la IA la estructure."));
      return;
    }
    const previousDraft = rascunho;
    setBusy(tipo);
    try {
      const custom = (overrideInstruction ?? instrucao).trim() || null;
      const r = tipo === "sugerir"
        ? await sugerir({ data: { numero, instrucao: custom, language } })
        : await estruturar({ data: { rascunho, numero, instrucao: custom, language } });
      if (r?.error) throw new Error(r.error);
      const texto = (r?.texto || "").trim();
      if (!texto) throw new Error(t("chat.assist_empty", "La IA no devolvió texto."));
      if (previousDraft.trim().length > 0) setPrevDraft(previousDraft);
      onTexto(texto);
      setOpen(false);
      toast.success(t("chat.assist_ready", "Mensaje generado — revísalo y envíalo."));
    } catch (e: any) {
      toast.error(e?.message || t("chat.assist_error", "No se pudo generar el mensaje."));
    } finally {
      setBusy(null);
    }
  }

  async function handleSaveRule() {
    if (savingRule) return;
    setSavingRule(true);
    try {
      const res = await saveCfgFn({ data: { defaultInstruction: defaultRule } });
      setDefaultRule(res.defaultInstruction || "");
      setShowRuleEditor(false);
      toast.success(t("chat.assist_rule_saved", "Instrucciones fijas guardadas para todo tu equipo."));
    } catch (e: any) {
      toast.error(e?.message || t("chat.assist_error", "No se pudo guardar la regla."));
    } finally {
      setSavingRule(false);
    }
  }

  const quickPresets = [
    {
      label: t("chat.assist_preset_short", "Muy breve"),
      text: t("chat.assist_preset_short_val", "Sé muy breve: máximo 1-2 líneas directas."),
    },
    {
      label: t("chat.assist_preset_close", "Cerrar venta"),
      text: t("chat.assist_preset_close_val", "Guía amablemente hacia el cierre o pago."),
    },
    {
      label: t("chat.assist_preset_data", "Pedir datos"),
      text: t("chat.assist_preset_data_val", "Pide de forma corta los datos necesarios para continuar."),
    },
  ];

  const rewriteActions = [
    {
      label: t("chat.assist_fix_spelling", "Corregir"),
      instruction: "Corrige únicamente ortografía, acentos y puntuación manteniendo exactamente el mismo mensaje y tono.",
    },
    {
      label: t("chat.assist_friendly", "Amigable"),
      instruction: "Reescribe este borrador con un tono más cercano, amigable y empático.",
    },
    {
      label: t("chat.assist_pro", "Profesional"),
      instruction: "Reescribe este borrador con un tono formal, claro y profesional.",
    },
    {
      label: t("chat.assist_summarize", "Resumir"),
      instruction: "Resume este mensaje manteniendo lo esencial en 1 o 2 frases cortas.",
    },
    {
      label: t("chat.assist_to_es", "→ ES"),
      instruction: "Traduce este mensaje de forma natural al Español.",
    },
    {
      label: t("chat.assist_to_pt", "→ PT"),
      instruction: "Traduz esta mensagem de forma natural para o Português.",
    },
  ];

  return (
    <div ref={wrapRef} className="relative shrink-0">
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        title={t("chat.assist_title", "Asistente de IA")}
        aria-label={t("chat.assist_title", "Asistente de IA")}
        className="size-10 shrink-0 rounded-full grid place-items-center text-muted-foreground hover:bg-[color:var(--panel-2)] hover:text-[color:var(--brand)] transition disabled:opacity-50"
      >
        {busy ? <Loader2 className="size-5 animate-spin" /> : <Sparkles className="size-5" />}
      </button>

      {open && (
        <div className="absolute bottom-12 left-0 z-50 w-80 rounded-xl border border-[color:var(--hairline)] bg-[color:var(--panel)] p-2 shadow-xl space-y-2">
          <div className="flex items-center justify-between px-1.5 pt-0.5">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              {t("chat.assist_header", "Asistente de IA · Negocio")}
            </span>
            <button
              type="button"
              onClick={() => setShowRuleEditor((v) => !v)}
              className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] font-medium transition ${
                showRuleEditor || defaultRule
                  ? "bg-[color:var(--brand-soft)] text-[color:var(--brand)]"
                  : "text-muted-foreground hover:bg-[color:var(--panel-2)] hover:text-foreground"
              }`}
              title={t("chat.assist_rule_btn_tip", "Configurar instrucciones fijas del generador")}
            >
              <SlidersHorizontal className="size-3" />
              <span>{t("chat.assist_rule_btn", "Regla fija")}</span>
            </button>
          </div>

          {showRuleEditor && (
            <div className="rounded-lg border border-[color:var(--hairline)] bg-[color:var(--panel-2)] p-2 space-y-1.5">
              <div className="text-[10.5px] font-semibold text-foreground">
                {t("chat.assist_rule_label", "Instrucción permanente del negocio")}
              </div>
              <textarea
                rows={2}
                value={defaultRule}
                onChange={(e) => setDefaultRule(e.target.value)}
                placeholder={t(
                  "chat.assist_rule_ph",
                  "Ej: Responde siempre en máximo 2 líneas, tutea con amabilidad y menciona precios del catálogo si preguntan.",
                )}
                className="w-full rounded-md border border-[color:var(--hairline)] bg-background px-2 py-1.5 text-[11.5px] text-foreground focus:outline-none resize-none"
              />
              <div className="flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowRuleEditor(false)}
                  className="px-2 py-1 text-[11px] text-muted-foreground hover:text-foreground"
                >
                  {t("common.cancel", "Cancelar")}
                </button>
                <button
                  type="button"
                  disabled={savingRule}
                  onClick={() => void handleSaveRule()}
                  className="inline-flex items-center gap-1 rounded-md bg-[color:var(--brand)] px-2.5 py-1 text-[11px] font-semibold text-white hover:opacity-90 disabled:opacity-50"
                >
                  {savingRule ? <Loader2 className="size-3 animate-spin" /> : <Check className="size-3" />}
                  <span>{t("common.save", "Guardar")}</span>
                </button>
              </div>
            </div>
          )}

          {/* Instrucción rápida puntual */}
          <div className="px-1 space-y-1.5">
            <input
              type="text"
              value={instrucao}
              onChange={(e) => setInstrucao(e.target.value)}
              placeholder={t("chat.assist_prompt_ph", "Instrucción rápida (ej: dale precio y pide pago)...")}
              className="w-full h-8 rounded-lg border border-[color:var(--hairline)] bg-background px-2.5 text-[11.5px] text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-[color:var(--brand)]"
            />
            <div className="flex flex-wrap gap-1">
              {quickPresets.map((p) => {
                const active = instrucao === p.text;
                return (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => setInstrucao((prev) => (prev === p.text ? "" : p.text))}
                    className={`rounded-full px-2 py-0.5 text-[10px] font-medium border transition ${
                      active
                        ? "border-[color:var(--brand)] bg-[color:var(--brand-soft)] text-[color:var(--brand)]"
                        : "border-[color:var(--hairline)] bg-[color:var(--panel-2)] text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="border-t border-[color:var(--hairline)] pt-1 space-y-0.5">
            <button
              type="button"
              disabled={!!busy}
              onClick={() => void run("sugerir")}
              className="w-full flex items-start gap-2 rounded-lg px-2 py-2 text-left hover:bg-[color:var(--panel-2)] disabled:opacity-50"
            >
              <MessageSquareQuote className="size-4 mt-0.5 text-[color:var(--brand)] shrink-0" />
              <span>
                <span className="block text-[13px] font-medium">
                  {t("chat.assist_suggest", "Sugerir respuesta")}
                </span>
                <span className="block text-[11px] text-muted-foreground">
                  {t("chat.assist_suggest_desc", "Usa el chat + catálogo y datos de tu negocio")}
                </span>
              </span>
            </button>
            <button
              type="button"
              disabled={!!busy}
              onClick={() => void run("estruturar")}
              className="w-full flex items-start gap-2 rounded-lg px-2 py-2 text-left hover:bg-[color:var(--panel-2)] disabled:opacity-50"
            >
              <Wand2 className="size-4 mt-0.5 text-[color:var(--brand)] shrink-0" />
              <span>
                <span className="block text-[13px] font-medium">
                  {t("chat.assist_polish", "Estructurar mi idea")}
                </span>
                <span className="block text-[11px] text-muted-foreground">
                  {t("chat.assist_polish_desc", "Mejora de forma concisa lo que escribiste")}
                </span>
              </span>
            </button>
          </div>

          {rascunho.trim().length >= 2 && (
            <div className="border-t border-[color:var(--hairline)] pt-1.5 px-1 space-y-1">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                {t("chat.assist_instant_rewrite", "Mejorar borrador en 1 clic")}
              </div>
              <div className="flex flex-wrap gap-1">
                {rewriteActions.map((act) => (
                  <button
                    key={act.label}
                    type="button"
                    disabled={!!busy}
                    onClick={() => void run("estruturar", act.instruction)}
                    className="rounded-md border border-[color:var(--hairline)] bg-[color:var(--panel-2)] px-2 py-1 text-[10.5px] font-medium text-foreground hover:border-[color:var(--brand)] hover:text-[color:var(--brand)] transition disabled:opacity-50"
                  >
                    {act.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {prevDraft !== null && (
            <div className="border-t border-[color:var(--hairline)] pt-1 px-1">
              <button
                type="button"
                onClick={() => {
                  onTexto(prevDraft);
                  setPrevDraft(null);
                  setOpen(false);
                }}
                className="w-full flex items-center justify-center gap-1.5 rounded-lg border border-[color:var(--hairline)] bg-background py-1 text-[11px] font-medium text-muted-foreground hover:text-foreground"
              >
                <RotateCcw className="size-3" />
                <span>{t("chat.assist_undo", "Restaurar borrador anterior")}</span>
              </button>
            </div>
          )}

          <div className="px-2 pt-0.5 pb-1 text-[10.5px] text-muted-foreground border-t border-[color:var(--hairline)]">
            {t("chat.assist_footer", "El texto pasa al campo de escritura. Tú decides cuándo enviar.")}
          </div>
        </div>
      )}
    </div>
  );
}
