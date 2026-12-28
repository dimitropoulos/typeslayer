import { createRemoteJWKSet, errors, jwtVerify } from "jose";
import type { Me } from "../shared/api";
import type { Env } from "./env";

const TEAM = "https://typeslayer.cloudflareaccess.com";

const keys = createRemoteJWKSet(new URL(`${TEAM}/cdn-cgi/access/certs`));

export const normalizeEmail = (email: unknown) =>
  typeof email === "string" ? email.trim().toLowerCase() : "";

/** `cf dev` has this, with the identity from `cloudflare.config.ts` */
interface SimulatedAccess {
  aud: string;
  getIdentity: () => Promise<{ email?: string } | undefined>;
}

/**
 * The address somebody signed in with. Cloudflare Access already checked that, but we don't take
 * its word for it: if Access ever gets misconfigured, the site has to close and not open.
 */
export const signedInEmail = async (
  request: Request,
  { ACCESS_AUDIENCE }: Env,
  ctx: ExecutionContext,
): Promise<string | null> => {
  const token = request.headers.get("cf-access-jwt-assertion");
  if (token) {
    try {
      const { payload } = await jwtVerify(token, keys, {
        issuer: TEAM,
        audience: ACCESS_AUDIENCE,
        algorithms: ["RS256"],
      });
      return normalizeEmail(payload.email) || null;
    } catch (error) {
      if (error instanceof errors.JOSEError) {
        return null;
      }
      throw error;
    }
  }

  const { access } = ctx as { access?: SimulatedAccess };
  if (access?.aud !== ACCESS_AUDIENCE) {
    return null;
  }
  const identity = await access.getIdentity();
  return normalizeEmail(identity?.email) || null;
};

const HOUR = 60 * 60 * 1000;

/** `null` if they're not on the list, even if Access let them through */
export const findMe = async (env: Env, email: string): Promise<Me | null> => {
  const find = () =>
    env.PEOPLE.prepare(
      "SELECT role, name, picture, last_seen_at FROM people WHERE email = ?",
    )
      .bind(email)
      .first<Omit<Me, "email"> & { last_seen_at: number | null }>();

  const now = Date.now();
  let row = await find();
  if (!row) {
    // The very first one to sign in becomes the owner. There's always an owner after that.
    const { meta } = await env.PEOPLE.prepare(
      `INSERT INTO people (email, role, added_at)
       SELECT ?, 'owner', ? WHERE NOT EXISTS (SELECT 1 FROM people)`,
    )
      .bind(email, now)
      .run();
    row = meta.changes > 0 ? await find() : null;
  }
  if (!row) {
    return null;
  }

  if (now - (row.last_seen_at ?? 0) > HOUR) {
    await env.PEOPLE.prepare(
      "UPDATE people SET last_seen_at = ? WHERE email = ?",
    )
      .bind(now, email)
      .run();
  }
  const { role, name, picture } = row;
  return { email, role, name, picture };
};
