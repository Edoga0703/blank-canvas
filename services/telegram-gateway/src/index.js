/**
 * Capiconversa CRM — Telegram MTProto Gateway Sidecar (v1.3.07)
 * Microservicio autónomo para autenticación QR, gestión de sesiones MTProto
 * y publicación multicanal desacoplado del SSR de Cloudflare Nitro.
 */

import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";

dotenv.config();

const PORT = parseInt(process.env.PORT || "3005", 10);
const GATEWAY_SECRET = (process.env.GATEWAY_SECRET || process.env.TELEGRAM_GATEWAY_SECRET || "").trim();

if (!GATEWAY_SECRET) {
  console.error("FATAL: GATEWAY_SECRET or TELEGRAM_GATEWAY_SECRET must be set");
  process.exit(1);
}
const ACTIVE_GATEWAY_SECRET = GATEWAY_SECRET;
const ENCRYPTION_KEY = crypto.createHash("sha256").update(ACTIVE_GATEWAY_SECRET).digest();

function encryptSession(sessionText) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", ENCRYPTION_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(sessionText, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return JSON.stringify({
    iv: iv.toString("hex"),
    tag: tag.toString("hex"),
    data: encrypted.toString("hex"),
  });
}

function decryptSession(savedRaw) {
  try {
    const parsed = JSON.parse(savedRaw);
    if (parsed.iv && parsed.tag && parsed.data) {
      const decipher = crypto.createDecipheriv("aes-256-gcm", ENCRYPTION_KEY, Buffer.from(parsed.iv, "hex"));
      decipher.setAuthTag(Buffer.from(parsed.tag, "hex"));
      const decrypted = Buffer.concat([decipher.update(Buffer.from(parsed.data, "hex")), decipher.final()]);
      return decrypted.toString("utf8");
    }
  } catch {
    // Arquivo legado em texto puro não-cifrado
  }
  return savedRaw.trim();
}

const TELEGRAM_API_ID = parseInt(process.env.TELEGRAM_API_ID || "0", 10);
const TELEGRAM_API_HASH = (process.env.TELEGRAM_API_HASH || "").trim();
const SESSIONS_DIR = process.env.SESSIONS_DATA_DIR || path.resolve(process.cwd(), ".sessions");

const app = express();
app.use(cors());
app.use(express.json());

// In-memory registry of active QR handshake sessions
// Map<sessionId, { companyId, connectionId, status, qrLink, expiresAt, actorId, username, displayName, client, passwordPromiseResolver, timer }>
const qrSessions = new Map();

// Map<connectionId, { client, stringSession, companyId, actorId, username, displayName, isSimulation }>
const activeClients = new Map();

// Cache de idempotência para publicação multicanal (evita posts duplicados em timeouts de rede)
// Map<requestId, { timestamp, response }>
const publishIdempotencyCache = new Map();

// Ensure sessions directory exists
await fs.mkdir(SESSIONS_DIR, { recursive: true }).catch(() => {});

/**
 * Obtiene el cliente MTProto activo o lo restaura desde el archivo .session en disco,
 * validando el aislamiento por empresa (companyId) para multi-tenancy estricto.
 */
async function getOrRestoreClient(connectionId, companyId = null) {
  if (!connectionId) return null;
  let clientInfo = activeClients.get(connectionId);
  if (clientInfo) {
    if (companyId && clientInfo.companyId && String(clientInfo.companyId) !== String(companyId)) {
      console.warn(`[Gateway] Acesso negado: connectionId=${connectionId} pertence à empresa ${clientInfo.companyId}, não a ${companyId}`);
      return null;
    }
    return clientInfo;
  }

  if (!TELEGRAM_API_ID || !TELEGRAM_API_HASH) {
    return null;
  }

  try {
    const files = await fs.readdir(SESSIONS_DIR);
    const sessionFileName = files.find((f) => {
      if (companyId) return f === `${companyId}_${connectionId}.session`;
      return f.endsWith(`_${connectionId}.session`) || f === `${connectionId}.session`;
    });

    if (sessionFileName) {
      const sessionPath = path.join(SESSIONS_DIR, sessionFileName);
      const rawContent = (await fs.readFile(sessionPath, "utf-8")).trim();
      const savedSessionStr = decryptSession(rawContent);

      if (savedSessionStr) {
        const { TelegramClient } = await import("telegram");
        const { StringSession } = await import("telegram/sessions/index.js");

        const stringSession = new StringSession(savedSessionStr);
        const client = new TelegramClient(stringSession, TELEGRAM_API_ID, TELEGRAM_API_HASH, {
          connectionRetries: 5,
        });

        await client.connect();
        const me = await client.getMe().catch(() => null);
        const fileCompanyId = sessionFileName.includes("_") ? sessionFileName.split("_")[0] : null;

        clientInfo = {
          client,
          stringSession: savedSessionStr,
          companyId: companyId || fileCompanyId,
          actorId: me?.id ? String(me.id) : null,
          username: me?.username || null,
          displayName: me
            ? [me.firstName, me.lastName].filter(Boolean).join(" ") || "Telegram User"
            : "Telegram User",
          isSimulation: false,
        };

        activeClients.set(connectionId, clientInfo);
        console.log(`[Gateway] Sesión MTProto restaurada con éxito desde disco para connectionId=${connectionId} (companyId=${clientInfo.companyId})`);
        return clientInfo;
      }
    }
  } catch (err) {
    console.warn(`[Gateway] No se pudo restaurar sesión en disco para connectionId=${connectionId}:`, err.message);
  }

  return null;
}

