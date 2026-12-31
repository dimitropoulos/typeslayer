/** What `typeslayer-cli check --github-app` writes. Everything in it can come from a fork, so nothing in it can be trusted. */
export interface Report {
  /** Whether nothing fails */
  ok: boolean;
  /** Whether there's nothing that somebody has to look at */
  fine: boolean;
  /** Whether it's only advice */
  advisory: boolean;
  comment: "problems" | "always" | "never";
  title: string;
  /** In Markdown */
  report: string;
  annotations: Annotation[];
}

export interface Annotation {
  path?: string;
  line?: number;
  title: string;
  message: string;
}

/** Something is wrong with the report. The message says so on the pull request. */
export class BadReport extends Error {}

const FORMAT = 1;
/** GitHub doesn't accept more than 65,536 in one text */
export const MAX_TEXT = 64_000;
const MAX_ANNOTATIONS = 200;
const MAX_MESSAGE = 4_000;

/** It can't be seen, and what's before and after it doesn't belong together anymore */
const NOTHING = "\u200B";

const TAGS =
  /<(?!\/?(?:details|summary|b|sub)>)(?=[a-z/!?])|&(?=[#\w])|@(?!typeslayer\/cli\b)(?=\w)|(?<=\])(?=:)|(?<=\bwww)(?=\.)/gi;

const isAllowed = (url: string, repository: string) =>
  (url.startsWith(`https://github.com/${repository}/blob/`) ||
    /^https:\/\/typeslayer\.dev(?:[/)?#]|$)/.test(url)) &&
  !/\.\.|\\|%2e|%5c/i.test(url);

/**
 * The app says this in its own name. So it can't mention anybody, have a picture or HTML of somebody else, or link to
 * anything but the code of the repository and TypeSlayer. A report that TypeSlayer made never has any other links.
 */
export const clean = (markdown: string, repository: string) => {
  const links = [
    ...markdown.matchAll(/\]\(\s*([^)\s]*)/g),
    // GitHub makes a link out of these as well
    ...markdown.matchAll(/([a-z][a-z0-9+.-]*:\/\/[^)\s]*)/gi),
  ];
  for (const [, url] of links) {
    if (!isAllowed(url, repository)) {
      throw new BadReport("it has a link that TypeSlayer doesn't make");
    }
  }
  return markdown.replaceAll(TAGS, found => {
    // the two that are only a place between two characters
    return found === "" ? NOTHING : `${found}${NOTHING}`;
  });
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const toLine = (value: unknown) =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0
    ? value
    : undefined;

const toAnnotations = (value: unknown): Annotation[] => {
  if (!Array.isArray(value)) {
    throw new BadReport("it isn't complete");
  }
  return value.slice(0, MAX_ANNOTATIONS).map(annotation => {
    if (
      !isObject(annotation) ||
      typeof annotation.title !== "string" ||
      typeof annotation.message !== "string"
    ) {
      throw new BadReport("it isn't complete");
    }
    return {
      path:
        typeof annotation.path === "string" && annotation.path.length < 1_000
          ? annotation.path
          : undefined,
      line: toLine(annotation.line),
      title: annotation.title.slice(0, 200),
      message: annotation.message.slice(0, MAX_MESSAGE),
    };
  });
};

export const readReport = (text: string, repository: string): Report => {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new BadReport("it isn't JSON");
  }
  if (!isObject(json)) {
    throw new BadReport("it isn't complete");
  }
  if (json.format !== FORMAT) {
    throw new BadReport(
      "it's from a version of TypeSlayer that the app doesn't know",
    );
  }
  const { ok, fine, advisory, comment, title, report } = json;
  if (
    typeof ok !== "boolean" ||
    typeof fine !== "boolean" ||
    typeof title !== "string" ||
    typeof report !== "string"
  ) {
    throw new BadReport("it isn't complete");
  }
  if (report.length > MAX_TEXT) {
    throw new BadReport("it's too long");
  }
  return {
    ok,
    // it can't be fine if it fails
    fine: ok && fine,
    advisory: advisory === true,
    comment: comment === "always" || comment === "never" ? comment : "problems",
    title: clean(title.replaceAll(/\s+/g, " ").slice(0, 200), repository),
    report: clean(report, repository),
    annotations: toAnnotations(json.annotations),
  };
};
