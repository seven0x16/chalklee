import type { WordBlock, WordParagraph, WordSection } from "@chalklee/word";
import { importPrintedExampleLabel, importQuestionLabel } from "./questionAnchors";
import { questionStartAt, type CompiledSplitRules } from "./splitRules";
import type { WordSourceEntry } from "./wordSource";

const plainText = (p: WordParagraph) => p.inlines.map(i => i.kind === "text" ? i.text : "").join("").replace(/\s/g, "");

/** Match a separate key only when every entry has a unique numbered
 * prompt and native answer/analysis paragraphs. Keep print order intact
 * in the preview. Ambiguous keys stay together for the teacher to check. */
export function eeCollectedSolutions(blocks: WordBlock[], warnings: Set<string>): WordBlock[] {
  const title = (b: WordBlock) => b.kind === "paragraph" && !b.drawings?.length && !b.bookmarks?.length &&
    b.inlines.every(i => i.kind === "text") ? plainText(b) : "";
  const role = (b: WordBlock) => b.exerciseRole ?? (b.kind === "paragraph" ? b.styleId : undefined);
  const start = blocks.findLastIndex(b => b.kind === "paragraph" && b.heading && b.pageBreakBefore &&
    /^参考(?:答案(?:与解析)?|解析)$/.test(title(b)));
  const prompt = new Map<string, number>();
  const headings = new Set<string>();
  const register = (key: string, at: number) => prompt.set(key, prompt.has(key) ? -1 : at);
  // A numbered subquestion has a second native counter. Its plain marker
  // can be identical to the parent's. Use the printed parentheses instead.
  const body = blocks.slice(0, start < 0 ? blocks.length : start);
  const children = new Map<number, Map<string, number>>();
  let parent = -1;
  let section = "";
  for (let i = 0; i < body.length; i++) {
    const b = body[i];
    if (b.kind === "paragraph" && b.heading && b.heading > 1) {
      section = title(b);
      if (section) headings.add(section);
    }
    if (b.kind !== "paragraph" || role(b) !== "ee-question") {
      if (role(b) === "ee-prose" || b.kind === "paragraph" && b.heading) parent = -1;
      continue;
    }
    const part = b.print?.label?.match(/^（(\d{1,2})）$/);
    if (part && parent >= 0 && Number(part[1]) === (children.get(parent)?.size ?? 0) + 1) {
      const group = children.get(parent) ?? new Map<string, number>();
      body[i] = { ...b, exerciseRole: "ee-continuation", marker: part[0], markerFollow: "nothing" };
      while (i + 1 < body.length && role(body[i + 1]) === "ee-continuation") i++;
      group.set(part[1], i);
      children.set(parent, group);
      continue;
    }
    parent = -1;
    const number = b.marker?.match(/^(\d{1,5})[．.、]$/)?.[1];
    if (!number || part) continue;
    while (i + 1 < body.length && role(body[i + 1]) === "ee-continuation") i++;
    parent = i;
    register(number, i);
    if (section) register(section + "/" + number, i);
  }
  if (start < 0) return body;
  if (!start || start + 1 === blocks.length) return blocks;
  const attached = new Map<number, WordBlock[]>();
  const unmatched = () => {
    warnings.add("卷末解答与题号未能逐一对应，已保留原顺序。导出学生版前请核对卷末内容。");
    return blocks;
  };
  section = "";
  for (let i = start + 1; i < blocks.length;) {
    const b = blocks[i++];
    if (b.kind === "paragraph" && b.heading) {
      section = title(b);
      if (!headings.has(section) || i === blocks.length || role(blocks[i]) !== "ee-prose") return unmatched();
      continue;
    }
    const label = title(b);
    const number = label.match(/^第(\d{1,5})题$/)?.[1] ?? label.match(/^题组(\d{1,5})$/)?.[1];
    if (!number || role(b) !== "ee-prose") return unmatched();
    const at = prompt.get(section ? section + "/" + number : number);
    if (at === undefined || at < 0) return unmatched();
    const group = children.get(at);
    if (label.startsWith("题组") !== !!group) return unmatched();
    const first = i;
    let rows: WordBlock[] | undefined;
    while (i < blocks.length && (role(blocks[i]) === "ee-answer" || role(blocks[i]) === "ee-analysis")) {
      const row = blocks[i++];
      const run = row.kind === "paragraph" && row.inlines[0];
      const part = group && run && run.kind === "text" && run.text.match(/^（(\d{1,2})）(?=【(?:答案|解析))/);
      if (!rows || part) {
        const target = part ? group.get(part[1]) : group ? [...group.values()].at(-1) : at;
        if (target === undefined || attached.has(target)) return unmatched();
        rows = [];
        attached.set(target, rows);
      }
      if (part && row.kind === "paragraph" && run && run.kind === "text")
        rows.push({ ...row, marker: undefined, inlines: [{ ...run, text: run.text.slice(part[0].length) }, ...row.inlines.slice(1)] });
      else rows.push(row);
    }
    if (i === first) return unmatched();
  }
  if (!attached.size) return blocks;
  return body.flatMap((block, index) => [block, ...(attached.get(index) ?? [])]);
}

