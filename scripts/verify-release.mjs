#!/usr/bin/env node
/**
 * Capiversa CRM — Script de Verificação de Sanidade Pré-Deploy (v1.3.08)
 * Valida integridade estática, ausência de vazamento de credenciais no bundle público e servidor,
 * sanidade de migrações SQL e contratos da infraestrutura Telegram.
 */

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execSync } from "node:child_process";

const rootDir = process.cwd();
console.log("==================================================================");
console.log(" Capiversa CRM — Verificação de Sanidade Pré-Deploy v1.3.09       ");
console.log("==================================================================");

let hasErrors = false;

function report(step, passed, detail) {
  const symbol = passed ? "✓" : "✗";
  const status = passed ? "OK" : "FALHA";
  console.log(`[${symbol}] ${step}: ${status}`);
  if (detail) console.log(`    ${detail}`);
  if (!passed) hasErrors = true;
}

// 1. Verificação de sintaxe do Gateway MTProto
try {
  execSync("node --check services/telegram-gateway/src/index.js", { stdio: "pipe" });
  report("Sintaxe do Sidecar MTProto", true, "services/telegram-gateway/src/index.js validado");
} catch (e) {
  report("Sintaxe do Sidecar MTProto", false, e.message);
}

// 2. Verificação de Migrações SQL e Paridade Gemela
const migrationPairs = [
  "20261111080000_telegram_foundation_and_dual_transport.sql",
  "20261112000000_telegram_content_publishing_and_backfill.sql",
  "20261112010000_telegram_discussion_and_comment_moderation.sql",
  "20261114000000_telegram_security_and_durability_fixes.sql",
  "20261115000000_telegram_audit_remediation.sql",
  "20261121100000_automation_quick_rules_and_ui_mode.sql",
  "20261122160000_automation_sprint1_core_fixes.sql",
  "20261124100000_automation_sprint3_inbound_webhooks.sql",
  "20261126120000_ai_pool_and_usage_telemetry.sql",
  "20261126150000_unified_plans_and_master_storage.sql",
  "20261126180000_granular_user_permissions.sql",
  "20261127010000_fix_seed_fixed_agents_on_conflict.sql",
  "20261127020000_ai_engine_p0_hardening_and_debounce.sql",
  "20261127030000_agent_rag_memory_and_traces.sql",
  "20261127040000_agent_verified_tools_and_outbox.sql",
  "20261127050000_agent_secretary_and_hitl_approvals.sql",
  "20261127060000_agent_studio_mode_and_versions.sql",
  "20261127070000_grant_agent_v2_tables_and_rpcs.sql",
  "20261127080000_agent_copilot_sessions.sql",
  "20261128010000_security_p0_revoke_anon_rpcs_and_app_config.sql",
  "20261201000000_security_p1_views_rls_and_storage_columns.sql",
  "20261201020000_security_p0_rls_live_hardening.sql",
  "20261201030000_maintenance_cleanup_event_tables.sql",
  "20261201040000_chat_internal_notes_and_mention_notif.sql",
  "20261217010000_phase1_security_queues_and_credits.sql",
  "20261217020000_phase2_rag_indexes_kpis_and_cleanup.sql",
  "20261217030000_inbox_infinite_scroll_and_search_pagination.sql",
  "20261219010000_fix_maintenance_cleanup_and_purge_indexes.sql",
  "20261219020000_dedupe_indexes_and_crm_cards_gin.sql",
  "20261219030000_fix_email_rpcs_search_path.sql",
  "20261219040000_agent_async_jobs_and_lease_observability.sql",
  "20261219050000_debit_credits_ledger_and_search_messages.sql",
  "20261219060000_maintenance_cleanup_inbound_fallback_jobs.sql",
  "20261219070000_mcp_gateway_api_tokens_and_rate_limit.sql",
  "20261219080000_fix_claim_content_target_and_comments_index.sql",
  "20261219090000_harden_security_definer_rpcs_and_notificacao_tipo.sql",
  "20261220010000_add_oficial_meta_coexistence.sql",
  "20261220020000_team_performance_rpc.sql",
  "20261221010000_maintenance_cleanup_notificacao.sql",
  "20261221020000_normalize_agent_config_idioma_default.sql",
  "20261221030000_revoke_whatsapp_instance_token_from_authenticated.sql",
  "20261221210000_automation_security_scale_v22a.sql",
  "20261221220000_automation_test_sandbox_v23a.sql",
  "20261222010000_meta_data_deletion_requests.sql",
  "20261222020000_security_rls_and_partner_withdrawal_atomic.sql",
  "20261222190000_ola1_seguridad_aditiva.sql",
  "20261222190100_ola1_seguridad_restrictiva.sql",
  "20261223010000_sec037_revoke_automation_rpcs.sql",
  "20261223020000_be010a_campaign_counters_rpc.sql",
  "20261223030000_sec034_crm_venda_rls.sql",
  "20261223040000_be011_db001_003_indices_y_rpcs.sql",
];
let migrationsOk = true;
let migrationsDetail = [];