// Carga inicial de sesiones guardadas
(async function hydrateSessionsOnBoot() {
  if (!TELEGRAM_API_ID || !TELEGRAM_API_HASH) return;
  try {
    const files = await fs.readdir(SESSIONS_DIR);
    for (const file of files) {
      if (file.endsWith(".session")) {
        const rawName = file.replace(".session", "");
        const parts = rawName.split("_");
        const connId = parts.length > 1 ? parts[1] : parts[0];
        if (connId) {
          await getOrRestoreClient(connId).catch(() => {});
        }
      }
    }
  } catch {
    /* best-effort */
  }
})();

const SAFE_SESSION_SEGMENT_RE = /^[a-zA-Z0-9_-]{1,80}$/;

function isSafeSessionSegment(val) {
  return typeof val === "string" && SAFE_SESSION_SEGMENT_RE.test(val);
}

function isSafeGatewayMediaUrl(raw) {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:") return false;
  if (parsed.username || parsed.password) return false;
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.+$/, "");
  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "::" ||
    host === "::1" ||
    host.startsWith("127.") ||
    host.startsWith("10.") ||
    host.startsWith("0.") ||
    host.startsWith("169.254.") ||
    host.startsWith("192.168.") ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
    /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host) ||
    /^(?:fc|fd|fe[89ab]|::ffff:|64:ff9b:)/i.test(host)
  ) {
    return false;
  }
  return true;
}

// Middleware: Autenticación por cabecera secreta en tiempo constante
function requireGatewayAuth(req, res, next) {
  const authHeader = req.headers.authorization;
  const secretHeader = req.headers["x-gateway-secret"];
  const bearerToken = authHeader?.startsWith("Bearer ") ? authHeader.slice(7).trim() : null;
  const provided = typeof secretHeader === "string" && secretHeader ? secretHeader : bearerToken;

  if (!provided) {
    return res.status(401).json({ error: "Unauthorized: Invalid or missing gateway secret" });
  }
  const a = crypto.createHash("sha256").update(String(provided)).digest();
  const b = crypto.createHash("sha256").update(ACTIVE_GATEWAY_SECRET).digest();
  if (!crypto.timingSafeEqual(a, b)) {
    return res.status(401).json({ error: "Unauthorized: Invalid or missing gateway secret" });
  }
  next();
}

// Health check endpoint (público para balanceadores / monitoreo)
app.get("/health", (req, res) => {
  res.json({
    status: "ok",
    service: "capiversa-telegram-gateway",
    uptimeSeconds: Math.floor(process.uptime()),
    activeHandshakes: qrSessions.size,
    connectedClients: activeClients.size,
    hasApiCredentials: Boolean(TELEGRAM_API_ID && TELEGRAM_API_HASH),
    timestamp: new Date().toISOString(),
  });
});

/**
 * POST /api/gateway/start-qr
 * Inicia el proceso de autenticación por QR Code MTProto
 */
