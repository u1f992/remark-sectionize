import type {
  Construct,
  Event,
  State,
  Token,
  TokenizeContext,
  Tokenizer,
} from "micromark-util-types";
import { factorySpace } from "micromark-factory-space";
import {
  markdownLineEnding,
  markdownLineEndingOrSpace,
  markdownSpace,
} from "micromark-util-character";
import { splice } from "micromark-util-chunked";
import { codes, constants, types } from "micromark-util-symbol";
import { tokenTypes as t } from "./token-types.ts";

/**
 * ATX heading construct that also recognizes section-end marks and
 * non-section headings (closing hashes).
 *
 * Replaces the built-in `headingAtx` via `disable: { null: ["headingAtx"] }`.
 */
export const sectionHeading: Construct = {
  name: "sectionHeading",
  resolve: resolveSectionHeading,
  tokenize: tokenizeSectionHeading,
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
    resolveStandardHeading(events, context);
    insertNonSectionMark(events, context);
    return events;
  }

  // Case 3: Regular heading – will be sectionized by the tree transform.
  resolveStandardHeading(events, context);
  return events;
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
// Standard heading resolution (ported from heading-atx.js)
// ---------------------------------------------------------------------------

function resolveStandardHeading(
  events: Event[],
  context: TokenizeContext,
): void {
  let contentEnd = events.length - 2;
  let contentStart = 3;

  // Prefix whitespace, part of the opening.
  if (events[contentStart]![1].type === types.whitespace) {
    contentStart += 2;
  }

  // Suffix whitespace, part of the closing.
  if (
    contentEnd - 2 > contentStart &&
    events[contentEnd]![1].type === types.whitespace
  ) {
    contentEnd -= 2;
  }

  // Suffix hash sequence (closing hashes).
  if (
    events[contentEnd]![1].type === types.atxHeadingSequence &&
    (contentStart === contentEnd - 1 ||
      (contentEnd - 4 > contentStart &&
        events[contentEnd - 2]![1].type === types.whitespace))
  ) {
    contentEnd -= contentStart + 1 === contentEnd ? 2 : 4;
  }

  if (contentEnd > contentStart) {
    const content: Token = {
      type: types.atxHeadingText,
      start: events[contentStart]![1].start,
      end: events[contentEnd]![1].end,
    };
    const text: Token = {
      type: types.chunkText,
      start: events[contentStart]![1].start,
      end: events[contentEnd]![1].end,
      contentType: constants.contentTypeText,
    };

    splice(events, contentStart, contentEnd - contentStart + 1, [
      ["enter", content, context],
      ["enter", text, context],
      ["exit", text, context],
      ["exit", content, context],
    ]);
  }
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

// ---------------------------------------------------------------------------
// Tokenizer (ported from heading-atx.js, unchanged)
// ---------------------------------------------------------------------------

function tokenizeSectionHeading(
  this: TokenizeContext,
  effects: Parameters<Tokenizer>[0],
  ok: State,
  nok: State,
): State {
  let size = 0;

  return start;

  function start(code: Parameters<State>[0]): ReturnType<State> {
    effects.enter(types.atxHeading);
    return before(code);
  }

  function before(code: Parameters<State>[0]): ReturnType<State> {
    if (code !== codes.numberSign) return nok(code);
    effects.enter(types.atxHeadingSequence);
    return sequenceOpen(code);
  }

  function sequenceOpen(code: Parameters<State>[0]): ReturnType<State> {
    if (
      code === codes.numberSign &&
      size++ < constants.atxHeadingOpeningFenceSizeMax
    ) {
      effects.consume(code);
      return sequenceOpen;
    }

    // Always at least one `#`.
    if (code === codes.eof || markdownLineEndingOrSpace(code)) {
      effects.exit(types.atxHeadingSequence);
      return atBreak(code);
    }

    return nok(code);
  }

  function atBreak(code: Parameters<State>[0]): ReturnType<State> {
    if (code === codes.numberSign) {
      effects.enter(types.atxHeadingSequence);
      return sequenceFurther(code);
    }

    if (code === codes.eof || markdownLineEnding(code)) {
      effects.exit(types.atxHeading);
      return ok(code);
    }

    if (markdownSpace(code)) {
      return factorySpace(effects, atBreak, types.whitespace)(code);
    }

    effects.enter(types.atxHeadingText);
    return data(code);
  }

  function sequenceFurther(code: Parameters<State>[0]): ReturnType<State> {
    if (code === codes.numberSign) {
      effects.consume(code);
      return sequenceFurther;
    }

    effects.exit(types.atxHeadingSequence);
    return atBreak(code);
  }

  function data(code: Parameters<State>[0]): ReturnType<State> {
    if (
      code === codes.eof ||
      code === codes.numberSign ||
      markdownLineEndingOrSpace(code)
    ) {
      effects.exit(types.atxHeadingText);
      return atBreak(code);
    }

    effects.consume(code);
    return data;
  }
}
