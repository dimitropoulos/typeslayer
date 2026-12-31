import type { FeedbackEnv } from "./env.ts";
import { answer, receive, Refusal } from "./receive.ts";

export default {
  fetch: (request, env) =>
    answer(async () => {
      if (new URL(request.url).pathname !== "/") {
        throw new Refusal(404, "Not found");
      }
      if (request.method !== "POST") {
        throw new Refusal(405, "This is where TypeSlayer sends feedback to.");
      }
      // Browsers send this along. The form on the website has its own Worker, so no website has
      // anything to do here.
      if (request.headers.has("origin")) {
        throw new Refusal(403, "This is only for TypeSlayer itself.");
      }
      return receive(request, env);
    }),
} satisfies ExportedHandler<FeedbackEnv>;
