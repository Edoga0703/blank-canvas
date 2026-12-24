import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { useLanguage } from "@/lib/i18n/context";
import { brand } from "@/config/brand";
import { AuthShell } from "@/components/auth-shell";
import { Loader2, Mail } from "lucide-react";

export const Route = createFileRoute("/esqueci-senha")({
  ssr: false,
  head: () => ({ meta: [{ title: brand.name }] }),
  component: Page,
});

function Page() {
  const { t } = useLanguage();
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/reset-senha`,
      });
      if (error) {
        toast.error(error.message);
        return;
      }
      setSent(true);
    } catch (err: any) {
      toast.error(err?.message || "Erro ao enviar e-mail de recuperação.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthShell
      title={t("auth.recover_t")}
      subtitle={sent ? undefined : t("auth.recover_d")}
      footer={
        <Link to="/entrar" search={{ modo: "login" }} className="access-back">
          {t("auth.go_to_login")}
        </Link>
      }
    >
      {sent ? (
        <div role="status" className="mt-6 rounded-xl bg-emerald-50 p-4 flex items-start gap-3">
          <Mail className="size-5 text-emerald-700 shrink-0" />
          <div className="text-sm">
            <div className="font-bold">{t("auth.verify_email")}</div>
            <p className="mt-1">{t("auth.recover_sent")}</p>
          </div>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="email">{t("auth.email")}</Label>
            <Input
              id="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              placeholder={t("auth.email_placeholder")}
              autoComplete="email"
              className="h-11"
            />
          </div>
          <Button type="submit" disabled={loading} className="access-primary">
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" /> {t("auth.recover_wait")}
              </>
            ) : (
              t("auth.recover_button")
            )}
          </Button>
        </form>
      )}
    </AuthShell>
  );
}
