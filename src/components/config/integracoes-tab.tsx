import { MetaCapiCard } from "./meta-capi-card";
import { McpAiGatewayCard } from "./mcp-ai-gateway-card";
import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { listApiTokens, createApiToken, revokeApiToken } from "@/lib/integrations.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { toast } from "sonner";
import { Copy, KeyRound, Loader2, Trash2, Code2 } from "lucide-react";
import { useLanguage } from "@/lib/i18n/context";
import { useConfirmDialog } from "@/components/ui/confirm-dialog";

function Passos({ itens }: { itens: React.ReactNode[] }) {
  return (
    <ol className="space-y-2 text-xs mt-3">
      {itens.map((t, i) => (
        <li key={i} className="flex gap-2">
          <span className="shrink-0 size-5 rounded-full bg-primary/10 text-primary text-[11px] font-semibold grid place-items-center mt-0.5">{i + 1}</span>
          <span className="min-w-0 leading-relaxed text-muted-foreground">{t}</span>
        </li>
      ))}
    </ol>
  );
}


type Token = { id: string; label: string; token_prefix?: string | null; revogado: boolean; created_at: string };

export function IntegracoesTab() {
  const { tr } = useLanguage();
  const { confirm: confirmDialog, ConfirmModal } = useConfirmDialog();
  const list = useServerFn(listApiTokens);
  const create = useServerFn(createApiToken);
  const revoke = useServerFn(revokeApiToken);
  const [tokens, setTokens] = useState<Token[]>([]);
  const [label, setLabel] = useState("");
  const [lastPlainToken, setLastPlainToken] = useState<string | null>(null);
  const [lastPlainTokenId, setLastPlainTokenId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  async function refresh() {
    setLoading(true);
    try { setTokens(((await list()) as Token[]) ?? []); } finally { setLoading(false); }
  }
  useEffect(() => { refresh(); }, []);

  const activeToken = useMemo(() => lastPlainToken ?? "SEU_TOKEN", [lastPlainToken]);
  const origin = typeof window !== "undefined" ? window.location.origin : "https://capiconversa.com";
  const endpoint = `${origin}/api/public/lead-capture`;

  async function handleCreate() {
    if (!label.trim()) {
      toast.error(tr("Ponle un nombre al token", "Dê um nome ao token", "Give the token a name"));
      return;
    }
    setSaving(true);
    try {
      const created: any = await create({ data: { label: label.trim(), scopes: ["leads:capture"] } });
      if (created?.plainToken) {
        setLastPlainToken(created.plainToken);
        setLastPlainTokenId(created?.id ?? null);
      }
      setLabel("");
      toast.success(tr("Token creado", "Token criado", "Token created"));
      await refresh();
    } catch (e: any) { toast.error(e?.message ?? tr("Error al crear el token", "Falha", "Failed")); }
    finally { setSaving(false); }
  }

  async function handleRevoke(id: string) {
    const ok = await confirmDialog({
      title: tr("¿Revocar este token?", "Revogar este token?", "Revoke this token?"),
      description: tr(
        "Los sitios web e integraciones que lo usen dejarán de funcionar de inmediato.",
        "Sites e integrações que o usam vão parar de funcionar.",
        "Websites and integrations using it will stop working immediately.",
      ),
      confirmLabel: tr("Revocar", "Revogar", "Revoke"),
      destructive: true,
    });
    if (!ok) return;
    try {
      await revoke({ data: { id } });
      if (id === lastPlainTokenId) {
        setLastPlainToken(null);
        setLastPlainTokenId(null);
      }
      toast.success(tr("Token revocado", "Token revogado", "Token revoked"));
      refresh();
    } catch (e: any) { toast.error(e?.message ?? tr("Error al revocar el token", "Falha", "Failed")); }
  }

  function copy(text: string) {
    navigator.clipboard
      .writeText(text)
      .then(() => toast.success(tr("Copiado", "Copiado", "Copied")))
      .catch(() => toast.error(tr("No se pudo copiar", "Não foi possível copiar", "Could not copy")));
  }

  const snippetHtml = `<!-- Capiconversa — Captura de leads (cole antes de </body>) -->
<script>
(function(){
  var TOKEN = "${activeToken}";
  var ENDPOINT = "${endpoint}";
  var p = new URLSearchParams(location.search);
  var t = {
    utm_source: p.get("utm_source"), utm_medium: p.get("utm_medium"),
    utm_campaign: p.get("utm_campaign"), utm_term: p.get("utm_term"),
    utm_content: p.get("utm_content"),
    gclid: p.get("gclid"), fbclid: p.get("fbclid"),
    referrer: document.referrer, first_page: location.href
  };
  try { sessionStorage.setItem("capiversa_track", JSON.stringify(t)); } catch(e){}

  // Marque seus formulários com data-capiversa-form e inputs com name="numero" e name="nome"
  document.addEventListener("submit", function(ev){
    var f = ev.target;
    if (!f || !f.matches || !f.matches("[data-capiversa-form]")) return;
    ev.preventDefault();
    var data = new FormData(f);
    var body = Object.assign({ company_token: TOKEN,
      numero: (data.get("numero")||"").toString(),
      nome: (data.get("nome")||"").toString(),
      mensagem: (data.get("mensagem")||"").toString()
    }, (function(){ try { return JSON.parse(sessionStorage.getItem("capiversa_track")||"{}"); } catch(e){ return {}; } })());
    fetch(ENDPOINT, { method:"POST", headers:{ "Content-Type":"application/json" }, body: JSON.stringify(body) })
      .then(function(r){ if(r.ok){ f.reset(); (f.dataset.capiversaRedirect ? location.href = f.dataset.capiversaRedirect : alert("Recebemos seu contato!")); } else { alert("Erro ao enviar. Tente novamente."); } })
      .catch(function(){ alert("Erro ao enviar. Verifique sua conexão e tente novamente."); });
  });
})();
</script>`;

  const snippetForm = `<form data-capiversa-form data-capiversa-redirect="/obrigado">
  <input name="nome" placeholder="Seu nome" required />
  <input name="numero" placeholder="Seu WhatsApp (com DDD)" required />
  <textarea name="mensagem" placeholder="Como podemos ajudar?"></textarea>
  <button type="submit">Enviar</button>
</form>`;

  const snippetCurl = `curl -X POST ${endpoint} \\
  -H "Content-Type: application/json" \\
  -d '{
    "company_token": "${activeToken}",
    "numero": "5511999999999",
    "nome": "João",
    "utm_source": "google",
    "utm_campaign": "black-friday"
  }'`;

  const snippetWaLink = `https://wa.me/SEUNUMERO?text=${encodeURIComponent("Olá! [utm_source=instagram&utm_campaign=lancamento] Quero saber mais.")}`;

  const copyLabel = tr("Copiar", "Copiar", "Copy");

  return (
    <div className="space-y-4 min-w-0">
      {ConfirmModal}
      <McpAiGatewayCard onTokenChange={() => void refresh()} />
      <div className="grid gap-4 xl:grid-cols-2 min-w-0">

      <Card className="min-w-0 overflow-hidden">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base sm:text-lg">
            <KeyRound className="size-4" /> {tr("Tokens de API", "Tokens de API", "API Tokens")}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 min-w-0">
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="flex-1 min-w-0">
              <Label htmlFor="new-api-token-label">{tr("Nuevo token", "Novo token", "New token")}</Label>
              <Input
                id="new-api-token-label"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder={tr("Ej.: Sitio principal", "Ex: Site principal", "e.g. Main website")}
              />
            </div>
            <Button type="button" onClick={handleCreate} disabled={saving} className="sm:self-end w-full sm:w-auto">
              {saving ? <Loader2 className="size-4 animate-spin" /> : tr("Crear", "Criar", "Create")}
            </Button>
          </div>


          {loading ? (
            <div className="text-sm text-muted-foreground">{tr("Cargando...", "Carregando...", "Loading...")}</div>
          ) : tokens.length === 0 ? (
            <div className="text-sm text-muted-foreground">
              {tr("Aún no has creado ningún token.", "Nenhum token criado ainda.", "No tokens created yet.")}
            </div>
          ) : (
            <div className="space-y-2">
              {tokens.map((t) => (
                <div key={t.id} className={`rounded-lg border p-3 ${t.revogado ? "opacity-60" : ""}`}>
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold truncate">
                        {t.label}{" "}
                        {t.revogado && (
                          <span className="text-xs text-red-600">
                            {tr("(revocado)", "(revogado)", "(revoked)")}
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-muted-foreground font-mono truncate">{t.token_prefix ? `${t.token_prefix}••••••••` : "azp_••••"}</div>
                    </div>
                    <div className="flex gap-1 shrink-0">
                      {!t.revogado && lastPlainToken && (lastPlainTokenId === null || t.id === lastPlainTokenId) && (
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          onClick={() => copy(lastPlainToken)}
                          title={copyLabel}
                          aria-label={tr(`Copiar token ${t.label}`, `Copiar token ${t.label}`, `Copy token ${t.label}`)}
                        >
                          <Copy className="size-4" />
                        </Button>
                      )}
                      {!t.revogado && (
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          onClick={() => handleRevoke(t.id)}
                          title={tr("Revocar", "Revogar", "Revoke")}
                          aria-label={tr(`Revocar token ${t.label}`, `Revogar token ${t.label}`, `Revoke token ${t.label}`)}
                        >
                          <Trash2 className="size-4 text-red-600" />
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            {tr(
              "Cada token identifica el origen de los leads. Guárdalo en secreto: quien tenga el token puede crear leads en tu cuenta.",
              "Cada token identifica a origem dos leads. Guarde em segredo — quem tiver o token pode criar leads na sua conta.",
              "Each token identifies the lead source. Keep it secret — anyone with the token can create leads in your account.",
            )}
          </p>
          <Passos itens={[
            <>
              {tr("Escribe un nombre que identifique el origen (ej.: “Sitio principal”, “Make – Meta Ads”) y haz clic en ", "Escreva um nome que identifique a origem (ex.: “Site principal”, “Make – Meta Ads”) e clique em ", "Enter a name identifying the source (e.g. “Main website”, “Make – Meta Ads”) and click ")}
              <strong>{tr("Crear", "Criar", "Create")}</strong>.
            </>,
            <>
              {tr("Copia el token generado (comienza con ", "Copie o token gerado (começa com ", "Copy the generated token (starts with ")}
              <code>azp_</code>
              {tr(") y guárdalo en un lugar seguro: se usará en las integraciones del panel.", ") e guarde em local seguro — ele será usado nas integrações ao lado.", ") and store it safely — it will be used in the integrations on the right.")}
            </>,
            <>
              {tr("Si un token se filtra, haz clic en la papelera para ", "Se um token vazar, clique na lixeira para ", "If a token leaks, click the trash icon to ")}
              <strong>{tr("revocar", "revogar", "revoke")}</strong>
              {tr(" y crea otro.", " e crie outro.", " it and create a new one.")}
            </>,
          ]} />
        </CardContent>
      </Card>

      <Card className="min-w-0 overflow-hidden">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base sm:text-lg">
            <Code2 className="size-4" /> {tr("Captura de leads en tu sitio", "Captura de leads no seu site", "Website lead capture")}
          </CardTitle>
        </CardHeader>
        <CardContent className="min-w-0">
          <Tabs defaultValue="script" className="min-w-0">
            <TabsList className="w-full max-w-full justify-start overflow-x-auto no-scrollbar flex-nowrap">

              <TabsTrigger value="script">{tr("Script", "Script", "Script")}</TabsTrigger>
              <TabsTrigger value="form">{tr("Formulario", "Formulário", "Form")}</TabsTrigger>
              <TabsTrigger value="meta">Meta Ads & CAPI</TabsTrigger>
              <TabsTrigger value="curl">API (cURL)</TabsTrigger>
              <TabsTrigger value="wa">{tr("Enlace WhatsApp", "Link WhatsApp", "WhatsApp Link")}</TabsTrigger>

            </TabsList>
            <TabsContent value="script" className="mt-3">
              <SnippetBox code={snippetHtml} onCopy={() => copy(snippetHtml)} copyLabel={copyLabel} />
              <p className="text-xs text-muted-foreground mt-2">
                {tr(
                  "Captura UTMs, gclid, fbclid, referrer y página de entrada automáticamente.",
                  "Captura UTMs, gclid, fbclid, referrer e página de entrada automaticamente.",
                  "Automatically captures UTMs, gclid, fbclid, referrer, and landing page.",
                )}
              </p>
              <Passos itens={[
                <>
                  {tr("Copia el script de arriba y pégalo antes de ", "Copie o script acima e cole antes de ", "Copy the script above and paste it before ")}
                  <code>&lt;/body&gt;</code>
                  {tr(" en todas las páginas del sitio (en WordPress: plugin de scripts en el pie o editor de temas).", " em todas as páginas do site (no WordPress: plugin de scripts no rodapé ou editor de tema).", " on all site pages (WordPress: footer scripts plugin or theme editor).")}
                </>,
                <>
                  {tr("Marca tu formulario con ", "Marque seu formulário com ", "Mark your form with ")}
                  <code>data-capiversa-form</code>
                  {tr(" y usa los campos ", " e use os campos ", " and use fields ")}
                  <code>nome</code>
                  {tr(" y ", " e ", " and ")}
                  <code>numero</code>
                  {tr(" (opcional: ", " (opcional: ", " (optional: ")}
                  <code>mensagem</code>).
                </>,
                <>
                  {tr("Publica, envía una prueba desde tu sitio y verifica el lead en ", "Publique, envie um teste pelo próprio site e confira o lead no ", "Publish, submit a test from your site, and check the lead in ")}
                  <strong>{tr("CRM → Kanban Comercial", "CRM → Kanban Comercial", "CRM → Sales Kanban")}</strong>.
                </>,
              ]} />
            </TabsContent>
            <TabsContent value="form" className="mt-3">
              <SnippetBox code={snippetForm} onCopy={() => copy(snippetForm)} copyLabel={copyLabel} />
              <p className="text-xs text-muted-foreground mt-2">
                {tr("Marca con ", "Marque com ", "Mark with ")}
                <code>data-capiversa-form</code>
                {tr(" y usa los campos ", " e use os campos ", " and use fields ")}
                <code>nome</code>, <code>numero</code>, <code>mensagem</code>.
              </p>
              <Passos itens={[
                <>
                  {tr("Asegúrate de que el ", "Garanta que o ", "Make sure the ")}
                  <strong>Script</strong>
                  {tr(" (pestaña anterior) ya esté instalado en el sitio: es quien envía los datos.", " (aba anterior) já está instalado no site — é ele quem envia os dados.", " (previous tab) is already installed on the site — it sends the data.")}
                </>,
                <>
                  {tr("Usa el HTML de ejemplo o adapta tu formulario manteniendo el atributo ", "Use o HTML de exemplo ou adapte o seu formulário mantendo o atributo ", "Use the sample HTML or adapt your form keeping the ")}
                  <code>data-capiversa-form</code>
                  {tr(" y los ", " e os ", " attribute and field ")}
                  <code>name</code>
                  {tr(" de los campos.", " dos campos.", " names.")}
                </>,
                <>
                  {tr("Opcional: agrega ", "Opcional: adicione ", "Optional: add ")}
                  <code>data-capiversa-redirect="/obrigado"</code>
                  {tr(" para redirigir al visitante a una página de agradecimiento.", " para levar o visitante a uma página de agradecimento.", " to redirect visitors to a thank-you page.")}
                </>,
                <>
                  {tr("Envía una prueba y mira aparecer el lead en ", "Envie um teste e veja o lead aparecer no ", "Submit a test and watch the lead appear in ")}
                  <strong>{tr("CRM → Kanban Comercial", "CRM → Kanban Comercial", "CRM → Sales Kanban")}</strong>.
                </>,
              ]} />
            </TabsContent>
            <TabsContent value="curl" className="mt-3">
              <SnippetBox code={snippetCurl} onCopy={() => copy(snippetCurl)} copyLabel={copyLabel} />
              <p className="text-xs text-muted-foreground mt-2">
                {tr(
                  "Úsalo directo desde tu backend o integración (Zapier, Make, n8n).",
                  "Use direto do seu backend ou integração (Zapier, Make, n8n).",
                  "Use directly from your backend or integration (Zapier, Make, n8n).",
                )}
              </p>
              <Passos itens={[
                <>
                  {tr("Crea un ", "Crie um ", "Create an ")}
                  <strong>{tr("Token de API", "Token de API", "API Token")}</strong>
                  {tr(" en la tarjeta de al lado y copia el valor.", " no cartão ao lado e copie o valor.", " in the card next door and copy its value.")}
                </>,
                <>
                  {tr("Haz un ", "Faça um ", "Send a ")}
                  <strong>POST</strong>
                  {tr(" a la URL con ", " para a URL com ", " to the URL with ")}
                  <code>company_token</code>, <code>numero</code>
                  {tr(" y ", " e ", " and ")}
                  <code>nome</code>
                  {tr(" (los demás campos son opcionales).", " (demais campos são opcionais).", " (other fields are optional).")}
                </>,
                <>
                  {tr("Funciona en Zapier (", "Funciona no Zapier (", "Works in Zapier (")}
                  <em>Webhooks → POST</em>
                  {tr("), Make (", "), Make (", "), Make (")}
                  <em>HTTP → Make a request</em>
                  {tr("), n8n (", "), n8n (", "), n8n (")}
                  <em>HTTP Request</em>
                  {tr(") o en tu backend.", ") ou no seu backend.", ") or your backend.")}
                </>,
                <>
                  {tr("Confirma la respuesta ", "Confirme o retorno ", "Confirm HTTP ")}
                  <code>200</code>
                  {tr(" y revisa el lead en ", " e veja o lead no ", " and check the lead in ")}
                  <strong>{tr("CRM → Kanban Comercial", "CRM → Kanban Comercial", "CRM → Sales Kanban")}</strong>.
                </>,
              ]} />
            </TabsContent>
            <TabsContent value="wa" className="mt-3">
              <SnippetBox code={snippetWaLink} onCopy={() => copy(snippetWaLink)} copyLabel={copyLabel} />
              <p className="text-xs text-muted-foreground mt-2">
                {tr(
                  "Las UTMs en el texto (entre corchetes) se leen cuando el lead llega por WhatsApp.",
                  "UTMs no texto (entre colchetes) são lidas quando o lead chega no WhatsApp.",
                  "UTMs in the text (in brackets) are parsed when the lead arrives on WhatsApp.",
                )}
              </p>
              <Passos itens={[
                <>
                  {tr("Cambia ", "Troque ", "Replace ")}
                  <code>SEUNUMERO</code>
                  {tr(" por el número con código de país (ej.: 5511999999999).", " pelo número com DDI (ex.: 5511999999999).", " with the number including country code (e.g. 5511999999999).")}
                </>,
                <>
                  {tr("Ajusta el mensaje y las UTMs entre corchetes (", "Ajuste a mensagem e as UTMs entre colchetes (", "Adjust the message and bracketed UTMs (")}
                  <code>utm_source</code>, <code>utm_campaign</code>).
                </>,
                <>
                  {tr(
                    "Usa el enlace en el anuncio, la bio o el botón del sitio: el origen queda registrado en la ficha del lead en el CRM.",
                    "Use o link no anúncio, na bio ou no botão do site — a origem fica registrada na ficha do lead no CRM.",
                    "Use the link in your ad, bio, or website button — the source is saved on the lead card in the CRM.",
                  )}
                </>,
              ]} />
            </TabsContent>
            <TabsContent value="meta" className="mt-3 space-y-4">
              <MetaCapiCard />
              <div className="rounded-lg border border-border p-4 bg-muted/20">
                <h4 className="text-xs font-semibold mb-2">
                  {tr("Webhook de Formularios Nativos (Meta Lead Ads)", "Webhook de Formulários Nativos (Meta Lead Ads)", "Native Forms Webhook (Meta Lead Ads)")}
                </h4>
                <SnippetBox code={origin + "/api/public/meta-leads-webhook"} onCopy={() => copy(origin + "/api/public/meta-leads-webhook")} copyLabel={copyLabel} />
                <p className="text-xs text-muted-foreground mt-2">
                  {tr(
                    "Usa esta URL como Webhook en la configuración de tu App en Meta (campo 'leadgen'). El Token de Verificación predeterminado es ",
                    "Use esta URL como Webhook nas configurações do seu App na Meta (campo 'leadgen'). O Token de Verificação padrão é ",
                    "Use this URL as the Webhook in your Meta App settings ('leadgen' field). The default Verify Token is ",
                  )}
                  <code>capiconversa_meta_verify_2026</code>.
                </p>
                <Passos itens={[
                  <>
                    {tr("Entra en ", "Acesse ", "Go to ")}
                    <strong>developers.facebook.com</strong>
                    {tr(", abre (o crea) una App tipo Empresa y agrega el producto ", ", abra (ou crie) um App do tipo Empresa e adicione o produto ", ", open (or create) a Business App and add the ")}
                    <strong>Webhooks</strong>
                    {tr(" (objeto ", " (objeto ", " product (")}
                    <em>Page</em>).
                  </>,
                  <>
                    {tr("En ", "Em ", "In ")}
                    <strong>Callback URL</strong>
                    {tr(" pega la URL de arriba; en ", " cole a URL acima; em ", " paste the URL above; in ")}
                    <strong>Verify Token</strong>
                    {tr(" ingresa ", " informe ", " enter ")}
                    <code>capiconversa_meta_verify_2026</code>
                    {tr(" y guarda.", " e salve.", " and save.")}
                  </>,
                  <>
                    {tr("Suscríbete al campo ", "Assine o campo ", "Subscribe to ")}
                    <code>leadgen</code>
                    {tr(" y solicita los permisos ", " e solicite as permissões ", " and request permissions ")}
                    <code>leads_retrieval</code>, <code>pages_show_list</code>
                    {tr(" y ", " e ", " and ")}
                    <code>pages_manage_metadata</code>.
                  </>,
                  <>
                    {tr("Conecta la página y prueba con la herramienta ", "Conecte a página e teste pelo ", "Connect the page and test with Meta's ")}
                    <strong>Lead Ads Testing Tool</strong>
                    {tr(" de Meta.", " da Meta.", ".")}
                  </>,
                ]} />
                <p className="text-xs text-muted-foreground mt-3">
                  {tr("¿Lo prefieres sin código? Usa la pestaña ", "Prefere sem código? Use a aba ", "Prefer no-code? Use the ")}
                  <strong>API (cURL)</strong>
                  {tr(" con Make (", " com o Make (", " tab with Make (")}
                  <em>Facebook Lead Ads → Watch Leads</em> + <em>HTTP → Make a request</em>
                  {tr(" apuntando a la URL de captura).", " apontando para a URL de captura).", " pointing to the capture URL).")}
                </p>
              </div>
            </TabsContent>

          </Tabs>
        </CardContent>
      </Card>
      </div>
    </div>
  );

}

function SnippetBox({ code, onCopy, copyLabel }: { code: string; onCopy: () => void; copyLabel: string }) {
  return (
    <div className="relative min-w-0">
      <pre className="text-[10px] sm:text-[11px] leading-relaxed bg-slate-900 text-slate-100 p-3 pt-10 sm:pt-3 rounded-lg overflow-x-auto max-w-full max-h-[320px] whitespace-pre">{code}</pre>
      <Button type="button" size="sm" variant="secondary" className="absolute top-2 right-2 h-7" onClick={onCopy}>
        <Copy className="size-3 mr-1" /> {copyLabel}
      </Button>
    </div>
  );
}
