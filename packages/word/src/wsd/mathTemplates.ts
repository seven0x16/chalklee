import { mathCharacter, STANDARD_FUNCTIONS } from "../latex";
import { escapeXml } from "./binary";
import type { Expression } from "./formula";
import type { WordPrintMathRun } from "../model";

/** The two bytes are independent delimiter codes. A missing end is
 * intentional, including in the middle of a sentence or a set builder. */
const fences: Record<number, string> = {
  0: "", 0x11: "{", 0x91: "}", 0x22: "[", 0xa2: "]", 0x44: "(", 0xc4: ")",
  0x35: "|", 0xb5: "|", 0x36: "‖", 0xb6: "‖", 0x38: "⟨", 0xb8: "⟩",
  0x2a: "⌊", 0xaa: "⌋", 0x2b: "⌈", 0xab: "⌉",
  0x23: "〔", 0xa3: "〕", 0x27: "[[", 0xa7: "]]", 0x39: "⟨⟨", 0xb9: "⟩⟩"
};

export function fenced(left: number, right: number, body: Expression, face?: WordPrintMathRun["face"]): Expression {
  if (!left && !right) return body;
  const l = fences[left], r = fences[right];
  if (l === undefined || r === undefined) throw new RangeError();
  const delimiter = (c: string) => c === "‖" ? "\\Vert " : c ? mathCharacter(c) : ".";
  const token = (c: string) => Array.from(c, v => `<mo stretchy="true" fence="true">${v}</mo>`).join("");
  // Hexagonal brackets are text glyphs in TeX. Use invisible mates
  // only if the opposite end needs a scalable delimiter.
  const open = l === "〔" ? "" : l, close = r === "〕" ? "" : r;
  let latex = open || close ? "\\left" + delimiter(open[0]) + body.latex + "\\right" + delimiter(close[0]) : body.latex;
  if (open.length > 1 || close.length > 1) {
    latex = "\\left" + delimiter(open[1]) + (open[1] ? "\\!" : "") + latex + (close[1] ? "\\!" : "") + "\\right" + delimiter(close[1]);
  }
  if (l === "〔") latex = "\\text{〔}" + latex;
  if (r === "〕") latex += "\\text{〕}";
  return {
    latex,
    ml: (face ? `<mrow data-ee-fence-face="${face}">` : "<mrow>") + token(l) + body.ml + token(r) + "</mrow>"
  };
}

/** The slash form keeps both operands on the baseline. The skew form
 * moves them in opposite directions. The bar switch also permits stacks
 * such as upper and lower tolerances without a division sign. */
export function fraction(mode: number, top: Expression, bottom: Expression, face?: WordPrintMathRun["face"]): Expression {
  const form = mode & 3, bar = !(mode & 4);
  const size = mode & 0x1f0 ? ' data-ee-small=""' : face ? ` data-ee-rule-face="${face}"` : "";
  if (!form) return bar
    ? { latex: `\\frac{${top.latex}}{${bottom.latex}}`, ml: `<mfrac${size}>${top.ml}${bottom.ml}</mfrac>` }
    : { latex: `{{${top.latex}}\\atop{${bottom.latex}}}`, ml: `<mfrac${size} linethickness="0">${top.ml}${bottom.ml}</mfrac>` };
  const slash = bar ? '<mo stretchy="false" lspace="0em" rspace="0em">/</mo>' : "";
  if (form === 1) return {
    latex: `{}^{${top.latex}}${bar ? "/" : "{}"}_{${bottom.latex}}`,
    ml: `<mrow><mpadded voffset="0.2em" height="+0.2em">${top.ml}</mpadded>${slash}<mpadded voffset="-0.2em" depth="+0.2em">${bottom.ml}</mpadded></mrow>`
  };
  return { latex: `{${top.latex}}${bar ? "/" : ""}{${bottom.latex}}`, ml: `<mrow>${top.ml}${slash}${bottom.ml}</mrow>` };
}

// A reaction can use a full arrowhead or a harpoon. The last four
// shapes shorten one of the two shafts to show the preferred direction.
const reactions: Record<number, [string, string]> = {
  2: ["⇄", "rightleftarrows"], 3: ["⇌", "rightleftharpoons"],
  4: ["⇄", ""], 5: ["⇄", ""], 6: ["⇌", "rightequilibrium"], 7: ["⇌", "leftequilibrium"]
};

