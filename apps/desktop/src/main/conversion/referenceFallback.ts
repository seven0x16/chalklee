import type { ChalkLeeDocument } from "@chalklee/format";
import { importSectionLabel } from "../../shared/conversion/answerSource";
import { assertImportDocument } from "../../shared/conversion/importDocument";
import { importNumberedFirstOption, importOptionAnchors, importPunctuatedQuestionStart, importQuestionAnchors } from "../../shared/conversion/questionAnchors";
import type { ImportFollowUp, ImportFollowUpItem, PreparedImport } from "../../shared/conversion/types";
import { wordAnswerLabel, wordBareLabel } from "../../shared/conversion/wordSource";
import { questionStartAt } from "../../shared/conversion/splitRules";
import { compileAutonomousDraft, STRUCTURE_DOUBT, type AutonomousDraft, type AutonomousFragment } from "./autonomous/state";
import { collectSourceRefs, referenceSourceEntries, withOriginalParagraphs } from "./referenceDraft";
import { workingReferenceInput } from "./referenceSources";
import { answerKeyLines, misprintedAnswerNumbers } from "./answers";

const MAX_ORGANIZE_MS = 20_000;

type Entry = ReturnType<typeof referenceSourceEntries>[number];
interface Candidate {
  number: string; at: number; entries: Entry[]; stem: any[]; options: { label: string; content: any[] }[]; answer: any[]; analysis: any[];
  /** Something between its options that belongs to neither, so its parts cannot be told apart. */
  unclear?: boolean;
}

/** An answer label alone on its line carries nothing of its own; the label prefix is left for the compiler otherwise. */
const solutionRef = (entry: Entry) => {
  const label = wordBareLabel.test(entry.text) ? entry.text.match(wordAnswerLabel)?.[0].trim() : undefined;
  return label ? { ref: entry.ref, stripPrefix: label } : { ref: entry.ref };
};

/** Printed questions among the paragraphs nobody has placed, split by the labels the paper itself prints. */
function questionCandidates(entries: Entry[], placed: Set<string>, rules?: Parameters<typeof questionStartAt>[1]): Candidate[] {
  const found: Candidate[] = [];
  let open: Candidate | undefined;
  entries.forEach((entry, at) => {
    if (placed.has(entry.ref) || entry.role === "heading") { open = undefined; return; }
    const printed = entry.role === "body" ? questionStartAt(entry.text, rules) : undefined;
    if (printed) {
      const prefix = importQuestionAnchors(entry.text).find(match => match.index === 0)![0].trim();
      // "41. A. fantasy": a cloze question prints its number on the first option and has no stem of its own.
      const first = importNumberedFirstOption(entry.text)?.replace(/\s/g, "");
      open = { number: printed, at, entries: [entry], stem: first ? [] : [{ ref: entry.ref, stripPrefix: prefix }], options: first ? [{ label: "A", content: [{ ref: entry.ref, stripPrefix: first }] }] : [], answer: [], analysis: [] };
      found.push(open);
      return;
    }
    if (!open) return;
    open.entries.push(entry);
    if (entry.role === "answer") open.answer.push(solutionRef(entry));
    else if (entry.role === "analysis") open.analysis.push(solutionRef(entry));
    else if (open.answer.length || open.analysis.length) { open.entries.pop(); open = undefined; }
    else {
      const option = entry.text.match(/^\s*([A-H])\s*[.．、]\s*/);
      // Several options printed on one line stay with the stem rather than being cut by guesswork.
      if (option?.[1] === String.fromCharCode(65 + open.options.length) && importOptionAnchors(entry.text).length <= 1)
        open.options.push({ label: option[1], content: [{ ref: entry.ref, stripPrefix: option[0].trim() }] });
      else if (open.options.length) open.unclear = true;
      else open.stem.push({ ref: entry.ref });
    }
  });
  return found;
}

const questionBlock = (candidate: Candidate) => {
  const stemText = candidate.entries.filter(entry => candidate.stem.some(part => part.ref === entry.ref)).map(entry => entry.text).join("\n");
  return {
    type: "question", number: candidate.number,
    kind: candidate.options.length ? "choice" : /_{2,}/.test(stemText) ? "fill-blank" : "free-response",
    stem: candidate.stem,
    ...(candidate.options.length ? { options: candidate.options } : {}),
    ...(candidate.answer.length ? { answer: candidate.answer } : {}),
    ...(candidate.analysis.length ? { analysis: candidate.analysis } : {})
  };
};

