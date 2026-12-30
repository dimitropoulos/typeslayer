import { docs, withoutCode } from "@typeslayer/docs";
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
}

const DESCRIPTION =
  "Find out which types make your TypeScript slow, and fix them. Run npx typeslayer, or let your agent do it.";

const capitalize = (text: string) => text[0].toUpperCase() + text.slice(1);

export const pages: Page[] = [
  {
    path: "/",
    title: "TypeSlayer: find out why your TypeScript is slow",
    description: DESCRIPTION,
    content: <Landing />,
  },
  ...docs.map((doc, index) => ({
    // the first one is what the docs start with
    path: index === 0 ? "/docs" : `/docs/${doc.id}`,
    title: `${capitalize(withoutCode(doc.title))} | TypeSlayer`,
    description: doc.summary ?? DESCRIPTION,
    content: <DocsPage doc={doc} />,
  })),
];

export const notFound: Page = {
  path: "/404",
  title: "Not found | TypeSlayer",
  description: DESCRIPTION,
  content: <NotFound />,
};

export const pageAt = (pathname: string) => {
  const path = pathname.replace(/(\/index)?(\.html)?\/?$/, "") || "/";
  return pages.find(page => page.path === path) ?? notFound;
};
