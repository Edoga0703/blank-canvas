# Capiconversa CRM (`capiversa-crm v1.3.09`) — Master Project Index

> **Start here before searching files.** Compact single-read map of the repo (`Edoga0703/blank-canvas`).
> For dependency queries across all 1,090 files, check `graphify-out/GRAPH_REPORT.md` & `graphify-out/graph.json`.
> Hard rules & anti-regression guards: `docs/PROHIBICIONES_AGENTES.md` and `AGENTS.md`.

## 1. Stack & Runtime
- **Frontend / SSR:** TanStack Start (React 19) + Vite 7 + Nitro (Cloudflare Workers / Lovable `capiconversa.com`).
- **Database / Auth / Realtime:** Self-hosted Supabase Postgres 15 (`supabase.cuentastupana.com` on VPS `167.233.33.158`, behind Nginx).
- **Media Storage:** Cloudflare R2 S3 API (`src/lib/storage/r2.server.ts`) + cold Google Drive vault (`google-drive-vault.server.ts`).
- **Sidecar:** Telegram MTProto (`services/telegram-gateway/src/index.js`).
- **Validation Commands:**
  - `npx.cmd tsc --noEmit` (typecheck)
  - `npx.cmd vitest run` (39 test files / 184 tests)
  - `npm.cmd run build` (client + SSR + Nitro bundle)
  - `node scripts/verify-release.mjs` (9 mandatory pre-deploy checks)

---

## 2. Frontend Routes (`src/routes/`)

### Authenticated CRM (`src/routes/app/`)
| Route | Purpose | Key Components / Libs |
|---|---|---|
| `conversas.tsx` | Omnichannel Inbox (WA, IG, FB, TG) | `src/components/conversas/*` (`chat-composer.tsx`, `chat-bubbles.tsx`, `chat-thread-body.tsx`, `chat-details-sidebar.tsx`, `hsm-send-dialog.tsx`), `company-realtime-hub.ts` |
| `dashboard.tsx` | Executive KPIs, funnel & team stats | `src/components/dashboard-v2/*`, `dashboard.functions.ts`, `dashboard-ops.functions.ts`, `dashboard-team.functions.ts` |
| `crm.tsx` | Kanban pipeline, deals & stage rules | `src/components/crm/*`, `crm-kanban.functions.ts`, `crm-engine.server.ts`, `kanban-engine.server.ts` |
| `contatos.tsx` | Contacts directory, filters & import | `contacts-filter.ts`, `crm-contacts-import.functions.ts`, `contact-card.functions.ts` |
| `campanhas.tsx` | Mass WA HSM campaigns & opt-outs | `campaigns.functions.ts`, `campaign-hsm.ts`, `optout.server.ts` |
| `templates.tsx` | Meta HSM templates CRUD & WABA sync | `hsm-templates.functions.ts`, `hsm-sync.server.ts` |
| `respostas-rapidas.tsx` | Quick replies (`/atalho`) + variables | `quick-replies.functions.ts`, `templates.functions.ts` |
| `automacoes*.tsx` | Visual Flow Builder (XYFlow) | `src/lib/automations/*` (`registry.server.ts`, `queue.server.ts`, `node-catalog.ts`, `test-runner.server.ts`, `ai-generator.server.ts`) |
| `agente.tsx` / `agente-avancado.tsx` | AI Agents, RAG KB, Sandbox & Copilot | `ai-engine.server.ts`, `ai-pool.server.ts`, `knowledge-rag.server.ts`, `agent-chat-trainer.server.ts` |
| `conteudo.tsx` / `publicacoes.tsx` | IG/FB posts, comments inbox & calendar | `meta-content.functions.ts`, `meta-content-sync.server.ts`, `meta-publish.server.ts`, `omnichannel-publish.server.ts` |
| `conexao.tsx` / `integracoes.tsx` | Channels (Meta WA/IG/FB, D-API, TG), Meta CAPI, MCP tokens | `meta-whatsapp.functions.ts`, `meta-oauth.functions.ts`, `meta-capi.functions.ts`, `integrations.functions.ts`, `telegram.functions.ts` |
| `catalogo.tsx` / `agendamentos.tsx` | Products/services & appointments | `produtos.functions.ts`, `servicos.functions.ts`, `agendamentos.functions.ts`, `google.server.ts` |
| `comercial.tsx` / `relatorios.tsx` | Sales reports, CSAT & attendance | `comercial.functions.ts`, `comercial-stats.functions.ts`, `atendimento-relatorios.functions.ts`, `csat-reports.functions.ts` |
| `usuarios.tsx` / `configuracoes.tsx` | Team, roles/RBAC, sectors, business hours | `team.functions.ts`, `permissions.server.ts`, `sectors.functions.ts`, `departments.functions.ts`, `business-hours.ts` |
| `meu-plano.tsx` / `checkout.tsx` / `plugins.tsx` | Plans, billing, add-ons & plugin store | `plan.functions.ts`, `billing.functions.ts`, `plugin-store.functions.ts`, `feature-flags.functions.ts` |