/**
 * Lines the agent left loose that can only be a question: a number on option A, then B, C, D in order. They become
 * questions without retyping, under the passage just before them when there is one. Anything else stays as written.
 */
export function settleNumberedChoices(input: PreparedImport, template: ChalkLeeDocument, draft: AutonomousDraft): AutonomousDraft {
  const text = new Map(referenceSourceEntries(workingReferenceInput(input, draft.sourceRevisions)).filter(entry => entry.role === "body").map(entry => [entry.ref, entry.text]));
  const taken = new Set<string>();
  const collect = (value: any): void => {
    if (!value || typeof value !== "object") return;
    if (value.type === "question" && value.number !== undefined) taken.add(String(value.number));
    Object.values(value).forEach(collect);
  };
  draft.fragments.forEach(fragment => collect(fragment.blocks));
  const plain = (block: any) => typeof block?.ref === "string" && block.as === undefined;
  const read = (blocks: any[], at: number) => {
    const opening = plain(blocks[at]) ? text.get(blocks[at].ref) : undefined;
    const prefix = opening && importNumberedFirstOption(opening), number = opening && importPunctuatedQuestionStart(opening);
    if (!prefix || !number || taken.has(number) || importOptionAnchors(opening).length > 1) return undefined;
    const options = [{ label: "A", content: [{ ref: blocks[at].ref, stripPrefix: prefix.replace(/\s/g, "") }] }];
    let next = at + 1;
    for (; next < blocks.length && plain(blocks[next]); next++) {
      const line = text.get(blocks[next].ref) ?? "", option = line.match(/^\s*([B-H])\s*[.．、]\s*/);
      if (option?.[1] !== String.fromCharCode(65 + options.length) || importOptionAnchors(line).length > 1) break;
      options.push({ label: option[1], content: [{ ref: blocks[next].ref, stripPrefix: option[0].replace(/\s/g, "") }] });
    }
    return options.length >= 2 ? { block: { type: "question", number, kind: "choice", stem: [], options }, next } : undefined;
  };
  // Options the agent laid out in a table are the same lines, as long as the whole table reads as such questions.
  const expand = (block: any): any[] => {
    if (block?.type !== "table" || !Array.isArray(block.rows)) return [block];
    const refs = block.rows.flat(2);
    if (!refs.every(plain)) return [block];
    for (let at = 0; at < refs.length;) { const question = read(refs, at); if (!question) return [block]; at = question.next; }
    return refs;
  };
  const build = (grouped: boolean) => draft.fragments.map(fragment => {
    if ((fragment as { answerFor?: unknown }).answerFor !== undefined) return fragment;
    const blocks = (fragment.blocks as any[]).flatMap(expand), written: any[] = [];
    let changed = false;
    for (let at = 0; at < blocks.length;) {
      const questions: unknown[] = [];
      for (let question = read(blocks, at); question; question = read(blocks, at)) { questions.push(question.block); at = question.next; }
      if (!questions.length) { written.push(blocks[at++]); continue; }
      changed = true;
      const passage = written.at(-1);
      if (grouped && questions.length >= 2 && plain(passage) && (text.get(passage.ref)?.length ?? 0) >= 80) written.splice(-1, 1, { type: "questionGroup", number: "", kind: "cloze", material: [passage], questions });
      else written.push(...questions);
    }
    return changed ? { ...fragment, blocks: written } : fragment;
  });
  for (const grouped of [true, false]) {
    const fragments = build(grouped);
    if (fragments.every((fragment, index) => fragment === draft.fragments[index])) return draft;
    const settled = { ...draft, fragments };
    try { assertImportDocument(compileAutonomousDraft(input, template, withOriginalParagraphs(input, settled), true).document); return settled; }
    catch { /* The next form, or the agent's own placement. */ }
  }
  return draft;
}

/** "(4)", "（4）", "⑷": the number of a part printed under its question. */
const partNumber = (number: unknown) => typeof number === "string" ? number.normalize("NFKC").match(/^\s*\(\s*(\d{1,2})\s*\)\s*$/)?.[1] : undefined;

/**
 * A part placed after its question as a question of its own: "【拓展运用】(4)…" after question 20 whose parts end at (3),
 * as when the paper was organized in parts cut between them. It can only be that question's next part, so it moves in
 * with the titles printed just before it. A section title, any other content between them, or a number that does not
 * follow on leaves it where it is.
 */
