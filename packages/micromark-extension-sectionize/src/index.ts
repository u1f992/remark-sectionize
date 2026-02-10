export { sectionize } from "./syntax.ts";
export { tokenTypes } from "./token-types.ts";

import type { tokenTypes } from "./token-types.ts";

type TokenSelfMap<T extends Record<string, string>> = {
  [K in T[keyof T]]: K;
};

declare module "micromark-util-types" {
  interface TokenTypeMap extends TokenSelfMap<typeof tokenTypes> {}
}
