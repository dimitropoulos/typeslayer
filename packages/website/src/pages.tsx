import { docGroups, withoutCode } from "@typeslayer/docs";
import type { ReactNode } from "react";
import { DocsPage } from "./docs-page";
import { Landing } from "./landing";
import { NotFound } from "./not-found";

export const ORIGIN = "https://typeslayer.dev";

export interface Page {
  path: string;
  title: string;
  description: string;
  content: ReactNode;
  /** The docs, with what they are a part of */
  doc?: { name: string; group: string };
}

const DESCRIPTION =
  "find out which types make your TypeScript slow, and fix them. run npx typeslayer, let your AI agent do it, or have your CI stop them.";

export const pages: Page[] = [
  {
    path: "/",
    title: "TypeSlayer: find out why your TypeScript is slow",
    description: DESCRIPTION,
    content: <Landing />,
  },
  ...docGroups
    .flatMap(group => group.docs.map(doc => ({ doc, group })))
    .map(({ doc, group }, index) => ({
      // the first one is what the docs start with
      path: index === 0 ? "/docs" : `/docs/${doc.id}`,
      title: `${withoutCode(doc.name)} | ${group.title} | TypeSlayer`,
      description: doc.summary,
      doc: { name: withoutCode(doc.name), group: group.title },
      content: <DocsPage doc={doc} />,
    })),
];

export const notFound: Page = {
  path: "/404",
  title: "not found | TypeSlayer",
  description: DESCRIPTION,
  content: <NotFound />,
};

export const pageAt = (pathname: string) => {
  const path = pathname.replace(/(\/index)?(\.html)?\/?$/, "") || "/";
  return pages.find(page => page.path === path) ?? notFound;
};
