import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { clearForcePasswordChange } from "@/lib/team.functions";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { useLanguage } from "@/lib/i18n/context";
import { brand } from "@/config/brand";
import { AuthShell, PasswordField } from "@/components/auth-shell";
import { Loader2 } from "lucide-react";

export const Route = createFileRoute("/trocar-senha")({
  ssr: false,
  head: () => ({ meta: [{ title: `${brand.name} — Cambiar contraseña` }] }),
  component: Page,
});

function Page() {
  const { t, tr } = useLanguage();
  const navigate = useNavigate();
  const [pwd, setPwd] = useState("");
  const [pwd2, setPwd2] = useState("");
  const [show, setShow] = useState(false);
  const [show2, setShow2] = useState(false);
  const [loading, setLoading] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const clearForcePwd = useServerFn(clearForcePasswordChange);

  useEffect(() => {
    void supabase.auth.getUser().then(({ data }) => {
      if (!data.user) navigate({ to: "/entrar", replace: true });
      else setUserId(data.user.id);
    });
  }, [navigate]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (pwd.length < 6) {
      return toast.error(
        t(
          "auth.new_min",
          undefined,
          tr(
            "La contraseña debe tener al menos 6 caracteres.",
            "Senha precisa ter pelo menos 6 caracteres.",
            "Password must be at least 6 characters.",
          ),
        ),
      );
    }
    if (pwd !== pwd2) {
      return toast.error(
        t(
          "auth.err_passwords_mismatch",
          undefined,
          tr(
            "Las contraseñas no coinciden.",
            "As senhas não conferem.",
            "Passwords do not match.",
          ),
        ),
      );
    }
    setLoading(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: pwd });
      if (error) {
        toast.error(error.message);
        return;
      }
      if (userId) {
        await clearForcePwd();
      }
      toast.success(
        t(
          "auth.new_saved",
          undefined,
          tr("¡Contraseña actualizada!", "Senha atualizada!", "Password updated!"),
        ),
      );
      navigate({ to: "/app/dashboard", replace: true });
    } catch (err: any) {
      toast.error(err?.message || tr("No se pudo actualizar la contraseña.", "Não foi possível atualizar a senha.", "Could not update password."));
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthShell
      title={tr("Cambiar contraseña", "Trocar senha", "Change password")}
      subtitle={tr(
        "Por seguridad, define una nueva contraseña para continuar.",
        "Por segurança, defina uma nova senha para continuar.",
        "For your security, set a new password to continue.",
      )}
    >
      <form onSubmit={submit} className="space-y-4">
        <PasswordField
          id="pwd"
          label={t("auth.new_label", undefined, tr("Nueva contraseña", "Nova senha", "New password"))}
          value={pwd}
          onChange={setPwd}
          show={show}
          toggle={() => setShow((s) => !s)}
          placeholder={t("auth.password_create_placeholder", undefined, tr("Mínimo 6 caracteres", "Mínimo 6 caracteres", "At least 6 characters"))}
          autoComplete="new-password"
        />
        <PasswordField
          id="pwd2"
          label={t("auth.new_confirm", undefined, tr("Confirmar contraseña", "Confirmar senha", "Confirm password"))}
          value={pwd2}
          onChange={setPwd2}
          show={show2}
          toggle={() => setShow2((s) => !s)}
          placeholder={t("auth.password_repeat_placeholder", undefined, tr("Repite la contraseña", "Repita a senha", "Repeat password"))}
          autoComplete="new-password"
        />
        <Button type="submit" disabled={loading} className="access-primary">
          {loading ? (
            <>
              <Loader2 className="w-4 h-4 mr-2 animate-spin" />{" "}
              {t("auth.new_saving", undefined, tr("Guardando…", "Salvando…", "Saving…"))}
            </>
          ) : (
            t("auth.new_save", undefined, tr("Actualizar contraseña", "Atualizar senha", "Update password"))
          )}
        </Button>
      </form>
    </AuthShell>
  );
}
