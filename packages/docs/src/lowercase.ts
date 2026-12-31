/** Words that always start with a capital letter. Everything else only does because a sentence starts. */
const names = new Set(
  "TypeScript TypeSlayer GitHub GitLab Microsoft Linux Windows Node Perfetto SpeedScope Chrome Claude Codex Cursor Svelte Vue Yarn Doom Michigan Dimitri Treemap Leaderboard I I'd I'm I'll I've".split(
    " ",
  ),
);

/** The same for what has more than one word: these are pages of the app */
const longNames =
  /^(Type Graph|Search Types|Findings|Raw Data|Type-Level Limits)\b/;

/** Like the rest of the docs, for texts that were written for somewhere else */
export const lowercaseSentences = (text: string) =>
  text.replace(
    /(^|[.!?:]\s+"?|\n\s*)([A-Z][a-z']*)(?![A-Za-z0-9_])/g,
    (all, before: string, word: string, offset: number) =>
      names.has(word.replace(/'s$/, "")) ||
      longNames.test(text.slice(offset + before.length))
        ? all
        : before + word[0].toLowerCase() + word.slice(1),
  );