/** Bits 8/9 enable the labels. The two outer nibbles select the
 * arrowheads. Pairs have a rightward upper and a leftward lower line. */
export function arrow(mode: number, variant: number, cells: Expression[], shaft?: Expression): Expression {
  const right = mode & 15, left = variant >> 4;
  const over = !!(variant & 1), under = !!(variant & 2);
  if (cells.length !== Number(over) + Number(under)) throw new RangeError();
  const top = over ? cells[0] : undefined, bottom = under ? cells[Number(over)] : undefined;
  const head = right || left;
  const pair = left === right ? reactions[head] : undefined;
  if (!pair && (left && right && left !== right || head && head !== 1 && head !== 10)) throw new RangeError();
  const double = head ? head === 10 : !!(mode & 32);
  const kind = left ? right ? 3 : 1 : right ? 2 : 0;
  const name = pair ? pair[1] : (double ? ["longequal", "Leftarrow", "Rightarrow", "Leftrightarrow"]
    : ["", "leftarrow", "rightarrow", "leftrightarrow"])[kind];
  const symbol = pair ? pair[0] : (double ? "=⇐⇒⇔" : "─←→↔")[kind];
  // A centered script may supply a literal run of dashes and an arrow.
  // Its written length determines the base width independently of the labels.
  const sign = shaft ? `<mrow data-ee-shaft="">${shaft.ml}</mrow>` :
    `<mo data-ee-arrow="${left * 16 + right}" stretchy="true" minsize="2em">${symbol}</mo>`;
  let latex = name ? `\\x${name}${bottom ? "[{" + bottom.latex + "}]" : ""}{${top?.latex ?? ""}}` :
    head === 4 ? "\\mathrel{\\substack{\\longrightarrow\\\\\\leftarrow}}" :
    head === 5 ? "\\mathrel{\\substack{\\rightarrow\\\\\\longleftarrow}}" : "\\rule{2em}{0.04em}";
  if (!name && top) latex = `\\overset{${top.latex}}{${latex}}`;
  if (!name && bottom) latex = `\\underset{${bottom.latex}}{${latex}}`;
  const tag = top && bottom ? "munderover" : top ? "mover" : "munder";
  return { latex, ml: top || bottom ? `<${tag}>${sign}${bottom?.ml ?? ""}${top?.ml ?? ""}</${tag}>` : sign };
}

const columnAlign = (code: number) => ["l", "c", "r", "l", "r"][code] ?? "c";

function alignedCell(ml: string, code: number, style: string[] = []) {
  if (code === 0 || code === 3) style.push("text-align:left");
  // Chromium aligns the anonymous math row of an mtd as a block.
  if (code === 2 || code === 4) style.push("text-align:right", "text-align:-webkit-right");
  const anchor = code === 3 || code === 4 ? ` data-ee-align="${code}"` : "";
  return `<mtd${anchor}${style.length ? ` style="${style.join(";")}"` : ""}>${ml}</mtd>`;
}

/** The same distance field is a half-gap between ordinary rows, a
 * fifth of the extra height of fixed rows, or the advance between
 * adjacent entries of a horizontal box. */
export function grid(rows: Expression[][], spacing?: number | "matrix", alignment = 1, inner = false, compact = false): Expression {
  const single = rows.length === 1 && rows[0].length === 1;
  const horizontal = alignment === 7;
  if (single && (!inner || !spacing || horizontal)) return rows[0][0];
  let layout = "";
  if (spacing === "matrix") layout = ' data-ee-matrix=""';
  else if (typeof spacing === "number") {
    if (inner) layout += ' data-ee-inner=""';
    if (horizontal) layout += ` data-ee-horizontal="${spacing}"`;
    else {
      layout += ` data-ee-gap="${spacing * (inner ? 5 : 2)}"`;
      if (compact && !inner) layout += ' data-ee-compact=""';
      if (inner) layout += ' data-ee-equal="8"';
    }
  }
  if (horizontal) rows = [rows.flat()];
  const column = columnAlign(alignment);
  const body = rows.map(row => row.map(v => v.latex).join("&")).join("\\\\");
  return {
    latex: single ? body : column === "c" ? `\\begin{matrix}${body}\\end{matrix}` : `\\begin{array}{${column}}${body}\\end{array}`,
    ml: `<mtable${layout}>` + rows.map(row => "<mtr>" + row.map(v => alignedCell(v.ml, alignment)).join("") + "</mtr>").join("") + "</mtable>"
  };
}

