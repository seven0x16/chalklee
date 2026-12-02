import { describe, expect, it } from "vitest";
import { chineseFontOptions, latinFontOptions } from "./fontOptions";

const installed = [
  "方正舒体", "思源黑体", "Microsoft YaHei", "SimSun", "EB Garamond", "Arial",
  "KaTeX_Main", "KaTeX_Size1", ".SF NS", "#隐藏字体"
];

describe("the font lists in settings", () => {
  it("lists the faces the app can name first, then the ones this computer has", () => {
    const options = chineseFontOptions(installed);
    expect(options.filter(option => option.group === "常用字体").map(option => option.label))
      .toEqual(["宋体", "楷体", "仿宋", "黑体", "微软雅黑"]);
    // Chinese faces only: SimSun is skipped because 宋体 already stands for it, and Latin faces are not offered.
    expect(options.filter(option => option.group === "本机字体").map(option => option.value))
      .toEqual(["方正舒体", "思源黑体"]);
  });

  it("keeps the Latin list to Latin faces, and never lists a font the presets already cover", () => {
    const options = latinFontOptions(installed);
    expect(options.filter(option => option.group === "本机字体").map(option => option.value))
      .toEqual(["EB Garamond"]);
    expect(options.some(option => option.value === "KaTeX_Main")).toBe(false);
  });

  it("lists each face in its own face, so the choice can be made by looking", () => {
    const chinese = chineseFontOptions(installed);
    expect(chinese.find(option => option.value === "kaiti")?.style).toEqual({ fontFamily: "Kaiti SC, KaiTi, STKaiti, serif" });
    expect(chinese.find(option => option.value === "方正舒体")?.style).toEqual({ fontFamily: "方正舒体" });
    expect(latinFontOptions(installed).find(option => option.value === "computer-modern")?.style)
      .toEqual({ fontFamily: "KaTeX_Main" });
  });

  it("shows only the presets until the computer's fonts have been read", () => {
    expect(chineseFontOptions([]).every(option => option.group === undefined)).toBe(true);
    expect(chineseFontOptions([])).toHaveLength(5);
  });

  it("leads with the face in use, so the current default is the first thing the list shows", () => {
    const preset = chineseFontOptions(installed, "kaiti");
    expect(preset[0]).toMatchObject({ value: "kaiti", label: "楷体", group: "当前使用" });
    // It moves rather than repeats: one 楷体 in the list, at the top.
    expect(preset.filter(option => option.value === "kaiti")).toHaveLength(1);
    const local = latinFontOptions(installed, "EB Garamond");
    expect(local[0]).toMatchObject({ value: "EB Garamond", group: "当前使用" });
    expect(local[1]).toMatchObject({ value: "times", label: "Times New Roman" });
  });
});
