import { renderToString } from "react-dom/server";
import { notFound, ORIGIN, type Page, pages } from "./pages";
import { Site } from "./site";

const escape = (text: string) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");

const head = ({ path, title, description }: Page) => {
  const url = ORIGIN + path;
  return `<title>${escape(title)}</title>
    <meta name="description" content="${escape(description)}" />
    <link rel="canonical" href="${url}" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="TypeSlayer" />
    <meta property="og:url" content="${url}" />
    <meta property="og:title" content="${escape(title)}" />
    <meta property="og:description" content="${escape(description)}" />
    <meta property="og:image" content="${ORIGIN}/social.png" />
    <meta name="twitter:card" content="summary_large_image" />`;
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
