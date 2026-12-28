import type { AccessState } from "../shared/api";
import { normalizeEmail } from "./auth";
import type { Env } from "./env";

/** The policy "TypeSlayer admins", which decides who Cloudflare Access lets through to this site */
const POLICY_URL =
  "https://api.cloudflare.com/client/v4/accounts/e1e688c40fb67f44eda57c81b1eeea5e/access/policies/fe102fb1-bdf7-4866-a3b7-dccf22be8edc";

type Rule = { email?: { email: string } } & Record<string, unknown>;

interface Policy {
  name: string;
  decision: string;
  include: Rule[];
  exclude?: Rule[];
  require?: Rule[];
  session_duration?: string;
}

const request = async (token: string, init?: RequestInit): Promise<Policy> => {
  const response = await fetch(POLICY_URL, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
  });
  const body = await response
    .json<{ result: Policy | null; errors?: { message: string }[] }>()
    .catch(() => null);
  if (!response.ok || !body?.result) {
    const reason = body?.errors?.map(({ message }) => message).join(", ");
    throw new Error(reason || `Cloudflare answered with ${response.status}`);
  }
  return body.result;
};

const emailsOf = (policy: Policy) =>
  policy.include.flatMap(rule =>
    rule.email ? [normalizeEmail(rule.email.email)] : [],
  );

/** Only replaces the addresses, so any other rule that somebody made in the dashboard stays */
export const withEmails = (policy: Policy, emails: string[]): Policy => ({
  name: policy.name,
  decision: policy.decision,
  include: [
    ...policy.include.filter(rule => !rule.email),
    ...emails.map(email => ({ email: { email } })),
  ],
  exclude: policy.exclude ?? [],
  require: policy.require ?? [],
  ...(policy.session_duration && { session_duration: policy.session_duration }),
});

export const compareEmails = (
  people: string[],
  allowed: string[],
): AccessState => {
  const missing = people.filter(email => !allowed.includes(email));
  const extra = allowed.filter(email => !people.includes(email));
  return missing.length + extra.length === 0
    ? { kind: "same" }
    : { kind: "different", missing, extra };
};

const attempt = async (
  env: Env,
  run: (token: string) => Promise<AccessState>,
): Promise<AccessState> => {
  if (!env.ACCESS_API_TOKEN) {
    return { kind: "manual" };
  }
  try {
    return await run(env.ACCESS_API_TOKEN);
  } catch (error) {
    console.error("Cloudflare Access:", error);
    return {
      kind: "failed",
      message: error instanceof Error ? error.message : String(error),
    };
  }
};

export const checkAccess = (env: Env, people: string[]) =>
  attempt(env, async token =>
    compareEmails(people, emailsOf(await request(token))),
  );

export const updateAccess = (env: Env, people: string[]) =>
  attempt(env, async token => {
    const policy = withEmails(await request(token), people);
    const updated = await request(token, {
      method: "PUT",
      body: JSON.stringify(policy),
    });
    return compareEmails(people, emailsOf(updated));
  });