export function matrix(mode: number, variant: number, cells: Expression[], align: number[], rules: Uint8Array): Expression {
  const rows = mode >> 4, columns = mode & 15;
  if (!rows || !columns || rows * columns !== cells.length) throw new RangeError();
  const values = Array.from({ length: rows }, (_, i) => cells.slice(i * columns, (i + 1) * columns));
  const vertical = new Map<number, string>(), horizontal = new Map<number, string>();
  for (const rule of rules) {
    // The low nibble is the zero-based cell before the rule. The final
    // row or column can carry an outside border.
    const index = (rule & 15) + 1, betweenRows = rule & 128;
    if (index > (betweenRows ? rows : columns)) continue;
    const kind = rule >> 4 & 3;
    (betweenRows ? horizontal : vertical).set(index, ["thin", "solid", "dashed", "dotted"][kind]);
  }
  if (!vertical.size && !horizontal.size && (cells.length === 1 || (variant & 15) === 1 && align.every(v => v === 1))) return grid(values, "matrix");
  const solid = (rule: string) => rule === "solid" || rule === "thin";
  const vline = (rule?: string) => !rule ? "" : solid(rule) ? "|" : ":";
  const hline = (rule: string) => solid(rule) ? "\\hline " : "\\hdashline ";
  const pen = (rule: string) => rule === "thin" ? ".035em solid" : rule === "solid" ? ".07em solid" : ".05em " + rule;
  const format = values[0].map((_, i) => {
    return vline(vertical.get(i)) + columnAlign(align[i]);
  }).join("") + vline(vertical.get(columns));
  const body = values.map((row, i) => {
    const rule = horizontal.get(i);
    return (rule ? hline(rule) : "") + row.map(v => v.latex).join("&");
  }).join("\\\\") + (horizontal.has(rows) ? "\\\\" + hline(horizontal.get(rows)!) : "");
  const attributes = variant & 12 ? ` data-ee-equal="${variant & 12}"` : "";
  const ml = values.map((row, i) => "<mtr>" + row.map((v, j) => {
    const code = align[i * columns + j], style: string[] = [];
    if ((variant & 3) !== 1) style.push("vertical-align:" + (variant & 3 ? "bottom" : "top"));
    if (vertical.has(j)) style.push("border-left:" + pen(vertical.get(j)!) + " currentColor");
    if (horizontal.has(i)) style.push("border-top:" + pen(horizontal.get(i)!) + " currentColor");
    if (j + 1 === columns && vertical.has(columns)) style.push("border-right:" + pen(vertical.get(columns)!) + " currentColor");
    if (i + 1 === rows && horizontal.has(rows)) style.push("border-bottom:" + pen(horizontal.get(rows)!) + " currentColor");
    return alignedCell(v.ml, code, style);
  }).join("") + "</mtr>").join("");
  return { latex: `\\begin{array}{${format}}${body}\\end{array}`, ml: `<mtable data-ee-matrix=""${attributes}>${ml}</mtable>` };
}

// These standalone signs include both side bearings. Ordinary MathML
// operator spacing would add another gap on both sides of the shaft.
export function standaloneSymbol(code: number): Expression | undefined {
  const sign = code >= 0xf0ad ? "⇒⇐⇔"[code - 0xf0ad] : "—＝→←↔⇌—"[code - 0xf09e];
  if (sign) {
    const width = code === 0xf0a4 ? 2.1 : sign === "—" ? 1.95 : sign === "＝" ? 2.5 : 1.54;
    const latex = sign === "⇌" ? "\\rightleftharpoons" : mathCharacter(sign).trimEnd();
    const style = `display:inline-block;width:1em;text-align:center;transform:scaleX(${width})`;
    const ml = `<mpadded data-ee-sign="" width="1.795em" lspace=".398em" voffset=".11em">` +
      `<mo lspace="0" rspace="0" stretchy="false" style="${style}">${sign}</mo></mpadded>`;
    return { latex, ml };
  }
  // A single glyph contains the whole integral or operator. Stems and
  // end pieces from a large delimiter have no standalone interpretation.
  const op = code >= 0xf0b1 ? "∑∏∐⋂⋃∫∬∭∮∯∰∳∲"[code - 0xf0b1] : "∫∬∭∮∯∰∳∲"[code - 0xf046];
  if (op) {
    const latex = op === "∯" ? "\\oiint" : op === "∰" ? "\\oiiint" :
      op === "∲" || op === "∳" ? `\\mathop{\\text{${op}}}` : mathCharacter(op).trimEnd();
    return { latex, ml: `<mo largeop="false" lspace="0" rspace="0">${op}</mo>` };
  }
  const short = code === 0xf0a5 || code === 0xf0ff ? "←" : code === 0xf0a6 ? "⇠" : "→←−⇀↼"[code - 0xf097];
  if (short) {
    const latex = short === "⇠" ? "\\dashleftarrow" : short === "⇀" ? "\\rightharpoonup" :
      short === "↼" ? "\\leftharpoonup" : mathCharacter(short).trimEnd();
    return { latex, ml: `<mo lspace="0" rspace="0">${short}</mo>` };
  }
}

