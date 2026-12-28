import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./worker.ts" with { type: "cf-worker" };

export default defineConfig({
  accountId: "e1e688c40fb67f44eda57c81b1eeea5e",
  worker: {
    name: "typeslayer-admin",
    entrypoint,
    compatibilityDate: "2026-12-28",
    // Cloudflare Access protects this domain, and only this domain. So the Worker can't have any other address.
    domains: ["admin.typeslayer.dev"],
    workersDev: false,
    previewUrls: false,
    // Opening a page gets the site, even if its path is also one of the API. Only `fetch` gets to the Worker.
    assets: { notFoundHandling: "single-page-application" },
    env: {
      DB: bindings.d1({
        name: "typeslayer",
        id: "596c57a4-d75a-4fd4-8586-984daeb0d9e5",
        // there's no local copy of the events
        dev: { remote: true },
      }),
    },
  },
});