export function settleStrandedParts(input: PreparedImport, template: ChalkLeeDocument, draft: AutonomousDraft): AutonomousDraft {
  const entries = new Map(referenceSourceEntries(workingReferenceInput(input, draft.sourceRevisions)).map(entry => [entry.ref, entry]));
  const fragments = new Map(draft.fragments.map(fragment => [fragment.key, structuredClone(fragment)]));
  const moved = new Set<unknown>();
  let parent: { fragment: AutonomousFragment; questions: any[] } | undefined, titles: any[] = [];
  for (const fragment of [...fragments.values()].sort((a, b) => a.order - b.order || a.key.localeCompare(b.key))) for (const block of fragment.blocks as any[]) {
    const number = block?.type === "question" ? partNumber(block.number) : undefined, last = partNumber(parent?.questions.at(-1)?.number);
    const entry = typeof block?.ref === "string" ? entries.get(block.ref) : undefined;
    if (parent && number && last && Number(number) === Number(last) + 1) {
      const { type: _type, ...part } = block;
      parent.questions.push({ ...part, stem: [...titles, ...(Array.isArray(block.stem) ? block.stem : [])] });
      for (const ref of collectSourceRefs([...titles, block])) {
        const unit = entries.get(ref)?.unitId;
        if (unit && !parent.fragment.unitIds.includes(unit)) parent.fragment.unitIds.push(unit);
      }
      [...titles, block].forEach(item => moved.add(item)); titles = [];
    } else if (parent && entry && (block.as === "heading" || block.as === undefined && entry.role === "heading") && !importSectionLabel(entry.text)) titles.push(block);
    else if (["question", "questionGroup"].includes(block?.type) && Array.isArray(block.questions) && block.questions.length) { parent = { fragment, questions: block.questions }; titles = []; }
    else { parent = undefined; titles = []; }
  }
  if (!moved.size) return draft;
  const kept = draft.fragments.map(fragment => fragments.get(fragment.key)!).map(fragment => ({ ...fragment, blocks: fragment.blocks.filter(block => !moved.has(block)) })).filter(fragment => fragment.blocks.length);
  const settled = { ...draft, fragments: kept, sourceChecks: draft.sourceChecks.map(check => ({ ...check, fragmentKeys: kept.filter(fragment => fragment.unitIds.includes(check.unitId)).map(fragment => fragment.key) })) };
  try { assertImportDocument(compileAutonomousDraft(input, template, withOriginalParagraphs(input, settled), true).document); return settled; }
  catch { return draft; }
}

/**
 * A figure whose caption names its question, as in a row "第5题图 第6题图 第8题图" printed after a later question,
 * goes to that question when the draft left it outside every question or put it in another one: the caption was read
 * with the figure, so it says where the figure belongs. A number a figure takes only from where it is printed moves
 * nothing, nor does a number the draft does not have exactly once; a draft that would no longer compile is kept.
 */
