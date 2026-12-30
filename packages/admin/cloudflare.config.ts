import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./worker/index.ts" with { type: "cf-worker" };

/** The Cloudflare Access application in front of this site. It's not a secret. */
const AUDIENCE =
  "2d1aa0075bd29fcc4229d4e1f30e6748cfbe5c7926e30d3444f3b2730805d28c";

/** The one in front of the previews. It has the same policy. */
const PREVIEW_AUDIENCE =
  "531d33b255f974321386de4aa93aeb326dc0b2b48b3c49f1755a52b3bb6cab33";

export default defineConfig(({ isPreview }) => ({
  accountId: "e1e688c40fb67f44eda57c81b1eeea5e",
  worker: {
    name: "typeslayer-admin",
    entrypoint,
    compatibilityDate: "2026-12-28",
    // Cloudflare Access protects this domain and the previews, and nothing else. So the Worker can't
    // have any other address.
    domains: [
      "admin.typeslayer.dev",
      // the previews, for example 41.pr.admin.typeslayer.dev for pull request 41
      {
        hostname: "pr.admin.typeslayer.dev",
        production: false,
        previews: true,
      },
    ],
    workersDev: false,
    previewUrls: false,
    assets: {
      notFoundHandling: "single-page-application",
      runWorkerFirst: ["/api/*"],
    },
    env: {
      ACCESS_AUDIENCE: bindings.text(isPreview ? PREVIEW_AUDIENCE : AUDIENCE),
      DB: bindings.d1({
        name: "typeslayer",
        id: "596c57a4-d75a-4fd4-8586-984daeb0d9e5",
        // there's no local copy of the events
        dev: { remote: true },
      }),
      // Locally this is a separate and empty one, and all previews share another one. So trying
      // things out can't lock anybody out.
      PEOPLE: isPreview
        ? bindings.d1({
            name: "typeslayer-admin-preview",
            id: "2c1e4217-ee43-4025-b780-bbd6d623feab",
          })
        : bindings.d1({
            name: "typeslayer-admin",
            id: "a66088af-8f3c-4ce7-b1bd-c57096555f68",
          }),
      // Where `packages/feedback` puts what it receives. The same goes for these two.
      FEEDBACK: isPreview
        ? bindings.d1({
            name: "typeslayer-feedback-preview",
            id: "5c293188-98f1-442e-a02e-bca818552c27",
          })
        : bindings.d1({
            name: "typeslayer-feedback",
            id: "d1e8e916-ee3f-45ba-9537-853a2a5c72ce",
          }),
      // Where the website counts who looks at it. To see the ones of its previews in `cf dev`, set PREVIEW_VISITS.
      VISITS:
        isPreview || process.env.PREVIEW_VISITS
          ? bindings.d1({
              name: "typeslayer-website-preview",
              id: "e00eb977-00fa-4fac-a885-e411f103d06f",
              dev: { remote: true },
            })
          : bindings.d1({
              name: "typeslayer-website",
              id: "25fbf09c-c797-4ff0-972b-54ae8d115b90",
              dev: { remote: true },
            }),
      BUG_REPORTS: bindings.kv({
        id: isPreview
          ? "1f8efb32368f4ba784a94a0005984c46"
          : "d51f01aef41243aab1a7d982fe1fa194",
      }),
    },
    // Who you are in `cf dev`
    access: {
      dev: {
        aud: AUDIENCE,
        identity: { email: process.env.ADMIN_AS ?? "you@example.com" },
      },
    },
  },
}));
