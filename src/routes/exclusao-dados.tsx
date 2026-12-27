import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { CheckCircle2, Clock, Loader2, Search, AlertCircle } from "lucide-react";
import { LegalShell } from "@/components/legal-shell";
import { useLanguage } from "@/lib/i18n/context";

// ============================================================================
// CONFIGURACIÓN DE IDENTIDAD Y MARCA (Actualizar con los datos definitivos)
// ============================================================================
const BRAND_NAME = "CapiConversa";
const SITE_URL = "https://capiconversa.com";
const SUPPORT_EMAIL = "soporte@capiconversa.com";
const PRIVACY_EMAIL = "privacidade@capiconversa.com";
const LEGAL_ENTITY = "61.447.916 Isabel Vatanabe (CNPJ 61.447.916/0001-89 — Thunderbolt Agency Isabel)";
const URL_PAGE = `${SITE_URL}/exclusao-dados`;
const TITLE = `Instrucciones de Eliminación de Datos del Usuario — ${BRAND_NAME}`;
const DESC = `Guía detallada para solicitar la eliminación definitiva de sus datos y revocar los accesos de Meta (WhatsApp, Facebook e Instagram) en ${BRAND_NAME}.`;

type DeletionStatusRecord = {
  confirmation_code?: string;
  status?: string;
  requested_at?: string | null;
  completed_at?: string | null;
};

type DeletionStatusApiResponse = {
  ok?: boolean;
  found?: boolean;
  request?: DeletionStatusRecord | null;
  error?: string;
};

export const Route = createFileRoute("/exclusao-dados")({
  validateSearch: (search: Record<string, unknown>): { code?: string } => {
    const raw = typeof search.code === "string" ? search.code.trim() : "";
    return raw ? { code: raw } : {};
  },
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESC },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESC },
      { property: "og:url", content: URL_PAGE },
      { property: "og:type", content: "article" },
      { name: "twitter:card", content: "summary" },
    ],
    links: [{ rel: "canonical", href: URL_PAGE }],
  }),
  component: ExclusaoDadosPage,
});