for (const mig of migrationPairs) {
  const p1 = path.join(rootDir, "supabase", "migrations", mig);
  const p2 = path.join(rootDir, "docs", "sql", mig);

  if (!fs.existsSync(p1) || !fs.existsSync(p2)) {
    migrationsOk = false;
    migrationsDetail.push(`Arquivo faltante: ${mig}`);
    continue;
  }

  const c1 = fs.readFileSync(p1, "utf8");
  const c2 = fs.readFileSync(p2, "utf8");

  if (c1 !== c2) {
    migrationsOk = false;
    migrationsDetail.push(`Divergência entre supabase/migrations e docs/sql para ${mig}`);
  }

  if (c1.includes("wi.provider_type = 'telegram'")) {
    migrationsOk = false;
    migrationsDetail.push(`Erro de cast enum em ${mig}`);
  }
}

report(
  "Migrações SQL e Paridade Gemela",
  migrationsOk,
  migrationsOk ? `${migrationPairs.length} migrações gemelas idênticas e validadas` : migrationsDetail.join("; ")
);

// 3. Verificação de ausência de segredos literais no código fonte
const blacklistedPatterns = [
  /eyJyb2xlIjoic2VydmljZV9yb2xl/,          // Hardcoded Service Role JWT
  /sb_secret_[A-Za-z0-9_-]{12,}/,          // Hardcoded Supabase Secret Key
];

// SHA-256 de segredos legados proibidos (sem expor literais no repositório)
const blacklistedTokenSha256 = new Set([
  "988abf08e2365831683e49abdbb5f154771682c66a2604cc1c01eb091d106e6a", // Legacy Gateway Secret
  "8988ceb194000f51c71eda16e236f48065360c9a8f689ca72f44942059e14614", // Legacy Cron Secret
  "608ad239339c1d8c41c5417e9c6f2ff77335ee183791ddad52e93ad6ebddf8bc", // Legacy Media Secret
  "a29dffa27d7b4e81c473ea4e7cf4bf07c4a9e27b6807a463cb5532751c0b12c4", // Legacy D-API Secret
]);

function detectSecretLeak(content) {
  for (const needle of blacklistedPatterns) {
    if (needle.test(content)) return String(needle);
  }
  const candidates = content.match(/[A-Za-z0-9_-]{32,80}/g);
  if (candidates) {
    for (const token of candidates) {
      const digest = crypto.createHash("sha256").update(token).digest("hex");
      if (blacklistedTokenSha256.has(digest)) return `sha256:${digest.slice(0, 12)}`;
    }
  }
  return null;
}

function scanCodeDir(dir, exts = [".ts", ".tsx", ".js", ".mjs"]) {
  const res = [];
  if (!fs.existsSync(dir)) return res;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "node_modules" && entry.name !== ".output" && entry.name !== ".git") {
        res.push(...scanCodeDir(full, exts));
      }
    } else if (exts.some((e) => entry.name.endsWith(e))) {
      res.push(full);
    }
  }
  return res;
}

const sourceFiles = [
  ...scanCodeDir(path.join(rootDir, "src")),
  ...scanCodeDir(path.join(rootDir, "services")),
  path.join(rootDir, "vite.config.ts"),
].filter(Boolean);

