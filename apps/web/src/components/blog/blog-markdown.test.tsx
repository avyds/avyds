import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { blogMessages } from "@/lib/blog-messages";
import { BlogMarkdown } from "./blog-markdown";

describe("BlogMarkdown", () => {
  it("assigns precomputed ids to headings in order", () => {
    render(
      <BlogMarkdown
        content={"## First\n\n### Sub\n\n## Second\n"}
        headingIds={["sec-0", "sec-1", "sec-2"]}
      />,
    );

    expect(screen.getByRole("heading", { name: "First" })).toHaveAttribute(
      "id",
      "sec-0",
    );
    expect(screen.getByRole("heading", { name: "Sub" })).toHaveAttribute(
      "id",
      "sec-1",
    );
    expect(screen.getByRole("heading", { name: "Second" })).toHaveAttribute(
      "id",
      "sec-2",
    );
  });

  it("ignores raw HTML and does not render script elements", () => {
    const { container } = render(
      <BlogMarkdown
        content={
          'Hello <script>alert("xss")</script>\n\n<img src="x" onerror="alert(1)">\n'
        }
        headingIds={[]}
      />,
    );

    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("img")).toBeNull();
  });

  it("renders GFM tables and links safely", () => {
    render(
      <BlogMarkdown
        content={"| a | b |\n|---|---|\n| 1 | 2 |\n\n[link](https://example.com)\n"}
        headingIds={[]}
      />,
    );

    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "link" })).toHaveAttribute(
      "href",
      "https://example.com",
    );
  });

  it("exposes code blocks and tables as named keyboard-scrollable regions", () => {
    render(
      <BlogMarkdown
        content={"```js\nconst x = 1;\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |\n"}
        headingIds={[]}
      />,
    );

    const codeRegion = screen.getByRole("region", {
      name: blogMessages.blogCodeBlockLabel,
    });

    expect(codeRegion).toHaveAttribute("tabindex", "0");

    const tableRegion = screen.getByRole("region", {
      name: blogMessages.blogTableLabel,
    });

    expect(tableRegion).toHaveAttribute("tabindex", "0");
    expect(within(tableRegion).getByRole("table")).toBeInTheDocument();
  });

  it("neutralizes javascript: links", () => {
    const { container } = render(
      <BlogMarkdown
        content={'[click](javascript:alert("xss"))\n'}
        headingIds={[]}
      />,
    );

    const link = container.querySelector("a");
    const href = (link?.getAttribute("href") ?? "").toLowerCase();

    expect(href).not.toContain("javascript:");
    expect(container.innerHTML.toLowerCase()).not.toContain("javascript:");
  });

  it("keeps duplicate headings uniquely addressable", () => {
    render(
      <BlogMarkdown
        content={"## Intro\n\n## Intro\n"}
        headingIds={["sec-0", "sec-1"]}
      />,
    );

    const headings = screen.getAllByRole("heading", { name: "Intro" });

    expect(headings).toHaveLength(2);
    expect(headings[0]).toHaveAttribute("id", "sec-0");
    expect(headings[1]).toHaveAttribute("id", "sec-1");
  });

  it("renders blockquote headings with ids", () => {
    const { container } = render(
      <BlogMarkdown
        content={"> ## Quoted\n"}
        headingIds={["sec-0"]}
      />,
    );

    const heading = container.querySelector("blockquote h2");

    expect(heading).not.toBeNull();
    expect(heading).toHaveAttribute("id", "sec-0");
  });
});
