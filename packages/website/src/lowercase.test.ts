import { findingReasons } from "@typeslayer/docs";
import { depthLimitInfo, typeRelationInfo } from "@typeslayer/validate";
import { describe, expect, it } from "vitest";
import { renderPages } from "./render";

/** These always begin with a capital letter, also in the middle of a sentence */
const NAMES = new Set(
  `TypeSlayer TypeScript JavaScript GitHub GitLab Microsoft Michigan Dimitri I CI CLI MCP
  Svelte Vue Yarn Claude Codex Cursor VS OpenCode Pi Zed Grok
  Linux Windows Perfetto SpeedScope HOWEVZ TS2563 TS2589 TS2590 TS2859
  Start Limits Treemap Leaderboard`.split(/\s+/),
);

/** The same for these, which are what something in the app is called */
const TITLES = [
  "Type Graph",
  "Findings",
  "Raw Data",
  "Search Types",
  "Hot Spots",
  "Duplicate Packages",
  "Type-Level Limits",
  ...Object.values(typeRelationInfo).flatMap(({ source, target }) => [
    source.title,
    target.title,
  ]),
  ...Object.values(depthLimitInfo).map(({ title }) => title),
  ...findingReasons.map(({ title }) => title),
  // some are a part of another one
].sort((a, b) => b.length - a.length);

/** What somebody can read as text, with a line for each block */
const readLines = (html: string) =>
  html
    // code and what programs print stays as it is
    .replaceAll(/<(pre|svg|style|script|noscript)\b.*?<\/\1>/gs, "\n")
    .replaceAll(/<code\b.*?<\/code>/gs, "`code`")
    .replaceAll(
      /<\/?(?:strong|em|a|small|b|i|span|br|wbr)\b[^>]*>|<!--.*?-->/g,
      "",
    )
    .replaceAll(/<[^>]+>/g, "\n")
    .replaceAll("&#x27;", "'")
    .replaceAll("&quot;", '"')
    .replaceAll("&amp;", "&")
    .split("\n")
    .map(line => line.trim())
    .filter(Boolean);

const capitalized = (line: string) =>
  [
    ...TITLES.reduce(
      (text, title) => text.replaceAll(title, "a title"),
      line,
    ).matchAll(/(?:^|[.?!:]\)?["”]? )["“(]*([A-Z][\w'’.-]*)/g),
  ]
    .map(([, word]) => word.replace(/(?:['’]\w+)?[.,]*$/, ""))
    .filter(word => !NAMES.has(word))
    .map(word => `${word}: ${line.slice(0, 80)}`);

describe("the first word of a sentence", () => {
  it.each(renderPages())("isn't capitalized in $fileName", ({ body }) => {
    expect(readLines(body).flatMap(capitalized)).toEqual([]);
  });
});
