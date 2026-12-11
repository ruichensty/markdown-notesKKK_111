import { createReadStream, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import type { Plugin } from "vite";

const runtimeFiles = [
  "pyodide.js",
  "pyodide.asm.js",
  "pyodide.asm.wasm",
  "python_stdlib.zip",
  "pyodide-lock.json",
];
const runtimeDirectory = path.dirname(createRequire(import.meta.url).resolve("pyodide"));

export function pythonRuntimePlugin(): Plugin {
  return {
    name: "local-python-runtime",
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const pathname = new URL(request.url ?? "/", "http://localhost").pathname;
        if (!pathname.startsWith("/python-runtime/")) return next();
        const filename = pathname.slice("/python-runtime/".length);
        if (!runtimeFiles.includes(filename)) {
          response.statusCode = 404;
          response.end();
          return;
        }
        response.setHeader("Access-Control-Allow-Origin", "*");
        response.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
        response.setHeader(
          "Content-Type",
          filename.endsWith(".js")
            ? "text/javascript"
            : filename.endsWith(".wasm")
              ? "application/wasm"
              : filename.endsWith(".json")
                ? "application/json"
                : "application/zip"
        );
        response.setHeader("Cache-Control", "public, max-age=3600");
        createReadStream(path.join(runtimeDirectory, filename))
          .on("error", () => {
            response.statusCode = 500;
            response.end();
          })
          .pipe(response);
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use((request, response, next) => {
        if (
          new URL(request.url ?? "/", "http://localhost").pathname.startsWith("/python-runtime/")
        ) {
          response.setHeader("Access-Control-Allow-Origin", "*");
          response.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
        }
        next();
      });
    },
    generateBundle() {
      for (const filename of runtimeFiles)
        this.emitFile({
          type: "asset",
          fileName: `python-runtime/${filename}`,
          source: readFileSync(path.join(runtimeDirectory, filename)),
        });
    },
  };
}
