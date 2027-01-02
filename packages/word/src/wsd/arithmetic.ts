import type { Expression } from "./formula";

const empty = { latex: "", ml: "" };
const signs = new Map([
  [0x12, { latex: "+", ml: "<mo>+</mo>" }],
  [0x22, { latex: "-", ml: "<mo>−</mo>" }],
  [0x32, { latex: "\\times", ml: "<mo>×</mo>" }]
]);

// Keep each space in the column grid, including those after the last
// digit of a partial product. A script stays with its base character.
export const digitSpace = { latex: "\\phantom{0}", ml: '<mspace width=".5em"/>' };

function join(parts: Expression[]): Expression {
  return { latex: parts.map(p => p.latex + (/\\[a-z]+$/i.test(p.latex) ? " " : "")).join("").trim(),
    ml: "<mrow>" + parts.map(p => p.ml).join("") + "</mrow>" };
}

/** Numeric columns start at digits and boxed objects. Polynomial
 * columns start at an unparenthesized sign and include its term. */
function columns(parts: Expression[], terms: boolean) {
  const cells: Expression[] = [];
  let group: Expression[] = [], nesting = 0;
  const flush = () => {
    if (group.length) cells.push(join(group));
    group = [];
  };
  for (const part of parts) {
    if (!nesting && part === digitSpace) { flush(); cells.push(part); continue; }
    if (!nesting && (terms ? /^[+-]$/.test(part.latex) : part.latex !== ".")) flush();
    if (part.latex === "(") nesting++;
    else if (part.latex === ")" && nesting) nesting--;
    group.push(part);
  }
  flush();
  return cells;
}

const border = ".055em solid currentColor";
function cell(value: Expression, rule: boolean, style = "", padding = ".19em") {
  const line = rule ? ";border-top:" + border : "";
  return `<mtd style="padding:${padding} .16em${line}${style}">${value.ml}</mtd>`;
}

function table(ml: string[], latex: string[], format: string): Expression {
  return { ml: `<mtable data-ee-arithmetic="">${ml.map(s => "<mtr>" + s + "</mtr>").join("")}</mtable>`,
    latex: `\\begin{array}{${format}}${latex.join("\\\\")}\\end{array}` };
}

function stack(sign: Expression, top: Expression[][], bottom: Expression[][]) {
  const rows = [...top, ...bottom], width = Math.max(1, ...rows.map(row => row.length));
  // Limit padding of sparse, malformed rows.
  if (width > 128 || width * rows.length > 8192) throw new RangeError();
  const ml: string[] = [], latex: string[] = [];
  for (const [i, row] of rows.entries()) {
    const rule = i === top.length || (sign.latex === "\\times" && bottom.length > 1 && i === rows.length - 1);
    const values = [i === top.length - 1 ? sign : empty, ...Array<Expression>(width-row.length).fill(empty), ...row];
    ml.push(values.map(item => cell(item, rule)).join(""));
    latex.push((rule ? "\\hline " : "") + values.map(item => item.latex).join("&"));
  }
  return table(ml, latex, "r" + "c".repeat(width));
}