export function settleCaptionedFigures(input: PreparedImport, template: ChalkLeeDocument, draft: AutonomousDraft): AutonomousDraft {
  const working = workingReferenceInput(input, draft.sourceRevisions);
  const key = (number: unknown) => String(number ?? "").replace(/[.．、\s]/g, "");
  const captions = new Map<string, string>();
  for (const unit of working.units) for (const block of unit.blocks) {
    if (block.type !== "paragraph" || !block.content?.length || block.content.some(node => node.type !== "imageInline" && !(node.type === "text" && !node.text.trim()))) continue;
    const numbers = new Set(block.content.flatMap(node => node.type === "imageInline" ? [unit.images.find(image => image.id === node.attrs.assetId)?.questionNumber] : []));
    const [number] = numbers;
    if (numbers.size === 1 && number) captions.set(block.attrs.id, key(number));
  }
  if (!captions.size) return draft;
  const fragments = draft.fragments.map(fragment => structuredClone(fragment));
  const owners = new Map<string, { fragment: AutonomousFragment; block: any } | null>();
  for (const fragment of fragments) for (const block of fragment.blocks as any[]) {
    if (!["question", "questionGroup"].includes(block?.type) || !key(block.number)) continue;
    owners.set(key(block.number), owners.has(key(block.number)) ? null : { fragment, block });
  }
  const entries = new Map(referenceSourceEntries(working).map(entry => [entry.ref, entry]));
  const moves: { item: any; from: any[]; to: { fragment: AutonomousFragment; block: any } }[] = [];
  const consider = (item: any, from: any[], within?: string) => {
    const number = typeof item?.ref === "string" && !item.type ? captions.get(item.ref) : undefined;
    const to = number && number !== within ? owners.get(number) : undefined;
    if (to) moves.push({ item, from, to });
  };
  for (const fragment of fragments) for (const block of fragment.blocks as any[]) {
    if (["question", "questionGroup"].includes(block?.type)) for (const list of [block.stem, block.material]) (Array.isArray(list) ? [...list] : []).forEach(item => consider(item, list, key(block.number)));
    else consider(block, fragment.blocks);
  }
  if (!moves.length) return draft;
  for (const { item, from, to } of moves) {
    from.splice(from.indexOf(item), 1);
    const region = to.block.type === "questionGroup" ? "material" : "stem";
    to.block[region] = [...(Array.isArray(to.block[region]) ? to.block[region] : []), item];
    const unit = entries.get(item.ref)?.unitId;
    if (unit && !to.fragment.unitIds.includes(unit)) to.fragment.unitIds.push(unit);
  }
  const kept = fragments.filter(fragment => fragment.blocks.length);
  const settled = { ...draft, fragments: kept, sourceChecks: draft.sourceChecks.map(check => ({ ...check, fragmentKeys: kept.filter(fragment => fragment.unitIds.includes(check.unitId)).map(fragment => fragment.key) })) };
  try { assertImportDocument(compileAutonomousDraft(input, template, withOriginalParagraphs(input, settled), true).document); return settled; }
  catch { return draft; }
}

/** What the program puts right before a draft is delivered, without retyping a word. */
export const settleReferenceDraft = (input: PreparedImport, template: ChalkLeeDocument, draft: AutonomousDraft) =>
  settleCaptionedFigures(input, template, settleStrandedParts(input, template, settleNumberedChoices(input, template, draft)));

export interface ReferenceFill {
  draft: AutonomousDraft;
  /** Printed numbers the program turned into questions. */
  organized: string[];
  /** Printed numbers that look like questions and stayed as ordinary text. */
  left: string[];
  /** Some of the paper's text is still outside any structure, so the teacher is told even when it has no number to name. */
  unplaced: boolean;
}

/**
 * Organizes what the agent left, without a model and without retyping: every paragraph keeps its reference. Only what
 * the paper marks clearly becomes a question; a numbered note that merely looks like one stays as text.
 */
export function organizeRemainingReferences(input: PreparedImport, template: ChalkLeeDocument, written: AutonomousDraft): ReferenceFill {
  const compiles = (draft: AutonomousDraft) => {
    try { assertImportDocument(compileAutonomousDraft(input, template, withOriginalParagraphs(input, draft), true).document); return true; }
    catch { return false; }
  };
  // An agent's draft that no longer compiles is left out, as the unfinished paper leaves it out.
  const base = compiles(written) ? settleReferenceDraft(input, template, written) : { ...written, fragments: [] };
  const known = new Set(compileAutonomousDraft(input, template, base, true).summary.mainQuestions);
  const entries = referenceSourceEntries(workingReferenceInput(input, base.sourceRevisions));
  const placed = new Set(base.fragments.flatMap(fragment => collectSourceRefs(fragment.blocks)));
  const candidates: Candidate[] = [];
  for (const candidate of questionCandidates(entries, placed, input.splitRules)) {
    // A question shows by its options or solution, or by carrying on the numbering of one that did.
    // Question 1 has no predecessor to require in `known`; text prefixes such as
    // `例1` are not numeric and stand on their own when they carry options/solutions.
    const previous = Number(candidate.number) - 1;
    const marked = candidate.options.length >= 2 || candidate.answer.length > 0 || candidate.analysis.length > 0
      || !Number.isFinite(previous) || previous < 1 || known.has(String(previous));
    if (!marked || candidate.unclear || candidate.options.length === 1) continue;
    known.add(candidate.number);
    candidates.push(candidate);
  }
  const fragment = (candidate: Candidate): AutonomousFragment => ({
    key: `program_${candidate.number}_${candidate.at}`, order: candidate.at, unitIds: [...new Set(candidate.entries.map(entry => entry.unitId))],
    blocks: [questionBlock(candidate)], continuesPrevious: false, warnings: []
  });
  // "二、填空题" keeps working as a section in the outline and the question numbering.
  const sections = entries.flatMap((entry, at): AutonomousFragment[] => placed.has(entry.ref) || entry.role !== "heading" || !importSectionLabel(entry.text) || entry.text.trim().length > 30 ? [] : [{
    key: `program_section_${at}`, order: at, unitIds: [entry.unitId], blocks: [{ ref: entry.ref, as: "heading", level: 2 }], continuesPrevious: false, warnings: []
  }]);
  const withFragments = (fragments: AutonomousFragment[]) => ({ ...base, fragments: [...base.fragments, ...sections, ...fragments] });
  // A question the compiler cannot take stays as text and does not hold back the others. Halving finds it in a few
  // compiles, and the time limit keeps a very long paper from holding up the app.
  const accepted: Candidate[] = [], deadline = Date.now() + MAX_ORGANIZE_MS;
  const take = (group: Candidate[]) => {
    if (!group.length || Date.now() > deadline) return;
    if (compiles(withFragments([...accepted, ...group].map(fragment)))) { accepted.push(...group); return; }
    if (group.length === 1) return;
    const middle = Math.ceil(group.length / 2);
    take(group.slice(0, middle)); take(group.slice(middle));
  };
  take(candidates);
  const draft = withFragments(accepted.map(fragment));
  const covered = new Set(draft.fragments.flatMap(item => collectSourceRefs(item.blocks)));
  return {
    draft, organized: accepted.map(candidate => candidate.number),
    left: candidates.filter(candidate => !accepted.includes(candidate)).map(candidate => candidate.number),
    unplaced: entries.some(entry => !covered.has(entry.ref))
  };
}

