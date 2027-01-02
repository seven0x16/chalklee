import type { TextStyle, WordInline, WordPrintMathRun } from "../model";
import type { DrawingStyles } from "./drawing";
import { decodeSymbolRun, mathFace, printColor } from "./styles";
import type { Binary } from "./binary";

/** The same run stream occurs in body text and cell paragraphs. */
export function lineWriter(data: Binary, run: number, inlines: WordInline[], fonts?: ReadonlyMap<number, TextStyle>,
  math?: ReadonlyMap<number, WordPrintMathRun["face"]>, mathRuns: WordPrintMathRun[] = [], colors?: DrawingStyles, textKeys?: Set<number>) {
  const skipControls = data.tabReferences;
  let remaining = 0, boundary = 0;
  // A generated label is a field of its own even when the following
  // characters have the same font. Printing may replace its delimiters.
  const field = (value: string) => {
    boundary = inlines.push({ kind: "text", text: value, style: {} });
  };
  const text = (value: string, style?: TextStyle) => {
    if (!value) return;
    const last = inlines.at(-1);
    if (inlines.length > boundary && last?.kind === "text" && !last.printFrame && !last.printGlyph && !last.noteRef && !last.noteLabel &&
      (last.style === style || (!style && !Object.keys(last.style).length))) last.text += value;
    else inlines.push({ kind: "text", text: value, style: style ?? {} });
  };
  const tabs: number[] = [];
  const writeRun = (value: string, controls?: number) => {
    if (!skipControls && !fonts?.size && !math?.size && !colors?.latinFaces?.size && !colors?.symbolFaces?.size && !colors?.inks?.size && !colors?.backgrounds?.size && !colors?.tabs?.size) {
      return text(value);
    }
    // Character counts skip embedded objects, so a single run can
    // continue on the other side of an equation or illustration.
    for (let offset = 0; offset < value.length;) {
      if (skipControls && (value[offset] === "\t" || value[offset] === "\n")) {
        if (value[offset] === "\t") tabs.push(controls === undefined ? 0 : data.tabMask(controls));
        if (controls !== undefined) controls += 2;
        text(value[offset++]);
        continue;
      }
      if (!remaining) {
        remaining = data.word(run);
        if (!remaining) throw new RangeError();
        run += 4;
      }
      let n = Math.min(remaining, value.length - offset);
      if (skipControls) {
        for (let j = 1; j < n; j++) if (value[offset + j] === "\n" || value[offset + j] === "\t") { n = j; break; }
      }
      const key = data.word(run - 2);
      if (textKeys && /[^\t\n]/.test(value.slice(offset, offset + n))) textKeys.add(key);
      if (!skipControls) {
        for (let j = offset; j < offset + n; j++) if (value[j] === "\t") tabs.push(colors?.tabs?.get(key) ?? 0);
      }
      const style = fonts?.get(key), ink = colors?.inks?.get(key);
      // A run may specify just a palette slot. Resolve only explicit ink
      // here so unstyled text can still inherit its paragraph color.
      const color = ink === undefined || !colors ? undefined : printColor(ink, colors);
      const fill = colors?.backgrounds?.get(key);
      const background = fill && colors ? printColor(fill, colors) : undefined;
      const content = decodeSymbolRun(value.slice(offset, offset + n), colors?.symbolFaces?.get(key));
      text(content, background || (color && color !== style?.color)
        ? { ...style, ...(color && { color }), ...(background && { background }) } : style);
      // Math and prose can share the same direct style. Keep their
      // boundaries for printing without splitting editable runs.
      const formula = math?.has(key);
      const face = formula ? math!.get(key) : colors?.latinFaces?.get(key);
      if (formula || face === "FS Math Type" || face === "fzletter") {
        const inline = inlines.length - 1, item = inlines[inline];
        if (item.kind === "text") {
          const begin = item.text.length - content.length;
          const add = (start: number, end: number, family = face) => {
            const last = mathRuns.at(-1);
            if (last?.inline === inline && last.end === start && last.face === family && last.formula === formula && !last.blank) last.end = end;
            else mathRuns.push({ inline, start, end, face: family, formula });
          };
          if (formula && !face && !style?.font && colors?.typography) {
            let start = begin;
            for (const c of item.text.slice(begin)) {
              add(start, start + c.length, mathFace(c, colors.typography));
              start += c.length;
            }
          } else if (formula) add(begin, item.text.length);
          else {
            // A prose style can assign the engineering alphabet only
            // to Latin words and numbers. Leave its Chinese text alone.
            for (const match of content.matchAll(/[a-zA-Z0-9]+/g)) {
              const start = begin + match.index;
              add(start, start + match[0].length);
            }
          }
        }
      }
      remaining -= n;
      offset += n;
    }
  };
  // A table splits the text even when both sides use the same font.
  return { field, text, writeRun, tabs, split() { boundary = inlines.length; } };
}
