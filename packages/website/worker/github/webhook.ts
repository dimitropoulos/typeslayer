import type { Env } from "../env";
import { isFromGitHub, Repository } from "./client";
import { finish, type Run, readExternalId, start } from "./run";

/** The app on GitHub. Neither of them is a secret. */
export const APP_ID = 6474486;
const CLIENT_ID = "Iv23li5s5dNIWqCGLGNO";

/** GitHub can send more, but not for anything that this is about */
const MAX_BODY = 5_000_000;
/** GitHub waits for 10 seconds */
const PATIENCE = 8_000;
/** What's in the store until somebody puts the real one there */
const UNSET = "unset";

interface Payload {
  action?: string;
  installation?: { id: number };
  repository?: { id: number; full_name: string };
  workflow_run?: Run;
  check_run?: { external_id: string | null; app: { id: number } | null };
}

/** Somebody has to see this in the list of what GitHub sent */
const say = (status: number, text: string) =>
  new Response(`${text}\n`, { status });

const readSecret = async (secret: SecretsStoreSecret) => {
  try {
    const value = (await secret.get()).trim();
    return value === UNSET ? undefined : value;
  } catch (error) {
    // it isn't there at all, on somebody's own computer for example
    console.error(error);
    return undefined;
  }
};

const work = async (event: string | null, payload: Payload, env: Env) => {
  const {
    action,
    installation,
    repository: place,
    workflow_run: run,
  } = payload;
  const isRun =
    event === "workflow_run" &&
    run !== undefined &&
    (action === "completed" ||
      (action === "requested" && run.event.startsWith("pull_request")));
  const again =
    event === "check_run" &&
    action === "rerequested" &&
    payload.check_run?.app?.id === APP_ID
      ? readExternalId(payload.check_run.external_id)
      : undefined;
  if (!installation || !place || !(isRun || again)) {
    return say(202, "there's nothing to do");
  }

  const key = await readSecret(env.GITHUB_APP_KEY);
  if (!key) {
    return say(503, "the private key isn't there yet");
  }
  const repository = await Repository.open(
    { clientId: CLIENT_ID, key },
    installation.id,
    place,
  );
  if (again) {
    const old = await repository.request<Run>(
      "GET",
      `/actions/runs/${again.run}`,
    );
    return say(200, await finish(repository, place.id, APP_ID, old));
  }
  const handle = action === "completed" ? finish : start;
  return say(200, await handle(repository, place.id, APP_ID, run as Run));
};

/** What GitHub sends to the app. If something goes wrong, then GitHub shows it, and it can be sent again. */
export const receiveWebhook = async (
  request: Request,
  env: Env,
  ctx: Pick<ExecutionContext, "waitUntil">,
) => {
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) {
    return say(413, "that's too large");
  }
  const secret = await readSecret(env.GITHUB_WEBHOOK_SECRET);
  if (!secret) {
    return say(503, "the webhook secret isn't there yet");
  }
  const body = new Uint8Array(await request.arrayBuffer());
  const signature = request.headers.get("x-hub-signature-256");
  if (!(await isFromGitHub(body, signature, secret))) {
    return say(401, "that isn't from GitHub");
  }
  const event = request.headers.get("x-github-event");
  if (event === "ping") {
    return say(200, "it works");
  }
  const working = work(
    event,
    JSON.parse(new TextDecoder().decode(body)) as Payload,
    env,
  ).catch(error => {
    console.error(error);
    return say(500, error instanceof Error ? error.message : "it failed");
  });
  // it can go on after the answer
  ctx.waitUntil(working);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<Response>(resolve => {
    timer = setTimeout(
      () => resolve(say(202, "it takes a bit longer")),
      PATIENCE,
    );
  });
  const response = await Promise.race([working, late]);
  clearTimeout(timer);
  return response;
};
