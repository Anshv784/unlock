import { defineConfig, type Plugin } from "vite";
import { readFileSync, existsSync } from "fs";
import { homedir } from "os";
import react from "@vitejs/plugin-react";
import { nodePolyfills } from "vite-plugin-node-polyfills";

// Dev only: serve the Vercel functions in /api through Vite.
function devApi(): Plugin {
  return {
    name: "dev-api",
    configureServer(server) {
      const env: Record<string, string> = {};
      for (const f of [".env.local", homedir() + "/.config/coingecko/.env"]) {
        if (!existsSync(f)) continue;
        for (const line of readFileSync(f, "utf8").split("\n")) {
          const m = line.match(/^\s*(?:export\s+)?([A-Z_][A-Z0-9_]*)\s*=\s*"?([^"\n]*)"?/);
          if (m && !env[m[1]]) env[m[1]] = m[2];
        }
      }
      if (process.env.FORK) env.FORK = process.env.FORK;
      (globalThis as any).__DEV_ENV = env;
      server.middlewares.use(async (req, res, next) => {
        const m = req.url?.match(/^\/api\/(\w+)/);
        if (!m) return next();
        let body = "";
        for await (const c of req) body += c;
        (req as any).body = body ? JSON.parse(body) : {};
        const r: any = res;
        r.status = (n: number) => ((res.statusCode = n), r);
        r.json = (o: unknown) => res.end(JSON.stringify(o));
        try {
          const mod = await server.ssrLoadModule(`/../api/${m[1]}.ts`);
          await mod.default(req, r);
        } catch (e: any) {
          res.statusCode = 500;
          res.end(JSON.stringify({ error: e?.message }));
        }
      });
    },
  };
}

export default defineConfig({
  root: "app",
  publicDir: "public",
  server: { fs: { allow: [".."] } }, // the docs pages live in /docs, outside the app root
  plugins: [devApi(), react(), nodePolyfills({ include: ["buffer", "crypto", "stream", "util", "process"], globals: { Buffer: true, process: true } })],
  build: { outDir: "../dist", emptyOutDir: true, target: "es2022", chunkSizeWarningLimit: 4000 },
  optimizeDeps: { esbuildOptions: { target: "es2022" } },
});
