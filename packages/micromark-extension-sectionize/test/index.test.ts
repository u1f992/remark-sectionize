import assert from "node:assert/strict";
import test from "node:test";
import { micromark } from "micromark";
import { sectionize } from "../src/index.ts";

function m(input: string): string {
  return micromark(input, { extensions: [sectionize()] });
}

test("micromark-extension-sectionize (core)", async (t) => {
  await t.test("should expose the public api", async () => {
    assert.deepEqual(Object.keys(await import("../src/index.ts")).sort(), [
      "sectionize",
    ]);
  });
});

test("micromark-extension-sectionize (regular headings)", async (t) => {
  await t.test("should parse h1", async () => {
    assert.equal(m("# Hello"), "<h1>Hello</h1>");
  });

  await t.test("should parse h2", async () => {
    assert.equal(m("## Hello"), "<h2>Hello</h2>");
  });

  await t.test("should parse h6", async () => {
    assert.equal(m("###### Hello"), "<h6>Hello</h6>");
  });

  await t.test("should parse heading with inline content", async () => {
    assert.equal(m("## **bold** text"), "<h2><strong>bold</strong> text</h2>");
  });

  await t.test("should reject 7+ hashes as paragraph", async () => {
    assert.equal(m("####### text"), "<p>####### text</p>");
  });
});

test("micromark-extension-sectionize (section-end marks)", async (t) => {
  await t.test("should produce no HTML for ##", async () => {
    assert.equal(m("##"), "");
  });

  await t.test("should produce no HTML for ####", async () => {
    assert.equal(m("####"), "");
  });

  await t.test("should produce no HTML for # (depth 1)", async () => {
    assert.equal(m("#"), "");
  });

  await t.test(
    "should produce no HTML for ## with trailing space",
    async () => {
      assert.equal(m("##  "), "");
    },
  );

  await t.test("should produce no HTML for ######", async () => {
    assert.equal(m("######"), "");
  });
});

test("micromark-extension-sectionize (non-section headings)", async (t) => {
  await t.test("should parse closing hashes (equal)", async () => {
    assert.equal(m("### Foo ###"), "<h3>Foo</h3>");
  });

  await t.test("should parse closing hashes (more)", async () => {
    assert.equal(m("## Bar ####"), "<h2>Bar</h2>");
  });

  await t.test(
    "should treat insufficient closing hashes as regular heading",
    async () => {
      // Trailing ## (2) < opening ### (3), so this is a regular heading
      assert.equal(m("### Foo ##"), "<h3>Foo</h3>");
    },
  );

  await t.test("should handle empty heading with closing hashes", async () => {
    // `# #` has no text content but has additional sequence
    assert.equal(m("# #"), "<h1></h1>");
  });
});

test("micromark-extension-sectionize (mixed document)", async (t) => {
  await t.test(
    "should handle headings and section-end marks together",
    async () => {
      const input = "## Hello\n\nworld\n\n##\n\norphan";
      const result = m(input);
      assert.ok(result.includes("<h2>Hello</h2>"));
      assert.ok(result.includes("<p>world</p>"));
      assert.ok(!result.includes("<h2></h2>")); // ## should not produce heading
      assert.ok(result.includes("<p>orphan</p>"));
    },
  );
});