function division(divisor: Expression, quotient: Expression[][], work: Expression[][], french: boolean) {
  const ml: string[] = [], latex: string[] = [];
  // With the quotient above the dividend, the hook already reserves
  // extra height. Keep the successive subtraction rows close together.
  const term = french ? cell : (value: Expression, rule: boolean, style?: string) => cell(value, rule, style, ".12em");
  const hook = { latex: divisor.latex + "\\,\\big)", ml: divisor.ml +
    '<mrow style="border-right:.07em solid currentColor;border-bottom-right-radius:100%"><mspace width=".48em" height=".94em" depth=".26em"/></mrow>' };
  if (!french) {
    for (const row of quotient) {
      ml.push(term(empty, false) + row.map(item => term(item, false)).join(""));
      latex.push("&" + join(row).latex);
    }
  }
  let shift = 0;
  for (let i = 0; i < Math.max(work.length, french ? 1 + quotient.length : 0); i++) {
    const row = work[i] ?? [], rule = !(i % 2) && (!french || i > 0);
    if (shift + row.length > 128) throw new RangeError();
    const digits = term(empty, false).repeat(shift) + row.map(item => term(item, rule)).join("");
    const body = join(row).latex;
    const value = "\\phantom{0}".repeat(shift) + (rule ? `\\overline{${body}}` : body);
    if (french) {
      const right = i ? join(quotient[i-1] ?? []) : divisor;
      ml.push(digits + cell(empty, false).repeat(Math.max(0, work[0].length - shift - row.length)) +
        cell(right, i === 1, ";border-left:" + border));
      latex.push(value + "&" + (i === 1 ? `\\overline{${right.latex}}` : right.latex));
    } else {
      ml.push(term(i ? empty : hook, false, ";padding-right:0;text-align:right;text-align:-webkit-right") + digits);
      latex.push((i ? "" : hook.latex) + "&" + value);
    }
    // A subtraction line's leading spaces advance the origin of the
    // subsequent step. The quotient has its own origin.
    for (const item of row) {
      if (item !== digitSpace) break;
      shift++;
    }
  }
  return table(ml, latex, french ? "l|c" : "rl");
}

function ladder(left: Expression[], right: Expression[]) {
  const ml: string[] = [], latex: string[] = [];
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const offset = Math.min(i, left.length - 1) * .5;
    const space = offset ? `\\kern${offset}em` : "";
    const value = left[i] ?? empty, remainder = right[i] ?? empty;
    const step = i + 1 < left.length;
    const digits = step ? `2\\,\\vert\\underline{\\,${value.latex}\\,}` : value.latex;
    const body = step ? `<mn>2</mn><mrow style="border-left:${border};border-bottom:${border};padding-inline:.25em">${value.ml}</mrow>` : value.ml;
    ml.push(cell({ ml: `<mspace width="${offset}em"/>${body}`, latex: "" }, false, ";text-align:left") + cell(remainder, false));
    latex.push(space + digits + "&" + remainder.latex);
  }
  const grid = table(ml, latex, "lr");
  return right.length < 2 ? grid : { latex: `\\left.${grid.latex}\\right\\uparrow`,
    ml: `<mrow>${grid.ml}<mo stretchy="true">↑</mo></mrow>` };
}

// Unlike binary conversion, short division stores the divisors on the
// left. The right column ends with the result below the last rule.
function shortDivision(left: Expression[], right: Expression[]) {
  const ml: string[] = [], latex: string[] = [];
  const steps = Math.max(1, right.length - 1);
  for (let row = 0; row < Math.max(left.length, right.length); row++) {
    const divisor = left[row] ?? empty, value = right[row] ?? empty;
    const line = row < steps;
    ml.push(cell(divisor, false, ";text-align:right") +
      cell(value, false, line ? ";border-left:" + border + ";border-bottom:" + border : ""));
    latex.push(divisor.latex + "&" + (line ? "\\big\\vert\\underline{\\," + value.latex + "\\,}" : value.latex));
  }
  return table(ml, latex, "rc");
}

export function arithmetic(mode: number, slots: Expression[][][]): Expression {
  if (mode === 0x62 && slots.length === 2) return ladder(slots[0].map(join), slots[1].map(join));
  if ((mode & 0xf0) === 0x70 && slots.length === 2) return shortDivision(slots[0].map(join), slots[1].map(join));
  const terms = slots.some(rows => rows.some(row => row.some(part => /^[+-]$/.test(part.latex))));
  const [a, b, c] = slots.map(rows => rows.map(row => columns(row, terms)));
  const sign = signs.get(mode);
  if (slots.length === 2 && sign) return stack(sign, a, b);
  if (slots.length === 3 && mode === 0x43 && a.length === 1) return division(join(a[0]), b, c, false);
  if (slots.length === 3 && mode === 0x53 && b.length === 1) return division(join(b[0]), c, a, true);
  throw new RangeError();
}
