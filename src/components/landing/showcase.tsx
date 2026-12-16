import { useState } from "react";
import {
  ArrowRight,
  BadgeCheck,
  Bell,
  CalendarDays,
  Check,
  CheckCheck,
  Clock3,
  Heart,
  Link2,
  MessageCircle,
  Monitor,
  Reply,
  ScanLine,
  Send,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Users,
} from "lucide-react";
import { InstagramGlyph, WhatsAppGlyph } from "@/components/ui/channel-icons";
import { useLanguage } from "@/lib/i18n/context";
import { PlayControl } from "./playback";
import { usePlayback } from "./use-playback";
import { showcaseCopy } from "./showcase-copy";
import "./showcase.css";

function useCopy() {
  return showcaseCopy[useLanguage().language];
}

function InstagramFlow() {
  const w = useCopy();
  const player = usePlayback(w.nodes.length, 4200);
  const i = player.index;
  return (
    <section
      id="instagram"
      className="cc-story sc-ig"
      ref={player.ref}
      data-building={i === 0 && !player.paused}
    >
      <div className="cc-wrap">
        <div className="mc-narrative sc-heading">
          <small>{w.instagram}</small>
          <h2>{w.headline}</h2>
          <p>{w.intro}</p>
        </div>
        <div className="sc-canvas">
          <div className="sc-flow">
            {[MessageCircle, Send, Reply].map((Icon, j) => (
              <button
                type="button"
                key={j}
                aria-pressed={i === j}
                data-done={i > j}
                onClick={() => player.choose(j)}
              >
                <span className="sc-icon">
                  <Icon />
                </span>
                <span>
                  <strong>{w.nodes[j]}</strong>
                  <small>
                    {w.hints[j]}
                    {j === 0 && <b className="sc-key">{w.key}</b>}
                  </small>
                </span>
                <span className="sc-number">{i > j ? <Check /> : j + 1}</span>
              </button>
            ))}
          </div>
          <div className="sc-post">
            <div className="sc-post-head">
              <InstagramGlyph />
              studio.lua
              <BadgeCheck />
            </div>
            <img loading="lazy" src="/assets/lua.webp" alt="" width="720" height="720" />
            <div className="sc-caption">
              <div>
                <Heart />
                <MessageCircle />
                <Send />
              </div>
              {w.post}
            </div>
            <div className="sc-comment">
              <img loading="lazy" src="/assets/ana.jpg" width="32" height="32" alt="" />
              <div>
                <b>ana.lima</b> {w.comment}
              </div>
            </div>
            <div className="sc-answer" key={i}>
              {i === 1 ? (
                <>
                  <strong>
                    <Send /> Instagram Direct
                  </strong>
                  <p>{w.dm}</p>
                  <span>
                    <Link2 />
                    {w.link}
                  </span>
                </>
              ) : i === 2 ? (
                <>
                  <strong>
                    <Reply /> studio.lua
                  </strong>
                  <p>{w.reply}</p>
                </>
              ) : (
                <>
                  <strong>
                    <MessageCircle /> {w.hints[0]}
                  </strong>
                  <p>
                    <b>{w.key}</b> <CheckCheck />
                  </p>
                </>
              )}
            </div>
          </div>
        </div>
        <div className="mc-transport">
          <span>{w.sample}</span>
          <PlayControl player={player} />
        </div>
      </div>
    </section>
  );
}

