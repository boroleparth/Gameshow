import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["favicon.svg", "apple-touch-icon.png"],
      manifest: {
        name: "Off Script",
        short_name: "Off Script",
        description: "Everyone gets a weird question. Someone got a different one.",
        display: "standalone",
        orientation: "landscape",
        start_url: "/",
        scope: "/",
        background_color: "#2a1530",
        theme_color: "#2a1530",
        icons: [
          { src: "icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        // App shell, fonts and the question bank (bundled in JS) are cached for offline start.
        globPatterns: ["**/*.{js,css,html,svg,png,woff2}"],
        navigateFallbackDenylist: [/^\/socket\.io/, /^\/healthz/],
      },
    }),
  ],
  server: {
    host: true,
    proxy: { "/socket.io": { target: "http://localhost:3001", ws: true } },
  },
});
