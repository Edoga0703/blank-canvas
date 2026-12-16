import * as Tabs from "@radix-ui/react-tabs";
import { ChartNoAxesCombined, CheckCheck, Columns3, MessagesSquare } from "lucide-react";
import { InstagramGlyph, MessengerGlyph, WhatsAppGlyph } from "@/components/ui/channel-icons";
import { useLanguage } from "@/lib/i18n/context";
import "./product-tour.css";

const copy = {
  pt: {
    label: "Como funciona",
    title: "Do primeiro contato à venda",
    tabs: ["Conversas", "Funil", "Conversões"],
    headlines: [
      "Responda com contexto",
      "Saiba quem está perto de comprar",
      "Veja quais anúncios geram vendas",
    ],
    descriptions: [
      "Receba as mensagens de todos os seus números no mesmo lugar. A equipe pode citar uma pergunta e continuar de onde o cliente parou.",
      "Cada conversa vira um cartão. Acompanhe a proposta, o valor e a etapa de cada cliente no seu funil de vendas.",
      "Associe as vendas do WhatsApp às campanhas da Meta. Compare o volume de conversas com os pedidos fechados.",
    ],
    sample: "Dados de exemplo",
    question: "Vi a cadeira Lua no anúncio. Tem na cor areia?",
    answer: "Tem sim, Ana! Posso enviar o link?",
    confirm: "Sim, por favor!",
    stages: ["Contato", "Proposta", "Venda"],
    item: "Cadeira Lua",
    revenue: "Receita",
    days: "Últimos 7 dias",
    sales: "Vendas",
    week: ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"],
  },
  es: {
    label: "Cómo funciona",
    title: "Del primer contacto a la venta",
    tabs: ["Chats", "Embudo", "Conversiones"],
    headlines: [
      "Responde con contexto",
      "Identifica quién está a punto de comprar",
      "Descubre qué anuncios generan ventas",
    ],
    descriptions: [
      "Recibe los mensajes de todos tus números en un solo lugar. Tu equipo puede citar una pregunta y retomar la conversación donde quedó.",
      "Cada conversación se convierte en una tarjeta. Sigue la propuesta, el importe y la etapa de cada cliente en tu embudo de ventas.",
      "Vincula las ventas de WhatsApp con tus campañas de Meta. Compara el volumen de conversaciones con los pedidos cerrados.",
    ],
    sample: "Datos de ejemplo",
    question: "Vi la silla Lua en el anuncio. ¿La tienen en color arena?",
    answer: "¡Sí, Ana! ¿Te envío el enlace?",
    confirm: "¡Sí, por favor!",
    stages: ["Contacto", "Propuesta", "Venta"],
    item: "Silla Lua",
    revenue: "Ingresos",
    days: "Últimos 7 días",
    sales: "Ventas",
    week: ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"],
  },
  en: {
    label: "How it works",
    title: "From first contact to sale",
    tabs: ["Chats", "Pipeline", "Conversions"],
    headlines: ["Reply in context", "See who’s ready to buy", "Find the ads that drive sales"],
    descriptions: [
      "Bring messages from all your numbers into one inbox. Your team can quote a question and pick up where the customer left off.",
      "Each conversation becomes a card. Track the offer, value and stage of each deal in your sales pipeline.",
      "Connect WhatsApp sales to your Meta campaigns. Compare the number of conversations with completed orders.",
    ],
    sample: "Sample data",
    question: "I saw the Lua chair in your ad. Do you have it in sand?",
    answer: "We do, Ana! Can I send you the link?",
    confirm: "Yes, please!",
    stages: ["Contact", "Proposal", "Sold"],
    item: "Lua chair",
    revenue: "Revenue",
    days: "Last 7 days",
    sales: "Sales",
    week: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
  },
};

type TourCopy = (typeof copy)["en"];
const tabs = [
  { id: "chat", icon: MessagesSquare },
  { id: "pipeline", icon: Columns3 },
  { id: "ads", icon: ChartNoAxesCombined },
];
const contacts = [
  { name: "Ana Lima", channel: "WhatsApp", icon: WhatsAppGlyph, color: "#008765" },
  { name: "Bruno Gil", channel: "Instagram", icon: InstagramGlyph, color: "#bd4067" },
  { name: "Sara Cruz", channel: "Messenger", icon: MessengerGlyph, color: "#4661cf" },
];

