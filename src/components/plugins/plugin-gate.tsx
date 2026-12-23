import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Puzzle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useCapacidades } from "@/hooks/use-capacidades";
import { useLanguage } from "@/lib/i18n/context";

/**
 * Bloqueia módulos que vêm de plugin. Se a capacidade não estiver instalada,
 * mostra o convite para a Loja de Plugins em vez da página.
 */
export function PluginGate({
  capacidade,
  nome,
  descricao,
  children,
}: {
  capacidade: string;
  nome: string;
  descricao?: string;
  children: ReactNode;
}) {
  const { tr } = useLanguage();
  const { capacidades, carregando } = useCapacidades();
  if (carregando) return <>{children}</>;
  if (capacidades.includes(capacidade)) return <>{children}</>;

  return (
    <div className="flex-1 grid place-items-center p-6">
      <div className="max-w-md w-full text-center rounded-2xl border bg-card p-8 shadow-sm">
        <div className="mx-auto size-12 grid place-items-center rounded-xl bg-primary/10 text-primary">
          <Puzzle className="size-6" />
        </div>
        <h2 className="mt-4 text-lg font-semibold">
          {tr(`${nome} no está instalado`, `${nome} não está instalado`, `${nome} is not installed`)}
        </h2>
        <p className="mt-2 text-sm text-muted-foreground">
          {descricao ?? tr("Este módulo es un plugin. Instálalo en la Tienda de Plugins para habilitar el acceso.", "Este módulo é um plugin. Instale na Loja de Plugins para liberar o acesso.", "This module is a plugin. Install it from the Plugin Store to unlock access.")}
        </p>
        <Button asChild className="mt-5">
          <Link to="/app/plugins">{tr("Abrir Tienda de Plugins", "Abrir Loja de Plugins", "Open Plugin Store")}</Link>
        </Button>
      </div>
    </div>
  );
}
