import type { WsdInline } from "@chalklee/word";
import { mathElements, type MathElement } from "./docxMath";

const operators = ["∑", "∫", "∬", "∭", "∮", "∯", "∰", "∳", "∲", "∏", "∐", "⋂", "⋃"];
const accents: Record<string, number> = {
  "⃗": 0x4001, "→": 0x4001, "←": 0x4100, "↔": 0x4101, "⇀": 0x4002, "↼": 0x4200,
  "¯": 0x3001, "‾": 0x3001, "^": 0x1002, "~": 0x1001, "⏜": 0x1003, "⏞": 0x2001
};
const underAccents: Record<string, number> = {
  "→": 0xc001, "←": 0xc100, "↔": 0xc101, "_": 0xb001, "‾": 0xb001, "⏟": 0xa001
};
const strikes: Record<string, number> = {
  downdiagonalstrike: 1, updiagonalstrike: 2, "updiagonalstrike downdiagonalstrike": 3, horizontalstrike: 8
};
const letterMarks: Record<string, number> = {
  "´": 0xf020, "ˇ": 0xf021, "`": 0xf022, "˙": 0xf023, "¨": 0xf024, "⃛": 0xf025,
  "ˉ": 0xf026, "¯": 0xf026, "^": 0xf027, "~": 0xf028, "⃗": 0xf029, "˘": 0xf030, "˚": 0xf031
};
// EE stores one UTF-16 code unit per letter. Preserve the complete LaTeX
// source when a styled alphabet would need a surrogate pair or lose meaning.
const alphabets = new Map<string, Record<string, string>>([
  ["double-struck", { C: "ℂ", H: "ℍ", N: "ℕ", P: "ℙ", Q: "ℚ", R: "ℝ", Z: "ℤ" }],
  ["script", { B: "ℬ", E: "ℰ", F: "ℱ", H: "ℋ", I: "ℐ", L: "ℒ", M: "ℳ", R: "ℛ" }],
  ["fraktur", { C: "ℭ", H: "ℌ", I: "ℑ", R: "ℜ", Z: "ℨ" }]
]);
const left: Record<string, number> = { "{": 0x11, "[": 0x22, "(": 0x44, "|": 0x35, "∣": 0x35, "‖": 0x36, "∥": 0x36,
  "⟨": 0x38, "⌊": 0x2a, "⌈": 0x2b };
const right: Record<string, number> = { "}": 0x91, "]": 0xa2, ")": 0xc4, "|": 0xb5, "∣": 0xb5, "‖": 0xb6, "∥": 0xb6,
  "⟩": 0xb8, "⌋": 0xaa, "⌉": 0xab };

// Text-mode accents in MathML are separate nodes, even for a single
// precomposed vowel. EE's phonetic field stores a UTF-16 reading.
const toneMarks: Record<string, string> = { "ˉ": "\u0304", "´": "\u0301", "ˊ": "\u0301", "ˇ": "\u030c", "ˋ": "\u0300", "¨": "\u0308" };
function reading(node: MathElement): string | undefined {
  if (node.name === "mtext") return node.text;
  if (node.name === "mrow") {
    const parts = node.children.map(reading);
    if (parts.every(value => value !== undefined)) return parts.join("");
  }
  if (node.name === "mover" && node.attrs.accent === "true") {
    const [base, mark] = node.children, value = reading(base);
    if (value && Object.hasOwn(toneMarks, mark.text)) return (value.replace("ı", "i") + toneMarks[mark.text]).normalize("NFC");
  }
}

function phonetic(base: MathElement, ruby: MathElement, mode: number): WsdInline | undefined {
  const baseCharacter = reading(base);
  if (baseCharacter?.length !== 1 || !/\p{Script=Han}/u.test(baseCharacter)) return;
  const text = reading(ruby);
  if (text && /^[a-züɑāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜńňǹ]{1,10}$/i.test(text))
    return { template: 0x1e, mode, baseCharacter, slots: [[{ text }]] };
}

function rules(value: string | undefined, betweenRows: boolean) {
  return value?.split(/\s+/).flatMap((line, i) => line === "solid" || line === "dashed"
    ? [(betweenRows ? 0x80 : 0) | (line === "dashed" ? 0x20 : 0) | i] : []) ?? [];
}

