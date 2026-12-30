import { renderToString } from "react-dom/server";
import { notFound, ORIGIN, type Page, pages } from "./pages";
import { Site } from "./site";

const escape = (text: string) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");

const AUTHOR = {
  "@type": "Person",
  name: "Dimitri Mitropoulos",
  url: "https://github.com/dimitropoulos",
};

const WEBSITE = {
  "@type": "WebSite",
  "@id": `${ORIGIN}/#website`,
  name: "TypeSlayer",
  url: `${ORIGIN}/`,
};

/** What search engines show around a result, see https://schema.org */
const structuredData = ({ path, title, description, doc }: Page) => {
  const url = ORIGIN + path;
  if (!doc) {
    return [
      { ...WEBSITE, description },
      {
        "@type": "SoftwareApplication",
        name: "TypeSlayer",
        url,
        description,
        image: `${ORIGIN}/social.png`,
        applicationCategory: "DeveloperApplication",
        operatingSystem: "Linux, macOS, Windows",
        softwareHelp: `${ORIGIN}/docs`,
        downloadUrl: "https://www.npmjs.com/package/typeslayer",
        sameAs: [
          "https://github.com/dimitropoulos/typeslayer",
          "https://www.npmjs.com/package/typeslayer",
        ],
        license: "https://opensource.org/license/mit",
        offers: { "@type": "Offer", price: 0, priceCurrency: "USD" },
        author: AUTHOR,
      },
    ];
  }
  const breadcrumbs = [
    { name: "TypeSlayer", item: `${ORIGIN}/` },
    { name: "docs", item: `${ORIGIN}/docs` },
    ...(path === "/docs" ? [] : [{ name: doc.name, item: url }]),
  ];
  return [
    {
      "@type": "TechArticle",
      headline: title,
      description,
      url,
      image: `${ORIGIN}/social.png`,
      articleSection: doc.group,
      isPartOf: { "@id": WEBSITE["@id"] },
      author: AUTHOR,
    },
    {
      "@type": "BreadcrumbList",
      itemListElement: breadcrumbs.map((breadcrumb, index) => ({
        "@type": "ListItem",
        position: index + 1,
        ...breadcrumb,
      })),
    },
  ];
};

const head = (page: Page) => {
  const { path, title, description } = page;
  const url = ORIGIN + path;
  const data = JSON.stringify({
    "@context": "https://schema.org",
    "@graph": structuredData(page),
  }).replaceAll("<", "\\u003c");
  return `<title>${escape(title)}</title>
    <meta name="description" content="${escape(description)}" />
    <link rel="canonical" href="${url}" />
    <meta property="og:type" content="${page.doc ? "article" : "website"}" />
    <meta property="og:site_name" content="TypeSlayer" />
    <meta property="og:locale" content="en_US" />
    <meta property="og:url" content="${url}" />
    <meta property="og:title" content="${escape(title)}" />
    <meta property="og:description" content="${escape(description)}" />
    <meta property="og:image" content="${ORIGIN}/social.png" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="the logo of TypeSlayer in a corridor that glows red, and below it: your TypeScript is suddenly slow. find out which types did it. npx typeslayer" />
    <meta name="twitter:card" content="summary_large_image" />
    <script type="application/ld+json">${data}</script>`;
};

export const renderPages = () =>
  [...pages, notFound].map(page => ({
    fileName: page.path === "/" ? "index.html" : `${page.path.slice(1)}.html`,
    head:
      page === notFound
        ? `<title>${escape(page.title)}</title>\n    <meta name="robots" content="noindex" />`
        : head(page),
    body: renderToString(<Site page={page} />),
  }));

export const sitemap = () => `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${pages.map(({ path }) => `  <url><loc>${ORIGIN}${path}</loc></url>`).join("\n")}
</urlset>
`;

/** What agents read to find the right page, see https://llmstxt.org */
export const llmsTxt = () => {
  const groups = Map.groupBy(
    pages.filter(page => page.doc),
    page => page.doc?.group ?? "",
  );
  return `# TypeSlayer

> ${pages[0].description}

TypeSlayer works with TypeScript 7.1 and later. The app is \`npx typeslayer\`, the CLI is \`npx @typeslayer/cli\`, and the MCP server is \`npx -y typeslayer mcp\`. It's free, and the source code is at https://github.com/dimitropoulos/typeslayer.
${[...groups]
  .map(
    ([group, pages]) => `
## ${group}

${pages.map(({ path, description, doc }) => `- [${doc?.name}](${ORIGIN}${path}): ${description}`).join("\n")}
`,
  )
  .join("")}`;
};