### Master Admin & Public (`src/routes/`)
- **Master Panel (`src/routes/master/*`):** Multi-tenant admin (`empresas`, `planos`, `billing`, `assinaturas`, `feature-flags`, `diagnostico`, `sistema`, `crm-admin`, `suporte`). Backed by `master-admin.functions.ts`, `master-overview.server.ts`, `plan-admin.server.ts`.
- **Public / Legal / Forms:** `index.tsx` (landing + SEO comparatives), `entrar.tsx`, `f.$slug.tsx` (lead forms), `csat.$token.tsx`, `privacidade.tsx`, `termos.tsx`, `reembolso.tsx`, `mcp.ts` (MCP JSON-RPC endpoint).

---

## 3. APIs, Webhooks & Cron Hooks (`src/routes/api/`)

### Webhooks & OAuth (`src/routes/api/public/`)
- **WhatsApp / Meta:** `meta-whatsapp-webhook.ts` (inbound WA Cloud API + HSM status/category/auto-import), `meta-webhook.ts` (IG/Messenger + comments), `meta-leads-webhook.ts` (Lead Ads), `dapi-webhook.ts` (D-API), `telegram-webhook.ts`.
- **OAuth & Compliance:** `meta-oauth.callback.ts`, `meta-callback.ts`, `meta-deauthorize.ts`, `meta-data-deletion.ts`, `google-callback.ts`, `google-marketing-callback.ts`.
- **Media Proxy (Multi-tenant HMAC v2 / Session Cookie / JWT):** `chat-media.ts`, `catalog-media.ts`, `lead-photo.ts`, `src/routes/api/auth/media-session.ts`.
- **Public Lead Capture & Health:** `lead-capture.ts`, `form-submit.ts`, `track-click.ts`, `meta-health.ts`, `ai-health.ts`.

### AI Gateway / MCP & Public REST v1
- **MCP Endpoint:** `src/routes/mcp.ts` -> `src/lib/ai-gateway/mcp-protocol.server.ts`.
- **REST v1 + OpenAPI 3.1:** `src/routes/api/public/v1/tools.ts`, `tools.$name.ts`, `openapi[.]json.ts`, `$.ts`.
- **Auth, Scopes & Registry:** `src/lib/ai-gateway/auth.server.ts` (`azp_` tokens), `scopes.ts` (`readonly`, `trainer`, `lead_capture`, `full`), `registry.server.ts`, `prompts.server.ts`.
- **Tool Modules (`src/lib/ai-gateway/tools/`):**
  - `chats.server.ts`: `list_conversations`, `get_conversation_messages`, `send_chat_message`, `send_whatsapp_template`, `send_interactive_message`, `create_whatsapp_template`, `sync_whatsapp_templates`, `toggle_conversation_ai`, `add_internal_note`, `search_messages`, `list_quick_replies_and_templates`, `upsert_quick_reply`.
  - `crm.server.ts`, `automations.server.ts`, `agents.server.ts`, `catalog.server.ts`, `knowledge.server.ts`, `social.server.ts`, `analytics.server.ts`, `agenda.server.ts`, `finance.server.ts`.

### Cron / Background Hooks (`src/routes/api/public/hooks/`, guarded by `cron-auth.server.ts`)
- `process-campaigns.ts` (HSM mass dispatch), `process-automation-jobs.ts` (flow queue), `process-ai-debounce.ts`, `process-retry-queue.ts`, `process-kanban-reguas.ts`, `process-meta-leads.ts`, `process-inbound-fallbacks.ts`, `process-agendamentos.ts`, `process-scheduled-posts.ts`, `process-content-posts.ts`, `meta-sync.ts`, `meta-stories.ts`, `cleanup-telemetry.ts`, `maintenance-cleanup.ts`, `billing-renew.ts`, `whatsapp-watchdog.ts`.

