import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Loader2, RefreshCw, Zap } from "lucide-react";
import { getAdminOverviewData, type AdminCrmStatus } from "@/lib/admin-crm.functions";
import { SignupWelcomeCard } from "@/components/master/signup-welcome-card";
import { useMasterT } from "@/lib/i18n/master-translations";
import { useLanguage } from "@/lib/i18n/context";

type Props = {
  automacoes: AdminCrmStatus["automacoes"];
  temConexao: boolean;
  busy: string | null;
  onSave: (key: string, patch: { id: string; ativo?: boolean; template?: string; offset_dias?: number }, ok: string) => void;
  onRun: () => void;
};

export function AutomacoesTab({ automacoes, temConexao, busy, onSave, onRun }: Props) {
  const { mt } = useMasterT();
  const { tr, localeCode } = useLanguage();
  const fetchOverview = useServerFn(getAdminOverviewData);
  const [matches, setMatches] = useState<Record<string, number>>({});

  useEffect(() => {
    let alive = true;
    void fetchOverview()
      .then((r) => {
        if (alive) setMatches((r.matches ?? {}) as Record<string, number>);
      })
      .catch(() => {
        if (alive) setMatches({});
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="space-y-4">
      <Card className="p-4 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 font-medium">
            <Zap className="h-4 w-4" aria-hidden="true" /> {mt("Réguas automáticas")}
          </div>
          <Button type="button" variant="outline" size="sm" disabled={busy === "run" || !temConexao} onClick={onRun}>
            {busy === "run" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <RefreshCw className="h-4 w-4" aria-hidden="true" />}
            {mt("Rodar agora")}
          </Button>
        </div>

        {!temConexao && (
          <p className="text-xs text-amber-600">
            {tr(
              "Sin un número conectado en el espacio interno, las reglas automáticas no envían mensajes.",
              "Sem número conectado no espaço interno as réguas não enviam nada.",
              "Without a connected number in the internal workspace, automated rules will not send messages."
            )}
          </p>
        )}

        <div className="space-y-3">
          {automacoes.map((a) => (
            <div key={a.id} className="rounded-lg border border-[color:var(--hairline)] p-3 space-y-2">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-medium text-sm flex items-center gap-2">
                    {a.nome}
                    <Badge variant="outline">
                      {(matches[a.trigger_key] ?? 0).toLocaleString(localeCode)} {tr("hoy", "hoje", "today")}
                    </Badge>
                  </p>
                  <p className="text-xs text-muted-foreground">{a.descricao}</p>
                </div>
                <Switch
                  checked={a.ativo}
                  aria-label={`${a.nome} (${a.ativo ? tr("Activa", "Ativa", "Active") : tr("Inactiva", "Inativa", "Inactive")})`}
                  onCheckedChange={(v) =>
                    onSave(
                      `a-${a.id}`,
                      { id: a.id, ativo: v },
                      v ? tr("Activada", "Ativada", "Enabled") : tr("Desactivada", "Desativada", "Disabled")
                    )
                  }
                />
              </div>
              <Textarea
                defaultValue={a.template}
                rows={2}
                aria-label={`${tr("Mensaje de", "Mensagem de", "Message for")} ${a.nome}`}
                className="text-sm"
                onBlur={(e) => {
                  if (e.target.value !== a.template)
                    onSave(
                      `t-${a.id}`,
                      { id: a.id, template: e.target.value },
                      tr("Mensaje guardado", "Mensagem salva", "Message saved")
                    );
                }}
              />
              <div className="flex items-center gap-2">
                <Label htmlFor={`offset-${a.id}`} className="text-xs text-muted-foreground">
                  {tr("Días", "Dias", "Days")}
                </Label>
                <Input
                  id={`offset-${a.id}`}
                  type="number"
                  min={0}
                  className="h-8 w-20"
                  defaultValue={a.offset_dias}
                  onBlur={(e) => {
                    const raw = e.target.value.trim();
                    const v = raw === "" ? Number.NaN : Number(raw);
                    if (!Number.isFinite(v) || v < 0) {
                      e.target.value = String(a.offset_dias);
                      return;
                    }
                    const intVal = Math.trunc(v);
                    if (intVal !== a.offset_dias) {
                      onSave(`d-${a.id}`, { id: a.id, offset_dias: intVal }, tr("Guardado", "Salvo", "Saved"));
                    }
                  }}
                />
                <span className="text-xs text-muted-foreground">
                  {tr("variables:", "variáveis:", "variables:")} {"{{nome}}"} {"{{plano}}"} {"{{dias}}"}
                </span>
              </div>
            </div>
          ))}
        </div>
      </Card>

      <SignupWelcomeCard />
    </div>
  );
}
