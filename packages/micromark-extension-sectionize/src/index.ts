import { codes } from "micromark-util-symbol";
import type * as micromark from "micromark-util-types";

import { sectionHeading } from "./section-heading.ts";
export { tokenTypes } from "./token-types.ts";

import type { tokenTypes } from "./token-types.ts";

type TokenSelfMap<T extends Record<string, string>> = {
  [K in T[keyof T]]: K;
};

declare module "micromark-util-types" {
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type -- module augmentation requires interface
  interface TokenTypeMap extends TokenSelfMap<typeof tokenTypes> {}
}

export const sectionize = (): micromark.Extension => ({
  flow: { [codes.numberSign]: sectionHeading },
  disable: { null: ["headingAtx"] },
});
