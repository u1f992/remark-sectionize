/**
 * Section wrapping algorithm for mdast trees.
 *
 * Conceptual lineage:
 * - remark-sectionize (2019 Jake Low, MIT) — original depth-first section
 *   wrapping.  https://github.com/jake-low/remark-sectionize
 * - VFM section.ts (2020 Yasuaki Uechi, 2021+ Akabeko, MIT) — extended with
 *   section-end marks, non-section headings, blockquote exclusion, HTML
 *   end-tag boundaries, levelN classes, and duplicate-section merging.
 *   https://github.com/vivliostyle/vfm  ref commit: fdc25b5
 * - This implementation: micromark-based tokenization + mdast tree transform.
 *   Section-end / non-section detection is handled at the token level
 *   (micromark-extension-sectionize), so VFile source access is not needed.
 */

import type {
  CompileContext,
  Extension as FromMarkdownExtension,
  Token,
} from "mdast-util-from-markdown";
import type { Heading, Parent, Root, RootContent } from "mdast";
import type { Position } from "unist";
import { visitParents } from "unist-util-visit-parents";
// Load Data.hProperties augmentation from mdast-util-to-hast
import type {} from "mdast-util-to-hast";

// ---------------------------------------------------------------------------
// Custom mdast node types
// ---------------------------------------------------------------------------

interface Section {
  type: "section";
  depth: number;
  children: RootContent[];
  data?: Record<string, unknown> | undefined;
  position?: Position | undefined;
}

interface SectionEnd {
  type: "sectionEnd";
  depth: number;
  children: [];
  data?: Record<string, unknown> | undefined;
  position?: Position | undefined;
}

declare module "mdast" {
  interface RootContentMap {
    section: Section;
    sectionEnd: SectionEnd;
  }
}

// ---------------------------------------------------------------------------
// fromMarkdown extension
// ---------------------------------------------------------------------------

/**
 * Create an extension for `mdast-util-from-markdown` to handle section
 * headings, section-end marks, and non-section marks.
 */
export function sectionizeFromMarkdown(): FromMarkdownExtension {
  return {
    enter: {
      sectionEnd: enterSectionEnd,
    },
    exit: {
      sectionEndSequence: exitSectionEndSequence,
      sectionEnd: exitSectionEnd,
      nonSectionMark: exitNonSectionMark,
    },
    transforms: [transformSectionize],
  };

  function enterSectionEnd(this: CompileContext, token: Token): undefined {
    this.enter({ type: "sectionEnd", depth: 0, children: [] }, token);
  }

  function exitSectionEndSequence(
    this: CompileContext,
    token: Token,
  ): undefined {
    const node = this.stack[this.stack.length - 1];
    if (node && node.type === "sectionEnd") {
      (node as SectionEnd).depth = this.sliceSerialize(token).length;
    }
  }

  function exitSectionEnd(this: CompileContext, token: Token): undefined {
    this.exit(token);
  }

  function exitNonSectionMark(this: CompileContext, token: Token): undefined {
    // nonSectionMark fires before exit:atxHeading, so the heading is still
    // on the compile stack.
    const node = this.stack[this.stack.length - 1];
    if (node && node.type === "heading") {
      const data = node.data || (node.data = {});
      (data as Record<string, unknown>).nonSection = true;
    }
    // Consume the token without creating a node.
    void token;
  }
}

// ---------------------------------------------------------------------------
// HTML end-tag boundary detection
//
// Ported from VFM section.ts `isHtmlEnd` (ref commit: fdc25b5).
// Algorithm identical; refactored from findAfter() to explicit loops.
// Regexes unchanged: /<\/([^>\s]+)\s*>[^<]*$/ and /<${tag}\b[^>]*>/
// ---------------------------------------------------------------------------

/**
 * Check if an HTML node is a closing tag whose matching opening tag
 * is before the heading that starts this section.
 */
