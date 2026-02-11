import { headingAtx } from "micromark-core-commonmark";
import { splice } from "micromark-util-chunked";
import { codes, types } from "micromark-util-symbol";
import type * as micromark from "micromark-util-types";

const tokenTypes = {
  sectionEnd: "sectionEnd",
  sectionEndSequence: "sectionEndSequence",
  nonSectionMark: "nonSectionMark",
} as const;

// headingAtx.resolve is always defined:
// https://github.com/micromark/micromark/blob/micromark-core-commonmark%402.0.3/packages/micromark-core-commonmark/dev/lib/heading-atx.js#L25
const headingAtxResolve = headingAtx.resolve!;

function detectTrailingSequenceLength(innerEvents: micromark.Event[]): number {
  let i = innerEvents.length - 1;
  // Skip optional trailing whitespace pair.
  if (innerEvents[i]?.[1].type === types.whitespace) {
    i -= 2;
  }
  const candidateSeq = innerEvents[i]?.[1];
  const precedingWs = innerEvents[i - 2]?.[1];
  return candidateSeq?.type === types.atxHeadingSequence &&
    precedingWs?.type === types.whitespace
    ? candidateSeq.end.offset - candidateSeq.start.offset
    : 0;
}

function insertNonSectionMark(
  events: micromark.Event[],
  context: micromark.TokenizeContext,
  headingEnd: micromark.Point,
): void {
  const mark: micromark.Token = {
    type: tokenTypes.nonSectionMark,
    start: { ...headingEnd },
    end: { ...headingEnd },
  };

  splice(events, events.length - 1, 0, [
    ["enter", mark, context],
    ["exit", mark, context],
  ]);
}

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
  const [
    enterAtxHeadingEvent,
    enterAtxHeadingSequenceEvent,
    exitAtxHeadingSequenceEvent,
    ...tailEvents
  ] = events as [
    micromark.Event,
    micromark.Event,
    micromark.Event,
    micromark.Event,
    ...micromark.Event[],
  ];
  const innerEvents = tailEvents.slice(0, -1);
  // tailEvents obviously has one or more Events.
  const exitAtxHeadingEvent = tailEvents.at(-1)!;

  // Scan raw events for content (atxHeadingText) and additional hash sequences
  // beyond the opening one.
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
    enterAtxHeadingEvent[1].type = tokenTypes.sectionEnd;
    enterAtxHeadingSequenceEvent[1].type = tokenTypes.sectionEndSequence;

    // Strip any whitespace events, keep only the four structural events.
    return [
      enterAtxHeadingEvent,
      enterAtxHeadingSequenceEvent,
      exitAtxHeadingSequenceEvent,
      exitAtxHeadingEvent,
    ];
  }

  // Opening sequence token (shared between enter and exit).
  const [, openingToken] = enterAtxHeadingSequenceEvent;
  const openingLength = openingToken.end.offset - openingToken.start.offset;

  // Detect trailing hash sequence length (scanning innerEvents from end).
  // A trailing sequence must be preceded by whitespace (CommonMark rule).
  const trailingLength = detectTrailingSequenceLength(innerEvents);

  // Case 2: Non-section heading – trailing hash count >= opening hash count
  // (e.g. `### Foo ###`).
  if (trailingLength >= openingLength) {
    headingAtxResolve(events, context);
    insertNonSectionMark(events, context, exitAtxHeadingEvent[1].end);
    return events;
  }

  // Case 3: Regular heading – will be sectionized by the tree transform.
  return headingAtxResolve(events, context);
}

/**
 * ATX heading construct that also recognizes section-end marks and
 * non-section headings (closing hashes).
 */
const sectionHeading: micromark.Construct = {
  name: "sectionHeading",
  tokenize: headingAtx.tokenize,
  resolve: resolveSectionHeading,
};

export const sectionize = (): micromark.Extension => ({
  flow: { [codes.numberSign]: sectionHeading },
  disable: { null: ["headingAtx"] },
});

type TokenSelfMap<T extends Record<string, string>> = {
  [K in T[keyof T]]: K;
};

declare module "micromark-util-types" {
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type -- module augmentation requires interface
  interface TokenTypeMap extends TokenSelfMap<typeof tokenTypes> {}
}
