import assert from "node:assert/strict";
import test from "node:test";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import rehypeStringify from "rehype-stringify";
import { remarkSectionize } from "../src/index.ts";

function process(input: string): string {
  return unified()
    .use(remarkParse)
    .use(remarkSectionize)
    .use(remarkRehype)
    .use(rehypeStringify)
    .processSync(input)
    .toString();
}

test("remark-sectionize (basic)", async function (t) {
  await t.test("should expose the public api", async function () {
    assert.deepEqual(Object.keys(await import("../src/index.ts")).sort(), [
      "remarkSectionize",
    ]);
  });

  await t.test("should sectionize a single heading", async function () {
    assert.equal(
      process("## Hello"),
      '<section class="level2"><h2>Hello</h2></section>',
    );
  });

  await t.test("should sectionize heading with content", async function () {
    assert.equal(
      process("## Hello\n\nWorld"),
      '<section class="level2"><h2>Hello</h2><p>World</p></section>',
    );
  });
});

test("remark-sectionize (nested)", async function (t) {
  await t.test("should nest h1 > h2", async function () {
    assert.equal(
      process("# H1\n\n## H2"),
      '<section class="level1"><h1>H1</h1>' +
        '<section class="level2"><h2>H2</h2></section>' +
        "</section>",
    );
  });

  await t.test("should handle h1 through h6", async function () {
    const input = [
      "# Heading 1",
      "## Heading 2",
      "### Heading 3",
      "#### Heading 4",
      "##### Heading 5",
      "###### Heading 6",
    ].join("\n");
    const result = process(input);
    assert.ok(result.includes('<section class="level1">'));
    assert.ok(result.includes('<section class="level2">'));
    assert.ok(result.includes('<section class="level3">'));
    assert.ok(result.includes('<section class="level4">'));
    assert.ok(result.includes('<section class="level5">'));
    assert.ok(result.includes('<section class="level6">'));
    assert.ok(result.includes("<h6>Heading 6</h6>"));
  });

  await t.test(
    "should handle complex nesting (ported from remark-sectionize)",
    async function () {
      const input = [
        "# Heading 1",
        "",
        "Some text under heading 1.",
        "",
        "## Heading 1.1",
        "",
        "Additional text.",
        "",
        "## Heading 1.2",
        "",
        "_More_ additional text.",
        "",
        "### Heading 1.2.1",
        "",
        "> Blockquote",
        "",
        "Text.",
        "",
        "##### Bad heading",
        "",
        "Lorem ipsum.",
        "",
        "### Heading 1.2.2",
        "",
        "Dolor sit amet.",
        "",
        "# Heading 2",
        "",
        "Another top level heading.",
        "",
        "###### Another bad heading",
        "",
        "When will it end?",
      ].join("\n");
      const result = process(input);

      // Two top-level sections
      assert.ok(result.startsWith('<section class="level1">'));
      // Should contain nested sections
      assert.ok(result.includes('<section class="level2">'));
      assert.ok(result.includes('<section class="level3">'));
      assert.ok(result.includes('<section class="level5">'));
      assert.ok(result.includes('<section class="level6">'));
      // Blockquote should be inside section, not wrapped itself
      assert.ok(result.includes("<blockquote>"));
    },
  );
});

test("remark-sectionize (orphan nodes at start)", async function (t) {
  await t.test(
    "should leave orphan nodes before first heading (ported from remark-sectionize)",
    async function () {
      const input = [
        "Some orphan text.",
        "",
        "> An orphan blockquote.",
        "",
        "## Heading 1",
        "",
        "Some text under heading 1.",
        "",
        "## Heading 2",
        "",
        "Additional text.",
      ].join("\n");
      const result = process(input);

      // Orphan paragraph and blockquote appear before sections
      assert.ok(result.startsWith("<p>Some orphan text.</p>"));
      assert.ok(result.includes("<blockquote>"));
      // Sections follow
      assert.ok(result.includes('<section class="level2">'));
    },
  );
});