app.post("/api/gateway/start-qr", requireGatewayAuth, async (req, res) => {
  const { companyId, connectionId } = req.body;
  if (!companyId || !connectionId) {
    return res.status(400).json({ error: "companyId and connectionId are required" });
  }
  if (!isSafeSessionSegment(String(companyId)) || !isSafeSessionSegment(String(connectionId))) {
    return res.status(400).json({ error: "Invalid companyId or connectionId format" });
  }

  const sessionId = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + 60 * 1000).toISOString();

  // Si no hay credenciales de Telegram API_ID/API_HASH configuradas en este entorno,
  // el gateway responde en modo simulación de desarrollo seguro
  if (!TELEGRAM_API_ID || !TELEGRAM_API_HASH) {
    if (process.env.NODE_ENV === "production") {
      return res.status(503).json({
        error: "Credenciais de API do Telegram (TELEGRAM_API_ID / TELEGRAM_API_HASH) não configuradas no gateway em produção.",
      });
    }
    console.log(`[Gateway] Simulação QR iniciada para company=${companyId}, conn=${connectionId}, session=${sessionId}`);
    
    // Token simulado con formato oficial tg://login?token=...
    const mockToken = Buffer.from(`${sessionId}:${Date.now()}`).toString("base64url");
    const mockQrLink = `tg://login?token=${mockToken}`;

    const sessionState = {
      sessionId,
      companyId,
      connectionId,
      status: "waiting_qr",
      qrLink: mockQrLink,
      expiresAt,
      isSimulation: true,
      timer: setTimeout(() => {
        const s = qrSessions.get(sessionId);
        if (s && s.status === "waiting_qr") {
          s.status = "expired";
        }
      }, 60 * 1000),
    };

    qrSessions.set(sessionId, sessionState);

    return res.json({
      sessionId,
      connectionId,
      qrLink: mockQrLink,
      expiresAt,
      isSimulation: true,
    });
  }

  try {
    // Importación dinámica de gramjs/telegram
    const { TelegramClient } = await import("telegram");
    const { StringSession } = await import("telegram/sessions/index.js");

    const stringSession = new StringSession("");
    const client = new TelegramClient(stringSession, TELEGRAM_API_ID, TELEGRAM_API_HASH, {
      connectionRetries: 5,
    });

    await client.connect();

    let passwordResolver = null;
    const sessionState = {
      sessionId,
      companyId,
      connectionId,
      status: "waiting_qr",
      qrLink: "",
      expiresAt,
      client,
      isSimulation: false,
      passwordPromiseResolver: (pw) => {
        if (passwordResolver) passwordResolver(pw);
      },
    };

    qrSessions.set(sessionId, sessionState);

    // Iniciar flujo QR asíncrono en segundo plano
    client.signInUserWithQrCode(
      { apiId: TELEGRAM_API_ID, apiHash: TELEGRAM_API_HASH },
      {
        onError: (err) => {
          console.error("[Gateway QR Error]", err);
          sessionState.status = "failed";
          sessionState.error = err.message;
        },
        qrCode: async (code) => {
          // El token se entrega en base64url por Telegram
          const token = Buffer.from(code.token).toString("base64url");
          sessionState.qrLink = `tg://login?token=${token}`;
          sessionState.expiresAt = new Date(code.expires * 1000).toISOString();
        },
        password: () => {
          sessionState.status = "waiting_password";
          return new Promise((resolve) => {
            passwordResolver = resolve;
          });
        },
      }
    ).then(async (user) => {
      console.log(`[Gateway] Usuario Telegram autenticado: ${user.firstName} (@${user.username}) [${user.id}]`);
      sessionState.status = "authorized";
      sessionState.actorId = String(user.id);
      sessionState.username = user.username || null;
      sessionState.displayName = [user.firstName, user.lastName].filter(Boolean).join(" ") || "Telegram User";

      // Guardar sesión persistente
      const savedSessionStr = client.session.save();
      activeClients.set(connectionId, {
        client,
        stringSession: savedSessionStr,
        companyId,
        actorId: sessionState.actorId,
        username: sessionState.username,
        displayName: sessionState.displayName,
      });

      const sessionFile = path.join(SESSIONS_DIR, `${companyId}_${connectionId}.session`);
      await fs.writeFile(sessionFile, encryptSession(savedSessionStr), "utf-8").catch((err) => {
        console.error("[Gateway] Error guardando sesión cifrada en disco:", err);
      });
    }).catch((err) => {
      console.error("[Gateway] Error en signInUserWithQrCode:", err);
      sessionState.status = "failed";
      sessionState.error = err.message;
    });

    // Esperar hasta 2 segundos para obtener el primer enlace QR antes de responder
    for (let i = 0; i < 20; i++) {
      if (sessionState.qrLink) break;
      await new Promise((r) => setTimeout(r, 100));
    }

    return res.json({
      sessionId,
      connectionId,
      qrLink: sessionState.qrLink || `tg://login?token=init_${sessionId}`,
      expiresAt: sessionState.expiresAt,
      isSimulation: false,
    });
  } catch (err) {
    console.error("[Gateway] Error iniciando sesión QR:", err);
    return res.status(500).json({ error: err.message || "Error starting QR session" });
  }
});

