import {
  type FailureKind,
  type NewFailure,
  type Outcomes,
  RELEASE_STEPS,
  type Release,
  type ReleaseStats,
  type ReleaseStep,
} from "../shared/api";
import {
  classifyTraceFailure,
  countFailures,
  simplifyReason,
} from "../shared/failure-kinds";
import type { Env } from "./env";

const STEPS = Object.keys(RELEASE_STEPS) as ReleaseStep[];

/** With fewer sessions than this, a few unlucky ones say nothing about a version */
const MIN_SESSIONS = 20;
/** How much more often it has to fail before anybody should look at it */
const MIN_DIFFERENCE = 0.05;
/** How many standard errors it's away from the version before it. Beyond this it's a coincidence once in 200 times. */
const MIN_CERTAINTY = 2.58;

const parse = (version: string) => version.split(/[.-]/).map(Number);

/** The newest first */
export const compareVersions = (a: string, b: string) => {
  const [first, second] = [parse(a), parse(b)];
  for (let i = 0; i < 3; i++) {
    const difference = (second[i] || 0) - (first[i] || 0);
    if (difference !== 0) {
      return difference;
    }
  }
  return 0;
};

/** Whether it fails so much more often that it can't be a coincidence */
export const isWorse = (now: Outcomes, before: Outcomes) => {
  const total = now.success + now.fail;
  const totalBefore = before.success + before.fail;
  if (total < MIN_SESSIONS || totalBefore < MIN_SESSIONS) {
    return false;
  }
  const difference = now.fail / total - before.fail / totalBefore;
  const share = (now.fail + before.fail) / (total + totalBefore);
  const error = Math.sqrt(share * (1 - share) * (1 / total + 1 / totalBefore));
  return difference > MIN_DIFFERENCE && difference > error * MIN_CERTAINTY;
};

/** Launches that failed are only known for the versions after 0.3.0 */
const isKnown = (step: ReleaseStep, version: string) =>
  step !== "app_started" || compareVersions(version, "0.3.0") < 0;

const stepOf = (name: string) =>
  STEPS.find(step => name === `${step}_fail`) ?? "app_started";

export const getReleases = async ({
  env,
  since,
}: {
  env: Env;
  since: number;
}): Promise<ReleaseStats> => {
  const [sessions, failures] = await Promise.all([
    // somebody who tries again ten times still counts once
    env.DB.prepare(
      `SELECT version, step, min(first) AS first, sum(failed = 0) AS success, sum(failed) AS fail FROM (
         SELECT version, session_id, min(timestamp) AS first,
           replace(replace(name, '_success', ''), '_fail', '') AS step,
           max(name LIKE '%\\_fail' ESCAPE '\\') AS failed
         FROM events WHERE timestamp >= ? AND version IS NOT NULL
         GROUP BY version, session_id, step
       ) GROUP BY version, step`,
    )
      .bind(since)
      .all<{ version: string; step: string; first: number } & Outcomes>(),
    env.DB.prepare(
      `SELECT id, name, version,
         data ->> '$.reason' AS reason,
         substr(coalesce(data ->> '$.stdout', ''), 1, 1500) AS stdout,
         substr(coalesce(data ->> '$.stderr', ''), 1, 1500) AS stderr
       FROM events
       WHERE name LIKE '%\\_fail' ESCAPE '\\' AND timestamp >= ? AND version IS NOT NULL
       ORDER BY timestamp DESC, id DESC`,
    )
      .bind(since)
      .all<{
        id: number;
        name: NewFailure["name"];
        version: string;
        reason: string | null;
        stdout: string;
        stderr: string;
      }>(),
  ]);

  const versions = [
    ...new Set(sessions.results.map(({ version }) => version)),
  ].sort(compareVersions);
  const outcomesOf = (version: string, step: ReleaseStep) => {
    const row = sessions.results.find(
      row => row.version === version && row.step === step,
    );
    return row && isKnown(step, version)
      ? { success: row.success, fail: row.fail }
      : null;
  };
  const releases = versions.map((version, index): Release => {
    const steps = STEPS.map(step => {
      const outcomes = outcomesOf(version, step);
      // the last one that enough people used, because nearly nobody has the ones that were replaced the same day
      const before = versions
        .slice(index + 1)
        .map(version => outcomesOf(version, step))
        .find(before => before && before.success + before.fail >= MIN_SESSIONS);
      return [
        step,
        outcomes && {
          ...outcomes,
          isWorse: before ? isWorse(outcomes, before) : false,
        },
      ];
    });
    return {
      version,
      firstSeen: Math.min(
        ...sessions.results
          .filter(row => row.version === version)
          .map(({ first }) => first),
      ),
      steps: Object.fromEntries(steps),
    };
  });

  const labeled = failures.results.map(
    ({ id, name, version, reason, stdout, stderr }) => ({
      id,
      name,
      version,
      label: `${RELEASE_STEPS[stepOf(name)]}: ${
        name === "generate_trace_fail"
          ? classifyTraceFailure(stdout, stderr)
          : simplifyReason(reason || "No reason given")
      }`,
    }),
  );
  const [newest] = versions;
  const known = new Set(
    labeled
      .filter(({ version }) => version !== newest)
      .map(({ label }) => label),
  );
  const fresh = labeled.filter(
    ({ version, label }) => version === newest && !known.has(label),
  );
  const nameOf = new Map(fresh.map(({ id, name }) => [id, name]));
  return {
    releases,
    // with only one version, everything would be new
    newFailures:
      versions.length < 2
        ? []
        : countFailures(fresh).flatMap((kind: FailureKind) => {
            const name = nameOf.get(kind.latestId);
            return name ? [{ ...kind, name }] : [];
          }),
  };
};
