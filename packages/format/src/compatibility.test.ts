import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { CHALKLEE_STANDARD_APPEARANCE } from "./appearance";
import { createChalkLeeArchive, createChalkLeeManifest, openChalkLeeArchiveForEditing, openChalkLeeArchiveForReading, readChalkLeeArchive, readChalkLeeArchiveFiles } from "./archive";
import { chalkLeeSchemaErrors } from "./schema";
import { CHALKLEE_TITLE_SOURCE_PATTERN } from "./title";
import { validateChalkLeeSemantics } from "./validate";
import type { ChalkLeeDocument } from "./types";
import { chalkLeeDefinesAttribute, chalkLeeDefinesType, chalkLeeUnknownTypes } from "./vocabulary";

const date = "2026-12-04T00:00:00.000Z";
const paper = (content: unknown[], extra: Partial<ChalkLeeDocument> = {}) => ({
  schemaVersion: "chalklee/0.3", id: "doc", metadata: { title: "测试", createdAt: date, updatedAt: date },
  appearance: structuredClone(CHALKLEE_STANDARD_APPEARANCE), content: { type: "doc", content }, ...extra
}) as ChalkLeeDocument;
const paragraph = (id: string, attrs: Record<string, unknown> = {}) => ({ type: "paragraph", attrs: { id, ...attrs }, content: [{ type: "text", text: "正文" }] });

/** The archive's bytes with its manifest or document changed, as a later version might write them. */
async function rewritten(bytes: Uint8Array, change: { manifest?: (value: any) => void; document?: (value: any) => void }) {
  const zip = await JSZip.loadAsync(bytes);
  for (const [path, edit] of [["manifest.json", change.manifest], ["document.json", change.document]] as const) {
    if (!edit) continue;
    const value = JSON.parse(await zip.file(path)!.async("text"));
    edit(value);
    zip.file(path, JSON.stringify(value));
  }
  return zip.generateAsync({ type: "uint8array" });
}

it("reads loose files like the packed document and rejects a missing or changed image", async () => {
  const image = { id: "a", path: "assets/a.png", mediaType: "image/png", data: Uint8Array.of(137, 80, 78, 71) };
  const bytes = await createChalkLeeArchive(paper([paragraph("p")]), [image]);
  const zip = await JSZip.loadAsync(bytes);
  const files = new Map<string, string | Uint8Array>();
  for (const key of ["mimetype", "manifest.json", "document.json"]) files.set(key, await zip.file(key)!.async("text"));
  files.set(image.path, image.data);
  const opened = await readChalkLeeArchiveFiles(files);
  expect(opened).toEqual(await readChalkLeeArchive(bytes));
  image.data[0] = 0;
  expect(opened.assets.a[0]).toBe(137);
  await expect(readChalkLeeArchiveFiles(files)).rejects.toThrow("素材校验失败");
  files.delete(image.path);
  await expect(readChalkLeeArchiveFiles(files)).rejects.toThrow(image.path);
});

it("returns isolated copies of stored images and checks the bytes on every read", async () => {
  const data = Uint8Array.of(137, 80, 78, 71, 2, 3, 4);
  const image = { id: "a", path: "assets/a.png", mediaType: "image/png", data };
  const bytes = await createChalkLeeArchive(paper([paragraph("p")]), [image], { storeCompressedImages: true });
  const input = new Uint8Array(bytes.length + 4).subarray(4);
  input.set(bytes);
  const reader = await openChalkLeeArchiveForReading(input);
  (await reader.readAsset(image.id)).fill(0);
  expect(await reader.readAsset(image.id)).toEqual(data);
  expect(input).toEqual(bytes);
  const zip = await JSZip.loadAsync(bytes);
  zip.file(image.path, data.slice().fill(0), { compression: "STORE" });
  const damaged = await zip.generateAsync({ type: "uint8array" });
  await expect(readChalkLeeArchive(damaged)).rejects.toThrow("素材校验失败");
});