function ExclusaoDadosPage() {
  const { tr } = useLanguage();
  const { code: urlCode } = Route.useSearch();
  const [inputCode, setInputCode] = useState(urlCode ?? "");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<DeletionStatusRecord | null>(null);
  const [notFound, setNotFound] = useState(false);

  async function lookupCode(codeToCheck: string) {
    const clean = codeToCheck.trim();
    if (!clean) return;
    setLoading(true);
    setNotFound(false);
    setResult(null);
    try {
      const res = await fetch(`/api/public/meta-data-deletion?code=${encodeURIComponent(clean)}`);
      const data = (await res.json()) as DeletionStatusApiResponse;
      if (!res.ok || !data?.ok || !data?.found || !data?.request) {
        setNotFound(true);
      } else {
        setResult(data.request);
      }
    } catch {
      setNotFound(true);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (urlCode) {
      setInputCode(urlCode);
      void lookupCode(urlCode);
    }
  }, [urlCode]);

  const statusLabel =
    result?.status === "completed"
      ? tr("Completada", "Concluída", "Completed")
      : result?.status === "failed"
        ? tr("Requiere revisión manual", "Requer revisão manual", "Requires manual review")
        : tr("En proceso", "Em andamento", "In progress");

  return (
    <LegalShell
      title={tr(
        "Eliminación de Datos y Desvinculación de Meta",
        "Exclusão de Dados e Desvinculação da Meta",
        "User Data Deletion & Meta Disconnection",
      )}
      updatedAt={tr("27 de diciembre de 2026", "27 de dezembro de 2026", "December 27, 2026")}
    >
      {/* Consulta en vivo del estado de solicitud Meta Data Deletion Callback (?code=...) */}
      <section className="rounded-xl border border-blue-200 bg-blue-50/60 p-5">
        <h2 className="!border-none !pb-0 !text-base flex items-center gap-2 text-blue-900">
          <Search className="size-4 text-blue-600" />
          {tr(
            "Estado de Solicitud de Eliminación de Datos (Meta Callback)",
            "Status da Solicitação de Exclusão de Dados (Meta Callback)",
            "Data Deletion Request Status Lookup (Meta Callback)",
          )}
        </h2>
        <p className="text-xs sm:text-sm text-slate-600 !mt-1.5">
          {tr(
            "Si solicitaste la eliminación desde Meta / Facebook / Instagram, ingresa o verifica aquí tu código de confirmación:",
            "Se você solicitou a exclusão pela Meta / Facebook / Instagram, consulte aqui seu código de confirmação:",
            "If you requested deletion from Meta / Facebook / Instagram, verify your confirmation code status below:",
          )}
        </p>
        <form
          className="mt-3 flex flex-col sm:flex-row gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void lookupCode(inputCode);
          }}
        >
          <input
            type="text"
            value={inputCode}
            onChange={(e) => setInputCode(e.target.value)}
            placeholder="capi_del_..."
            className="flex-1 h-9 rounded-lg border border-slate-300 bg-white px-3 text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <button
            type="submit"
            disabled={loading || !inputCode.trim()}
            className="h-9 px-4 rounded-lg bg-blue-600 text-white text-xs sm:text-sm font-semibold hover:bg-blue-700 disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
          >
            {loading ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />}
            {tr("Consultar estado", "Consultar status", "Check status")}
          </button>
        </form>

        {result && (
          <div className="mt-4 rounded-lg border border-emerald-200 bg-white p-4 text-xs sm:text-sm space-y-1.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="font-mono font-semibold text-slate-900">{result.confirmation_code}</span>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                  result.status === "completed"
                    ? "bg-emerald-100 text-emerald-800"
                    : result.status === "failed"
                      ? "bg-amber-100 text-amber-800"
                      : "bg-blue-100 text-blue-800"
                }`}
              >
                {result.status === "completed" ? (
                  <CheckCircle2 className="size-3.5" />
                ) : (
                  <Clock className="size-3.5" />
                )}
                {statusLabel}
              </span>
            </div>
            {result.requested_at && (
              <p className="!mt-1 text-slate-600">
                <strong>{tr("Recibida:", "Recebida:", "Requested:")}</strong>{" "}
                {new Date(result.requested_at).toLocaleString()}
              </p>
            )}
            {result.completed_at && (
              <p className="!mt-0.5 text-slate-600">
                <strong>{tr("Completada:", "Concluída:", "Completed:")}</strong>{" "}
                {new Date(result.completed_at).toLocaleString()}
              </p>
            )}
            <p className="!mt-1.5 text-slate-600">
              {tr(
                "Los tokens de acceso de Meta y las vinculaciones asociadas a esta solicitud han sido revocados y eliminados de nuestros sistemas.",
                "Os tokens de acesso da Meta e as vinculações associadas a esta solicitação foram revogados e removidos dos nossos sistemas.",
                "Meta access tokens and account links associated with this request have been revoked and removed from our systems.",
              )}
            </p>
          </div>
        )}

        {notFound && !loading && (
          <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs sm:text-sm text-amber-900 flex items-start gap-2">
            <AlertCircle className="size-4 shrink-0 mt-0.5 text-amber-600" />
            <span>
              {tr(
                "No encontramos una solicitud registrada con ese código. Verifica el código recibido de Meta o escríbenos a privacidade@capiconversa.com.",
                "Não encontramos nenhuma solicitação registrada com esse código. Verifique o código recebido da Meta ou escreva para privacidade@capiconversa.com.",
                "No data deletion request was found for that confirmation code. Please verify the code from Meta or email privacidade@capiconversa.com.",
              )}
            </span>
          </div>
        )}
      </section>

      <section>
        <h2>1. Compromiso con el Derecho de Supresión</h2>
        <p>
          En <strong>{BRAND_NAME}</strong> respetamos plenamente el derecho a la privacidad, la autodeterminación informativa y el derecho de supresión (derecho al olvido) de nuestros usuarios y de los contactos gestionados en la Plataforma.
        </p>
        <p>
          En estricto cumplimiento de las directrices para desarrolladores de <strong>Meta Platforms, Inc. (Meta)</strong>, ponemos a su disposición múltiples mecanismos inmediatos y transparentes para revocar el acceso a sus cuentas y solicitar el borrado permanente de cualquier dato procesado a través de nuestras integraciones oficiales con <strong>WhatsApp Business Platform</strong>, Facebook Messenger e Instagram Direct.
        </p>
      </section>

      <section>
        <h2>2. Mecanismos para Desvincular sus Canales y Eliminar Datos</h2>

        <h3>Opción A: Desvinculación Directa desde su Teléfono (Modo Coexistencia WhatsApp)</h3>
        <p>
          Si vinculó su cuenta mediante la modalidad de coexistencia oficial con la aplicación móvil de WhatsApp Business:
        </p>
        <ol>
          <li>Abra la aplicación <strong>WhatsApp Business</strong> en su teléfono inteligente (Android o iOS).</li>
          <li>Diríjase a <strong>Ajustes</strong> (o Configuración) &gt; <strong>Cuenta</strong>.</li>
          <li>Seleccione la opción <strong>Plataforma de WhatsApp Business</strong> (o Aplicaciones vinculadas).</li>
          <li>Localice y pulse sobre <strong>{BRAND_NAME}</strong>.</li>
          <li>Seleccione <strong>Desconectar</strong> y confirme la acción.</li>
        </ol>
        <p className="text-sm text-muted-foreground mt-2">
          <em>Efecto inmediato:</em> Meta revocará automáticamente los permisos de envío y recepción a través de nuestra integración en la nube, dejando su teléfono como el único gestor de la línea sin afectar sus chats locales.
        </p>

        <h3>Opción B: Desconexión Inmediata desde el Panel de {BRAND_NAME}</h3>
        <ol>
          <li>Inicie sesión con su cuenta en {BRAND_NAME} y diríjase al módulo de <strong>Conexión</strong> (o Canales).</li>
          <li>Localice la tarjeta de su línea de <strong>WhatsApp Business</strong> (o canal de Meta correspondiente).</li>
          <li>Haga clic en el botón <strong>Desconectar</strong>.</li>
        </ol>
        <p className="text-sm text-muted-foreground mt-2">
          <em>Efecto inmediato:</em> Nuestro sistema destruye inmediatamente los tokens de acceso activo (Access Tokens), remueve la suscripción del Webhook en Meta y detiene todo flujo de datos hacia nuestros servidores.
        </p>

        <h3>Opción C: Revocación de Permisos desde su Cuenta de Facebook / Meta</h3>
        <p>
          Usted puede revocar la autorización de la aplicación directamente desde el panel de seguridad de Meta:
        </p>
        <ol>
          <li>
            Inicie sesión en su cuenta de Facebook y acceda a{" "}
            <a
              href="https://www.facebook.com/settings?tab=applications"
              target="_blank"
              rel="noopener noreferrer"
              className="text-primary hover:underline font-medium"
            >
              Configuración y Privacidad &gt; Configuración &gt; Apps y sitios web
            </a>.
          </li>
          <li>En la lista de aplicaciones autorizadas, busque <strong>{BRAND_NAME}</strong>.</li>
          <li>Haga clic en <strong>Eliminar</strong> o <strong>Revocar acceso</strong>.</li>
        </ol>

        <h3>Opción D: Solicitud Formal de Eliminación Total por Correo Electrónico</h3>
        <p>
          Si desea que eliminemos no solo los accesos, sino también la totalidad de los datos históricos de leads, mensajes, archivos multimedia y registros almacenados en nuestros servidores:
        </p>
        <ul>
          <li>
            Envíe un correo electrónico a nuestro departamento de soporte y privacidad:{" "}
            <a href={`mailto:${PRIVACY_EMAIL}`} className="text-primary hover:underline font-medium">
              {PRIVACY_EMAIL}
            </a>{" "}
            (soporte general:{" "}
            <a href={`mailto:${SUPPORT_EMAIL}`} className="text-primary hover:underline font-medium">
              {SUPPORT_EMAIL}
            </a>
            ).
          </li>
          <li><strong>Asunto:</strong> Solicitud de Eliminación Definitiva de Datos - Meta / WhatsApp.</li>
          <li>
            <strong>Datos a incluir:</strong> Correo electrónico asociado a su cuenta de {BRAND_NAME}, nombre de la empresa y el número de teléfono de WhatsApp Business registrado (con código de país).
          </li>
        </ul>
      </section>

      <section>
        <h2>3. Datos Específicos que se Eliminan</h2>
        <p>
          Al procesar una solicitud de eliminación o cancelarse definitivamente una cuenta, se suprimen de manera irreversible:
        </p>
        <ul>
          <li>Identificadores de cuenta de Meta (WABA ID, Phone Number ID, App Scoped IDs).</li>
          <li>Tokens de acceso y claves criptográficas de autenticación de la integración.</li>
          <li>Historial completo de conversaciones, mensajes entrantes y salientes de WhatsApp.</li>
          <li>Archivos multimedia almacenados (fotos, audios, notas de voz, documentos PDF).</li>
          <li>Información de contactos, leads, notas internas y etapas del tablero Kanban.</li>
          <li>Datos de perfil de los operadores y usuarios registrados bajo la organización.</li>
        </ul>
      </section>

      <section>
        <h2>4. Plazos de Procesamiento y Protocolo de Seguridad</h2>
        <ul>
          <li><strong>Acuse de recibo:</strong> Confirmaremos la recepción de su solicitud por correo electrónico en un plazo máximo de <strong>48 horas hábiles</strong>.</li>
          <li><strong>Eliminación definitiva en bases de datos activas:</strong> El borrado completo se ejecuta en un plazo no mayor a <strong>30 días naturales</strong> a partir de la confirmación.</li>
          <li><strong>Copias de respaldo de seguridad (Backups):</strong> Los respaldos cifrados se sobrescriben de manera automática en ciclos normales de rotación en un período máximo de 90 días, sin que dichos datos sean restaurados para uso operativo.</li>
        </ul>
      </section>

      <section>
        <h2>5. Datos Excluidos de Eliminación Inmediata</h2>
        <p>
          De conformidad con la legislación aplicable, {BRAND_NAME} únicamente conservará registros mínimos indispensables de naturaleza fiscal, contable y contractual (por ejemplo, facturas emitidas por la suscripción al software) durante los plazos legalmente obligatorios, sin incluir en ningún caso el contenido de conversaciones ni datos de terceros.
        </p>
      </section>

      <section>
        <h2>6. Datos de Contacto del Responsable</h2>
        <p>
          Para cualquier consulta relativa a la protección de datos personales o seguimiento de una solicitud de eliminación:
        </p>
        <p className="mt-2 text-sm bg-muted/40 p-4 rounded-lg border">
          <strong>Entidad Responsable:</strong> {LEGAL_ENTITY}<br />
          <strong>Servicio:</strong> {BRAND_NAME}<br />
          <strong>Correo Electrónico de Privacidad:</strong>{" "}
          <a href={`mailto:${PRIVACY_EMAIL}`} className="text-primary hover:underline font-medium">
            {PRIVACY_EMAIL}
          </a><br />
          <strong>Sitio Web Oficial:</strong>{" "}
          <a href={SITE_URL} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline font-medium">
            {SITE_URL}
          </a>
        </p>
      </section>
    </LegalShell>
  );
}
