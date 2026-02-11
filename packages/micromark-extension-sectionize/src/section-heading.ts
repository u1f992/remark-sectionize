import { headingAtx } from "micromark-core-commonmark";
import { splice } from "micromark-util-chunked";
import { types } from "micromark-util-symbol";
import type * as micromark from "micromark-util-types";

import { tokenTypes } from "./token-types.ts";

// headingAtx.resolve is always defined:
// https://github.com/micromark/micromark/blob/micromark-core-commonmark%402.0.3/packages/micromark-core-commonmark/dev/lib/heading-atx.js#L25
const headingAtxResolve = headingAtx.resolve!;

/**
 * ATX heading construct that also recognizes section-end marks and
 * non-section headings (closing hashes).
 *
 * Replaces the built-in `headingAtx` via `disable: { null: ["headingAtx"] }`.
 * The tokenizer is reused from upstream `headingAtx` (micromark-core-commonmark);
 * only the resolver is customized.
 */
export const sectionHeading: micromark.Construct = {
  name: "sectionHeading",
  resolve: resolveSectionHeading,
  tokenize: headingAtx.tokenize,
};

// ---------------------------------------------------------------------------
// Resolver
// ---------------------------------------------------------------------------

function resolveSectionHeading(
  events: micromark.Event[],
  context: micromark.TokenizeContext,
): micromark.Event[] {
  // headingAtx.tokenize always emits at least 4 events before calling ok():
  //   [0] enter:atxHeading - https://github.com/micromark/micromark/blob/micromark-core-commonmark%402.0.3/packages/micromark-core-commonmark/dev/lib/heading-atx.js#L106
  //   [1] enter:atxHeadingSequence - https://github.com/micromark/micromark/blob/micromark-core-commonmark%402.0.3/packages/micromark-core-commonmark/dev/lib/heading-atx.js#L122
  //   [2] exit:atxHeadingSequence - https://github.com/micromark/micromark/blob/micromark-core-commonmark%402.0.3/packages/micromark-core-commonmark/dev/lib/heading-atx.js#L147
  //   ...
  //   [last] exit:atxHeading - https://github.com/micromark/micromark/blob/micromark-core-commonmark%402.0.3/packages/micromark-core-commonmark/dev/lib/heading-atx.js#L171
  // The resolver is never invoked on nok(), so indexed access below is safe.

  const [
    enterAtxHeading,
    enterAtxHeadingSequence,
    exitAtxHeadingSequence,
    ...tailEvents
  ] = events as [
    micromark.Event,
    micromark.Event,
    micromark.Event,
    micromark.Event,
    ...micromark.Event[],
  ];
  // tailEvents is [Event, ...Event[]] so tailEvents[0] is Event (non-undefined).
  // .at(-1) ?? [0] extracts the last event without assertion.
  const exitAtxHeading = tailEvents.at(-1) ?? tailEvents[0];

  // Opening sequence token (shared between enter and exit).
  const openingToken = enterAtxHeadingSequence[1];
  const openingLength = openingToken.end.offset - openingToken.start.offset;

  // Scan raw events for content (atxHeadingText) and additional hash sequences
  // beyond the opening one.
  const innerEvents = events.slice(3, -1);
  const hasContent = innerEvents.some(
    (e) => e[1].type === types.atxHeadingText,
  );
  const hasAdditionalSequence = innerEvents.some(
    (e) => e[0] === "enter" && e[1].type === types.atxHeadingSequence,
  );

  // Case 1: Section-end mark – only hash sequence(s) with no text content and
  // no additional hash sequences (e.g. `##`, `####`, `## `).
  // Note: `# #` has an additional sequence and falls through to case 2/3.
  if (!hasContent && !hasAdditionalSequence) {
    // Token objects are shared between enter/exit events, so renaming the type
    // on the object affects both.
    enterAtxHeading[1].type = tokenTypes.sectionEnd;
    enterAtxHeadingSequence[1].type = tokenTypes.sectionEndSequence;

    // Strip any whitespace events, keep only the four structural events.
    return [
      enterAtxHeading, // enter sectionEnd
      enterAtxHeadingSequence, // enter sectionEndSequence
      exitAtxHeadingSequence, // exit  sectionEndSequence
      exitAtxHeading, // exit  sectionEnd
    ];
  }

  // Detect trailing hash sequence length (scanning from end).
  // All indexed access below is safe: events.length >= 4, scanIdx starts at
  // length - 2 (>= 2), and each branch guard keeps scanIdx in bounds.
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
    headingAtxResolve(events, context);
    insertNonSectionMark(events, context);
    return events;
  }

  // Case 3: Regular heading – will be sectionized by the tree transform.
  return headingAtxResolve(events, context);
}

// ---------------------------------------------------------------------------
// Case 2 helper – insert a zero-width nonSectionMark before exit:atxHeading
// ---------------------------------------------------------------------------

function insertNonSectionMark(
  events: micromark.Event[],
  context: micromark.TokenizeContext,
): void {
  const headingEnd = events[events.length - 1]![1].end;
  const mark: micromark.Token = {
    type: tokenTypes.nonSectionMark,
    start: Object.assign({}, headingEnd),
    end: Object.assign({}, headingEnd),
  };

  splice(events, events.length - 1, 0, [
    ["enter", mark, context],
    ["exit", mark, context],
  ]);
}