const characterMarks = [
  ["acute", "´"], ["check", "ˇ"], ["grave", "`"], ["dot", "˙"], ["ddot", "¨"], ["dddot", "⃛"],
  ["bar", "¯"], ["hat", "^"], ["tilde", "~"], ["vec", "→"], ["overleftarrow", "←"], ["overleftrightarrow", "↔"],
  ["overrightharpoon", "⇀"], ["overleftharpoon", "↼"], ["overset", "⥎"],
  ["overgroup", "⏜"], ["breve", "˘"], ["mathring", "˚"]
] as const;

/** A character accent holds an array of marks, starting nearest the base. */
export function characterAccent(value: Expression, code: number): Expression | undefined {
  const pair = characterMarks[code - 0xf020];
  if (!pair) return;
  const [name, sign] = pair;
  // A character mark occupies about half an em and shares the letter's
  // advance. A stretchy arrow would widen each letter to a full operator.
  let mark = `<mo>${sign}</mo>`;
  if (code >= 0xf029 && code <= 0xf02e) {
    const width = sign === "↔" || sign === "⥎" ? .55 : .46;
    const shift = /<mi[ >]/.test(value.ml) ? .1 : 0;
    mark = `<mpadded width="${width}em" height=".35em" depth="0em" voffset=".1em" lspace="${shift}em">` +
      `<mo stretchy="false" style="font-size:.48em;-webkit-text-stroke:.06em">${sign}</mo></mpadded>`;
  }
  const latex = sign === "⥎" ? `\\overset{\\text{⥎}}{${value.latex}}` : `\\${name}{${value.latex}}`;
  return { latex, ml: `<mover accent="true">${value.ml}${mark}</mover>` };
}

/** High bits choose the family and side, low bits choose the shape. */
export function accent(mode: number, variant: number, value: Expression): Expression {
  const below = !!(variant & 128), tag = below ? "munder" : "mover";
  const mark = (command: string, sign: string, base = value, vector = "") => ({
    latex: `\\${command}{${base.latex}}`,
    ml: `<${tag} ${below ? "accentunder" : "accent"}="true">${base.ml}<mo stretchy="true"${vector}>${sign}</mo></${tag}>`
  });
  const family = variant >> 4 & 7, shape = mode & 15;
  if (family === 1) {
    const shapeName = ["", "widetilde", "widehat", "overgroup", "overlinesegment", "undergroup", "widecheck"][shape];
    const sign = ["", "~", "^", "⏜", "⎴", "⏝", "ˇ"][shape];
    if (!shapeName) throw new RangeError();
    if (below) return { ...mark(shapeName, sign), latex: `\\underset{${sign}}{${value.latex}}` };
    return mark(shapeName, sign);
  }
  if (family === 2) return below ? mark("underbrace", "⏟") : mark("overbrace", "⏞");
  if (family === 3) {
    const line = (base: Expression) => below ? mark("underline", "_", base) : mark("overline", "¯", base);
    return shape === 1 ? line(value) : line(line(value));
  }
  if (family === 4) {
    const left = variant & 15, right = mode & 15;
    if (left || right) {
      const half = left > 1 || right > 1;
      const sign = half ? left && right ? "⥎" : left ? "↼" : "⇀" : left && right ? "↔" : left ? "←" : "→";
      const side = left && right ? "leftright" : left ? "left" : "right";
      const name = half ? "over" + side + "harpoon" : (below ? "under" : "over") + side + "arrow";
      const result = mark(name, sign, value, ` data-ee-vector="${left * 16 + right}"`);
      if (half && (left && right || below)) {
        const glyph = left && right ? "\\text{⥎}" : "\\" + side + "harpoonup";
        result.latex = `\\${below ? "underset" : "overset"}{${glyph}}{${value.latex}}`;
      }
      return result;
    }
  }
  if (family === 7) {
    // Rising and falling strokes are independent. A horizontal strike
    // overrides both, without replacing the expression underneath.
    const strokes = shape & 8 ? 4 : shape & 3;
    if (!strokes) return value;
    const command = ["", "bcancel", "cancel", "xcancel", "sout"][strokes];
    const line = (direction: string) => `linear-gradient(${direction},transparent calc(50% - .035em),` +
      "currentColor calc(50% - .015em) calc(50% + .015em),transparent calc(50% + .035em))";
    const ink = strokes === 4 ? line("to bottom") :
      [strokes & 1 && line("to top right"), strokes & 2 && line("to bottom right")].filter(Boolean).join(",");
    return { latex: `\\${command}{${value.latex}}`, ml: `<mrow data-ee-strike="${strokes}" style="background-image:${ink}">${value.ml}</mrow>` };
  }
  throw new RangeError();
}

