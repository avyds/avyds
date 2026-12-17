"use client";

import {
  useEffect,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { BlogTagManager } from "@/components/admin/blog-tags";
import { DataTable } from "@/components/admin/data-table";
import { FilterBar, FilterField } from "@/components/admin/filter-bar";
import { Alert } from "@/components/ui/alert";
import { Modal } from "@/components/ui/modal";
import { StatusBadge } from "@/components/ui/status-badge";
import { Pagination } from "@/components/admin/pagination";
import { AdminAccessDenied } from "@/components/admin/require-admin";
import {
  adminBlogApi,
  getAdminErrorMessage,
  isAdminForbidden,
} from "@/lib/admin-api";
import type {
  AdminBlogPost,
  AdminBlogPostListItem,
  AdminBlogPostInput,
  AdminBlogPostStatus,
} from "@/lib/admin-contracts";
import { formatDate } from "@/lib/admin-format";
import { adminMessages, getBlogStatusLabel } from "@/lib/admin-messages";

const PAGE_SIZE = 20;
const MAX_SLUG_LENGTH = 128;
// Mirrors BLOG_CONTENT_MAX_LENGTH in the API's blog DTO.
const MAX_CONTENT_LENGTH = 100_000;
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const STATUS_OPTIONS: AdminBlogPostStatus[] = [
  "DRAFT",
  "PUBLISHED",
  "ARCHIVED",
];

function FormField({
  label,
  hint,
  htmlFor,
  children,
}: {
  label: string;
  hint?: string;
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <label
        htmlFor={htmlFor}
        className="flex items-center gap-1.5 text-body font-bold text-ink"
      >
        {label}
      </label>
      {children}
      {hint ? (
        <p className="text-caption font-normal leading-5 text-muted">{hint}</p>
      ) : null}
    </div>
  );
}

function FormSection({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <fieldset className="rounded-2xl border border-line bg-canvas/40 p-4 sm:p-5">
      <legend className="rounded-full border border-line bg-paper px-3 py-1 text-xs font-black text-ink">
        {title}
      </legend>
      {description ? (
        <p className="mb-4 text-xs leading-6 text-muted">{description}</p>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}

interface BlogPostFormValues {
  title: string;
  slug: string;
  excerpt: string;
  content: string;
  coverImageUrl: string;
  authorName: string;
  status: AdminBlogPostStatus;
  tags: string;
  seoTitle: string;
  seoDescription: string;
}

function getFormValues(post: AdminBlogPost | null): BlogPostFormValues {
  return {
    title: post?.title ?? "",
    slug: post?.slug ?? "",
    excerpt: post?.excerpt ?? "",
    content: post?.content ?? "",
    coverImageUrl: post?.coverImageUrl ?? "",
    authorName: post?.authorName ?? "",
    status: post?.status ?? "DRAFT",
    tags: post ? post.tags.map((tag) => tag.slug).join(", ") : "",
    seoTitle: post?.seoTitle ?? "",
    seoDescription: post?.seoDescription ?? "",
  };
}

function BlogPostForm({
  post,
  onSaved,
  onCancel,
}: {
  post: AdminBlogPost | null;
  onSaved: (message: string) => void;
  onCancel: () => void;
}) {
  const [values, setValues] = useState<BlogPostFormValues>(() =>
    getFormValues(post),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function updateValue<K extends keyof BlogPostFormValues>(
    key: K,
    value: BlogPostFormValues[K],
  ) {
    setValues((current) => ({ ...current, [key]: value }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const title = values.title.trim();
    const slug = values.slug.trim();
    const content = values.content.trim();

    if (
      !title ||
      !content ||
      slug.length === 0 ||
      slug.length > MAX_SLUG_LENGTH ||
      !SLUG_PATTERN.test(slug)
    ) {
      setError(adminMessages.blogValidationError);
      return;
    }

    const tags = values.tags
      .split(/[,،]/)
      .map((tag) => tag.trim())
      .filter((tag) => tag.length > 0);

    const isEdit = post !== null;
    // Slug is immutable: sent only on create. The backend rejects unknown
    // keys (forbidNonWhitelisted), so never include it on update.
    const input: AdminBlogPostInput = isEdit
      ? { title, content }
      : { title, slug, content };
    const excerpt = values.excerpt.trim();
    const coverImageUrl = values.coverImageUrl.trim();
    const authorName = values.authorName.trim();
    const seoTitle = values.seoTitle.trim();
    const seoDescription = values.seoDescription.trim();
    if (isEdit) {
      // Explicit nulls so cleared fields are unset server-side.
      input.excerpt = excerpt || null;
      input.coverImageUrl = coverImageUrl || null;
      input.authorName = authorName || null;
      input.status = values.status;
      input.tags = tags;
      input.seoTitle = seoTitle || null;
      input.seoDescription = seoDescription || null;
    } else {
      if (excerpt) {
        input.excerpt = excerpt;
      }
      if (coverImageUrl) {
        input.coverImageUrl = coverImageUrl;
      }
      if (authorName) {
        input.authorName = authorName;
      }
      input.status = values.status;
      if (tags.length > 0) {
        input.tags = tags;
      }
      if (seoTitle) {
        input.seoTitle = seoTitle;
      }
      if (seoDescription) {
        input.seoDescription = seoDescription;
      }
    }

    setBusy(true);

    try {
      if (post) {
        await adminBlogApi.updatePost(post.id, input);
        onSaved(adminMessages.blogUpdateSuccess);
      } else {
        await adminBlogApi.createPost(input);
        onSaved(adminMessages.blogCreateSuccess);
      }
    } catch (requestError: unknown) {
      setError(
        getAdminErrorMessage(requestError, adminMessages.blogSaveError),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <FormSection
        title="مشخصات اصلی"
        description="عنوان، نامک و وضعیت انتشار. نامک پس از ایجاد قابل تغییر نیست."
      >
        <div className="sm:col-span-2">
          <FormField label={adminMessages.blogFieldTitle} htmlFor="blog-title">
            <input
              id="blog-title"
              type="text"
              value={values.title}
              onChange={(event) => updateValue("title", event.target.value)}
              placeholder="مثلاً: راهنمای خواندن گزارش سیگنالو"
              maxLength={200}
              className="input-surface text-sm"
            />
          </FormField>
        </div>

        <FormField
          label={adminMessages.blogFieldSlug}
          hint={adminMessages.blogFieldSlugHint}
          htmlFor="blog-slug"
        >
          <input
            id="blog-slug"
            type="text"
            value={values.slug}
            onChange={(event) => updateValue("slug", event.target.value)}
            dir="ltr"
            placeholder="signalo-launch"
            disabled={post !== null}
            aria-disabled={post !== null}
            className="input-surface text-start font-mono text-body disabled:opacity-60"
          />
        </FormField>

        <FormField label={adminMessages.blogFieldStatus} htmlFor="blog-status">
          <select
            id="blog-status"
            value={values.status}
            onChange={(event) =>
              updateValue("status", event.target.value as AdminBlogPostStatus)
            }
            className="input-surface text-sm"
          >
            {STATUS_OPTIONS.map((option) => (
              <option key={option} value={option}>
                {getBlogStatusLabel(option)}
              </option>
            ))}
          </select>
        </FormField>

        <FormField label={adminMessages.blogFieldAuthorName} htmlFor="blog-author">
          <input
            id="blog-author"
            type="text"
            value={values.authorName}
            onChange={(event) =>
              updateValue("authorName", event.target.value)
            }
            placeholder="تیم سیگنالو"
            className="input-surface text-sm"
          />
        </FormField>

        <div className="sm:col-span-2">
          <FormField label={adminMessages.blogFieldCoverImageUrl} htmlFor="blog-cover">
            <input
              id="blog-cover"
              type="url"
              value={values.coverImageUrl}
              onChange={(event) =>
                updateValue("coverImageUrl", event.target.value)
              }
              dir="ltr"
              placeholder="https://…/cover.jpg"
              className="input-surface text-start font-mono text-body"
            />
          </FormField>
        </div>
      </FormSection>

      <FormSection
        title="محتوا"
        description="خلاصه در کارت‌ها و نتایج جست‌وجو نمایش داده می‌شود؛ متن اصلی از Markdown پشتیبانی می‌کند."
      >
        <div className="sm:col-span-2">
          <FormField label={adminMessages.blogFieldExcerpt} htmlFor="blog-excerpt">
            <textarea
              id="blog-excerpt"
              value={values.excerpt}
              onChange={(event) =>
                updateValue("excerpt", event.target.value)
              }
              rows={3}
              maxLength={300}
              placeholder="یک جمله جذاب که خواننده را به ادامه دعوت کند…"
              className="input-surface min-h-24 resize-y text-sm leading-7"
            />
          </FormField>
          <p className="mt-1 text-start text-caption text-muted" dir="ltr">
            {values.excerpt.length} / 300
          </p>
        </div>

        <div className="sm:col-span-2">
          <FormField label={adminMessages.blogFieldContent} htmlFor="blog-content">
            <textarea
              id="blog-content"
              value={values.content}
              onChange={(event) =>
                updateValue("content", event.target.value)
              }
              rows={12}
              maxLength={MAX_CONTENT_LENGTH}
              placeholder={"متن کامل مقاله…\n\nاز تیترهای ## برای بخش‌بندی استفاده کنید."}
              className="input-surface min-h-64 resize-y font-mono text-body leading-7"
            />
          </FormField>
          <p className="mt-1 flex items-center justify-between text-caption text-muted">
            <span>از Markdown و تیترهای ## پشتیبانی می‌شود</span>
            <span dir="ltr">{values.content.length} chars</span>
          </p>
        </div>
      </FormSection>

      <FormSection
        title="دسته‌بندی و سئو"
        description="برچسب‌ها با ویرگول جدا می‌شوند؛ عنوان و توضیح سئو در گوگل نمایش داده می‌شوند."
      >
        <div className="sm:col-span-2">
          <FormField
            label={adminMessages.blogFieldTags}
            hint={adminMessages.blogFieldTagsHint}
            htmlFor="blog-tags"
          >
            <input
              id="blog-tags"
              type="text"
              value={values.tags}
              onChange={(event) => updateValue("tags", event.target.value)}
              dir="ltr"
              placeholder="news, analysis"
              className="input-surface text-start font-mono text-body"
            />
          </FormField>
        </div>

        <div className="sm:col-span-2">
          <FormField label={adminMessages.blogFieldSeoTitle} htmlFor="blog-seo-title">
            <input
              id="blog-seo-title"
              type="text"
              value={values.seoTitle}
              onChange={(event) =>
                updateValue("seoTitle", event.target.value)
              }
              maxLength={70}
              placeholder="عنوان نمایشی در گوگل (حدود ۶۰ نویسه)"
              className="input-surface text-sm"
            />
          </FormField>
        </div>

        <div className="sm:col-span-2">
          <FormField label={adminMessages.blogFieldSeoDescription} htmlFor="blog-seo-desc">
            <textarea
              id="blog-seo-desc"
              value={values.seoDescription}
              onChange={(event) =>
                updateValue("seoDescription", event.target.value)
              }
              rows={3}
              maxLength={160}
              placeholder="توضیح کوتاه برای نتایج جست‌وجو (حدود ۱۵۰ نویسه)"
              className="input-surface min-h-24 resize-y text-sm leading-7"
            />
          </FormField>
        </div>
      </FormSection>

      {error ? (
        <Alert size="md">{error}</Alert>
      ) : null}

      <div className="sticky bottom-0 -mx-5 flex flex-col-reverse gap-2 border-t border-line bg-paper/95 px-5 py-3 backdrop-blur sm:-mx-6 sm:flex-row sm:items-center sm:justify-end sm:px-6">
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          className="btn-secondary w-full px-5 py-2.5 text-sm sm:w-auto"
        >
          {adminMessages.cancel}
        </button>
        <button
          type="submit"
          disabled={busy}
          aria-busy={busy}
          className="btn-primary w-full px-5 py-2.5 text-sm sm:w-auto"
        >
          {busy ? adminMessages.saving : adminMessages.save}
        </button>
      </div>
    </form>
  );
}

export function AdminBlogPage() {
  const [posts, setPosts] = useState<AdminBlogPostListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [pageIndex, setPageIndex] = useState(0);
  const [status, setStatus] = useState("");
  const [appliedStatus, setAppliedStatus] = useState<
    AdminBlogPostStatus | undefined
  >(undefined);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingPost, setEditingPost] = useState<AdminBlogPost | null>(null);
  const [editLoadingId, setEditLoadingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] =
    useState<AdminBlogPostListItem | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    void (async () => {
      setLoading(true);
      setError(null);
      setForbidden(false);

      try {
        const response = await adminBlogApi.listPosts(
          {
            status: appliedStatus,
            limit: PAGE_SIZE,
            offset: pageIndex * PAGE_SIZE,
          },
          { signal: controller.signal },
        );

        if (active) {
          setPosts(response.posts);
          setTotal(response.total);
        }
      } catch (requestError: unknown) {
        if (!active) {
          return;
        }

        if (isAdminForbidden(requestError)) {
          setForbidden(true);
        } else {
          setError(
            getAdminErrorMessage(
              requestError,
              adminMessages.blogLoadError,
            ),
          );
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    })();

    return () => {
      active = false;
      controller.abort();
    };
  }, [appliedStatus, pageIndex, nonce]);

  function openCreate() {
    setEditingPost(null);
    setFormOpen(true);
  }

  async function openEdit(post: AdminBlogPostListItem) {
    if (editLoadingId) {
      return;
    }

    setEditLoadingId(post.id);
    setError(null);

    try {
      // The list projection omits the Markdown body; load it before editing
      // so saving cannot wipe the content.
      const response = await adminBlogApi.getPost(post.id);
      setEditingPost(response.post);
      setFormOpen(true);
    } catch (requestError: unknown) {
      if (isAdminForbidden(requestError)) {
        setForbidden(true);
      } else {
        setError(
          getAdminErrorMessage(requestError, adminMessages.blogLoadError),
        );
      }
    } finally {
      setEditLoadingId(null);
    }
  }

  function handleSaved(message: string) {
    setFormOpen(false);
    setEditingPost(null);
    setNotice(message);
    setNonce((current) => current + 1);
  }

  function applyFilters() {
    setAppliedStatus(
      status ? (status as AdminBlogPostStatus) : undefined,
    );
    setPageIndex(0);
  }

  function resetFilters() {
    setStatus("");
    setAppliedStatus(undefined);
    setPageIndex(0);
  }

  async function handleDelete() {
    if (!deleteTarget || deleteBusy) {
      return;
    }

    setDeleteError(null);
    setDeleteBusy(true);

    try {
      await adminBlogApi.deletePost(deleteTarget.id);
      const removedLastOnPage = posts.length <= 1 && pageIndex > 0;
      setDeleteTarget(null);
      setNotice(adminMessages.blogDeleted);

      if (removedLastOnPage) {
        setPageIndex((current) => Math.max(0, current - 1));
      }

      setNonce((current) => current + 1);
    } catch (requestError: unknown) {
      if (isAdminForbidden(requestError)) {
        setDeleteTarget(null);
        setForbidden(true);
      } else {
        setDeleteError(
          getAdminErrorMessage(
            requestError,
            adminMessages.blogDeleteError,
          ),
        );
      }
    } finally {
      setDeleteBusy(false);
    }
  }

  if (forbidden) {
    return <AdminAccessDenied />;
  }

  const offset = pageIndex * PAGE_SIZE;

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title={adminMessages.blogTitle}
        lead={adminMessages.blogLead}
        actions={
          <>
            <button
              type="button"
              onClick={() => setNonce((current) => current + 1)}
              disabled={loading}
              className="btn-secondary px-3 py-2 text-xs"
            >
              {adminMessages.refresh}
            </button>
            <button
              type="button"
              onClick={openCreate}
              className="btn-primary px-3 py-2 text-xs"
            >
              {adminMessages.blogCreate}
            </button>
          </>
        }
      />

      {notice ? (
        <p
          role="status"
          className="rounded-2xl border border-mint-200 bg-mint-50 px-4 py-3 text-xs font-medium text-mint-900"
        >
          {notice}
        </p>
      ) : null}

      <FilterBar onSubmit={applyFilters} onReset={resetFilters}>
        <FilterField label={adminMessages.blogStatusFilter}>
          <select
            value={status}
            onChange={(event) => setStatus(event.target.value)}
            className="input-surface py-2 text-xs"
          >
            <option value="">{adminMessages.all}</option>
            {STATUS_OPTIONS.map((option) => (
              <option key={option} value={option}>
                {getBlogStatusLabel(option)}
              </option>
            ))}
          </select>
        </FilterField>
      </FilterBar>

      <DataTable
        caption={adminMessages.blogTitle}
        rows={posts}
        getRowKey={(post) => post.id}
        loading={loading}
        errorMessage={error}
        onRetry={() => setNonce((current) => current + 1)}
        emptyMessage={adminMessages.blogEmpty}
        minWidthClassName="min-w-[62rem]"
        columns={[
          {
            id: "title",
            header: adminMessages.blogColumnTitle,
            render: (post) => (
              <span className="font-semibold text-ink">{post.title}</span>
            ),
          },
          {
            id: "slug",
            header: adminMessages.blogColumnSlug,
            render: (post) => (
              <span dir="ltr" className="font-mono text-caption font-bold">
                {post.slug}
              </span>
            ),
          },
          {
            id: "status",
            header: adminMessages.blogColumnStatus,
            render: (post) => (
              <StatusBadge
                status={post.status}
                label={getBlogStatusLabel(post.status)}
              />
            ),
          },
          {
            id: "author",
            header: adminMessages.blogColumnAuthor,
            render: (post) => post.authorName ?? adminMessages.notAvailable,
          },
          {
            id: "tags",
            header: adminMessages.blogColumnTags,
            render: (post) =>
              post.tags.length > 0
                ? post.tags.map((tag) => tag.name).join("، ")
                : adminMessages.blogNoTags,
          },
          {
            id: "updated",
            header: adminMessages.blogColumnUpdated,
            render: (post) => (
              <time dir="ltr" dateTime={post.updatedAt}>
                {formatDate(post.updatedAt)}
              </time>
            ),
          },
          {
            id: "actions",
            header: adminMessages.blogColumnActions,
            render: (post) => (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void openEdit(post)}
                  disabled={editLoadingId === post.id}
                  aria-busy={editLoadingId === post.id}
                  className="inline-flex min-h-11 items-center font-semibold text-mint-800 underline-offset-4 hover:text-ink hover:underline disabled:cursor-wait disabled:opacity-60"
                >
                  {adminMessages.edit}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDeleteError(null);
                    setDeleteTarget(post);
                  }}
                  className="inline-flex min-h-11 items-center font-semibold text-danger-700 underline-offset-4 hover:text-danger-900 hover:underline"
                >
                  {adminMessages.blogDelete}
                </button>
              </div>
            ),
          },
        ]}
      />

      <Pagination
        page={pageIndex + 1}
        hasNext={offset + posts.length < total}
        hasPrevious={pageIndex > 0}
        onNext={() => setPageIndex((current) => current + 1)}
        onPrevious={() => setPageIndex((current) => Math.max(0, current - 1))}
        busy={loading}
      />

      <BlogTagManager />

      <Modal
        open={formOpen}
        title={
          editingPost
            ? adminMessages.blogEditTitle
            : adminMessages.blogCreateTitle
        }
        onClose={() => {
          setFormOpen(false);
          setEditingPost(null);
        }}
        size="lg"
      >
        <BlogPostForm
          key={editingPost?.id ?? "new"}
          post={editingPost}
          onSaved={handleSaved}
          onCancel={() => {
            setFormOpen(false);
            setEditingPost(null);
          }}
        />
      </Modal>

      <ConfirmDialog
        open={deleteTarget !== null}
        title={adminMessages.blogDeleteTitle}
        description={adminMessages.blogDeleteDescription}
        confirmLabel={adminMessages.blogDelete}
        error={deleteError}
        busy={deleteBusy}
        onClose={() => {
          if (!deleteBusy) {
            setDeleteTarget(null);
            setDeleteError(null);
          }
        }}
        onConfirm={() => {
          void handleDelete();
        }}
      />
    </div>
  );
}
