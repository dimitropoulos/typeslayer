import { InlineCode } from "@typeslayer/common";
import type { ReactNode } from "react";

export interface Doc {
  id: string;
  /** What the page itself is called, usually a question. Can have `code` in it. */
  title: string;
  /** What the list of pages on the website calls it, in a few words. Can have `code` in it. */
  name: string;
  /** What it's about in up to 160 letters, for search engines and lists */
  summary: string;
  body: ReactNode;
}

export interface DocGroup {
  title: string;
  docs: Doc[];
}

/** For text that has code between backticks */
export const WithCode = ({ children }: { children: string }) =>
  children
    .split("`")
    .map((part, index) =>
      index % 2 === 0 ? part : <InlineCode key={index}>{part}</InlineCode>,
    );

export const withoutCode = (text: string) => text.replaceAll("`", "");
