import { useEffect, useRef } from "react";
import {
  Bot,
  Check,
  CheckCheck,
  Heart,
  Package,
  Send,
  ThumbsUp,
  Truck,
  UserRound,
} from "lucide-react";
import { useLanguage } from "@/lib/i18n/context";
import { networks, networkText } from "./networks";

export function HeroVisual({
  index,
  question,
  result,
}: {
  index: number;
  question: string;
  result: string;
}) {
  const { id, Icon } = networks[index];
  const { t, language } = useLanguage();
  const words = networkText[language].scene;
  const canvas = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const area = canvas.current;
    if (!area) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    function scroll() {
      const y = reduced.matches ? 0 : Math.min(1, Math.max(window.scrollY, 0) / innerHeight);
      area!.style.setProperty("--travel", String(y));
    }
    function tilt(event: PointerEvent) {
      if (reduced.matches || event.pointerType !== "mouse") return;
      const rect = area!.getBoundingClientRect();
      area!.style.setProperty(
        "--tilt-x",
        10 * ((event.clientX - rect.x) / rect.width - 0.5) + "deg",
      );
      area!.style.setProperty(
        "--tilt-y",
        -9 * ((event.clientY - rect.y) / rect.height - 0.5) + "deg",
      );
    }
    function reset() {
      area!.style.removeProperty("--tilt-x");
      area!.style.removeProperty("--tilt-y");
      scroll();
    }
    scroll();
    reduced.addEventListener("change", reset);
    window.addEventListener("scroll", scroll, { passive: true });
    area.addEventListener("pointermove", tilt);
    area.addEventListener("pointerleave", reset);
    return () => {
      reduced.removeEventListener("change", reset);
      window.removeEventListener("scroll", scroll);
      area.removeEventListener("pointermove", tilt);
      area.removeEventListener("pointerleave", reset);
    };
  }, []);

  return (
    <div className="cc-scene" ref={canvas} aria-hidden="true">
      <div className="cc-track cc-track-wide">
        <i />
      </div>
      <div className="cc-track cc-track-close">
        <i />
      </div>
      <div className="cc-glass">
        {networks.map(({ id, name }, i) => (
          <div key={id} className="mc-token" data-active={index === i}>
            <img
              src={"/assets/" + id + "-crystal.webp"}
              alt={`CapiConversa CRM conectado con ${name}`}
              fetchPriority={i === 0 ? "high" : "low"}
            />
          </div>
        ))}
      </div>
      <i className="cc-marble cc-marble-a" />
      <i className="cc-marble cc-marble-b" />
      <i className="cc-marble cc-marble-c" />
      <div className="mc-vignette" key={id}>
        {id === "whatsapp" && (
          <>
            <div className="cc-float cc-chat">
              <span>
                <img src="/assets/ana.jpg" alt="" width="44" height="44" />
                <Icon />
              </span>
              <div>
                <div className="cc-name">
                  Ana Lima <small>{t("landing.hero_time")}</small>
                </div>
                <p>{question}</p>
              </div>
            </div>
            <div className="cc-float mc-catalog">
              <img src="/assets/lua.webp" alt="" />
              <div>
                <strong>{words.product}</strong>
                <small>
                  <Check />
                  {words.stock}
                </small>
              </div>
            </div>
            <div className="cc-float mc-wa-reply">
              {result}{" "}
              <small>
                10:42 <CheckCheck />
              </small>
            </div>
          </>
        )}
        {id === "instagram" && (
          <>
            <div className="cc-float mc-story-frame">
              <img src="/assets/lua.webp" alt="" />
              <b>studio.lua</b>
              <span>
                <Heart fill="currentColor" />
                <Send />
              </span>
            </div>
            <div className="cc-float mc-story-reply">
              <img src="/assets/ana.jpg" alt="" />
              <div>
                <small>{words.story}</small>
                <strong>{question}</strong>
              </div>
            </div>
            <div className="cc-float mc-direct">
              <Send />
              {result}
            </div>
            <Heart className="mc-love" fill="currentColor" />
          </>
        )}
        {id === "messenger" && (
          <>
            <div className="cc-float mc-incoming">
              <img src="/assets/ana.jpg" alt="" />
              {question}
            </div>
            <div className="cc-float mc-team">
              <span>
                <Truck />
              </span>
              <div>
                <small>{words.team}</small>
                <strong>Sofia Costa</strong>
              </div>
            </div>
            <div className="cc-float mc-messenger-reply">
              {result}
              <span>
                <ThumbsUp fill="currentColor" />
              </span>
            </div>
          </>
        )}
        {id === "telegram" && (
          <>
            <div className="cc-float mc-command">
              <UserRound />
              <div>
                <b>{words.command}</b>
                <p>{question}</p>
              </div>
            </div>
            <div className="cc-float mc-bot">
              <Bot /> Lua Bot
            </div>
            <div className="cc-float mc-reorder">
              <Package />
              <div>
                <small>{words.last}</small>
                <strong>{words.product} · #1042</strong>
              </div>
              <b>
                {result} <Send />
              </b>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