/**
 * GET /api/gateway/qr-status/:sessionId
 * Consulta el estado actual de la sesión QR
 */
app.get("/api/gateway/qr-status/:sessionId", requireGatewayAuth, (req, res) => {
  const { sessionId } = req.params;
  const session = qrSessions.get(sessionId);

  if (!session) {
    return res.status(404).json({ error: "Session not found or expired" });
  }

  // En modo simulación exclusivo para desarrollo, si pasaron más de 8 segundos, auto-autorizamos
  if (session.isSimulation && session.status === "waiting_qr" && process.env.NODE_ENV !== "production") {
    const elapsed = Date.now() - new Date(session.expiresAt).getTime() + 60 * 1000;
    if (elapsed > 12000) {
      session.status = "authorized";
      session.actorId = "123456789";
      session.username = "empresa_demo";
      session.displayName = "Canal Oficial Capiconversa";

      activeClients.set(session.connectionId, {
        companyId: session.companyId,
        actorId: session.actorId,
        username: session.username,
        displayName: session.displayName,
        isSimulation: true,
      });
    }
  }

  res.json({
    sessionId: session.sessionId,
    status: session.status,
    qrLink: session.qrLink,
    expiresAt: session.expiresAt,
    actorId: session.actorId || null,
    username: session.username || null,
    displayName: session.displayName || null,
    error: session.error || null,
  });
});

/**
 * POST /api/gateway/complete-password
 * Envía la contraseña de 2FA (Verificación en dos pasos)
 */
app.post("/api/gateway/complete-password", requireGatewayAuth, async (req, res) => {
  const { sessionId, passwordOneTime } = req.body;
  if (!sessionId || !passwordOneTime) {
    return res.status(400).json({ error: "sessionId and passwordOneTime are required" });
  }

  const session = qrSessions.get(sessionId);
  if (!session) {
    return res.status(404).json({ error: "Session not found" });
  }

  if (session.isSimulation) {
    session.status = "authorized";
    session.actorId = "123456789";
    session.username = "empresa_demo";
    session.displayName = "Canal Oficial Capiversa";

    return res.json({
      success: true,
      status: "authorized",
      actorId: session.actorId,
      username: session.username,
      displayName: session.displayName,
    });
  }

  if (session.passwordPromiseResolver) {
    session.passwordPromiseResolver(passwordOneTime);
    return res.json({ success: true, status: "authenticating" });
  }

  res.status(400).json({ error: "Session is not awaiting 2FA password" });
});

/**
 * GET /api/gateway/channels/:connectionId
 * Obtiene los canales donde el usuario conectado es administrador con permisos para publicar
 */
app.get("/api/gateway/channels/:connectionId", requireGatewayAuth, async (req, res) => {
  const { connectionId } = req.params;
  const clientInfo = await getOrRestoreClient(connectionId);

  // Fallback simulado si no hay cliente MTProto real cargado (bloqueado en producción)
  if (!clientInfo || clientInfo.isSimulation) {
    if (process.env.NODE_ENV === "production") {
      return res.status(404).json({ error: "Sessão MTProto não conectada no gateway." });
    }
    return res.json({
      channels: [
        {
          telegramChannelId: "-1002154879632",
          title: "Canal de Ofertas & Lançamentos",
          username: "canal_ofertas_vip",
          visibility: "public",
          discussionChatId: "-1002987654321",
          memberCount: 1420,
          canPost: true,
          canEdit: true,
          canDelete: true,
          canManageDiscussion: true,
        },
        {
          telegramChannelId: "-1002874125896",
          title: "Capiconversa Comunidade VIP",
          username: null,
          visibility: "private",
          discussionChatId: null,
          memberCount: 350,
          canPost: true,
          canEdit: true,
          canDelete: false,
          canManageDiscussion: false,
        },
      ],
    });
  }

  try {
    const { Api } = await import("telegram");
    const client = clientInfo.client;

    // Obtener diálogos de canales
    const dialogs = await client.getDialogs({ limit: 100 });
    const channels = [];

    for (const d of dialogs) {
      if (d.isChannel) {
        const entity = d.entity;
        // Verificar si es canal de difusión (broadcast) y si es admin con postMessages
        const isBroadcast = entity.broadcast === true;
        const isAdmin = Boolean(entity.adminRights || entity.creator);
        const canPost = Boolean(entity.creator || entity.adminRights?.postMessages);

        if (isBroadcast && isAdmin && canPost) {
          const rawIdStr = String(entity.id);
          const channelIdFormatted = rawIdStr.startsWith("-100") ? rawIdStr : `-100${rawIdStr}`;
          channels.push({
            telegramChannelId: channelIdFormatted,
            title: entity.title || "Canal sem título",
            username: entity.username || null,
            visibility: entity.username ? "public" : "private",
            discussionChatId: entity.linkedChatId ? String(entity.linkedChatId) : null,
            memberCount: entity.participantsCount || 0,
            canPost: true,
            canEdit: Boolean(entity.creator || entity.adminRights?.editMessages),
            canDelete: Boolean(entity.creator || entity.adminRights?.deleteMessages),
            canManageDiscussion: Boolean(entity.creator || entity.adminRights?.manageTopics),
          });
        }
      }
    }

    res.json({ channels });
  } catch (err) {
    console.error("[Gateway] Error listando canales:", err);
    res.status(500).json({ error: err.message || "Failed to list channels" });
  }
});

