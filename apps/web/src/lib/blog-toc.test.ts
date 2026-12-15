import { describe, expect, it } from "vitest";
import { extractBlogToc } from "@/lib/blog-toc";

describe("extractBlogToc", () => {
  it("extracts h2/h3 headings in order with positional ids", () => {
    const toc = extractBlogToc(
      "# Title\n\n## First\n\ntext\n\n### Sub\n\n## Second\n",
    );

    expect(toc).toEqual([
      { id: "sec-0", level: 2, text: "First" },
      { id: "sec-1", level: 3, text: "Sub" },
      { id: "sec-2", level: 2, text: "Second" },
    ]);
  });

  it("ignores h1/h4 and empty headings", () => {
    const toc = extractBlogToc("# Title\n\n#### deep\n\n## \n\n## Real\n");

    expect(toc).toEqual([{ id: "sec-0", level: 2, text: "Real" }]);
  });

  it("ignores headings inside fenced code blocks", () => {
    const toc = extractBlogToc(
      "## Real\n\n```md\n## Not a heading\n```\n",
    );

    expect(toc).toEqual([{ id: "sec-0", level: 2, text: "Real" }]);
  });

  it("strips inline formatting from heading text", () => {
    const toc = extractBlogToc("## Hello **bold** `code`\n");

    expect(toc).toEqual([{ id: "sec-0", level: 2, text: "Hello bold code" }]);
  });

  it("supports GFM content without crashing", () => {
    const toc = extractBlogToc(
      "## Table\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n- [x] task\n",
    );

    expect(toc).toEqual([{ id: "sec-0", level: 2, text: "Table" }]);
  });

  it("returns an empty list when there are no headings", () => {
    expect(extractBlogToc("just\n\nparagraphs\n")).toEqual([]);
  });

  it("handles Persian headings", () => {
    const toc = extractBlogToc("## تحلیل تکنیکال\n\n### مدیریت ریسک\n");

    expect(toc).toEqual([
      { id: "sec-0", level: 2, text: "تحلیل تکنیکال" },
      { id: "sec-1", level: 3, text: "مدیریت ریسک" },
    ]);
  });

  it("keeps duplicate headings unique by position", () => {
    const toc = extractBlogToc("## Intro\n\n## Intro\n");

    expect(toc).toEqual([
      { id: "sec-0", level: 2, text: "Intro" },
      { id: "sec-1", level: 2, text: "Intro" },
    ]);
  });

  it("aligns with blockquote headings the same way the renderer does", () => {
    const toc = extractBlogToc("> ## Quoted\n\n## Plain\n");

    expect(toc.map((entry) => entry.text)).toEqual(["Quoted", "Plain"]);
  });
});
