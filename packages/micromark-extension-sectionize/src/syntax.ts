import type { Extension } from "micromark-util-types";
import { codes } from "micromark-util-symbol";
import { sectionHeading } from "./section-heading.ts";

export function sectionize(): Extension {
  return {
    flow: { [codes.numberSign]: sectionHeading },
    disable: { null: ["headingAtx"] },
  };
}