/**
 * POST /api/gateway/publish
 * Publica una nueva publicación (texto, imagen, video o álbum) en un canal de Telegram
 */
app.post("/api/gateway/publish", requireGatewayAuth, async (req, res) => {
  const { connectionId, channelId, text, mediaUrls, mediaType, requestId, companyId } = req.body;
  if (!connectionId || !channelId) {
    return res.status(400).json({ error: "connectionId and channelId are required" });
  }

  // Idempotência: responder resultado em cache para retry após timeout de rede
  if (requestId && publishIdempotencyCache.has(requestId)) {
    const cached = publishIdempotencyCache.get(requestId);
    console.log(`[Gateway] Cache de idempotência atingido para requestId=${requestId}`);
    return res.json(cached.response);
  }

  const clientInfo = await getOrRestoreClient(connectionId, companyId);
  const cleanChannelId = String(channelId);
  const numericChannelSuffix = cleanChannelId.replace(/^-100/, "");

  // Modo simulação o fallback para desarrollo / staging (bloqueado en producción)
  if (!clientInfo || clientInfo.isSimulation) {
    if (process.env.NODE_ENV === "production") {
      return res.status(400).json({ error: "Sessão MTProto não conectada no gateway para publicação em canais." });
    }
    const mockMsgId = String(10000 + Math.floor(Math.random() * 90000));
    const urls = Array.isArray(mediaUrls) ? mediaUrls : mediaUrls ? [mediaUrls] : [];
    const isAlbum = mediaType === "carousel" || urls.length > 1;
    const mockIds = isAlbum ? urls.map((_, i) => String(Number(mockMsgId) + i)) : [mockMsgId];

    const mockUrl = `https://t.me/c/${numericChannelSuffix}/${mockMsgId}`;
    console.log(`[Gateway Publish Sim] Publicado post ${mockMsgId} en canal ${channelId} (${urls.length} medios, tipo: ${mediaType})`);

    const simResponse = {
      success: true,
      messageId: mockMsgId,
      messageIds: mockIds,
      channelUrl: mockUrl,
      isSimulation: true,
    };
    if (requestId) {
      publishIdempotencyCache.set(requestId, { timestamp: Date.now(), response: simResponse });
    }
    return res.json(simResponse);
  }

  try {
    const client = clientInfo.client;
    const urls = Array.isArray(mediaUrls) ? mediaUrls : mediaUrls ? [mediaUrls] : [];
    for (const u of urls) {
      if (!isSafeGatewayMediaUrl(u)) {
        return res.status(400).json({ error: "Invalid or unsafe media URL blocked by security policy" });
      }
    }
    let primaryMessageId = "";
    let allMessageIds = [];

    // Álbum / Grupo de medios (2 a 10 fotos o videos)
    if (mediaType === "carousel" || urls.length > 1) {
      const sent = await client.sendFile(cleanChannelId, {
        file: urls,
        caption: text || "",
      });

      const sentArr = Array.isArray(sent) ? sent : [sent];
      allMessageIds = sentArr.map((m) => String(m.id));
      primaryMessageId = allMessageIds[0] || String(Date.now());
    } else if (urls.length === 1 && (mediaType === "image" || mediaType === "video")) {
      // Foto o video individual con pie de foto
      const sent = await client.sendFile(cleanChannelId, {
        file: urls[0],
        caption: text || "",
        video: mediaType === "video",
      });
      primaryMessageId = String(sent.id);
      allMessageIds = [primaryMessageId];
    } else {
      // Mensaje de solo texto en canal
      const sent = await client.sendMessage(cleanChannelId, {
        message: text || "",
      });
      primaryMessageId = String(sent.id);
      allMessageIds = [primaryMessageId];
    }

    const channelUrl = `https://t.me/c/${numericChannelSuffix}/${primaryMessageId}`;
    const pubResponse = {
      success: true,
      messageId: primaryMessageId,
      messageIds: allMessageIds,
      channelUrl,
      isSimulation: false,
    };

    if (requestId) {
      publishIdempotencyCache.set(requestId, {
        timestamp: Date.now(),
        response: pubResponse,
      });
      if (publishIdempotencyCache.size > 200) {
        const cutoff = Date.now() - 600000;
        for (const [k, v] of publishIdempotencyCache.entries()) {
          if (v.timestamp < cutoff) publishIdempotencyCache.delete(k);
        }
      }
    }

    res.json(pubResponse);
  } catch (err) {
    console.error(`[Gateway Publish Error] Error publicando en canal ${channelId}:`, err);
    res.status(500).json({ error: err.message || "Failed to publish post on Telegram channel" });
  }
});