let sourceLeaks = [];
for (const file of sourceFiles) {
  if (file.endsWith("verify-release.mjs")) continue;
  if (!fs.existsSync(file)) continue;
  const content = fs.readFileSync(file, "utf8");
  const hit = detectSecretLeak(content);
  if (hit) {
    sourceLeaks.push({ file: path.relative(rootDir, file), needle: hit });
  }
}

report(
  "Ausência de Segredos no Código Fonte",
  sourceLeaks.length === 0,
  sourceLeaks.length === 0
    ? `0 segredos em ${sourceFiles.length} arquivos auditados`
    : `Segredos encontrados em: ${sourceLeaks.map((l) => l.file).join(", ")}`
);

// 4. Verificação de ausência de segredos nos bundles (.output/public e .output/server)
const outputDir = path.join(rootDir, ".output");
if (fs.existsSync(outputDir)) {
  const allBundles = [];
  function walkDir(d) {
    for (const f of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, f.name);
      if (f.isDirectory()) walkDir(full);
      else allBundles.push(full);
    }
  }
  walkDir(outputDir);

  let bundleLeaks = [];
  for (const f of allBundles) {
    const c = fs.readFileSync(f, "utf8");
    const hit = detectSecretLeak(c);
    if (hit) {
      bundleLeaks.push({ file: path.relative(rootDir, f), needle: hit });
    }
  }

  report(
    "Isolamento de Credenciais em .output (público e servidor)",
    bundleLeaks.length === 0,
    bundleLeaks.length === 0
      ? `0 segredos/chaves detectados em ${allBundles.length} arquivos compilados`
      : `Vazamento detectado em: ${bundleLeaks.map((l) => l.file).join(", ")}`
  );
} else {
  report(
    "Isolamento de Credenciais em .output",
    true,
    "Diretório .output ainda não gerado (execute build antes do release final)"
  );
}

// 5. Compilação TypeScript
try {
  execSync("node node_modules/typescript/bin/tsc --project tsconfig.json --noEmit", { stdio: "pipe" });
  report("Checagem de Tipos TypeScript (tsc)", true, "0 erros de tipos em todo o projeto");
} catch (e) {
  report("Checagem de Tipos TypeScript (tsc)", false, "Erros encontrados na checagem estática de tipos");
}