function Contact({ index }: { index: number }) {
  const { name, icon: Icon, channel, color } = contacts[index];
  return (
    <div className="ct-contact">
      {index === 0 ? (
        <img src="/assets/ana.jpg" width="34" height="34" loading="lazy" alt="" />
      ) : (
        <span className="ct-avatar" style={{ color }}>
          {name.split(" ").map((part) => part[0])}
        </span>
      )}
      <div>
        <strong>{name}</strong>
        <span style={{ color }}>
          <Icon />
          {channel}
        </span>
      </div>
    </div>
  );
}

function Inbox({ words }: { words: TourCopy }) {
  return (
    <div className="ct-inbox">
      <div className="ct-contacts">
        <strong>{words.tabs[0]}</strong>
        {contacts.map((contact, index) => (
          <Contact key={contact.name} index={index} />
        ))}
      </div>
      <div className="ct-chat">
        <Contact index={0} />
        <div className="ct-bubbles">
          <div>
            {words.question}
            <small>10:21</small>
          </div>
          <div>
            <blockquote>
              <strong>Ana Lima</strong>
              {words.question}
            </blockquote>
            {words.answer}
            <small>
              10:22 <CheckCheck size={15} color="#1482b2" />
            </small>
          </div>
          <div>
            {words.confirm}
            <small>10:22</small>
          </div>
        </div>
      </div>
    </div>
  );
}

function Pipeline({ words, money }: { words: TourCopy; money: (amount: number) => string }) {
  return (
    <div className="ct-board">
      {words.stages.map((stage, i) => (
        <div key={stage}>
          <strong>{stage}</strong>
          <div className="ct-deal">
            <Contact index={[1, 2, 0][i]} />
            <span>
              {words.item} × {3 - i}
            </span>
            <strong>{money(240 * (3 - i))}</strong>
          </div>
        </div>
      ))}
    </div>
  );
}

function Conversions({ words, money }: { words: TourCopy; money: (amount: number) => string }) {
  const sales = [1, 3, 2, 4, 3, 5, 6];
  const total = sales.reduce((sum, count) => sum + count, 0);
  return (
    <div className="ct-ads">
      <div className="ct-campaign">
        <strong>Meta Ads · {words.item}</strong>
        <span>{words.days}</span>
      </div>
      <dl>
        <div>
          <dt>{words.tabs[0]}</dt>
          <dd>180</dd>
        </div>
        <div>
          <dt>{words.sales}</dt>
          <dd>{total}</dd>
        </div>
        <div>
          <dt>{words.revenue}</dt>
          <dd>{money(240 * total)}</dd>
        </div>
      </dl>
      <ol className="ct-bars" aria-label={words.sales}>
        {sales.map((count, i) => (
          <li key={words.week[i]}>
            <strong>{count}</strong>
            <span style={{ height: `${count * 11}%` }} />
            {words.week[i]}
          </li>
        ))}
      </ol>
    </div>
  );
}

export function ProductTour() {
  const { language, localeCode } = useLanguage();
  const words = copy[language];
  const price = new Intl.NumberFormat(localeCode, {
    style: "currency",
    currency: language === "pt" ? "BRL" : "USD",
    maximumFractionDigits: 0,
  });

  return (
    <section id="como-funciona" className="capi-tour" aria-labelledby="tour-title">
      <h2 id="tour-title">{words.title}</h2>
      <Tabs.Root defaultValue="chat">
        <Tabs.List className="ct-tabs" aria-label={words.label}>
          {tabs.map(({ id, icon: Icon }, index) => (
            <Tabs.Trigger key={id} value={id}>
              <Icon size={18} aria-hidden />
              {words.tabs[index]}
            </Tabs.Trigger>
          ))}
        </Tabs.List>
        {tabs.map(({ id }, index) => (
          <Tabs.Content key={id} value={id} className="ct-panel">
            <div className="ct-caption">
              <span aria-hidden>
                0{index + 1} <span>/ 03</span>
              </span>
              <h3>{words.headlines[index]}</h3>
              <p>{words.descriptions[index]}</p>
            </div>
            <figure>
              <div className="ct-window">
                {id === "chat" && <Inbox words={words} />}
                {id === "pipeline" && <Pipeline words={words} money={price.format} />}
                {id === "ads" && <Conversions words={words} money={price.format} />}
              </div>
              <figcaption>{words.sample}</figcaption>
            </figure>
          </Tabs.Content>
        ))}
      </Tabs.Root>
    </section>
  );
}
