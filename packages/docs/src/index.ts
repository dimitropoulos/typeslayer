import { mcp, mcpToolsDoc, mcpTroubleshooting } from "./agents";
import { findings } from "./findings";
import { ci, ciGitHub, ciGitLab, ciPackageJson } from "./ci";
import { analyzeTrace, cli } from "./cli";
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
  { title: "start", docs: [start, ...first.map(question)] },
  { title: "types", docs: [slowTypes, howToFix, limits] },
  { title: "the app", docs: [theApp, findings, ...aboutTheApp.map(question)] },
  { title: "agents and MCP", docs: [mcp, mcpToolsDoc, mcpTroubleshooting] },
  { title: "CI", docs: [ci, ciGitHub, ciGitLab] },
  { title: "command line", docs: [cli, analyzeTrace, ciPackageJson] },
  {
    title: "questions",
    docs: questions.filter(
      ({ id }) => !first.includes(id) && !aboutTheApp.includes(id),
    ),
  },
];

export const docs: Doc[] = docGroups.flatMap(({ docs }) => docs);

export { About, DISCORD, DimitropoulosAvatar } from "./about";
export {
  feedbackAnswers,
  FeedbackFields,
  type FeedbackTexts,
  MissingFeedback,
  useFeedbackFields,
} from "./feedback-fields";
export { GitHubComment } from "./github-comment";
export { AgentLogo, type AgentLogoName } from "./agent-logos";
export {
  AgentInstructions,
  AgentPicker,
  agents,
  askForIt,
  McpSetup,
  McpToolList,
  McpTroubleshooting,
} from "./agents";
export type { ToolDefinition } from "./agents";
export { findingReasons } from "./findings";
export {
  CiGitHub,
  CiGitLab,
  CiIntroduction,
  CiLimits,
  CiPackageJson,
} from "./ci";
export { AnalyzeTraceComparison, analyzeTraceExtras } from "./comparison";
export { type Doc, type DocGroup, WithCode, withoutCode } from "./doc";
export { HeadingLink, toId } from "./layout";
export { lowercaseSentences } from "./lowercase";
export { limitDescriptions } from "./limits";
export { AppLink, DocLink, ExternalLink, PlatformProvider } from "./platform";
export type { Platform } from "./platform";
export { prerequisites } from "./start";
export { UsefulLinks } from "./useful-links";
