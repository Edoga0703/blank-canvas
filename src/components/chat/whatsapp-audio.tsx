import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Play, Pause } from "lucide-react";
import { useLanguage } from "@/lib/i18n/context";

function fmt(s: number) {
  if (!isFinite(s) || s < 0) s = 0;
  const m = Math.floor(s / 60);
  const r = Math.floor(s % 60);
  return `${m}:${r.toString().padStart(2, "0")}`;
}

// Deterministic pseudo-waveform based on url so bars are stable
function makeBars(url: string, n = 42): number[] {
  let h = 0;
  for (let i = 0; i < url.length; i++) h = (h * 31 + url.charCodeAt(i)) >>> 0;
  const arr: number[] = [];
  for (let i = 0; i < n; i++) {
    h = (h * 1664525 + 1013904223) >>> 0;
    const v = (h % 1000) / 1000; // 0..1
    // shape: center a bit taller
    const shape = 0.35 + 0.65 * Math.sin((i / n) * Math.PI);
    arr.push(0.25 + v * 0.75 * shape);
  }
  return arr;
}

const SPEEDS = [1, 1.5, 2] as const;

export function WhatsappAudio({
  src,
  outbound,
  onError: onErrorProp,
}: {
  src: string;
  outbound: boolean;
  onError?: () => void;
}) {
  const { tr } = useLanguage();
  const audioRef = useRef<HTMLAudioElement>(null);
  const errorNotifiedForSrc = useRef<string | null>(null);
  const infinityProbeRef = useRef<{ src: string; active: boolean; done: boolean }>({
    src: "",
    active: false,
    done: false,
  });
  const onErrorRef = useRef(onErrorProp);
  onErrorRef.current = onErrorProp;
  const [playing, setPlaying] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [dur, setDur] = useState(0);
  const [cur, setCur] = useState(0);
  const [speed, setSpeed] = useState<number>(1);
  const bars = useMemo(() => makeBars(src), [src]);

  useEffect(() => {
    if (audioRef.current) audioRef.current.playbackRate = speed;
  }, [speed]);

  function cycleSpeed() {
    const i = SPEEDS.indexOf(speed as (typeof SPEEDS)[number]);
    setSpeed(SPEEDS[(i + 1) % SPEEDS.length]!);
  }

  useEffect(() => {
    const a = audioRef.current;
    if (!a) return;
    setPlaying(false);
    setBuffering(false);
    setCur(0);
    setDur(0);
    infinityProbeRef.current = { src, active: false, done: false };

    const resolveKnownDuration = (): number => {
      if (Number.isFinite(a.duration) && a.duration > 0) return a.duration;
      try {
        if (a.seekable && a.seekable.length > 0) {
          const end = a.seekable.end(a.seekable.length - 1);
          if (Number.isFinite(end) && end > 0) return end;
        }
      } catch {
        // ignore seekable read errors
      }
      return 0;
    };

    const syncDuration = () => {
      const known = resolveKnownDuration();
      if (known > 0) {
        setDur((prev) => (known > prev || prev === 0 ? known : prev));
        return;
      }
      // Workaround estándar Chromium para WebM/OGG sin cabecera de duración (duration === Infinity):
      // un seek puntual mientras está pausado fuerza el cálculo de la duración real.
      if (
        a.duration === Infinity &&
        a.paused &&
        !infinityProbeRef.current.done &&
        !infinityProbeRef.current.active
      ) {
        infinityProbeRef.current.active = true;
        try {
          a.currentTime = 1e101;
        } catch {
          infinityProbeRef.current.active = false;
          infinityProbeRef.current.done = true;
        }
      }
    };

    const onTime = () => {
      if (infinityProbeRef.current.active) {
        infinityProbeRef.current.active = false;
        infinityProbeRef.current.done = true;
        const known = resolveKnownDuration() || (Number.isFinite(a.currentTime) && a.currentTime < 86400 ? a.currentTime : 0);
        if (known > 0) setDur(known);
        try {
          a.currentTime = 0;
        } catch {
          // ignore
        }
        setCur(0);
        return;
      }
      const now = Number.isFinite(a.currentTime) ? a.currentTime : 0;
      setCur(now);
      const known = resolveKnownDuration();
      if (known > 0) {
        setDur((prev) => (known !== prev ? known : prev));
      } else if (now > 0) {
        setDur((prev) => (now > prev ? now : prev));
      }
    };
    const onLoaded = () => {
      syncDuration();
    };
    const onPlaying = () => { setBuffering(false); setPlaying(true); };
    const onWaiting = () => setBuffering(true);
    const onCanPlay = () => { setBuffering(false); syncDuration(); };
    const onEnd = () => {
      const finalDur = resolveKnownDuration() || (Number.isFinite(a.currentTime) ? a.currentTime : 0);
      if (finalDur > 0) setDur((prev) => (finalDur > prev ? finalDur : prev));
      setPlaying(false);
      setBuffering(false);
      setCur(0);
    };
    const onError = () => {
      console.warn("[WhatsappAudio] Error event on audio src:", src);
      setPlaying(false);
      setBuffering(false);
      if (errorNotifiedForSrc.current !== src) {
        errorNotifiedForSrc.current = src;
        onErrorRef.current?.();
      }
    };
    a.addEventListener("timeupdate", onTime);
    a.addEventListener("loadedmetadata", onLoaded);
    a.addEventListener("durationchange", onLoaded);
    a.addEventListener("playing", onPlaying);
    a.addEventListener("waiting", onWaiting);
    a.addEventListener("canplay", onCanPlay);
    a.addEventListener("ended", onEnd);
    a.addEventListener("error", onError);
    return () => {
      a.removeEventListener("timeupdate", onTime);
      a.removeEventListener("loadedmetadata", onLoaded);
      a.removeEventListener("durationchange", onLoaded);
      a.removeEventListener("playing", onPlaying);
      a.removeEventListener("waiting", onWaiting);
      a.removeEventListener("canplay", onCanPlay);
      a.removeEventListener("ended", onEnd);
      a.removeEventListener("error", onError);
    };
  }, [src]);

  function toggle() {
    const a = audioRef.current;
    if (!a) return;
    if (infinityProbeRef.current.active) {
      infinityProbeRef.current.active = false;
      infinityProbeRef.current.done = true;
      try { a.currentTime = 0; } catch { /* ignore */ }
    }
    if (playing) {
      a.pause();
      setPlaying(false);
      setBuffering(false);
    } else {
      setBuffering(true);
      if (a.readyState === 0 && a.networkState === HTMLMediaElement.NETWORK_NO_SOURCE) {
        try { a.load(); } catch { /* ignore */ }
      }
      const playPromise = a.play();
      if (playPromise !== undefined) {
        playPromise
          .then(() => {
            setBuffering(false);
            setPlaying(true);
          })
          .catch((err) => {
            console.warn("[WhatsappAudio] Play rejected:", err);
            setBuffering(false);
            setPlaying(false);
            if (err?.name !== "AbortError" && err?.name !== "NotAllowedError" && errorNotifiedForSrc.current !== src) {
              errorNotifiedForSrc.current = src;
              onErrorRef.current?.();
            }
          });
      }
    }
  }

  function seekAt(e: React.MouseEvent<HTMLDivElement>) {
    const a = audioRef.current;
    if (!a) return;
    let effectiveDur = dur;
    if (!effectiveDur && Number.isFinite(a.duration) && a.duration > 0) {
      effectiveDur = a.duration;
    } else if (!effectiveDur && a.seekable && a.seekable.length > 0) {
      try {
        const end = a.seekable.end(a.seekable.length - 1);
        if (Number.isFinite(end) && end > 0) effectiveDur = end;
      } catch {
        // ignore
      }
    }
    if (!effectiveDur) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const p = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    a.currentTime = p * effectiveDur;
    setCur(a.currentTime);
    if (effectiveDur !== dur) setDur(effectiveDur);
  }

  const progress = dur ? cur / dur : 0;
  const btnColor = outbound ? "bg-white/20 hover:bg-white/30 text-white" : "bg-[color:var(--brand)]/10 hover:bg-[color:var(--brand)]/20 text-[color:var(--brand)]";
  const activeBar = outbound ? "bg-white" : "bg-[color:var(--brand)]";
  const idleBar = outbound ? "bg-white/40" : "bg-foreground/25";

  return (
    <div className="cc-voice flex items-center gap-2.5 min-w-[240px] py-0.5">
      <button
        type="button"
        onClick={toggle}
        className={`shrink-0 size-9 rounded-full grid place-items-center transition ${btnColor}`}
        aria-label={playing ? tr("Pausar", "Pausar", "Pause") : tr("Reproducir", "Reproduzir", "Play")}
      >
        {buffering ? <Loader2 className="size-4 animate-spin" /> : playing ? <Pause className="size-4" /> : <Play className="size-4 translate-x-[1px]" />}
      </button>
      <div className="flex-1 min-w-0">
        <div
          role="slider"
          aria-valuenow={Math.round(progress * 100)}
          onClick={seekAt}
          className="flex items-center gap-[2px] h-8 cursor-pointer"
        >
          {bars.map((b, i) => {
            const on = i / bars.length <= progress;
            return (
              <span
                key={i}
                data-played={on}
                className={`flex-1 rounded-full transition-colors ${on ? activeBar : idleBar}`}
                style={{ height: `${Math.round(b * 100)}%`, minWidth: 2 }}
              />
            );
          })}
        </div>
        <div className={`text-[10.5px] mt-0.5 tabular-nums ${outbound ? "opacity-80" : "text-muted-foreground"}`}>
          {fmt(playing || cur > 0 ? cur : dur)}
        </div>
      </div>
      <button
        type="button"
        onClick={cycleSpeed}
        title={tr("Velocidad de reproducción", "Velocidade de reprodução", "Playback speed")}
        className={`shrink-0 h-6 min-w-[34px] px-1.5 rounded-full text-[11px] font-semibold tabular-nums transition ${btnColor}`}
      >
        {speed.toString().replace(".", ",")}x
      </button>
      <audio ref={audioRef} src={src} preload="metadata" playsInline className="hidden" />
    </div>
  );
}