const CONCERN_REF = /(?<![\w-])[\w-]*source_[\w-]+/;
/** A few printed words to name a passage by, as the teacher sees them in the original: no formula source or image ids. */
function quoted(text?: string) {
  const parts = (text ?? "").split(/\$[^$]*\$|\[图片[^\]]*\]/).map(part => part.replace(/\s+/g, " ").trim()).filter(Boolean);
  // Punctuation left between formulas ("；" after "$CN=\\frac12CD$") names nothing a teacher could find.
  const words = parts.find(part => part.replace(/\s/g, "").length >= 4) ?? parts.find(part => /[\p{L}\p{N}]/u.test(part));
  if (!words) return /\[图片/.test(text ?? "") ? "一张图" : /\$[^$]+\$/.test(text ?? "") ? "一段公式" : "有一段内容";
  return `“${words.length > 14 ? `${words.slice(0, 14)}…` : words}”`;
}
/** Words of a line that can be looked up in the original: no formulas or images, and not just its number. */
function searchableText(text: string) {
  const part = text.split(/\$[^$]*\$|\[图片[^\]]*\]/).map(item => item.trim()).find(item => item.replace(/\s/g, "").length >= 4);
  if (!part) return undefined;
  const unnumbered = part.replace(/^\d{1,3}\s*[.．、]\s*/, "");
  return (unnumbered.replace(/\s/g, "").length >= 4 ? unnumbered : part).slice(0, 40);
}

/** The question or sub-question a passage was put in against the number printed on it. */
const movedTo = (concern: string) => concern.match(/不能移入第\s*(\S+?)\s*题/)?.[1];

const RECOGNITION_DOUBT = "识别存疑：";

/**
 * What recognition kept for the teacher to check, each at its paragraph, so the question holding it is named: figures
 * kept as cropped after their repairs, and lines read with fewer blanks than the text layer prints.
 */
export function recognitionDoubtConcerns(input: PreparedImport): string[] {
  const entries = referenceSourceEntries(input);
  const at = (ref: string) => entries.find(entry => entry.ref === ref || entry.ref.startsWith(`${ref}_`));
  return input.units.flatMap(unit => [
    ...(unit.figureDoubts ?? []).flatMap(doubt => {
      const entry = entries.find(entry => entry.text.includes(`[图片 ${doubt.assetId}]`));
      return entry ? [`${RECOGNITION_DOUBT}${entry.ref} ${figureDoubtReason(doubt.issue)}`] : [];
    }),
    ...(unit.textDoubts ?? []).flatMap(doubt => {
      const entry = at(doubt.ref);
      if (!entry) return [];
      const printed = doubt.issue.replace(/_{3,}|＿{2,}/g, "____").trim(), quoted = `“${printed.length > 24 ? `${printed.slice(0, 24)}…` : printed}”`;
      return [`${RECOGNITION_DOUBT}${entry.ref} ${doubt.missing ? `原稿这附近的${quoted}可能没有识别出来，请核对` : `${quoted}的填空横线可能漏掉了，或被填上了内容，请核对`}`];
    })
  ]);
}

