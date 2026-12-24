import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { Loader2, Plus, Copy, Check } from "lucide-react";
import { createCompanyWithOwner, listPlansBasic } from "@/lib/master.functions";
import { useMasterT } from "@/lib/i18n/master-translations";
import { useLanguage } from "@/lib/i18n/context";

type Plan = { id: string; nome: string; preco_cents: number; moeda: string; intervalo: string; trial_days: number };

function fmt(cents: number, moeda?: string | null, locale = "es-419") {
  const code = moeda || "BRL";
  const value = Number.isFinite(cents) ? cents / 100 : 0;
  try {
    return new Intl.NumberFormat(locale, { style: "currency", currency: code }).format(value);
  } catch {
    return `${code} ${value.toFixed(2)}`;
  }
}

export function NovaEmpresaForm({ onCreated }: { onCreated?: () => void }) {
  const { mt } = useMasterT();
  const { tr, localeCode } = useLanguage();
  const create = useServerFn(createCompanyWithOwner);
  const fetchPlans = useServerFn(listPlansBasic);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [nome, setNome] = useState("");
  const [ownerEmail, setOwnerEmail] = useState("");
  const [password, setPassword] = useState("");
  const [planId, setPlanId] = useState<string>("");
  const [trialDays, setTrialDays] = useState<number>(7);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<{ email: string; password: string | null } | null>(null);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const r = await fetchPlans();
        if (!alive) return;
        setPlans(r.plans as any);
        const mid = r.plans?.find((p: any) => p.nome?.toLowerCase().includes("pro")) ?? r.plans?.[0];
        if (mid) setPlanId(mid.id);
        if (mid?.trial_days != null) setTrialDays(mid.trial_days);
      } catch (e: any) {
        if (alive) toast.error(e?.message || tr("Error al cargar planes", "Erro ao carregar planos", "Failed to load plans"));
      }
    })();
    return () => { alive = false; };
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setCreated(null);
    try {
      const r = await create({
        data: { nome, ownerEmail, planId: planId || null, trialDays, password: password || null },
      });
      toast.success(tr("Empresa creada y activada con prueba", "Empresa criada e liberada com trial", "Company created and activated with trial"));
      setCreated({ email: ownerEmail, password: (r as any).tempPassword ?? (password || null) });
      setNome(""); setOwnerEmail(""); setPassword("");
      onCreated?.();
    } catch (e: any) { toast.error(e?.message || tr("Error al crear empresa", "Falha ao criar empresa", "Failed to create company")); }
    finally { setBusy(false); }
  }

  return (
    <div className="space-y-4">
      <form onSubmit={submit} className="space-y-5">
        <div className="grid md:grid-cols-2 gap-4">
          <div>
            <Label>{mt("Nome da empresa")}</Label>
            <Input required value={nome} onChange={(e) => setNome(e.target.value)} placeholder={mt("Ex.: Padaria do Bairro")} />
          </div>
          <div>
            <Label>{mt("Email do responsável")}</Label>
            <Input required type="email" value={ownerEmail} onChange={(e) => setOwnerEmail(e.target.value)} placeholder={mt("dono@empresa.com")} />
          </div>
          <div>
            <Label>{mt("Senha (opcional)")}</Label>
            <Input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mt("Deixe em branco para gerar automática")}
              autoComplete="new-password"
            />
            <p className="text-[11px] text-muted-foreground mt-1">{mt("Se preencher, esta será a senha de acesso.")}</p>
          </div>
          <div>
            <Label>{mt("Dias de teste grátis")}</Label>
            <Input
              type="number" min={0} max={90}
              value={trialDays}
              onChange={(e) => setTrialDays(Math.max(0, Math.min(90, Number(e.target.value) || 0)))}
            />
          </div>
        </div>

        <div>
          <Label>{mt("Plano")}</Label>
          <div className="grid sm:grid-cols-3 gap-2 mt-2">
            {plans.map((p) => {
              const sel = planId === p.id;
              return (
                <button
                  type="button"
                  key={p.id}
                  onClick={() => setPlanId(p.id)}
                  className={`text-left rounded-xl border p-3 transition ${
                    sel ? "border-primary ring-2 ring-primary/30 bg-primary/5" : "hover:bg-muted/50"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div className="font-semibold">{p.nome}</div>
                    {sel && <Check className="size-4 text-primary" />}
                  </div>
                  <div className="text-sm text-muted-foreground mt-1">
                    {fmt(p.preco_cents, p.moeda, localeCode)}<span className="text-xs">/{p.intervalo === "month" ? tr("mes", "mês", "mo") : tr("año", "ano", "yr")}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex justify-end">
          <Button type="submit" disabled={busy || !planId}>
            {busy ? <Loader2 className="size-4 mr-1.5 animate-spin" /> : <Plus className="size-4 mr-1.5" />}
            {mt("Criar e liberar acesso")}
          </Button>
        </div>
      </form>

      {created && (
        <div className="rounded-xl border bg-emerald-500/10 p-4 space-y-2">
          <div className="font-semibold text-sm">{mt("Acesso criado")}</div>
          <div className="text-xs text-muted-foreground">
            {mt("Envie estes dados para o cliente. Ele entra em")} <code className="bg-background px-1 rounded">/entrar</code>.
          </div>
          <div className="grid sm:grid-cols-2 gap-2">
            <CopyField label={mt("Email")} value={created.email} />
            {created.password && <CopyField label={mt("Senha")} value={created.password} />}
          </div>
        </div>
      )}
    </div>
  );
}

function CopyField({ label, value }: { label: string; value: string }) {
  const { tr } = useLanguage();
  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(tr("Copiado", "Copiado", "Copied"));
    } catch {
      toast.error(tr("No se pudo copiar", "Não foi possível copiar", "Could not copy"));
    }
  };
  return (
    <div className="rounded-md border bg-background p-2">
      <div className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="flex items-center gap-2">
        <code className="text-xs flex-1 break-all">{value}</code>
        <Button
          size="sm" variant="ghost" type="button"
          aria-label={tr(`Copiar ${label}`, `Copiar ${label}`, `Copy ${label}`)}
          onClick={() => void handleCopy()}
        >
          <Copy className="size-3.5" />
        </Button>
      </div>
    </div>
  );
}
