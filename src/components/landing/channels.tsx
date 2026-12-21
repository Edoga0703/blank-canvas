import { Megaphone } from "lucide-react";
import { useLanguage } from "@/lib/i18n/context";
import {
  InstagramGlyph,
  MessengerGlyph,
  TelegramGlyph,
  WhatsAppGlyph,
} from "@/components/ui/channel-icons";

export function Channels() {
  const { t } = useLanguage();
  return (
    <section
      id="integracoes"
      className="cc-channels cc-wrap"
      aria-label={t("landing.hero_channels")}
    >
      <p>{t("landing.hero_channels_line")}</p>
      <ul>
        <li>
          <a href="#whatsapp-oficial">
            <span className="cc-wa">
              <WhatsAppGlyph />
            </span>
            WhatsApp
          </a>
        </li>
        <li>
          <a href="#instagram">
            <span className="cc-ig">
              <InstagramGlyph />
            </span>
            Instagram
          </a>
        </li>
        <li>
          <a href="#conversoes">
            <span className="inline-flex items-center justify-center text-[#0878ff]">
              <Megaphone className="size-5" aria-hidden />
            </span>
            Meta Ads
          </a>
        </li>
        <li>
          <span className="cc-messenger">
            <MessengerGlyph />
          </span>
          Messenger
        </li>
        <li>
          <span className="cc-tg">
            <TelegramGlyph />
          </span>
          Telegram
        </li>
        <li>
          <a href="#agenda">
            <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden>
              <rect x="1" y="1" width="30" height="30" rx="4" fill="#4285f4" />
              <path fill="#fbbc04" d="M24 8h7v16h-7z" />
              <path fill="#188038" d="M8 24h16v7H8z" />
              <path fill="#fff" d="M8 8h16v16H8zM24 31l7-7v7z" />
              <path fill="#ea4335" d="M24 31v-7h7z" />
              <path fill="#1967d2" d="M24 1h3a4 4 0 0 1 4 4v3h-7z" />
              <text
                fill="#3573e6"
                x="16"
                y="20.5"
                textAnchor="middle"
                fontSize="12"
                fontWeight="700"
              >
                31
              </text>
            </svg>
            Google Calendar
          </a>
        </li>
      </ul>
    </section>
  );
}
