import { describe, expect, it } from "vitest";
import { DOCUMENT_KINDS, isConvertibleKind, isOpenableKind, isOriginalKind } from "./kinds";

describe("document kinds", () => {
  it("lists WSD as a visible kind without making it an original or convertible", () => {
    expect(DOCUMENT_KINDS).toContain("wsd");
    expect(isOriginalKind("wsd")).toBe(false);
    expect(isConvertibleKind("wsd")).toBe(false);
  });

  it("keeps WSD out of the openable kinds while every other kind stays openable", () => {
    expect(isOpenableKind("wsd")).toBe(false);
    for (const kind of DOCUMENT_KINDS) {
      if (kind !== "wsd") expect(isOpenableKind(kind)).toBe(true);
    }
  });
});
