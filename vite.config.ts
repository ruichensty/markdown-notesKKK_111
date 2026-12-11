import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
import { AI_PROVIDER_PRESETS } from "./src/utils/aiClient";
import { pythonRuntimePlugin } from "./vite-plugins/pythonRuntimePlugin";

export default defineConfig({
  plugins: [
    react(),
    pythonRuntimePlugin(),
    {
      name: "local-desktop-identity",
      configureServer(server) {
        server.middlewares.use("/__markdown_notes_local", (_request, response) => {
          response.setHeader("Content-Type", "application/json; charset=utf-8");
          response.setHeader("Cache-Control", "no-store");
          response.end(
            JSON.stringify({
              root: path.resolve(__dirname),
              pid: process.pid,
              token: process.env.MD_NOTES_DESKTOP_TOKEN ?? null,
            })
          );
        });
      },
    },
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "@components": path.resolve(__dirname, "./src/components"),
      "@hooks": path.resolve(__dirname, "./src/hooks"),
      "@types": path.resolve(__dirname, "./src/types"),
      "@utils": path.resolve(__dirname, "./src/utils"),
      "@context": path.resolve(__dirname, "./src/context"),
    },
  },
  server: {
    port: 3000,
    strictPort: true,
    open: false,
    watch: {
      ignored: ["**/.temp/**", "**/.cache/**", "**/src-tauri/target/**"],
    },
    proxy: Object.fromEntries(
      AI_PROVIDER_PRESETS.filter(provider => provider.baseUrl).flatMap(provider => {
        const prefix = `/api/ai/${provider.id}`;
        const entries = [
          [
            `^${prefix}/(?:chat/completions|models|files(?:/parser/sync|/file-[\\w-]+)?)(?:\\?.*)?$`,
            {
              target: provider.baseUrl,
              changeOrigin: true,
              proxyTimeout: 300000,
              rewrite: (url: string) => url.slice(prefix.length),
            },
          ],
        ];
        if (provider.id === "deepseek") {
          entries.unshift([
            `^${prefix}/files(?:/file-[\\w-]+)?$`,
            {
              target: "https://api.deepseek.com",
              changeOrigin: true,
              proxyTimeout: 300000,
              rewrite: (url: string) => url.slice(prefix.length),
            },
          ]);
        }
        return entries;
      })
    ),
  },
  build: {
    outDir: "dist",
    sourcemap: false,
    target: "es2020",
    rollupOptions: {
      output: {
        manualChunks: {
          "react-vendor": ["react", "react-dom"],
          "markdown-core": [
            "react-markdown",
            "remark-gfm",
            "rehype-raw",
            "rehype-sanitize",
            "marked",
          ],
          "math-vendor": ["remark-math", "rehype-katex", "katex"],
          "highlight-vendor": ["react-syntax-highlighter"],
        },
      },
    },
  },
});
