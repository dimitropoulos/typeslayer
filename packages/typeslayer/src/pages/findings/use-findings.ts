import {
  useAnalyzeTrace,
  useCompilationFiles,
  useGetAppStats,
  useTreemap,
  useTypeGraphLimitedNodeAndLinkStats,
  useWhy,
  type Why,
} from "../../hooks/tauri-hooks";
import { fileName, formatMicroseconds } from "../../components/utils";
import type { AnalyzeTraceResult } from "../../types/analyze-trace";

export interface Finding {
  title: string;
  /** How much of it there is */
  value: string;
  /** What that means, in one sentence */
  meaning: string;
  isProblem: boolean;
  to: string;
  link: string;
}

/** A file that takes more of the time than this isn't just one of many */
const LARGE_SHARE = 0.2;
const SLOW_FILE = 100_000;

/** Every project with recursive types has these */
export const NORMAL_LIMIT = "recursiveTypeRelatedTo_DepthLimit";

/** With these, the compiler only takes another way. Almost every large project has them, and they were never what's slow. */
const MINOR_LIMITS = new Set([
  NORMAL_LIMIT,
  "traceUnionsOrIntersectionsTooLarge_DepthLimit",
  "typeRelatedToDiscriminatedType_DepthLimit",
  "removeSubtypes_DepthLimit",
]);

export const isMinorLimit = (name: string) => MINOR_LIMITS.has(name);

export const isStandardLibrary = (path: string | undefined) =>
  path !== undefined &&
  /[\\/](typescript|@typescript[\\/][^\\/]+)[\\/]lib[\\/]lib\.[^\\/]*\.d\.ts$/.test(
    path,
  );

/** How many are far ahead of the others, in a list that starts with the largest */
export const countOutliers = (values: number[]) => {
  const MIN_GAP = 1.5;
  const MAX_OUTLIERS = 10;
  const index = values
    .slice(1, MAX_OUTLIERS + 1)
    .findIndex((value, index) => values[index] >= value * MIN_GAP);
  return index === -1 ? 0 : index + 1;
};

export const times = (count: number) =>
  count === 1 ? "once" : `${count.toLocaleString()} times`;

/** Without the minor ones */
export const countLimits = (depthLimits: AnalyzeTraceResult["depthLimits"]) =>
  Object.entries(depthLimits).reduce(
    (total, [name, hits]) => total + (isMinorLimit(name) ? 0 : hits.length),
    0,
  );

