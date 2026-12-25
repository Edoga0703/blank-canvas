import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { resolveCompanyIdCached } from "./company-cache";
import { storagePathFromUrl } from "./chat-media.functions";

const BUCKET = "chat-media";
const SIGN_TTL = 60 * 60 * 24; // 24h basta para o provedor baixar a mídia

export type DestinoEncaminhar = {
  numero: string;
  nome: string | null;
  foto_url: string | null;
  grupo: boolean;
  permitido: boolean;
  motivo: string | null;
};

type Perfil = {
  companyId: string;
  userId: string;
  gerente: boolean;
};

async function carregarPerfil(supabase: any, userId: string): Promise<Perfil> {
  const companyId = await resolveCompanyIdCached(supabase, userId);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const [{ data: membro }, { data: superRow }] = await Promise.all([
    supabaseAdmin.from("company_user").select("role").eq("company_id", companyId).eq("user_id", userId).eq("ativo", true).maybeSingle(),
    supabaseAdmin.from("user_roles").select("role").eq("user_id", userId).eq("role", "super_admin").maybeSingle(),
  ]);
  const role = String((membro as any)?.role ?? "");
  const gerente = !!superRow || role === "owner" || role === "admin";
  return { companyId, userId, gerente };
}

/** Regra de permissão: gerentes encaminham para qualquer conversa; atendente só para o que está aberto com ele. */
function avaliarDestino(perfil: Perfil, card: any | null): { permitido: boolean; motivo: string | null } {
  if (perfil.gerente) return { permitido: true, motivo: null };
  if (!card) return { permitido: false, motivo: "Sem atendimento aberto com você" };
  if (!card.owner_id) return { permitido: false, motivo: "Atendimento encerrado" };
  if (card.owner_id !== perfil.userId) return { permitido: false, motivo: "Atendimento de outro atendente" };
  return { permitido: true, motivo: null };
}

