import { toString as mdastToString } from "mdast-util-to-string";
import type { Heading, Root } from "mdast";
import type { Plugin } from "unified";
import { visit } from "unist-util-visit";

/**
 * Assign precomputed heading IDs (from `extractBlogToc`) to h2/h3 nodes in
 * document order. Both sides walk the same mdast with the same visitor, so
 * IDs stay aligned even with headings inside blockquotes or code-adjacent
 * constructs. Nodes beyond the precomputed list get a deterministic
 * `sec-auto-N` fallback.
 */
export function remarkBlogHeadingIds(ids: string[]): Plugin<[], Root> {
  return () => (tree: Root) => {
    let index = 0;

    visit(tree, "heading", (node: Heading) => {
      if (node.depth !== 2 && node.depth !== 3) {
        return;
      }

      // Mirror extractBlogToc: empty headings consume no ID on either side.
      if (!mdastToString(node).trim()) {
        return;
      }

      const id = index < ids.length ? ids[index] : `sec-auto-${index}`;
      index += 1;

      const data = node.data ?? {};
      const hProperties =
        typeof data.hProperties === "object" && data.hProperties !== null
          ? (data.hProperties as Record<string, unknown>)
          : {};

      node.data = { ...data, hProperties: { ...hProperties, id } };
    });
  };
}
