import { answer, receive, Refusal } from "@typeslayer/feedback/receive";
import type { Env } from "./env";
import { receiveWebhook } from "./github/webhook";
import { recordView } from "./visits";

const HOST = "typeslayer.dev";

const receiveFeedback = (request: Request, env: Env) =>
  answer(async () => {
    // No other website can send something in somebody's name
    if (
      request.headers.get("origin") !== new URL(request.url).origin ||
      request.headers.get("sec-fetch-site") !== "same-origin"
    ) {
      throw new Refusal(403, "That didn't come from this website.");
    }
    return receive(request, env);
  });

const respond = async (request: Request, env: Env, ctx: ExecutionContext) => {
  const url = new URL(request.url);
  if (url.pathname === "/feedback" && request.method === "POST") {
    return receiveFeedback(request, env);
  }
  if (url.pathname === "/github/webhook" && request.method === "POST") {
    return receiveWebhook(request, env, ctx);
  }
  // so that search engines only know one address
  if (url.host === `www.${HOST}`) {
    url.host = HOST;
    return Response.redirect(url.href, 301);
  }
  const response = await env.ASSETS.fetch(request);
  if (url.host === HOST) {
    return response;
  }
  // and they don't need the previews at all
  const preview = new Response(response.body, response);
  preview.headers.set("X-Robots-Tag", "noindex");
  return preview;
};

export default {
  async fetch(request, env, ctx) {
    const start = Date.now();
    const response = await respond(request, env, ctx);
    // Nobody has to wait for this, and the website works without it
    ctx.waitUntil(
      recordView(request, response, Date.now() - start, env).catch(error =>
        console.error(error),
      ),
    );
    return response;
  },
} satisfies ExportedHandler<Env>;