// The stored selector identifies a printed glyph. For directed integrals
// and set operations its order differs from the plain-text export order.
const operators = [
  ["sum", "∑"], ["int", "∫"], ["iint", "∬"], ["iiint", "∭"], ["oint", "∮"],
  ["oiint", "∯"], ["oiiint", "∰"], ["", "∳"], ["", "∲"], ["prod", "∏"],
  ["coprod", "∐"], ["bigcap", "⋂"], ["bigcup", "⋃"], ["sum", "∑"]
] as const;

/** Function and large-operator templates share the positions of their
 * upper/lower limits, superscript/subscript and optional argument. */
export function operator(mode: number, variant: number, cells: Expression[], name?: string, scale = 1,
  face?: WordPrintMathRun["face"]): Expression {
  let latex: string, ml: string;
  const kind = variant >> 4;
  const centered = !!(variant & 3), side = !!(variant & 12);
  const over = !!(variant & 5), under = !!(variant & 10);
  const argument = !!(mode & 128);
  if (centered && side || cells.length !== Number(over) + Number(under) + Number(argument)) throw new RangeError();
  if (name !== undefined) {
    // A user-defined name is text, never a TeX command.
    if (!/^[\p{L}\p{N} ]+$/u.test(name) || !name.trim()) throw new RangeError();
    latex = STANDARD_FUNCTIONS.has(name) ? "\\" + name : "\\operatorname{" + name + "}";
    if (centered && name !== "lim") latex += "\\limits";
    if (side && name === "lim") latex += "\\nolimits";
    const size = scale >= .1 && scale <= 10 && scale !== 1 ? ` style="font-size:${Math.round(100 * scale)}%"` : "";
    const font = face ? ` data-ee-face="${escapeXml(face)}"` : "";
    ml = `<mi mathvariant="normal"${size}${font}>${escapeXml(name)}</mi>`;
  } else {
    const pair = operators[kind];
    if (!pair) throw new RangeError();
    const [command, symbol] = pair;
    latex = command ? "\\" + command : `\\mathop{\\text{${symbol}}}`;
    if (centered && kind >= 1 && kind <= 8) latex += "\\limits";
    if (side && (!kind || kind >= 9)) latex += "\\nolimits";
    ml = `<mo>${symbol}</mo>`;
  }
  const top = over && cells[0], bottom = under && cells[Number(over)];
  if (bottom) latex += "_{" + bottom.latex + "}";
  if (top) latex += "^{" + top.latex + "}";
  if (top || bottom) {
    const tag = centered ? top && bottom ? "munderover" : top ? "mover" : "munder"
      : top && bottom ? "msubsup" : top ? "msup" : "msub";
    ml = `<${tag}>${ml}${bottom ? bottom.ml : ""}${top ? top.ml : ""}</${tag}>`;
  }
  if (argument) {
    const value = cells[cells.length - 1];
    latex += " " + value.latex;
    ml = `<mrow>${ml}${value.ml}</mrow>`;
  }
  return { latex, ml };
}