/** What the last check of a figure found, as the teacher sees it on the crop. */
function figureDoubtReason(issue: string) {
  // The pixel check's own wording names a cut and strokes brought in at once; it only means an edge crosses ink.
  const clauses = issue.replace(/裁框 [a-z、]+ 边穿过原稿的深色笔画，可能切断数字\/标签或带入相邻文字残笔；请对照原图将边界移到空白处，保留完整图形和刻度。/g, "")
    .split(/[，；。]/).filter(clause => !/未见|没有|未发现|并无|无明显/.test(clause)).join("；");
  const extra = /混入|带入|残笔|残片|残段|残字|多出/.test(clauses);
  const missing = /缺少|缺失|遗漏|截断|切断|裁掉|裁去|不完整|未包含|未显示|不可见/.test(clauses);
  return extra && missing ? "题图可能缺了一部分，也带进了旁边的内容，请核对"
    : extra ? "题图可能带进了旁边的内容，请核对" : missing ? "题图可能缺了一部分，请核对" : "题图可能没有裁好，请核对";
}

/** What a check found, in the words of someone looking at the paper. */
function concernReason(concern: string, textOf: (ref: string) => string | undefined): string {
  if (concern.startsWith(RECOGNITION_DOUBT)) return concern.slice(RECOGNITION_DOUBT.length).replace(CONCERN_REF, "").trim();
  const passage = () => quoted(textOf(concern.match(CONCERN_REF)?.[0] ?? ""));
  const moved = movedTo(concern), from = concern.match(/属于第\s*(\S+?)\s*题(?:的小问\s*\((\S+?)\))?/);
  if (concern.includes("留在了题外")) return "没有整理成题目";
  if (concern.includes("已保留在原答案位置待核对")) return "答案没有归到题目里";
  if (concern.includes("答案印了两遍")) return "原稿印了两遍答案，请核对";
  if (concern.includes("两处答案不一致")) return "原稿两处答案不一致，请核对";
  // Told at the question the passage went into, so it names where else it may belong.
  if (moved && /^\d+$/.test(moved) && from) return `${passage()}可能属于第 ${from[1]} 题${from[2] ? `的小问 (${from[2]})` : ""}，请核对`;
  if (moved) return `${passage()}放在了第 ${moved} ${/^\d+$/.test(moved) ? "题" : "小问"}，请核对`;
  const heading = concern.match(/是标题，不能放入(答案|解析)/)?.[1];
  if (heading) return `标题${passage()}放进了${heading}，请核对`;
  const unmarked = concern.match(/没有标为(答案|解析)/)?.[1];
  if (unmarked) return `${passage()}放进了${unmarked}，原稿没有这样标注`;
  if (concern.includes("没有题干")) return "没有题干，原稿里也没有这个空";
  if (concern.includes("引用配图")) return "题目提到图，这里没有图";
  if (concern.includes("不在任何题目中")) return "前面的材料没有和题目放在一起";
  if (concern.includes("尚未建立对应小题")) return "原稿有这个空，但没有对应的小题";
  if (concern.includes("没有对应答案或解析")) return "答案没有归到题目里";
  return "结构可能不对";
}

/** A finding without its paragraphs, numbers and part labels: the kind of doubt it is, whichever question it is about. */
export const concernKind = (concern: string) => concern.replace(/(?<![\w-])[\w-]*source_[\w-]+/g, "REF")
  .replace(/[（(]\s*[^（()）\s]{1,4}\s*[）)]/g, "(N)").replace(/\d+/g, "N");
/** In this many questions, one kind of structure doubt kept after checking the original is the program misreading the paper. */
const MISFIT_QUESTIONS = 3;

