import type { HighlighterCore } from "shiki/core";
import { shikiTheme } from "./shiki-theme";

/** Only what we show somewhere. All of the others would be a few megabytes. */
const languages = {
  bash: () => import("shiki/langs/bash.mjs"),
  json: () => import("shiki/langs/json.mjs"),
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

/** The code as HTML, with colors */
export const highlight = async (code: string, lang: CodeLanguage) => {
  highlighter ??= createHighlighter();
  const [shiki, grammar] = await Promise.all([highlighter, languages[lang]()]);
  await shiki.loadLanguage(grammar.default);
  return shiki.codeToHtml(code, {
    lang,
    theme: shikiTheme,
    rootStyle: "background-color: transparent; margin: 0;",
  });
};
