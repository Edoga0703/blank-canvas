import { useEffect, useRef } from "react";
import { ArrowUpRight, Sparkles } from "lucide-react";
import { useLanguage } from "@/lib/i18n/context";
import { networks } from "./networks";

export function HeroVisual({
  index,
  question,
  result,
}: {
  index: number;
  question: string;
  result: string;
}) {
  const { Icon } = networks[index];
  const { t } = useLanguage();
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
        {networks.map(({ id }, i) => (
          <div key={id} className="mc-token" data-active={index === i}>
            <img
              src={"/assets/" + id + "-crystal.webp"}
              alt=""
              fetchPriority={i === 0 ? "high" : "low"}
            />
          </div>
        ))}
      </div>
      <i className="cc-marble cc-marble-a" />
      <i className="cc-marble cc-marble-b" />
      <i className="cc-marble cc-marble-c" />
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
      <div className="cc-float cc-qualified">
        <span>
          <Sparkles fill="currentColor" strokeWidth={1.6} />
        </span>
        <div>
          <small>{t("landing.hero_source")}</small>
          <strong>{result}</strong>
        </div>
      </div>
      <div className="cc-float cc-sales">
        <div>
          <strong>{t("landing.hero_chart")}</strong>
          <span>
            <ArrowUpRight />
          </span>
        </div>
        <svg viewBox="0 0 200 46" fill="none">
          <defs>
            <linearGradient id="cc-growth" x1="0" y1="0" x2="0" y2="1">
              <stop stopColor="var(--mc-color)" stopOpacity=".32" />
              <stop offset="1" stopColor="var(--mc-color)" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path
            id="cc-line"
            d="M1 39C16 39 17 25 27 26S39 37 53 29 66 13 78 18 91 26 105 16 119 5 132 11 147 23 162 15 174 5 186 7L195 3"
            stroke="var(--mc-color)"
            strokeWidth="2.6"
            strokeLinecap="round"
          />
          <path
            d="M1 39C16 39 17 25 27 26S39 37 53 29 66 13 78 18 91 26 105 16 119 5 132 11 147 23 162 15 174 5 186 7L195 3V46H1Z"
            fill="url(#cc-growth)"
          />
          <circle cx="195" cy="3" r="3.5" fill="var(--mc-color)" />
        </svg>
      </div>
    </div>
  );
}
