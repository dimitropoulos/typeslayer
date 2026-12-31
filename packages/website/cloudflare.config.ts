import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./worker/index.ts" with { type: "cf-worker" };

/** The previews use the same ones, so that a pull request can try out the GitHub App */
const secret = (secretName: string) =>
  bindings.secretsStoreSecret({
    storeId: "bcd97117409846f792a2c8b5f317cc71",
    secretName,
  });

export default defineConfig(({ isPreview, mode }) => ({
  accountId: "e1e688c40fb67f44eda57c81b1eeea5e",
  worker: {
    name: "typeslayer-website",
    entrypoint,
    compatibilityDate: "2026-12-28",
    domains: [
      "typeslayer.dev",
      // only sends everybody to the one above
      "www.typeslayer.dev",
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
      // in development there's only index.html, and it can show every page
      notFoundHandling:
        mode === "development" ? "single-page-application" : "404-page",
      // The Worker counts who looks at a page. Everything that belongs to a page doesn't need it.
      runWorkerFirst: ["/*", "!/assets/*", "!/*.png", "!/*.ico"],
    },
    env: {
      ASSETS: bindings.assets(),
      // The previews have their own database, so that trying things out doesn't change any numbers. The admin site has
      // these as well.
      VISITS: isPreview
        ? bindings.d1({
            name: "typeslayer-website-preview",
            id: "e00eb977-00fa-4fac-a885-e411f103d06f",
          })
        : bindings.d1({
            name: "typeslayer-website",
            id: "25fbf09c-c797-4ff0-972b-54ae8d115b90",
          }),
      VISIT_LIMIT: bindings.rateLimit({
        namespace: "4767",
        simple: { limit: 60, period: 60 },
      }),
      // What the form on the website sends goes to the same place as what the app sends, see `packages/feedback`.
      FEEDBACK: isPreview
        ? bindings.d1({
            name: "typeslayer-feedback-preview",
            id: "5c293188-98f1-442e-a02e-bca818552c27",
          })
        : bindings.d1({
            name: "typeslayer-feedback",
            id: "d1e8e916-ee3f-45ba-9537-853a2a5c72ce",
          }),
      BUG_REPORTS: bindings.kv({
        id: isPreview
          ? "1f8efb32368f4ba784a94a0005984c46"
          : "d51f01aef41243aab1a7d982fe1fa194",
      }),
      GITHUB_APP_KEY: secret("TYPESLAYER_GITHUB_APP_KEY"),
      GITHUB_WEBHOOK_SECRET: secret("TYPESLAYER_GITHUB_WEBHOOK_SECRET"),
      LIMIT: bindings.rateLimit({
        namespace: isPreview ? "4768" : "4766",
        simple: { limit: 5, period: 60 },
      }),
    },
  },
}));
