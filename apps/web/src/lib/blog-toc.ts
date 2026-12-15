import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { toString as mdastToString } from "mdast-util-to-string";
import type { Heading, Root } from "mdast";
import { unified } from "unified";
import { visit } from "unist-util-visit";

export interface BlogTocEntry {
  id: string;
  level: 2 | 3;
  text: string;
}

const HEADING_ID_PREFIX = "sec";

function parseMarkdown(markdown: string): Root {
  return unified().use(remarkParse).use(remarkGfm).parse(markdown);
}

/**
 * Extract h2/h3 headings in document order. IDs are positional (`sec-0`,
 * `sec-1`, ...) so they stay aligned with `remarkHeadingIds`, which walks
 * the same tree in the same order.
 */
export function extractBlogToc(markdown: string): BlogTocEntry[] {
  const tree = parseMarkdown(markdown);
  const entries: BlogTocEntry[] = [];

  visit(tree, "heading", (node: Heading) => {
    if (node.depth !== 2 && node.depth !== 3) {
      return;
    }

    const text = mdastToString(node).trim();

    if (!text) {
      return;
    }

    entries.push({
      id: `${HEADING_ID_PREFIX}-${entries.length}`,
      level: node.depth,
      text,
    });
  });

  return entries;
}