/** Lista de contatos e grupos para escolher o destino do encaminhamento. */
export const listarDestinosEncaminhamento = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { busca?: string | null }) => d ?? {})
  .handler(async ({ context, data }): Promise<DestinoEncaminhar[]> => {
    const { supabase, userId } = context;
    const perfil = await carregarPerfil(supabase, userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const busca = (typeof data?.busca === "string" ? data.busca : "").trim().toLowerCase().slice(0, 120);
    const buscaDigits = busca.replace(/\D/g, "");

    const [{ data: cards }, { data: company }] = await Promise.all([
      supabaseAdmin
        .from("crm_cards")
        .select("numero,nome,foto_url,owner_id,ultima_em")
        .eq("company_id", perfil.companyId)
        .order("ultima_em", { ascending: false, nullsFirst: false })
        .limit(500),
      supabaseAdmin.from("company").select("grupos_ativos").eq("id", perfil.companyId).maybeSingle(),
    ]);

    const lista: DestinoEncaminhar[] = [];
    for (const card of (cards ?? []) as any[]) {
      if (!card.numero || String(card.numero).includes("@g.us")) continue;
      const { permitido, motivo } = avaliarDestino(perfil, card);
      lista.push({
        numero: card.numero, nome: card.nome ?? null, foto_url: card.foto_url ?? null,
        grupo: false, permitido, motivo,
      });
    }

    if ((company as any)?.grupos_ativos) {
      const { data: grupos } = await supabaseAdmin
        .from("whatsapp_grupo")
        .select("jid,nome,foto_url,ultima_em")
        .eq("company_id", perfil.companyId)
        .order("ultima_em", { ascending: false, nullsFirst: false })
        .limit(200);
      for (const g of (grupos ?? []) as any[]) {
        lista.push({
          numero: g.jid, nome: g.nome ?? null, foto_url: g.foto_url ?? null,
          grupo: true, permitido: true, motivo: null,
        });
      }
    }

    const filtrada = busca
      ? lista.filter((d) => (d.nome ?? "").toLowerCase().includes(busca) || (buscaDigits.length > 0 && d.numero.includes(buscaDigits)))
      : lista;

    // Destinos liberados primeiro
    return filtrada.sort((a, b) => Number(b.permitido) - Number(a.permitido)).slice(0, 200);
  });

/** Encaminha uma mensagem (texto, imagem, vídeo, áudio ou documento) para um ou mais destinos. */
export const encaminharMensagem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { messageId: string; destinos: string[] }) => d)
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const perfil = await carregarPerfil(supabase, userId);
    const [{ assertPermission }, { assertCompanyCanWrite }] = await Promise.all([
      import("./permissions.server"),
      import("./billing/access.server"),
    ]);
    await assertPermission(supabase, perfil.companyId, userId, "conversas.view", "Sem permissão para encaminhar mensagens.");
    await assertCompanyCanWrite(perfil.companyId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const messageId = typeof data?.messageId === "string" ? data.messageId.trim().slice(0, 64) : "";
    if (!messageId) throw new Error("Mensagem inválida.");
    const rawDestinos = Array.isArray(data?.destinos) ? data.destinos : [];
    const destinos = Array.from(new Set(rawDestinos.slice(0, 100).map((n) => (typeof n === "string" ? n.trim().slice(0, 64) : "")).filter(Boolean)));
    if (!destinos.length) throw new Error("Escolha pelo menos um destino.");
    if (destinos.length > 20) throw new Error("Encaminhe para no máximo 20 conversas por vez.");

    const { data: msg } = await supabaseAdmin
      .from("mensagens")
      .select("id,numero,texto,midia_url,midia_tipo,midia_mime,midia_nome,whatsapp_message_id")
      .eq("id", messageId)
      .eq("company_id", perfil.companyId)
      .maybeSingle();
    if (!msg) throw new Error("Mensagem não encontrada.");

    // SEC-019: impedir exfiltração de mensagens de conversas sem acesso (conversas.view_all)
    if (!perfil.gerente && msg.numero && !String(msg.numero).includes("@g.us")) {
      const { getUserEffectivePermissions } = await import("./permissions.server");
      const { hasPermission } = await import("./permissions");
      const perms = await getUserEffectivePermissions(supabase, perfil.companyId, userId);
      if (!hasPermission(perms.permissions, "conversas.view_all")) {
        const { data: srcCard } = await supabaseAdmin
          .from("crm_cards")
          .select("owner_id")
          .eq("company_id", perfil.companyId)
          .eq("numero", msg.numero)
          .maybeSingle();
        if (!srcCard || srcCard.owner_id !== userId) {
          throw new Error("Sem permissão para encaminhar mensagens desta conversa.");
        }
      }
    }

    // Resolve a mídia (reassina a URL do storage quando necessário)
    let midiaUrl: string | null = (msg as any).midia_url ?? null;
    const midiaTipo: string | null = (msg as any).midia_tipo ?? null;
    if (midiaTipo && midiaUrl) {
      const path = storagePathFromUrl(midiaUrl);
      if (path) {
        const { data: signed } = await supabaseAdmin.storage.from(BUCKET).createSignedUrl(path, SIGN_TTL);
        if (signed?.signedUrl) midiaUrl = signed.signedUrl;
      }
    }
    if (midiaTipo && (!midiaUrl || midiaUrl.startsWith("/api/public/chat-media"))) {
      const { data: att } = await (supabaseAdmin as any)
        .from("message_attachments")
        .select("storage_key, storage_account_id, storage_tier, cold_storage_file_id, storage_url, provider_url")
        .eq("mensagem_id", messageId)
        .eq("company_id", perfil.companyId)
        .limit(1)
        .maybeSingle();
      if (att?.storage_tier === "cold_drive" && att?.cold_storage_file_id) {
        const [{ generateMediaToken }, { resolvePublicAppOrigin }] = await Promise.all([
          import("@/routes/api/public/chat-media"),
          import("@/lib/public-security.server"),
        ]);
        const { sig, exp } = generateMediaToken(messageId, perfil.companyId, 3600 * 1000);
        midiaUrl = `${resolvePublicAppOrigin(undefined, { allowLocalhost: false })}/api/public/chat-media?id=${messageId}&cid=${perfil.companyId}&sig=${sig}&exp=${exp}`;
      } else if (att?.storage_key) {
        const { resolveR2DownloadUrlAsync } = await import("@/lib/storage/r2.server");
        midiaUrl = await resolveR2DownloadUrlAsync(att.storage_key, 3600, att.storage_account_id ?? null);
      } else if (att?.storage_url || att?.provider_url) {
        midiaUrl = att.storage_url || att.provider_url;
      }
    }
    if (midiaTipo && !midiaUrl) throw new Error("A mídia desta mensagem não está mais disponível para encaminhar.");

    const texto = (msg as any).texto ?? "";
    if (!midiaTipo && !texto.trim()) throw new Error("Esta mensagem não tem conteúdo para encaminhar.");

    // Cards dos destinos (para checagem de permissão)
    const numerosContato = destinos.filter((d) => !d.includes("@g.us"));
    const cardsPorNumero = new Map<string, any>();
    if (numerosContato.length) {
      const { data: cards } = await supabaseAdmin
        .from("crm_cards")
        .select("numero,nome,owner_id")
        .eq("company_id", perfil.companyId)
        .in("numero", numerosContato);
      for (const c of (cards ?? []) as any[]) cardsPorNumero.set(String(c.numero), c);
    }

    const { getInstanceForContact, extractWhatsappMessageId } = await import("./whatsapp-helpers");
    const { waSendText, waSendMedia, waSendAudio, waSendLocation } = await import("./wa-dispatch.server");
    const { parseLocationText } = await import("./location-format");
    const parsedLoc = !midiaTipo ? parseLocationText(texto) : null;
    const mediaTypeEnvio = (midiaTipo === "image" || midiaTipo === "video" || midiaTipo === "document")
      ? midiaTipo : "document";
    const mimeEnvio = (msg as any).midia_mime ?? "application/octet-stream";

    const instGrupo: any = null;

    const resultados: { numero: string; ok: boolean; erro?: string }[] = [];

    for (const destino of destinos) {
      const grupo = destino.includes("@g.us");
      try {
        if (!grupo) {
          const { permitido, motivo } = avaliarDestino(perfil, cardsPorNumero.get(destino) ?? null);
          if (!permitido) { resultados.push({ numero: destino, ok: false, erro: motivo ?? "Sem permissão" }); continue; }
        }

        let waId: string | null = null;

        if (grupo) {
          throw new Error("O envio para grupos está desabilitado na D-API.");
        } else {
          const inst = await getInstanceForContact(
            supabaseAdmin, perfil.companyId, destino,
            "instance_name,status,numero,provider,provider_type,instance_token,phone_number_id,waba_id,external_connection_id", userId,
          );
          if (!inst?.instance_name) throw new Error("Conexão não disponível para este contato.");
          const rawProv = String((inst as any).provider || (inst as any).provider_type || "dapi").toLowerCase();
          const waInst = {
            company_id: perfil.companyId,
            instance_name: inst.instance_name,
            instance_token: (inst as any).instance_token ?? null,
            provider: (rawProv === "oficial_meta" ? "oficial_meta" : rawProv === "dapi_official" ? "dapi_official" : rawProv === "meta_instagram" || rawProv === "meta_messenger" || rawProv === "telegram" ? rawProv : "dapi") as any,
            phone_number_id: (inst as any).phone_number_id ?? null,
            waba_id: (inst as any).waba_id ?? null,
            external_connection_id: (inst as any).external_connection_id ?? null,
            status: (inst as any).status ?? "connected",
            paused: false,
          };
          if (midiaTipo === "audio") {
            const resp: any = await waSendAudio(waInst as any, destino, midiaUrl!);
            waId = extractWhatsappMessageId(resp);
          } else if (midiaTipo) {
            const resp: any = await waSendMedia(waInst as any, destino, {
              type: mediaTypeEnvio, url: midiaUrl!, mime: mimeEnvio,
              fileName: (msg as any).midia_nome ?? undefined,
              caption: texto || undefined,
            });
            waId = extractWhatsappMessageId(resp);
          } else if (parsedLoc) {
            const resp: any = await waSendLocation(waInst as any, destino, {
              latitude: parsedLoc.lat,
              longitude: parsedLoc.lng,
              name: parsedLoc.label ?? undefined,
            });
            waId = extractWhatsappMessageId(resp);
          } else {
            const resp: any = await waSendText(waInst as any, destino, texto);
            waId = extractWhatsappMessageId(resp);
          }
        }

        const { error: insErr } = await supabaseAdmin.from("mensagens").insert({
          company_id: perfil.companyId, user_id: userId, numero: destino,
          contato_nome: grupo ? null : (cardsPorNumero.get(destino)?.nome ?? null),
          direcao: "saida", autor: "humano",
          texto: midiaTipo === "audio" ? "" : texto,
          midia_url: midiaTipo ? midiaUrl : null,
          midia_tipo: midiaTipo, midia_mime: (msg as any).midia_mime ?? null,
          midia_nome: (msg as any).midia_nome ?? null,
          grupo_jid: grupo ? destino : null,
          whatsapp_message_id: waId,
          status_envio: waId ? "enviado" : "pendente",
        } as any);
        if (insErr) {
          console.warn("[encaminharMensagem] Falha ao registrar mensagem encaminhada:", insErr.message);
        }

        resultados.push({ numero: destino, ok: true });
      } catch (e: any) {
        resultados.push({ numero: destino, ok: false, erro: e?.message ?? "Falha ao encaminhar" });
      }
    }

    const enviados = resultados.filter((r) => r.ok).length;
    return { ok: enviados > 0, enviados, total: destinos.length, resultados };
  });
