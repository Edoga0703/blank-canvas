import { Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  CalendarCheck2,
  Check,
  CheckCheck,
  Eye,
  EyeOff,
  LockKeyhole,
} from "lucide-react";
import { WhatsAppGlyph } from "@/components/ui/channel-icons";
import { CapiWordmark } from "@/components/capi-wordmark";
import { LanguageSwitcher } from "@/components/language-switcher";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useLanguage } from "@/lib/i18n/context";
import "./auth-shell.css";

const example = {
  pt: {
    lead: "Uma conversa.",
    result: "Uma nova oportunidade.",
    question: "Podemos conversar amanhã?",
    reply: "Claro! Que tal às 14h?",
    confirm: "Combinado!",
  },
  es: {
    lead: "Una conversación.",
    result: "Una nueva oportunidad.",
    question: "¿Podemos hablar mañana?",
    reply: "¡Claro! ¿Te va bien a las 14 h?",
    confirm: "¡Perfecto!",
  },
  en: {
    lead: "One conversation.",
    result: "A new opportunity.",
    question: "Can we talk tomorrow?",
    reply: "Sure! Does 2 PM work for you?",
    confirm: "Sounds great!",
  },
};

function ConversationExample() {
  const { language, t } = useLanguage();
  const copy = example[language];
  return (
    <aside className="access-scene" aria-hidden="true">
      <h2>
        {copy.lead}
        <span>{copy.result}</span>
      </h2>
      <div className="access-messages">
        <div>
          <WhatsAppGlyph />
          {copy.question}
        </div>
        <div>
          {copy.reply}
          <CheckCheck />
        </div>
        <div>{copy.confirm}</div>
      </div>
      <div className="access-booking">
        <span>
          <CalendarCheck2 />
        </span>
        <div>
          <strong>{t("landing.card_meeting_title")}</strong>
          <small>{t("landing.card_meeting_sub")}</small>
        </div>
        <Check strokeWidth={3} />
      </div>
    </aside>
  );
}

export function AuthShell({
  title,
  subtitle,
  children,
  footer,
  entry = false,
  beforeTitle,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  entry?: boolean;
  beforeTitle?: React.ReactNode;
}) {
  const { t } = useLanguage();
  return (
    <div className="public-surface access-page">
      <main className="access-main">
        <header className="access-nav">
          <Link to="/" aria-label="CapiConversa">
            <CapiWordmark />
          </Link>
          {entry && <LanguageSwitcher variant="pill" className="access-language" />}
        </header>
        <div className="access-body">
          {beforeTitle}
          <h1>{title}</h1>
          {subtitle && <p className="access-subtitle">{subtitle}</p>}
          {children}
        </div>
        <footer className="access-footer">
          {footer}
          {entry ? (
            <Link to="/" className="access-back">
              <ArrowLeft size={15} />
              {t("common.back_to_site")}
            </Link>
          ) : (
            !footer && (
              <Link to="/entrar" search={{ modo: "login" }} className="access-back">
                <ArrowLeft size={15} />
                {t("auth.go_to_login")}
              </Link>
            )
          )}
        </footer>
      </main>
      <ConversationExample />
    </div>
  );
}

export function PasswordField({
  id,
  label,
  value,
  onChange,
  show,
  toggle,
  placeholder,
  autoComplete,
  disabled,
  rightSlot,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  show: boolean;
  toggle: () => void;
  placeholder?: string;
  autoComplete?: string;
  disabled?: boolean;
  rightSlot?: React.ReactNode;
}) {
  const { t } = useLanguage();
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <Label htmlFor={id}>{label}</Label>
        {rightSlot}
      </div>
      <div className="access-input">
        <LockKeyhole size={17} aria-hidden="true" />
        <Input
          id={id}
          type={show ? "text" : "password"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          required
          placeholder={placeholder}
          autoComplete={autoComplete}
          disabled={disabled}
          className="pr-12"
        />
        <button
          type="button"
          onClick={toggle}
          aria-label={show ? t("auth.hide_pwd") : t("auth.show_pwd")}
          aria-controls={id}
          disabled={disabled}
        >
          {show ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      </div>
    </div>
  );
}
