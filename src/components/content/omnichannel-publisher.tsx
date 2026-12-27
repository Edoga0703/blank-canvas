import { useState, useRef, useMemo, useEffect } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import {
  Upload,
  Calendar,
  Clock,
  Sparkles,
  AlertCircle,
  CheckCircle2,
  Loader2,
  Play,
  Pause,
  Volume2,
  VolumeX,
  Heart,
  MessageCircle,
  Share2,
  Bookmark,
  Music2,
  ExternalLink,
  ThumbsUp,
  ThumbsDown,
  Info,
  X,
  Smile,
  Hash,
  Image as ImageIcon,
  Film,
  Eye,
  EyeOff,
  Copy,
  RotateCcw,
  ShieldCheck,
  Send,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import {
  InstagramGlyph,
  FacebookGlyph,
  TikTokGlyph,
  YouTubeGlyph,
  TelegramGlyph,
} from "@/components/ui/channel-icons";
import {
  createOmnichannelPost,
  prepareContentAssetFn,
  completeContentAssetFn,
} from "@/lib/omnichannel-content.functions";
import type { SocialAccount, SocialPlatform } from "@/lib/social-content.types";
import { useLanguage } from "@/lib/i18n/context";

interface Props {
  accounts: SocialAccount[];
  accountsLoading?: boolean;
  onPublished?: () => void;
}

const QUICK_EMOJIS = ["🔥", "⚡", "🚀", "👉", "💬", "✨", "🍿", "🎬", "💎", "✅", "🏷️", "📲"];

const DEMO_MEDIA_SAMPLES = {
  video: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4",
  image: "https://images.unsplash.com/photo-1574375927938-d5a98e8ffe85?w=720&q=80",
};

const PUBLISHABLE_PLATFORMS: SocialPlatform[] = ["instagram", "facebook", "telegram"];

const PLATFORM_META: Record<
  "instagram" | "facebook" | "telegram",
  { label: string; activeCls: string }
> = {
  instagram: {
    label: "Instagram",
    activeCls: "bg-gradient-to-r from-[#833AB4]/10 via-[#FD1D1D]/10 to-[#F77737]/10 border-[#E1306C] text-foreground shadow-sm ring-1 ring-[#E1306C]",
  },
  facebook: {
    label: "Facebook",
    activeCls: "bg-[#0084FF]/10 border-[#0084FF] text-foreground shadow-sm ring-1 ring-[#0084FF]",
  },
  telegram: {
    label: "Telegram",
    activeCls: "bg-[#229ED9]/10 border-[#229ED9] text-foreground shadow-sm ring-1 ring-[#229ED9]",
  },
};

export function OmnichannelPublisher({ accounts, accountsLoading = false, onPublished }: Props) {
  const prepareAssetFn = useServerFn(prepareContentAssetFn);
  const completeAssetFn = useServerFn(completeContentAssetFn);
  const publishFn = useServerFn(createOmnichannelPost);
  const [assetId, setAssetId] = useState<string | null>(null);

  // Contas ativas agrupadas por rede publicável
  const activeAccountsByPlatform = useMemo(() => {
    const map: Partial<Record<SocialPlatform, SocialAccount[]>> = {};
    for (const acc of accounts) {
      if (acc.status && acc.status !== "active") continue;
      const net = acc.network as SocialPlatform;
      if (net === "instagram" || net === "facebook" || net === "telegram") {
        map[net] = [...(map[net] ?? []), acc];
      }
    }
    return map;
  }, [accounts]);

  const { tr } = useLanguage();
  // Apenas redes realmente conectadas e ativas aparecem como destino
  const availablePlatforms = useMemo(
    () => PUBLISHABLE_PLATFORMS.filter((p) => (activeAccountsByPlatform[p]?.length ?? 0) > 0),
    [activeAccountsByPlatform],
  );

  // Conta específica selecionada por rede (caso exista mais de 1 canal/página)
  const [selectedAccountIdByPlatform, setSelectedAccountIdByPlatform] = useState<Partial<Record<SocialPlatform, string>>>({});

  const quickHashtags = useMemo(
    () => [
      tr("#novedades", "#novidades", "#news"),
      tr("#promocion", "#promocao", "#promo"),
      tr("#negocios", "#negocios", "#business"),
      tr("#ventas", "#vendas", "#sales"),
      "#marketing",
      tr("#exito", "#sucesso", "#success"),
      tr("#tecnologia", "#tecnologia", "#technology"),
      tr("#innovacion", "#inovacao", "#innovation"),
    ],
    [tr],
  );

  // Nome e identificador dinâmicos da empresa
  const companyHandle = useMemo(() => {
    const acc = accounts.find((a) => a.username);
    return acc?.username ? `@${acc.username.replace(/^@/, "")}` : tr("@tuempresa", "@suaempresa", "@yourcompany");
  }, [accounts, tr]);

  const companyName = useMemo(() => {
    const acc = accounts.find((a) => a.display_name);
    return acc?.display_name || tr("Tu Empresa", "Sua Empresa", "Your Company");
  }, [accounts, tr]);

  // Seleção dinâmica de redes ativas (nunca pré-seleciona canais desconectados)
  const [selectedPlatforms, setSelectedPlatforms] = useState<SocialPlatform[]>([]);

  // Mídia
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [mediaUrl, setMediaUrl] = useState<string | null>(null);
  const [mediaType, setMediaType] = useState<"video" | "image">("video");
  const [mediaMeta, setMediaMeta] = useState<{
    width?: number;
    height?: number;
    duration?: number;
    sizeBytes?: number;
  }>({
    width: 1080,
    height: 1920,
    duration: 25,
    sizeBytes: 15400000,
  });
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  // Player de vídeo do mockup
  const [isPlaying, setIsPlaying] = useState(true);
  const [isMuted, setIsMuted] = useState(true);

  // Zonas Seguras Overlay
  const [showSafeZones, setShowSafeZones] = useState(false);

  // Like simulado no Mockup
  const [previewLiked, setPreviewLiked] = useState(false);
  const [previewLikeCount, setPreviewLikeCount] = useState(14200);

  // Texto mestre: persiste borrador en localStorage para no perderlo al recargar/salir
  const SOCIAL_DRAFT_KEY = "capiversa:social_draft:v1";
  const [baseCaption, setBaseCaption] = useState<string>(() => {
    if (typeof window === "undefined") return "";
    try {
      const saved = JSON.parse(window.localStorage.getItem(SOCIAL_DRAFT_KEY) || "null");
      return typeof saved?.baseCaption === "string" ? saved.baseCaption : "";
    } catch {
      return "";
    }
  });

  // Requisitos específicos por rede
  const [youtubeTitle, setYoutubeTitle] = useState<string>(() => {
    if (typeof window === "undefined") return "";
    try {
      const saved = JSON.parse(window.localStorage.getItem(SOCIAL_DRAFT_KEY) || "null");
      return typeof saved?.youtubeTitle === "string" ? saved.youtubeTitle : "";
    } catch {
      return "";
    }
  });

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      if (!baseCaption.trim() && !youtubeTitle.trim()) {
        window.localStorage.removeItem(SOCIAL_DRAFT_KEY);
      } else {
        window.localStorage.setItem(SOCIAL_DRAFT_KEY, JSON.stringify({ baseCaption, youtubeTitle }));
      }
    } catch {
      // ignore storage quota errors
    }
  }, [baseCaption, youtubeTitle]);
  const [youtubeMadeForKids, setYoutubeMadeForKids] = useState(false);
  const [tiktokPrivacy, setTiktokPrivacy] = useState<"PUBLIC_TO_EVERYONE" | "MUTUAL_FOLLOW_FRIENDS" | "SELF_ONLY">("PUBLIC_TO_EVERYONE");
  const [tiktokIsCommercial, setTiktokIsCommercial] = useState(true);
  const [facebookLink, setFacebookLink] = useState("");
  const mediaUrlRef = useRef<string | null>(null);

  useEffect(() => {
    mediaUrlRef.current = mediaUrl;
  }, [mediaUrl]);

  useEffect(() => {
    return () => {
      if (mediaUrlRef.current && mediaUrlRef.current.startsWith("blob:")) {
        URL.revokeObjectURL(mediaUrlRef.current);
      }
    };
  }, []);

  // Programação
  const [isScheduled, setIsScheduled] = useState(false);
  const [scheduledDate, setScheduledDate] = useState("");
  const [scheduledTime, setScheduledTime] = useState("18:30");

  // Preview ativo
  const [previewPlatform, setPreviewPlatform] = useState<SocialPlatform>("instagram");
  const [submitting, setSubmitting] = useState(false);

  // Sincroniza destinos selecionados e conta padrão apenas com conexões ativas
  useEffect(() => {
    setSelectedPlatforms((prev) => {
      const valid = prev.filter((p) => availablePlatforms.includes(p));
      if (valid.length > 0) return valid;
      return availablePlatforms;
    });

    setSelectedAccountIdByPlatform((prev) => {
      const next: Partial<Record<SocialPlatform, string>> = {};
      for (const p of availablePlatforms) {
        const list = activeAccountsByPlatform[p] ?? [];
        const currentValid = prev[p] && list.some((a) => a.id === prev[p]);
        if (list[0]) {
          next[p] = currentValid ? prev[p] : list[0].id;
        }
      }
      return next;
    });

    setPreviewPlatform((prev) =>
      availablePlatforms.includes(prev) ? prev : availablePlatforms[0] ?? "instagram",
    );
  }, [availablePlatforms, activeAccountsByPlatform]);

  // Alternar plataforma ativa
  const togglePlatform = (p: SocialPlatform) => {
    if (!availablePlatforms.includes(p)) return;
    setSelectedPlatforms((prev) => {
      const exists = prev.includes(p);
      if (exists && prev.length === 1) {
        toast.info(
          tr(
            "Mantén al menos una red social seleccionada.",
            "Mantenha ao menos uma rede social selecionada.",
            "Keep at least one social network selected.",
          ),
        );
        return prev;
      }
      const next = exists ? prev.filter((x) => x !== p) : [...prev, p];
      if (!exists) setPreviewPlatform(p);
      return next;
    });
  };

  // Upload em Streaming Binário Direto (Zero Perda de Bitrate e Qualidade Máxima)
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setMediaFile(file);
    const isVid = file.type.startsWith("video/");
    setMediaType(isVid ? "video" : "image");
    setUploading(true);

    // Extrai metadados do vídeo para auditoria de resolução
    if (isVid) {
      const vEl = document.createElement("video");
      const metaBlobUrl = URL.createObjectURL(file);
      vEl.preload = "metadata";
      vEl.onloadedmetadata = () => {
        window.URL.revokeObjectURL(metaBlobUrl);
        setMediaMeta({
          width: vEl.videoWidth,
          height: vEl.videoHeight,
          duration: Math.round(vEl.duration),
          sizeBytes: file.size,
        });
      };
      vEl.onerror = () => {
        window.URL.revokeObjectURL(metaBlobUrl);
      };
      vEl.src = metaBlobUrl;
    } else {
      const imgEl = new window.Image();
      const metaBlobUrl = URL.createObjectURL(file);
      imgEl.onload = () => {
        window.URL.revokeObjectURL(metaBlobUrl);
        setMediaMeta({
          width: imgEl.naturalWidth,
          height: imgEl.naturalHeight,
          duration: 0,
          sizeBytes: file.size,
        });
      };
      imgEl.onerror = () => {
        window.URL.revokeObjectURL(metaBlobUrl);
      };
      imgEl.src = metaBlobUrl;
    }

    // 1. Registra ativo com ciclo de vida (state: 'prepared') e obtém URL assinada R2
    try {
      const prepared = await prepareAssetFn({
        data: {
          originalName: file.name,
          mimeType: file.type,
          sizeBytes: file.size,
          width: undefined,
          height: undefined,
          durationSeconds: undefined,
        },
      });

      if (!prepared?.uploadUrl) {
        throw new Error(
          tr(
            "No se recibió URL de carga para el archivo.",
            "Não foi possível obter a URL de envio do arquivo.",
            "Upload URL was not returned for the file.",
          ),
        );
      }

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 60_000);
      let putRes: Response;
      try {
        putRes = await fetch(prepared.uploadUrl, {
          method: "PUT",
          headers: { "Content-Type": file.type },
          body: file,
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timeoutId);
      }

      if (!putRes.ok) {
        throw new Error(
          tr(
            `Error al subir el archivo al almacenamiento (HTTP ${putRes.status}).`,
            `Falha ao enviar o arquivo ao armazenamento (HTTP ${putRes.status}).`,
            `Failed to upload file to storage (HTTP ${putRes.status}).`,
          ),
        );
      }

      // Validação HEAD no R2 promovendo o ativo para state: 'ready'
      const readyAsset = await completeAssetFn({
        data: { assetId: prepared.assetId },
      });

      if (mediaUrl && mediaUrl.startsWith("blob:")) {
        URL.revokeObjectURL(mediaUrl);
      }
      setAssetId(readyAsset.id);
      setMediaUrl(URL.createObjectURL(file));
      toast.success(
        isVid
          ? tr(
              "¡Video cargado y verificado en R2 con calidad original!",
              "Vídeo carregado e verificado no R2 (qualidade original preservada)!",
              "Video uploaded and verified in R2!",
            )
          : tr(
              "¡Imagen cargada y verificada correctamente!",
              "Imagem de alta resolução carregada e verificada com sucesso!",
              "Image uploaded and verified successfully!",
            ),
      );
      return;
    } catch (err: any) {
      console.error("Falha no upload do ativo:", err);
      const isAbort = err?.name === "AbortError";
      toast.error(
        isAbort
          ? tr(
              "Tiempo de espera agotado al subir el archivo (60 s). Intenta nuevamente.",
              "Tempo limite excedido ao enviar o arquivo (60 s). Tente novamente.",
              "File upload timed out (60 s). Please try again.",
            )
          : err?.message ||
              tr(
                "Error al subir el archivo al almacenamiento.",
                "Falha no envio do arquivo para o armazenamento.",
                "Failed to upload file to storage.",
              ),
      );
    } finally {
      setUploading(false);
    }
  };

  // Carregar mídia de demonstração para testes instantâneos
  const handleLoadDemoMedia = (type: "video" | "image") => {
    if (mediaUrl && mediaUrl.startsWith("blob:")) {
      URL.revokeObjectURL(mediaUrl);
    }
    setAssetId(null);
    setMediaType(type);
    setMediaUrl(DEMO_MEDIA_SAMPLES[type]);
    setMediaFile(null);
    setIsPlaying(true);
    toast.success(
      type === "video"
        ? tr("Video de demostración 9:16 activado.", "Mídia de demonstração (Vídeo 9:16) ativada!", "Demo 9:16 video loaded!")
        : tr("Imagen de demostración activada.", "Mídia de demonstração (Imagem Promocional) ativada!", "Demo image loaded!"),
    );
  };

  // Inserir Emoji na posição do cursor
  const handleInsertEmoji = (emoji: string) => {
    setBaseCaption((prev) => prev + " " + emoji);
  };

  // Inserir Hashtag
  const handleInsertHashtag = (tag: string) => {
    setBaseCaption((prev) => {
      if (prev.includes(tag)) return prev;
      return prev.trim() + " " + tag;
    });
  };

  // Alternar Play/Pause no vídeo do simulador
  const togglePlayPause = () => {
    if (!videoRef.current) return;
    if (isPlaying) {
      videoRef.current.pause();
      setIsPlaying(false);
    } else {
      videoRef.current.play().catch(() => {});
      setIsPlaying(true);
    }
  };

  // Alternar Like no simulador
  const togglePreviewLike = () => {
    if (previewLiked) {
      setPreviewLiked(false);
      setPreviewLikeCount((c) => c - 1);
    } else {
      setPreviewLiked(true);
      setPreviewLikeCount((c) => c + 1);
      toast.success(tr("Interacción de Me gusta simulada.", "Interação de Like simulada!", "Like interaction simulated."));
    }
  };

  // Validação em tempo real (espelha regras do backend V20A-2)
  const validationErrors = useMemo(() => {
    const errors: string[] = [];
    if (availablePlatforms.length === 0) {
      errors.push(
        tr(
          "Conecta una red social activa en Conexiones para publicar.",
          "Conecte uma rede social ativa em Conexões para publicar.",
          "Connect an active social account in Connections to publish.",
        ),
      );
      return errors;
    }
    if (!selectedPlatforms.length) {
      errors.push(
        tr(
          "Selecciona al menos una red social.",
          "Selecione ao menos uma rede social.",
          "Select at least one social network.",
        ),
      );
    }
    if (!mediaUrl && !baseCaption.trim()) {
      errors.push(
        tr(
          "Agrega un video/foto o un texto.",
          "Adicione um vídeo/foto ou um texto.",
          "Add a photo/video or caption text.",
        ),
      );
    }
    if (selectedPlatforms.includes("youtube") && !youtubeTitle.trim()) {
      errors.push(
        tr(
          "YouTube requiere un título obligatorio (máx. 100 car.).",
          "YouTube exige um título obrigatório (máx. 100 car.).",
          "YouTube requires a title (max 100 chars).",
        ),
      );
    }
    if (selectedPlatforms.includes("instagram")) {
      if (!mediaUrl) {
        errors.push(
          tr(
            "Instagram requiere una imagen o video para publicar.",
            "Instagram exige imagem ou vídeo para publicação.",
            "Instagram requires an image or video to publish.",
          ),
        );
      }
      if (baseCaption.trim().length > 2200) {
        errors.push(
          tr(
            "Instagram permite hasta 2.200 caracteres en la descripción.",
            "Instagram permite até 2.200 caracteres na legenda.",
            "Instagram allows up to 2,200 characters in captions.",
          ),
        );
      }
    }
    if (selectedPlatforms.includes("telegram")) {
      const len = baseCaption.trim().length;
      if (!mediaUrl && !len) {
        errors.push(
          tr(
            "Telegram requiere texto o multimedia para publicar.",
            "Telegram exige texto ou mídia para publicação.",
            "Telegram requires text or media to publish.",
          ),
        );
      } else if (mediaUrl && len > 1024) {
        errors.push(
          tr(
            "Telegram permite hasta 1024 caracteres cuando hay foto o video.",
            "Telegram permite até 1024 caracteres quando há foto ou vídeo.",
            "Telegram allows up to 1,024 characters with photo or video.",
          ),
        );
      } else if (!mediaUrl && len > 4096) {
        errors.push(
          tr(
            "Telegram permite hasta 4096 caracteres en mensajes de texto.",
            "Telegram permite até 4096 caracteres em mensagens de texto.",
            "Telegram allows up to 4,096 characters in text messages.",
          ),
        );
      }
    }
    if (isScheduled) {
      if (!scheduledDate || !scheduledTime) {
        errors.push(
          tr(
            "Define la fecha y hora para programar la publicación.",
            "Defina a data e horário para a programação.",
            "Set a date and time to schedule the post.",
          ),
        );
      } else {
        const ts = new Date(`${scheduledDate}T${scheduledTime}:00`).getTime();
        if (Number.isNaN(ts) || ts < Date.now() - 60_000) {
          errors.push(
            tr(
              "La fecha programada debe ser futura.",
              "A data e horário agendados devem estar no futuro.",
              "The scheduled date and time must be in the future.",
            ),
          );
        }
      }
    }
    return errors;
  }, [availablePlatforms.length, selectedPlatforms, mediaUrl, baseCaption, youtubeTitle, isScheduled, scheduledDate, scheduledTime, tr]);

  const isValid = validationErrors.length === 0;

  // Disparo de publicação
  const handleSubmit = async () => {
    if (!isValid) {
      toast.error(validationErrors[0]);
      return;
    }

    setSubmitting(true);
    try {
      const scheduledIso = isScheduled && scheduledDate && scheduledTime
        ? new Date(`${scheduledDate}T${scheduledTime}:00`).toISOString()
        : null;

      const visitPrefix = tr("👉 Accede:", "👉 Acesse:", "👉 Visit:");
      const targets = selectedPlatforms.map((platform) => {
        const list = activeAccountsByPlatform[platform] ?? [];
        const preferredId = selectedAccountIdByPlatform[platform];
        const acc = list.find((a) => a.id === preferredId) ?? list[0];
        return {
          platform,
          socialAccountId: acc?.id ?? null,
          customTitle: platform === "youtube" ? youtubeTitle : undefined,
          customCaption: platform === "facebook" && facebookLink.trim()
            ? `${baseCaption}\n\n${visitPrefix} ${facebookLink.trim()}`
            : baseCaption,
          platformSettings: {
            privacy_level: platform === "tiktok" ? tiktokPrivacy : undefined,
            is_commercial: platform === "tiktok" ? tiktokIsCommercial : undefined,
            made_for_kids: platform === "youtube" ? youtubeMadeForKids : undefined,
          },
        };
      });

      const res = await publishFn({
        data: {
          assetId,
          mediaUrl,
          mediaType,
          baseCaption,
          scheduledAt: scheduledIso,
          targets,
        },
      });

      if (res?.ok) {
        if (isScheduled) {
          try { window.localStorage.removeItem(SOCIAL_DRAFT_KEY); } catch {}
          setBaseCaption("");
          setYoutubeTitle("");
          toast.success(
            tr(
              "¡Publicación programada con éxito para los canales seleccionados!",
              "Publicação agendada com sucesso para os canais selecionados!",
              "Post scheduled successfully for the selected channels!",
            ),
          );
        } else {
          const results = res.results || [];
          const publishedCount = results.filter((r) => r.status === "published").length;
          const awaitingCreatorCount = results.filter((r) => r.status === "awaiting_creator_post").length;
          const failedCount = results.filter((r) => ["failed", "failed_terminal"].includes(r.status)).length;
          const inProgressCount = results.filter((r) => ["processing", "retry_wait", "pending", "leased"].includes(r.status)).length;

          if (publishedCount > 0 && failedCount === 0 && awaitingCreatorCount === 0 && inProgressCount === 0) {
            try { window.localStorage.removeItem(SOCIAL_DRAFT_KEY); } catch {}
            setBaseCaption("");
            setYoutubeTitle("");
            toast.success(
              tr(
                `¡Publicado con éxito en ${publishedCount} ${publishedCount === 1 ? "canal" : "canales"}!`,
                `Publicado com sucesso em ${publishedCount} ${publishedCount === 1 ? "canal" : "canais"}!`,
                `Published successfully to ${publishedCount} ${publishedCount === 1 ? "channel" : "channels"}!`,
              ),
            );
          } else if (awaitingCreatorCount > 0 && failedCount === 0 && publishedCount === 0) {
            toast.info(
              tr(
                "Enviado a la bandeja de TikTok. El creador debe completar la publicación en la app.",
                "Enviado para a caixa de entrada do TikTok. O criador deve concluir a postagem no aplicativo.",
                "Sent to TikTok inbox. The creator must finish posting in the TikTok app.",
              ),
            );
          } else if (publishedCount > 0 || awaitingCreatorCount > 0) {
            const failedNames = results
              .filter((r) => ["failed", "failed_terminal"].includes(r.status))
              .map((r) => r.platform)
              .join(", ");
            const detail = failedNames ? ` (${failedNames})` : "";
            toast.warning(
              tr(
                `Publicación parcial completada${detail}. Revisa los detalles en el historial.`,
                `Publicação parcial concluída${detail}. Verifique os detalhes no histórico.`,
                `Partially published${detail}. Check details in history.`,
              ),
            );
          } else if (inProgressCount > 0 && failedCount === 0) {
            toast.info(
              tr(
                "Publicación en procesamiento asíncrono. Sigue la confirmación en el historial.",
                "Publicação em processamento assíncrono. Acompanhe a confirmação no histórico.",
                "Post is processing asynchronously. Track confirmation in history.",
              ),
            );
          } else {
            const firstError = results.find((r) => r.error)?.error || tr("Error en el envío.", "Erro no envio.", "Publishing error.");
            toast.error(
              tr(
                `Error al publicar en los canales: ${firstError}`,
                `Falha ao publicar nos canais: ${firstError}`,
                `Failed to publish to channels: ${firstError}`,
              ),
            );
          }
        }
        onPublished?.();
      }
    } catch (e: any) {
      toast.error(
        e?.message || tr("Error al publicar contenido.", "Erro ao publicar conteúdo.", "Failed to publish content."),
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Coluna Esquerda: Formulário de Criação & Edição (7 colunas) */}
      <div className="lg:col-span-7 space-y-6 bg-[var(--panel)] border border-[color:var(--hairline)] rounded-2xl p-5 sm:p-6 shadow-sm">
        
        {/* 1. Seleção de Redes Sociais (Somente Conexões Ativas) */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <span>{tr("1. Destinos de la Publicación (Conexiones Activas)", "1. Destinos da Publicação (Conexões Ativas)", "1. Publishing Destinations (Active Connections)")}</span>
            </Label>
            <span className="text-[11px] text-muted-foreground">
              {selectedPlatforms.length} {tr("de", "de", "of")} {availablePlatforms.length} {tr("seleccionadas", "selecionadas", "selected")}
            </span>
          </div>

          {accountsLoading ? (
            <div className="flex items-center gap-2 p-3 rounded-xl bg-muted/30 border border-[color:var(--hairline)] text-xs text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" />
              <span>{tr("Verificando conexiones activas...", "Verificando conexões ativas...", "Checking active connections...")}</span>
            </div>
          ) : availablePlatforms.length === 0 ? (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs">
              <div className="space-y-0.5">
                <p className="font-semibold text-foreground">
                  {tr("Ninguna red social activa para publicar", "Nenhuma rede social ativa para publicar", "No active social network to publish")}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {tr(
                    "Conecta una cuenta activa de Instagram, Facebook o canal de Telegram en Conexiones para habilitarla aquí.",
                    "Conecte uma conta ativa de Instagram, Facebook ou canal de Telegram em Conexões para habilitá-la aqui.",
                    "Connect an active Instagram, Facebook, or Telegram channel in Connections to enable it here.",
                  )}
                </p>
              </div>
              <Link
                to="/app/conexao"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground font-semibold text-xs shrink-0 hover:opacity-90 transition"
              >
                <ExternalLink className="size-3.5" />
                <span>{tr("Ir a Conexiones", "Ir para Conexões", "Go to Connections")}</span>
              </Link>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {availablePlatforms.map((platform) => {
                  const isSelected = selectedPlatforms.includes(platform);
                  const meta = PLATFORM_META[platform as "instagram" | "facebook" | "telegram"];
                  const accList = activeAccountsByPlatform[platform] ?? [];
                  const activeAcc =
                    accList.find((a) => a.id === selectedAccountIdByPlatform[platform]) ?? accList[0];
                  const handleLabel = activeAcc?.display_name || (activeAcc?.username ? `@${activeAcc.username.replace(/^@/, "")}` : null);

                  return (
                    <button
                      key={platform}
                      type="button"
                      onClick={() => togglePlatform(platform)}
                      className={`flex items-center gap-2.5 p-2.5 rounded-xl border text-left transition-all ${
                        isSelected
                          ? meta.activeCls
                          : "bg-muted/30 border-transparent text-muted-foreground opacity-65 hover:opacity-100"
                      }`}
                    >
                      {platform === "instagram" && <InstagramGlyph className="size-4 text-[#E1306C] shrink-0" />}
                      {platform === "facebook" && <FacebookGlyph className="size-4 text-[#0084FF] shrink-0" />}
                      {platform === "telegram" && <TelegramGlyph className="size-4 text-[#229ED9] shrink-0" />}
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold truncate">{meta.label}</div>
                        {handleLabel && (
                          <div className="text-[10px] text-muted-foreground truncate">
                            {handleLabel}
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Se houver múltiplas páginas/canais ativos numa mesma rede selecionada, permite escolher qual usar */}
              {selectedPlatforms.some((p) => (activeAccountsByPlatform[p]?.length ?? 0) > 1) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                  {selectedPlatforms
                    .filter((p) => (activeAccountsByPlatform[p]?.length ?? 0) > 1)
                    .map((p) => {
                      const list = activeAccountsByPlatform[p] ?? [];
                      return (
                        <div key={`acc-select-${p}`} className="flex items-center gap-2 text-[11px]">
                          <span className="font-semibold text-muted-foreground capitalize shrink-0">
                            {tr("Cuenta", "Conta", "Account")} {p}:
                          </span>
                          <select
                            value={selectedAccountIdByPlatform[p] ?? list[0]?.id ?? ""}
                            onChange={(e) =>
                              setSelectedAccountIdByPlatform((prev) => ({
                                ...prev,
                                [p]: e.target.value,
                              }))
                            }
                            className="flex-1 h-7 px-2 rounded-lg bg-background border border-[color:var(--hairline)] text-xs text-foreground focus:outline-none"
                          >
                            {list.map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.display_name || (a.username ? `@${a.username}` : a.external_id)}
                              </option>
                            ))}
                          </select>
                        </div>
                      );
                    })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* 2. Upload de Mídia (Vídeo ou Foto) para Cloudflare R2 */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <span>{tr("2. Multimedia (Video Vertical o Imagen)", "2. Mídia (Vídeo Vertical ou Imagem)", "2. Media (Vertical Video or Image)")}</span>
            </Label>
            
            {/* Opções de Mídia de Demonstração */}
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] text-muted-foreground hidden sm:inline">{tr("Probar con:", "Testar com:", "Try with:")}</span>
              <button
                type="button"
                onClick={() => handleLoadDemoMedia("video")}
                className="text-[10.5px] px-2 py-0.5 rounded-md bg-muted/60 hover:bg-muted text-foreground font-medium flex items-center gap-1 transition"
                title={tr("Cargar video vertical de prueba", "Carregar vídeo vertical de teste", "Load demo vertical video")}
              >
                <Film className="size-3 text-primary" />
                <span>{tr("Video Demo", "Vídeo Demo", "Demo Video")}</span>
              </button>
              <button
                type="button"
                onClick={() => handleLoadDemoMedia("image")}
                className="text-[10.5px] px-2 py-0.5 rounded-md bg-muted/60 hover:bg-muted text-foreground font-medium flex items-center gap-1 transition"
                title={tr("Cargar imagen de prueba", "Carregar imagem promocional de teste", "Load demo image")}
              >
                <ImageIcon className="size-3 text-emerald-500" />
                <span>{tr("Foto Demo", "Foto Demo", "Demo Photo")}</span>
              </button>
            </div>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="video/mp4,video/quicktime,video/webm,image/jpeg,image/png,image/webp"
            onChange={handleFileChange}
            className="hidden"
          />

          {!mediaUrl ? (
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="w-full border-2 border-dashed border-[color:var(--hairline)] hover:border-primary/50 hover:bg-muted/20 rounded-2xl p-6 flex flex-col items-center justify-center gap-2 text-center transition-all cursor-pointer group"
            >
              {uploading ? (
                <>
                  <Loader2 className="size-8 text-primary animate-spin" />
                  <p className="text-xs font-semibold text-foreground">
                    {tr("Subiendo archivo multimedia a Cloudflare R2…", "Enviando mídia para o Cloudflare R2…", "Uploading media to Cloudflare R2…")}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {tr("Preparando formato vertical para Instagram y Facebook", "Otimizando formato vertical para Instagram e Facebook", "Preparing vertical format for Instagram and Facebook")}
                  </p>
                </>
              ) : (
                <>
                  <div className="size-11 rounded-full bg-primary/10 flex items-center justify-center text-primary group-hover:scale-110 transition-transform">
                    <Upload className="size-5" />
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-foreground">
                      {tr("Haz clic para seleccionar el archivo (Video 9:16 o Imagen)", "Clique para selecionar o arquivo (Vídeo 9:16 ou Imagem)", "Click to select a file (9:16 Video or Image)")}
                    </p>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      {tr("Soporta MP4, MOV, WebM, JPG, PNG y WebP • Almacenado en CDN R2", "Suporta MP4, MOV, WebM, JPG, PNG e WebP • Armazenado no CDN R2", "Supports MP4, MOV, WebM, JPG, PNG, and WebP • Stored on R2 CDN")}
                    </p>
                  </div>
                </>
              )}
            </button>
          ) : (
            <div className="flex items-center justify-between p-3.5 bg-muted/30 border border-[color:var(--hairline)] rounded-xl">
              <div className="flex items-center gap-3 min-w-0">
                <div className="size-10 rounded-lg bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-600 shrink-0">
                  {mediaType === "video" ? <Film className="size-5" /> : <ImageIcon className="size-5" />}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="text-xs font-semibold text-foreground truncate">
                      {mediaFile?.name ||
                        (mediaType === "video"
                          ? tr("Video vertical seleccionado", "Vídeo vertical selecionado", "Selected vertical video")
                          : tr("Imagen promocional", "Imagem promocional", "Promotional image"))}
                    </p>
                    <Badge variant="secondary" className="text-[10px] uppercase font-bold h-4">
                      {mediaType}
                    </Badge>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    {tr("Almacenado en Cloudflare R2 • Listo para publicación simultánea en calidad nativa", "Armazenado no Cloudflare R2 • Pronto para publicação simultânea em qualidade nativa", "Stored on Cloudflare R2 • Ready for simultaneous native-quality publishing")}
                  </p>

                  {/* Selo de Qualidade Máxima & Auditoria de Resolução */}
                  <div className="flex flex-wrap items-center gap-1.5 pt-1.5">
                    {mediaType === "video" ? (
                      <>
                        <Badge className="bg-emerald-500/10 text-emerald-600 border-emerald-500/20 text-[10px] font-bold flex items-center gap-1 h-5">
                          <Sparkles className="size-3" />
                          <span>
                            {mediaMeta.width && mediaMeta.width >= 2160
                              ? "4K Ultra HD (3840×2160)"
                              : mediaMeta.height && mediaMeta.height >= 1080
                              ? tr("1080p Full HD (Calidad máxima)", "1080p Full HD (Qualidade Máxima)", "1080p Full HD (Max Quality)")
                              : tr("HD 720p optimizado", "HD 720p Otimizado", "Optimized 720p HD")}
                          </span>
                        </Badge>
                        <Badge variant="outline" className="text-[9.5px] text-muted-foreground border-[color:var(--hairline)] h-5">
                          {tr("Bitrate original preservado", "Bitrate Original Preservado", "Original Bitrate Preserved")}
                        </Badge>
                        {mediaMeta.duration ? (
                          <span className="text-[10.5px] text-muted-foreground font-medium">
                            • {mediaMeta.duration}s
                          </span>
                        ) : null}
                        {mediaMeta.sizeBytes ? (
                          <span className="text-[10.5px] text-muted-foreground font-medium">
                            • {(mediaMeta.sizeBytes / (1024 * 1024)).toFixed(1)} MB
                          </span>
                        ) : null}
                      </>
                    ) : (
                      <>
                        <Badge className="bg-emerald-500/10 text-emerald-600 border-emerald-500/20 text-[10px] font-bold flex items-center gap-1 h-5">
                          <Sparkles className="size-3" />
                          <span>{tr("Alta resolución (Original)", "Alta Resolução (Original)", "High Resolution (Original)")}</span>
                        </Badge>
                        {mediaMeta.sizeBytes ? (
                          <span className="text-[10.5px] text-muted-foreground font-medium">
                            {(mediaMeta.sizeBytes / (1024 * 1024)).toFixed(1)} MB
                          </span>
                        ) : null}
                      </>
                    )}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => fileInputRef.current?.click()}
                  className="h-8 px-2 text-xs text-muted-foreground hover:text-foreground"
                >
                  {tr("Cambiar", "Trocar", "Replace")}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setMediaUrl(null);
                    setMediaFile(null);
                    setAssetId(null);
                  }}
                  className="text-muted-foreground hover:text-red-500 h-8 px-2"
                >
                  <X className="size-4" />
                </Button>
              </div>
            </div>
          )}
        </div>

        {/* 3. Texto Mestre & Ferramentas de Engajamento */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              {tr("3. Texto principal (Copy y mensaje)", "3. Texto Mestre (Copy e Mensagem Principal)", "3. Master Copy (Main Caption)")}
            </Label>
          </div>

          {/* Barra Rápida de Emojis */}
          <div className="flex flex-wrap items-center gap-1 p-1.5 rounded-xl bg-muted/40 border border-[color:var(--hairline)]">
            <span className="text-[10px] font-semibold text-muted-foreground px-1 flex items-center gap-1">
              <Smile className="size-3" /> Emojis:
            </span>
            {QUICK_EMOJIS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => handleInsertEmoji(emoji)}
                className="size-6 text-sm hover:scale-125 transition-transform flex items-center justify-center rounded hover:bg-muted"
                title={tr(`Insertar ${emoji}`, `Inserir ${emoji}`, `Insert ${emoji}`)}
              >
                {emoji}
              </button>
            ))}
          </div>

          <Textarea
            rows={4}
            value={baseCaption}
            onChange={(e) => setBaseCaption(e.target.value)}
            placeholder={tr("Escribe el texto principal de la publicación...", "Escreva a legenda principal do post...", "Write the main post caption...")}
            className="text-xs leading-relaxed resize-none rounded-xl bg-muted/30 font-medium"
          />

          {/* Barra de Hashtags Recomendadas */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-semibold text-muted-foreground flex items-center gap-0.5">
              <Hash className="size-2.5" /> Hashtags:
            </span>
            {quickHashtags.map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => handleInsertHashtag(tag)}
                className="text-[10px] px-2 py-0.5 rounded-full bg-muted/50 hover:bg-muted border border-[color:var(--hairline)] text-muted-foreground hover:text-foreground transition"
              >
                {tag}
              </button>
            ))}
          </div>

          <div className="flex justify-between items-center text-[11px] text-muted-foreground px-1">
            <span>
              {selectedPlatforms.length > 0
                ? tr(
                    `Usado en ${selectedPlatforms.map((p) => PLATFORM_META[p as "instagram" | "facebook" | "telegram"]?.label ?? p).join(", ")}`,
                    `Usado em ${selectedPlatforms.map((p) => PLATFORM_META[p as "instagram" | "facebook" | "telegram"]?.label ?? p).join(", ")}`,
                    `Used on ${selectedPlatforms.map((p) => PLATFORM_META[p as "instagram" | "facebook" | "telegram"]?.label ?? p).join(", ")}`,
                  )
                : tr("Selecciona una conexión activa arriba", "Selecione uma conexão ativa acima", "Select an active connection above")}
            </span>
            <span className={baseCaption.length > 2100 ? "text-amber-500 font-bold" : ""}>
              {baseCaption.length} / 2200 {tr("car.", "car.", "chars")}
            </span>
          </div>
        </div>

        {/* 4. Validações Condicionais por Plataforma */}
        <div className="space-y-3.5 pt-2 border-t border-[color:var(--hairline)]">
          {/* YouTube Shorts (Exige Título Obrigatório) */}
          {selectedPlatforms.includes("youtube") && (
            <div className="p-3.5 rounded-xl bg-[#FF0000]/5 border border-[#FF0000]/20 space-y-2.5 animate-in fade-in duration-200">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                  <YouTubeGlyph className="size-3.5 text-[#FF0000]" />
                  <span>{tr("Configuración de YouTube Shorts", "Configuração do YouTube Shorts", "YouTube Shorts Settings")}</span>
                </div>
                <Badge variant="destructive" className="text-[10px] h-4 uppercase font-bold">
                  {tr("Título obligatorio", "Título Obrigatório", "Title required")}
                </Badge>
              </div>

              <div>
                <Label className="text-[11px] font-semibold text-foreground">
                  {tr("Título del Video / Short (Máx. 100 caracteres) *", "Título do Vídeo / Short (Máx. 100 caracteres) *", "Video / Short Title (Max 100 chars) *")}
                </Label>
                <Input
                  value={youtubeTitle}
                  onChange={(e) => setYoutubeTitle(e.target.value.slice(0, 100))}
                  placeholder={tr("Ej: Conoce las novedades oficiales de la semana", "Ex: Conheça as Novidades Oficiais da Semana", "e.g. Check out this week's official updates")}
                  className="mt-1 h-8 text-xs bg-background"
                />
                <div className="flex justify-between items-center text-[10px] text-muted-foreground mt-1">
                  <span>{tr("Aparece destacado en la cuadrícula de Shorts", "Aparece em destaque na grade do Shorts", "Highlighted in the Shorts feed")}</span>
                  <span>{youtubeTitle.length} / 100 {tr("car.", "car.", "chars")}</span>
                </div>
              </div>

              <div className="flex items-center justify-between pt-1 text-xs">
                <span className="text-[11px] text-muted-foreground">{tr("Clasificación COPPA:", "Classificação COPPA:", "COPPA rating:")}</span>
                <span className="text-[11px] font-semibold text-foreground">{tr("No es contenido infantil", "Não é conteúdo infantil", "Not made for kids")}</span>
              </div>
            </div>
          )}

          {/* TikTok (Exige Privacidad e Declaração Comercial) */}
          {selectedPlatforms.includes("tiktok") && (
            <div className="p-3.5 rounded-xl bg-foreground/5 border border-foreground/15 space-y-2.5 animate-in fade-in duration-200">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                  <TikTokGlyph className="size-3.5 text-foreground" />
                  <span>{tr("Configuración de publicación de TikTok", "Configuração de Publicação do TikTok", "TikTok Publishing Settings")}</span>
                </div>
                <span className="text-[10px] text-muted-foreground font-semibold">Content Posting API</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <Label className="text-[11px] font-semibold text-foreground">{tr("Privacidad del video", "Privacidade do Vídeo", "Video Privacy")}</Label>
                  <select
                    value={tiktokPrivacy}
                    onChange={(e: any) => setTiktokPrivacy(e.target.value)}
                    className="mt-1 w-full h-8 px-2.5 text-xs bg-background border border-[color:var(--hairline)] rounded-lg font-medium text-foreground focus:outline-none"
                  >
                    <option value="PUBLIC_TO_EVERYONE">{tr("Público para todos", "Público para todos", "Public to everyone")}</option>
                    <option value="MUTUAL_FOLLOW_FRIENDS">{tr("Solo amigos mutuos", "Apenas amigos mútuos", "Mutual friends only")}</option>
                    <option value="SELF_ONLY">{tr("Solo yo (privado)", "Apenas eu (privado)", "Only me (private)")}</option>
                  </select>
                </div>

                <div className="flex items-center justify-between pt-4 sm:pt-0">
                  <div className="pr-2">
                    <Label className="text-[11px] font-semibold text-foreground">{tr("Divulgación comercial", "Divulgação Comercial", "Commercial Disclosure")}</Label>
                    <p className="text-[10px] text-muted-foreground">{tr("Video promocional / de producto", "Vídeo promocional / de produto", "Promotional / product video")}</p>
                  </div>
                  <Switch checked={tiktokIsCommercial} onCheckedChange={setTiktokIsCommercial} />
                </div>
              </div>
            </div>
          )}

          {/* Facebook Link Clicável */}
          {selectedPlatforms.includes("facebook") && (
            <div className="p-3.5 rounded-xl bg-[#0084FF]/5 border border-[#0084FF]/20 space-y-2 animate-in fade-in duration-200">
              <div className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                <FacebookGlyph className="size-3.5 text-[#0084FF]" />
                <span>{tr("Enlace clicable en Facebook (Opcional)", "Link Clicável no Facebook (Opcional)", "Clickable Facebook Link (Optional)")}</span>
              </div>
              <Input
                value={facebookLink}
                onChange={(e) => setFacebookLink(e.target.value)}
                placeholder={tr("https://tuempresa.com/novedades", "https://suaempresa.com.br/novidades", "https://yourcompany.com/news")}
                className="h-8 text-xs bg-background"
              />
              <p className="text-[10px] text-muted-foreground">
                {tr("En Facebook este enlace aparece en azul y clicable directamente en la publicación.", "No Facebook este link fica azul e clicável diretamente no post.", "On Facebook this link appears blue and clickable directly in the post.")}
              </p>
            </div>
          )}
        </div>

        {/* 5. Programação de Data e Horário */}
        <div className="pt-2 border-t border-[color:var(--hairline)] space-y-3">
          <div className="flex items-center justify-between">
            <div className="space-y-0.5">
              <Label className="text-xs font-bold text-foreground">
                {tr("Programar publicación", "Programar Publicação", "Schedule post")}
              </Label>
              <p className="text-[11px] text-muted-foreground">
                {tr(
                  "Envío automatizado en el horario óptimo configurado en el CRM",
                  "Disparo automatizado em horário de pico calculado pelo CRM",
                  "Automated publishing at your scheduled peak time",
                )}
              </p>
            </div>
            <Switch checked={isScheduled} onCheckedChange={setIsScheduled} />
          </div>

          {isScheduled && (
            <div className="grid grid-cols-2 gap-3 p-3 rounded-xl bg-muted/30 border border-[color:var(--hairline)] animate-in fade-in duration-150">
              <div>
                <Label className="text-[11px] font-semibold text-foreground">{tr("Fecha", "Data", "Date")}</Label>
                <Input
                  type="date"
                  value={scheduledDate}
                  onChange={(e) => setScheduledDate(e.target.value)}
                  className="mt-1 h-8 text-xs bg-background"
                />
              </div>
              <div>
                <Label className="text-[11px] font-semibold text-foreground">
                  {tr("Horario recomendado", "Horário Recomendado", "Recommended time")}
                </Label>
                <Input
                  type="time"
                  value={scheduledTime}
                  onChange={(e) => setScheduledTime(e.target.value)}
                  className="mt-1 h-8 text-xs bg-background"
                />
              </div>
            </div>
          )}
        </div>

        {/* Botão de Envio */}
        <div className="pt-3">
          {!isValid && (
            <div className="mb-3 flex items-center gap-2 p-2.5 rounded-lg bg-amber-500/10 text-amber-600 text-xs">
              <AlertCircle className="size-4 shrink-0" />
              <span>{validationErrors[0]}</span>
            </div>
          )}

          <Button
            type="button"
            disabled={!isValid || submitting || uploading}
            title={!isValid ? validationErrors[0] : undefined}
            onClick={handleSubmit}
            className="w-full h-11 text-sm font-bold bg-[color:var(--brand)] text-primary-foreground hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed disabled:shadow-none transition shadow-md rounded-xl"
          >
            {submitting ? (
              <>
                <Loader2 className="size-4 mr-2 animate-spin" />
                <span>{tr("Procesando envío multicanal…", "Processando envio multicanal…", "Processing multichannel publish…")}</span>
              </>
            ) : isScheduled ? (
              <>
                <Calendar className="size-4 mr-2" />
                <span>
                  {tr(
                    `Programar publicación (${selectedPlatforms.length} ${selectedPlatforms.length === 1 ? "red" : "redes"})`,
                    `Agendar publicação (${selectedPlatforms.length} ${selectedPlatforms.length === 1 ? "rede" : "redes"})`,
                    `Schedule post (${selectedPlatforms.length} ${selectedPlatforms.length === 1 ? "network" : "networks"})`,
                  )}
                </span>
              </>
            ) : (
              <>
                <Send className="size-4 mr-2" />
                <span>
                  {tr(
                    `Publicar ahora en ${selectedPlatforms.length} ${selectedPlatforms.length === 1 ? "red" : "redes"}`,
                    `Publicar agora em ${selectedPlatforms.length} ${selectedPlatforms.length === 1 ? "rede" : "redes"}`,
                    `Publish now to ${selectedPlatforms.length} ${selectedPlatforms.length === 1 ? "network" : "networks"}`,
                  )}
                </span>
              </>
            )}
          </Button>
        </div>
      </div>

      {/* Coluna Direita: Simulador de Smartphone Realista & Safe Zones (5 colunas) */}
      <div className="lg:col-span-5 space-y-3 sticky top-4">
        {/* Barra de Controle do Simulador */}
        <div className="flex items-center justify-between px-1">
          <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
            {tr("Vista previa 9:16", "Pré-visualização 9:16", "9:16 Preview")}
          </Label>

          <div className="flex items-center gap-2">
            {/* Toggle de Zonas Seguras */}
            <button
              type="button"
              onClick={() => setShowSafeZones((v) => !v)}
              className={`text-[10.5px] px-2 py-1 rounded-lg border font-semibold flex items-center gap-1 transition ${
                showSafeZones
                  ? "bg-emerald-500/10 text-emerald-600 border-emerald-500/30"
                  : "bg-muted/40 text-muted-foreground border-transparent hover:text-foreground"
              }`}
              title={tr("Mostrar líneas seguras donde los botones no tapan el texto", "Exibir linhas de segurança onde os botões não tapam os textos", "Show safe zone guides so UI buttons do not cover text")}
            >
              <ShieldCheck className="size-3" />
              <span>Safe Zones</span>
            </button>

            {/* Alternador de Plataforma para o Preview (somente conexões ativas) */}
            {availablePlatforms.length > 0 && (
              <div className="flex gap-1 bg-muted/50 p-0.5 rounded-lg border border-[color:var(--hairline)]">
                {availablePlatforms.includes("instagram") && (
                  <button
                    type="button"
                    onClick={() => setPreviewPlatform("instagram")}
                    className={`p-1.5 rounded-md text-xs transition-colors ${
                      previewPlatform === "instagram" ? "bg-[#E1306C] text-white shadow-xs" : "hover:bg-muted text-muted-foreground"
                    }`}
                    title={tr("Vista previa Instagram", "Prévia Instagram", "Instagram Preview")}
                  >
                    <InstagramGlyph className="size-3.5" />
                  </button>
                )}
                {availablePlatforms.includes("facebook") && (
                  <button
                    type="button"
                    onClick={() => setPreviewPlatform("facebook")}
                    className={`p-1.5 rounded-md text-xs transition-colors ${
                      previewPlatform === "facebook" ? "bg-[#0084FF] text-white shadow-xs" : "hover:bg-muted text-muted-foreground"
                    }`}
                    title={tr("Vista previa Facebook", "Prévia Facebook", "Facebook Preview")}
                  >
                    <FacebookGlyph className="size-3.5" />
                  </button>
                )}
                {availablePlatforms.includes("telegram") && (
                  <button
                    type="button"
                    onClick={() => setPreviewPlatform("telegram")}
                    className={`p-1.5 rounded-md text-xs transition-colors ${
                      previewPlatform === "telegram" ? "bg-[#229ED9] text-white shadow-xs" : "hover:bg-muted text-muted-foreground"
                    }`}
                    title={tr("Vista previa Canal Telegram", "Prévia Canal Telegram", "Telegram Channel Preview")}
                  >
                    <TelegramGlyph className="size-3.5" />
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Mockup de Smartphone com Zonas Seguras Reais */}
        <div className="relative mx-auto w-full max-w-[285px] aspect-[9/16] bg-black rounded-[38px] overflow-hidden shadow-2xl border-4 border-muted/80 ring-1 ring-border select-none">
          
          {/* Mídia de Fundo (Vídeo com Autoplay/Pause ou Imagem em Alta Resolução) */}
          {mediaUrl ? (
            mediaType === "video" ? (
              <video
                ref={videoRef}
                src={mediaUrl}
                autoPlay
                loop
                muted={isMuted}
                playsInline
                className="w-full h-full object-cover cursor-pointer"
                onClick={togglePlayPause}
              />
            ) : (
              <img
                src={mediaUrl}
                alt={tr("Vista previa del contenido", "Preview de Conteúdo", "Content preview")}
                className="w-full h-full object-cover"
              />
            )
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center text-zinc-500 bg-zinc-950">
              <Play className="size-10 mb-2 opacity-30" />
              <p className="text-xs font-medium">
                {tr("Selecciona un video o imagen para ver la simulación", "Selecione um vídeo ou imagem para ver a simulação realista", "Select a video or image to see the realistic preview")}
              </p>
              <button
                type="button"
                onClick={() => handleLoadDemoMedia("video")}
                className="mt-3 text-[11px] px-3 py-1 rounded-full bg-zinc-800 text-zinc-200 hover:bg-zinc-700 transition"
              >
                {tr("Cargar Video Demo", "Carregar Vídeo Demo", "Load Demo Video")}
              </button>
            </div>
          )}

          {/* Controles Flutuantes de Mídia (Play/Pause e Áudio) */}
          {mediaUrl && (
            <div className="absolute top-3.5 right-3.5 z-30 flex items-center gap-1.5 pointer-events-auto">
              {mediaType === "video" && (
                <>
                  <button
                    type="button"
                    onClick={togglePlayPause}
                    className="size-7 rounded-full bg-black/60 backdrop-blur-md text-white flex items-center justify-center hover:bg-black/80 transition"
                    title={isPlaying ? tr("Pausar video", "Pausar vídeo", "Pause video") : tr("Reproducir video", "Reproduzir vídeo", "Play video")}
                  >
                    {isPlaying ? <Pause className="size-3.5" /> : <Play className="size-3.5 ml-0.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsMuted((m) => !m)}
                    className="size-7 rounded-full bg-black/60 backdrop-blur-md text-white flex items-center justify-center hover:bg-black/80 transition"
                    title={isMuted ? tr("Activar sonido", "Ativar som", "Unmute") : tr("Silenciar", "Mutar som", "Mute")}
                  >
                    {isMuted ? <VolumeX className="size-3.5" /> : <Volume2 className="size-3.5" />}
                  </button>
                </>
              )}
            </div>
          )}

          {/* Guia Visual de Zonas Seguras (Safe Zones) */}
          {showSafeZones && (
            <div className="absolute inset-0 z-20 pointer-events-none">
              {/* Top Danger Zone */}
              <div className="absolute top-0 inset-x-0 h-[12%] bg-red-500/20 border-b border-red-500/50 flex items-center justify-center">
                <span className="text-[9px] font-bold text-red-200 tracking-wider uppercase px-2 py-0.5 rounded bg-black/50">
                  {tr("Área superior (Cabecera / Búsqueda)", "Área do Topo (Header / Busca)", "Top Area (Header / Search)")}
                </span>
              </div>

              {/* Right Danger Zone (Botões laterais) */}
              <div className="absolute top-[15%] right-0 w-[20%] bottom-[25%] bg-amber-500/20 border-l border-amber-500/50 flex items-center justify-center">
                <span className="text-[8px] font-bold text-amber-200 [writing-mode:vertical-rl] rotate-180 uppercase tracking-widest">
                  {tr("Botones de acción", "Botões de Ação", "Action Buttons")}
                </span>
              </div>

              {/* Bottom Danger Zone (Legenda e Navegação) */}
              <div className="absolute bottom-0 inset-x-0 h-[28%] bg-red-500/20 border-t border-red-500/50 flex items-center justify-center">
                <span className="text-[9px] font-bold text-red-200 tracking-wider uppercase px-2 py-0.5 rounded bg-black/50">
                  {tr("Área inferior (Descripción y perfil)", "Área Inferior (Legenda & Perfil)", "Bottom Area (Caption & Profile)")}
                </span>
              </div>

              {/* Centro: Safe Zone 100% Livre */}
              <div className="absolute top-[13%] left-[4%] right-[22%] bottom-[29%] border-2 border-dashed border-emerald-400/80 rounded-lg flex items-center justify-center">
                <span className="text-[9.5px] font-bold text-emerald-300 bg-black/60 px-2 py-1 rounded backdrop-blur-xs shadow-xs text-center">
                  {tr("🎯 Zona segura (Subtítulos y rostros aquí)", "🎯 Safe Zone (Subtítulos e Rostos Aqui)", "🎯 Safe Zone (Captions & Faces Here)")}
                </span>
              </div>
            </div>
          )}

          {/* Superposição: TikTok */}
          {previewPlatform === "tiktok" && (
            <div className="absolute inset-0 z-10 flex flex-col justify-between p-3.5 pointer-events-none text-white select-none">
              <div className="pt-2 flex justify-center gap-3 text-xs font-semibold drop-shadow-md">
                <span className="opacity-60">{tr("Siguiendo", "Seguindo", "Following")}</span>
                <span className="underline underline-offset-4 font-bold">{tr("Para ti", "Para Você", "For You")}</span>
              </div>

              {/* Botões Laterais */}
              <div className="ml-auto flex flex-col items-center gap-3 text-center drop-shadow-lg pb-8 pointer-events-auto">
                <div className="size-9 rounded-full bg-zinc-800 border-2 border-white flex items-center justify-center text-xs font-bold shadow-md uppercase">
                  {companyName.slice(0, 2)}
                </div>
                <button
                  type="button"
                  onClick={togglePreviewLike}
                  className="flex flex-col items-center gap-0.5 transition-transform active:scale-125"
                >
                  <Heart className={`size-6 transition-colors ${previewLiked ? "text-red-500 fill-red-500" : "text-white"}`} />
                  <span className="text-[10px] font-bold">{(previewLikeCount / 1000).toFixed(1)}K</span>
                </button>
                <div className="flex flex-col items-center gap-0.5">
                  <MessageCircle className="size-6 text-white" />
                  <span className="text-[10px] font-bold">280</span>
                </div>
                <div className="flex flex-col items-center gap-0.5">
                  <Bookmark className="size-6 text-white" />
                  <span className="text-[10px] font-bold">1.1K</span>
                </div>
                <div className="flex flex-col items-center gap-0.5">
                  <Share2 className="size-6 text-white" />
                  <span className="text-[10px] font-bold">420</span>
                </div>
                <div className={`size-8 rounded-full bg-zinc-900 border-2 border-zinc-700 flex items-center justify-center ${isPlaying ? "animate-spin" : ""}`}>
                  <Music2 className="size-3.5 text-white" />
                </div>
              </div>

              {/* Legenda e Perfil */}
              <div className="space-y-1.5 drop-shadow-md pr-14 pb-2">
                <p className="text-xs font-bold flex items-center gap-1">
                  <span>{companyHandle}</span>
                  {tiktokIsCommercial && (
                    <span className="text-[9px] px-1.5 py-0.2 rounded bg-white/20 text-white font-semibold">
                      {tr("Comercial", "Comercial", "Commercial")}
                    </span>
                  )}
                </p>
                <p className="text-[11px] leading-tight line-clamp-3">
                  {baseCaption || tr("Texto de la publicación...", "Texto do post...", "Post caption...")}
                </p>
                <div className="flex items-center gap-1.5 text-[10px] opacity-80">
                  <Music2 className="size-2.5 shrink-0" />
                  <span className="truncate">{tr("Sonido original", "Som original", "Original sound")} - {companyName}</span>
                </div>
              </div>
            </div>
          )}

          {/* Superposição: YouTube Shorts */}
          {previewPlatform === "youtube" && (
            <div className="absolute inset-0 z-10 flex flex-col justify-between p-3.5 pointer-events-none text-white select-none">
              <div className="pt-2 flex justify-between items-center text-xs drop-shadow-md">
                <span className="font-bold text-sm tracking-tight text-white flex items-center gap-1">
                  <YouTubeGlyph className="size-4 text-[#FF0000]" /> Shorts
                </span>
              </div>

              {/* Botões Laterais */}
              <div className="ml-auto flex flex-col items-center gap-3.5 text-center drop-shadow-lg pb-10 pointer-events-auto">
                <button
                  type="button"
                  onClick={togglePreviewLike}
                  className="flex flex-col items-center gap-0.5 transition-transform active:scale-125"
                >
                  <ThumbsUp className={`size-6 transition-colors ${previewLiked ? "text-[#FF0000] fill-[#FF0000]" : "text-white"}`} />
                  <span className="text-[10px] font-bold">24K</span>
                </button>
                <div className="flex flex-col items-center gap-0.5">
                  <ThumbsDown className="size-6 text-white" />
                  <span className="text-[10px]">Dislike</span>
                </div>
                <div className="flex flex-col items-center gap-0.5">
                  <MessageCircle className="size-6 text-white" />
                  <span className="text-[10px] font-bold">184</span>
                </div>
                <div className="flex flex-col items-center gap-0.5">
                  <Share2 className="size-6 text-white" />
                  <span className="text-[10px]">Share</span>
                </div>
              </div>

              {/* Título Obrigatório e Canal */}
              <div className="space-y-1.5 drop-shadow-md pr-12 pb-2">
                <p className="text-xs font-bold line-clamp-2 leading-tight">
                  {youtubeTitle || tr("El título obligatorio del Short aparecerá aquí", "Título obrigatório do Short aparecerá aqui", "Required Short title will appear here")}
                </p>
                <div className="flex items-center gap-2 pt-0.5">
                  <span className="size-5 rounded-full bg-[#FF0000] text-[9px] font-bold flex items-center justify-center text-white uppercase">
                    {companyName.slice(0, 1)}
                  </span>
                  <p className="text-[10.5px] font-semibold truncate">{companyName}</p>
                  <span className="text-[9px] px-2 py-0.5 rounded-full bg-white text-black font-bold">
                    {tr("Suscribirse", "Inscrever-se", "Subscribe")}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Superposição: Instagram Reels */}
          {previewPlatform === "instagram" && (
            <div className="absolute inset-0 z-10 flex flex-col justify-between p-3.5 pointer-events-none text-white select-none">
              <div className="pt-2 text-xs font-bold drop-shadow-md flex items-center gap-1.5">
                <InstagramGlyph className="size-3.5 text-white" />
                <span>Reels</span>
              </div>

              {/* Botões Laterais */}
              <div className="ml-auto flex flex-col items-center gap-3.5 text-center drop-shadow-lg pb-8 pointer-events-auto">
                <button
                  type="button"
                  onClick={togglePreviewLike}
                  className="flex flex-col items-center gap-0.5 transition-transform active:scale-125"
                >
                  <Heart className={`size-6 transition-colors ${previewLiked ? "text-[#E1306C] fill-[#E1306C]" : "text-white"}`} />
                  <span className="text-[10px] font-bold">8.4K</span>
                </button>
                <div className="flex flex-col items-center gap-0.5">
                  <MessageCircle className="size-6 text-white" />
                  <span className="text-[10px] font-bold">92</span>
                </div>
                <div className="flex flex-col items-center gap-0.5">
                  <Share2 className="size-6 text-white" />
                </div>
                <div className="flex flex-col items-center gap-0.5">
                  <Bookmark className="size-5 text-white" />
                </div>
              </div>

              {/* Perfil & Copy */}
              <div className="space-y-1.5 drop-shadow-md pr-12 pb-2">
                <div className="flex items-center gap-1.5">
                  <div className="size-5 rounded-full p-[1px] bg-gradient-to-tr from-[#F56040] to-[#833AB4]">
                    <div className="size-full rounded-full bg-black flex items-center justify-center text-[8px] font-bold uppercase">
                      {companyName.slice(0, 1)}
                    </div>
                  </div>
                  <p className="text-xs font-bold">{companyHandle.replace(/^@/, "")}</p>
                  <span className="text-[9px] text-white/70">• {tr("Seguir", "Seguir", "Follow")}</span>
                </div>
                <p className="text-[11px] leading-tight line-clamp-2">
                  {baseCaption || tr("Texto del Reel con llamada a la acción...", "Texto do Reels com chamada para ação...", "Reel caption with call to action...")}
                </p>
              </div>
            </div>
          )}

          {/* Superposição: Facebook */}
          {previewPlatform === "facebook" && (
            <div className="absolute inset-0 z-10 flex flex-col justify-between p-3.5 pointer-events-none text-white select-none bg-gradient-to-t from-black/85 via-transparent to-black/35">
              <div className="pt-2 text-xs font-bold drop-shadow-md flex items-center gap-1.5">
                <FacebookGlyph className="size-3.5 text-[#0084FF]" />
                <span>{tr("Video de Facebook", "Facebook Vídeo", "Facebook Video")}</span>
              </div>

              <div className="mt-auto space-y-1.5 drop-shadow-md pb-2">
                <div className="flex items-center gap-1.5">
                  <div className="size-5 rounded-full bg-[#0084FF] text-white flex items-center justify-center text-[9px] font-bold uppercase">
                    {companyName.slice(0, 1)}
                  </div>
                  <p className="text-xs font-bold">{companyName}</p>
                </div>
                <p className="text-[11px] leading-tight line-clamp-3">
                  {baseCaption || tr("Publicación con alcance orgánico en Facebook...", "Publicação com alcance orgânico no Facebook...", "Organic reach post on Facebook...")}
                </p>
                {facebookLink && (
                  <p className="text-[10.5px] text-blue-300 font-semibold underline truncate">
                    👉 {facebookLink}
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Superposição: Telegram Canal */}
          {previewPlatform === "telegram" && (
            <div className="absolute inset-0 z-10 flex flex-col justify-between p-3.5 pointer-events-none text-white select-none bg-gradient-to-t from-black/90 via-transparent to-black/40">
              <div className="pt-2 text-xs font-bold drop-shadow-md flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <TelegramGlyph className="size-4 text-[#229ED9]" />
                  <span>{companyName}</span>
                </div>
                <span className="text-[10px] text-white/70">{tr("Canal oficial", "Canal Oficial", "Official Channel")}</span>
              </div>

              <div className="mt-auto space-y-2 drop-shadow-md pb-2">
                <div className="p-3 rounded-2xl bg-black/60 backdrop-blur-xs border border-white/10 space-y-1.5">
                  <p className="text-[11px] leading-relaxed line-clamp-4">
                    {baseCaption || tr("Mensaje oficial de difusión para el canal de Telegram...", "Mensagem oficial de transmissão para o canal do Telegram...", "Official broadcast message for your Telegram channel...")}
                  </p>
                  <div className="flex items-center justify-between text-[10px] text-white/60 pt-1">
                    <span>1.2K {tr("vistas", "visualizações", "views")}</span>
                    <span>{new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        <p className="text-[11px] text-center text-muted-foreground">
          {tr("Activa las", "Ative as", "Enable")}{" "}
          <strong className="text-foreground">Safe Zones</strong>{" "}
          {tr(
            "para asegurar que ningún texto o logo quede cubierto por los botones de las redes sociales.",
            "para garantir que nenhum texto ou logo seja ocultado pelas barras das redes sociais.",
            "to ensure no text or logo is covered by social network UI buttons.",
          )}
        </p>
      </div>
    </div>
  );
}
