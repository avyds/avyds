import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { adminBlogApi } from "@/lib/admin-api";
import type { AdminBlogPost } from "@/lib/admin-contracts";
import { adminMessages } from "@/lib/admin-messages";
import { AdminBlogPage } from "./blog-page";

vi.mock("@/lib/admin-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/admin-api")>();
  return {
    ...actual,
    adminBlogApi: {
      listPosts: vi.fn(),
      getPost: vi.fn(),
      createPost: vi.fn(),
      updatePost: vi.fn(),
      deletePost: vi.fn(),
      createTag: vi.fn(),
      deleteTag: vi.fn(),
    },
  };
});

vi.mock("@/lib/blog-api", () => ({
  listBlogTags: vi.fn().mockResolvedValue([]),
}));

const listPostsMock = vi.mocked(adminBlogApi.listPosts);

function makePost(overrides: Partial<AdminBlogPost> = {}): AdminBlogPost {
  return {
    id: "post-1",
    slug: "hello-world",
    title: "سلام دنیا",
    excerpt: null,
    content: "متن آزمایشی",
    coverImageUrl: null,
    authorId: null,
    authorName: "تیم سیگنالو",
    status: "PUBLISHED",
    publishedAt: "2026-01-01T00:00:00.000Z",
    seoTitle: null,
    seoDescription: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-02T00:00:00.000Z",
    tags: [{ id: "tag-1", slug: "news", name: "اخبار" }],
    ...overrides,
  };
}

describe("AdminBlogPage", () => {
  it("shows posts when the list loads successfully", async () => {
    listPostsMock.mockResolvedValue({
      posts: [
        makePost(),
        makePost({ id: "post-2", slug: "second-post", title: "پست دوم" }),
      ],
      total: 2,
      limit: 20,
      offset: 0,
    });

    render(<AdminBlogPage />);

    expect(await screen.findByText("سلام دنیا")).toBeInTheDocument();
    expect(screen.getByText("پست دوم")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: adminMessages.blogCreate }),
    ).toBeInTheDocument();
    // Two row badges plus the status filter option share the same label.
    expect(
      screen.getAllByText(adminMessages.blogStatusPublished),
    ).toHaveLength(3);
  });

  it("shows the empty state when there are no posts", async () => {
    listPostsMock.mockResolvedValue({
      posts: [],
      total: 0,
      limit: 20,
      offset: 0,
    });

    render(<AdminBlogPage />);

    expect(await screen.findByText(adminMessages.blogEmpty)).toBeInTheDocument();
  });

  it("shows the load error and retries the request", async () => {    const user = userEvent.setup();
    listPostsMock.mockRejectedValueOnce(new Error("boom"));

    render(<AdminBlogPage />);

    expect(
      await screen.findByText(adminMessages.blogLoadError),
    ).toBeInTheDocument();

    listPostsMock.mockResolvedValue({
      posts: [makePost()],
      total: 1,
      limit: 20,
      offset: 0,
    });

    await user.click(
      screen.getByRole("button", { name: adminMessages.retry }),
    );

    expect(await screen.findByText("سلام دنیا")).toBeInTheDocument();
    expect(listPostsMock).toHaveBeenCalledTimes(2);
  });

  it("edits a post without sending slug and clears emptied fields", async () => {
    const user = userEvent.setup();
    const getPostMock = vi.mocked(adminBlogApi.getPost);
    const updatePostMock = vi.mocked(adminBlogApi.updatePost);
    const fullPost = makePost({
      excerpt: "خلاصه قبلی",
      coverImageUrl: "https://example.com/old.png",
    });
    listPostsMock.mockResolvedValue({
      posts: [fullPost],
      total: 1,
      limit: 20,
      offset: 0,
    });
    getPostMock.mockResolvedValue({ post: fullPost });
    updatePostMock.mockResolvedValue({ post: makePost() });

    render(<AdminBlogPage />);

    expect(await screen.findByText("سلام دنیا")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: adminMessages.edit }));

    // The list projection has no content, so the edit form loads the detail.
    expect(getPostMock).toHaveBeenCalledWith("post-1");

    // Clear the excerpt and cover fields, then save.
    expect(
      await screen.findByLabelText(adminMessages.blogFieldExcerpt),
    ).toBeInTheDocument();
    await user.clear(screen.getByLabelText(adminMessages.blogFieldExcerpt));
    await user.clear(
      screen.getByLabelText(adminMessages.blogFieldCoverImageUrl),
    );
    await user.click(
      screen.getByRole("button", { name: adminMessages.save }),
    );

    expect(updatePostMock).toHaveBeenCalledTimes(1);
    const [postId, input] = updatePostMock.mock.calls[0] as unknown as [
      string,
      Record<string, unknown>,
    ];
    expect(postId).toBe("post-1");
    expect(input).not.toHaveProperty("slug");
    expect(input).toMatchObject({
      title: "سلام دنیا",
      content: "متن آزمایشی",
      excerpt: null,
      coverImageUrl: null,
    });
  });
});