---

## 4. Core Backend Engines (`src/lib/`)

- **Messaging Dispatch (Single Entrypoint):**
  - `wa-dispatch.server.ts`: Unified sender (`waSendText`, `waSendMedia`, `waSendAudio`, `waSendLocation`, `waSendTemplate`). Routes direct Meta Graph API (`oficial_meta` or `dapi_official` with `EAA...` token via `isDirectMetaWaToken`) vs D-API.
  - `meta-whatsapp.server.ts`: Graph API v25.0 client (`metaWaSendText`, `metaWaSendMedia`, `metaWaSendTemplate`, `metaWaSendInteractive` [<=3 buttons / 4-10 list / CTA URL], `metaWaCreateTemplate`, `metaWaEditTemplate`, `metaWaListTemplates`, `metaWaDeleteTemplate`, `metaWaDownloadMedia`).
  - `meta-response-window.server.ts`: Enforces **24h strict per `instance_id`** on WhatsApp Official and **24h / 7-day `HUMAN_AGENT`** on Messenger/Instagram.
  - `hsm-sync.server.ts`: Maps Meta HSM status/components, upserts into `message_hsm_template`, auto-imports Facebook-created templates on webhook.
  - `meta-capi.server.ts`: Meta Conversions API (`Purchase` / `Lead` with `ctwa_clid`).
  - `whatsapp-helpers.ts`: `extractWhatsappMessageId`, `isPermanentMetaSendError` (ES/PT/EN window + perm errors).
- **Flow Automation Engine (`src/lib/automations/`):**
  - `registry.server.ts`: Node executors (`messaging.send_text`, `messaging.send_interactive`, `meta.send_private_reply`, conditions, AI, CRM, HTTP).
  - `events.server.ts`, `inbound-events.server.ts`, `arbitration.server.ts`, `queue.server.ts`, `http-security.server.ts`, `secrets.server.ts`.
- **AI & Credits:** `ai-engine.server.ts`, `ai-router.server.ts`, `ai-pool.server.ts` (atomic credit debit + telemetry), `credits.server.ts`, `media-understanding.server.ts`.
- **Realtime & Caching:** `company-realtime-hub.ts` (shared Supabase Realtime channel per company), `company-cache.ts`, `tenant-cache-reset.ts`, `supabase-paging.server.ts`.
- **Media & Storage (`src/lib/storage/`):** `r2.server.ts`, `storage-pool.server.ts`, `media-session.server.ts`, `media-fetch.server.ts`, `google-drive-vault.server.ts`.
- **Security & Access:** `permissions.server.ts` (`assertPermission`), `src/lib/billing/access.server.ts` (`assertCompanyCanWrite`), `public-security.server.ts`, `src/lib/i18n/` (ES / PT / EN — never binary ES/PT ternaries).

---

## 5. Database, Migrations & Non-Negotiable Rules
- **Twin SQL Migrations:** Every DB schema change MUST exist identically in BOTH `docs/sql/` AND `supabase/migrations/` (61 twin files validated by `verify-release.mjs` Check #2). External VPS DB changes are applied manually via SQL.
- **Schema Columns Registry:** `scripts/schema-columns.json` (must remain UTF-8 **without BOM**; validated by Check #6).
- **Key Tables:** `mensagens`, `whatsapp_instances`, `crm_lead`, `crm_pipeline`, `crm_stage` *(singular!)*, `message_hsm_template`, `campaign`, `campaign_recipient`, `campaign_optout`, `campaign_blocklist`, `message_attachments`, `automation_workflows`, `meta_capi_config`, `meta_capi_event_log`, `meta_posts`, `meta_comments`, `ai_agents`, `quick_reply`.
- **Release Gate (`scripts/verify-release.mjs` — 9 checks):** MTProto syntax, twin SQL parity, zero source secrets, zero `.output` credential leaks, `tsc`, PostgREST column validator, i18n 3-language lock, `supabaseAdmin` write-guard lock, and `docs/PROHIBICIONES_AGENTES.md` anti-regression lock.
- **Legacy Providers:** `evolution`, `uazapi`, `wablast` removed from `src/` (see `docs/PROVIDERS_LEGACY.md`). Active transports: `oficial_meta`, `dapi_official`, `dapi`, `meta_instagram`, `meta_messenger`, `telegram`.
