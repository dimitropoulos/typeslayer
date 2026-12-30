import { defineConfig } from "cf/config";

/** Only static files, so there's no code to run for a visit */
export default defineConfig({
  accountId: "e1e688c40fb67f44eda57c81b1eeea5e",
  worker: {
    name: "typeslayer-website",
    compatibilityDate: "2026-12-28",
    domains: [
      "typeslayer.dev",
      // the previews, for example 45.pr.typeslayer.dev for pull request 45
      {
        hostname: "pr.typeslayer.dev",
        production: false,
        previews: true,
      },
    ],
    workersDev: false,
    previewUrls: false,
    assets: {
      htmlHandling: "drop-trailing-slash",
      notFoundHandling: "404-page",
    },
  },
});
