import assert from "node:assert/strict";
import test from "node:test";
import type { Blockquote, Root, RootContent } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { sectionize } from "micromark-extension-sectionize";
import { sectionizeFromMarkdown } from "../src/index.ts";

type Section = Extract<RootContent, { type: "section" }>;
type SectionData = { hProperties: { class: string[] } };

function parse(input: string) {
  return fromMarkdown(input, {
    extensions: [sectionize()],
    mdastExtensions: [sectionizeFromMarkdown()],
  });
}

test("mdast-util-sectionize (section wrapping)", async function (t) {
  await t.test("should wrap h2 in section", async function () {
    const tree = parse("## Hello");
    assert.equal(tree.children.length, 1);
    const section = tree.children[0]!;
    assert.equal(section.type, "section");
    assert.equal((section as Section).depth, 2);
    assert.equal(section.children.length, 1);
    assert.equal(section.children[0]!.type, "heading");
  });

  await t.test("should set class=levelN on section", async function () {
    const tree = parse("### Hello");
    const section = tree.children[0]!;
    assert.equal(section.type, "section");
    assert.deepEqual(
      ((section as Section).data as SectionData).hProperties.class,
      ["level3"],
    );
  });

  await t.test("should nest sections", async function () {
    const tree = parse("# H1\n## H2\n### H3");
    assert.equal(tree.children.length, 1);
    const s1 = tree.children[0]!;
    assert.equal(s1.type, "section");
    assert.equal((s1 as Section).depth, 1);
    // s1 has: heading(1), section(2)
    assert.equal(s1.children.length, 2);
    assert.equal(s1.children[0]!.type, "heading");
    const s2 = s1.children[1]!;
    assert.equal(s2.type, "section");
    assert.equal((s2 as Section).depth, 2);
    // s2 has: heading(2), section(3)
    assert.equal(s2.children.length, 2);
    const s3 = s2.children[1]!;
    assert.equal(s3.type, "section");
    assert.equal((s3 as Section).depth, 3);
  });

  await t.test(
    "should handle sibling sections at same depth",
    async function () {
      const tree = parse("## A\n\ntext\n\n## B\n\nmore");
      // Two sibling sections at depth 2
      assert.equal(tree.children.length, 2);
      assert.equal(tree.children[0]!.type, "section");
      assert.equal(tree.children[1]!.type, "section");
      assert.equal((tree.children[0] as Section).depth, 2);
      assert.equal((tree.children[1] as Section).depth, 2);
    },
  );
});

test("mdast-util-sectionize (orphan nodes)", async function (t) {
  await t.test(
    "should leave orphan nodes before first heading",
    async function () {
      const tree = parse("Orphan text.\n\n## Heading");
      assert.equal(tree.children.length, 2);
      assert.equal(tree.children[0]!.type, "paragraph");
      assert.equal(tree.children[1]!.type, "section");
    },
  );
});

test("mdast-util-sectionize (non-section headings)", async function (t) {
  await t.test(
    "should not sectionize heading with closing hashes",
    async function () {
      const tree = parse("### Foo ###");
      // Not wrapped in section because of closing hashes
      assert.equal(tree.children.length, 1);
      assert.equal(tree.children[0]!.type, "heading");
    },
  );

  await t.test(
    "should sectionize heading with insufficient closing hashes",
    async function () {
      const tree = parse("### Foo ##");
      assert.equal(tree.children.length, 1);
      assert.equal(tree.children[0]!.type, "section");
    },
  );
});

test("mdast-util-sectionize (section-end marks)", async function (t) {
  await t.test("should consume section-end mark at same depth", async function () {
    const tree = parse("## Heading\n\nContent\n\n##\n\nOutside");
    // section(2) wraps heading + content, ## is consumed, "Outside" is outside
    assert.equal(tree.children.length, 2);
    assert.equal(tree.children[0]!.type, "section");
    assert.equal(tree.children[1]!.type, "paragraph");
  });

  await t.test("should remove orphan section-end marks", async function () {
    const tree = parse("text\n\n##");
    // Orphan ## is cleaned up
    assert.equal(tree.children.length, 1);
    assert.equal(tree.children[0]!.type, "paragraph");
  });
});

