import type { HighlighterCore } from "shiki/core";
import { shikiTheme } from "./shiki-theme";

/** Only what we show somewhere. All of the others would be a few megabytes. */
const languages = {
  bash: () => import("shiki/langs/bash.mjs"),
  json: () => import("shiki/langs/json.mjs"),
  toml: () => import("shiki/langs/toml.mjs"),
  typescript: () => import("shiki/langs/typescript.mjs"),
  yaml: () => import("shiki/langs/yaml.mjs"),
};

export type CodeLanguage = keyof typeof languages;

let highlighter: Promise<HighlighterCore> | undefined;

const createHighlighter = async () => {
  const [{ createHighlighterCore }, { createJavaScriptRegexEngine }] =
    await Promise.all([
      import("shiki/core"),
      import("shiki/engine/javascript"),
    ]);
  return createHighlighterCore({
    themes: [shikiTheme],
    langs: [],
    engine: createJavaScriptRegexEngine(),
  });
};

/** An error of the compiler, to show it like an editor does, or something to say about a line */
export interface CodeError {
  /** Above the line with an arrow to the text, and not as something that's wrong */
  isNote?: boolean;
  /** counted from 1, like the compiler does */
  line: number;
  /** what the squiggle is below */
  text: string;
  message: string;
}

/** The code as HTML, with colors */
export const highlight = async (
  code: string,
  lang: CodeLanguage,
  errors: CodeError[] = [],
) => {
  highlighter ??= createHighlighter();
  const [shiki, grammar] = await Promise.all([highlighter, languages[lang]()]);
  await shiki.loadLanguage(grammar.default);
  const lines = code.split("\n");
  return shiki.codeToHtml(code, {
    lang,
    theme: shikiTheme,
    rootStyle: "background-color: transparent; margin: 0;",
    decorations: errors.map(({ line, text, isNote }) => {
      const character = lines[line - 1].indexOf(text);
      return {
        start: { line: line - 1, character },
        end: { line: line - 1, character: character + text.length },
        properties: { class: isNote ? "code-note" : "code-error" },
      };
    }),
    transformers: [
      {
        // after the lines and the decorations, which count the characters of a line
        pre() {
          for (const { line, isNote, message } of errors) {
            const element = {
              type: "element" as const,
              tagName: "span",
              properties: {
                class: isNote ? "code-note-message" : "code-error-message",
              },
              children: [{ type: "text" as const, value: message }],
            };
            const { children } = this.lines[line - 1];
            if (isNote) {
              children.unshift(element);
            } else {
              children.push(element);
            }
          }
        },
      },
    ],
  });
};
