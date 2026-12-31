import type { Repository } from "./client";
import { PullRequest } from "./pull-request";
import { BadReport, MAX_TEXT, type Report, readReport } from "./report";

/** What GitHub says about a run of a workflow. There's more in it, and nothing of that matters here. */
export interface Run {
  id: number;
  workflow_id: number;
  name?: string | null;
  html_url: string;
  /** For a pull request it's the last commit of it, and not the merge */
  head_sha: string;
  head_branch: string | null;
  head_repository: { owner: { login: string } } | null;
  event: string;
  /** Always empty if it's from a fork */
  pull_requests: PullRequestReference[];
}

interface PullRequestReference {
  number: number;
  head: { sha: string };
  base: { repo: { id: number } };
}

interface Artifact {
  id: number;
  name: string;
  size_in_bytes: number;
  expired: boolean;
}

interface CheckRun {
  id: number;
  name: string;
  external_id: string | null;
}

export const CHECK = "TypeSlayer";
/** The reports are less than a tenth of that */
const MAX_SIZE = 1_000_000;
/** It's one for each time that the action is in the workflow */
const MAX_REPORTS = 20;
/** GitHub takes this many at once */
const ANNOTATIONS_AT_ONCE = 50;

/** What a check is about, so that it's possible to find the run again */
const toExternalId = ({ workflow_id, id }: Run) => `${workflow_id}:${id}`;

export const readExternalId = (id: string | null | undefined) => {
  const [, workflow, run] = id?.match(/^(\d+):(\d+)$/) ?? [];
  return run ? { workflow: Number(workflow), run: Number(run) } : undefined;
};

const readReports = async (repository: Repository, run: Run) => {
  const { artifacts } = await repository.request<{ artifacts: Artifact[] }>(
    "GET",
    `/actions/runs/${run.id}/artifacts?per_page=100`,
  );
  const latest = new Map<string, Artifact>();
  for (const artifact of artifacts) {
    const { name, expired, id } = artifact;
    // if the job ran again there can be an older one
    if (
      /^typeslayer-[0-9a-f]+\.json$/.test(name) &&
      !expired &&
      id > (latest.get(name)?.id ?? 0)
    ) {
      latest.set(name, artifact);
    }
  }
  const reports: Report[] = [];
  for (const { id, size_in_bytes: size } of [...latest.values()].slice(
    0,
    MAX_REPORTS,
  )) {
    const text =
      size > MAX_SIZE ? undefined : await repository.download(id, MAX_SIZE);
    if (text === undefined) {
      throw new BadReport("it's too large");
    }
    reports.push(readReport(text, repository.name));
  }
  return reports;
};

/** The pull request that this ran for, if this is still about the last commit of it */
const findPullRequest = async (
  repository: Repository,
  repositoryId: number,
  run: Run,
) => {
  if (!/^pull_request(?:_target)?$/.test(run.event)) {
    return undefined;
  }
  const isIt = ({ head, base }: PullRequestReference) =>
    head.sha === run.head_sha && base.repo.id === repositoryId;
  const known = run.pull_requests.find(isIt);
  if (known) {
    // it can be a while ago, if somebody runs it again
    const now = await repository.request<PullRequestReference>(
      "GET",
      `/pulls/${known.number}`,
    );
    return isIt(now) ? now.number : undefined;
  }
  if (!run.head_repository || !run.head_branch) {
    return undefined;
  }
  const head = `${run.head_repository.owner.login}:${run.head_branch}`;
  const found = await repository.request<PullRequestReference[]>(
    "GET",
    `/pulls?state=open&per_page=100&head=${encodeURIComponent(head)}`,
  );
  return found.find(isIt)?.number;
};

const ourChecks = async (
  repository: Repository,
  appId: number,
  { head_sha: sha }: Run,
) => {
  const { check_runs: checks } = await repository.request<{
    check_runs: CheckRun[];
  }>("GET", `/commits/${sha}/check-runs?app_id=${appId}&per_page=100`);
  return checks;
};

interface Result {
  conclusion: "success" | "failure" | "neutral";
  title: string;
  text: string;
  annotations: Report["annotations"];
}