/** A separate response sheet can reuse the exercise styles of the paper
 * it accompanies. Match a repeated title and the grid's question numbers
 * before treating the rest of that sheet as ordinary editable content. */
export function eeResponseSheets(sections: WordSection[]) {
  const sheets = new Set<WordBlock>();
  if (sections.length < 2) return sheets;
  const papers = new Map<string, Set<number>>();
  for (const { blocks } of sections) {
    const first = blocks.find(b => b.kind === "paragraph" && b.heading);
    if (first?.kind !== "paragraph" || first.heading !== 1) continue;
    const title = plainText(first);
    if (!title) continue;
    const previous = papers.get(title);
    const questions = new Set<number>();
    let subtitle = false, response = false;
    for (const block of blocks) {
      if (block.kind === "paragraph") {
        if (block.heading === 1 && block !== first) break;
        if (block.heading === 6 && plainText(block)) subtitle = true;
        if (block.styleId === "ee-question") {
          const number = block.marker?.match(/^(\d+)[.．、]?$/);
          if (number) questions.add(Number(number[1]));
        }
      } else if (previous && subtitle && !questions.size && block.rows.length >= 2) {
        const [header, answers] = block.rows.slice(0, 2).map(row =>
          row.map(cell => cell.blocks.map(b => b.kind === "paragraph" ? plainText(b) : "").join("")));
        if (header.length !== answers.length) continue;
        if (!/^\d+$/.test(header[0])) {
          header.shift();
          answers.shift();
        }
        if (header.length >= 2 && answers.every(v => /^[A-H]*$/i.test(v)) &&
            header.every((n, i) => /^\d+$/.test(n) && previous.has(+n) && (!i || +n === +header[i - 1] + 1))) {
          response = true;
        }
      }
      if (response && (block.kind === "table" || !block.heading)) sheets.add(block);
    }
    if (!response && questions.size) papers.set(title, questions);
  }
  return sheets;
}

type Styles = ReadonlyMap<string, string>;

/** An author can use automatic exercise numbering for definitions and
 * methods. Protect only lists in notes, ending at a new heading or a
 * prompt with actual exercise evidence. */
export function eeNoteRefs(entries: WordSourceEntry[], styles: Styles) {
  const refs = new Set<string>();
  let notes = false;
  for (let at = 0; at < entries.length;) {
    const entry = entries[at], style = styles.get(entry.ref);
    if (entry.type === "heading") {
      notes = /^(?:知识(?:点|梳理|清单|要点|归纳)|解题|方法(?:总结|归纳)|概念(?:梳理|辨析))/.test(entry.text.trim());
    }
    if (!notes || style !== "ee-question") { at++; continue; }
    let end = at + 1;
    while (end < entries.length && entries[end].type !== "heading" && styles.get(entries[end].ref) !== "ee-question") end++;
    const group = entries.slice(at, end);
    const lead = entry.text.replace(/^\s*\d+[.．、]\s*/, "");
    const explanatory = /(?:定义|概念|性质|公式|方法|求法|关系|判定|定理|法[：:])/.test(lead)
      || group.some(row => row.type === "table" || /(?:定义|定理|公式|法)[：:]/.test(row.text));
    if (!explanatory || /^(?:已知|判断|试求|请|如图|若|求证|证明|计算)/.test(lead) || group.some(row => {
      const kind = styles.get(row.ref);
      return kind === "ee-answer" || kind === "ee-analysis" || /^\s*A[．.、]/.test(row.text)
        || /[？?]|[（(]\s*[)）]|_{3,}|(?:证明|计算|求解|选择|填空)[：:]/.test(row.text);
    })) notes = false;
    else for (const row of group) refs.add(row.ref);
    at = end;
  }
  return refs;
}

