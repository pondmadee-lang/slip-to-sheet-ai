import { defineConfig } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import tsconfigPaths from "vite-tsconfig-paths";
import { nitro } from "nitro/vite";

export default defineConfig(({ mode }) => ({
  plugins: [
    tsconfigPaths(),
    tailwindcss(),
    tanstackStart({ server: { entry: mode === "worker" ? "server.worker" : "server" } }),
    react(),
    nitro(mode === "worker"
      ? { preset: "cloudflare_module", cloudflare: { nodeCompat: true, deployConfig: false } }
      : { preset: "vercel", vercel: { functions: { runtime: "nodejs22.x", maxDuration: 300 } } }),
  ],
}));
