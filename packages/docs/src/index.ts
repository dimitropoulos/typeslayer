import { mcp, mcpToolsDoc, mcpTroubleshooting } from "./agents";
import { awards } from "./awards";
import { ci, ciGitHub, ciGitLab, ciPackageJson } from "./ci";
import { analyzeTrace, cli, cliCommands } from "./cli";
import type { Doc, DocGroup } from "./doc";
import { limits } from "./limits";
import { questions } from "./questions";
import { start } from "./start";
import { howToFix, slowTypes, theApp } from "./the-app";

const question = (id: string): Doc => {
  const doc = questions.find(doc => doc.id === id);
  if (!doc) {
    throw new Error(`There's no question ${id}`);
  }
  return doc;
};

const first = ["overwhelmed", "typescript-versions"];
const aboutTheApp = ["type-graph-moving", "anonymous"];

export const docGroups: DocGroup[] = [
  { title: "Start", docs: [start, ...first.map(question)] },
  { title: "Types", docs: [slowTypes, howToFix, limits] },
  { title: "The app", docs: [theApp, awards, ...aboutTheApp.map(question)] },
  { title: "Agents", docs: [mcp, mcpToolsDoc, mcpTroubleshooting] },
  { title: "CI", docs: [ci, ciGitHub, ciGitLab, ciPackageJson] },
  { title: "Command line", docs: [cli, cliCommands, analyzeTrace] },
  {
    title: "Questions",
    docs: questions.filter(
      ({ id }) => !first.includes(id) && !aboutTheApp.includes(id),
    ),
  },
];

export const docs: Doc[] = docGroups.flatMap(({ docs }) => docs);

export { McpSetup, McpToolList, McpTroubleshooting } from "./agents";
export type { ToolDefinition } from "./agents";
export { awardReasons } from "./awards";
export {
  CiGitHub,
  CiGitLab,
  CiIntroduction,
  CiLimits,
  CiPackageJson,
} from "./ci";
export { type Doc, type DocGroup, WithCode, withoutCode } from "./doc";
export { limitDescriptions } from "./limits";
export { AppLink, DocLink, ExternalLink, PlatformProvider } from "./platform";
export type { Platform } from "./platform";
export { prerequisites } from "./start";
export { UsefulLinks } from "./useful-links";
