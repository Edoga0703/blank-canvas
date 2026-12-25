// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - tanstackStart, viteReact, tailwindcss, tsConfigPaths, nitro (build-only using cloudflare as a default target),
//     componentTagger (dev-only), VITE_* env injection, @ path alias, React/TanStack dedupe,
//     error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { execSync } from "node:child_process";
import fs from "node:fs";
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import { serverFnWarmup } from "./vite-serverfn-warmup";

const PKG_VERSION = (() => {
  try {
    return JSON.parse(fs.readFileSync(new URL("./package.json", import.meta.url), "utf8")).version || "1.3.09";
  } catch {
    return "1.3.09";
  }
})();

const GIT_SHA = (() => {
  try {
    return execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim() || "dev";
  } catch {
    return process.env.CF_PAGES_COMMIT_SHA?.slice(0, 7) || "prod";
  }
})();

const VPS_SUPABASE_URL = "https://supabase.cuentastupana.com";
const VPS_SUPABASE_ANON_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiIsImlzcyI6InN1cGFiYXNlIiwiaWF0IjoxNzE5NzkyMDAwLCJleHAiOjIwMzUxNTIwMDB9.zM3xq1Bkafe4-jNNpKDuB4HOpHvVskFxoldZds6raPs";

function pickSupabaseUrl(...candidates: Array<string | undefined>) {
  for (const v of candidates) {
    if (v && !v.includes("llnfjhqdeeuscyqzoqfz")) return v;
  }
  return VPS_SUPABASE_URL;
}

function pickSupabaseAnonKey(...candidates: Array<string | undefined>) {
  for (const v of candidates) {
    if (v && !v.startsWith("sb_publishable_AWtQzPmKl")) return v;
  }
  return VPS_SUPABASE_ANON_KEY;
}

export default defineConfig({
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
  vite: {
    plugins: [serverFnWarmup()],
    define: {
      "process.env.SUPABASE_URL": JSON.stringify(
        pickSupabaseUrl(process.env.EXTERNAL_SUPABASE_URL, process.env.SUPABASE_URL)
      ),
      "process.env.VITE_SUPABASE_URL": JSON.stringify(
        pickSupabaseUrl(process.env.VITE_EXTERNAL_SUPABASE_URL, process.env.EXTERNAL_SUPABASE_URL, process.env.VITE_SUPABASE_URL)
      ),
      "process.env.SUPABASE_PUBLISHABLE_KEY": JSON.stringify(
        pickSupabaseAnonKey(process.env.EXTERNAL_SUPABASE_ANON_KEY, process.env.SUPABASE_PUBLISHABLE_KEY)
      ),
      "process.env.VITE_SUPABASE_PUBLISHABLE_KEY": JSON.stringify(
        pickSupabaseAnonKey(process.env.VITE_EXTERNAL_SUPABASE_ANON_KEY, process.env.EXTERNAL_SUPABASE_ANON_KEY, process.env.VITE_SUPABASE_PUBLISHABLE_KEY)
      ),
      "process.env.DAPI_BASE_URL": JSON.stringify(process.env.DAPI_BASE_URL || "https://api.d-api.cloud/api/v1"),
      "process.env.PUBLIC_APP_URL": JSON.stringify(process.env.PUBLIC_APP_URL || "https://capiconversa.com"),
      "process.env.R2_BUCKET": JSON.stringify(process.env.R2_BUCKET || "capiversa-media"),
      "process.env.VITE_APP_VERSION": JSON.stringify(PKG_VERSION),
      "process.env.VITE_GIT_SHA": JSON.stringify(GIT_SHA),
    },
    // Reduce build memory usage (avoids OOM on publish)
    build: { sourcemap: false, reportCompressedSize: false },
    optimizeDeps: {
      // Commit immediately, but prebundle the router's lazy subpaths up front.
      // This prevents a second optimization pass from mixing incompatible
      // module versions in the browser and crashing HeadContent.
      holdUntilCrawlEnd: false,
      include: [
        "@tanstack/react-router",
        "@tanstack/router-core",
        "@tanstack/router-core/isServer",
        "@tanstack/router-core/ssr/client",
        "@tanstack/router-core/ssr/server",
        "@tanstack/history",
        "seroval",
        "h3-v2",
      ],
    },
  },
});
