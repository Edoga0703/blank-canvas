import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState, useEffect, useRef } from "react";
import { 
  Play, 
  ChevronLeft, 
  CheckCircle2, 
  Circle,
  Clock,
  ChevronRight,
  ChevronDown,
  Maximize2
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { TrainingLayout } from "@/components/training/training-layout";
import { cn } from "@/lib/utils";
import { useServerFn } from "@tanstack/react-start";
import { getCourseDetails, markLessonComplete } from "@/lib/training.functions";
import { supabase } from "@/integrations/supabase/client";
import { useLanguage } from "@/lib/i18n/context";

function getYouTubeEmbedUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.replace(/^www\./, "");
    let videoId = "";
    if (host === "youtu.be") {
      videoId = parsed.pathname.replace(/^\//, "").split("/")[0] ?? "";
    } else if (host.endsWith("youtube.com")) {
      if (parsed.pathname.startsWith("/embed/")) {
        videoId = parsed.pathname.split("/embed/")[1]?.split("/")[0] ?? "";
      } else if (parsed.pathname.startsWith("/shorts/")) {
        videoId = parsed.pathname.split("/shorts/")[1]?.split("/")[0] ?? "";
      } else {
        videoId = parsed.searchParams.get("v") ?? "";
      }
    }
    if (!videoId) return null;
    return `https://www.youtube.com/embed/${encodeURIComponent(videoId)}?rel=0&modestbranding=1&controls=1&iv_load_policy=3`;
  } catch {
    return null;
  }
}

function getVimeoEmbedUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    const segments = parsed.pathname.split("/").filter(Boolean);
    const videoId = segments[segments.length - 1];
    if (!videoId) return null;
    return `https://player.vimeo.com/video/${encodeURIComponent(videoId)}`;
  } catch {
    return null;
  }
}

export const Route = createFileRoute("/app/treinamentos/$courseId")({
  loader: async () => {
    return { timestamp: Date.now() };
  },
  component: CourseViewerPage,
});

