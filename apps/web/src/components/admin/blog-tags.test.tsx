import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { adminBlogApi } from "@/lib/admin-api";
import { adminMessages } from "@/lib/admin-messages";
import { listBlogTags } from "@/lib/blog-api";
import { BlogTagManager } from "./blog-tags";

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
  listBlogTags: vi.fn(),
}));

const listBlogTagsMock = vi.mocked(listBlogTags);
const createTagMock = vi.mocked(adminBlogApi.createTag);
const deleteTagMock = vi.mocked(adminBlogApi.deleteTag);

describe("BlogTagManager", () => {
  it("lists tags with post counts", async () => {
    listBlogTagsMock.mockResolvedValue([
      { id: "tag-1", slug: "news", name: "اخبار", count: 3 },
    ]);

    render(<BlogTagManager />);

    expect(await screen.findByText("اخبار")).toBeInTheDocument();
    expect(screen.getByText("news")).toBeInTheDocument();
  });

  it("shows the empty state when there are no tags", async () => {
    listBlogTagsMock.mockResolvedValue([]);

    render(<BlogTagManager />);

    expect(
      await screen.findByText(adminMessages.blogTagsEmpty),
    ).toBeInTheDocument();
  });

  it("rejects invalid slugs without calling the API", async () => {
    const user = userEvent.setup();
    listBlogTagsMock.mockResolvedValue([]);

    render(<BlogTagManager />);

    expect(
      await screen.findByText(adminMessages.blogTagsEmpty),
    ).toBeInTheDocument();

    await user.type(
      screen.getByLabelText(/نام برچسب$/),
      "خبر",
    );
    await user.type(
      screen.getByLabelText(/نامک برچسب/),
      "INVALID SLUG!",
    );
    await user.click(
      screen.getByRole("button", { name: adminMessages.blogTagCreate }),
    );

    expect(
      screen.getByText(adminMessages.blogTagValidationError),
    ).toBeInTheDocument();
    expect(createTagMock).not.toHaveBeenCalled();
  });

  it("creates a tag and reloads the list", async () => {
    const user = userEvent.setup();
    listBlogTagsMock.mockResolvedValue([]);
    createTagMock.mockResolvedValue({
      tag: { id: "tag-2", slug: "analysis", name: "تحلیل" },
    });
    listBlogTagsMock.mockResolvedValueOnce([]).mockResolvedValueOnce([
      { id: "tag-2", slug: "analysis", name: "تحلیل", count: 0 },
    ]);

    render(<BlogTagManager />);

    expect(
      await screen.findByText(adminMessages.blogTagsEmpty),
    ).toBeInTheDocument();

    await user.type(
      screen.getByLabelText(/نام برچسب$/),
      "تحلیل",
    );
    await user.type(
      screen.getByLabelText(/نامک برچسب/),
      "analysis",
    );
    await user.click(
      screen.getByRole("button", { name: adminMessages.blogTagCreate }),
    );

    expect(createTagMock).toHaveBeenCalledWith({
      name: "تحلیل",
      slug: "analysis",
    });
    expect(await screen.findByText("تحلیل")).toBeInTheDocument();
  });

  it("deletes a tag after confirmation", async () => {
    const user = userEvent.setup();
    listBlogTagsMock.mockReset();
    deleteTagMock.mockReset();
    listBlogTagsMock
      .mockResolvedValueOnce([
        { id: "tag-1", slug: "news", name: "اخبار", count: 1 },
      ])
      .mockResolvedValueOnce([]);
    deleteTagMock.mockResolvedValue(undefined);

    render(<BlogTagManager />);

    expect(await screen.findByText("اخبار")).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", {
        name: `${adminMessages.blogTagDelete}: اخبار`,
      }),
    );
    await user.click(
      screen.getByRole("button", { name: adminMessages.blogTagDelete }),
    );

    expect(deleteTagMock).toHaveBeenCalledWith("tag-1");
    expect(
      await screen.findByText(adminMessages.blogTagsEmpty),
    ).toBeInTheDocument();
  });
});
