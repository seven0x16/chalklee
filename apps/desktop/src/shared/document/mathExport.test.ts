import { createChalkLeeArchive, readChalkLeeArchive } from "@chalklee/format";
import { parseDocx, parseWsd } from "@chalklee/word";
import { expect, it } from "vitest";
import { createChalkLeeDocx } from "./docxExport";
import { createEmptyChalkLeeDocument } from "./newDocument";
import { createChalkLeeWsd } from "./wsdExport";

it.each(["Word", "EE"])("keeps multiline steps editable in %s on their own and beside text", async format => {
  const document = createEmptyChalkLeeDocument("解题步骤");
  document.content.content = [];
  const names = ["align", "align*", "gather", "gather*", "eqnarray"];
  for (const [i, name] of names.entries()) {
    const equals = name.startsWith("gather") ? "=" : name === "eqnarray" ? "&=&" : "&=";
    const latex = "\\begin{" + name + "}x+1" + equals + "2\\\\x" + equals + "1\\end{" + name + "}";
    document.content.content.push(
      { type: "blockMath", attrs: { id: "steps" + i, latex, textAlign: "center" } },
      { type: "paragraph", attrs: { id: "line" + i, textAlign: "left" }, content: [
        { type: "mathInline", attrs: { latex } }, { type: "text", text: "，得证" }
      ] }
    );
  }
  const archive = await readChalkLeeArchive(await createChalkLeeArchive(document, []));
  const noImages = async () => { throw new Error("Unexpected image"); };
  const result = format === "Word"
    ? await parseDocx(await createChalkLeeDocx(archive, {}, noImages), { includeEquations: true })
    : parseWsd(await createChalkLeeWsd(archive, {}, noImages));
  const lines = result.sections[0].blocks.filter(block => block.kind === "paragraph");
  expect(lines).toHaveLength(names.length * 2);
  for (const [i, line] of lines.entries()) {
    const name = names[Math.floor(i / 2)];
    expect(line.style.align ?? "left", name).toBe("left");
    const [formula, words] = line.inlines;
    expect(formula.kind, name).toBe("math");
    if (formula.kind === "math") {
      expect(formula.latex?.replace(/[\s&]/g, ""), name).toContain("x+1=2\\\\x=1");
      const aligned = format === "EE" && !name.startsWith("gather");
      expect(formula.latex, name).toContain(aligned ? "\\begin{array}{rl}" : "\\begin{matrix}");
    }
    if (i % 2) expect(words, name).toMatchObject({ kind: "text", text: "，得证" });
  }
});
