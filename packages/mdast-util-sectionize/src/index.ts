import type * as mdast from "mdast";
import type * as fromMarkdown from "mdast-util-from-markdown";
import type {} from "mdast-util-to-hast"; // Load Data.hProperties augmentation
import type * as unist from "unist";
import { visitParents } from "unist-util-visit-parents";

declare module "mdast" {
  interface Section extends Node {
    type: "section";
    depth: number;
    children: RootContent[];
  }

  interface SectionEnd extends Node {
    type: "sectionEnd";
    depth: number;
    children: [];
  }

  interface RootContentMap {
    section: Section;
    sectionEnd: SectionEnd;
  }

  interface HeadingData {
    nonSection?: boolean | undefined;
  }
}

function enterSectionEnd(
  this: fromMarkdown.CompileContext,
  token: fromMarkdown.Token,
) {
  this.enter({ type: "sectionEnd", depth: 0, children: [] }, token);
}

function exitSectionEndSequence(
  this: fromMarkdown.CompileContext,
  token: fromMarkdown.Token,
) {
  const node = this.stack.at(-1);
  if (node?.type === "sectionEnd") {
    node.depth = this.sliceSerialize(token).length;
  }
}

function exitSectionEnd(
  this: fromMarkdown.CompileContext,
  token: fromMarkdown.Token,
) {
  this.exit(token);
}

function exitNonSectionMark(
  this: fromMarkdown.CompileContext,
  // token: fromMarkdown.Token, - Consume the token without creating a node.
) {
  // nonSectionMark fires before exit:atxHeading, so the heading is still
  // on the compile stack.
  const node = this.stack.at(-1);
  if (node?.type === "heading") {
    (node.data ?? (node.data = {})).nonSection = true;
  }
}

/**
 * Check if an HTML node is a closing tag whose matching opening tag
 * is before the heading that starts this section.
 */
function isHtmlEndBoundary(
  children: mdast.RootContent[],
  candidateIndex: number,
  startIndex: number,
): boolean {
  const node = children[candidateIndex];
  if (node?.type !== "html") {
    return false;
  }
  const match = /<\/([^>\s]+)\s*>[^<]*$/.exec(node.value);
  if (!match) {
    return false;
  }

  const openTag = new RegExp(`<${match[1]!}\\b[^>]*>`);
  const hasOpenTag = (sib: mdast.RootContent) =>
    sib.type === "html" && openTag.test(sib.value);

  return (
    // If a matching opening tag exists between the heading and this closing tag,
    // the pair is local to this section - not a boundary.
    !children.slice(startIndex + 1, candidateIndex).some(hasOpenTag) &&
    // If a matching opening tag exists before the heading, this closing tag
    // belongs to an outer HTML wrapper - treat it as a section boundary.
    children.slice(0, startIndex).some(hasOpenTag)
  );
}

const wrapHeadingInSection =
  (depth: number) => (heading: mdast.Heading, ancestors: mdast.Parents[]) => {
    const parent = ancestors.at(-1);
    if (!parent || heading.data?.nonSection) {
      return;
    }

    // Heading already inside a section - merge class into parent section.
    if (parent.type === "section") {
      if (parent.data?.hProperties) {
        parent.data.hProperties = {
          ...parent.data.hProperties,
          class: ["level" + depth],
        };
      }
      return;
    }

    // Only sectionize headings that are direct children of root.
    if (parent.type !== "root") {
      return;
    }

    const children = parent.children;
    const startIndex = children.indexOf(heading);
    if (startIndex < 0) {
      return;
    }

    // Find end boundary: a heading or sectionEnd at depth <= current.
    let endIndex = -1;
    let consumeEnd = false;
    for (let i = startIndex + 1; i < children.length; i++) {
      const child = children[i]!;
      if (child.type === "heading" && child.depth <= depth) {
        endIndex = i;
        break;
      }
      if (child.type === "sectionEnd" && child.depth <= depth) {
        endIndex = i;
        // Consume the sectionEnd if it matches this depth exactly.
        if (child.depth === depth) {
          consumeEnd = true;
        }
        break;
      }
      if (isHtmlEndBoundary(children, i, startIndex)) {
        endIndex = i;
        break;
      }
      // jake-low/remark-sectionize has this check,
      // but its intent is unclear (MDX compat?).
      // https://github.com/jake-low/remark-sectionize/blob/80f6306722d4f1b272c5b54c14837e15174fbb4c/index.js#L25
      // if (child.type === "export") {
      //   endIndex = i;
      //   break;
      // }
    }

    // Collect nodes to wrap.
    const sectionChildren = children.slice(
      startIndex,
      endIndex >= 0 ? endIndex : undefined,
    );

    // Replace the wrapped range (+ consumed sectionEnd) with the section.
    const removeCount = sectionChildren.length + (consumeEnd ? 1 : 0);
    children.splice(startIndex, removeCount, {
      type: "section",
      depth,
      children: sectionChildren,
      data: {
        hName: "section",
        hProperties: { class: ["level" + depth] },
      },
    });
  };

function transformSectionize(tree: mdast.Root): void {
  // Process from deepest to shallowest so that inner sections are created
  // first and then collected into outer sections.
  for (let depth = 6; depth > 0; depth--) {
    visitParents(
      tree,
      (node: unist.Node): node is mdast.Heading =>
        node.type === "heading" && (node as mdast.Heading).depth === depth,
      wrapHeadingInSection(depth),
    );
  }

  // Clean up orphan sectionEnd nodes that were not consumed.
  visitParents(
    tree,
    (node): node is mdast.SectionEnd => node.type === "sectionEnd",
    (sectionEnd, ancestors) => {
      const parent = ancestors.at(-1);
      if (parent?.type !== "root") {
        return;
      }
      const children = parent.children;
      const index = children.indexOf(sectionEnd);
      if (index >= 0) {
        children.splice(index, 1);
      }
    },
  );
}

/**
 * Create an extension for `mdast-util-from-markdown` to handle section
 * headings, section-end marks, and non-section marks.
 */
export function sectionizeFromMarkdown(): fromMarkdown.Extension {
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
}
