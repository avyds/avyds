import type { ComponentPropsWithoutRef } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { blogMessages } from "@/lib/blog-messages";
import { remarkBlogHeadingIds } from "@/lib/blog-remark-heading-ids";

interface BlogMarkdownProps {
  content: string;
  headingIds: string[];
}

function H2(props: ComponentPropsWithoutRef<"h2">) {
  return (
    <h2
      {...props}
      className="pt-2 text-xl font-black tracking-tight text-ink"
    />
  );
}

function H3(props: ComponentPropsWithoutRef<"h3">) {
  return (
    <h3 {...props} className="pt-1 text-base font-black text-ink" />
  );
}

function H4(props: ComponentPropsWithoutRef<"h4">) {
  return (
    <h4 {...props} className="pt-1 text-sm font-black text-ink" />
  );
}

function P(props: ComponentPropsWithoutRef<"p">) {
  return <p {...props} className="leading-8" />;
}

function A(props: ComponentPropsWithoutRef<"a">) {
  return (
    <a
      {...props}
      className="font-semibold text-mint-700 underline underline-offset-4 hover:text-ink"
    />
  );
}

function Ul(props: ComponentPropsWithoutRef<"ul">) {
  return (
    <ul {...props} className="list-disc space-y-2 pe-1 ps-5 leading-8" />
  );
}

function Ol(props: ComponentPropsWithoutRef<"ol">) {
  return (
    <ol {...props} className="list-decimal space-y-2 pe-1 ps-5 leading-8" />
  );
}

function Blockquote(props: ComponentPropsWithoutRef<"blockquote">) {
  return (
    <blockquote
      {...props}
      className="rounded-xl border-s-4 border-mint-400 bg-canvas px-4 py-3 leading-8 text-ink-soft"
    />
  );
}

function Pre(props: ComponentPropsWithoutRef<"pre">) {
  return (
    <pre
      {...props}
      dir="ltr"
      role="region"
      aria-label={blogMessages.blogCodeBlockLabel}
      tabIndex={0}
      className="overflow-x-auto rounded-xl border border-line bg-ink p-4 text-start text-body leading-7 text-paper focus-visible:outline-2 focus-visible:outline-offset-2 [&_code]:bg-transparent [&_code]:p-0 [&_code]:text-inherit"
    />
  );
}

function Code(props: ComponentPropsWithoutRef<"code">) {
  return (
    <code
      {...props}
      className="rounded-md bg-canvas px-1.5 py-0.5 font-mono text-body text-ink"
    />
  );
}

function Table(props: ComponentPropsWithoutRef<"table">) {
  return (
    <div
      className="overflow-x-auto rounded-xl border border-line focus-visible:outline-2 focus-visible:outline-offset-2"
      role="region"
      aria-label={blogMessages.blogTableLabel}
      tabIndex={0}
    >
      <table {...props} className="w-full text-sm" />
    </div>
  );
}

function Th(props: ComponentPropsWithoutRef<"th">) {
  return (
    <th
      {...props}
      className="border-b border-line bg-canvas px-3 py-2 text-start font-bold text-ink"
    />
  );
}

function Td(props: ComponentPropsWithoutRef<"td">) {
  return <td {...props} className="border-b border-line px-3 py-2" />;
}

/**
 * Server-safe Markdown renderer. Raw HTML in the source is ignored
 * (no rehype-raw), so post content renders as React text nodes and cannot
 * inject scripts. Heading IDs come from `extractBlogToc` via
 * `remarkBlogHeadingIds` to keep the TOC aligned.
 */
export function BlogMarkdown({ content, headingIds }: BlogMarkdownProps) {
  return (
    <div className="space-y-4 text-sm leading-8 text-ink-soft">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkBlogHeadingIds(headingIds)]}
        components={{
          h1: H2,
          h2: H2,
          h3: H3,
          h4: H4,
          h5: H4,
          h6: H4,
          p: P,
          a: A,
          ul: Ul,
          ol: Ol,
          blockquote: Blockquote,
          pre: Pre,
          code: Code,
          table: Table,
          th: Th,
          td: Td,
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