// A subpart number can be an entire formula. Such labels, and named
// stages like 【问题背景】, stay in their original content. The empty
// label starts an unnumbered child with no second number printed.
function partMark(text: string) {
  const written = text.match(/^\s*([（(]\s*\d{1,2}\s*[)）]|[⑴-⒇])/u)?.[1];
  if (written) return { number: Number(written.normalize("NFKC").slice(1, -1)), label: written };
  const formula = text.match(/^\s*\$(?:\\left)?\(\s*(\d{1,2})\s*(?:\\right)?\)\$/);
  return formula ? { number: Number(formula[1]), label: "" } : undefined;
}

/** Keep the parent label separate when its first numbered part starts on the same line. */
export function eePromptPrefix(text: string) {
  const number = text.match(/^\s*\d+[.．、]\s*/)?.[0];
  if (number) return number;
  const label = importQuestionLabel(text)?.label;
  if (!label || !importPrintedExampleLabel(label)) return "";
  const end = text.indexOf(label) + label.length;
  return text.slice(0, end) + text.slice(end).match(/^\s*/)![0];
}

/** Solutions can alternate with prompts within one numbered exercise.
 * Retain reading order, including two columns stored as (1)(3)(2)(4).
 * Do not take the numbered steps within a solution as separate prompts. */
export function eeInterleavedParts(entries: WordSourceEntry[], styles: Styles) {
  const result = new Map<string, { prompt: string; label?: string }>();
  for (let i = 0; i < entries.length; i++) {
    const prompt = entries[i].ref;
    if (styles.get(prompt) !== "ee-question") continue;
    const parts = new Map<string, { prompt: string; label?: string }>();
    const marks = new Set<string>();
    const first = entries[i].text.slice(eePromptPrefix(entries[i].text).length);
    const named = /^\s*【[^【】\n]{2,16}】/.test(first);
    let solved = false, interleaved = false, valid = true, choices = false, nested = false;
    let mathParts = false;
    for (let j = i; j < entries.length; j++) {
      const { ref, text, type } = entries[j];
      const style = styles.get(ref);
      if (j !== i && (type === "heading" || (style !== "ee-continuation" && style !== "ee-answer" && style !== "ee-analysis"))) break;
      if (style === "ee-question" || style === "ee-continuation") {
        const line = j === i ? first : text;
        const title = named && line.match(/^\s*(【[^【】\n]{2,16}】)/)?.[1];
        const mark = !named && type === "paragraph" ? partMark(line) : undefined;
        // A formula-numbered exercise may itself ask (1)… (2)… in text.
        // An inner run starting over before a new solution stays in this part.
        if (mark && mathParts && mark.label && !solved && marks.has(String(mark.number))) nested = true;
        if (mark && !mark.label) { mathParts = true; nested = false; }
        if (marks.size && /^\s*A[．.、]/.test(line)) choices = true;
        const key = title || (mark && !nested && String(mark.number));
        if (key && (!named || solved || j === i)) {
          if (marks.has(key) || !marks.size && mark && mark.number !== 1) { valid = false; break; }
          if (solved) interleaved = true;
          marks.add(key);
          solved = false;
          if (j === i && line === text) { valid = false; break; }
          parts.set(ref, { prompt, label: mark?.label ?? "" });
          continue;
        }
        if (solved && text.trim()) { valid = false; break; }
      } else {
        if (!marks.size) { valid = false; break; }
        solved = true;
      }
      if (marks.size) parts.set(ref, { prompt });
    }
    if (valid && (interleaved || choices) && marks.size > 1) for (const [ref, part] of parts) result.set(ref, part);
  }
  return result;
}

