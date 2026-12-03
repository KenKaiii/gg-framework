import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import fs from "node:fs";
import path from "node:path";

// Dev-only session-open bench (src/bench-open.ts): serves the targets file and
// appends the webview's [bench-open] lines to a log the report script reads.
function benchOpenPlugin(): Plugin | null {
  const targets = process.env.VITE_GG_BENCH_OPEN;
  if (!targets) return null;
  const label = process.env.VITE_GG_BENCH_LABEL ?? "app";
  const log = path.resolve(path.dirname(targets), `app-${label}.log`);
  return {
    name: "gg-bench-open",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/__gg-bench-open/targets", (_req, res) => {
        res.setHeader("content-type", "application/json");
        res.end(fs.readFileSync(targets, "utf8"));
      });
      server.middlewares.use("/__gg-bench-open/log", (req, res) => {
        let body = "";
        req.on("data", (chunk: Buffer) => (body += chunk.toString("utf8")));
        req.on("end", () => {
          fs.appendFileSync(log, `${new Date().toISOString()} ${body.replace(/\n/g, " ")}\n`);
          res.end("ok");
        });
      });
    },
  };
}

const host = process.env.TAURI_DEV_HOST;

// Split big libraries into their own cacheable chunks. Groups keep
// their dependencies (the default), which avoids circular chunks; react gets
// the highest priority so no other group can absorb it. Paths match / and \
// (Windows).
const VENDOR_CHUNKS = [
  { name: "react", test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/, priority: 100 },
  { name: "highlight", test: /node_modules[\\/]highlight\.js[\\/]/, priority: 90 },
  {
    name: "markdown",
    test: /node_modules[\\/](marked|micromark|mdast-|hast-|unist-|unified|remark-|rehype-)/,
    priority: 80,
  },
];

// https://vite.dev/config/
export default defineConfig(async () => ({
  plugins: [react(), benchOpenPlugin()],
  // Scan only the app's own entry for dependencies. Without this Vite also scans every .html under gg-app, including
  // the bundled Motion previews in src-tauri/sidecar (they import three from a CDN map), the scan fails, deps are found
  // late, and the dev page reloads mid-load with "504 Outdated Optimize Dep".
  optimizeDeps: { entries: ["index.html"] },
  build: {
    manifest: true, // Lets CI budget initial JS separately from lazy chunks.
    // The app entry (~980 kB) and lazy three.js (~560 kB) can't split under 500 kB;
    // warn only past today's size. size-gate tracks initial JS.
    chunkSizeWarningLimit: 1024,
    rolldownOptions: {
      output: {
        codeSplitting: { groups: VENDOR_CHUNKS },
      },
    },
  },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**"],
    },
  },
}));
