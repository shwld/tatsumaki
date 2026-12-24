import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    tailwindcss(),
    // Production is still built with Bun and deployed from wrangler.toml; the
    // plugin fails to load there.
    mode.startsWith("cf-") &&
      import("@cloudflare/vite-plugin").then((plugin) => plugin.cloudflare()),
  ],
  build: {
    outDir: "dist/client",
    emptyOutDir: true,
  },
}));