// An author may type a complete prompt using the continuation style
// after a solution or an illustration. Require a solution of its own
// and a following automatic number that confirms the printed sequence.
export function eeTypedPrompts(entries: WordSourceEntry[], styles: Map<string, string>, rules?: CompiledSplitRules) {
  for (let i = 1; i < entries.length; i++) {
    const row = entries[i];
    if (row.type !== "paragraph" || styles.get(row.ref) !== "ee-continuation") continue;
    // Authors can type a new practice label on the next line of an example.
    // Identify it before grouping parts, or its choices may go to the preceding example's last part.
    const label = rules && questionStartAt(row.text, rules);
    if (label && importPrintedExampleLabel(label)) {
      styles.set(row.ref, "ee-question");
      continue;
    }
    const previous = styles.get(entries[i - 1].ref);
    if (previous !== "ee-prose" && previous !== "ee-answer" && previous !== "ee-analysis") continue;
    const n = row.text.match(number)?.[1];
    if (!n) continue;
    let solved = false;
    for (let j = i + 1; j < entries.length; j++) {
      const next = entries[j];
      const style = styles.get(next.ref);
      if (style === "ee-answer" || style === "ee-analysis") solved = true;
      else if (style !== "ee-continuation" || next.type === "heading") {
        if (solved && style === "ee-question" && Number(next.text.match(number)?.[1]) === Number(n) + 1)
          styles.set(row.ref, "ee-question");
        break;
      }
    }
  }
}

const score = /^\s*(\d{1,3})\s*[.．、]\s*[（(]\s*(?:本小?题\s*)?(?:满分\s*)?\d+(?:\.\d+)?\s*分\s*[)）]/;
const number = /^\s*(\d{1,3})\s*[.．、](?!\d)/;
const solution = /^\s*(?:[（(]\s*(?:1|一|Ⅰ|I)\s*[)）]\s*)?(?:解|证明|解答|解析|解法一|证)\s*[:：]/;
const divider = /^\s*(?:[★☆]|[一二三四五六七八九十]+[、.．])?\s*(?:解答题|参考答案|答案与解析|参考解答)\s*(?:[:：]|$)/;
const boundary = /^\s*(?:附录|附表|参考公式|评分说明|[一二三四五六七八九十]+[、.．](?!解答题))/;

interface Owner { number: string; solutionFor?: string }

/** Ordinary paragraphs sometimes carry a whole scored section followed by
 * the same sequence of worked solutions. Require both complete runs in the
 * same section. Link by the prompt's source reference since several papers
 * in the file can have identical question numbers. */
export function eeWrittenExercises(entries: WordSourceEntry[], styles: Styles) {
  const owners = new Map<string, Owner>();
  const plain = (row: WordSourceEntry) => row.type !== "heading" && (!styles.has(row.ref) || styles.get(row.ref) === "ee-prose");
  for (let start = 0; start < entries.length;) {
    if (styles.get(entries[start].ref) !== "ee-prose" || !score.test(entries[start].text)) { start++; continue; }
    let end = start + 1;
    while (end < entries.length && plain(entries[end]) && !boundary.test(entries[end].text)) end++;
    const stems: { at: number; number: string }[] = [], answers: number[] = [];
    let split = end, valid = true;
    for (let i = start; i < end; i++) {
      const text = entries[i].text;
      if (divider.test(text)) {
        if (split !== end) { valid = false; break; }
        split = i;
        continue;
      }
      const mark = text.match(number);
      if (!mark) continue;
      if (split === end && score.test(text)) {
        if (stems.length && +mark[1] !== +stems.at(-1)!.number + 1) { valid = false; break; }
        stems.push({ at: i, number: mark[1] });
      } else {
        const rest = text.slice(mark[0].length).trim() || (i + 1 < end ? entries[i + 1].text : "");
        if (stems[answers.length]?.number !== mark[1] || !solution.test(rest)) { valid = false; break; }
        split = Math.min(split, i);
        answers.push(i);
      }
    }
    if (valid && stems.length >= 2 && answers.length === stems.length && stems.every((stem, index) =>
      stem.at + 1 < (stems[index + 1]?.at ?? split) || entries[stem.at].text.replace(score, "").trim())) {
      stems.forEach((stem, index) => {
        const solutionFor = entries[stem.at].ref;
        for (let i = stem.at; i < (stems[index + 1]?.at ?? split); i++) owners.set(entries[i].ref, { number: stem.number });
        for (let i = answers[index]; i < (answers[index + 1] ?? end); i++) owners.set(entries[i].ref, { number: stem.number, solutionFor });
      });
    }
    start = end;
  }
  return owners;
}