/** The questions and pages to point the teacher to, from what the program organized and what its checks still doubt. */
export function referenceFollowUp(input: PreparedImport, numbers: string[], concerns: string[], pages: number[], service?: string, unplaced = false): ImportFollowUp | undefined {
  const entries = referenceSourceEntries(input);
  const owner = new Map(entries.map(entry => [entry.ref, entry.questionNumber]));
  const reasons = new Map<string, string>();
  const note = (number: string, reason: string) => { if (/^\d+$/.test(number) && !reasons.has(number)) reasons.set(number, reason); };
  const keyLines = answerKeyLines(entries);
  const pageOfUnit = (unitId: string) => input.units.find(unit => unit.id === unitId)?.page;
  const byRef = new Map(entries.map(entry => [entry.ref, entry]));
  // The line a doubt is about, so the original opens there rather than at the top of the question.
  const located = new Map<string, (typeof entries)[number]>();
  for (const { printed, expected, line } of misprintedAnswerNumbers(keyLines.map(entry => entry.text))) {
    note(expected, `原稿答案的题号印成了 ${printed}，请核对这题和第 ${printed} 题的答案`);
    located.set(expected, keyLines[line]);
  }
  const questionsOf = (concern: string) => {
    // A recognition doubt is about its paragraph; the printed words it quotes may name other questions.
    if (concern.startsWith(RECOGNITION_DOUBT)) { const number = owner.get(concern.match(CONCERN_REF)?.[0] ?? ""); return number ? [number] : []; }
    const named = [...concern.matchAll(/第\s*(\d{1,3})(?:\s*[–～~-]\s*\d{1,3})?\s*[题空]/g)].map(match => match[1]);
    const owned = [...concern.matchAll(/(?<![\w-])[\w-]*source_[\w-]+/g)].flatMap(match => owner.get(match[0]) ?? []);
    // A passage put in another question is looked at there, once, rather than also at the number printed on it.
    const moved = movedTo(concern);
    return moved && /^\d+$/.test(moved) ? [moved] : named.length ? named : owned;
  };
  // A doubt about the program's own reading that the original answers the same way in question after question (each
  // "【小问1详解】" taken as another part) is a rule that does not fit this paper: the teacher is not sent to each of them.
  // The findings and their reasons stay in the conversion record.
  const spread = new Map<string, Set<string>>();
  for (const concern of concerns.filter(concern => concern.startsWith(STRUCTURE_DOUBT))) {
    const questions = spread.get(concernKind(concern)) ?? new Set<string>();
    questionsOf(concern).forEach(number => questions.add(number));
    spread.set(concernKind(concern), questions);
  }
  const misfit = (concern: string) => concern.startsWith(STRUCTURE_DOUBT) && (spread.get(concernKind(concern))?.size ?? 0) >= MISFIT_QUESTIONS;
  for (const concern of concerns.filter(concern => !misfit(concern))) {
    const line = byRef.get(concern.match(CONCERN_REF)?.[0] ?? "");
    for (const number of questionsOf(concern)) {
      if (!reasons.has(number) && line) located.set(number, line);
      note(number, concernReason(concern, ref => byRef.get(ref)?.text));
    }
  }
  numbers.forEach(number => note(number, "由程序整理，请核对"));
  const list = [...reasons.keys()];
  // A doubt that names no question gives the teacher nothing to look at, so it raises no notice by itself.
  if (!list.length && !pages.length && !service && !unplaced) return undefined;
  // A label printed under every question ("【小问1详解】") would always find its first copy in the original.
  const printedTimes = new Map<string, number>();
  for (const entry of entries) { const text = searchableText(entry.text); if (text) printedTimes.set(text, (printedTimes.get(text) ?? 0) + 1); }
  const once = (entry?: Entry) => { const text = entry && searchableText(entry.text); return text && printedTimes.get(text) === 1 ? text : undefined; };
  const place = (number: string) => {
    const line = located.get(number) ?? entries.find(entry => entry.questionNumber === number);
    const page = line && pageOfUnit(line.unitId);
    if (!line || page) return page ? { page } : {};
    // The line itself if its words are printed only there, else the next such line of the same question, else its first line.
    const at = entries.indexOf(line), owner = line.questionNumber;
    const following = entries.slice(at, at + 12).filter((entry, index) => !index || entry.questionNumber === owner);
    const sourceText = following.map(once).find(Boolean) ?? once(entries.find(entry => entry.questionNumber === number)) ?? searchableText(line.text);
    return sourceText ? { sourceText } : {};
  };
  const items: ImportFollowUpItem[] = [
    ...list.map(question => ({ question, ...place(question), reason: reasons.get(question)! })),
    ...pages.map(page => ({ page, reason: "保留为原图" }))
  ];
  return { questions: list, pages, items, ...(service ? { service } : {}), ...(numbers.length || pages.length || unplaced ? { rerun: true } : {}) };
}
