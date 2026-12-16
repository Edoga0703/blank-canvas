import type { usePlayback } from "./use-playback";
import { Pause, Play } from "lucide-react";
import { useLanguage } from "@/lib/i18n/context";

export function PlayControl({ player }: { player: ReturnType<typeof usePlayback> }) {
  const { language } = useLanguage();
  const label = {
    pt: ["Pausar animação", "Reproduzir animação"],
    es: ["Pausar animación", "Reproducir animación"],
    en: ["Pause animation", "Play animation"],
  }[language][Number(player.paused)];
  return (
    <button
      type="button"
      className={player.paused ? "cc-play mc-play-paused" : "cc-play"}
      aria-label={label}
      title={label}
      onClick={player.toggle}
    >
      {player.paused ? <Play /> : <Pause />}
    </button>
  );
}