describe("the format's own vocabulary", () => {
  it("knows its node and mark types with their attributes, and only those", () => {
    for (const type of ["doc", "paragraph", "hardBreak", "text", "question", "subQuestionList", "answerLine", "tableCell", "box"]) expect(chalkLeeDefinesType("node", type)).toBe(true);
    for (const type of ["bold", "textStyle", "link"]) expect(chalkLeeDefinesType("mark", type)).toBe(true);
    // Other objects with a `type`, such as sources and paints, are not nodes.
    for (const type of ["pdf", "solid", "flowchart"]) expect(chalkLeeDefinesType("node", type)).toBe(false);
    expect(chalkLeeDefinesAttribute("node", "paragraph", "textAlign")).toBe(true);
    expect(chalkLeeDefinesAttribute("node", "question", "typeName")).toBe(true);
    expect(chalkLeeDefinesAttribute("node", "question", "kind")).toBe(true);
    expect(chalkLeeDefinesAttribute("node", "paragraph", "typeName")).toBe(false);
    expect(chalkLeeDefinesAttribute("mark", "textStyle", "fontSizePt")).toBe(true);
    expect(chalkLeeDefinesAttribute("mark", "textStyle", "letterSpacingEm")).toBe(false);
  });

  it("names the node and mark types it does not define", () => {
    const content = { type: "doc", content: [
      paragraph("p1"),
      { type: "paragraph", attrs: { id: "p2" }, content: [{ type: "text", text: "x", marks: [{ type: "bold" }, { type: "highlight" }] }] },
      { type: "flowchart", attrs: { id: "f1" } },
      { type: "question", attrs: { id: "q1", number: { mode: "auto" } }, content: [{ type: "questionStem", attrs: { id: "s1" }, content: [{ type: "flowchart", attrs: { id: "f2" } }] }] }
    ] };
    expect(chalkLeeUnknownTypes(content).sort()).toEqual(["flowchart", "highlight"]);
    expect(chalkLeeUnknownTypes({ type: "doc", content: [paragraph("p1")] })).toEqual([]);
  });
});

it("requires nested tables only when a cell holds a grid and keeps both grids on reopening", async () => {
  const table = (id: string, ...content: unknown[]) => ({
    type: "table", attrs: { id }, content: [{ type: "tableRow", attrs: { id: id + "-row" },
      content: [{ type: "tableCell", attrs: { id: id + "-cell" }, content }] }]
  });
  const inner = table("inner", paragraph("value"));
  const outer = table("outer", paragraph("before"), inner, paragraph("after"));
  const doc = paper([outer]);
  const bytes = await createChalkLeeArchive(doc);
  const { manifest, document } = await readChalkLeeArchive(bytes);
  expect(manifest.requires).toEqual(["nested-tables"]);
  expect(document.content.content).toMatchObject([outer]);
  expect(validateChalkLeeSemantics(document, manifest)).toEqual([]);
  const own = await readChalkLeeArchive(await createChalkLeeArchive(paper([inner])));
  expect(own.manifest.requires).toBeUndefined();
});

describe("image text in archived papers", () => {
  const svg = '<svg viewBox="0 0 20 10"><text>甲</text><text>乙</text></svg>';
  const asset = { id: "a", data: new TextEncoder().encode(svg), path: "assets/a.svg", mediaType: "image/svg+xml" };
  const picture = (id: string, svgText: string[]) => ({ type: "imageInline", attrs: { id, assetId: "a", svgText } });
  const inQuestion = (first: string[]) => paper([{ type: "question", attrs: { id: "q", number: { mode: "auto" } }, content: [
    { type: "questionStem", attrs: { id: "stem" }, content: [{ ...paragraph("p"), content: [picture("i", first), picture("j", ["甲", "乙"])] }] }
  ] }]);

  it("requires support even inside a question and keeps edits independent when the original is shared", async () => {
    const doc = inQuestion(["丙", ""]);
    const { document, manifest, assets } = await readChalkLeeArchive(await createChalkLeeArchive(doc, [asset]));
    expect(await createChalkLeeManifest(doc, [asset])).toEqual(manifest);
    expect(manifest.requires).toEqual(["image-text"]);
    expect(document.content).toMatchObject(doc.content);
    expect(chalkLeeSchemaErrors(document)).toEqual([]);
    expect(validateChalkLeeSemantics(document, manifest)).toEqual([]);
    expect(new TextDecoder().decode(assets.a)).toBe(svg);
    expect(validateChalkLeeSemantics(document, { ...manifest, assets: manifest.assets.map(entry => ({ ...entry, mediaType: "image/png" })) }))
      .toContainEqual(expect.objectContaining({ code: "image-text" }));
  });

  it("refuses to save edits with a missing, replaced or incompatible original", async () => {
    await expect(createChalkLeeArchive(inQuestion(["丙", ""]))).rejects.toThrow("原图");
    await expect(createChalkLeeArchive(inQuestion(["少了一项"]), [asset])).rejects.toThrow("不匹配");
    const doc = paper([{ type: "image", attrs: { id: "i", assetId: "a", svgText: ["多", "了", "一项"] } }]);
    await expect(createChalkLeeArchive(doc, [asset])).rejects.toThrow("不匹配");
    const wrongKind = paper([{ type: "image", attrs: { id: "i", assetId: "a", svgText: ["乙", { latex: "x" }] } }]);
    await expect(createChalkLeeArchive(wrongKind, [asset])).rejects.toThrow("不匹配");
    await expect(createChalkLeeManifest(wrongKind, [asset])).rejects.toThrow("不匹配");
  });
});

