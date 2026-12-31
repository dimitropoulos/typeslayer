import {
  isAudience,
  isEventName,
  isFeedbackFilter,
  isRange,
  isSource,
  isTool,
  readFilters,
} from "../shared/api";
import { findMe, signedInEmail } from "./auth";
import type { Env } from "./env";
import { getCounts, getEvent, listEvents } from "./events";
import {
  changeFeedback,
  countFeedback,
  deleteFeedback,
  getReport,
  listFeedback,
} from "./feedback";
import { HttpError, json } from "./http";
import {
  addPerson,
  changeRole,
  getPeople,
  removePerson,
  saveProfile,
  syncPeople,
} from "./people";
import { getStats, isStatsPage } from "./stats";
import { getVisits, isVisitPage, listViews } from "./visits";

const readBody = async (request: Request): Promise<unknown> => {
  try {
    return await request.json();
  } catch {
    throw new HttpError(400, "That's not JSON.");
  }
};

const decode = (part: string) => {
  try {
    return decodeURIComponent(part);
  } catch {
    throw new HttpError(400, "That's not a valid address.");
  }
};

const readSource = (searchParams: URLSearchParams) => {
  const source = searchParams.get("source");
  if (source !== null && !isSource(source)) {
    throw new HttpError(400, "That's not a source.");
  }
  return source;
};

const handle = async (request: Request, env: Env, ctx: ExecutionContext) => {
  const email = await signedInEmail(request, env, ctx);
  if (!email) {
    throw new HttpError(403, "Sign in through Cloudflare Access to see this.");
  }
  const me = await findMe(env, email);
  if (!me) {
    throw new HttpError(403, `${email} isn't on the list of people.`);
  }

  // No other website can make somebody's browser change things here
  const isRead = request.method === "GET";
  if (!isRead && request.headers.get("sec-fetch-site") !== "same-origin") {
    throw new HttpError(403, "That didn't come from this site.");
  }

  const { pathname, searchParams } = new URL(request.url);
  const [area, first, second, ...rest] = pathname
    .replace(/^\/api\//, "")
    .split("/")
    .map(decode);
  const route = `${request.method} ${area}`;

  if (rest.length > 0) {
    throw new HttpError(404, "Not found");
  }

  if (area === "me" && first === undefined) {
    if (isRead) {
      return json(me);
    }
    if (request.method === "PUT") {
      return json(await saveProfile(env, me, await readBody(request)));
    }
  }

  if (route === "GET counts" && first === undefined) {
    return json(await getCounts(env));
  }

  if (route === "GET stats" && isStatsPage(first) && second === undefined) {
    const range = searchParams.get("range") ?? "all";
    if (!isRange(range)) {
      throw new HttpError(400, "That's not a range.");
    }
    return json(await getStats(env, first, range, readSource(searchParams)));
  }

  if (route === "GET website" && second === undefined) {
    const range = searchParams.get("range") ?? "30d";
    if (!isRange(range)) {
      throw new HttpError(400, "That's not a range.");
    }
    const filters = readFilters(Object.fromEntries(searchParams));
    if (first === "views") {
      const audience = searchParams.get("audience") ?? "people";
      if (!isAudience(audience)) {
        throw new HttpError(400, "That's not an audience.");
      }
      const before = searchParams.get("before");
      return json(await listViews(env, range, filters, audience, before));
    }
    if (isVisitPage(first)) {
      return json(await getVisits(env, first, range, filters));
    }
  }

  if (route === "GET events" && first !== undefined && isEventName(first)) {
    if (second === undefined) {
      const search = searchParams.get("search") ?? "";
      const before = searchParams.get("before");
      const tool = searchParams.get("tool");
      if (tool !== null && !isTool(tool)) {
        throw new HttpError(400, "That's not a tool.");
      }
      const source = readSource(searchParams);
      return json(await listEvents(env, first, search, before, tool, source));
    }
    if (/^\d+$/.test(second)) {
      return json(await getEvent(env, first, Number(second)));
    }
  }

  if (area === "feedback") {
    if (isRead && first === undefined) {
      const filter = searchParams.get("filter") ?? "open";
      if (!isFeedbackFilter(filter)) {
        throw new HttpError(400, "That's not a filter.");
      }
      return json(await listFeedback(env, filter, searchParams.get("before")));
    }
    if (isRead && first === "counts" && second === undefined) {
      return json(await countFeedback(env));
    }
    if (isRead && first !== undefined && second === "report") {
      return await getReport(env, first);
    }
    if (!isRead && me.role !== "owner") {
      throw new HttpError(403, "Only owners can change or delete feedback.");
    }
    if (first !== undefined && second === undefined) {
      if (request.method === "PUT") {
        await changeFeedback(env, me, first, await readBody(request));
        return json(await countFeedback(env));
      }
      if (request.method === "DELETE") {
        await deleteFeedback(env, first);
        return json(await countFeedback(env));
      }
    }
  }

  if (area === "people" && second === undefined) {
    if (isRead && first === undefined) {
      return json(await getPeople(env, me));
    }
    if (me.role !== "owner") {
      throw new HttpError(403, "Only owners can change who has access.");
    }
    if (request.method === "POST" && first === undefined) {
      return json(await addPerson(env, me, await readBody(request)));
    }
    if (request.method === "POST" && first === "sync") {
      return json(await syncPeople(env));
    }
    if (request.method === "PUT" && first !== undefined) {
      await changeRole(env, first, await readBody(request));
      return json(await getPeople(env, me));
    }
    if (request.method === "DELETE" && first !== undefined) {
      return json(await removePerson(env, first));
    }
  }

  throw new HttpError(404, "Not found");
};

export default {
  async fetch(request, env, ctx) {
    try {
      return await handle(request, env, ctx);
    } catch (error) {
      if (error instanceof HttpError) {
        return json({ error: error.message }, error.status);
      }
      console.error(error);
      return json({ error: "Something went wrong on the server." }, 500);
    }
  },
} satisfies ExportedHandler<Env>;