// 6. Validador Estático de Colunas PostgREST (.from().select()) contra types.ts + docs/sql/*.sql
try {
  const tableCols = new Map();
  const addCol = (tbl, col) => {
    const t = String(tbl || "").toLowerCase().trim();
    const c = String(col || "").toLowerCase().trim();
    if (!t || !c || !/^[a-z_][a-z0-9_]*$/.test(t) || !/^[a-z_][a-z0-9_]*$/.test(c)) return;
    if (!tableCols.has(t)) tableCols.set(t, new Set());
    tableCols.get(t).add(c);
  };

  // 6a. Fonte 1: src/integrations/supabase/types.ts (Tables.<tabela>.Row)
  const typesPath = path.join(rootDir, "src", "integrations", "supabase", "types.ts");
  if (fs.existsSync(typesPath)) {
    const typesContent = fs.readFileSync(typesPath, "utf8");
    const tableLines = typesContent.split(/\r?\n/);
    let inPublic = false;
    let inTables = false;
    let curTable = null;
    let inRow = false;
    for (const line of tableLines) {
      if (!inPublic && /^\s{2}public:\s*\{/.test(line)) { inPublic = true; continue; }
      if (inPublic && !inTables && /^\s{4}Tables:\s*\{/.test(line)) { inTables = true; continue; }
      if (inTables && /^\s{4}\}/.test(line)) { inTables = false; break; }
      if (!inTables) continue;
      const tblMatch = line.match(/^\s{6}([a-z_][a-z0-9_]*):\s*\{/);
      if (tblMatch) { curTable = tblMatch[1]; inRow = false; continue; }
      if (curTable && /^\s{8}Row:\s*\{/.test(line)) { inRow = true; continue; }
      if (inRow && /^\s{8}\}/.test(line)) { inRow = false; continue; }
      if (inRow && curTable) {
        const colMatch = line.match(/^\s{10}([a-z_][a-z0-9_]*)\??:/);
        if (colMatch) addCol(curTable, colMatch[1]);
      }
    }
  }

  // 6b. Fonte 1b: scripts/schema-columns.json (snapshot real de information_schema.columns)
  const liveSchemaPath = path.join(rootDir, "scripts", "schema-columns.json");
  if (fs.existsSync(liveSchemaPath)) {
    const liveJson = JSON.parse(fs.readFileSync(liveSchemaPath, "utf8"));
    for (const [tbl, cols] of Object.entries(liveJson)) {
      if (Array.isArray(cols)) {
        for (const c of cols) addCol(tbl, c);
      }
    }
  }

  // 6c. Fonte 2: docs/sql/*.sql (CREATE TABLE / ALTER TABLE ADD COLUMN)
  const SQL_SKIP = new Set([
    "constraint", "primary", "unique", "foreign", "check", "exclude",
    "like", "if", "not", "null", "default", "generated", "references", "column",
  ]);
  const docsSqlDir = path.join(rootDir, "docs", "sql");
  if (fs.existsSync(docsSqlDir)) {
    const sqlFiles = fs.readdirSync(docsSqlDir).filter((f) => f.endsWith(".sql")).sort();
    for (const sf of sqlFiles) {
      const sqlText = fs.readFileSync(path.join(docsSqlDir, sf), "utf8")
        .replace(/--[^\n]*/g, "")
        .replace(/\/\*[\s\S]*?\*\//g, "");

      const createRe = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:public\.)?("?[a-z_][a-z0-9_]*"?)\s*\(/gi;
      let cm;
      while ((cm = createRe.exec(sqlText)) !== null) {
        const tbl = cm[1].replace(/"/g, "");
        let depth = 1;
        let idx = createRe.lastIndex;
        let body = "";
        while (idx < sqlText.length && depth > 0) {
          const ch = sqlText[idx++];
          if (ch === "(") depth++;
          else if (ch === ")") depth--;
          if (depth > 0) body += ch;
        }
        // Divide apenas em vírgulas de nível 0
        let cur = "";
        let d = 0;
        const defs = [];
        for (const ch of body) {
          if (ch === "(") d++;
          else if (ch === ")") d--;
          if (ch === "," && d === 0) { defs.push(cur); cur = ""; }
          else cur += ch;
        }
        if (cur.trim()) defs.push(cur);
        for (const def of defs) {
          const colM = def.trim().match(/^("?[a-z_][a-z0-9_]*"?)\s+[a-z]/i);
          if (colM) {
            const cname = colM[1].replace(/"/g, "").toLowerCase();
            if (!SQL_SKIP.has(cname)) addCol(tbl, cname);
          }
        }
      }

      const alterRe = /ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?(?:public\.)?("?[a-z_][a-z0-9_]*"?)\s+([\s\S]*?);/gi;
      let am;
      while ((am = alterRe.exec(sqlText)) !== null) {
        const tbl = am[1].replace(/"/g, "");
        const addRe = /ADD\s+(?:COLUMN\s+)?(?:IF\s+NOT\s+EXISTS\s+)?("?[a-z_][a-z0-9_]*"?)\s+[a-z]/gi;
        let adm;
        while ((adm = addRe.exec(am[2])) !== null) {
          const cname = adm[1].replace(/"/g, "").toLowerCase();
          if (!SQL_SKIP.has(cname)) addCol(tbl, cname);
        }
      }
    }
  }

  // 6c. Parser de string de select PostgREST -> lista de colunas bare da tabela raiz
  const extractSelectCols = (sel) => {
    const out = [];
    let cur = "";
    let d = 0;
    for (const ch of sel) {
      if (ch === "(") d++;
      else if (ch === ")") d--;
      if (ch === "," && d === 0) { out.push(cur.trim()); cur = ""; }
      else cur += ch;
    }
    if (cur.trim()) out.push(cur.trim());

    const cols = [];
    for (const tok of out) {
      if (!tok || tok === "*" || tok.includes("(") || tok.includes(")")) continue;
      if (tok.includes("!")) continue; // relação PostgREST
      if (tok.includes("->")) continue; // caminho JSON
      let col = tok.includes(":") ? tok.split(":").slice(1).join(":") : tok;
      col = col.split("::")[0].trim(); // remove cast ::text
      if (!col || col === "*" || col.includes(".")) continue;
      if (/^[a-z_][a-z0-9_]*$/i.test(col)) cols.push(col.toLowerCase());
    }
    return cols;
  };

  // 6c-bis. Extrator de chaves top-level de objeto literal em .insert/.update/.upsert
  const extractTopLevelKeys = (str, openBraceIdx) => {
    const keys = [];
    let depth = 0;
    let i = openBraceIdx;
    let inStr = null;
    let inLineComment = false;
    let inBlockComment = false;
    let expectKey = true;

    while (i < str.length) {
      const ch = str[i];
      const next = str[i + 1];

      if (inLineComment) { if (ch === "\n") inLineComment = false; i++; continue; }
      if (inBlockComment) { if (ch === "*" && next === "/") { inBlockComment = false; i += 2; continue; } i++; continue; }
      if (inStr) { if (ch === "\\") { i += 2; continue; } if (ch === inStr) inStr = null; i++; continue; }

      if (ch === "/" && next === "/") { inLineComment = true; i += 2; continue; }
      if (ch === "/" && next === "*") { inBlockComment = true; i += 2; continue; }
      if (ch === "'" || ch === '"' || ch === "`") { inStr = ch; i++; continue; }

      if (ch === "{" || ch === "[" || ch === "(") { depth++; if (depth === 1 && ch === "{") expectKey = true; i++; continue; }
      if (ch === "}" || ch === "]" || ch === ")") { depth--; if (depth === 0) break; i++; continue; }

      if (depth === 1) {
        if (ch === ",") { expectKey = true; i++; continue; }
        if (expectKey && /\s/.test(ch)) { i++; continue; }
        if (expectKey) {
          if (ch === "." && next === "." && str[i + 2] === ".") { expectKey = false; i += 3; continue; }
          const km = str.slice(i).match(/^([a-z_][a-z0-9_]*)\s*(?::|,|\})/i);
          if (km) { keys.push(km[1].toLowerCase()); expectKey = false; i += km[1].length; continue; }
          expectKey = false;
        }
      }
      i++;
    }
    return keys;
  };

  // 6d. Escanear src/**/*.{ts,tsx}
  const srcRoot = path.join(rootDir, "src");
  const allSrc = [];
  const walkSrc = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (ent.name === "node_modules" || ent.name === ".output") continue;
        walkSrc(full);
      } else if (/\.(ts|tsx)$/.test(ent.name) && !full.includes(`${path.sep}integrations${path.sep}supabase${path.sep}types.ts`)) {
        allSrc.push(full);
      }
    }
  };
  walkSrc(srcRoot);

  const colErrors = [];
  let checkedQueries = 0;
  let checkedWrites = 0;
  let checkedFilters = 0;
  for (const file of allSrc) {
    const content = fs.readFileSync(file, "utf8");
    // Coleta constantes locais de string (ex: const CONTACT_LIST_COLS = "...")
    const constStrings = new Map();
    const constRe = /\bconst\s+([A-Z0-9_a-z]+)\s*=\s*(["'`])([^"'`$]+)\2/g;
    let k;
    while ((k = constRe.exec(content)) !== null) {
      constStrings.set(k[1], k[3]);
    }

    // 1) .from("tbl").select(...)
    const fromSelectRe = /\.from\(\s*(["'])([a-z_][a-z0-9_]*)\1\s*\)\s*\.select\(\s*(?:(["'`])([^"'`$]*)\3|([A-Za-z_][A-Za-z0-9_]*))/g;
    let m;
    while ((m = fromSelectRe.exec(content)) !== null) {
      const tbl = m[2].toLowerCase();
      if (!tableCols.has(tbl)) continue;
      const selStr = m[4] !== undefined ? m[4] : constStrings.get(m[5]);
      if (typeof selStr !== "string") continue;
      checkedQueries++;
      const known = tableCols.get(tbl);
      const cols = extractSelectCols(selStr);
      const lineNo = content.slice(0, m.index).split(/\r?\n/).length;
      for (const col of cols) {
        if (!known.has(col)) {
          colErrors.push(`${path.relative(rootDir, file)}:${lineNo} [select] -> ${tbl}.${col}`);
        }
      }
    }

    // 2) .from("tbl").insert/update/upsert({ ... }) ou [{ ... }]
    const writeRe = /\.from\(\s*(["'])([a-z_][a-z0-9_]*)\1\s*\)\s*\.(insert|update|upsert)\(\s*(\[\s*)?\{/g;
    let wm;
    while ((wm = writeRe.exec(content)) !== null) {
      const tbl = wm[2].toLowerCase();
      const op = wm[3];
      if (!tableCols.has(tbl)) continue;
      const known = tableCols.get(tbl);
      const openBraceIdx = writeRe.lastIndex - 1;
      const keys = extractTopLevelKeys(content, openBraceIdx);
      checkedWrites++;
      const lineNo = content.slice(0, wm.index).split(/\r?\n/).length;
      for (const key of keys) {
        if (!known.has(key)) {
          colErrors.push(`${path.relative(rootDir, file)}:${lineNo} [${op}] -> ${tbl}.${key}`);
        }
      }
    }

    // 3) .from("tbl")...eq/neq/gt/gte/lt/lte/is/in/order("col", ...)
    const fromRe = /\.from\(\s*(["'])([a-z_][a-z0-9_]*)\1\s*\)/g;
    let fm;
    while ((fm = fromRe.exec(content)) !== null) {
      if (content.slice(Math.max(0, fm.index - 20), fm.index).includes("storage")) continue;
      const tbl = fm[2].toLowerCase();
      if (!tableCols.has(tbl)) continue;
      const known = tableCols.get(tbl);
      const tailStart = fromRe.lastIndex;
      const semiIdx = content.indexOf(";", tailStart);
      const nextFromIdx = content.indexOf(".from(", tailStart);
      let endIdx = Math.min(content.length, tailStart + 900);
      if (semiIdx !== -1 && semiIdx < endIdx) endIdx = semiIdx;
      if (nextFromIdx !== -1 && nextFromIdx < endIdx) endIdx = nextFromIdx;
      const chain = content.slice(tailStart, endIdx);
      const filterRe = /\.(eq|neq|gt|gte|lt|lte|is|in|order)\(\s*(["'])([a-z_][a-z0-9_]*)\2/g;
      let flm;
      while ((flm = filterRe.exec(chain)) !== null) {
        if (/referencedTable|foreignTable/.test(chain.slice(flm.index, flm.index + 120))) continue;
        const op = flm[1];
        const col = flm[3].toLowerCase();
        checkedFilters++;
        if (!known.has(col)) {
          const lineNo = content.slice(0, tailStart + flm.index).split(/\r?\n/).length;
          colErrors.push(`${path.relative(rootDir, file)}:${lineNo} [.${op}] -> ${tbl}.${col}`);
        }
      }
    }
  }

  report(
    "Validador Estático de Colunas PostgREST (select + write + filter)",
    colErrors.length === 0,
    colErrors.length === 0
      ? `0 colunas inexistentes em ${checkedQueries} selects, ${checkedWrites} escritas e ${checkedFilters} filtros (${tableCols.size} tabelas)`
      : `${colErrors.length} coluna(s) inexistente(s):\n      ${colErrors.slice(0, 20).join("\n      ")}`
  );
} catch (e) {
  report("Validador Estático de Colunas PostgREST", false, e.message);
}

// ── Candado i18n: evitar ternarios binarios (es ? ... : pt) en módulos migrados ──
try {
  const i18nProtectedFiles = [
    "src/routes/app/agente.tsx",
    "src/components/agente/agent-simple-mode.tsx",
    "src/components/agente/agent-secretary-panel.tsx",
    "src/components/agente/agent-analytics-panel.tsx",
    "src/components/agente/agent-tools-panel.tsx",
    "src/components/agente/agent-versions-dialog.tsx",
    "src/routes/app/crm.tsx",
    "src/components/crm/lead-drawer.tsx",
    "src/routes/app/conexao.tsx",
    "src/routes/app/automacoes.index.tsx",
    "src/routes/app/automacoes.$workflowId.tsx",
  ];
  const binaryTernaryRe = /(?:language\s*===\s*["']es["']\s*\?|isEs\s*\?)/g;
  const i18nViolations = [];
  for (const rel of i18nProtectedFiles) {
    const abs = path.join(rootDir, rel);
    if (!fs.existsSync(abs)) continue;
    const text = fs.readFileSync(abs, "utf8");
    const lines = text.split(/\r?\n/);
    for (let idx = 0; idx < lines.length; idx++) {
      const line = lines[idx];
      if (!binaryTernaryRe.test(line)) continue;
      binaryTernaryRe.lastIndex = 0;
      const ctx = `${line}\n${lines[idx + 1] ?? ""}`;
      if (!/language\s*===\s*["']en["']|\bisEn\b/.test(ctx)) {
        i18nViolations.push(`${rel}:${idx + 1}: ${line.trim().slice(0, 90)}`);
      }
    }
  }
  report(
    "Candado i18n (0 ternarios binarios es/pt sin rama en)",
    i18nViolations.length === 0,
    i18nViolations.length === 0
      ? `0 violaciones en ${i18nProtectedFiles.length} archivos protegidos`
      : `${i18nViolations.length} violación(es):\n      ${i18nViolations.slice(0, 15).join("\n      ")}`
  );
} catch (e) {
  report("Candado i18n", false, e.message);
}


// ── Candado supabaseAdmin: handler que escribe con service-role sin guard de permiso ──
// Línea base 2026-12-22: handlers legados conocidos (muchos user-scoped legítimos).
// Un handler NUEVO fuera de esta lista hace fallar el gate; para aprobarlo, añadir
// assertPermission/requireSuperAdmin o justificarlo aquí explícitamente.
try {
  const adminWriteBaseline = new Set([
  "src/lib/agendamentos.functions.ts:saveAgendamento",
  "src/lib/agendamentos.functions.ts:deleteAgendamento",
  "src/lib/agendamentos.functions.ts:saveProfissionalHorarios",
  "src/lib/chat-assist.functions.ts:salvarConfigAssistenteChat",
  "src/lib/chat-media.functions.ts:resolveChatMediaUrl",
  "src/lib/chat-notes.functions.ts:CHAT_SYSTEM_EVENT_PREFIX",
  "src/lib/chat-notes.functions.ts:createChatInternalNote",
  "src/lib/chat-notes.functions.ts:releaseChatWithAudit",
  "src/lib/checkout.functions.ts:createCheckoutCompany",
  "src/lib/comercial.functions.ts:registerSale",
  "src/lib/contact-card.functions.ts:enviarCartaoContato",
  "src/lib/crm-lead-analyzer.functions.ts:applyStageMovement",
  "src/lib/csat.functions.ts:submitCsat",
  "src/lib/distribution.functions.ts:getDefaultQueue",
  "src/lib/distribution.functions.ts:updateQueueOrder",
  "src/lib/forward.functions.ts:encaminharMensagem",
  "src/lib/google.functions.ts:disconnectGoogle",
  "src/lib/google.functions.ts:createGoogleCalendarEvent",
  "src/lib/google.functions.ts:setGoogleCalendar",
  "src/lib/google.functions.ts:gerarLinkMeet",
  "src/lib/grupos.functions.ts:enviarMensagemGrupo",
  "src/lib/grupos.functions.ts:detalhesGrupo",
  "src/lib/grupos.functions.ts:criarGrupoWhatsapp",
  "src/lib/grupos.functions.ts:atualizarConfigGrupo",
  "src/lib/grupos.functions.ts:atualizarFotoGrupo",
  "src/lib/grupos.functions.ts:sairDoGrupo",
  "src/lib/hsm-templates.functions.ts:saveHsmTemplate",
  "src/lib/hsm-templates.functions.ts:syncHsmTemplatesFromMeta",
  "src/lib/invoices.functions.ts:setEmissor",
  "src/lib/lead-coach.functions.ts:analyzeLeadConversation",
  "src/lib/lead-photos.functions.ts:backfillLeadPhotos",
  "src/lib/lead-photos.functions.ts:resignLeadPhotoUrls",
  "src/lib/meta.functions.ts:backfillMetaProfiles",
  "src/lib/omnichannel-content.functions.ts:recordContentAttributionEvent",
  "src/lib/plan-checkout.functions.ts:reconcileAnnualAndUsdChargeMasterFn",
  "src/lib/sectors.functions.ts:transferToSector",
  "src/lib/sectors.functions.ts:responderTransferencia",
  "src/lib/signup-welcome.functions.ts:sendSignupWelcome",
  "src/lib/subscription.functions.ts:cancelMySubscription",
  "src/lib/subscription.functions.ts:reactivateMySubscription",
  "src/lib/support.functions.ts:createTicket",
  "src/lib/support.functions.ts:setTicketStatus",
  "src/lib/support.functions.ts:setTicketMeta",
  "src/lib/support.functions.ts:addNote",
  "src/lib/support.functions.ts:deleteNote",
  "src/lib/support.functions.ts:saveSupportConfig",
  "src/lib/support.functions.ts:submitTicketCsat",
  "src/lib/team.functions.ts:listTeam",
  "src/lib/team.functions.ts:setMemberRole",
  "src/lib/team.functions.ts:listCompanyInstances",
  "src/lib/team.functions.ts:recordLogin",
  "src/lib/telegram-mtproto.functions.ts:checkTelegramQrStatus",
  "src/lib/telegram-mtproto.functions.ts:submitTelegram2faPassword",
  "src/lib/telegram-mtproto.functions.ts:linkTelegramChannels",
  "src/lib/telegram-mtproto.functions.ts:disconnectTelegramQrAccount",
  "src/lib/test-disparo.functions.ts:sendTestMessageToClient",
  "src/lib/whatsapp.functions.ts:checkWhatsappStatus",
  "src/lib/whatsapp.functions.ts:sendWhatsappText",
  "src/lib/whatsapp.functions.ts:sendWhatsappLocation",
  "src/lib/whatsapp.functions.ts:sendWhatsappMedia",
  "src/lib/whatsapp.functions.ts:sendWhatsappAudio",
  "src/lib/whatsapp.functions.ts:testAiReply",
  "src/lib/whatsapp.functions.ts:enqueueAgentPlaygroundJob",
  "src/lib/whatsapp.functions.ts:notifyDisconnectedInstance",
  // Justificados 2026-12-22 (tanda49, gate completo 12-48): supabaseAdmin solo
  // hace SELECT de slug para unicidad global; la escritura va por
  // context.supabase (RLS) acotada a company_id, con requireSupabaseAuth.
  "src/lib/lead-forms.functions.ts:saveLeadForm",
  "src/lib/lead-forms.functions.ts:duplicateLeadForm"
]);
  const guardRe = /assertPermission|assertSuper|requireAdminCompany|assertCompanyAdmin|assertCanManageTeam|assertCanEdit|requireCapacidade|requireAgentManager|assertAdmin|assertCompanyAdminOrOwner|requireSuperAdmin/;
  const adminViolations = [];
  for (const name of fs.readdirSync(path.join(rootDir, "src/lib"))) {
    if (!name.endsWith(".functions.ts")) continue;
    const rel = `src/lib/${name}`;
    const text = fs.readFileSync(path.join(rootDir, rel), "utf8");
    for (const part of text.split(/(?=export const \w+)/)) {
      const m = part.match(/^export const (\w+)/);
      if (!m) continue;
      if (part.includes("supabaseAdmin") && /\.(insert|update|upsert|delete)\s*\(/.test(part) && !guardRe.test(part)) {
        const key = `${rel}:${m[1]}`;
        if (!adminWriteBaseline.has(key)) adminViolations.push(key);
      }
    }
  }
  report(
    "Candado supabaseAdmin (escritura service-role sin guard)",
    adminViolations.length === 0,
    adminViolations.length === 0
      ? `0 handlers nuevos sin guard (línea base legada: ${adminWriteBaseline.size})`
      : `${adminViolations.length} handler(s) nuevo(s) sin assertPermission/requireSuperAdmin:\n      ${adminViolations.join("\n      ")}`
  );
} catch (e) {
  report("Candado supabaseAdmin", false, e.message);
}

console.log("==================================================================");
if (hasErrors) {
  console.error(" STATUS: FALHA NA VERIFICAÇÃO PRÉ-DEPLOY ");
  process.exit(1);
} else {
  console.log(" STATUS: APROVADO COM SUCESSO ");
  console.log(" Todos os testes e validações de sanidade passaram com 0 erros.");
  console.log("==================================================================");
}
