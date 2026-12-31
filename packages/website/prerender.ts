import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import react from "@vitejs/plugin-react";
import { build, type Plugin } from "vite";

/**
 * Makes an HTML file for every page while the site is built. Everybody sees the text right away, also search engines and
 * agents, and React only has to bring it to life.
 */
export const prerender = (): Plugin => {
  let root = "";

  return {
    name: "prerender",
    apply: "build",
    enforce: "post",
    applyToEnvironment: environment => environment.name === "client",
    configResolved: config => {
      root = config.root;
    },
    async generateBundle(_options, bundle) {
      const template = bundle["index.html"];
      if (template?.type !== "asset") {
        throw new Error("There's no index.html to put the pages in");
      }
      const html = String(template.source);

      const directory = join(tmpdir(), `typeslayer-website-${process.pid}`);
      await build({
        root,
        configFile: false,
        logLevel: "warn",
        plugins: [react()],
        build: {
          ssr: "src/render.tsx",
          outDir: directory,
          rollupOptions: { output: { entryFileNames: "render.mjs" } },
        },
        // so that it doesn't need any of the packages next to it
        ssr: { noExternal: true },
      });
      try {
        const { llmsTxt, renderPages, sitemap } = (await import(
          pathToFileURL(join(directory, "render.mjs")).href
        )) as typeof import("./src/render");

        for (const { fileName, head, body } of renderPages()) {
          const source = html
            .replace("<!--head-->", () => head)
            .replace("<!--body-->", () => body);
          if (fileName === "index.html") {
            template.source = source;
          } else {
            this.emitFile({ type: "asset", fileName, source });
          }
        }
        for (const [fileName, source] of [
          ["sitemap.xml", sitemap()],
          ["llms.txt", llmsTxt()],
        ]) {
          this.emitFile({ type: "asset", fileName, source });
        }
      } finally {
        rmSync(directory, { recursive: true, force: true });
      }
    },
  };
};
