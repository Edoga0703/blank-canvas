import { createFileRoute, useNavigate, useSearch } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { brand } from "@/config/brand";
import { Loader2, Check, Building2, MapPin, ImageIcon, Bot, PartyPopper, Search, User } from "lucide-react";
import { maskCpf, maskCnpj, maskCep } from "@/lib/masks";
import { parseBrPhone } from "@/lib/br-phone";
import { InternationalPhoneInput } from "@/components/ui/international-phone-input";
import { AvatarUploadDialog } from "@/components/config/avatar-upload-dialog";
import { CompanyLogoDialog } from "@/components/config/company-logo-dialog";
import { useLanguage } from "@/lib/i18n/context";

type Search = { checkout?: string };

export const Route = createFileRoute("/app/onboarding")({
  validateSearch: (s: Record<string, unknown>): Search => ({
    checkout: typeof s.checkout === "string" ? s.checkout : undefined,
  }),
  head: () => ({ meta: [{ title: `${brand.name} — Onboarding` }] }),
  component: Onboarding,
});

const STEPS = [
  { key: "empresa", labelKey: "onboarding.step_company", fallback: "Empresa", icon: Building2 },
  { key: "endereco", labelKey: "onboarding.step_location", fallback: "Ubicación", icon: MapPin },
  { key: "identidade", labelKey: "onboarding.step_identity", fallback: "Identidad", icon: ImageIcon },
  { key: "briefing", labelKey: "onboarding.step_briefing", fallback: "Briefing IA", icon: Bot },
  { key: "concluir", labelKey: "onboarding.step_done", fallback: "Listo", icon: PartyPopper },
] as const;

