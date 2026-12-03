import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
import { AI_PROVIDER_PRESETS } from "./src/utils/aiClient";

export default defineConfig({
  plugins: [react()],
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
    proxy: Object.fromEntries(
      AI_PROVIDER_PRESETS.filter(provider => provider.baseUrl).map(provider => {
        const prefix = `/api/ai/${provider.id}`;
        return [
          `^${prefix}/(?:chat/completions|models)(?:\\?.*)?$`,
          {
            target: provider.baseUrl,
            changeOrigin: true,
            rewrite: (url: string) => url.slice(prefix.length),
          },
        ];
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