/**
 * POST /api/gateway/backfill
 * Importa publicaciones históricas paginadas de un canal
 */
app.post("/api/gateway/backfill", requireGatewayAuth, async (req, res) => {
  const { connectionId, channelId, limit = 50, beforeMessageId, companyId } = req.body;
  if (!connectionId || !channelId) {
    return res.status(400).json({ error: "connectionId and channelId are required" });
  }

  const clientInfo = await getOrRestoreClient(connectionId, companyId);
  const cleanChannelId = String(channelId);
  const numericChannelSuffix = cleanChannelId.replace(/^-100/, "");

  if (!clientInfo || clientInfo.isSimulation) {
    if (process.env.NODE_ENV === "production") {
      return res.status(400).json({ error: "Sessão MTProto não conectada no gateway para sincronização." });
    }
    // Generación de mensajes simulados para testeo de backfill
    const now = Date.now();
    const count = Math.min(Number(limit) || 20, 50);
    const mockPosts = Array.from({ length: count }).map((_, i) => {
      const id = String(1000 + i);
      const postDate = new Date(now - i * 3600 * 24 * 1000).toISOString();
      const isMedia = i % 3 !== 0;
      return {
        id,
        text: `Publicação histórica de exemplo #${id} do canal oficial da empresa.`,
        date: postDate,
        mediaType: isMedia ? (i % 2 === 0 ? "photo" : "video") : "text",
        views: 250 + i * 45,
        forwards: 12 + i * 2,
        replies: 5 + i,
        permalink: `https://t.me/c/${numericChannelSuffix}/${id}`,
      };
    });

    return res.json({
      posts: mockPosts,
      hasMore: false,
      isSimulation: true,
    });
  }

  try {
    const client = clientInfo.client;
    const messages = await client.getMessages(cleanChannelId, {
      limit: Math.min(Number(limit) || 50, 100),
      offsetId: beforeMessageId ? Number(beforeMessageId) : undefined,
    });

    const posts = messages.map((m) => {
      let mType = "text";
      if (m.media) {
        if (m.media.photo) mType = "photo";
        else if (m.media.document) {
          const mime = m.media.document.mimeType || "";
          mType = mime.startsWith("video/") ? "video" : "other";
        }
      }

      return {
        id: String(m.id),
        text: m.message || "",
        date: new Date(m.date * 1000).toISOString(),
        mediaType: mType,
        views: m.views || 0,
        forwards: m.forwards || 0,
        replies: m.replies?.replies || 0,
        permalink: `https://t.me/c/${numericChannelSuffix}/${m.id}`,
      };
    });

    const oldestId = posts.length > 0 ? posts[posts.length - 1].id : null;

    res.json({
      posts,
      hasMore: posts.length >= (Number(limit) || 50),
      nextCursor: oldestId,
      isSimulation: false,
    });
  } catch (err) {
    console.error(`[Gateway Backfill Error] Error obteniendo historial de canal ${channelId}:`, err);
    res.status(500).json({ error: err.message || "Failed to backfill channel messages" });
  }
});

/**
 * POST /api/gateway/logout/:connectionId
 * Cierra la sesión MTProto y limpia archivos de sesión
 */