function CourseViewerPage() {
  const { tr } = useLanguage();
  const { courseId } = Route.useParams();
  const [course, setCourse] = useState<any>(null);
  const [activeLesson, setActiveLesson] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [savingComplete, setSavingComplete] = useState(false);
  const [completeError, setCompleteError] = useState<string | null>(null);
  const [expandedModules, setExpandedModules] = useState<string[]>([]);
  const [reloadTick, setReloadTick] = useState(0);
  
  const fetchCourseDetails = useServerFn(getCourseDetails);
  const markComplete = useServerFn(markLessonComplete);
  const navigate = useNavigate();

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        setLoading(true);
        setLoadError(false);

        // Use hard fallback if it's a mock ID
        if (courseId === "mock-course-1" || courseId.startsWith("mock-")) {
          const data = {
            id: courseId,
            title: tr("Bienvenido a Capiconversa Academy", "Bem-vindo à Capiconversa Academy", "Welcome to Capiconversa Academy"),
            description: tr(
              "Comienza tu recorrido dominando las principales herramientas de Capiconversa.",
              "Comece sua jornada dominando as principais ferramentas do Capiconversa.",
              "Start your journey mastering the main Capiconversa tools."
            ),
            modules: [
              {
                id: "mock-mod-1",
                title: tr("Primeros pasos", "Primeiros Passos", "Getting Started"),
                lessons: [
                  { 
                    id: "mock-less-1", 
                    title: tr("Vista general del sistema", "Visão Geral do Sistema", "System Overview"), 
                    video_url: null, 
                    duration: "05:00",
                    description: tr("Contenido en preparación.", "Conteúdo em preparação.", "Content in preparation.")
                  }
                ]
              }
            ]
          };
          if (!active) return;
          setCourse(data);
          setActiveLesson(data.modules[0].lessons[0]);
          setExpandedModules([data.modules[0].id]);
          return;
        }

        const data = await fetchCourseDetails({ data: { courseId } });
        if (!active) return;
        setCourse(data);
        if (data && data.modules?.[0]?.lessons?.[0]) {
          setActiveLesson(data.modules[0].lessons[0]);
          setExpandedModules([data.modules[0].id]);
        }
      } catch (err) {
        console.error("Error loading course details:", err);
        if (active) setLoadError(true);
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [courseId, fetchCourseDetails, reloadTick]);

  const toggleModule = (id: string) => {
    setExpandedModules(prev => 
      prev.includes(id) ? prev.filter(m => m !== id) : [...prev, id]
    );
  };

  const handleLessonComplete = async (lessonId?: string) => {
    if (!lessonId || savingComplete || activeLesson?.completed) return;
    setSavingComplete(true);
    setCompleteError(null);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        setCompleteError(tr("Inicia sesión para guardar tu progreso.", "Faça login para salvar seu progresso.", "Sign in to save your progress."));
        return;
      }
      await markComplete({ data: { lessonId, userId: user.id } });
      setCourse((prev: any) =>
        prev
          ? {
              ...prev,
              modules: prev.modules.map((m: any) => ({
                ...m,
                lessons: m.lessons.map((l: any) =>
                  l.id === lessonId ? { ...l, completed: true } : l
                ),
              })),
            }
          : prev
      );
      setActiveLesson((prev: any) =>
        prev && prev.id === lessonId ? { ...prev, completed: true } : prev
      );
    } catch (err) {
      console.error("Error marking lesson complete:", err);
      setCompleteError(tr("No se pudo guardar tu progreso. Intenta de nuevo.", "Não foi possível salvar seu progresso. Tente novamente.", "Could not save your progress. Please try again."));
    } finally {
      setSavingComplete(false);
    }
  };

  if (loading) {
    return (
      <div role="status" aria-live="polite" className="min-h-screen bg-[#050505] flex items-center justify-center text-white">
        {tr("Cargando curso...", "Carregando curso...", "Loading course...")}
      </div>
    );
  }
  if (loadError) {
    return (
      <div role="alert" className="min-h-screen bg-[#050505] flex flex-col items-center justify-center gap-4 text-white px-6 text-center">
        <p>{tr("No se pudo cargar este curso. Revisa tu conexión e intenta nuevamente.", "Não foi possível carregar este curso. Verifique sua conexão e tente novamente.", "Could not load this course. Check your connection and try again.")}</p>
        <Button type="button" onClick={() => setReloadTick((n) => n + 1)}>
          {tr("Reintentar", "Tentar novamente", "Try again")}
        </Button>
      </div>
    );
  }
  if (!course) {
    return (
      <div className="min-h-screen bg-[#050505] flex flex-col items-center justify-center gap-4 text-white px-6 text-center">
        <p>{tr("Curso no encontrado.", "Curso não encontrado.", "Course not found.")}</p>
        <Button type="button" variant="outline" onClick={() => navigate({ to: "/app/treinamentos" })}>
          {tr("Volver a la Academia", "Voltar para a Academy", "Back to Academy")}
        </Button>
      </div>
    );
  }

  const youtubeEmbedUrl = activeLesson?.video_url ? getYouTubeEmbedUrl(activeLesson.video_url) : null;
  const vimeoEmbedUrl = activeLesson?.video_url && activeLesson.video_url.includes("vimeo.com")
    ? getVimeoEmbedUrl(activeLesson.video_url)
    : null;

  return (
    <div className="min-h-screen bg-[#050505] text-white flex flex-col font-sans" id="training-viewer-root">
      {/* Top Header */}
      <header className="h-16 border-b border-white/5 flex items-center px-6 justify-between bg-[#0A0A0A] sticky top-0 z-50">
        <div className="flex items-center gap-4">
          <Link
            to="/app/treinamentos"
            aria-label={tr("Volver a la Academia", "Voltar para a Academy", "Back to Academy")}
            className="p-2 hover:bg-white/5 rounded-full transition-colors"
          >
            <ChevronLeft className="size-6 text-zinc-400" />
          </Link>
          <div>
            <h1 className="text-sm font-semibold tracking-tight uppercase text-zinc-400">{course.title}</h1>
            <p className="text-xs text-zinc-500">{activeLesson?.title}</p>
          </div>
        </div>
      </header>

      <div className="flex flex-1 overflow-hidden">
        {/* Main Player Area */}
        <main className="flex-1 overflow-y-auto bg-black flex flex-col">
          <div className="aspect-video w-full max-w-[1200px] mx-auto mt-8 relative bg-zinc-900 shadow-2xl overflow-hidden">
            {activeLesson?.video_url ? (
              <div className="w-full h-full relative">
                {youtubeEmbedUrl ? (
                  <>
                    <iframe 
                      src={youtubeEmbedUrl}
                      title={activeLesson.title || course.title}
                      className="w-full h-full absolute inset-0 scale-[1.01]"
                      allowFullScreen
                      frameBorder="0"
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    />
                    {/* Overlay para esconder o logo do YouTube que aparece no final/início e o título */}
                    <div className="absolute top-0 right-0 w-32 h-20 bg-black/0 pointer-events-none" />
                    <div className="absolute bottom-0 right-0 w-24 h-12 bg-black/0 pointer-events-none" />
                  </>
                ) : vimeoEmbedUrl ? (
                  <iframe 
                    src={vimeoEmbedUrl}
                    title={activeLesson.title || course.title}
                    className="w-full h-full"
                    allowFullScreen
                    frameBorder="0"
                  />
                ) : (
                  <video 
                    src={activeLesson.video_url} 
                    controls 
                    className="w-full h-full object-contain"
                  />
                )}
              </div>
            ) : (
              <div className="w-full h-full flex items-center justify-center flex-col gap-4 text-zinc-500">
                <Play className="size-16 opacity-20" />
                <span>{tr("Video no disponible", "Vídeo indisponível", "Video unavailable")}</span>
              </div>
            )}
          </div>

          <div className="max-w-[1200px] mx-auto w-full px-6 py-12">
            <div className="flex items-center justify-between mb-6 gap-4 flex-wrap">
              <h2 className="text-3xl font-bold">{activeLesson?.title}</h2>
              <Button 
                type="button"
                disabled={savingComplete || !activeLesson?.id || Boolean(activeLesson?.completed)}
                onClick={() => handleLessonComplete(activeLesson?.id)}
                className={cn(
                  "gap-2 px-6 rounded-full font-semibold transition-all",
                  activeLesson?.completed ? "bg-green-500 hover:bg-green-600" : "bg-primary hover:bg-primary/90"
                )}
              >
                {activeLesson?.completed ? (
                  <>
                    <CheckCircle2 className="size-5" />
                    {tr("Completada", "Concluída", "Completed")}
                  </>
                ) : savingComplete ? (
                  tr("Guardando...", "Salvando...", "Saving...")
                ) : (
                  tr("Completar clase", "Concluir Aula", "Complete Lesson")
                )}
              </Button>
            </div>
            {completeError && (
              <p role="alert" className="text-sm text-red-400 mb-4">
                {completeError}
              </p>
            )}
            <p className="text-zinc-400 leading-relaxed max-w-3xl">
              {activeLesson?.description || course.description}
            </p>
          </div>
        </main>

        {/* Sidebar Lesson List */}
        <aside className="w-[380px] border-l border-white/5 bg-[#0A0A0A] hidden md:flex flex-col">
          <div className="p-6 border-b border-white/5">
            <h3 className="font-bold text-lg mb-1">{tr("Contenido del curso", "Conteúdo do Curso", "Course Content")}</h3>
            <div className="flex items-center gap-2 text-xs text-zinc-500">
              <Clock className="size-3" />
              <span>{course.modules.length} {tr("Módulos", "Módulos", "Modules")}</span>
              <span>•</span>
              <span>{course.modules.reduce((acc: number, m: any) => acc + m.lessons.length, 0)} {tr("Clases", "Aulas", "Lessons")}</span>
            </div>
          </div>
          
          <div className="flex-1 overflow-y-auto p-2">
            {course.modules.map((module: any, idx: number) => (
              <div key={module.id} className="mb-2">
                <button 
                  type="button"
                  aria-expanded={expandedModules.includes(module.id)}
                  onClick={() => toggleModule(module.id)}
                  className="w-full flex items-center justify-between p-4 hover:bg-white/5 rounded-xl transition-colors text-left"
                >
                  <div className="flex items-center gap-3">
                    <span className="text-xs font-bold text-zinc-600">{(idx + 1).toString().padStart(2, "0")}</span>
                    <span className="font-semibold text-sm">{module.title}</span>
                  </div>
                  <ChevronDown className={cn("size-4 text-zinc-500 transition-transform", expandedModules.includes(module.id) && "rotate-180")} />
                </button>

                {expandedModules.includes(module.id) && (
                  <div className="mt-1 space-y-1 px-2">
                    {module.lessons.map((lesson: any) => (
                      <button
                        key={lesson.id}
                        type="button"
                        aria-current={activeLesson?.id === lesson.id ? "step" : undefined}
                        onClick={() => {
                          setActiveLesson(lesson);
                          setCompleteError(null);
                        }}
                        className={cn(
                          "w-full flex items-center gap-4 p-3 rounded-lg transition-all group",
                          activeLesson?.id === lesson.id ? "bg-primary/10 text-white" : "text-zinc-500 hover:text-zinc-200 hover:bg-white/5"
                        )}
                      >
                        <div className="relative">
                          {lesson.completed ? (
                            <CheckCircle2 className="size-5 text-green-500" />
                          ) : (
                            <Circle className="size-5 text-zinc-700 group-hover:text-zinc-500" />
                          )}
                        </div>
                        <div className="flex-1 text-left">
                          <p className="text-sm font-medium line-clamp-1">{lesson.title}</p>
                          <span className="text-[10px] text-zinc-600">{lesson.duration}</span>
                        </div>
                        {activeLesson?.id === lesson.id && <Play className="size-3 fill-primary text-primary" />}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </aside>
      </div>
    </div>
  );
}
