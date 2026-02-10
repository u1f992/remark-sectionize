import type { Processor } from "unified";
import { sectionizeFromMarkdown } from "mdast-util-sectionize";
import { sectionize } from "micromark-extension-sectionize";

/**
 * Remark plugin to sectionize headings.
 *
 * Wraps each heading and its following content in a `<section>` element.
 * Supports section-end marks (`##` on its own line) and non-section headings
 * (closing hashes, e.g. `### Foo ###`).
 */
export default function remarkSectionize(this: Processor): undefined {
  const data = this.data() as Record<string, unknown>;

  const micromarkExtensions =
    (data.micromarkExtensions as unknown[]) ||
    (data.micromarkExtensions = [] as unknown[]);
  const fromMarkdownExtensions =
    (data.fromMarkdownExtensions as unknown[]) ||
    (data.fromMarkdownExtensions = [] as unknown[]);

  micromarkExtensions.push(sectionize());
  fromMarkdownExtensions.push(sectionizeFromMarkdown());
}