test("mdast-util-sectionize (export node boundary)", async function (t) {
  await t.test(
    "should treat export node as section boundary",
    async function () {
      // Standard parser does not produce export nodes, so manually inject one.
      const tree = parse("## Heading\n\nContent");
      // Insert a synthetic export node after the section's content
      const section = tree.children[0]!;
      assert.equal(section.type, "section");
      // Unwrap: put children back into root and add export node
      const heading = (section as Section).children[0]!;
      const para = (section as Section).children[1]!;
      tree.children = [
        heading,
        para,
        { type: "export", value: "export const a = 1", data: {} } as unknown as RootContent,
        { type: "paragraph", children: [{ type: "text", value: "After export" }] } as unknown as RootContent,
      ];
      // Re-run the transform by re-parsing with the export node
      // Instead, we test by parsing fresh and injecting before the transform.
      // Since transformSectionize is called internally, we test via a full
      // round-trip: parse without sectionize, inject export node, then
      // use fromMarkdown which runs the transform.
      const { fromMarkdown: fm } = await import("mdast-util-from-markdown");
      const raw = fm("## Heading\n\nContent\n\nAfter export");
      // Inject an export node between "Content" and "After export"
      raw.children.splice(
        2,
        0,
        { type: "export", value: "export const a = 1" } as unknown as RootContent,
      );
      // Now run the sectionize transform manually
      const { sectionizeFromMarkdown: sfm } = await import("../src/index.ts");
      const ext = sfm();
      // The transform is in ext.transforms[0]
      (ext.transforms![0] as (tree: Root) => void)(raw);
      // heading + content should be in section, export + "After export" outside
      assert.equal(raw.children[0]!.type, "section");
      assert.equal((raw.children[0] as Section).children.length, 2);
      assert.equal(raw.children[1]!.type, "export");
      assert.equal(raw.children[2]!.type, "paragraph");
    },
  );
});

test("mdast-util-sectionize (HTML end tag boundary)", async function (t) {
  await t.test(
    "should end section at HTML closing tag whose opening is before heading",
    async function () {
      // Ported from VFM "HTML block with headings" test
      const input = [
        "# Heading 1",
        "",
        "## Heading 2-1",
        "",
        '<aside class="note">',
        "",
        "### NOTE",
        "",
        "This is a note.",
        "",
        "</aside>",
        "",
        "## Heading 2-2",
      ].join("\n");
      const tree = parse(input);

      // Root: one top-level section (h1)
      assert.equal(tree.children.length, 1);
      const s1 = tree.children[0]!;
      assert.equal(s1.type, "section");
      assert.equal((s1 as Section).depth, 1);

      // s1 children: heading(1), section(2 "Heading 2-1"), section(2 "Heading 2-2")
      assert.equal(s1.children.length, 3);
      assert.equal(s1.children[0]!.type, "heading");

      const s2a = s1.children[1]!;
      assert.equal(s2a.type, "section");
      assert.equal((s2a as Section).depth, 2);

      const s2b = s1.children[2]!;
      assert.equal(s2b.type, "section");
      assert.equal((s2b as Section).depth, 2);

      // s2a children: heading(2), html(<aside>), section(3 "NOTE"), html(</aside>)
      // The h3 section ends at </aside> (boundary), not at h2-2
      assert.equal(s2a.children.length, 4);
      assert.equal(s2a.children[0]!.type, "heading"); // ## Heading 2-1
      assert.equal(s2a.children[1]!.type, "html"); // <aside>
      assert.equal(s2a.children[2]!.type, "section"); // section(3)
      assert.equal(s2a.children[3]!.type, "html"); // </aside>

      // section(3) children: heading(3), paragraph
      const s3 = s2a.children[2]!;
      assert.equal((s3 as Section).depth, 3);
      assert.equal(s3.children.length, 2);
      assert.equal(s3.children[0]!.type, "heading");
      assert.equal(s3.children[1]!.type, "paragraph");
    },
  );
});

test("mdast-util-sectionize (blockquote)", async function (t) {
  await t.test(
    "should not sectionize headings inside blockquotes",
    async function () {
      const tree = parse("> # Heading");
      assert.equal(tree.children.length, 1);
      assert.equal(tree.children[0]!.type, "blockquote");
      const bq = tree.children[0]!;
      // The heading inside the blockquote should NOT be wrapped in a section
      assert.equal((bq as Blockquote).children[0]!.type, "heading");
    },
  );
});

test("mdast-util-sectionize (isDuplicated property merge)", async function (t) {
  await t.test(
    "should still produce correct sibling sections when isDuplicated fires",
    async function () {
      // Two headings at same depth: the first wraps both in a section,
      // then visitParents finds the second heading inside the section
      // and triggers the isDuplicated merge path.
      const tree = parse("## A\n\ntext\n\n## B\n\nmore");
      // Should produce two sibling sections at depth 2
      assert.equal(tree.children.length, 2);
      assert.equal(tree.children[0]!.type, "section");
      assert.equal(tree.children[1]!.type, "section");
      assert.equal((tree.children[0] as Section).depth, 2);
      assert.equal((tree.children[1] as Section).depth, 2);
      // Both sections should have proper class
      assert.deepEqual(
        ((tree.children[0] as Section).data as SectionData).hProperties.class,
        ["level2"],
      );
      assert.deepEqual(
        ((tree.children[1] as Section).data as SectionData).hProperties.class,
        ["level2"],
      );
    },
  );
});
