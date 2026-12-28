import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./worker/index.ts" with { type: "cf-worker" };

/** The Cloudflare Access application in front of this site. It's not a secret. */
const AUDIENCE =
  "2d1aa0075bd29fcc4229d4e1f30e6748cfbe5c7926e30d3444f3b2730805d28c";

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
    assets: {
      notFoundHandling: "single-page-application",
      runWorkerFirst: ["/api/*"],
    },
    env: {
      ACCESS_AUDIENCE: bindings.text(AUDIENCE),
      DB: bindings.d1({
        name: "typeslayer",
        id: "596c57a4-d75a-4fd4-8586-984daeb0d9e5",
        // there's no local copy of the events
        dev: { remote: true },
      }),
      // Locally this is a separate and empty one, so trying things out can't lock anybody out
      PEOPLE: bindings.d1({
        name: "typeslayer-admin",
        id: "a66088af-8f3c-4ce7-b1bd-c57096555f68",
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
});
