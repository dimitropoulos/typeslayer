/** What a bot is for. The admin site has a description of each. */
export const BOT_KINDS = [
  "ai-answers",
  "ai-training",
  "search",
  "preview",
  "seo",
  "tool",
  "pretends",
  "other",
] as const;
export type BotKind = (typeof BOT_KINDS)[number];

/** The first one that's in the user agent counts, so what's part of another name has to be after it */
const BOTS: Record<
  Exclude<BotKind, "pretends" | "other">,
  readonly string[]
> = {
  "ai-answers": [
    "ChatGPT-User",
    "OAI-SearchBot",
    "Claude-User",
    "Claude-SearchBot",
    "Perplexity-User",
    "PerplexityBot",
    "MistralAI-User",
    "DuckAssistBot",
    "Google-NotebookLM",
    "Gemini-Deep-Research",
    "Google-Agent",
    "Meta-ExternalFetcher",
    "kagi-fetcher",
    "YouBot",
    "Devin",
  ],
  "ai-training": [
    "GPTBot",
    "ClaudeBot",
    "anthropic-ai",
    "CCBot",
    "Bytespider",
    "Meta-ExternalAgent",
    "Amazonbot",
    "Applebot-Extended",
    "cohere-ai",
    "DeepSeekBot",
    "Diffbot",
    "AI2Bot",
    "PanguBot",
    "Timpibot",
  ],
  search: [
    "Googlebot",
    "GoogleOther",
    "Google-InspectionTool",
    "Storebot-Google",
    "bingbot",
    "BingPreview",
    "DuckDuckBot",
    "Applebot",
    "YandexBot",
    "Baiduspider",
    "Kagibot",
    "Qwantbot",
    "SeznamBot",
    "PetalBot",
    "Sogou",
    "Yahoo! Slurp",
    "archive.org_bot",
  ],
  preview: [
    "Slackbot",
    "Slack-ImgProxy",
    "Discordbot",
    "Twitterbot",
    "facebookexternalhit",
    "LinkedInBot",
    "TelegramBot",
    "WhatsApp",
    "redditbot",
    "Mastodon",
    "Bluesky",
    "Iframely",
    "Embedly",
    "SkypeUriPreview",
    "Pinterestbot",
  ],
  seo: [
    "AhrefsBot",
    "AhrefsSiteAudit",
    "SemrushBot",
    "MJ12bot",
    "DotBot",
    "DataForSeoBot",
    "SERankingBacklinksBot",
    "Screaming Frog",
    "Chrome-Lighthouse",
  ],
  tool: [
    "curl",
    "Wget",
    "HTTPie",
    "python-requests",
    "python-httpx",
    "Python-urllib",
    "aiohttp",
    "Go-http-client",
    "node-fetch",
    "undici",
    "axios",
    "okhttp",
    "Java",
    "libwww-perl",
    "PostmanRuntime",
    "HeadlessChrome",
    "node",
    "Bun",
    "Deno",
  ],
};

/** Others include the names of the ones below them */
const BROWSERS: [name: string, pattern: RegExp][] = [
  ["Edge", /Edg(?:e|A|iOS)?\/(\d+)/],
  ["Opera", /(?:OPR|OPT|OPX)\/(\d+)/],
  ["Vivaldi", /Vivaldi\/(\d+)/],
  ["Samsung Internet", /SamsungBrowser\/(\d+)/],
  ["DuckDuckGo", /(?:DuckDuckGo|Ddg)\/(\d+)/],
  ["Firefox", /(?:Firefox|FxiOS)\/(\d+)/],
  ["Chrome", /(?:Chrome|CriOS|Chromium)\/(\d+)/],
  ["Safari", /Version\/(\d+)\S* (?:Mobile\/\S+ )?Safari/],
];

const SYSTEMS: [name: string, pattern: RegExp][] = [
  ["iOS", /iPhone|iPad|iPod/],
  ["Android", /Android/],
  ["Windows", /Windows/],
  ["macOS", /Macintosh|Mac OS X/],
  ["ChromeOS", /CrOS/],
  ["Linux", /Linux|X11/],
];

export interface Agent {
  browser: string | null;
  browserVersion: string | null;
  os: string | null;
  device: "desktop" | "phone" | "tablet" | null;
  bot: string | null;
  botKind: BotKind | null;
}

const bot = (name: string, kind: BotKind): Agent => ({
  browser: null,
  browserVersion: null,
  os: null,
  device: null,
  bot: name,
  botKind: kind,
});

const findBot = (text: string): Agent | undefined => {
  const lower = text.toLowerCase();
  for (const [kind, names] of Object.entries(BOTS)) {
    const name = names.find(name => {
      const at = lower.indexOf(name.toLowerCase());
      // not in the middle of another word, like "node" in "Xnode"
      return at === 0 || (at > 0 && !/[a-z]/.test(lower[at - 1]));
    });
    if (name) {
      return bot(name, kind as BotKind);
    }
  }
  // all of the others that say that they are one
  const name =
    text.match(
      /([\w.-]*(?:bot|crawl|spider|scan|monitor|fetch|preview)[\w.-]*)/i,
    ) ?? (/https?:\/\/|\+http/.test(text) ? text.match(/^([\w.-]+)/) : null);
  return name ? bot(name[1].slice(0, 60), "other") : undefined;
};

/** Who's asking. Browsers have said in `sec-fetch-dest` what they want it for since 2023. */
export const readAgent = (headers: Headers): Agent => {
  const text = headers.get("user-agent") ?? "";
  const known = findBot(text);
  if (known) {
    return known;
  }
  for (const [browser, pattern] of BROWSERS) {
    const version = text.match(pattern);
    if (version) {
      if (!headers.has("sec-fetch-dest")) {
        return bot(browser, "pretends");
      }
      const os = SYSTEMS.find(([, pattern]) => pattern.test(text))?.[0] ?? null;
      const isTablet = /iPad|Tablet/.test(text);
      const isAndroidTablet = os === "Android" && !/Mobile/.test(text);
      return {
        browser,
        browserVersion: version[1],
        os,
        device:
          isTablet || isAndroidTablet
            ? "tablet"
            : /Mobi|iPhone/.test(text)
              ? "phone"
              : "desktop",
        bot: null,
        botKind: null,
      };
    }
  }
  return bot(text.match(/^[\w.-]+/)?.[0].slice(0, 60) || "no name", "other");
};
