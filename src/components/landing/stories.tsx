import {
  ArrowRight,
  ArrowUpRight,
  BellRing,
  Check,
  CheckCheck,
  Columns3,
  Contact,
  Link2,
  MousePointer2,
  ScanText,
  ShoppingBag,
  Sparkles,
  UserRoundCheck,
  Workflow,
} from "lucide-react";
import { InstagramGlyph, WhatsAppGlyph } from "@/components/ui/channel-icons";
import { useLanguage } from "@/lib/i18n/context";
import { PlayControl } from "./playback";
import { usePlayback } from "./use-playback";
import { storyCopy } from "./story-copy";
import "./stories.css";

function useWords() {
  return storyCopy[useLanguage().language];
}

const conversionSteps = [
  { Icon: WhatsAppGlyph, count: 60, event: "LeadSubmitted" },
  { Icon: UserRoundCheck, count: 18, event: "QualifiedLead" },
  { Icon: ShoppingBag, count: 6, event: "Purchase" },
];

function Attribution() {
  const w = useWords();
  const player = usePlayback(conversionSteps.length, 3400);
  return (
    <section ref={player.ref} id="conversoes" className="cc-story cc-wrap mc-metrics">
      <div className="mc-report">
        <div className="mc-ad">
          <img src="/assets/lua.webp" loading="lazy" alt="" />
          <div>
            <small>{w.ad}</small>
            <strong>{w.product}</strong>
          </div>
          <span>
            <MousePointer2 />
            100 {w.clicks}
          </span>
        </div>
        <div className="mc-transmission">
          <strong>{w.sent}</strong>
          <small>{w.example}</small>
        </div>
        <ol className="mc-events">
          {conversionSteps.map(({ Icon, count, event }, i) => (
            <li key={event}>
              <button
                type="button"
                aria-pressed={player.index === i}
                onClick={() => player.choose(i, { keepPlaying: true })}
              >
                <span>
                  <Icon />
                </span>
                <b>{count}</b>
                <span>{w.actions[i]}</span>
                <code>{event}</code>
                <Check aria-hidden />
              </button>
            </li>
          ))}
        </ol>
        <div className="mc-pipe" aria-hidden>
          <i key={player.index} />
        </div>
        <div className="mc-meta">
          <svg
            width="35"
            viewBox="0 0 42 29"
            fill="none"
            stroke="#0878ff"
            strokeWidth="4.6"
            aria-hidden
          >
            <path d="M21 11C17 5 14.8 3 11.7 3 6.1 3 2.5 12 2.5 19q0 7 5.2 7c4 0 6.6-4.5 13.3-15C24.9 5 27.4 3 30.5 3 36 3 39.5 12 39.5 19q0 7-5.3 7C30 26 28 21.3 21 11Z" />
          </svg>
          <div>
            <strong>Meta</strong>
            <small>{w.via}</small>
          </div>
          <span key={player.index}>
            {conversionSteps[player.index].count} × {conversionSteps[player.index].event}
          </span>
        </div>
      </div>
      <div className="mc-narrative">
        <small>{w.tracking}</small>
        <h2>{w.question}</h2>
        <p>{w.intro}</p>
        <p>{w.send}</p>
        <span className="mc-example">{w.attribution}</span>
      </div>
    </section>
  );
}

