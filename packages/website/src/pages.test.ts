import { readFileSync } from "node:fs";
import { docs } from "@typeslayer/docs";
import { describe, expect, it } from "vitest";
import { notFound, ORIGIN, pageAt, pages } from "./pages";
import { llmsTxt, renderPages, sitemap } from "./render";

const rendered = renderPages();

const bodies = new Map(
  rendered.map(({ fileName, body }) => [
    fileName === "index.html" ? "/" : `/${fileName.replace(".html", "")}`,
    body,
  ]),
);

describe("pages", () => {
  it("has one for everything in the docs", () => {
    expect(pages).toHaveLength(docs.length + 1);
    expect(new Set(pages.map(({ path }) => path)).size).toBe(pages.length);
  });

  it("finds them by their address", () => {
    for (const page of pages) {
      expect(pageAt(page.path)).toBe(page);
      expect(pageAt(`${page.path}/`)).toBe(page);
    }
    expect(pageAt("/docs/nope")).toBe(notFound);
  });

  it("makes a file for each of them, and one for everything else", () => {
    expect(rendered.map(({ fileName }) => fileName)).toEqual(
      expect.arrayContaining(["index.html", "docs.html", "404.html"]),
    );
    expect(rendered).toHaveLength(pages.length + 1);
    expect(sitemap()).toContain(`<loc>${ORIGIN}/docs/ci</loc>`);
    expect(sitemap()).not.toContain("404");
  });

  it.each(rendered)("only has links that work in $fileName", ({ body }) => {
    const broken = [...body.matchAll(/<a [^>]*href="([^"]+)"/g)]
      .map(([, href]) => href)
      .filter(href => {
        if (/^(https|mailto):/.test(href)) {
          return false;
        }
        const [path, id] = href.split("#");
        const target = path === "" ? body : bodies.get(path);
        return !target || (id !== undefined && !target.includes(` id="${id}"`));
      });
    expect(broken).toEqual([]);
  });

  it.each(rendered)("has every id once in $fileName", ({ body }) => {
    const ids = [...body.matchAll(/ id="([^"]+)"/g)].map(([, id]) => id);
    expect(ids).toEqual([...new Set(ids)]);
  });

  it("sends the old addresses to where the text is now", () => {
    const redirects = readFileSync(
      new URL("../public/_redirects", import.meta.url),
      "utf8",
    )
      .split("\n")
      .filter(line => line.startsWith("/"));
    for (const redirect of redirects) {
      const [from, to] = redirect.split(" ");
      const [path, id] = to.split("#");
      expect(bodies.has(from)).toBe(false);
      expect(bodies.get(path)).toContain(id ? ` id="${id}"` : "");
    }
  });

  it("says something else about every page, that fits into a search result", () => {
    for (const { title, description } of pages) {
      expect(title).not.toContain("`");
      expect(title.length).toBeLessThanOrEqual(65);
      expect(description).not.toContain("`");
      expect(description.length).toBeGreaterThanOrEqual(50);
      expect(description.length).toBeLessThanOrEqual(160);
    }
    const unique = (texts: string[]) => new Set(texts).size;
    expect(unique(pages.map(({ title }) => title))).toBe(pages.length);
    expect(unique(pages.map(page => page.description))).toBe(pages.length);
  });

  it.each(rendered)(
    "is easy to understand for search engines in $fileName",
    ({ body, head, fileName }) => {
      const levels = [...body.matchAll(/<h([1-6])[ >]/g)].map(([, level]) =>
        Number(level),
      );
      expect(levels[0]).toBe(1);
      expect(levels.filter(level => level === 1)).toHaveLength(1);
      // no level is left out on the way down
      for (const [index, level] of levels.entries()) {
        expect(level - (levels[index - 1] ?? 0)).toBeLessThanOrEqual(1);
      }
      for (const [image] of body.matchAll(/<img [^>]*>/g)) {
        expect(image).toMatch(/ alt="/);
      }
      if (fileName !== "404.html") {
        const [, data] =
          head.match(/<script type="application\/ld\+json">(.*)<\/script>/) ??
          [];
        expect(JSON.parse(data)["@graph"]).toHaveLength(2);
      }
    },
  );

  it("has all of the docs in llms.txt", () => {
    const text = llmsTxt();
    for (const { path } of pages.slice(1)) {
      expect(text).toContain(`(${ORIGIN}${path})`);
    }
  });
});
