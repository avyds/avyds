import Link from "next/link";
import type { BlogTocEntry } from "@/lib/blog-toc";
import { blogMessages } from "@/lib/blog-messages";

interface BlogTocProps {
  entries: BlogTocEntry[];
}

export function BlogToc({ entries }: BlogTocProps) {
  if (entries.length === 0) {
    return null;
  }

  return (
    <nav
      aria-label={blogMessages.blogTocTitle}
      className="rounded-2xl border border-line bg-canvas p-5"
    >
      <h2 className="text-sm font-black text-ink">
        {blogMessages.blogTocTitle}
      </h2>
      <ul className="mt-3 space-y-0">
        {entries.map((entry) => (
          <li
            key={entry.id}
            className={entry.level === 3 ? "ps-4" : undefined}
          >
            <Link
              href={`#${entry.id}`}
              className="inline-flex min-h-11 items-center text-body font-semibold leading-7 text-muted hover:text-ink hover:underline hover:underline-offset-4"
            >
              {entry.text}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
