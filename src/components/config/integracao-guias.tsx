import { useMemo } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { toast } from "sonner";
import { Copy, BookOpen, Globe, Zap, Webhook, KeyRound, Facebook, Link2, Calendar, MessageCircle } from "lucide-react";
import { useLanguage } from "@/lib/i18n/context";

function Code({ children, onCopy, copyLabel }: { children: string; onCopy: (text: string) => void; copyLabel: string }) {
  return (
    <div className="relative min-w-0">
      <pre className="text-[10px] sm:text-[11px] leading-relaxed bg-slate-900 text-slate-100 p-3 pt-9 sm:pt-3 rounded-lg overflow-x-auto max-w-full whitespace-pre">{children}</pre>
      <Button type="button" size="sm" variant="secondary" className="absolute top-2 right-2 h-7" onClick={() => onCopy(children)}>
        <Copy className="size-3 mr-1" /> {copyLabel}
      </Button>
    </div>
  );
}

function Passos({ itens }: { itens: React.ReactNode[] }) {
  return (
    <ol className="space-y-2 text-sm">
      {itens.map((t, i) => (
        <li key={i} className="flex gap-2">
          <span className="shrink-0 size-5 rounded-full bg-primary/10 text-primary text-[11px] font-semibold grid place-items-center mt-0.5">{i + 1}</span>
          <span className="min-w-0 leading-relaxed">{t}</span>
        </li>
      ))}
    </ol>
  );
}

function Guia({
  value, icon, titulo, resumo, nivel, children,
}: { value: string; icon: any; titulo: string; resumo: string; nivel: string; children: React.ReactNode }) {
  const Icon = icon;
  return (
    <AccordionItem value={value} className="border rounded-xl px-4 bg-card">
      <AccordionTrigger className="hover:no-underline py-4">
        <div className="flex items-start gap-3 text-left min-w-0">
          <span className="shrink-0 size-9 rounded-lg bg-primary/10 text-primary grid place-items-center"><Icon className="size-4" /></span>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-semibold">{titulo}</span>
              <Badge variant="secondary" className="text-[10px]">{nivel}</Badge>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">{resumo}</p>
          </div>
        </div>
      </AccordionTrigger>
      <AccordionContent className="pb-5 space-y-3">{children}</AccordionContent>
    </AccordionItem>
  );
}