function Journey() {
  const w = useWords();
  const player = usePlayback(3, 3300);
  const { index } = player;
  return (
    <section ref={player.ref} id="origem" className="cc-story mc-journey">
      <div className="cc-wrap">
        <div className="mc-narrative">
          <small>{w.origin}</small>
          <h2>{w.title}</h2>
          <p>{w.detail}</p>
        </div>
        <div className="mc-route" data-step={index}>
          {w.path.map((label, i) => (
            <button
              key={label}
              type="button"
              aria-pressed={i === index}
              onClick={() => player.choose(i)}
            >
              <span className="mc-stage">
                <b>{i < index ? <Check /> : i + 1}</b>
                {label}
              </span>
              {i === 0 ? (
                <span className="mc-panel">
                  <strong>
                    <InstagramGlyph /> Instagram
                  </strong>
                  <span className="mc-profile">
                    <b>Lua</b>
                    <span>
                      {w.shop}
                      <small>@studio.lua</small>
                    </span>
                  </span>
                  <span className="mc-biobtn">
                    <Link2 />
                    {w.link}
                    <ArrowUpRight />
                    {i === index && <MousePointer2 className="mc-cursor" />}
                  </span>
                </span>
              ) : i === 1 ? (
                <span className="mc-panel">
                  <strong>
                    <WhatsAppGlyph /> WhatsApp
                  </strong>
                  <span className="mc-first-message">
                    {w.text}
                    <small>[utm:instagram/bio/lua]</small>
                    <CheckCheck />
                  </span>
                </span>
              ) : (
                <span className="mc-panel">
                  <strong>
                    <Contact />
                    CRM
                  </strong>
                  <span className="mc-profile">
                    <img src="/assets/ana.jpg" alt="" />
                    Ana Lima
                  </span>
                  <span className="mc-prop">
                    {w.source}
                    <b>{w.bio}</b>
                  </span>
                  <span className="mc-prop">
                    {w.campaign}
                    <b>{w.product}</b>
                  </span>
                </span>
              )}
              {i < 2 && <ArrowRight className="mc-arrow" />}
            </button>
          ))}
        </div>
        <div className="mc-transport">
          <span>{w.example}</span>
          <PlayControl player={player} />
        </div>
      </div>
    </section>
  );
}

function Automation() {
  const w = useWords();
  const player = usePlayback(3, 4400);
  const i = player.index;
  return (
    <section ref={player.ref} id="automacoes" className="cc-story mc-automation cc-wrap">
      <div className="mc-narrative">
        <small>{w.ai}</small>
        <h2>{w.team}</h2>
        <div className="mc-steps">
          {[ScanText, Workflow, UserRoundCheck].map((Icon, j) => (
            <button key={j} type="button" aria-pressed={i === j} onClick={() => player.choose(j)}>
              <Icon />
              <span>{w.steps[j]}</span>
            </button>
          ))}
        </div>
        <div className="mc-details">
          {w.details.map((text, j) => (
            <p key={j} aria-hidden={j !== i}>
              {text}
            </p>
          ))}
        </div>
      </div>
      <div className="mc-screen">
        <div className="mc-conversation">
          <div className="mc-person">
            <img src="/assets/ana.jpg" alt="" />
            Ana Lima <WhatsAppGlyph />
          </div>
          <p>{w.request}</p>
        </div>
        <div className="mc-board">
          <div className="mc-title">
            <Columns3 />
            {w.funnel}
          </div>
          <div className="mc-lanes">
            {w.board.map((title, j) => (
              <span key={j} data-current={i === j}>
                {title}
              </span>
            ))}
            <div style={{ transform: "translateX(" + i * 100 + "%)" }} className="mc-mover">
              <div>
                <img src="/assets/ana.jpg" alt="" />
                <strong>Ana Lima</strong>
                <small>{w.summary}</small>
              </div>
            </div>
          </div>
        </div>
        <div className="mc-update" key={i}>
          {i === 0 ? <Sparkles /> : i === 1 ? <BellRing /> : <UserRoundCheck />}
          <div>
            <small>{[w.analysis, w.intent, w.handoff][i]}</small>
            <strong>{[w.summary, w.proposal, "Sofia Costa"][i]}</strong>
          </div>
          <Check />
        </div>
        <div className="mc-transport">
          <span>{i === 2 ? w.action + " · " + w.next : w.example}</span>
          <PlayControl player={player} />
        </div>
      </div>
    </section>
  );
}

export function Stories() {
  return (
    <>
      <Attribution />
      <Journey />
      <Automation />
    </>
  );
}
