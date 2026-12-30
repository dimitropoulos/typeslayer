import { docs } from "@typeslayer/docs";
import { describe, expect, it } from "vitest";
import { notFound, ORIGIN, pageAt, pages } from "./pages";
import { renderPages, sitemap } from "./render";

const rendered = renderPages();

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
    const ids = new Set(
      [...body.matchAll(/ id="([^"]+)"/g)].map(([, id]) => id),
    );
    const links = [...body.matchAll(/ href="([^"]+)"/g)].map(
      ([, href]) => href,
    );
    const broken = links.filter(href => {
      if (href.startsWith("#")) {
        return !ids.has(href.slice(1));
      }
      return (
        !/^(https|mailto):/.test(href) &&
        !pages.some(({ path }) => path === href)
      );
    });
    expect(broken).toEqual([]);
  });

  it("says something about every page", () => {
    for (const { title, description } of pages) {
      expect(title).not.toContain("`");
      expect(description).not.toContain("`");
      expect(description.length).toBeGreaterThan(20);
    }
  });
});
