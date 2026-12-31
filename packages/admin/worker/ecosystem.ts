import type { EcosystemStats, Tally } from "../shared/api";
import type { Env } from "./env";
import { spreadOf } from "./numbers";
import { compareVersions } from "./releases";

/** Nearly every project has it, and nothing is wrong then. The app and `check` don't count it either. */
const NORMAL_LIMIT = "recursiveTypeRelatedTo";

interface Row {
  hotspots: number | null;
  duplicates: number | null;
  limits: string | null;
  typescript: string | null;
  typeCount: number | null;
  duplicatePackages: string | null;
  packages: string | null;
}

/** It's what somebody sent, so it can be anything */
const parse = <T>(json: string | null): T | null => {
  try {
    return json === null ? null : (JSON.parse(json) as T);
  } catch {
    return null;
  }
};

const tally = (labels: string[]): Tally[] => {
  const counts = new Map<string, number>();
  for (const label of labels) {
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return [...counts]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
};

export const getEcosystem = async ({
  env,
  since,
}: {
  env: Env;
  since: number;
}): Promise<EcosystemStats> => {
  // Every project counts once, with its last trace: SQLite takes the other columns from the row with `max(timestamp)`.
  // These events don't have the project themselves, but the trace of the same session does.
  const { results } = await env.DB.prepare(
    `SELECT hotspots, duplicates, limits, typescript, typeCount, duplicatePackages, packages FROM (
       SELECT max(timestamp),
         data ->> '$.totalHotspots' AS hotspots,
         data ->> '$.totalDuplicatePackages' AS duplicates,
         data -> '$.depthLimitCounts' AS limits,
         data ->> '$.typescriptVersion' AS typescript,
         data ->> '$.typeCount' AS typeCount,
         data -> '$.duplicatePackages' AS duplicatePackages,
         data -> '$.packagesWithMostTypes' AS packages,
         coalesce((SELECT traces.data ->> '$.projectRoot' FROM events AS traces
           WHERE traces.session_id = events.session_id AND traces.name = 'generate_trace_success'
           LIMIT 1), session_id) AS project
       FROM events WHERE name = 'analyze_trace_success' AND timestamp >= ?
       GROUP BY project
     )`,
  )
    .bind(since)
    .all<Row>();

  const projects = results.map(row => {
    const limits = parse<Record<string, number>>(row.limits) ?? {};
    return {
      hasHotspots: (row.hotspots ?? 0) > 0,
      hasDuplicates: (row.duplicates ?? 0) > 0,
      limits: Object.keys(limits)
        .filter(limit => limits[limit] > 0)
        .map(limit => limit.replace("_DepthLimit", "")),
      typescript: row.typescript,
      typeCount: row.typeCount ?? 0,
      duplicatePackages: parse<Record<string, number>>(row.duplicatePackages),
      packages: parse<{ name: string; types: number }[]>(row.packages),
    };
  });
  type Project = (typeof projects)[number];

  const countsOf = (projects: Project[]) => ({
    projects: projects.length,
    withLimit: projects.filter(({ limits }) =>
      limits.some(limit => limit !== NORMAL_LIMIT),
    ).length,
    withHotspots: projects.filter(({ hasHotspots }) => hasHotspots).length,
    withDuplicates: projects.filter(({ hasDuplicates }) => hasDuplicates)
      .length,
  });

  const withNames = projects.filter(({ packages }) => packages !== null);
  const shares = new Map<string, number[]>();
  for (const { packages, typeCount } of withNames) {
    for (const { name, types } of packages ?? []) {
      if (typeCount > 0) {
        shares.set(name, [...(shares.get(name) ?? []), types / typeCount]);
      }
    }
  }

  const versions = [
    ...new Set(projects.flatMap(({ typescript }) => typescript ?? [])),
  ].sort(compareVersions);
  return {
    ...countsOf(projects),
    limits: tally(projects.flatMap(({ limits }) => limits)),
    withNames: withNames.length,
    duplicatePackages: tally(
      withNames.flatMap(({ duplicatePackages }) =>
        Object.keys(duplicatePackages ?? {}),
      ),
    ),
    packages: [...shares]
      .map(([name, values]) => ({
        name,
        projects: values.length,
        share: spreadOf(values)?.median ?? 0,
      }))
      .sort((a, b) => b.projects - a.projects || b.share - a.share)
      .slice(0, 25),
    typescript: versions.map(version => ({
      version,
      ...countsOf(projects.filter(({ typescript }) => typescript === version)),
    })),
  };
};