/** MathML orders scripts lower first. EE stores the upper slot first, then the lower. */
function expression(node: MathElement, depth = 0): WsdInline[] {
  const { name, children, text, attrs } = node;
  const convert = (child: MathElement) => expression(child, depth + 1);
  const template = (type: number, mode: number, slots: MathElement[]) => {
    if (depth >= 16) throw new RangeError();
    return [{ template: type, mode, slots: slots.map(convert) }];
  };
  switch (name) {
    case "annotation": return [];
    case "span": case "math": case "semantics": case "mstyle": case "mpadded": case "mtd": case "mrow": {
      const first = children[0], last = children.at(-1);
      if (name === "mrow" && first && last) {
        if (children.length === 3 && children[1].text === "\u2009\u2063" && first.text === last.text &&
            (first.text === "⟨" || first.text === "⟩")) {
          return template(0x13, first.text === "⟨" ? 0x3900 : 0xb9, [{ ...node, children: [] }]);
        }
        // A missing end is a valid one-sided delimiter. Plain parentheses
        // have no fence attribute and must stay in the character stream.
        const start = first.attrs.fence === "true" && Object.hasOwn(left, first.text) ? left[first.text] : 0;
        const end = last.attrs.fence === "true" && Object.hasOwn(right, last.text) && (!start || first !== last) ? right[last.text] : 0;
        if (start || end) return template(0x13, start << 8 | end,
          [{ ...node, children: children.slice(start ? 1 : 0, end ? -1 : undefined) }]);
        if (children.length === 4 && children[1].text === "(" && last.text === ")") {
          const item = phonetic(first, children[2], 5) ?? phonetic(children[2], first, 6);
          if (item) return [item];
        }
      }
      return children.flatMap(child => expression(child, depth));
    }
    case "mtext": case "mi": case "mn": case "mo": {
      if (text === "\u2061") return [];
      if (text === "\u2009\u2063") return [];
      const op = operators.indexOf(text);
      if (op >= 0) return template(0x19, op << 12, []);
      const variant = attrs.mathvariant, alphabet = alphabets.get(variant);
      if (alphabet) {
        if (!Object.hasOwn(alphabet, text)) throw new RangeError();
        return [{ text: alphabet[text], math: true }];
      }
      const italic = variant ? variant.includes("italic") : name === "mi" && /^[a-zA-Zα-ω]$/.test(text);
      // EE draws combining negation slashes as separate characters.
      const value = text.normalize("NFC");
      if (value.includes("\u0338")) throw new RangeError();
      return [{ text: value, math: name !== "mtext", bold: variant?.includes("bold"), italic }];
    }
    case "menclose":
      if (attrs.notation === "box" || attrs.notation === "top bottom left right") {
        let inner = children[0];
        while (inner.name === "mstyle" && inner.children.length === 1) inner = inner.children[0];
        if (inner.name === "mphantom" && inner.children.length === 1 && inner.children[0].text === "0")
          return [{ template: 0x30, mode: 0x80fa, slots: [[]] }];
        return template(0x30, 0x80fa, [{ ...node, name: "mrow" }]);
      }
      if (children[0]?.name === "mtable" && /^(bottom|right|bottom right)$/.test(attrs.notation)) {
        const [matrix] = expression(children[0], depth);
        if (!("template" in matrix) || matrix.template !== 0x17) throw new RangeError();
        if (attrs.notation.includes("bottom")) matrix.rules!.push(0x80 | children[0].children.length - 1);
        if (attrs.notation.includes("right")) matrix.rules!.push(children[0].children[0].children.length - 1);
        return [matrix];
      }
      if (!Object.hasOwn(strikes, attrs.notation)) throw new RangeError();
      return template(0x14, 0x7000 | strikes[attrs.notation], [{ ...node, name: "mrow" }]);
    case "mphantom":
      if (children.length !== 1 || children[0].text !== "0") throw new RangeError();
      return [{ text: "\u2007", math: true }];
    case "mspace": return [{ text: attrs.width === "1em" ? "\u2003" : attrs.width === "2em" ? "\u2003\u2003" : " " }];
    case "mfrac": return template(0x11, attrs.linethickness === "0px" || attrs.linethickness === "0" ? 4 : 0, children);
    case "msqrt": return template(0x12, 1, [{ ...node, name: "mrow" }]);
    case "mroot": return template(0x12, 2, [children[1], children[0]]);
    case "msub": case "msup": case "msubsup": case "munder": case "mover": case "munderover": {
      const [base, first, second] = children;
      if (name === "mover") {
        if (first.text === "◯" && attrs.accent === "true") return template(0x1f, 0, [base]);
        const item = phonetic(base, first, 3);
        if (item) return [item];
        const value = reading(node);
        if (value) return [{ text: value }];
      }
      const top = name !== "msub" && name !== "munder", bottom = name !== "msup" && name !== "mover";
      const limits = second ? [second, first] : [first];
      const op = operators.indexOf(base.text);
      const stacked = name === "munder" || name === "mover" || name === "munderover";
      const flags = (top ? 1 : 0) | (bottom ? 2 : 0);
      const arrow: Record<string, number> = { "→": 1, "←": 0x1000, "↔": 0x1001, "⇒": 10, "⇐": 0xa000, "⇔": 0xa00a };
      if (stacked && arrow[base.text]) return template(0x15, arrow[base.text] | flags << 8, limits);
      if (op >= 0) return template(0x19, op << 12 | flags << (stacked ? 8 : 10), limits);
      if ((name === "mover" || name === "munder") && base.name === name && base.children[1]?.text === (top ? "⏞" : "⏟"))
        return template(0x1a, top ? 1 : 2, [base.children[0], first]);
      if (name === "mover" && attrs.accent === "true" && first.attrs.stretchy !== "true" && Object.hasOwn(letterMarks, first.text)) {
        const items = convert(base), item = items[0];
        if (items.length === 1 && "text" in item && item.math && item.text.length === 1)
          return [{ character: item, marks: [letterMarks[first.text]] }];
        if (items.length === 1 && "character" in item && item.marks.length < 16)
          return [{ character: item.character, marks: [...item.marks, letterMarks[first.text]] }];
        if (depth >= 16 || !Object.hasOwn(accents, first.text)) throw new RangeError();
        return [{ template: 0x14, mode: accents[first.text], slots: [items] }];
      }
      if (name === "mover" && Object.hasOwn(accents, first.text)) return template(0x14, accents[first.text], [base]);
      if (name === "munder" && Object.hasOwn(underAccents, first.text)) return template(0x14, underAccents[first.text], [base]);
      return template(0x16, 0x10 | flags << 6 | (stacked ? 0x200 : 0), [base, ...limits]);
    }
    case "mtable": {
      const cols = children[0].children.length;
      if (!cols || cols > 15 || children.length > 15 || children.some(r => r.name !== "mtr" || r.children.length !== cols)) throw new RangeError();
      const alignment = attrs.columnalign?.split(/\s+/).map(a => a === "right" ? 2 : a === "left" ? 0 : 1);
      const lines = [...rules(attrs.columnlines, false), ...rules(attrs.rowlines, true)];
      const [matrix] = template(0x17, 0x100 | children.length << 4 | cols, children.flatMap(r => r.children));
      return [{ ...matrix, alignment, rules: lines }];
    }
    default: throw new Error("不支持的公式结构");
  }
}