const summarize = (reports: Report[], run: Run): Result => {
  const failed = reports.filter(({ ok }) => !ok);
  const worst =
    failed.find(({ advisory }) => !advisory) ??
    failed[0] ??
    reports.find(({ fine }) => !fine) ??
    reports[0];
  const text = reports.map(({ report }) => report.trim()).join("\n\n");
  return {
    conclusion: failed.some(({ advisory }) => !advisory)
      ? "failure"
      : failed.length > 0
        ? "neutral"
        : "success",
    title: worst.title,
    text:
      text.length <= MAX_TEXT
        ? text
        : `${reports.map(({ title }) => `- ${title}`).join("\n")}\n\n[the reports are here](${run.html_url}), because together they're too long for this.`,
    annotations: reports.flatMap(({ annotations }) => annotations),
  };
};

const writeCheck = async (
  repository: Repository,
  appId: number,
  run: Run,
  { conclusion, title, text, annotations }: Result,
) => {
  const id = toExternalId(run);
  const checks = await ourChecks(repository, appId, run);
  const same = checks.find(
    ({ external_id }) =>
      readExternalId(external_id)?.workflow === run.workflow_id,
  );
  // GitHub only shows the last one of each name
  const name =
    same?.name ??
    (checks.some(check => check.name === CHECK)
      ? `${CHECK} (${run.name ?? run.workflow_id})`
      : CHECK);
  const shown = annotations.flatMap(({ path, line, title, message }) =>
    path
      ? [
          {
            path,
            start_line: line ?? 1,
            end_line: line ?? 1,
            annotation_level: conclusion === "failure" ? "failure" : "warning",
            title,
            message,
          },
        ]
      : [],
  );
  // a new one every time, because the annotations of one that's there stay
  const { id: check } = await repository.request<{ id: number }>(
    "POST",
    "/check-runs",
    {
      name,
      head_sha: run.head_sha,
      external_id: id,
      details_url: run.html_url,
      status: "completed",
      conclusion,
      output: {
        title,
        summary: text,
        annotations: shown.slice(0, ANNOTATIONS_AT_ONCE),
      },
    },
  );
  for (
    let start = ANNOTATIONS_AT_ONCE;
    start < shown.length;
    start += ANNOTATIONS_AT_ONCE
  ) {
    await repository.request("PATCH", `/check-runs/${check}`, {
      output: {
        title,
        summary: text,
        annotations: shown.slice(start, start + ANNOTATIONS_AT_ONCE),
      },
    });
  }
};

/** Puts what TypeSlayer found in a run where people see it */
export const finish = async (
  repository: Repository,
  repositoryId: number,
  appId: number,
  run: Run,
) => {
  let reports: Report[];
  try {
    reports = await readReports(repository, run);
  } catch (error) {
    if (!(error instanceof BadReport)) {
      throw error;
    }
    await writeCheck(repository, appId, run, {
      // not neutral, because that would be a way around it
      conclusion: "failure",
      title: "the report of TypeSlayer can't be read",
      text: `the report that [this run](${run.html_url}) made can't be shown here, because ${error.message}.`,
      annotations: [],
    });
    return "the report can't be read";
  }
  if (reports.length === 0) {
    return "it has nothing to do with TypeSlayer";
  }
  const result = summarize(reports, run);
  await writeCheck(repository, appId, run, result);

  const number = await findPullRequest(repository, repositoryId, run);
  if (number === undefined) {
    return `a check, ${result.conclusion}`;
  }
  const talking = reports.filter(({ comment }) => comment !== "never");
  if (talking.length === 0) {
    return `a check, ${result.conclusion}`;
  }
  const isFine = talking.every(({ fine }) => fine);
  const wanted = isFine
    ? talking.filter(({ comment }) => comment === "always")
    : talking.filter(({ comment, fine }) => !fine || comment === "always");
  await new PullRequest(repository, number, appId).settle(
    run.workflow_id,
    wanted.length > 0 ? summarize(wanted, run).text : undefined,
    isFine,
  );
  return `a check, ${result.conclusion}, and pull request ${number}`;
};

/** The thumbs-up is about what the pull request was before */
export const start = async (
  repository: Repository,
  repositoryId: number,
  appId: number,
  run: Run,
) => {
  const number = await findPullRequest(repository, repositoryId, run);
  if (number === undefined) {
    return "it isn't about a pull request";
  }
  // another workflow can start later for the same commit, because of a label for example
  if ((await ourChecks(repository, appId, run)).length > 0) {
    return "this commit was checked already";
  }
  await new PullRequest(repository, number, appId).withdrawThumbsUp();
  return "there's no thumbs-up until it's checked";
};