test("remark-sectionize (non-section headings)", async function (t) {
  await t.test(
    "should not sectionize heading with closing hashes",
    async function () {
      assert.equal(process("### Not Sectionize ###"), "<h3>Not Sectionize</h3>");
    },
  );

  await t.test(
    "should sectionize heading with insufficient closing hashes",
    async function () {
      const result = process("### Sectionize ##");
      assert.equal(
        result,
        '<section class="level3"><h3>Sectionize</h3></section>',
      );
    },
  );
});

test("remark-sectionize (section-end marks)", async function (t) {
  await t.test("should end section with section-end mark", async function () {
    const input = [
      "## Heading",
      "",
      "Content",
      "",
      "##",
      "",
      "Outside",
    ].join("\n");
    const result = process(input);
    assert.equal(
      result,
      '<section class="level2"><h2>Heading</h2><p>Content</p></section>\n<p>Outside</p>',
    );
  });

  await t.test(
    "should handle nested section-end marks (ported from VFM)",
    async function () {
      const input = [
        "# Heading 1",
        "",
        "Depth 1",
        "",
        "## Heading 2",
        "",
        "Depth 2",
        "",
        "### Heading 3",
        "",
        "Depth 3",
        "",
        "#### Heading 4",
        "",
        "Depth 4",
        "",
        "##### Heading 5",
        "",
        "Depth 5",
        "",
        "###### Heading 6",
        "",
        "Depth 6",
        "",
        "######",
        "",
        "Depth 5 again",
        "",
        "####",
        "",
        "Depth 3 again",
        "",
        "##",
        "",
        "Depth 1 again",
      ].join("\n");
      const result = process(input);

      // "Depth 5 again" should be inside the h5 section (after h6 section ends)
      assert.ok(result.includes("<p>Depth 5 again</p>"));
      // "Depth 3 again" should be inside the h3 section
      assert.ok(result.includes("<p>Depth 3 again</p>"));
      // "Depth 1 again" should be inside the h1 section
      assert.ok(result.includes("<p>Depth 1 again</p>"));
      // Section-end marks should NOT appear in output
      assert.ok(!result.includes("<h2></h2>"));
      assert.ok(!result.includes("<h4></h4>"));
      assert.ok(!result.includes("<h6></h6>"));
    },
  );
});

test("remark-sectionize (HTML end tag boundary)", async function (t) {
  await t.test(
    "should end section at HTML closing tag (ported from VFM)",
    async function () {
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
      // Use allowDangerousHtml to preserve HTML blocks in output.
      const result = unified()
        .use(remarkParse)
        .use(remarkSectionize)
        .use(remarkRehype, { allowDangerousHtml: true })
        .use(rehypeStringify, { allowDangerousHtml: true })
        .processSync(input)
        .toString();

      // h3 section should be inside the <aside> wrapper
      assert.ok(result.includes('<section class="level3">'));
      // Two h2 sections should be siblings inside h1
      const h2Sections = (result.match(/<section class="level2">/g) || [])
        .length;
      assert.equal(h2Sections, 2);
      // </aside> should be inside h2-1 section, not after it
      assert.ok(result.includes("</aside></section>"));
      // h3 section should end before </aside>
      assert.ok(
        result.includes(
          '<section class="level3"><h3>NOTE</h3><p>This is a note.</p></section>',
        ),
      );
    },
  );
});

test("remark-sectionize (blockquote)", async function (t) {
  await t.test(
    "should not sectionize headings inside blockquotes",
    async function () {
      assert.equal(
        process("> # Not Sectionize"),
        "<blockquote>\n<h1>Not Sectionize</h1>\n</blockquote>",
      );
    },
  );
});

test("remark-sectionize (edge cases)", async function (t) {
  await t.test("should treat 7+ hashes as paragraph", async function () {
    assert.equal(process("####### text"), "<p>####### text</p>");
  });

  await t.test(
    "should handle sibling sections with content",
    async function () {
      const input = "# H1\n\n## H2a\n\n# H1b";
      const result = process(input);
      // Two h1 sections
      const sectionCount = (result.match(/<section class="level1">/g) || [])
        .length;
      assert.equal(sectionCount, 2);
    },
  );
});