function isHtmlEndBoundary(
  children: RootContent[],
  candidateIndex: number,
  startIndex: number,
): boolean {
  const node = children[candidateIndex]!;
  if (node.type !== "html") return false;

  const match = /<\/([^>\s]+)\s*>[^<]*$/.exec(
    (node as { type: "html"; value: string }).value,
  );
  if (!match) return false;

  const tag = match[1]!;
  const openTagRegex = new RegExp(`<${tag}\\b[^>]*>`);

  // If a matching opening tag exists between the heading and this closing tag,
  // the pair is local to this section – not a boundary.
  for (let j = startIndex + 1; j < candidateIndex; j++) {
    const sib = children[j]!;
    if (
      sib.type === "html" &&
      openTagRegex.test((sib as { type: "html"; value: string }).value)
    ) {
      return false;
    }
  }

  // If a matching opening tag exists before the heading, this closing tag
  // belongs to an outer HTML wrapper – treat it as a section boundary.
  for (let j = 0; j < startIndex; j++) {
    const sib = children[j]!;
    if (
      sib.type === "html" &&
      openTagRegex.test((sib as { type: "html"; value: string }).value)
    ) {
      return true;
    }
  }

  return false;
}

// ---------------------------------------------------------------------------
// Tree transform – wrap headings in <section> elements
//
// Algorithm derived from VFM section.ts `sectionizeIfRequired` + `mdast`
// (ref commit: fdc25b5).
// VFM features retained: depth 6→1 processing, blockquote exclusion,
// duplicate-section merge, HTML end-tag boundaries, levelN classes.
// VFM features omitted: hidden attribute handling.
// Architecture change: section-end / non-section detection moved to
// micromark tokenization layer (no VFile access needed).
// ---------------------------------------------------------------------------

function transformSectionize(tree: Root): void {
  // Process from deepest to shallowest so that inner sections are created
  // first and then collected into outer sections.
  for (let depth = 6; depth > 0; depth--) {
    visitParents(
      tree,
      (node): node is Heading =>
        node.type === "heading" && (node as Heading).depth === depth,
      (node, ancestors) => {
        const heading = node;
        const parent = ancestors[ancestors.length - 1] as Parent | undefined;
        if (!parent) return;

        // Skip headings marked as non-section (closing hashes).
        if ((heading.data as Record<string, unknown> | undefined)?.nonSection)
          return;

        // Skip headings inside blockquotes.
        if (parent.type === "blockquote") return;

        // Heading already inside a section – merge class into parent section.
        if (parent.type === "section") {
          const parentSection = parent as unknown as Section;
          if (parentSection.data?.hProperties) {
            const hProperties: Record<string, unknown> = {
              class: ["level" + depth],
            };
            parentSection.data.hProperties = {
              ...(parentSection.data.hProperties as Record<string, unknown>),
              ...hProperties,
            };
          }
          return;
        }

        const children = parent.children as RootContent[];
        const startIndex = children.indexOf(heading as unknown as RootContent);
        if (startIndex < 0) return;

        // Find end boundary: a heading or sectionEnd at depth <= current.
        let endIndex = -1;
        let consumeEnd = false;
        for (let i = startIndex + 1; i < children.length; i++) {
          const child = children[i]!;
          if (child.type === "heading" && (child as Heading).depth <= depth) {
            endIndex = i;
            break;
          }
          if (
            child.type === "sectionEnd" &&
            (child as SectionEnd).depth <= depth
          ) {
            endIndex = i;
            // Consume the sectionEnd if it matches this depth exactly.
            if ((child as SectionEnd).depth === depth) {
              consumeEnd = true;
            }
            break;
          }
          if ((child as { type: string }).type === "export") {
            endIndex = i;
            break;
          }
          if (isHtmlEndBoundary(children, i, startIndex)) {
            endIndex = i;
            break;
          }
        }

        // Collect nodes to wrap.
        const sectionChildren = children.slice(
          startIndex,
          endIndex >= 0 ? endIndex : undefined,
        );

        const section: Section = {
          type: "section",
          depth,
          children: sectionChildren,
          data: {
            hName: "section",
            hProperties: { class: ["level" + depth] },
          },
        };

        // Replace the wrapped range (+ consumed sectionEnd) with the section.
        const removeCount = sectionChildren.length + (consumeEnd ? 1 : 0);
        children.splice(
          startIndex,
          removeCount,
          section as unknown as RootContent,
        );
      },
    );
  }

  // Clean up orphan sectionEnd nodes that were not consumed.
  visitParents(
    tree,
    (node): node is SectionEnd => node.type === "sectionEnd",
    (node, ancestors) => {
      const parent = ancestors[ancestors.length - 1] as Parent | undefined;
      if (!parent) return;
      const children = parent.children as RootContent[];
      const index = children.indexOf(node as unknown as RootContent);
      if (index >= 0) {
        children.splice(index, 1);
      }
    },
  );
}