app.post("/api/gateway/logout/:connectionId", requireGatewayAuth, async (req, res) => {
  const { connectionId } = req.params;
  const companyId = req.body?.companyId ? String(req.body.companyId) : null;
  if (!isSafeSessionSegment(connectionId) || (companyId && !isSafeSessionSegment(companyId))) {
    return res.status(400).json({ error: "Invalid connectionId or companyId format" });
  }
  const clientInfo = activeClients.get(connectionId);
  if (clientInfo && companyId && clientInfo.companyId && String(clientInfo.companyId) !== companyId) {
    return res.status(403).json({ error: "Forbidden: connection belongs to another company" });
  }

  if (clientInfo?.client) {
    try {
      await clientInfo.client.disconnect();
    } catch {
      /* best-effort */
    }
  }

  activeClients.delete(connectionId);

  // Borrar unicamente el archivo de sesión exacto en disco
  try {
    const files = await fs.readdir(SESSIONS_DIR);
    for (const f of files) {
      const matchesExact = companyId
        ? f === `${companyId}_${connectionId}.session`
        : f === `${connectionId}.session` || f.endsWith(`_${connectionId}.session`);
      if (matchesExact) {
        await fs.unlink(path.join(SESSIONS_DIR, f)).catch(() => {});
      }
    }
  } catch {
    /* best-effort */
  }

  res.json({ success: true, message: "Disconnected successfully" });
});

/**
 * POST /api/gateway/comments
 * Obtiene los comentarios de un hilo de discusión vinculado a una publicación de canal
 */
app.post("/api/gateway/comments", requireGatewayAuth, async (req, res) => {
  const { connectionId, channelId, messageId, limit = 50, offsetId, companyId } = req.body;
  if (!connectionId || !channelId || !messageId) {
    return res.status(400).json({ error: "connectionId, channelId and messageId are required" });
  }

  const clientInfo = await getOrRestoreClient(connectionId, companyId);
  const cleanChannelId = String(channelId);

  // Modo simulação (bloqueado en producción)
  if (!clientInfo || clientInfo.isSimulation) {
    if (process.env.NODE_ENV === "production") {
      return res.status(400).json({ error: "Sessão MTProto não conectada no gateway para comentários." });
    }
    const mockComments = [
      {
        id: "2001",
        text: "Qual o valor desse produto com frete para São Paulo?",
        date: new Date(Date.now() - 3600 * 1000 * 2).toISOString(),
        authorId: "987654321",
        authorName: "Carlos Silva",
        authorUsername: "carlossilva_sp",
        replyToMsgId: null,
      },
      {
        id: "2002",
        text: "Ainda tem disponível a pronta entrega? Gostaria de fechar agora.",
        date: new Date(Date.now() - 3600 * 1000).toISOString(),
        authorId: "987654322",
        authorName: "Mariana Costa",
        authorUsername: "mari_costa",
        replyToMsgId: null,
      },
      {
        id: "2003",
        text: "Excelente! Acabei de recomendar para o meu sócio.",
        date: new Date(Date.now() - 1800 * 1000).toISOString(),
        authorId: "987654323",
        authorName: "Roberto Lima",
        authorUsername: null,
        replyToMsgId: null,
      },
    ];

    return res.json({
      comments: mockComments,
      totalCount: mockComments.length,
      hasMore: false,
      isSimulation: true,
    });
  }

  try {
    const client = clientInfo.client;
    const msgIdNum = Number(messageId);

    // No Telegram oficial (Bot API e MTProto), os comentários de canal residem no supergrupo de discussão vinculado.
    // Usamos GetDiscussionMessage para obter o peerId exato do supergrupo e a mensagem raiz do tópico.
    let messages = [];
    try {
      const { Api } = await import("telegram");
      const discussion = await client.invoke(
        new Api.messages.GetDiscussionMessage({
          peer: cleanChannelId,
          msgId: msgIdNum,
        })
      );
      if (discussion?.messages?.length) {
        const rootDiscMsg = discussion.messages[0];
        const targetChat = discussion.chats?.find(
          (c) => String(c.id) === String(rootDiscMsg.peerId?.channelId || rootDiscMsg.peerId?.chatId)
        );
        const peer = targetChat || cleanChannelId;
        messages = await client.getMessages(peer, {
          replyTo: rootDiscMsg.id,
          limit: Math.min(Number(limit) || 50, 100),
          offsetId: offsetId ? Number(offsetId) : undefined,
        });
      }
    } catch (discErr) {
      // Fallback para grupos padrão sem canal vinculado
      try {
        messages = await client.getMessages(cleanChannelId, {
          replyTo: msgIdNum,
          limit: Math.min(Number(limit) || 50, 100),
          offsetId: offsetId ? Number(offsetId) : undefined,
        });
      } catch (innerErr) {
        console.warn("[Gateway] Canal sem grupo de discussão vinculado ou inacessível:", innerErr?.message || innerErr);
        messages = [];
      }
    }

    const comments = (messages || []).map((m) => {
      let authorName = "Usuário";
      let authorUsername = null;
      let authorId = "";

      if (m.sender) {
        authorName = [m.sender.firstName, m.sender.lastName].filter(Boolean).join(" ") || m.sender.title || "Usuário";
        authorUsername = m.sender.username || null;
        authorId = String(m.sender.id || "");
      } else if (m.fromId) {
        authorId = String(m.fromId.userId || m.fromId.channelId || "");
      }

      return {
        id: String(m.id),
        text: m.message || "",
        date: new Date(m.date * 1000).toISOString(),
        authorId,
        authorName,
        authorUsername,
        replyToMsgId: m.replyTo?.replyToMsgId ? String(m.replyTo.replyToMsgId) : null,
      };
    });

    res.json({
      comments,
      totalCount: comments.length,
      hasMore: comments.length >= (Number(limit) || 50),
      isSimulation: false,
    });
  } catch (err) {
    console.error(`[Gateway Comments Error] Error obteniendo comentarios del post ${messageId}:`, err);
    res.status(500).json({ error: err.message || "Failed to fetch post comments" });
  }
});

