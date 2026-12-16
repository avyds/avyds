"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { Loading } from "@/components/ui/loading";
import { adminBlogApi, getAdminErrorMessage } from "@/lib/admin-api";
import { adminMessages } from "@/lib/admin-messages";
import { listBlogTags } from "@/lib/blog-api";
import type { BlogTagView } from "@/lib/blog-contracts";

const TAG_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_TAG_SLUG_LENGTH = 64;

export function BlogTagManager() {
  const [tags, setTags] = useState<BlogTagView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<BlogTagView | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const loadTags = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);

    try {
      setTags(await listBlogTags(signal));
    } catch (requestError: unknown) {
      // AbortError surfaces when the component unmounts mid-request.
      if (signal?.aborted) {
        return;
      }
      setError(
        getAdminErrorMessage(requestError, adminMessages.blogTagsLoadError),
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    void (async () => {
      if (active) {
        await loadTags(controller.signal);
      }
    })();

    return () => {
      active = false;
      controller.abort();
    };
  }, [loadTags]);

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    const trimmedName = name.trim();
    const trimmedSlug = slug.trim();

    if (
      !trimmedName ||
      trimmedSlug.length === 0 ||
      trimmedSlug.length > MAX_TAG_SLUG_LENGTH ||
      !TAG_SLUG_PATTERN.test(trimmedSlug)
    ) {
      setFormError(adminMessages.blogTagValidationError);
      return;
    }

    setSaving(true);

    try {
      await adminBlogApi.createTag({
        name: trimmedName,
        slug: trimmedSlug,
      });
      setName("");
      setSlug("");
      setNotice(adminMessages.blogTagCreateSuccess);
      await loadTags();
    } catch (requestError: unknown) {
      setFormError(
        getAdminErrorMessage(requestError, adminMessages.blogTagSaveError),
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget || deleteBusy) {
      return;
    }

    setDeleteError(null);
    setDeleteBusy(true);

    try {
      await adminBlogApi.deleteTag(deleteTarget.id);
      setDeleteTarget(null);
      setNotice(adminMessages.blogTagDeleted);
      await loadTags();
    } catch (requestError: unknown) {
      setDeleteError(
        getAdminErrorMessage(requestError, adminMessages.blogTagDeleteError),
      );
    } finally {
      setDeleteBusy(false);
    }
  }

  return (
    <section aria-labelledby="blog-tags-title" className="space-y-4">
      <div>
        <h2
          id="blog-tags-title"
          className="text-lg font-black tracking-tight text-ink"
        >
          {adminMessages.blogTagsTitle}
        </h2>
        <p className="mt-1 text-xs leading-6 text-muted">
          {adminMessages.blogTagsLead}
        </p>
      </div>

      {notice ? (
        <p
          role="status"
          className="rounded-xl border border-mint-200 bg-mint-50 px-3 py-2 text-xs font-medium text-mint-900"
        >
          {notice}
        </p>
      ) : null}

      <form
        onSubmit={(event) => {
          void handleCreate(event);
        }}
        className="grid gap-3 rounded-2xl border border-line bg-paper p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
      >
        <label className="flex flex-col gap-1.5 text-xs font-semibold text-ink-soft">
          <span>{adminMessages.blogTagName}</span>
          <input
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={64}
            className="input-surface py-2 text-xs"
          />
        </label>
        <label className="flex flex-col gap-1.5 text-xs font-semibold text-ink-soft">
          <span>{adminMessages.blogTagSlug}</span>
          <input
            type="text"
            value={slug}
            onChange={(event) => setSlug(event.target.value)}
            maxLength={MAX_TAG_SLUG_LENGTH}
            dir="ltr"
            placeholder="news"
            className="input-surface py-2 text-xs"
          />
          <span className="text-caption font-normal text-muted">
            {adminMessages.blogTagSlugHint}
          </span>
        </label>
        <button
          type="submit"
          disabled={saving}
          className="btn-primary px-4 py-2 text-xs"
        >
          {saving ? adminMessages.saving : adminMessages.blogTagCreate}
        </button>
      </form>

      {formError ? (
        <p
          role="alert"
          className="rounded-xl border border-danger-200 bg-danger-50 px-3 py-2 text-xs font-medium text-danger-800"
        >
          {formError}
        </p>
      ) : null}

      {loading ? (
        <Loading label={adminMessages.loading} />
      ) : error ? (
        <div className="rounded-2xl border border-line bg-paper p-5 text-center">
          <p role="alert" className="text-sm font-medium text-danger-700">
            {error}
          </p>
          <button
            type="button"
            onClick={() => {
              void loadTags();
            }}
            className="btn-secondary mt-3 px-4 py-2 text-xs"
          >
            {adminMessages.retry}
          </button>
        </div>
      ) : tags.length === 0 ? (
        <p className="rounded-2xl border border-line bg-paper p-5 text-center text-sm text-muted">
          {adminMessages.blogTagsEmpty}
        </p>
      ) : (
        <ul className="flex flex-wrap gap-2">
          {tags.map((tag) => (
            <li
              key={tag.id}
              className="inline-flex items-center gap-2 rounded-full border border-line bg-paper py-1.5 pe-2 ps-3.5 text-xs font-semibold text-ink-soft shadow-card"
            >
              <span>{tag.name}</span>
              <span
                dir="ltr"
                className="rounded-full bg-canvas px-2 py-0.5 font-mono text-caption text-muted"
              >
                {tag.slug}
              </span>
              {typeof tag.count === "number" ? (
                <span className="text-caption font-normal text-muted">
                  {tag.count.toLocaleString("fa-IR")}{" "}
                  {adminMessages.blogTagPostsCount}
                </span>
              ) : null}
              <button
                type="button"
                onClick={() => {
                  setDeleteError(null);
                  setDeleteTarget(tag);
                }}
                aria-label={`${adminMessages.blogTagDelete}: ${tag.name}`}
                className="grid h-6 w-6 place-items-center rounded-full text-muted transition-colors hover:bg-danger-50 hover:text-danger-700"
              >
                <span aria-hidden="true" className="text-sm leading-none">
                  ×
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={deleteTarget !== null}
        title={adminMessages.blogTagDeleteTitle}
        description={adminMessages.blogTagDeleteDescription}
        confirmLabel={adminMessages.blogTagDelete}
        error={deleteError}
        busy={deleteBusy}
        onClose={() => {
          if (!deleteBusy) {
            setDeleteTarget(null);
          }
        }}
        onConfirm={() => {
          void handleDelete();
        }}
      />
    </section>
  );
}