// In inline and fraction contexts KaTeX can emit side scripts for an
// explicit \limits. Match each sign in order so another sum on the same
// line keeps its own placement, including an explicit \nolimits.
function placeLimits(latex: string, nodes: MathElement[]) {
  if (!latex.includes("\\limits")) return;
  const names = ["sum", "int", "iint", "iiint", "oint", "oiint", "oiiint", "", "", "prod", "coprod", "bigcap", "bigcup"];
  const commands = [...latex.matchAll(/\\([a-zA-Z]+)(\s*\\limits(?![a-zA-Z]))?/g)].filter(m => names.includes(m[1]));
  const signs: { name: string; parent?: MathElement }[] = [];
  function visit(node: MathElement, parent?: MathElement) {
    const index = node.name === "mo" ? operators.indexOf(node.text) : -1;
    if (index >= 0) signs.push({ name: names[index], parent });
    for (const child of node.children) visit(child, node);
  }
  for (const node of nodes) visit(node);
  if (commands.length !== signs.length || signs.some(({ name }, i) => commands[i][1] !== name)) return;
  signs.forEach(({ parent }, i) => {
    if (!commands[i][2] || !parent || parent.children[0]?.name !== "mo") return;
    if (parent.name === "msubsup") parent.name = "munderover";
    else if (parent.name === "msup") parent.name = "mover";
    else if (parent.name === "msub") parent.name = "munder";
  });
}

// Preserve an unsupported expression in full, including all of its arguments.
export function wsdMath(latex: string, display = false): WsdInline[] {
  if (!latex.trim()) return [];
  try {
    const nodes = mathElements(latex, display);
    placeLimits(latex, nodes);
    const parts = nodes.flatMap(element => expression(element, 1));
    // An unbracketed EE formula box keeps a compound expression editable
    // as one unit even when the surrounding prose uses the same face.
    if (parts.length === 1 && !("text" in parts[0])) return parts;
    if (parts.length) return [{ template: 0x13, mode: 0, slots: [parts] }];
  } catch { /* Retain the editable source below. */ }
  return [{ text: latex }];
}
