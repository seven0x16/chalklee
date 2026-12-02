import { describe, expect, it } from "vitest";
import { CHALKLEE_STANDARD_APPEARANCE } from "@chalklee/format";
import { createEmptyChalkLeeDocument } from "../../../shared/document/newDocument";
import { chalkLeeChineseFamilies, chalkLeeFormulaTextFont, chalkLeeLatinFamily, chalkLeeShownDocument, chalkLeeWordDocument } from "./latinFont";
import { pageStyle } from "./pageView";
import { chalkLeeFontFamilyLabel } from "./toolbar";

describe("Default document font preferences", () => {
  it("shows documents on the standard fonts in the chosen English and Chinese faces", () => {
    const document = createEmptyChalkLeeDocument("数学");
    const cmSong = chalkLeeShownDocument(document, "computer-modern");
    expect(cmSong.appearance.body.fontFamilies).toEqual(["KaTeX_Main", "Songti SC", "SimSun", "Noto Serif SC", "serif"]);
    expect(chalkLeeFormulaTextFont(cmSong.appearance.body.fontFamilies)).toBe("KaTeX_Main");
    expect(pageStyle(cmSong, 1)).toMatchObject({ "--chalklee-formula-text-font": "KaTeX_Main" });

    const timesKaiti = chalkLeeShownDocument(document, "times", "kaiti");
    expect(timesKaiti.appearance.body.fontFamilies).toEqual(["Times New Roman", "Kaiti SC", "KaiTi", "STKaiti", "serif"]);
    expect(chalkLeeFontFamilyLabel(timesKaiti.appearance.body.fontFamilies.join(", "))).toBe("楷体");

    const cmFangsong = chalkLeeShownDocument(document, "computer-modern", "fangsong");
    expect(cmFangsong.appearance.body.fontFamilies).toEqual(["KaTeX_Main", "STFangsong", "FangSong", "serif"]);
    expect(chalkLeeFontFamilyLabel(cmFangsong.appearance.body.fontFamilies.join(", "))).toBe("仿宋");

    // Word export applies the chosen Chinese face while keeping Times New Roman for Latin.
    expect(chalkLeeWordDocument(document, "kaiti").appearance.body.fontFamilies).toEqual(["Times New Roman", "Kaiti SC", "KaiTi", "STKaiti", "serif"]);
    expect(chalkLeeWordDocument(document, "song")).toBe(document);

    // The document itself is untouched, so saving it stores no font.
    expect(document.appearance.body.fontFamilies).toEqual(CHALKLEE_STANDARD_APPEARANCE.body.fontFamilies);
  });

  it("keeps standard defaults and fonts a document chose itself", () => {
    const document = createEmptyChalkLeeDocument("英语");
    expect(chalkLeeShownDocument(document, "times", "song")).toBe(document);
    expect(pageStyle(document, 1)).not.toHaveProperty("--chalklee-formula-text-font");
    document.appearance.body.fontFamilies = ["Arial", "Heiti SC", "sans-serif"];
    expect(chalkLeeShownDocument(document, "computer-modern", "kaiti")).toBe(document);
    expect(chalkLeeWordDocument(document, "kaiti")).toBe(document);
  });

  it("lets the chosen default lead when a document only named a generic family", () => {
    // Layouts and a few imports write `serif`, which names no face: the teacher's default is what should show.
    const document = createEmptyChalkLeeDocument("数学");
    document.appearance.body.fontFamilies = ["serif"];
    expect(chalkLeeShownDocument(document, "times", "kaiti").appearance.body.fontFamilies)
      .toEqual(["Times New Roman", "Kaiti SC", "KaiTi", "STKaiti", "serif"]);
    // With the standard defaults there is nothing to override, so the document stays exactly as it is.
    expect(chalkLeeShownDocument(document, "times", "song")).toBe(document);
  });

  it("takes a face this computer has, named as the system names it", () => {
    const document = createEmptyChalkLeeDocument("数学");
    // A Chinese face with a fallback behind it, and a Latin one kept as it is.
    expect(chalkLeeShownDocument(document, "times", "方正舒体").appearance.body.fontFamilies)
      .toEqual(["Times New Roman", "方正舒体", "serif"]);
    expect(chalkLeeShownDocument(document, "EB Garamond", "song").appearance.body.fontFamilies)
      .toEqual(["EB Garamond", "Songti SC", "SimSun", "Noto Serif SC", "serif"]);
    // A name a CSS list would misread is quoted; a name that reads like a sans face gets a sans fallback.
    expect(chalkLeeChineseFamilies("FZ Shu Ti, B05")).toEqual(['"FZ Shu Ti, B05"', "serif"]);
    expect(chalkLeeChineseFamilies("思源黑体")).toEqual(["思源黑体", "sans-serif"]);
    expect(chalkLeeLatinFamily("9pt Sans")).toBe('"9pt Sans"');
    // Word takes a Chinese-named face as the East Asian one, so the choice survives the export.
    expect(chalkLeeWordDocument(document, "方正舒体").appearance.body.fontFamilies)
      .toEqual(["Times New Roman", "方正舒体", "serif"]);
  });
});