function Onboarding() {
  const { language, currency, t, tr } = useLanguage();
  const ctx = Route.useRouteContext();
  const navigate = useNavigate();
  const search = useSearch({ from: "/app/onboarding" }) as Search;
  const [step, setStep] = useState(0);
  const [saving, setSaving] = useState(false);

  // Empresa
  const [pais, setPais] = useState<string>(
    ((ctx.company as any)?.pais === "BR" ? "BR" : (ctx.company as any)?.pais) || (language === "pt" ? "BR" : "INTL"),
  );
  const isBrazil = pais === "BR";
  const [tipoPessoa, setTipoPessoa] = useState<"pf" | "pj">("pj");
  const [cnpjCpf, setCnpjCpf] = useState("");
  const [razaoSocial, setRazaoSocial] = useState("");
  const [nomeFantasia, setNomeFantasia] = useState(ctx.company?.nome ?? "");
  const [emailCorp, setEmailCorp] = useState(ctx.user.email ?? "");
  const [telefone, setTelefone] = useState(ctx.company?.telefone ?? "");
  const [buscandoCnpj, setBuscandoCnpj] = useState(false);

  // Endereço
  const [cep, setCep] = useState("");
  const [rua, setRua] = useState("");
  const [numero, setNumero] = useState("");
  const [complemento, setComplemento] = useState("");
  const [bairro, setBairro] = useState("");
  const [cidade, setCidade] = useState("");
  const [estado, setEstado] = useState("");
  const [buscandoCep, setBuscandoCep] = useState(false);

  // Identidade (fotos, sem cor/tipografia — white label)
  const [logoUrl, setLogoUrl] = useState(ctx.company?.logo_url ?? "");
  const [avatarUrl, setAvatarUrl] = useState("");

  // Briefing (alimenta os 3 agentes de IA)
  const [briefing, setBriefing] = useState({
    sobre_empresa: "",
    produtos_servicos: "",
  });

  useEffect(() => {
    if (!ctx.company) navigate({ to: "/app/checkout", replace: true });
  }, [ctx.company, navigate]);

  useEffect(() => {
    if (!ctx.company) return;
    const c = ctx.company;
    if (c.pais) setPais(c.pais);
    if (c.tipo_pessoa) setTipoPessoa(c.tipo_pessoa.toLowerCase() as any);
    if (c.cnpj_cpf) setCnpjCpf(c.cnpj_cpf);
    if (c.razao_social) setRazaoSocial(c.razao_social);
    if (c.nome_fantasia) setNomeFantasia(c.nome_fantasia);
    if (c.email_corporativo) setEmailCorp(c.email_corporativo);
    if (c.telefone) setTelefone(c.telefone.startsWith("+") ? c.telefone : `+${c.telefone}`);
    if (c.cep) setCep(c.cep);
    if (c.rua) setRua(c.rua);
    if (c.numero) setNumero(c.numero);
    if (c.complemento) setComplemento(c.complemento);
    if (c.bairro) setBairro(c.bairro);
    if (c.cidade) setCidade(c.cidade);
    if (c.estado) setEstado(c.estado);
    if (typeof c.onboarding_step === "number" && c.onboarding_step > 0) {
      setStep(Math.min(c.onboarding_step, STEPS.length - 1));
    }
    // Perfil (avatar y teléfono del registro)
    void (async () => {
      const [{ data }, { data: authData }] = await Promise.all([
        supabase.from("profiles").select("avatar_url, telefone").eq("user_id", ctx.user.id).maybeSingle(),
        supabase.auth.getUser(),
      ]);
      if (data?.avatar_url) setAvatarUrl(data.avatar_url as any);
      if (!c.telefone) {
        const metaPhone = (data as any)?.telefone || (authData?.user?.user_metadata as any)?.telefone;
        if (metaPhone) {
          const s = String(metaPhone).trim();
          setTelefone(s.startsWith("+") ? s : `+${s}`);
        }
      }
    })();
  }, [ctx.company, ctx.user.id]);

  useEffect(() => {
    if (search.checkout === "success") {
      toast.success(t("onboarding.ready_toast", undefined, "¡Todo listo!"));
    }
  }, [search.checkout, t]);

  if (!ctx.company) return null;
  const companyId = ctx.company.id;

  async function buscarCnpj() {
    const cnpj = (cnpjCpf || "").replace(/\D/g, "");
    if (cnpj.length !== 14) {
      return toast.error(tr("CNPJ inválido", "CNPJ inválido", "Invalid CNPJ"));
    }
    setBuscandoCnpj(true);
    try {
      const r = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${cnpj}`, { signal: AbortSignal.timeout(15_000) });
      if (!r.ok) {
        throw new Error(tr("CNPJ no encontrado", "CNPJ não encontrado", "CNPJ not found"));
      }
      const d = await r.json();
      if (d.razao_social) setRazaoSocial(d.razao_social);
      if (d.nome_fantasia) setNomeFantasia(d.nome_fantasia);
      else if (d.razao_social && !nomeFantasia) setNomeFantasia(d.razao_social);
      if (d.email && !emailCorp) setEmailCorp(d.email);
      if (d.ddd_telefone_1 && !telefone) setTelefone(`+55 ${d.ddd_telefone_1}`);
      if (d.cep) setCep(maskCep(d.cep));
      if (d.logradouro) setRua(d.logradouro);
      if (d.numero) setNumero(String(d.numero));
      if (d.complemento) setComplemento(d.complemento);
      if (d.bairro) setBairro(d.bairro);
      if (d.municipio) setCidade(d.municipio);
      if (d.uf) setEstado(d.uf);
      toast.success(t("onboarding.cnpj_loaded", undefined, "Datos del CNPJ completados"));
    } catch (e: any) {
      toast.error(
        e?.message ?? tr("No se pudo consultar el CNPJ", "Falha ao buscar CNPJ", "Failed to look up CNPJ"),
      );
    } finally {
      setBuscandoCnpj(false);
    }
  }

  async function buscarCep() {
    const c = (cep || "").replace(/\D/g, "");
    if (c.length !== 8) {
      return toast.error(tr("CEP inválido", "CEP inválido", "Invalid postal code"));
    }
    setBuscandoCep(true);
    try {
      const r = await fetch(`https://viacep.com.br/ws/${c}/json/`, { signal: AbortSignal.timeout(10_000) });
      const d = await r.json();
      if (d.erro) {
        throw new Error(tr("CEP no encontrado", "CEP não encontrado", "Postal code not found"));
      }
      setRua(d.logradouro || rua);
      setBairro(d.bairro || bairro);
      setCidade(d.localidade || cidade);
      setEstado(d.uf || estado);
      toast.success(t("onboarding.cep_loaded", undefined, "Dirección completada"));
    } catch (e: any) {
      toast.error(
        e?.message ?? tr("No se pudo consultar el CEP", "Falha ao buscar CEP", "Failed to look up postal code"),
      );
    } finally {
      setBuscandoCep(false);
    }
  }

  async function persistPartial(nextStep: number) {
    const fantasia = nomeFantasia.trim();
    const razao = razaoSocial.trim() || fantasia;
    const parsedTel = telefone ? parseBrPhone(telefone) : null;
    const cleanPhone = parsedTel?.valid && parsedTel.numero ? parsedTel.numero : telefone || null;
    const patch: any = {
      nome: fantasia || razao || null,
      tipo_pessoa: tipoPessoa.toUpperCase(),
      cnpj_cpf: cnpjCpf || null,
      razao_social: razao || null,
      nome_fantasia: fantasia || null,
      email_corporativo: emailCorp || null,
      telefone: cleanPhone,
      cep: cep || null,
      rua: rua || null,
      numero: numero || null,
      complemento: complemento || null,
      bairro: bairro || null,
      cidade: cidade || null,
      estado: estado || null,
      pais: pais || (language === "pt" ? "BR" : "INTL"),
      moeda: (ctx.company as any)?.moeda || currency || "USD",
      logo_url: logoUrl || null,
      onboarding_step: nextStep,
    };
    const { data, error } = await supabase
      .from("company")
      .update(patch)
      .eq("id", companyId)
      .select("id");
    if (error) throw new Error(error.message);
    if (!data || data.length === 0) {
      throw new Error(
        tr(
          "No se pudo guardar (sesión vencida o sin permisos). Recarga la página e intenta de nuevo.",
          "Não foi possível salvar (sessão expirada ou sem permissão). Recarregue a página e tente de novo.",
          "Could not save (session expired or missing permissions). Reload the page and try again.",
        ),
      );
    }
  }

  function validateStep(): string | null {
    if (step === 0) {
      if (!nomeFantasia.trim()) return t("onboarding.err_business_name", undefined, "Ingresa el nombre de tu negocio.");
      if (isBrazil && !cnpjCpf.trim()) return t("onboarding.err_tax_id_br", undefined, "Ingresa tu CNPJ o CPF.");
      if (!telefone.trim() || !parseBrPhone(telefone).valid) {
        return t("onboarding.err_phone", undefined, "Ingresa un teléfono de contacto válido.");
      }
    }
    if (step === 1) {
      if (isBrazil) {
        if (!cep.trim() || !cidade.trim() || !estado.trim()) {
          return t("onboarding.err_address_br", undefined, "Completa CEP, ciudad y estado.");
        }
      } else if (!cidade.trim()) {
        return t("onboarding.err_city", undefined, "Ingresa tu ciudad para continuar.");
      }
    }
    return null;
  }

  async function next() {
    const err = validateStep();
    if (err) return toast.error(err);
    setSaving(true);
    try {
      await persistPartial(step + 1);
      setStep(Math.min(step + 1, STEPS.length - 1));
    } catch (e: any) {
      toast.error(e.message || tr("No se pudo guardar", "Falha ao salvar", "Failed to save"));
    } finally {
      setSaving(false);
    }
  }
  function back() { if (step > 0) setStep(step - 1); }

  async function finalizar() {
    setSaving(true);
    try {
      await persistPartial(STEPS.length - 1);

      // Aplica briefing em todos os agentes da empresa (qualificação, follow-up, pós-venda).
      if (briefing.sobre_empresa.trim() || briefing.produtos_servicos.trim()) {
        const { error: agErr } = await supabase
          .from("agent_config")
          .update({
            sobre_empresa: briefing.sobre_empresa || undefined,
            produtos_servicos: briefing.produtos_servicos || undefined,
            nome_empresa: nomeFantasia.trim() || undefined,
          })
          .eq("company_id", companyId);
        if (agErr) throw new Error(agErr.message);
      }

      const { data: doneRows, error: doneErr } = await supabase
        .from("company")
        .update({
          onboarding_completed: true,
          nome: nomeFantasia.trim(),
        })
        .eq("id", companyId)
        .select("id");
      if (doneErr) throw new Error(doneErr.message);
      if (!doneRows || doneRows.length === 0) {
        throw new Error(
          tr(
            "No se pudo finalizar (sesión vencida o sin permisos). Recarga la página e intenta de nuevo.",
            "Não foi possível concluir (sessão expirada ou sem permissão). Recarregue a página e tente de novo.",
            "Could not finish onboarding (session expired or missing permissions). Reload the page and try again.",
          ),
        );
      }

      toast.success(`${t("onboarding.ready_toast", undefined, "¡Todo listo! Bienvenido a")} ${brand.name}`);
      window.location.href = "/app/dashboard";
    } catch (e: any) {
      toast.error(e.message || "Error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="max-w-3xl mx-auto py-8 px-4">
      <div className="mb-8">
        <h1 className="text-2xl md:text-3xl font-bold font-display">{t("onboarding.title", undefined, "Configuremos tu")} {brand.name}</h1>
        <p className="text-sm text-muted-foreground">{t("onboarding.subtitle", undefined, "Toma menos de 3 minutos. Luego podrás ajustar todo en Configuración.")}</p>
      </div>

      {/* Stepper */}
      <div className="flex items-center gap-1 md:gap-2 mb-6 overflow-x-auto pb-2">
        {STEPS.map((s, i) => {
          const Icon = s.icon;
          const done = i < step;
          const active = i === step;
          return (
            <div key={s.key} className="flex items-center gap-1.5 md:gap-2 shrink-0">
              <div className={`size-8 rounded-full grid place-items-center text-xs font-bold transition ${
                done ? "bg-primary text-primary-foreground" :
                active ? "bg-primary text-primary-foreground ring-4 ring-primary/20" :
                "bg-muted text-muted-foreground"
              }`}>
                {done ? <Check className="size-4" /> : <Icon className="size-4" />}
              </div>
              <div className={`text-xs md:text-sm hidden sm:block ${active ? "font-semibold" : "text-muted-foreground"}`}>{t(s.labelKey, undefined, s.fallback)}</div>
              {i < STEPS.length - 1 && <div className="w-4 md:w-8 h-px bg-border" />}
            </div>
          );
        })}
      </div>

      <Card className="p-6 space-y-4">
        {step === 0 && (
          <>
            <Row label={t("onboarding.country_label", undefined, "País de operación")}>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setPais("INTL")}
                  className={`flex-1 rounded-lg border-2 p-2.5 text-sm font-semibold transition ${!isBrazil ? "border-primary bg-primary/5" : "border-border"}`}
                >🌐 {t("onboarding.country_intl", undefined, "Internacional / Otro país")}</button>
                <button
                  type="button"
                  onClick={() => setPais("BR")}
                  className={`flex-1 rounded-lg border-2 p-2.5 text-sm font-semibold transition ${isBrazil ? "border-primary bg-primary/5" : "border-border"}`}
                >🇧🇷 {t("onboarding.country_br", undefined, "Brasil")}</button>
              </div>
            </Row>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setTipoPessoa("pj")}
                className={`flex-1 rounded-lg border-2 p-3 text-sm font-semibold transition ${tipoPessoa === "pj" ? "border-primary bg-primary/5" : "border-border"}`}
              >{isBrazil ? t("onboarding.type_pj", undefined, "Pessoa Jurídica (CNPJ)") : t("onboarding.type_business", undefined, "Empresa / Negocio")}</button>
              <button
                type="button"
                onClick={() => setTipoPessoa("pf")}
                className={`flex-1 rounded-lg border-2 p-3 text-sm font-semibold transition ${tipoPessoa === "pf" ? "border-primary bg-primary/5" : "border-border"}`}
              >{isBrazil ? t("onboarding.type_pf", undefined, "Pessoa Física (CPF)") : t("onboarding.type_freelancer", undefined, "Profesional independiente")}</button>
            </div>

            {isBrazil ? (
              <Row label={tipoPessoa === "pj" ? "CNPJ" : "CPF"}>
                <div className="flex gap-2">
                  <Input
                    value={cnpjCpf}
                    onChange={(e) => setCnpjCpf(tipoPessoa === "pj" ? maskCnpj(e.target.value) : maskCpf(e.target.value))}
                    placeholder={tipoPessoa === "pj" ? "00.000.000/0000-00" : "000.000.000-00"}
                    inputMode="numeric"
                  />
                  {tipoPessoa === "pj" && (
                    <Button type="button" variant="outline" onClick={buscarCnpj} disabled={buscandoCnpj}>
                      {buscandoCnpj ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4 mr-1.5" />}
                      {t("onboarding.search_btn", undefined, "Buscar")}
                    </Button>
                  )}
                </div>
                {tipoPessoa === "pj" && (
                  <p className="text-[11px] text-muted-foreground">{t("onboarding.cnpj_auto_hint", undefined, "Completamos los datos del CNPJ automáticamente.")}</p>
                )}
              </Row>
            ) : (
              <Row label={t("onboarding.tax_id_optional", undefined, "ID Fiscal / Documento (opcional)")}>
                <Input
                  value={cnpjCpf}
                  onChange={(e) => setCnpjCpf(e.target.value)}
                  placeholder={t("onboarding.tax_id_placeholder", undefined, "RUC, NIT, RFC, RIF o Pasaporte")}
                />
              </Row>
            )}

            {tipoPessoa === "pj" && (
              <Row label={`${t("onboarding.legal_name", undefined, "Razón social")} (${t("common.optional", undefined, "opcional")})`}>
                <Input value={razaoSocial} onChange={(e) => setRazaoSocial(e.target.value)} placeholder={t("onboarding.business_placeholder", undefined, "Ej: Tienda Nova")} />
              </Row>
            )}

            <Row label={t("onboarding.business_name", undefined, "Nombre de tu negocio")}>
              <Input value={nomeFantasia} onChange={(e) => setNomeFantasia(e.target.value)} placeholder={t("onboarding.business_placeholder", undefined, "Ej: Tienda Nova")} />
            </Row>

            <div className="grid sm:grid-cols-2 gap-3">
              <Row label={t("onboarding.corp_email", undefined, "Correo corporativo")}>
                <Input type="email" value={emailCorp} onChange={(e) => setEmailCorp(e.target.value)} className="h-11" />
              </Row>
              <Row label={t("onboarding.phone_label", undefined, "Teléfono / WhatsApp")}>
                <InternationalPhoneInput value={telefone} onChange={setTelefone} />
              </Row>
            </div>
          </>
        )}

        {step === 1 && (
          isBrazil ? (
            <>
              <div className="grid sm:grid-cols-3 gap-3">
                <Row label="CEP">
                  <div className="flex gap-2">
                    <Input value={cep} onChange={(e) => setCep(maskCep(e.target.value))} placeholder="00000-000" inputMode="numeric" />
                    <Button type="button" variant="outline" size="icon" onClick={buscarCep} disabled={buscandoCep} title={t("onboarding.search_btn", undefined, "Buscar")} aria-label={t("onboarding.search_btn", undefined, "Buscar")}>
                      {buscandoCep ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />}
                    </Button>
                  </div>
                </Row>
                <div className="sm:col-span-2"><Row label={t("onboarding.address_line", undefined, "Dirección")}><Input value={rua} onChange={(e) => setRua(e.target.value)} /></Row></div>
              </div>
              <div className="grid sm:grid-cols-3 gap-3">
                <Row label={t("onboarding.number", undefined, "Número")}><Input value={numero} onChange={(e) => setNumero(e.target.value)} /></Row>
                <Row label={t("onboarding.complement", undefined, "Referencia / Piso")}><Input value={complemento} onChange={(e) => setComplemento(e.target.value)} /></Row>
                <Row label={t("onboarding.neighborhood", undefined, "Sector / Barrio")}><Input value={bairro} onChange={(e) => setBairro(e.target.value)} /></Row>
              </div>
              <div className="grid sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2"><Row label={t("onboarding.city", undefined, "Ciudad")}><Input value={cidade} onChange={(e) => setCidade(e.target.value)} /></Row></div>
                <Row label="Estado (UF)"><Input value={estado} onChange={(e) => setEstado(e.target.value.toUpperCase().slice(0, 2))} placeholder="SP" /></Row>
              </div>
            </>
          ) : (
            <>
              <div className="grid sm:grid-cols-2 gap-3">
                <Row label={t("onboarding.city", undefined, "Ciudad")}>
                  <Input value={cidade} onChange={(e) => setCidade(e.target.value)} placeholder="Ciudad / City" />
                </Row>
                <Row label={`${t("onboarding.state_province", undefined, "Estado / Provincia")} (${t("common.optional", undefined, "opcional")})`}>
                  <Input value={estado} onChange={(e) => setEstado(e.target.value)} />
                </Row>
              </div>
              <Row label={`${t("onboarding.address_line", undefined, "Dirección")} (${t("common.optional", undefined, "opcional")})`}>
                <Input value={rua} onChange={(e) => setRua(e.target.value)} placeholder={t("onboarding.address_placeholder", undefined, "Calle, avenida, oficina…")} />
              </Row>
              <div className="grid sm:grid-cols-2 gap-3">
                <Row label={`${t("onboarding.postal_code", undefined, "Código postal / CEP")} (${t("common.optional", undefined, "opcional")})`}>
                  <Input value={cep} onChange={(e) => setCep(e.target.value)} />
                </Row>
                <Row label={`${t("onboarding.complement", undefined, "Referencia / Piso")} (${t("common.optional", undefined, "opcional")})`}>
                  <Input value={complemento} onChange={(e) => setComplemento(e.target.value)} />
                </Row>
              </div>
            </>
          )
        )}

        {step === 2 && (
          <div className="space-y-6">
            <p className="text-sm text-muted-foreground">
              {t("onboarding.identity_desc", undefined, "Personaliza tu espacio con el logo de tu marca y tu foto de perfil.")}
            </p>

            <div className="grid sm:grid-cols-2 gap-4">
              <div className="border rounded-lg p-4 space-y-3">
                <div className="text-sm font-semibold">{t("onboarding.company_logo", undefined, "Logo de la empresa")}</div>
                <div className="h-32 rounded-md bg-muted grid place-items-center overflow-hidden">
                  {logoUrl ? (
                    <img src={logoUrl} alt="Logo" className="max-h-full max-w-full object-contain" />
                  ) : (
                    <Building2 className="size-10 text-muted-foreground" />
                  )}
                </div>
                <CompanyLogoDialog
                  userId={ctx.user.id}
                  companyId={companyId}
                  onUploaded={(url) => setLogoUrl(url)}
                  trigger={
                    <Button type="button" variant="outline" className="w-full">
                      {logoUrl ? t("onboarding.change_logo", undefined, "Cambiar logo") : t("onboarding.upload_logo", undefined, "Subir logo")}
                    </Button>
                  }
                />
              </div>

              <div className="border rounded-lg p-4 space-y-3">
                <div className="text-sm font-semibold">{t("onboarding.profile_photo", undefined, "Tu foto de perfil")}</div>
                <div className="h-32 rounded-md bg-muted grid place-items-center overflow-hidden">
                  {avatarUrl ? (
                    <img src={avatarUrl} alt="Avatar" className="h-24 w-24 rounded-full object-cover" />
                  ) : (
                    <User className="size-10 text-muted-foreground" />
                  )}
                </div>
                <AvatarUploadDialog
                  userId={ctx.user.id}
                  onUploaded={(url) => setAvatarUrl(url)}
                  trigger={
                    <Button type="button" variant="outline" className="w-full">
                      {avatarUrl ? t("onboarding.change_photo", undefined, "Cambiar foto") : t("onboarding.upload_photo", undefined, "Subir foto")}
                    </Button>
                  }
                />
              </div>
            </div>
          </div>
        )}

        {step === 3 && (
          <>
            <p className="text-sm text-muted-foreground">
              {t("onboarding.briefing_desc", undefined, "Un resumen breve de tu negocio para que los agentes de IA respondan con tu contexto real.")}
            </p>
            <Row label={t("onboarding.about_company", undefined, "Sobre tu empresa")}>
              <Textarea
                value={briefing.sobre_empresa}
                onChange={(e) => setBriefing({ ...briefing, sobre_empresa: e.target.value })}
                rows={4}
                placeholder={t("onboarding.about_placeholder", undefined, "Qué hace tu empresa, público objetivo, diferenciales, horarios y zonas de atención…")}
              />
            </Row>
            <Row label={t("onboarding.products_services", undefined, "Principales productos y servicios")}>
              <Textarea
                value={briefing.produtos_servicos}
                onChange={(e) => setBriefing({ ...briefing, produtos_servicos: e.target.value })}
                rows={4}
                placeholder={t("onboarding.products_placeholder", undefined, "Lista tus productos o servicios principales con precios o condiciones de referencia.")}
              />
            </Row>
          </>
        )}

        {step === 4 && (
          <div className="text-center py-6 space-y-4">
            <div className="size-16 mx-auto rounded-full bg-primary/10 grid place-items-center">
              <PartyPopper className="size-8 text-primary" />
            </div>
            <h2 className="text-xl font-bold font-display">{t("onboarding.done_title", undefined, "¡Todo listo,")} {nomeFantasia}!</h2>
            <p className="text-sm text-muted-foreground max-w-md mx-auto">
              {t("onboarding.done_desc", undefined, "Tu cuenta ya está activa. Tienes 7 días gratis para explorar todo. Conecta tu WhatsApp y la IA empezará a atender.")}
            </p>
          </div>
        )}

        <div className="flex justify-between pt-4 border-t border-border mt-2">
          <Button variant="ghost" onClick={back} disabled={step === 0 || saving}>{t("onboarding.back", undefined, "Volver")}</Button>
          {step < STEPS.length - 1 ? (
            <Button onClick={next} disabled={saving}>
              {saving ? <Loader2 className="size-4 mr-1.5 animate-spin" /> : null} {t("onboarding.next", undefined, "Siguiente")}
            </Button>
          ) : (
            <Button onClick={finalizar} disabled={saving} className="bg-gradient-brand text-primary-foreground hover:opacity-90 font-semibold">
              {saving ? <Loader2 className="size-4 mr-1.5 animate-spin" /> : null} {t("onboarding.go_dashboard", undefined, "Ir al dashboard")}
            </Button>
          )}
        </div>
      </Card>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      {children}
    </div>
  );
}
