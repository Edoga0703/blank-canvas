import { Link } from "@tanstack/react-router";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { brand } from "@/config/brand";
import { useLanguage } from "@/lib/i18n/context";

export function LegalShell({
  title,
  updatedAt,
  children,
}: {
  title: string;
  updatedAt?: string;
  children: React.ReactNode;
}) {
  const brandName = brand?.name || "CapiConversa";
  const { language, setLanguage, tr } = useLanguage();

  return (
    <div className="public-surface relative min-h-screen bg-[#F8F9FA] text-[#0F172A] overflow-hidden">
      {/* Fondo decorativo sutil */}
      <div className="absolute inset-0 -z-10 pointer-events-none">
        <div
          className="absolute inset-0 opacity-40"
          style={{
            backgroundImage:
              "linear-gradient(to right, rgba(37,99,235,0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(37,99,235,0.06) 1px, transparent 1px)",
            backgroundSize: "48px 48px",
            maskImage:
              "radial-gradient(ellipse at top, rgba(0,0,0,1) 25%, rgba(0,0,0,0) 80%)",
            WebkitMaskImage:
              "radial-gradient(ellipse at top, rgba(0,0,0,1) 25%, rgba(0,0,0,0) 80%)",
          }}
        />
        <div
          className="absolute -top-40 -right-32 h-[450px] w-[450px] rounded-full blur-3xl opacity-20 bg-blue-500/30"
        />
      </div>

      {/* Cabecera */}
      <header className="relative z-10 border-b border-slate-200/80 bg-white/80 backdrop-blur-md">
        <div className="max-w-4xl mx-auto px-5 sm:px-8 py-4 flex items-center justify-between gap-4">
          <Link to="/" className="flex items-center gap-2.5 min-w-0 group">
            <div className="size-8 rounded-lg bg-blue-600/10 text-blue-600 flex items-center justify-center font-bold text-base group-hover:bg-blue-600 group-hover:text-white transition-colors">
              <ShieldCheck className="size-5" />
            </div>
            <span className="font-bold text-lg sm:text-xl tracking-tight text-slate-900 group-hover:text-blue-600 transition-colors">
              {brandName}
            </span>
          </Link>
          <div className="flex items-center gap-3">
            <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px] font-semibold">
              {(["es", "en", "pt"] as const).map((lng) => (
                <button
                  key={lng}
                  type="button"
                  onClick={() => setLanguage(lng)}
                  className={`px-2 py-0.5 rounded-md uppercase transition-colors ${
                    language === lng
                      ? "bg-blue-600 text-white"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {lng}
                </button>
              ))}
            </div>
            <Link
              to="/"
              className="shrink-0 inline-flex items-center gap-2 text-xs sm:text-sm font-medium text-slate-600 hover:text-slate-900 transition-colors"
            >
              <ArrowLeft className="size-4" />
              <span className="hidden sm:inline">{tr("Volver al inicio", "Voltar ao início", "Back to home")}</span>
              <span className="sm:hidden">{tr("Volver", "Voltar", "Back")}</span>
            </Link>
          </div>
        </div>
      </header>

      {/* Contenido Principal */}
      <main className="relative z-10">
        <div className="max-w-3xl mx-auto px-5 sm:px-8 py-10 sm:py-16">
          <div className="mb-8 sm:mb-10">
            <div className="inline-flex items-center gap-2 rounded-full border border-blue-600/20 bg-blue-50/80 px-3.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-blue-700">
              <ShieldCheck className="size-3.5" />
              {tr("Documento Oficial de Cumplimiento", "Documento Oficial de Conformidade", "Official Compliance Document")}
            </div>
            <h1 className="mt-4 text-3xl sm:text-4xl md:text-5xl font-extrabold tracking-tight text-slate-900">
              {title}
            </h1>
            {updatedAt ? (
              <p className="mt-3 text-sm text-slate-500 font-medium">
                {tr("Última actualización", "Última atualização", "Last updated")}: {updatedAt}
              </p>
            ) : null}
          </div>

          <article className="rounded-2xl border border-slate-200/80 bg-white shadow-[0_4px_24px_-8px_rgba(15,23,42,0.06)] p-6 sm:p-10">
            <div className="space-y-8 leading-relaxed text-slate-700 [&_h2]:text-slate-900 [&_h2]:font-bold [&_h2]:text-lg [&_h2]:sm:text-xl [&_h2]:border-b [&_h2]:border-slate-100 [&_h2]:pb-2.5 [&_h3]:text-slate-800 [&_h3]:font-semibold [&_h3]:text-base [&_h3]:mt-4 [&_strong]:text-slate-900 [&_a]:text-blue-600 [&_a:hover]:underline [&_ul]:mt-2.5 [&_ul]:list-disc [&_ul]:pl-6 [&_ul]:space-y-1.5 [&_ol]:mt-2.5 [&_ol]:list-decimal [&_ol]:pl-6 [&_ol]:space-y-2 [&_p]:mt-2.5">
              {children}
            </div>
          </article>

          {/* Pie de página legal */}
          <footer className="mt-10 border-t border-slate-200/80 pt-6 space-y-3 text-xs text-slate-500">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <span>© {new Date().getFullYear()} 61.447.916 Isabel Vatanabe ({brandName}). {tr("Todos los derechos reservados.", "Todos os direitos reservados.", "All rights reserved.")}</span>
              <div className="flex flex-wrap gap-5">
                <Link to="/termos" className="hover:text-blue-600 transition-colors">{tr("Términos de Servicio", "Termos de Serviço", "Terms of Service")}</Link>
                <Link to="/privacidade" className="hover:text-blue-600 transition-colors">{tr("Política de Privacidad", "Política de Privacidade", "Privacy Policy")}</Link>
                <Link to="/reembolso" className="hover:text-blue-600 transition-colors">{tr("Política de Reembolso", "Política de Reembolso", "Refund Policy")}</Link>
                <Link to="/exclusao-dados" className="hover:text-blue-600 transition-colors">{tr("Eliminación de Datos", "Exclusão de Dados", "Data Deletion")}</Link>
              </div>
            </div>
            <p className="leading-relaxed text-[11px] text-slate-500">
              CapiConversa · Thunderbolt Agency Isabel · 61.447.916 Isabel Vatanabe, CNPJ 61.447.916/0001-89, Rua Visconde de Inhomerim, 492 — Mooca, São Paulo/SP, CEP 03120-000, Brasil. soporte@capiconversa.com · privacidade@capiconversa.com.
            </p>
            <p className="leading-relaxed text-[11px] text-slate-400">
              {tr(
                "WhatsApp, Instagram, Messenger y Meta son marcas de Meta Platforms, Inc. CapiConversa no está afiliada, asociada ni respaldada por Meta.",
                "WhatsApp, Instagram, Messenger e Meta são marcas da Meta Platforms, Inc. A CapiConversa não é afiliada, associada nem endossada pela Meta.",
                "WhatsApp, Instagram, Messenger, and Meta are trademarks of Meta Platforms, Inc. CapiConversa is not affiliated with, associated with, or endorsed by Meta.",
              )}
            </p>
          </footer>
        </div>
      </main>
    </div>
  );
}
