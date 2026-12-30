import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./worker/index.ts" with { type: "cf-worker" };

export default defineConfig({
  accountId: "e1e688c40fb67f44eda57c81b1eeea5e",
  worker: {
    name: "typeslayer-feedback",
    entrypoint,
    compatibilityDate: "2026-12-28",
    // It's in every version of TypeSlayer that has the `feedback` tool, so it can't change.
    domains: ["feedback.typeslayer.dev"],
    workersDev: false,
    previewUrls: false,
    env: {
      // The admin site has these two as well. The ids of the ones for its previews are only there.
      FEEDBACK: bindings.d1({
        name: "typeslayer-feedback",
        id: "d1e8e916-ee3f-45ba-9537-853a2a5c72ce",
      }),
      BUG_REPORTS: bindings.kv({ id: "d51f01aef41243aab1a7d982fe1fa194" }),
      LIMIT: bindings.rateLimit({
        namespace: "4766",
        simple: { limit: 5, period: 60 },
      }),
    },
  },
});
