import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { useLanguage } from "@/lib/i18n/context";
import { brand } from "@/config/brand";
import { AuthShell, PasswordField } from "@/components/auth-shell";
import { Loader2 } from "lucide-react";

export const Route = createFileRoute("/reset-senha")({
  ssr: false,
  head: () => ({ meta: [{ title: brand.name }] }),
  component: Page,
});

function Page() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [pwd, setPwd] = useState("");
  const [pwd2, setPwd2] = useState("");
  const [show, setShow] = useState(false);
  const [show2, setShow2] = useState(false);
  const [loading, setLoading] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => setReady(!!data.session));
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (pwd.length < 6) return toast.error(t("auth.new_min"));
    if (pwd !== pwd2) return toast.error(t("auth.err_passwords_mismatch"));
    setLoading(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: pwd });
      if (error) {
        toast.error(error.message);
        return;
      }
      toast.success(t("auth.new_saved"));
      navigate({ to: "/app/dashboard", replace: true });
    } catch (err: any) {
      toast.error(err?.message || "Erro ao atualizar senha.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthShell
      title={t("auth.new_title")}
      subtitle={ready ? t("auth.new_min") : t("auth.new_wait")}
      footer={
        <Link to="/entrar" search={{ modo: "login" }} className="access-back">
          {t("auth.go_to_login")}
        </Link>
      }
    >
      <form onSubmit={submit} className="space-y-4">
        <PasswordField
          id="pwd"
          label={t("auth.new_label")}
          value={pwd}
          onChange={setPwd}
          show={show}
          toggle={() => setShow((s) => !s)}
          placeholder={t("auth.password_create_placeholder")}
          autoComplete="new-password"
          disabled={!ready}
        />
        <PasswordField
          id="pwd2"
          label={t("auth.new_confirm")}
          value={pwd2}
          onChange={setPwd2}
          show={show2}
          toggle={() => setShow2((s) => !s)}
          placeholder={t("auth.password_repeat_placeholder")}
          autoComplete="new-password"
          disabled={!ready}
        />
        <Button type="submit" disabled={loading || !ready} className="access-primary">
          {loading ? (
            <>
              <Loader2 className="w-4 h-4 mr-2 animate-spin" /> {t("auth.new_saving")}
            </>
          ) : (
            t("auth.new_save")
          )}
        </Button>
      </form>
    </AuthShell>
  );
}
