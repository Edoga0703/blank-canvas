import { useEffect, useRef, useState } from "react";

export function usePlayback(count: number, delay: number) {
  const ref = useRef<HTMLElement>(null);
  const [index, setIndex] = useState(0);
  const [visible, setVisible] = useState(false);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const preference = () => setPaused(motion.matches);
    preference();
    motion.addEventListener("change", preference);
    let onscreen = true;
    const update = () => setVisible(onscreen && !document.hidden);
    const observer =
      typeof IntersectionObserver === "undefined"
        ? null
        : new IntersectionObserver(
            ([entry]) => {
              onscreen = entry.isIntersecting;
              update();
            },
            { threshold: 0.18 },
          );
    if (observer && ref.current) observer.observe(ref.current);
    else update();
    document.addEventListener("visibilitychange", update);
    return () => {
      motion.removeEventListener("change", preference);
      document.removeEventListener("visibilitychange", update);
      observer?.disconnect();
    };
  }, []);
  useEffect(() => {
    if (paused || !visible) return;
    const id = window.setTimeout(() => setIndex((i) => (i + 1) % count), delay);
    return () => clearTimeout(id);
  }, [paused, visible, count, delay, index]);
  return {
    ref,
    index,
    paused,
    toggle: () => setPaused((p) => !p),
    choose: (i: number, { keepPlaying = false } = {}) => {
      setIndex(i);
      if (!keepPlaying) setPaused(true);
    },
  };
}
