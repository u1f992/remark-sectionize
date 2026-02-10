import type { Construct, Event, Token, TokenizeContext } from "micromark-util-types";
import { headingAtx } from "micromark-core-commonmark";
import { splice } from "micromark-util-chunked";
import { types } from "micromark-util-symbol";
import { tokenTypes as t } from "./token-types.ts";

/**
 * ATX heading construct that also recognizes section-end marks and
 * non-section headings (closing hashes).
 *
 * Replaces the built-in `headingAtx` via `disable: { null: ["headingAtx"] }`.
 * The tokenizer is reused from upstream `headingAtx` (micromark-core-commonmark);
 * only the resolver is customized.
 */
export const sectionHeading: Construct = {
  name: "sectionHeading",
  resolve: resolveSectionHeading,
  tokenize: headingAtx.tokenize,
};

// ---------------------------------------------------------------------------
// Resolver
// ---------------------------------------------------------------------------

function resolveSectionHeading(
  events: Event[],
  context: TokenizeContext,
): Event[] {
  // Opening sequence token (shared between enter at [1] and exit at [2]).
  const openingToken = events[1]![1];
  const openingLength = openingToken.end.offset - openingToken.start.offset;

  // Scan raw events for content (atxHeadingText) and additional hash sequences
  // beyond the opening one.
  let hasContent = false;
  let hasAdditionalSequence = false;
  for (let i = 3; i < events.length - 1; i++) {
    if (events[i]![1].type === types.atxHeadingText) {
      hasContent = true;
      break;
    }
    if (
      events[i]![0] === "enter" &&
      events[i]![1].type === types.atxHeadingSequence
    ) {
      hasAdditionalSequence = true;
    }
  }

  // Case 1: Section-end mark – only hash sequence(s) with no text content and
  // no additional hash sequences (e.g. `##`, `####`, `## `).
  // Note: `# #` has an additional sequence and falls through to case 2/3.
  if (!hasContent && !hasAdditionalSequence) {
    return resolveSectionEnd(events);
  }

  // Detect trailing hash sequence length (scanning from end).
  let trailingLength = 0;
  let scanIdx = events.length - 2;
  // Skip optional trailing whitespace after the hash sequence.
  if (events[scanIdx]![1].type === types.whitespace) {
    scanIdx -= 2;
  }
  // A trailing sequence must be preceded by whitespace (CommonMark rule).
  if (
    scanIdx > 2 &&
    events[scanIdx]![1].type === types.atxHeadingSequence &&
    scanIdx >= 4 &&
    events[scanIdx - 2]![1].type === types.whitespace
  ) {
    trailingLength =
      events[scanIdx]![1].end.offset - events[scanIdx]![1].start.offset;
  }

  // Case 2: Non-section heading – trailing hash count >= opening hash count
  // (e.g. `### Foo ###`).
  if (trailingLength >= openingLength) {
    headingAtx.resolve!(events, context);
    insertNonSectionMark(events, context);
    return events;
  }

  // Case 3: Regular heading – will be sectionized by the tree transform.
  return headingAtx.resolve!(events, context);
}

// ---------------------------------------------------------------------------
// Case 1 helper – rewrite tokens for a section-end mark
// ---------------------------------------------------------------------------

function resolveSectionEnd(events: Event[]): Event[] {
  // Token objects are shared between enter/exit events, so renaming the type
  // on the object affects both.
  events[0]![1].type = t.sectionEnd;
  events[1]![1].type = t.sectionEndSequence;

  // Strip any whitespace events, keep only the four structural events.
  return [
    events[0]!, // enter sectionEnd
    events[1]!, // enter sectionEndSequence
    events[2]!, // exit  sectionEndSequence
    events[events.length - 1]!, // exit  sectionEnd
  ];
}

// ---------------------------------------------------------------------------
// Case 2 helper – insert a zero-width nonSectionMark before exit:atxHeading
// ---------------------------------------------------------------------------

function insertNonSectionMark(
  events: Event[],
  context: TokenizeContext,
): void {
  const headingEnd = events[events.length - 1]![1].end;
  const mark: Token = {
    type: t.nonSectionMark,
    start: Object.assign({}, headingEnd),
    end: Object.assign({}, headingEnd),
  };

  splice(events, events.length - 1, 0, [
    ["enter", mark, context],
    ["exit", mark, context],
  ]);
}