export function IntegracaoGuias() {
  const { tr } = useLanguage();
  const origin = typeof window !== "undefined" ? window.location.origin : "https://capiconversa.com";
  const leadCapture = `${origin}/api/public/lead-capture`;
  const metaWebhook = `${origin}/api/public/meta-leads-webhook`;
  const copyLabel = tr("Copiar", "Copiar", "Copy");

  function handleCopy(text: string) {
    navigator.clipboard
      .writeText(text)
      .then(() => toast.success(tr("Copiado", "Copiado", "Copied")))
      .catch(() => toast.error(tr("No se pudo copiar", "Não foi possível copiar", "Could not copy")));
  }

  const bodyMake = useMemo(() => `{
  "company_token": "COLE_AQUI_SEU_TOKEN",
  "nome": "{{1.full_name}}",
  "numero": "{{1.phone_number}}",
  "email": "{{1.email}}",
  "mensagem": "Lead vindo do Meta Lead Ads",
  "utm_source": "meta-ads",
  "utm_campaign": "{{1.campaign_name}}"
}`, []);

  const lvlStart = tr("Empieza aquí", "Comece por aqui", "Start here");
  const lvlEasy = tr("Fácil", "Fácil", "Easy");
  const lvlMid = tr("Intermedio", "Intermediário", "Intermediate");
  const lvlAdv = tr("Avanzado", "Avançado", "Advanced");

  return (
    <div className="space-y-4">
      <Card className="p-4 flex items-start gap-3">
        <BookOpen className="size-5 text-primary shrink-0 mt-0.5" />
        <div className="text-sm">
          <p className="font-semibold">
            {tr("Centro de integraciones — paso a paso", "Central de integrações — passo a passo", "Integrations hub — step by step")}
          </p>
          <p className="text-muted-foreground text-xs mt-0.5">
            {tr(
              "Elige abajo el tipo de integración que quieres configurar. Cada guía va desde cero hasta la prueba final. Todos los leads recibidos entran automáticamente en ",
              "Escolha abaixo o tipo de integração que você quer fazer. Cada guia é completo, do zero ao teste final. Todos os leads recebidos entram automaticamente no ",
              "Choose the integration you want to set up below. Each guide walks you from start to final test. All incoming leads automatically enter ",
            )}
            <strong>{tr("CRM → Kanban Comercial", "CRM → Kanban Comercial", "CRM → Sales Kanban")}</strong>
            {tr(
              ", en la primera etapa del embudo y con un responsable asignado por la cola de distribución.",
              ", na primeira etapa do funil, já com um responsável definido pela fila de distribuição.",
              ", in the first funnel stage, already assigned via your distribution queue.",
            )}
          </p>
        </div>
      </Card>

      <Accordion type="single" collapsible className="space-y-3">
        {/* 1. Token */}
        <Guia
          value="token"
          icon={KeyRound}
          nivel={lvlStart}
          titulo={tr("1. Crear el Token de API", "1. Criar o Token de API", "1. Create an API Token")}
          resumo={tr(
            "Obligatorio para cualquier integración externa (sitio web, Make, Zapier, n8n).",
            "Obrigatório para qualquer integração externa (site, Make, Zapier, n8n).",
            "Required for any external integration (website, Make, Zapier, n8n).",
          )}
        >
          <Passos itens={[
            <>
              {tr("Abre ", "Abra ", "Open ")}
              <strong>{tr("Configuración → Integraciones", "Configurações → Integrações", "Settings → Integrations")}</strong>
              {tr(" (o el módulo ", " (ou o módulo ", " (or the ")}
              <strong>{tr("Integraciones", "Integrações", "Integrations")}</strong>
              {tr(" en el menú lateral).", " no menu lateral).", " module in the sidebar).")}
            </>,
            <>
              {tr("En la tarjeta ", "No cartão ", "In the ")}
              <strong>{tr("Tokens de API", "Tokens de API", "API Tokens")}</strong>
              {tr(" escribe un nombre que identifique el origen (ej.: “Sitio principal”, “Make – Meta Ads”).", " escreva um nome que identifique a origem (ex.: “Site principal”, “Make – Meta Ads”).", " card, enter a name for the source (e.g. “Main website”, “Make – Meta Ads”).")}
            </>,
            <>
              {tr("Haz clic en ", "Clique em ", "Click ")}
              <strong>{tr("Crear", "Criar", "Create")}</strong>
              {tr(". El token aparece en la lista justo abajo, empezando por ", ". O token aparece na lista logo abaixo, começando com ", ". The token appears in the list below, starting with ")}
              <code>azp_</code>.
            </>,
            <>
              {tr(
                "Haz clic en el ícono de copiar y guárdalo en un lugar seguro. Lo pegarás en los pasos siguientes.",
                "Clique no ícone de copiar e guarde em local seguro. Ele será colado nas próximas etapas.",
                "Click the copy icon and store it safely. You will paste it in the next steps.",
              )}
            </>,
            <>
              {tr("Si un token se filtra, haz clic en la papelera para ", "Se um token vazar, clique na lixeira para ", "If a token leaks, click the trash icon to ")}
              <strong>{tr("revocar", "revogar", "revoke")}</strong>
              {tr(" y crea otro: quien tenga el token puede crear leads en tu cuenta.", " e crie outro — quem tem o token pode criar leads na sua conta.", " it and create another — anyone with the token can create leads in your account.")}
            </>,
          ]} />
        </Guia>

        {/* 2. Site */}
        <Guia
          value="site"
          icon={Globe}
          nivel={lvlEasy}
          titulo={tr("2. Captura de leads en tu sitio", "2. Captura de leads no seu site", "2. Website lead capture")}
          resumo={tr(
            "Formulario del sitio enviando directo al CRM, con UTMs y origen del anuncio.",
            "Formulário do site enviando direto para o CRM, com UTMs e origem do anúncio.",
            "Website form sending leads straight to the CRM with UTMs and ad source.",
          )}
        >
          <Passos itens={[
            <>
              {tr("Copia el ", "Copie o ", "Copy the ")}
              <strong>Script</strong>
              {tr(" en la pestaña “Captura de leads en tu sitio” y pégalo antes de ", " na aba “Captura de leads no seu site” e cole antes do ", " from the “Website lead capture” tab and paste it before ")}
              <code>&lt;/body&gt;</code>
              {tr(" en todas las páginas (en WordPress: Apariencia → Editor de temas, o un plugin de scripts en el pie).", " de todas as páginas (no WordPress: Aparência → Editor de tema, ou um plugin de scripts no rodapé).", " on all pages (WordPress: Appearance → Theme Editor, or a footer scripts plugin).")}
            </>,
            <>
              {tr("En tu formulario, agrega el atributo ", "No seu formulário, adicione o atributo ", "On your form, add the attribute ")}
              <code>data-capiversa-form</code>
              {tr(" en la etiqueta ", " na tag ", " to the ")}
              <code>&lt;form&gt;</code>.
            </>,
            <>
              {tr("Renombra los campos a ", "Renomeie os campos para ", "Rename the fields to ")}
              <code>nome</code>, <code>numero</code>
              {tr(" y (opcional) ", " e (opcional) ", " and (optional) ")}
              <code>mensagem</code>.
            </>,
            <>
              {tr("Opcional: agrega ", "Opcional: adicione ", "Optional: add ")}
              <code>data-capiversa-redirect="/obrigado"</code>
              {tr(" para llevar al visitante a una página de agradecimiento.", " para levar o visitante a uma página de agradecimento.", " to redirect visitors to a thank-you page.")}
            </>,
            <>
              {tr("Publica, llena el formulario en tu sitio y revisa el lead en ", "Publique, preencha o formulário no próprio site e confira o lead no ", "Publish, submit the form on your site, and verify the lead in ")}
              <strong>{tr("CRM → Kanban Comercial", "CRM → Kanban Comercial", "CRM → Sales Kanban")}</strong>.
            </>,
          ]} />
          <p className="text-xs text-muted-foreground">
            {tr(
              "El script captura automáticamente utm_source, utm_medium, utm_campaign, gclid, fbclid, página de entrada y sitio de origen.",
              "O script captura sozinho utm_source, utm_medium, utm_campaign, gclid, fbclid, página de entrada e site de origem.",
              "The script automatically captures utm_source, utm_medium, utm_campaign, gclid, fbclid, landing page, and referrer.",
            )}
          </p>
        </Guia>

        {/* 3. Make */}
        <Guia
          value="make"
          icon={Zap}
          nivel={lvlMid}
          titulo={tr("3. Make.com (incluye Meta Lead Ads)", "3. Make.com (inclusive Meta Lead Ads)", "3. Make.com (including Meta Lead Ads)")}
          resumo={tr(
            "Formularios de Facebook/Instagram, Typeform, Google Sheets y similares enviando leads al CRM.",
            "Formulários do Facebook/Instagram, Typeform, Google Sheets e afins enviando leads ao CRM.",
            "Facebook/Instagram forms, Typeform, Google Sheets, and more sending leads to the CRM.",
          )}
        >
          <Passos itens={[
            <>
              {tr("En Make, crea un escenario y agrega el módulo de origen (ej.: ", "No Make, crie um cenário e adicione o módulo de origem (ex.: ", "In Make, create a scenario and add the source module (e.g. ")}
              <strong>Facebook Lead Ads → Watch Leads</strong>
              {tr(") conectando la página y el formulario.", ") conectando a página e o formulário.", ") connecting your page and form.")}
            </>,
            <>
              {tr("Agrega el segundo módulo: ", "Adicione o segundo módulo: ", "Add the second module: ")}
              <strong>HTTP → Make a request</strong>
              {tr(". (No uses “Webhook response”: solo responde, no envía.)", ". (Não use “Webhook response” — ele só responde, não envia.)", ". (Do not use “Webhook response” — it only replies, it does not send.)")}
            </>,
            <>
              {tr("En ", "Em ", "In ")}
              <strong>URL</strong>
              {tr(", pega: ", ", cole: ", ", paste: ")}
              <code className="break-all">{leadCapture}</code>
            </>,
            <>
              {tr("En ", "Em ", "In ")}
              <strong>Method</strong>
              {tr(", elige ", ", escolha ", ", choose ")}
              <strong>POST</strong>.
            </>,
            <>
              {tr("Selecciona ", "Marque ", "Select ")}
              <strong>Body type: Raw</strong>
              {tr(" y ", " e ", " and ")}
              <strong>Content type: JSON (application/json)</strong>.
            </>,
            <>
              {tr("En ", "Em ", "In ")}
              <strong>Request content</strong>
              {tr(", pega el JSON de abajo cambiando el token y mapeando los campos del módulo anterior.", ", cole o JSON abaixo trocando o token e mapeando os campos do módulo anterior.", ", paste the JSON below, replacing the token and mapping the fields from the previous module.")}
            </>,
            <>
              {tr("Haz clic en ", "Clique em ", "Click ")}
              <strong>Run once</strong>
              {tr(" y envía un lead de prueba con la herramienta de Meta (Lead Ads Testing Tool).", " e envie um lead de teste pela ferramenta de teste do Meta (Lead Ads Testing Tool).", " and send a test lead using Meta's Lead Ads Testing Tool.")}
            </>,
            <>
              {tr("Activa el escenario (Scheduling = ON) y verifica el lead en el Kanban.", "Ative o cenário (Scheduling = ON) e confira o lead no Kanban.", "Enable the scenario (Scheduling = ON) and check the lead in Kanban.")}
            </>,
          ]} />
          <Code onCopy={handleCopy} copyLabel={copyLabel}>{bodyMake}</Code>
          <div className="text-xs text-muted-foreground space-y-1">
            <p><strong>{tr("Errores comunes:", "Erros comuns:", "Common errors:")}</strong></p>
            <p>
              {tr("• “is not valid JSON”: algún valor quedó sin comillas dobles o faltó una coma. Todo valor, incluido ", "• “is not valid JSON”: algum valor ficou sem aspas duplas ou faltou vírgula. Todo valor, inclusive ", "• “is not valid JSON”: a value is missing double quotes or a comma. Every value, including ")}
              <code>{"{{...}}"}</code>
              {tr(", va entre comillas.", ", vai entre aspas.", ", must be quoted.")}
            </p>
            <p>
              {tr("• “Object with ID … does not exist / missing permissions”: reconecta tu cuenta de Facebook en Make y habilita ", "• “Object with ID … does not exist / missing permissions”: reconecte a conta do Facebook no Make e libere o ", "• “Object with ID … does not exist / missing permissions”: reconnect Facebook in Make and enable ")}
              <em>Lead Access</em>
              {tr(" en Meta Business Suite (Configuración → Accesos de leads).", " no Meta Business Suite (Configurações → Acessos de leads).", " in Meta Business Suite (Settings → Leads access).")}
            </p>
            <p>
              {tr(
                "• “numero inválido”: envía el teléfono con código de área. El sistema completa el prefijo automáticamente si falta.",
                "• “numero inválido”: envie o telefone com DDD. O sistema completa o DDI 55 automaticamente.",
                "• “numero inválido”: send the phone number with area code.",
              )}
            </p>
          </div>
        </Guia>

        {/* 4. Zapier / n8n */}
        <Guia
          value="zapier"
          icon={Zap}
          nivel={lvlMid}
          titulo={tr("4. Zapier, n8n o cualquier sistema (API)", "4. Zapier, n8n ou qualquer sistema (API)", "4. Zapier, n8n, or any system (API)")}
          resumo={tr("Misma lógica que Make: una petición POST con JSON.", "Mesma lógica do Make: uma requisição POST com JSON.", "Same logic as Make: a JSON POST request.")}
        >
          <Passos itens={[
            <>
              {tr("En Zapier usa la acción ", "No Zapier use a ação ", "In Zapier use ")}
              <strong>Webhooks by Zapier → POST</strong>
              {tr("; en n8n usa el nodo ", "; no n8n use o nó ", "; in n8n use the ")}
              <strong>HTTP Request</strong>.
            </>,
            <>
              URL: <code className="break-all">{leadCapture}</code> — {tr("Método:", "Método:", "Method:")} <strong>POST</strong> — Header: <code>Content-Type: application/json</code>.
            </>,
            <>
              {tr("Envía el cuerpo en JSON con ", "Envie o corpo em JSON com ", "Send the JSON body with ")}
              <code>company_token</code>, <code>numero</code>
              {tr(" y ", " e ", " and ")}
              <code>nome</code>
              {tr(" (los demás campos son opcionales).", " (os demais campos são opcionais).", " (other fields are optional).")}
            </>,
            <>
              {tr("Ejecuta una prueba y confirma el código ", "Rode um teste e confirme o retorno ", "Run a test and confirm status ")}
              <code>200</code>
              {tr("; luego verifica el lead en el Kanban.", "; depois verifique o lead no Kanban.", "; then verify the lead in Kanban.")}
            </>,
          ]} />
          <Code onCopy={handleCopy} copyLabel={copyLabel}>{`curl -X POST ${leadCapture} \\
  -H "Content-Type: application/json" \\
  -d '{
    "company_token": "COLE_AQUI_SEU_TOKEN",
    "nome": "João da Silva",
    "numero": "5511999999999",
    "email": "joao@email.com",
    "mensagem": "Quero um orçamento",
    "utm_source": "google",
    "utm_campaign": "black-friday"
  }'`}</Code>
        </Guia>

        {/* 5. Meta direto */}
        <Guia
          value="meta"
          icon={Facebook}
          nivel={lvlAdv}
          titulo={tr("5. Meta Lead Ads directo (sin Make)", "5. Meta Lead Ads direto (sem Make)", "5. Direct Meta Lead Ads (no Make)")}
          resumo={tr(
            "Webhook oficial de Meta apuntando a Capiconversa, sin herramientas intermedias.",
            "Webhook oficial da Meta apontando para o Capiconversa, sem ferramenta intermediária.",
            "Official Meta webhook pointing straight to Capiconversa, no middleware.",
          )}
        >
          <Passos itens={[
            <>
              {tr("Entra en ", "Acesse ", "Go to ")}
              <strong>developers.facebook.com</strong>
              {tr(" y abre (o crea) tu App tipo Empresa.", " e abra (ou crie) o seu App do tipo Empresa.", " and open (or create) your Business App.")}
            </>,
            <>
              {tr("En el menú, agrega el producto ", "No menu, adicione o produto ", "In the menu, add the ")}
              <strong>Webhooks</strong>
              {tr(" y elige el objeto ", " e escolha o objeto ", " product and pick object ")}
              <strong>Page</strong>.
            </>,
            <>
              {tr("En ", "Em ", "In ")}
              <strong>Callback URL</strong>
              {tr(", pega: ", ", cole: ", ", paste: ")}
              <code className="break-all">{metaWebhook}</code>
            </>,
            <>
              {tr("En ", "Em ", "In ")}
              <strong>Verify Token</strong>
              {tr(", ingresa: ", ", informe: ", ", enter: ")}
              <code>capiconversa_meta_verify_2026</code>
              {tr(" y haz clic en Verificar y guardar.", " e clique em Verificar e salvar.", " and click Verify and save.")}
            </>,
            <>
              {tr("Suscríbete al campo ", "Assine o campo ", "Subscribe to the ")}
              <strong>leadgen</strong>.
            </>,
            <>
              {tr("En ", "Em ", "In ")}
              <strong>{tr("Permisos", "Permissões", "Permissions")}</strong>
              {tr(", solicita ", ", solicite ", ", request ")}
              <code>leads_retrieval</code>, <code>pages_show_list</code>
              {tr(" y ", " e ", " and ")}
              <code>pages_manage_metadata</code>.
            </>,
            <>
              {tr("Conecta la página del cliente y prueba con la herramienta ", "Conecte a página do cliente e teste pelo ", "Connect the client page and test with Meta's ")}
              <strong>Lead Ads Testing Tool</strong>
              {tr(" de Meta.", " da Meta.", ".")}
            </>,
          ]} />
        </Guia>

        {/* 6. Webhooks de saída */}
        <Guia
          value="webhooks"
          icon={Webhook}
          nivel={lvlMid}
          titulo={tr("6. Webhooks de salida (enviar eventos de Capiconversa hacia fuera)", "6. Webhooks de saída (enviar eventos do Capiconversa para fora)", "6. Outbound webhooks (send Capiconversa events out)")}
          resumo={tr(
            "Notifica a otro sistema cuando llegue un mensaje, lead nuevo o venta ganada/perdida.",
            "Avise outro sistema quando chegar mensagem, lead novo, venda ganha ou perdida.",
            "Notify another system on new messages, leads, or won/lost deals.",
          )}
        >
          <Passos itens={[
            <>
              {tr(
                "En la herramienta de destino (Make, Zapier, n8n o tu servidor), crea un webhook de entrada y copia la URL generada.",
                "Na ferramenta de destino (Make, Zapier, n8n ou seu servidor), crie um webhook de entrada e copie a URL gerada.",
                "In the target tool (Make, Zapier, n8n, or your server), create an inbound webhook and copy its URL.",
              )}
            </>,
            <>
              {tr("Aquí en Capiconversa, pestaña ", "Aqui no Capiconversa, aba ", "Here in Capiconversa, ")}
              <strong>Webhooks</strong>
              {tr(", haz clic en ", ", clique em ", " tab, click ")}
              <strong>{tr("Nuevo webhook", "Novo webhook", "New webhook")}</strong>.
            </>,
            <>
              {tr("Completa el ", "Preencha o ", "Fill in the ")}
              <strong>{tr("Nombre", "Nome", "Name")}</strong>
              {tr(" y pega la ", " e cole a ", " and paste the target ")}
              <strong>URL</strong>
              {tr(" de destino.", " de destino.", ".")}
            </>,
            <>
              {tr("Selecciona los ", "Selecione os ", "Select the desired ")}
              <strong>{tr("eventos", "eventos", "events")}</strong>
              {tr(" deseados (dejar vacío envía todos): mensaje recibido/enviado, lead creado, venta ganada, lead perdido, CSAT respondido.", " desejados (deixar vazio envia todos): mensagem recebida/enviada, lead criado, venda ganha, lead perdido, CSAT respondido.", " (leave empty for all): message received/sent, lead created, sale won, lead lost, CSAT answered.")}
            </>,
            <>
              {tr("Deja ", "Deixe ", "Keep ")}
              <strong>{tr("Activo", "Ativo", "Active")}</strong>
              {tr(" encendido y haz clic en Guardar.", " ligado e clique em Salvar.", " enabled and click Save.")}
            </>,
            <>
              {tr("Haz clic en el botón ", "Clique no botão ", "Click ")}
              <strong>{tr("Probar", "Testar", "Test")}</strong>
              {tr(" junto al webhook: el destino debe recibir un evento de prueba y el estado quedar en 200 en “Últimas entregas”.", " ao lado do webhook — o destino deve receber um evento de teste e o status ficar 200 em “Últimas entregas”.", " next to the webhook — the destination should receive a test event with status 200 under “Recent deliveries”.")}
            </>,
            <>
              {tr("Para validar el origen, verifica la firma HMAC-SHA256 enviada en el header ", "Para validar a origem, confira a assinatura HMAC-SHA256 enviada no header ", "To verify origin, check the HMAC-SHA256 signature in header ")}
              <code>X-Capiconversa-Signature</code>
              {tr(" (y el evento en ", " (e evento em ", " (and event in ")}
              <code>X-Capiconversa-Event</code>
              {tr(") usando el ", ") usando o ", ") using the ")}
              <em>secret</em>
              {tr(" mostrado en la tarjeta.", " exibido no cartão.", " shown on the card.")}
            </>,
          ]} />
        </Guia>

        {/* 7. UTM */}
        <Guia
          value="utm"
          icon={Link2}
          nivel={lvlEasy}
          titulo={tr("7. Enlaces UTM para WhatsApp", "7. Links UTM para WhatsApp", "7. UTM links for WhatsApp")}
          resumo={tr("Descubre de qué anuncio o canal llegó cada conversación.", "Descubra de qual anúncio ou canal veio cada conversa.", "Track which ad or channel drove each conversation.")}
        >
          <Passos itens={[
            <>
              {tr("Abre la pestaña ", "Abra a aba ", "Open the ")}
              <strong>{tr("Enlaces UTM", "Links UTM", "UTM Links")}</strong>.
            </>,
            <>
              {tr(
                "Ingresa el número con código de país (ej.: 5511999999999) y el mensaje inicial.",
                "Informe o número com DDI (ex.: 5511999999999) e a mensagem inicial.",
                "Enter the phone number with country code (e.g. 5511999999999) and initial message.",
              )}
            </>,
            <>
              {tr("Completa ", "Preencha ", "Fill in ")}
              <code>utm_source</code> ({tr("ej.:", "ex.:", "e.g.")} instagram), <code>utm_medium</code> ({tr("ej.:", "ex.:", "e.g.")} cpc) {tr("y", "e", "and")} <code>utm_campaign</code> ({tr("ej.:", "ex.:", "e.g.")} lancamento).
            </>,
            <>
              {tr(
                "Copia el enlace y úsalo en el anuncio, la bio o el botón de tu sitio.",
                "Copie o link e use no anúncio, na bio ou no botão do site.",
                "Copy the link and use it in your ad, bio, or website button.",
              )}
            </>,
            <>
              {tr(
                "Cuando el lead envíe el mensaje, el origen queda registrado en su ficha en el CRM.",
                "Quando o lead enviar a mensagem, a origem fica registrada na ficha dele no CRM.",
                "When the lead sends the message, the source is recorded on their CRM card.",
              )}
            </>,
          ]} />
        </Guia>

        {/* 8. WhatsApp */}
        <Guia
          value="whatsapp"
          icon={MessageCircle}
          nivel={lvlStart}
          titulo={tr("8. Conectar WhatsApp", "8. Conectar o WhatsApp", "8. Connect WhatsApp")}
          resumo={tr("Sin una conexión activa no entra ni sale ningún mensaje.", "Sem a conexão ativa nenhuma mensagem entra ou sai.", "No messages go in or out without an active connection.")}
        >
          <Passos itens={[
            <>
              {tr("Ve a ", "Vá em ", "Go to ")}
              <strong>{tr("Conexión", "Conexão", "Connection")}</strong>
              {tr(" en el menú lateral y haz clic en ", " no menu lateral e clique em ", " in the sidebar and click ")}
              <strong>{tr("Nueva conexión", "Nova conexão", "New connection")}</strong>.
            </>,
            <>
              {tr("Elige ", "Escolha ", "Choose ")}
              <strong>{tr("WhatsApp Oficial (Meta Coexistencia)", "WhatsApp Oficial (Meta Coexistência)", "Official WhatsApp (Meta Coexistence)")}</strong>
              {tr(" para mantener tu número en la app WhatsApp Business o ", " para manter seu número no app WhatsApp Business ou ", " to keep your number active in the WhatsApp Business app or ")}
              <strong>{tr("API Oficial (Meta Cloud API)", "API Oficial (Meta Cloud API)", "Official API (Meta Cloud API)")}</strong>
              {tr(" para conexión 100% en la nube.", " para conexão 100% na nuvem.", " for a 100% cloud connection.")}
            </>,
            <>
              {tr(
                "Inicia sesión con tu cuenta de Meta Business en la ventana oficial (Embedded Signup) y selecciona tu portafolio y número de WhatsApp Business.",
                "Faça login com sua conta Meta Business na janela oficial (Embedded Signup) e selecione seu portfólio e número do WhatsApp Business.",
                "Sign in with your Meta Business account in the official Embedded Signup popup and select your portfolio and WhatsApp Business number.",
              )}
            </>,
            <>
              {tr("Espera a que el estado cambie a ", "Aguarde o status ficar ", "Wait until the status shows ")}
              <strong>{tr("Conectado", "Conectado", "Connected")}</strong>
              {tr(" (verde). Mantén el celular con internet.", " (verde). Mantenha o celular com internet.", " (green). Keep the phone online.")}
            </>,
            <>
              {tr("Envía un mensaje de prueba desde otro número y verifica que la conversación aparezca en ", "Envie uma mensagem de teste de outro número e veja a conversa aparecer no módulo ", "Send a test message from another number and check that it appears in ")}
              <strong>{tr("Conversaciones", "Conversas", "Conversations")}</strong>.
            </>,
          ]} />
        </Guia>

        {/* 9. Google Agenda */}
        <Guia
          value="google"
          icon={Calendar}
          nivel={lvlEasy}
          titulo={tr("9. Google Calendar", "9. Google Agenda", "9. Google Calendar")}
          resumo={tr(
            "Las citas del CRM se crean automáticamente en tu calendario de Google.",
            "Agendamentos do CRM criados automaticamente na agenda do Google.",
            "CRM appointments automatically created in your Google Calendar.",
          )}
        >
          <Passos itens={[
            <>
              {tr("Abre ", "Abra ", "Open ")}
              <strong>Plugins</strong>
              {tr(" e instala el plugin ", " e instale o plugin ", " and install the ")}
              <strong>{tr("Google Calendar", "Google Agenda", "Google Calendar")}</strong>.
            </>,
            <>
              {tr("Haz clic en ", "Clique em ", "Click ")}
              <strong>{tr("Conectar cuenta de Google", "Conectar conta Google", "Connect Google account")}</strong>
              {tr(" y autoriza el acceso al calendario.", " e autorize o acesso ao calendário.", " and authorize calendar access.")}
            </>,
            <>
              {tr(
                "Elige qué calendario recibirá los eventos.",
                "Escolha qual agenda receberá os eventos.",
                "Choose which calendar will receive the events.",
              )}
            </>,
            <>
              {tr("Crea una cita en el módulo ", "Crie um agendamento no módulo ", "Create an appointment in ")}
              <strong>{tr("Agenda", "Agendamentos", "Appointments")}</strong>
              {tr(" y confirma que apareció en Google Calendar.", " e confirme que ele apareceu no Google Agenda.", " and confirm it appears in Google Calendar.")}
            </>,
          ]} />
        </Guia>
      </Accordion>
    </div>
  );
}
