import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BlogPostView, BlogTagView } from "@/lib/blog-contracts";
import { blogMessages } from "@/lib/blog-messages";
import {
  BLOG_PAGE_SIZE,
  BlogList,
  buildBlogHref,
  buildBlogQuery,
  formatBlogDate,
  parsePage,
} from "./blog-list";

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push, refresh: mocks.refresh }),
}));

function makePost(overrides: Partial<BlogPostView> = {}): BlogPostView {
  return {
    id: "post-1",
    slug: "welcome-signalo",
    title: "به سیگنالو خوش آمدید",
    excerpt: "معرفی پلتفرم سیگنالو.",
    content: "پاراگراف اول.\n\nپاراگراف دوم.",
    coverImageUrl: null,
    authorId: null,
    authorName: "تحریریه سیگنالو",
    status: "PUBLISHED",
    publishedAt: "2026-11-01T00:00:00.000Z",
    seoTitle: null,
    seoDescription: null,
    createdAt: "2026-11-01T00:00:00.000Z",
    updatedAt: "2026-11-01T00:00:00.000Z",
    tags: [{ id: "tag-1", slug: "intro", name: "معرفی" }],
    ...overrides,
  };
}

const tags: BlogTagView[] = [
  { id: "tag-1", slug: "intro", name: "معرفی", count: 2 },
  { id: "tag-2", slug: "ta", name: "تحلیل تکنیکال", count: 1 },
];

