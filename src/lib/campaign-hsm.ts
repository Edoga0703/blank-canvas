export interface HsmTemplateButtonDef {
  tipo?: string;
  type?: string;
  texto?: string;
  text?: string;
  url?: string;
  valor?: string;
  telefone?: string;
  phone_number?: string;
  example?: string[];
}

export interface ApprovedHsmTemplate {
  id?: string;
  nome: string;
  idioma: string | null;
  corpo: string | null;
  instance_id?: string | null;
  header_tipo?: string | null;
  header_format?: string | null;
  header_conteudo?: string | null;
  variaveis?: Record<string, string> | string[] | null;
  botoes?: HsmTemplateButtonDef[] | null;
}

export function extractTemplateVariableIndices(text: string): number[] {
  const seen = new Set<number>();
  const re = /\{\{\s*(\d+)\s*\}\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(String(text || ""))) !== null) {
    const idx = Number(m[1]);
    if (Number.isInteger(idx) && idx >= 1 && idx <= 50) {
      seen.add(idx);
    }
  }
  return Array.from(seen).sort((a, b) => a - b);
}

export interface HsmMatchResult {
  template: ApprovedHsmTemplate;
  capturedValues: Record<number, string>;
}

function normalizeLineEndings(value: string): string {
  return value.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function parsePipeSyntax(rawMsg: string): { candidateName: string; pipeParams: Record<number, string> } | null {
  const trimmed = rawMsg.trim();
  if (!trimmed.includes("|")) return null;
  const parts = trimmed.split("|").map((p) => p.trim());
  const candidateName = parts[0]?.toLowerCase() || "";
  if (!candidateName || !/^[a-z0-9_.-]{2,128}$/.test(candidateName)) return null;
  const pipeParams: Record<number, string> = {};
  for (let i = 1; i < parts.length; i++) {
    pipeParams[i] = parts[i];
  }
  return { candidateName, pipeParams };
}

function extractBodyVarIndices(text: string): number[] {
  const indices: number[] = [];
  const re = /\{\{\s*(\d+)\s*\}\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const idx = Number(m[1]);
    if (Number.isInteger(idx) && idx >= 1 && idx <= 50) {
      indices.push(idx);
    }
  }
  return indices;
}

function matchBodyPattern(
  templateBody: string,
  campaignMessage: string,
): Record<number, string> | null {
  const normTpl = normalizeLineEndings(templateBody);
  const normMsg = normalizeLineEndings(campaignMessage);
  if (!normTpl || !normMsg) return null;

  const placeholderRe = /\{\{\s*(\d+)\s*\}\}/g;
  const order: number[] = [];
  let pattern = "^";
  let lastIdx = 0;
  let m: RegExpExecArray | null;
  while ((m = placeholderRe.exec(normTpl)) !== null) {
    pattern += escapeRegex(normTpl.slice(lastIdx, m.index));
    pattern += "([\\s\\S]+?)";
    order.push(Number(m[1]));
    lastIdx = m.index + m[0].length;
  }
  if (order.length === 0) return null;
  pattern += escapeRegex(normTpl.slice(lastIdx)) + "$";

  let regex: RegExp;
  try {
    regex = new RegExp(pattern);
  } catch {
    return null;
  }
  const match = normMsg.match(regex);
  if (!match) return null;

  const captured: Record<number, string> = {};
  for (let i = 0; i < order.length; i++) {
    const varNum = order[i];
    const val = (match[i + 1] ?? "").trim();
    if (captured[varNum] === undefined) {
      captured[varNum] = val;
    }
  }
  return captured;
}

export function matchApprovedHsmTemplate(
  rawMessage: string,
  templates: ApprovedHsmTemplate[],
  instanceId?: string | null,
): HsmMatchResult | null {
  if (!rawMessage || !Array.isArray(templates) || templates.length === 0) return null;

  const prioritized = [...templates].sort((a, b) => {
    const aMatch = instanceId && a.instance_id === instanceId ? 0 : a.instance_id == null ? 1 : 2;
    const bMatch = instanceId && b.instance_id === instanceId ? 0 : b.instance_id == null ? 1 : 2;
    return aMatch - bMatch;
  });

  const eligible = instanceId
    ? prioritized.filter((t) => !t.instance_id || t.instance_id === instanceId)
    : prioritized;

  const trimmed = rawMessage.trim();
  const trimmedLower = trimmed.toLowerCase();
  const normMsg = normalizeLineEndings(rawMessage);

  // 1) Coincidencia exacta por nombre (o sintaxis nombre|param1|param2)
  const pipe = parsePipeSyntax(rawMessage);
  for (const tpl of eligible) {
    const tplName = String(tpl.nome || "").trim().toLowerCase();
    if (!tplName) continue;
    if (tplName === trimmedLower) {
      return { template: tpl, capturedValues: {} };
    }
    if (pipe && tplName === pipe.candidateName) {
      return { template: tpl, capturedValues: pipe.pipeParams };
    }
  }

  // 2) Coincidencia exacta o normalizada por cuerpo
  for (const tpl of eligible) {
    const body = String(tpl.corpo || "");
    if (!body) continue;
    if (body === rawMessage || normalizeLineEndings(body) === normMsg) {
      return { template: tpl, capturedValues: {} };
    }
  }

  // 3) Coincidencia por patrón del cuerpo con valores rellenados por el usuario
  for (const tpl of eligible) {
    const body = String(tpl.corpo || "");
    if (!body || !/\{\{\s*\d+\s*\}\}/.test(body)) continue;
    const captured = matchBodyPattern(body, rawMessage);
    if (captured) {
      return { template: tpl, capturedValues: captured };
    }
  }

  return null;
}

function getTemplateExampleVar(
  variaveis: Record<string, string> | string[] | null | undefined,
  index: number,
): string {
  if (!variaveis) return "";
  if (Array.isArray(variaveis)) {
    return String(variaveis[index - 1] ?? "").trim();
  }
  if (typeof variaveis === "object") {
    return String(variaveis[String(index)] ?? variaveis[`{{${index}}}`] ?? "").trim();
  }
  return "";
}

function resolveDynamicTokens(
  rawValue: string,
  contactName: string,
  contactPhone: string,
): string {
  const safeName = contactName || "Cliente";
  const safePhone = contactPhone || "-";
  return rawValue
    .replace(/\{\{\s*(?:nome|nombre|name)\s*\}\}/gi, safeName)
    .replace(/\{\{\s*(?:telefone|telefono|phone|numero)\s*\}\}/gi, safePhone)
    .trim();
}

function inferHeaderMediaType(
  headerFormat?: string | null,
  mediaType?: string | null,
  url?: string | null,
): "image" | "video" | "document" {
  const hf = String(headerFormat || "").toLowerCase();
  if (hf === "video") return "video";
  if (hf === "document") return "document";
  if (hf === "image") return "image";
  const mt = String(mediaType || "").toLowerCase();
  if (mt === "video") return "video";
  if (mt === "document") return "document";
  if (mt === "image") return "image";
  const u = String(url || "").toLowerCase();
  if (/\.(mp4|mov|m4v)(\?|$)/.test(u)) return "video";
  if (/\.(pdf|docx?|xlsx?|pptx?|txt)(\?|$)/.test(u)) return "document";
  return "image";
}

function getExplicitVarOverride(
  hsmVariables: Record<string, string> | null | undefined,
  key: string,
): string {
  if (!hsmVariables || typeof hsmVariables !== "object") return "";
  return String(hsmVariables[key] ?? hsmVariables[`{{${key}}}`] ?? "").trim();
}

export function buildCampaignHsmComponents(params: {
  template: ApprovedHsmTemplate;
  capturedValues?: Record<number, string>;
  hsmVariables?: Record<string, string> | null;
  contactName?: string | null;
  contactPhone?: string | null;
  mediaUrl?: string | null;
  mediaType?: string | null;
}): any[] {
  const { template } = params;
  const capturedValues = params.capturedValues ?? {};
  const hsmVariables = params.hsmVariables ?? null;
  const contactName = String(params.contactName || "").trim();
  const contactPhone = String(params.contactPhone || "").trim();
  const components: any[] = [];

  // Header component (MEDIA o TEXT con variable {{1}})
  const headerType = String(template.header_tipo || "NONE").toUpperCase();
  if (headerType === "MEDIA" || headerType === "IMAGE" || headerType === "VIDEO" || headerType === "DOCUMENT") {
    const link = String(params.mediaUrl || template.header_conteudo || "").trim();
    if (/^https?:\/\//i.test(link)) {
      const formatHint = headerType !== "MEDIA" ? headerType : template.header_format;
      const mediaKind = inferHeaderMediaType(formatHint, params.mediaType, link);
      components.push({
        type: "header",
        parameters: [{ type: mediaKind, [mediaKind]: { link } }],
      });
    }
  } else if (headerType === "TEXT" && /\{\{\s*1\s*\}\}/.test(String(template.header_conteudo || ""))) {
    const explicitHeader = getExplicitVarOverride(hsmVariables, "header_1");
    const headerVal =
      (explicitHeader ? resolveDynamicTokens(explicitHeader, contactName, contactPhone) : "") ||
      contactName ||
      getTemplateExampleVar(template.variaveis, 1) ||
      "Cliente";
    components.push({
      type: "header",
      parameters: [{ type: "text", text: headerVal }],
    });
  }

  // Body parameters: garantiza exactamente 1..maxIdx parámetros no vacíos para evitar #132000 / #131009
  const indices = extractBodyVarIndices(String(template.corpo || ""));
  if (indices.length > 0) {
    const maxIdx = Math.max(...indices);
    const bodyParams: Array<{ type: "text"; text: string }> = [];
    for (let i = 1; i <= maxIdx; i++) {
      const explicitVal = getExplicitVarOverride(hsmVariables, String(i));
      const rawCaptured = explicitVal || capturedValues[i];
      const isRawPlaceholder =
        !rawCaptured ||
        new RegExp(`^\\{\\{\\s*${i}\\s*\\}\\}$`).test(rawCaptured);

      let value = "";
      if (!isRawPlaceholder && rawCaptured) {
        value = resolveDynamicTokens(rawCaptured, contactName, contactPhone);
      }

      if (!value) {
        if (i === 1) {
          value =
            contactName ||
            resolveDynamicTokens(getTemplateExampleVar(template.variaveis, 1), contactName, contactPhone) ||
            "Cliente";
        } else {
          const example = getTemplateExampleVar(template.variaveis, i);
          value = example
            ? resolveDynamicTokens(example, contactName, contactPhone)
            : "-";
        }
      }

      bodyParams.push({ type: "text", text: value || "-" });
    }
    components.push({ type: "body", parameters: bodyParams });
  }

  // Dynamic URL buttons ({{1}} en la URL del botón)
  const botoes = Array.isArray(template.botoes) ? template.botoes : [];
  botoes.forEach((btn, idx) => {
    const kind = String(btn?.tipo || btn?.type || "").toUpperCase();
    const url = String(btn?.url || btn?.valor || "");
    if (kind === "URL" && /\{\{\s*1\s*\}\}/.test(url)) {
      const rawBtn =
        getExplicitVarOverride(hsmVariables, `button_${idx}`) ||
        String(btn?.example?.[0] || "").trim() ||
        contactPhone ||
        "1";
      const resolvedBtn = resolveDynamicTokens(rawBtn, contactName, contactPhone) || "1";
      components.push({
        type: "button",
        sub_type: "url",
        index: String(idx),
        parameters: [{ type: "text", text: resolvedBtn }],
      });
    }
  });

  return components;
}

/**
 * Renderiza el cuerpo real de la plantilla HSM con los parámetros resueltos,
 * para mostrar en la vista previa y guardar en el historial de Conversaciones.
 */
export function renderCampaignHsmPreview(params: {
  template: ApprovedHsmTemplate;
  capturedValues?: Record<number, string>;
  hsmVariables?: Record<string, string> | null;
  contactName?: string | null;
  contactPhone?: string | null;
}): string {
  const body = String(params.template.corpo || "");
  if (!body) return params.template.nome || "";
  const comps = buildCampaignHsmComponents(params);
  const bodyComp = comps.find((c) => c.type === "body");
  const values: string[] = Array.isArray(bodyComp?.parameters)
    ? bodyComp.parameters.map((p: any) => String(p?.text ?? ""))
    : [];
  return body.replace(/\{\{\s*(\d+)\s*\}\}/g, (_m, numStr) => {
    const idx = Number(numStr) - 1;
    return values[idx] !== undefined && values[idx] !== "" ? values[idx] : _m;
  });
}

/**
 * Detecta si un mensaje de campaña oficial claramente intentaba referenciar una plantilla HSM
 * (slug técnico sin espacios o placeholders numéricos {{1}}), para impedir un fallback silencioso
 * a texto libre (waSendText) que mandaría el nombre técnico o placeholders crudos al cliente.
 */
export function looksLikeUnmatchedHsmIntent(rawMessage: string): boolean {
  const trimmed = String(rawMessage || "").trim();
  if (!trimmed) return false;
  if (/\{\{\s*\d+\s*\}\}/.test(trimmed)) return true;
  if (/^[a-z0-9_]{3,128}(?:\|[\s\S]*)?$/.test(trimmed)) return true;
  return false;
}
