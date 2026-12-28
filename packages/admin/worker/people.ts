import {
  isRole,
  MAX_NAME_LENGTH,
  MAX_PICTURE_LENGTH,
  type Me,
  type PeopleResponse,
  type Person,
  PICTURE_PREFIX,
  type Profile,
} from "../shared/api";
import { checkAccess, updateAccess } from "./access-policy";
import { normalizeEmail } from "./auth";
import type { Env } from "./env";
import { HttpError } from "./http";

const listPeople = async (env: Env): Promise<Person[]> => {
  const { results } = await env.PEOPLE.prepare(
    `SELECT email, role, name, picture, added_at AS addedAt, added_by AS addedBy, last_seen_at AS lastSeenAt
     FROM people ORDER BY added_at, email`,
  ).all<Person>();
  return results;
};

const emails = (people: Person[]) => people.map(({ email }) => email);

export const getPeople = async (env: Env, me: Me): Promise<PeopleResponse> => {
  const people = await listPeople(env);
  return {
    people,
    access: me.role === "owner" ? await checkAccess(env, emails(people)) : null,
  };
};

/** Makes Access let in exactly the people on the list */
export const syncPeople = async (env: Env): Promise<PeopleResponse> => {
  const people = await listPeople(env);
  return { people, access: await updateAccess(env, emails(people)) };
};

export const isPicture = (picture: string) =>
  picture === "" ||
  (picture.length <= MAX_PICTURE_LENGTH &&
    picture.startsWith(`${PICTURE_PREFIX}/9j/`) &&
    /^[A-Za-z0-9+/]+=*$/.test(picture.slice(PICTURE_PREFIX.length)));

/** Everybody can change their own name and picture */
export const saveProfile = async (
  env: Env,
  me: Me,
  body: unknown,
): Promise<Me> => {
  const { name, picture } = (body ?? {}) as Partial<Profile>;
  if (typeof name !== "string" || name.trim().length > MAX_NAME_LENGTH) {
    throw new HttpError(
      400,
      `A name can have at most ${MAX_NAME_LENGTH} letters.`,
    );
  }
  if (typeof picture !== "string" || !isPicture(picture)) {
    throw new HttpError(400, "That picture doesn't work. Try another one.");
  }
  await env.PEOPLE.prepare(
    "UPDATE people SET name = ?, picture = ? WHERE email = ?",
  )
    .bind(name.trim(), picture, me.email)
    .run();
  return { ...me, name: name.trim(), picture };
};

const LAST_OWNER = "There has to be at least one owner.";
/** With the email as `?1` */
const ANOTHER_OWNER =
  "EXISTS (SELECT 1 FROM people WHERE role = 'owner' AND email <> ?1)";

const assertExists = async (env: Env, email: string) => {
  const row = await env.PEOPLE.prepare("SELECT 1 FROM people WHERE email = ?")
    .bind(email)
    .first();
  if (!row) {
    throw new HttpError(404, `${email} isn't on the list.`);
  }
};

const readRole = (body: unknown) => {
  const role = (body as { role?: unknown } | null)?.role;
  if (!isRole(role)) {
    throw new HttpError(400, "That's not a role.");
  }
  return role;
};

export const addPerson = async (env: Env, me: Me, body: unknown) => {
  const email = normalizeEmail((body as { email?: unknown } | null)?.email);
  if (
    email.length > 254 ||
    !/^[^\s@"<>]+@[^\s@"<>]+\.[^\s@"<>]+$/.test(email)
  ) {
    throw new HttpError(400, "That doesn't look like an email address.");
  }
  const { meta } = await env.PEOPLE.prepare(
    `INSERT INTO people (email, role, added_at, added_by) VALUES (?, ?, ?, ?)
     ON CONFLICT DO NOTHING`,
  )
    .bind(email, readRole(body), Date.now(), me.email)
    .run();
  if (meta.changes === 0) {
    throw new HttpError(409, `${email} is already on the list.`);
  }
  return syncPeople(env);
};

export const changeRole = async (env: Env, email: string, body: unknown) => {
  await assertExists(env, email);
  const { meta } = await env.PEOPLE.prepare(
    `UPDATE people SET role = ?2 WHERE email = ?1 AND (?2 = 'owner' OR ${ANOTHER_OWNER})`,
  )
    .bind(email, readRole(body))
    .run();
  if (meta.changes === 0) {
    throw new HttpError(409, LAST_OWNER);
  }
};

export const removePerson = async (env: Env, email: string) => {
  await assertExists(env, email);
  const { meta } = await env.PEOPLE.prepare(
    `DELETE FROM people WHERE email = ?1 AND ${ANOTHER_OWNER}`,
  )
    .bind(email)
    .run();
  if (meta.changes === 0) {
    throw new HttpError(409, LAST_OWNER);
  }
  return syncPeople(env);
};