beforeEach(() => {
  vi.useRealTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("parsePage", () => {
  it.each([
    { value: undefined, expected: 1 },
    { value: "", expected: 1 },
    { value: "0", expected: 1 },
    { value: "-3", expected: 1 },
    { value: "abc", expected: 1 },
    { value: "2.9", expected: 2 },
    { value: "1", expected: 1 },
    { value: "4", expected: 4 },
    { value: ["3"], expected: 3 },
    { value: [""], expected: 1 },
  ])("parses $value to $expected", ({ value, expected }) => {
    expect(parsePage(value as string | string[] | undefined)).toBe(expected);
  });
});

describe("buildBlogQuery", () => {
  it("builds a paginated query with defaults", () => {
    expect(buildBlogQuery({})).toBe(
      `?limit=${BLOG_PAGE_SIZE}&offset=0`,
    );
  });

  it("computes the offset for later pages", () => {
    expect(buildBlogQuery({ page: 3 })).toBe(
      `?limit=${BLOG_PAGE_SIZE}&offset=${2 * BLOG_PAGE_SIZE}`,
    );
  });

  it("includes tag and search terms", () => {
    const query = buildBlogQuery({ q: "کندل", tag: "ta", page: 2, limit: 5 });

    expect(query).toContain("limit=5");
    expect(query).toContain("offset=5");
    expect(query).toContain(`tag=${encodeURIComponent("ta")}`);
    expect(query).toContain(`q=${encodeURIComponent("کندل")}`);
  });

  it("treats invalid pages as the first page", () => {
    expect(buildBlogQuery({ page: 0 })).toBe(
      `?limit=${BLOG_PAGE_SIZE}&offset=0`,
    );
  });
});

describe("buildBlogHref", () => {
  it("returns the base path when nothing is selected", () => {
    expect(buildBlogHref("/blog", {})).toBe("/blog");
    expect(buildBlogHref("/blog", { page: 1 })).toBe("/blog");
  });

  it("keeps later pages in the URL", () => {
    expect(buildBlogHref("/blog", { page: 2 })).toBe(
      `/blog?limit=${BLOG_PAGE_SIZE}&offset=${BLOG_PAGE_SIZE}`,
    );
  });

  it("supports a tag base path", () => {
    expect(buildBlogHref("/blog/tag/ta", { tag: "ta", page: 1 })).toBe(
      `/blog/tag/ta?limit=${BLOG_PAGE_SIZE}&offset=0&tag=ta`,
    );
  });
});

describe("formatBlogDate", () => {
  it("returns an empty string for missing dates", () => {
    expect(formatBlogDate(null)).toBe("");
  });

  it("passes through unparseable dates", () => {
    expect(formatBlogDate("not-a-date")).toBe("not-a-date");
  });

  it("formats ISO dates with the Persian locale", () => {
    expect(formatBlogDate("2026-11-01T00:00:00.000Z")).toBe(
      new Date("2026-11-01T00:00:00.000Z").toLocaleDateString("fa-IR"),
    );
  });
});

describe("BlogList", () => {
  it("renders post cards with links, tags, and read-more actions", () => {
    render(
      <BlogList
        initialPosts={[makePost()]}
        initialTotal={1}
        initialTags={tags}
        searchParams={{}}
      />,
    );

    expect(
      screen.getByRole("heading", { name: blogMessages.blogTitle }),
    ).toBeInTheDocument();
    expect(screen.getByText(blogMessages.blogLead)).toBeInTheDocument();

    const titleLink = screen.getByRole("link", {
      name: "به سیگنالو خوش آمدید",
    });

    expect(titleLink).toHaveAttribute("href", "/blog/welcome-signalo");
    expect(
      screen.getByRole("link", { name: blogMessages.blogReadMore }),
    ).toHaveAttribute("href", "/blog/welcome-signalo");
    expect(screen.getByText("تحریریه سیگنالو")).toBeInTheDocument();

    const introLinks = screen.getAllByRole("link", { name: "معرفی" });

    expect(introLinks).toHaveLength(2);
    for (const link of introLinks) {
      expect(link).toHaveAttribute("href", "/blog/tag/intro");
    }
  });

  it("renders tag pills with the active tag marked", () => {
    render(
      <BlogList
        initialPosts={[makePost()]}
        initialTotal={1}
        initialTags={tags}
        searchParams={{ tag: "ta" }}
      />,
    );

    const nav = screen.getByRole("navigation", {
      name: blogMessages.blogTagsLabel,
    });

    expect(nav).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: blogMessages.blogTagAll }),
    ).toHaveAttribute("href", "/blog");

    const activePill = screen.getByRole("link", { name: "تحلیل تکنیکال" });

    expect(activePill).toHaveAttribute("href", "/blog/tag/ta");
    expect(activePill).toHaveAttribute("aria-current", "page");
  });

  it("shows an empty state when there are no posts", () => {
    render(
      <BlogList initialPosts={[]} initialTotal={0} initialTags={[]} searchParams={{}} />,
    );

    expect(screen.getByText(blogMessages.blogEmpty)).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: blogMessages.blogReadMore }),
    ).not.toBeInTheDocument();
  });

  it("shows a load error with a retry action", async () => {
    const user = userEvent.setup();

    render(
      <BlogList
        initialPosts={[]}
        initialTotal={0}
        initialTags={[]}
        searchParams={{}}
        loadError
      />,
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      blogMessages.blogLoadError,
    );

    await user.click(
      screen.getByRole("button", { name: blogMessages.blogRetry }),
    );

    expect(mocks.refresh).toHaveBeenCalledTimes(1);
  });

  it("renders pagination with prev/next links", () => {
    render(
      <BlogList
        initialPosts={[makePost()]}
        initialTotal={BLOG_PAGE_SIZE * 2 + 1}
        initialTags={[]}
        searchParams={{ page: "2" }}
      />,
    );

    const prev = screen.getByRole("link", { name: "‹ 1" });

    expect(prev).toHaveAttribute("href", "/blog");
    expect(screen.getByRole("link", { name: "3 ›" })).toHaveAttribute(
      "href",
      `/blog?limit=${BLOG_PAGE_SIZE}&offset=${2 * BLOG_PAGE_SIZE}`,
    );
  });

  it("hides pagination on a single page", () => {
    render(
      <BlogList
        initialPosts={[makePost()]}
        initialTotal={1}
        initialTags={[]}
        searchParams={{}}
      />,
    );

    expect(
      screen.queryByRole("link", { name: "‹ 1" }),
    ).not.toBeInTheDocument();
  });

  it("debounces search input into a router push", async () => {
    vi.useFakeTimers();

    render(
      <BlogList
        initialPosts={[makePost()]}
        initialTotal={1}
        initialTags={tags}
        searchParams={{}}
      />,
    );

    const search = screen.getByRole("searchbox", {
      name: blogMessages.blogSearchLabel,
    });

    fireEvent.change(search, { target: { value: "کندل" } });

    expect(mocks.push).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(500);
    });

    expect(mocks.push).toHaveBeenCalledTimes(1);
    expect(mocks.push.mock.calls[0][0]).toContain(
      `q=${encodeURIComponent("کندل")}`,
    );
  });
});
