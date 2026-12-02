/** The preamble every redrawn figure is compiled with: the same packages the image-redraw skill uses. */
export const TIKZ_PREAMBLE = `\\documentclass[tikz,border=2pt]{standalone}
\\usepackage{ctex}
\\usepackage{amsmath,amssymb,amsfonts}
\\usetikzlibrary{arrows.meta,calc,positioning,decorations.markings,decorations.pathreplacing,patterns,fit,backgrounds,shapes.geometric}`;

export const TIKZ_MAX_CHARACTERS = 20_000;

const BEGIN = "\\begin{tikzpicture}";
const END = "\\end{tikzpicture}";

/**
 * A TeX command that could read, write or run something. A redrawn figure only draws, so none of these has a reason
 * to appear — and the compile runs with `--untrusted` as well, in case one gets past this list.
 */
const FORBIDDEN = [
  "\\write18", "\\input", "\\include", "\\openout", "\\openin", "\\read", "\\immediate", "\\special",
  "\\directlua", "\\usepackage", "\\documentclass", "\\catcode", "\\newwrite", "\\lstinputlisting",
  "\\includegraphics", "\\pgfdeclareimage", "\\pgfimage"
];

/**
 * The drawing a reply holds: the one complete `tikzpicture`, without the code fence or the prose around it.
 * A reply that shows several is a figure cut into pieces, which would half-replace the picture — so it is refused.
 */
export function tikzFromReply(reply: string): string | undefined {
  const text = reply.replace(/^\uFEFF/, "");
  if (text.split(BEGIN).length !== 2) return undefined;
  const start = text.indexOf(BEGIN);
  const end = text.indexOf(END, start + BEGIN.length);
  if (end < 0) return undefined;
  return text.slice(start, end + END.length).trim();
}

/** What is wrong with a drawing, in words the teacher can act on. Empty when it may be compiled. */
export function tikzProblems(source: string): string[] {
  const problems: string[] = [];
  const drawing = source.trim();
  if (!drawing) return ["没有画出内容。"];
  if (drawing.length > TIKZ_MAX_CHARACTERS) problems.push("图形代码过长。");
  if (!drawing.startsWith(BEGIN) || !drawing.endsWith(END)) return [...problems, "不是一段完整的 tikzpicture。"];
  if (drawing.split(BEGIN).length !== 2) problems.push("只能有一个 tikzpicture。");
  const lowered = drawing.toLowerCase();
  const forbidden = FORBIDDEN.find(command => lowered.includes(command.toLowerCase()));
  if (forbidden) problems.push(`图形里出现了不允许的命令 ${forbidden}。`);
  let depth = 0;
  for (const character of drawing) {
    if (character === "{") depth += 1;
    else if (character === "}" && --depth < 0) { problems.push("花括号没有配对。"); return problems; }
  }
  if (depth !== 0) problems.push("花括号没有配对。");
  // A picture of nothing compiles to a blank box, which would replace a real figure with white space.
  if (!/\\(?:draw|fill|filldraw|node|path|shade|clip|matrix|foreach|pic)\b/.test(drawing)) problems.push("图形里没有任何绘制命令。");
  return problems;
}

/** A whole document for the compiler: the drawing, in the packages the skill's figures are written for. */
export function tikzDocument(source: string): string {
  return `${TIKZ_PREAMBLE}\n\\begin{document}\n${source.trim()}\n\\end{document}\n`;
}
