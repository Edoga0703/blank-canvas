import { useState, useEffect } from "react";
import { TrainingLayout } from "@/components/training/training-layout";
import { CourseShelf } from "@/components/training/course-shelf";
import { BannerCarousel } from "@/components/training/banner-carousel";
import academyLogo from "@/assets/capi-conversa-logo-horizontal-black.png.asset.json";
import { useServerFn } from "@tanstack/react-start";
import { getTrainingHomeData } from "@/lib/training.functions";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/lib/i18n/context";

interface Course {
  id: string;
  title: string;
  duration: string;
  lessons: number;
  thumbnail: string;
  progress?: number;
  lesson?: string;
}

interface Category {
  id: string;
  name: string;
  courses: Course[];
}

export function AcademiaMetricsHome() {
  const { tr } = useLanguage();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const [data, setData] = useState<any>(null);
  const fetchHomeData = useServerFn(getTrainingHomeData);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        setLoading(true);
        setLoadError(false);
        const result = await fetchHomeData();
        if (!active) return;
        setData(result);
      } catch (error) {
        console.error("Error loading Academy data:", error);
        if (active) setLoadError(true);
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [fetchHomeData, reloadTick]);

  if (loading) {
    return (
      <div
        role="status"
        aria-live="polite"
        aria-label={tr("Cargando Capiconversa Academy...", "Carregando Capiconversa Academy...", "Loading Capiconversa Academy...")}
        className="fixed inset-0 bg-[#F2F4F6] z-[100] flex flex-col items-center justify-center gap-8"
      >
        <div className="relative">
          <div className="absolute inset-0 bg-primary/20 blur-3xl animate-pulse" />
          <img src={academyLogo.url} alt="Capiconversa Academy" className="w-44 h-auto relative z-10 rounded-md bg-white p-2" />
        </div>
        <div className="w-48 h-1 bg-[#E7EAEE] rounded-full overflow-hidden relative">
          <div className="absolute inset-y-0 left-0 bg-primary w-0 animate-[loading-bar_2s_ease-in-out_infinite]" />
        </div>
        <span className="text-[#7B8794] font-medium tracking-[0.2em] text-xs uppercase">Capiconversa Academy</span>
      </div>
    );
  }

  if (loadError || !data) {
    return (
      <TrainingLayout>
        <div role="alert" className="min-h-[60vh] flex flex-col items-center justify-center gap-4 px-6 text-center">
          <p className="text-sm text-[#486581]">
            {tr(
              "No se pudo cargar el contenido de la Academia. Intenta nuevamente.",
              "Não foi possível carregar o conteúdo da Academy. Tente novamente.",
              "Could not load Academy content. Please try again."
            )}
          </p>
          <Button type="button" onClick={() => setReloadTick((n) => n + 1)}>
            {tr("Reintentar", "Tentar novamente", "Try again")}
          </Button>
        </div>
      </TrainingLayout>
    );
  }

  return (
    <TrainingLayout>
      <div className="animate-in fade-in duration-1000 pb-20">
        <section className="relative w-full px-6 md:px-8 pt-8">
          <BannerCarousel banners={data.banners} />
        </section>

        <div className="px-6 md:px-8 space-y-12 mt-8 relative z-20">
          {data.categories.map((cat: Category) => (
            <section key={cat.id} className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-medium tracking-tight text-[#12263A]">{cat.name}</h3>
              </div>
              <CourseShelf courses={cat.courses} />
            </section>
          ))}
        </div>
      </div>
    </TrainingLayout>
  );
}