/** `instantiateType_DepthLimit` is `instantiate-type-depth-limit` */
const limitRoute = (name: string) =>
  `/findings/${name
    .replace("_", "")
    .replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`)}`;

/** How often the compiler gave up, and where that happened the most */
export const useLimitSummary = () => {
  const { data: analyzeTrace } = useAnalyzeTrace();
  if (!analyzeTrace) {
    return null;
  }
  const [worst] = Object.entries(analyzeTrace.depthLimits)
    .filter(([name]) => !isMinorLimit(name))
    .sort(([, a], [, b]) => b.length - a.length)[0];
  return {
    count: countLimits(analyzeTrace.depthLimits),
    hasMinor: Object.entries(analyzeTrace.depthLimits).some(
      ([name, hits]) => isMinorLimit(name) && hits.length > 0,
    ),
    to: limitRoute(worst),
  };
};

/** What adds up to a lot. Calls of a dependency do that too, but there's rarely something to do about those. */
export const addsUp = (why: Why | undefined) => ({
  data: why?.data ?? [],
  slowCalls: (why?.slowCalls ?? []).filter(
    ({ declared, candidates }) => declared || candidates > 0,
  ),
});

export const useFindings = (): Finding[] => {
  const { data: stats } = useTypeGraphLimitedNodeAndLinkStats();
  const { data: analyzeTrace } = useAnalyzeTrace();
  const limits = useLimitSummary();
  const { data: files } = useTreemap();
  const { data: appStats } = useGetAppStats();
  const { data: why } = useWhy();
  const findings: Finding[] = [];

  if (why && appStats && appStats.typesCount > 0) {
    const [largest] = why.origins.filter(({ kind }) => kind === "package");
    const [magnet] = why.magnets;
    const share = (types: number) =>
      `${((types / appStats.typesCount) * 100).toFixed(0)}%`;
    const [remade] = why.remade;
    const [mapped] = why.mapped;
    if (mapped) {
      findings.push({
        title: "type origins",
        value: `${(mapped.share * 100).toFixed(0)}%`,
        meaning: `of all properties are from ${mapped.name}, a mapped type that's made ${mapped.times.toLocaleString()} times`,
        isProblem: true,
        to: "/findings/type-origins",
        link: "see what to do",
      });
    } else if (!magnet && remade) {
      findings.push({
        title: "type origins",
        value: `${(remade.share * 100).toFixed(0)}%`,
        meaning:
          "of all types are unions that existed already, because objects with a large type are spread",
        isProblem: true,
        to: "/findings/type-origins",
        link: "see what's spread",
      });
    } else if (magnet || largest) {
      findings.push({
        title: "type origins",
        value: magnet?.package
          ? `${(magnet.share * 100).toFixed(0)}%`
          : share(largest?.types ?? 0),
        meaning: magnet?.package
          ? `of all types are from ${magnet.package}, and a lot of different types are compared with its ${magnet.name}`
          : magnet
            ? `of all types are from packages. a lot of different types are compared with ${magnet.name}`
            : `of all types are from ${largest.name}, more than from any other package`,
        isProblem: why.magnets.length > 0,
        to: "/findings/type-origins",
        link: magnet ? "see which lines ask for it" : "see all of them",
      });
    }
  }

  if (analyzeTrace && limits) {
    const hits = limits.count;
    findings.push({
      title: "compiler limits",
      value: hits === 0 ? "none" : times(hits),
      meaning:
        hits === 0
          ? limits.hasMinor
            ? "only some that almost every large project has, and they're rarely slow"
            : "the compiler never gave up on a type"
          : "the compiler gave up on a type. it doesn't always report an error for that",
      isProblem: hits > 0,
      to: hits > 0 ? limits.to : limitRoute("instantiateType_DepthLimit"),
      link: hits > 0 ? "see where" : "see the limits",
    });

    const { hotSpots } = analyzeTrace;
    const { data: allData, slowCalls } = addsUp(why);
    const [data] = allData;
    const [calls] = slowCalls;
    const count = hotSpots.length + allData.length + slowCalls.length;
    findings.push({
      title: "hot spots",
      value: count === 0 ? "none" : count.toLocaleString(),
      meaning:
        hotSpots.length > 0
          ? `the slowest one takes ${formatMicroseconds(hotSpots[0].duration)}`
          : data
            ? `the data in ${fileName(data.path)} takes ${formatMicroseconds(data.ms * 1000)}`
            : calls
              ? `all calls of ${calls.name} together take about ${formatMicroseconds(calls.ms * 1000)}`
              : "no file takes much longer than the others",
      isProblem: count > 0,
      to: "/findings/hot-spots",
      link: count === 0 ? "how it's decided" : "look at the hot spots",
    });
  }

  if (stats) {
    const { nodes } = stats.nodeStats.unionTypes;
    const values = nodes.map(({ value }) => value);
    const outliers = countOutliers(values);
    const costly = new Set(why?.costly);
    const isProblem = nodes.some(
      ({ id, path }) => costly.has(id) && !isStandardLibrary(path),
    );
    findings.push({
      title: "largest union",
      value: (values[0] ?? 0).toLocaleString(),
      meaning:
        outliers > 0 && !isProblem
          ? "members. that's a lot, but comparing it with others doesn't take long"
          : outliers > 0
            ? `${outliers === 1 ? "it's" : `${outliers} of them are`} far ahead: the next one has ${values[outliers].toLocaleString()} members`
            : "members. there's nothing that's far ahead of the others",
      isProblem,
      to: "/findings/source-union-types",
      link: "look at the unions",
    });

    const intersections = stats.nodeStats.intersectionTypes.nodes;
    findings.push({
      title: "largest intersection",
      value: (intersections[0]?.value ?? 0).toLocaleString(),
      meaning:
        "members. they're checked one by one, every time. an interface is only checked once",
      isProblem: intersections.some(
        ({ id, path }) => costly.has(id) && !isStandardLibrary(path),
      ),
      to: "/findings/source-intersection-types",
      link: "look at the intersections",
    });

    const [first, second] =
      stats.linkStats.instantiatedType.byTarget.targetToSources;
    if (first) {
      const [id, sources] = first;
      const path = stats.pathMap[id];
      findings.push({
        title: "most instantiated type",
        value: times(sources.length),
        meaning: `each time is a type of its own.${
          second ? ` the next one has ${second[1].length.toLocaleString()}` : ""
        }`,
        isProblem:
          sources.length >= Math.max(300, (appStats?.typesCount ?? 0) / 50) &&
          !isStandardLibrary(path),
        to: "/findings/target-instantiated-type",
        link: "look at the most used",
      });
    }
  }

  if (files && files.length > 0) {
    const total = files.reduce((sum, { value }) => sum + value, 0);
    const [slowest] = files;
    const share = total > 0 ? slowest.value / total : 0;
    findings.push({
      title: "slowest file",
      value: formatMicroseconds(slowest.value),
      meaning: `${fileName(slowest.path ?? slowest.name)}, with ${(share * 100).toFixed(share < 0.1 ? 1 : 0)}% of the checking time`,
      isProblem: share >= LARGE_SHARE && slowest.value >= SLOW_FILE,
      to: "/treemap",
      link: "open the treemap",
    });
  }

  if (analyzeTrace) {
    const packages = analyzeTrace.duplicatePackages;
    const [twice] = why?.twice ?? [];
    const count = packages.length + (why?.twice.length ?? 0);
    findings.push({
      title: "duplicate packages",
      value: count === 0 ? "none" : count.toLocaleString(),
      meaning: twice
        ? `${fileName(twice.path.replace(/[\\/]src$/, ""))} is there as source code and as declarations`
        : packages.length === 0
          ? "nothing is in there more than once"
          : `${packages
              .slice(0, 3)
              .map(({ name }) => name)
              .join(
                ", ",
              )}${packages.length > 3 ? ", …" : ""}. that rarely takes a noticeable part of the time`,
      // two versions of a package never did in ten large projects, and this does
      isProblem: twice !== undefined,
      to: "/findings/duplicate-packages",
      link: count === 0 ? "what it checks" : "look at the packages",
    });
  }

  return findings.sort((a, b) => Number(b.isProblem) - Number(a.isProblem));
};

export const useProblemCount = () =>
  useFindings().filter(({ isProblem }) => isProblem).length;

/** Whether there's anything to look at yet */
export const useHasOutputs = () => {
  const { data: stats, isLoading } = useGetAppStats();
  return { hasOutputs: (stats?.typesCount ?? 0) > 0, isLoading };
};

export const useTotals = () => {
  const { data: analyzeTrace } = useAnalyzeTrace();
  const { data: stats } = useGetAppStats();
  const { data: files } = useCompilationFiles();
  return {
    elapsed: analyzeTrace?.elapsed,
    types: stats?.typesCount,
    relations: stats?.linksCount,
    files: files?.length,
  };
};
