# PROHIBICIONES PARA AGENTES (`NO-REINTRODUCIR`) — Capiconversa CRM

> **LECTURA OBLIGATORIA** antes de auditar, proponer parches o aplicar tandas (Gemini, Jarvis, Antigravity o cualquier agente).
> Todas las reglas marcadas con `[GATE]` son verificadas automáticamente por el **Check #9 (`Candado Anti-Regresión`)** en `scripts/verify-release.mjs`. Si un parche las viola, el gate falla y se rechaza.

---

## 1. Realtime, Presencia y Red (`400+` conexiones activas)

1. **[GATE] PROHIBIDO reintroducir canales Presence de "escribiendo…" (`presence:chat:`, `support-typing:`, `.track(...)` por tecleo).**
   - *Motivo:* Satura el rate limit de Supabase Realtime (`ClientPresenceRateLimitReached`) y añade latencia/CPU innecesaria con cientos de usuarios. Eliminado definitivamente por decisión de producto (`acc2196`).
2. **[GATE] PROHIBIDO abrir canales sueltos `.channel(...)` en `src/`.**
   - *Motivo:* Todos los módulos de `/app/*` comparten **1 solo canal multiplexado** por empresa en `src/lib/company-realtime-hub.ts` (`company-hub:${companyId}`). Único otro canal permitido: `src/routes/master/suporte.tsx` (`master:support`).
3. **PROHIBIDO subir el polling incremental de `conversas.tsx` a recargas completas cada pocos segundos, o reintroducir la descarga en segundo plano de 3,000 mensajes globales al abrir `/app/conversas`.**
   - *Motivo:* La lista izquierda se alimenta de `crm_cards` (`fetchCardsPage` + `fetchInboxCardsPageFn`) + 300 mensajes recientes, y cada hilo carga sus 50 mensajes bajo demanda (`loadThreadForContact`). El respaldo incremental (`25 s` sano / `12 s` degradado, `incremental: true` + pausa en pestaña oculta) solo consulta deltas recientes.

---

## 2. Módulos y Proveedores Retirados (Eliminados Definitivamente)

4. **[GATE] PROHIBIDO reintroducir módulos heredados ya eliminados:**
   - **Olist ERP** (`olist.functions.ts`, `olist-panel.tsx`)
   - **Parceiros / Afiliados** (`parceiro*`, `parceiros*`)
   - **Treinamentos / Academy** (`treinamentos*`)
   - **Integraciones viejas retiradas** (Mailchimp, Nuvemshop, emisores fiscales BR)
   - *Motivo:* Código heredado fuera de alcance que generaba mantenimiento y superficie de ataque innecesaria. *(Nota: Telegram, Google Calendar/Marketing y Meta CAPI SÍ permanecen activos).*
5. **[GATE] PROHIBIDO reintroducir proveedores WhatsApp retirados (`uazapi`, `lovable_whatsapp`, `evolution`, `wablast`).**
   - *Motivo:* Solo operamos `dapi`, `dapi_official`, `oficial_meta`, `meta_instagram`, `meta_messenger` y `telegram`. Los nombres legacy solo pueden existir en la lista negra `LEGACY_WA_PROVIDERS` de `src/lib/whatsapp.functions.ts`, en tipos generados de BD (`types.ts`) y en la clave histórica de addons `"whatsapp_uazapi"`.

---

## 3. Base de Datos, SQL y Rendimiento

6. **[GATE] PROHIBIDO ejecutar `DELETE` sobre `public.mensagens` en migraciones, crons o scripts de limpieza.**
   - *Motivo:* Los mensajes de clientes nunca se purgan automáticamente. La retención de telemetría solo opera sobre `messaging_inbox_events` (`raw_payload` > 7 días / fila liviana > 60 días), `automation_inbound_fallback_jobs` (> 14 días) y `automation_events` (> 45 días).
7. **PROHIBIDO reemplazar políticas RLS `InitPlan` por llamadas fila-a-fila en tablas grandes (`crm_cards`, `mensagens`).**
   - *Motivo:* `has_company_access(company_id)` evaluado por fila provocó consultas de `3,070 ms` en `crm_cards`. Mantener el patrón `InitPlan`: `(SELECT public.is_super_admin()) OR company_id = ANY ((SELECT public.my_company_ids())::uuid[])` (`#56`).
8. **PROHIBIDO recrear el índice parcial `idx_crm_cards_company_ultima_all` (`WHERE ultima_em IS NOT NULL`) ni los 3 índices muertos eliminados en `#56` (`crm_cards_user_status_idx`, `idx_cards_regua`, `mensagens_user_numero_idx`).**
   - *Motivo:* El índice parcial era descartado por `ORDER BY ultima_em DESC NULLS LAST` y ya fue reemplazado por `idx_crm_cards_company_ultima_nulls_last`.
9. **PROHIBIDO tocar la base de datos o infraestructura de `TuCuentaFácil` (`gosvdtgqzpovtdgpywne.supabase.co`).**
10. **Toda migración SQL debe ser gemela idéntica** (mismo SHA-256) en `supabase/migrations/` y `docs/sql/`, registrada en `migrationPairs` de `scripts/verify-release.mjs`, y envuelta en `BEGIN; ... COMMIT;`.

---

## 4. UI, i18n y Seguridad

11. **[GATE] PROHIBIDO usar `window.confirm(...)` o `window.alert(...)` en `src/`.**
    - *Motivo:* Bloquean el hilo principal y rompen UX; usar modales/diálogos de confirmación de la librería UI y `toast`.
12. **[GATE] PROHIBIDO escribir ternarios binarios `es ? ... : pt` sin rama inglesa (`en`).**
    - *Motivo:* Toda la UI es trilingüe (`ES / PT / EN`), validado globalmente en todo `src/` por el Check #7 de `verify-release.mjs`.
13. **[GATE] PROHIBIDO escribir con `supabaseAdmin` en handlers `.functions.ts` sin guard de permiso (`assertPermission` / `requireSuperAdmin` / equivalente).**
    - *Motivo:* Bloqueado por el Check #8 de `verify-release.mjs` (línea base legada `9`).
14. **PROHIBIDO copiar el espejo `crm-repo-local/` encima del repo git `main`.**
    - *Motivo:* El espejo no tiene `.git` y puede arrastrar archivos borrados o desfasados. Todo cambio se integra desde un clone git limpio pasando el gate 4/4 (`vitest`, `tsc`, `build`, `verify-release`).