it("recognizes formula starts in titles with both ordinary and nested character classes", () => {
  // Some tool schema validators treat an unescaped [ inside a character class as another set.
  for (const flags of ["u", "v"]) {
    const source = new RegExp(CHALKLEE_TITLE_SOURCE_PATTERN, flags);
    for (const title of ["求 $x", "求 \\(x", "求 \\[x"]) expect(source.test(title)).toBe(true);
    for (const title of ["题目 (1)", "题目 [1]", "题目 \\x"]) expect(source.test(title)).toBe(false);
  }
});

describe("files from later versions", () => {
  it("keeps attributes it does not know through a read and a save", async () => {
    const bytes = await rewritten(await createChalkLeeArchive(paper([paragraph("p1")])), {
      document: document => { document.content.content[0].attrs.futureEmphasis = "wave"; }
    });
    const archive = await readChalkLeeArchive(bytes);
    const saved = await readChalkLeeArchive(await createChalkLeeArchive(archive.document));
    expect(saved.document.content.content[0]).toMatchObject({ attrs: { id: "p1", futureEmphasis: "wave" } });
  });

  it("keeps fields it does not know in the document, its look, metadata and sources", async () => {
    const bytes = await rewritten(await createChalkLeeArchive(paper([paragraph("p1")], {
      provenance: { method: "import", sources: [{ id: "original", type: "pdf", fileName: "期中.pdf" }] }
    })), {
      document: document => {
        document.futureSection = { a: 1 };
        document.metadata.futureSemester = "上";
        document.appearance.futureWatermark = { text: "样卷" };
        document.appearance.page = { futurePaperGrain: "fine" };
        document.provenance.sources[0].futureScanDpi = 300;
      }
    });
    const saved = await readChalkLeeArchive(await createChalkLeeArchive((await readChalkLeeArchive(bytes)).document));
    const document = saved.document as unknown as Record<string, any>;
    expect(document.futureSection).toEqual({ a: 1 });
    expect(document.metadata.futureSemester).toBe("上");
    expect(document.appearance.futureWatermark).toEqual({ text: "样卷" });
    expect(document.appearance.page.futurePaperGrain).toBe("fine");
    expect(document.provenance.sources[0].futureScanDpi).toBe(300);
  });

  it("reads a file with node types it does not know, but does not open it for editing", async () => {
    const bytes = await rewritten(await createChalkLeeArchive(paper([paragraph("p1")])), {
      document: document => { document.content.content.push({ type: "flowchart", attrs: { id: "f1" } }); }
    });
    expect((await readChalkLeeArchive(bytes)).document.content.content).toHaveLength(2);
    await expect(openChalkLeeArchiveForEditing(bytes)).rejects.toThrow("请更新 ChalkLee");
  });

  it("refuses a file that requires a capability it does not understand", async () => {
    const plain = await createChalkLeeArchive(paper([paragraph("p1")]));
    expect((await readChalkLeeArchive(plain)).manifest).not.toHaveProperty("requires");
    const requiring = await rewritten(plain, { manifest: manifest => { manifest.requires = ["roman-numbering"]; } });
    await expect(readChalkLeeArchive(requiring)).rejects.toThrow("请更新 ChalkLee");
    await expect(openChalkLeeArchiveForEditing(requiring)).rejects.toThrow("请更新 ChalkLee");
  });

  it("says a file needs room to write in after options only when one of its questions has it", async () => {
    const options = { type: "optionGroup", attrs: { id: "o" }, content: ["A", "B"].map(label => ({ type: "option", attrs: { id: `o${label}`, label }, content: [paragraph(`o${label}p`)] })) };
    const room = { type: "answerLines", attrs: { id: "room", style: "blank" }, content: [{ type: "answerLine" }, { type: "answerLine" }] };
    const question = (...regions: unknown[]) => ({ type: "question", attrs: { id: "q", number: { mode: "auto" } }, content: [{ type: "questionStem", attrs: { id: "s" }, content: [paragraph("sp")] }, ...regions] });
    const worked = paper([{ type: "box", attrs: { id: "b" }, content: [question(options, room, { type: "questionAnswer", attrs: { id: "a" }, content: [paragraph("ap")] })] }]);
    expect(chalkLeeSchemaErrors(worked)).toEqual([]);
    const archive = await readChalkLeeArchive(await createChalkLeeArchive(worked));
    expect(archive.manifest.requires).toEqual(["answer-space-after-options"]);
    expect(archive.document.content.content[0]).toEqual(worked.content.content[0]);
    // Room after the answer is out of order, and a question has one room at most.
    expect(validateChalkLeeSemantics(paper([question(options, { type: "questionAnswer", attrs: { id: "a" }, content: [paragraph("ap")] }, room)])).length).toBeGreaterThan(0);
    expect(chalkLeeSchemaErrors(paper([question(options, room, { ...room, attrs: { id: "room2" } })]))).not.toEqual([]);
    expect((await readChalkLeeArchive(await createChalkLeeArchive(paper([question(options)])))).manifest).not.toHaveProperty("requires");
  });

  it("says a file needs question numbers that begin again, and keeps where they do", async () => {
    const question = (id: string, number: unknown) => ({ type: "question", attrs: { id, number }, content: [{ type: "questionStem", attrs: { id: `${id}s` }, content: [paragraph(`${id}p`)] }] });
    const document = paper([question("q1", { mode: "auto" }), { type: "box", attrs: { id: "b" }, content: [question("q2", { mode: "fixed", label: "1", start: 1 })] }]);
    expect(chalkLeeSchemaErrors(document)).toEqual([]);
    const archive = await readChalkLeeArchive(await createChalkLeeArchive(document));
    expect(archive.manifest.requires).toEqual(["question-number-start"]);
    expect(archive.document.content.content[1]).toEqual(document.content.content[1]);
    expect(chalkLeeSchemaErrors(paper([question("q1", { mode: "auto", start: 0 })]))).not.toEqual([]);
  });

  it("requires a newer reader only for titles longer than their original fields", async () => {
    const doc = paper([paragraph("p")]);
    doc.appearance.tableOfContents = { title: "化简 $x^2$" };
    expect((await createChalkLeeManifest(doc, [])).requires).toBeUndefined();
    doc.appearance.tableOfContents.title = "字".repeat(21);
    expect(chalkLeeSchemaErrors(doc)).not.toEqual([]);
    doc.appearance.tableOfContents.title = "分式化简$\\frac{x+1}{x-1}$";
    expect((await createChalkLeeManifest(doc, [])).requires).toEqual(["long-titles"]);
    const title = "\\[\\frac{1}{2}+\\frac{1}{3}+\\frac{1}{4}+\\frac{1}{5}\\]";
    const label = "观察 " + title.repeat(3);
    const framed = paper([{ type: "box", attrs: { id: "b", label }, content: [
      { type: "question", attrs: { id: "q", title, number: { mode: "auto" } }, content: [
        { type: "questionStem", attrs: { id: "stem" }, content: [paragraph("p")] }
      ] }
    ] }]);
    expect(chalkLeeSchemaErrors(framed)).toEqual([]);
    const archive = await readChalkLeeArchive(await createChalkLeeArchive(framed));
    expect(archive.manifest.requires).toEqual(["long-titles"]);
    expect(archive.document.content).toEqual(framed.content);
  });

  it("says a file needs text that starts in a later column, which an earlier version would put on a new page", async () => {
    const start = (column?: unknown) => ({ type: "pageBreak", attrs: { id: "b", ...(column === undefined ? {} : { column }) } });
    const document = paper([paragraph("p1"), start(2), paragraph("p2")]);
    expect(chalkLeeSchemaErrors(document)).toEqual([]);
    const archive = await readChalkLeeArchive(await createChalkLeeArchive(document));
    expect(archive.manifest.requires).toEqual(["column-start"]);
    expect(archive.document.content.content[1]).toEqual(start(2));
    expect((await readChalkLeeArchive(await createChalkLeeArchive(paper([paragraph("p1"), start(), paragraph("p2")])))).manifest).not.toHaveProperty("requires");
    for (const column of [1, 13, "2"]) expect(chalkLeeSchemaErrors(paper([start(column)]))).not.toEqual([]);
  });
});

it("accepts the sources the format names, a LaTeX original among them", () => {
  const document = paper([paragraph("p1")], { provenance: { method: "import", sources: [{ id: "original", type: "latex", fileName: "期中.tex" }],
    anchors: [{ nodeId: "p1", sourceId: "original", locator: { kind: "latex" } }] } });
  expect(chalkLeeSchemaErrors(document)).toEqual([]);
});