/**
 * POST /api/gateway/reply-comment
 * Responde a un comentario en el hilo de discusión del canal
 */
app.post("/api/gateway/reply-comment", requireGatewayAuth, async (req, res) => {
  const { connectionId, channelId, messageId, commentId, text, companyId } = req.body;
  if (!connectionId || !channelId || !messageId || !text?.trim()) {
    return res.status(400).json({ error: "connectionId, channelId, messageId and text are required" });
  }

  const clientInfo = await getOrRestoreClient(connectionId, companyId);
  const cleanChannelId = String(channelId);

  // Modo simulación (bloqueado en producción)
  if (!clientInfo || clientInfo.isSimulation) {
    if (process.env.NODE_ENV === "production") {
      return res.status(400).json({ error: "Sessão MTProto não conectada no gateway para responder comentário." });
    }
    const mockId = String(3000 + Math.floor(Math.random() * 9000));
    console.log(`[Gateway Reply Sim] Respondiendo comentario ${commentId || messageId} en canal ${channelId}: "${text}"`);
    return res.json({
      success: true,
      commentId: mockId,
      date: new Date().toISOString(),
      isSimulation: true,
    });
  }

  try {
    const client = clientInfo.client;
    const msgIdNum = Number(messageId);
    const commentIdNum = commentId ? Number(commentId) : undefined;

    // GramJS permite enviar con commentTo para dirigir el mensaje al hilo del post en el grupo de discusión
    try {
      const sent = await client.sendMessage(cleanChannelId, {
        message: text.trim(),
        commentTo: msgIdNum,
        replyTo: commentIdNum,
      });

      return res.json({
        success: true,
        commentId: String(sent.id),
        date: new Date().toISOString(),
        isSimulation: false,
      });
    } catch (sendErr) {
      const { Api } = await import("telegram");
      const discussion = await client.invoke(
        new Api.messages.GetDiscussionMessage({
          peer: cleanChannelId,
          msgId: msgIdNum,
        })
      );
      if (discussion?.messages?.length) {
        const rootDiscMsg = discussion.messages[0];
        const peer = discussion.chats?.find((c) => String(c.id) === String(rootDiscMsg.peerId?.channelId || rootDiscMsg.peerId?.chatId)) || cleanChannelId;
        const sent = await client.sendMessage(peer, {
          message: text.trim(),
          replyTo: commentIdNum || rootDiscMsg.id,
        });

        return res.json({
          success: true,
          commentId: String(sent.id),
          date: new Date().toISOString(),
          isSimulation: false,
        });
      }
      throw sendErr;
    }
  } catch (err) {
    console.error(`[Gateway Reply Error] Error respondiendo comentario ${commentId || messageId}:`, err);
    res.status(500).json({ error: err.message || "Failed to send comment reply" });
  }
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`======================================================`);
  console.log(` Capiconversa Telegram MTProto Gateway Sidecar v1.3.07  `);
  console.log(` Running on http://0.0.0.0:${PORT}                   `);
  console.log(` Auth Secret: ${GATEWAY_SECRET ? "Configured (Protected)" : "Default"}`);
  console.log(` API ID: ${TELEGRAM_API_ID ? "Configured" : "None (Simulation Mode)"}`);
  console.log(`======================================================`);
});
