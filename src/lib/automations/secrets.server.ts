// src/lib/automations/secrets.server.ts
// Cifrado AES-256-GCM vía Web Crypto API (100% compatible con Cloudflare Workers).

export const SECRET_NAME_REGEX = /^[A-Z0-9_]{2,64}$/;
const SECRET_PLACEHOLDER_REGEX = /\{\{secret\.([A-Z0-9_]{2,64})\}\}/g;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function resolveRawKey(rawKey?: string): string {
  const key =
    rawKey ||
    (typeof process !== "undefined" ? process.env?.AUTOMATION_SECRETS_KEY : undefined) ||
    (typeof process !== "undefined" ? process.env?.SUPABASE_SERVICE_ROLE_KEY : undefined);
  if (!key || !key.trim()) {
    throw new Error("AUTOMATION_SECRETS_KEY o SUPABASE_SERVICE_ROLE_KEY no está configurada.");
  }
  return key;
}

async function deriveAesKey(rawKey?: string): Promise<CryptoKey> {
  const material = new TextEncoder().encode(resolveRawKey(rawKey));
  const hash = await crypto.subtle.digest("SHA-256", material);
  return crypto.subtle.importKey("raw", hash, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

export async function encryptSecretValue(
  plaintext: string,
  rawKey?: string
): Promise<{ ciphertext: string; iv: string }> {
  const key = await deriveAesKey(rawKey);
  const ivBytes = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(plaintext);
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv: ivBytes }, key, encoded);
  return {
    ciphertext: bytesToBase64(new Uint8Array(encrypted)),
    iv: bytesToBase64(ivBytes),
  };
}

export async function decryptSecretValue(
  ciphertext: string,
  iv: string,
  rawKey?: string
): Promise<string> {
  const key = await deriveAesKey(rawKey);
  const ivBytes = base64ToBytes(iv);
  const cipherBytes = base64ToBytes(ciphertext);
  const decrypted = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: ivBytes as unknown as BufferSource },
    key,
    cipherBytes as unknown as BufferSource
  );
  return new TextDecoder().decode(decrypted);
}

export async function resolveSecretPlaceholders(
  input: string,
  companyId: string
): Promise<string> {
  if (!input || !input.includes("{{secret.")) return input;

  const matches = new Set<string>();
  const rx = new RegExp(SECRET_PLACEHOLDER_REGEX.source, "g");
  let m: RegExpExecArray | null;
  while ((m = rx.exec(input)) !== null) {
    matches.add(m[1]);
  }
  if (matches.size === 0) return input;

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const names = Array.from(matches);
  const { data, error } = await (supabaseAdmin as any)
    .from("automation_secrets")
    .select("name, ciphertext, iv")
    .eq("company_id", companyId)
    .in("name", names);

  if (error) {
    throw new Error(`Error consultando secretos de automatización: ${error.message}`);
  }

  const secretMap = new Map<string, string>();
  for (const row of data || []) {
    secretMap.set(row.name, await decryptSecretValue(row.ciphertext, row.iv));
  }

  for (const name of names) {
    if (!secretMap.has(name)) {
      throw new Error(`SECRET_NOT_FOUND: Secreto "${name}" no encontrado`);
    }
  }

  return input.replace(new RegExp(SECRET_PLACEHOLDER_REGEX.source, "g"), (_, name: string) => {
    return secretMap.get(name) ?? "";
  });
}
