import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

// A new version id for every build. The app compares it with version.json on
// the live site to know when it is out of date.
const APP_VERSION = `${new Date().toISOString().replace(/[-:T]/g, "").slice(0, 12)}-${(process.env.GITHUB_SHA ?? "local").slice(0, 7)}`;

// GitHub Pages serves the site from /Gameshow/; set BASE=/ for other hosts.
export default defineConfig({
  base: process.env.BASE ?? "/",
  define: { __APP_VERSION__: JSON.stringify(APP_VERSION) },
  plugins: [
    react(),
    {
      name: "version-file",
      generateBundle() {
        this.emitFile({ type: "asset", fileName: "version.json", source: JSON.stringify({ version: APP_VERSION }) });
      },
    },
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["favicon.svg", "apple-touch-icon.png"],
      manifest: {
        name: "Off Script",
        short_name: "Off Script",
        description: "Everyone gets a weird question. Someone got a different one.",
        display: "standalone",
        orientation: "landscape",
        start_url: "./",
        scope: "./",
        background_color: "#2a1530",
        theme_color: "#2a1530",
        icons: [
          { src: "icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        // App shell, fonts and the question bank (bundled in JS) are cached for a fast, offline start.
        globPatterns: ["**/*.{js,css,html,svg,png,woff2}"],
      },
    }),
  ],
  server: { host: true },
});