function MetaPlanner() {
  const w = useCopy();
  const [day, pick] = useState(0);
  return (
    <section id="publicacoes" className="cc-story cc-wrap sc-split sc-meta">
      <div className="mc-narrative">
        <small>{w.planner}</small>
        <h2>{w.planTitle}</h2>
        <p>{w.planText}</p>
      </div>
      <div className="sc-planner sc-paper">
        <div className="sc-row">
          <CalendarDays />
          <strong>{w.planner}</strong>
          <small>{w.sample}</small>
        </div>
        <div className="sc-options">
          {w.days.map((d, j) => (
            <button key={d} type="button" aria-pressed={j === day} onClick={() => pick(j)}>
              {d} <b>{12 + j * 2}</b>
            </button>
          ))}
        </div>
        <div className="sc-entry" key={day}>
          <img loading="lazy" src="/assets/lua.webp" width="96" height="96" alt="" />
          <div>
            <small>
              {day === 1 ? "Facebook" : "Instagram"} · {["09:00", "12:30", "18:00"][day]}
            </small>
            <strong>{w.posts[day]}</strong>
            <span>
              {day === 0 ? <Check /> : <Clock3 />}
              {w.states[day]}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}

function Coexistence() {
  const w = useCopy();
  return (
    <section id="whatsapp-oficial" className="cc-story sc-wa">
      <div className="cc-wrap sc-split">
        <div className="mc-narrative">
          <small>{w.official}</small>
          <h2>{w.same}</h2>
          <p>{w.coex}</p>
          <div className="sc-risk">
            <h3>
              <ShieldCheck />
              {w.risk}
            </h3>
            <p>{w.safe}</p>
          </div>
        </div>
        <div className="sc-devices">
          <div className="sc-desktop">
            <div className="sc-window">
              <i />
              <i />
              <i />
              <Monitor /> CapiConversa
            </div>
            <div className="sc-conversation">
              <div className="sc-row">
                <img loading="lazy" src="/assets/ana.jpg" alt="" width="40" height="40" />
                <div>
                  <strong>Ana Lima</strong>
                  <small>{w.team}</small>
                </div>
                <WhatsAppGlyph />
              </div>
              <p>{w.phone}</p>
              <p>
                {w.agent} <CheckCheck />
              </p>
            </div>
          </div>
          <div className="sc-mobile" aria-hidden>
            <span />
            <div className="sc-row">
              <WhatsAppGlyph />
              Business
            </div>
            <strong>Ana Lima</strong>
            <p>{w.phone}</p>
            <p>
              {w.agent} <CheckCheck />
            </p>
          </div>
          <div className="sc-sync">
            <Smartphone /> {w.synced} <Monitor />
          </div>
        </div>
      </div>
    </section>
  );
}

const leads = [
  ["Ana Lima", "Sofia Costa", "10:42"],
  ["Lucas Dias", "Pedro Sá", "11:25"],
  ["Elisa Cruz", "Sofia Costa", "14:10"],
];
function Scanner() {
  const w = useCopy();
  const player = usePlayback(leads.length, 4600);
  const i = player.index;
  return (
    <section ref={player.ref} id="scanner" className="cc-story cc-wrap sc-split sc-leads">
      <div className="mc-narrative">
        <small>{w.audit}</small>
        <h2>{w.missing}</h2>
        <p>{w.auditText}</p>
        <h3>{w.activity}</h3>
        <p>{w.report}</p>
      </div>
      <div className="sc-console">
        <div className="sc-paper">
          <div className="sc-row">
            <ScanLine />
            <strong>{w.audit}</strong>
            <PlayControl player={player} />
          </div>
          <div className="sc-options">
            {leads.map(([name], j) => (
              <button
                type="button"
                key={name}
                aria-pressed={i === j}
                onClick={() => player.choose(j)}
              >
                {name}
              </button>
            ))}
          </div>
          <div className="sc-result" key={i}>
            <div className="sc-read">
              <strong>
                <Sparkles />
                {w.review}
              </strong>
              <p>{w.actions[i]}</p>
            </div>
            <dl>
              <div>
                <dt>{w.next}</dt>
                <dd>
                  {w.stages[i]} <ArrowRight /> <b>{[w.stages[1], w.stages[2], w.visit][i]}</b>
                </dd>
              </div>
              <div>
                <dt>{w.owner}</dt>
                <dd>{leads[i][1]}</dd>
              </div>
              <div>
                <dt>{w.interaction}</dt>
                <dd>{leads[i][2]}</dd>
              </div>
            </dl>
          </div>
        </div>
        <small>{w.sample}</small>
      </div>
    </section>
  );
}

function Outreach() {
  const w = useCopy();
  const [slot, setSlot] = useState(15);
  const [list, select] = useState(0);
  return (
    <section className="cc-story cc-wrap sc-duo">
      <article id="agenda" className="sc-book">
        <div className="mc-narrative">
          <small>{w.agenda}</small>
          <h2>{w.timeTitle}</h2>
          <p>{w.timeText}</p>
        </div>
        <div className="sc-paper">
          <div className="sc-row">
            <CalendarDays />
            <strong>{w.date}</strong>
            <small>{w.slots}</small>
          </div>
          <div className="sc-options">
            {[11, 15, 17].map((h) => (
              <button type="button" key={h} onClick={() => setSlot(h)} aria-pressed={slot === h}>
                {h}:00
              </button>
            ))}
          </div>
          <div className="sc-event" key={slot}>
            <strong>
              <Clock3 />
              {slot}:00 · {w.meeting}
            </strong>
            <p>
              <Bell />
              {slot - 1}:00 · {w.reminder}
            </p>
          </div>
        </div>
        <small>{w.sample}</small>
      </article>
      <article id="campanhas" className="sc-bulk">
        <div className="mc-narrative">
          <small>{w.campaigns}</small>
          <h2>{w.sendTitle}</h2>
          <p>{w.sendText}</p>
        </div>
        <div className="sc-paper">
          <div className="sc-row">
            <Users />
            <strong>{w.audience}</strong>
          </div>
          <div className="sc-options">
            {w.lists.map((name, j) => (
              <button type="button" key={j} onClick={() => select(j)} aria-pressed={list === j}>
                {name} · {j === 0 ? 84 : 36}
              </button>
            ))}
          </div>
          <div key={list} className="sc-event">
            <strong>
              <BadgeCheck />
              {w.approved}
            </strong>
            <p>{w.templates[list]}</p>
          </div>
          <div className="sc-row sc-when">
            <Send />
            {w.scheduled} · {list === 0 ? "10:00" : "16:00"}
          </div>
        </div>
        <small>{w.sample}</small>
      </article>
    </section>
  );
}

export function Showcase() {
  return (
    <>
      <InstagramFlow />
      <MetaPlanner />
      <Coexistence />
      <Outreach />
      <Scanner />
    </>
  );
}
