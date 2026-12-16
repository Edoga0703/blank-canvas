import * as Tabs from "@radix-ui/react-tabs";
import {
  ArrowRight,
  BadgeCheck,
  BellOff,
  CirclePause,
  FileSearch,
  MessageSquareText,
  UserCheck,
} from "lucide-react";
import { useLanguage } from "@/lib/i18n/context";
import { WhatsAppGlyph } from "@/components/ui/channel-icons";
import "./whatsapp-safety.css";

const copy = {
  pt: {
    label: "Proteção do seu número",
    title: "Medo de perder seu WhatsApp?",
    risk: "Extensões não autorizadas que automatizam o WhatsApp Web e disparos em massa sem consentimento podem levar a restrições ou ao bloqueio do seu número.",
    cta: "Conheça a API oficial",
    choices: ["Quero prevenir", "Já tive restrições"],
    steps: [
      [
        [
          "Use a API oficial para campanhas",
          "Na CapiConversa, conecte seu número à API oficial e use modelos aprovados pela Meta.",
        ],
        [
          "Confirme a autorização",
          "Envie mensagens só para quem aceitou receber esse tipo de conteúdo pelo WhatsApp.",
        ],
        [
          "Respeite pedidos de saída",
          "Remova da lista quem pedir para não receber mais mensagens.",
        ],
      ],
      [
        [
          "Pause os disparos",
          "Desconecte ferramentas não autorizadas e verifique o aviso que recebeu no WhatsApp.",
        ],
        [
          "Confira o motivo",
          "Revise a campanha, a origem da lista e as permissões dos contatos antes de retomar os envios.",
        ],
        [
          "Peça uma análise",
          "Se acredita que houve um engano, use a opção de revisão no aviso, quando disponível.",
        ],
      ],
    ],
    note: "A API oficial não remove restrições nem garante proteção contra bloqueios. A decisão cabe à Meta.",
  },
  es: {
    label: "Protege tu número",
    title: "¿Te preocupa perder tu WhatsApp?",
    risk: "Las extensiones no autorizadas que automatizan WhatsApp Web y los envíos masivos sin consentimiento pueden provocar restricciones o el bloqueo de tu número.",
    cta: "Conoce la API oficial",
    choices: ["Quiero prevenir", "Ya tuve restricciones"],
    steps: [
      [
        [
          "Usa la API oficial para campañas",
          "Conecta tu número a la API oficial en CapiConversa y usa plantillas aprobadas por Meta.",
        ],
        [
          "Confirma el permiso",
          "Escribe solo a quienes hayan aceptado recibir ese tipo de contenido por WhatsApp.",
        ],
        ["Respeta las bajas", "Retira de la lista a quienes pidan dejar de recibir mensajes."],
      ],
      [
        [
          "Pausa los envíos",
          "Desconecta las herramientas no autorizadas y consulta el aviso que recibiste en WhatsApp.",
        ],
        [
          "Revisa el motivo",
          "Comprueba la campaña, el origen de la lista y los permisos de tus contactos antes de reanudar los envíos.",
        ],
        [
          "Solicita una revisión",
          "Si crees que hubo un error, solicita una revisión desde el aviso cuando esa opción esté disponible.",
        ],
      ],
    ],
    note: "La API oficial no elimina restricciones ni garantiza que no haya bloqueos. Meta toma la decisión.",
  },
  en: {
    label: "Protect your number",
    title: "Worried about losing your WhatsApp number?",
    risk: "Unauthorized extensions that automate WhatsApp Web and bulk messages sent without consent can lead to restrictions or a ban on your number.",
    cta: "Explore the official API",
    choices: ["Prevent restrictions", "Already restricted"],
    steps: [
      [
        [
          "Use the official API for campaigns",
          "Connect your number to the official API in CapiConversa and use templates approved by Meta.",
        ],
        [
          "Check for consent",
          "Only message people who agreed to receive that type of content on WhatsApp.",
        ],
        ["Honor opt-outs", "Remove anyone who asks to stop receiving messages from your list."],
      ],
      [
        [
          "Pause bulk messages",
          "Disconnect unauthorized tools and read the notice you received in WhatsApp.",
        ],
        [
          "Check the reason",
          "Review the campaign, where your list came from and who opted in before resuming.",
        ],
        [
          "Request a review",
          "If you think there was a mistake, request a review from the notice when that option is available.",
        ],
      ],
    ],
    note: "The official API cannot lift restrictions or guarantee that your account will stay active. Meta makes that decision.",
  },
};

const paths = [
  { id: "prevent", icons: [BadgeCheck, UserCheck, BellOff] },
  { id: "restricted", icons: [CirclePause, FileSearch, MessageSquareText] },
];

export function WhatsAppSafety() {
  const w = copy[useLanguage().language];
  return (
    <section id="proteger-numero" className="cc-story wa-safety" aria-labelledby="wa-safety-title">
      <div className="cc-wrap wa-layout">
        <div className="mc-narrative">
          <small>
            <WhatsAppGlyph />
            {w.label}
          </small>
          <h2 id="wa-safety-title">{w.title}</h2>
          <p>{w.risk}</p>
          <a className="cc-btn" href="#whatsapp-oficial">
            {w.cta}
            <ArrowRight />
          </a>
        </div>
        <Tabs.Root defaultValue="prevent" className="wa-guide">
          <Tabs.List aria-label={w.label} className="wa-choices">
            {paths.map(({ id }, i) => (
              <Tabs.Trigger key={id} value={id}>
                {w.choices[i]}
              </Tabs.Trigger>
            ))}
          </Tabs.List>
          {paths.map(({ id, icons }, i) => (
            <Tabs.Content key={id} value={id}>
              <ol>
                {w.steps[i].map(([title, body], j) => {
                  const Icon = icons[j];
                  return (
                    <li key={title}>
                      <span>
                        <Icon aria-hidden="true" />
                      </span>
                      <div>
                        <h3>{title}</h3>
                        <p>{body}</p>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </Tabs.Content>
          ))}
          <p className="wa-note">{w.note}</p>
        </Tabs.Root>
      </div>
    </section>
  );
}
