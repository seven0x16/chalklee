import { randomUUID } from "node:crypto";
import { chalkLeeQuestionLabelValue, type ChalkLeeArchiveAssetInput, type ChalkLeeDocument } from "@chalklee/format";
import { chalkLeeBlankOwnAnswer, chalkLeeStemBlanks } from "../../shared/document/answersInStem";
import type { ImportNotice, PreparedImport } from "../../shared/conversion/types";
import { importPunctuatedQuestionStart, importQuestionAnchors } from "../../shared/conversion/questionAnchors";
import { normalizeImportLayout } from "./importLayout";
import { placePartSolutions } from "./partSolutions";
import { moveNamedFiguresToStems } from "./stemFigures";
import { settleSectionTitles } from "./sectionTitles";
import { dropRepeatedEndings } from "./repeatedEndings";
import { missingChoiceNotices } from "./missingChoices";
import { joinBrokenLines } from "./brokenLines";
import { takeBackChoices } from "./strayChoices";
import { splitSecondChoiceRuns } from "./secondChoices";
import { groupMaterials } from "./materials";
import { arrangePictureRows, type PictureRowSource } from "./pictureRows";
import { applyImportScores } from "./scores";
import { settleRepeatedAnswers } from "./answers";
import { reconcileRepeatedQuestions } from "./repeatedQuestions";
import { walk } from "./replyBlocks";
import { normalizeImportSolutionLabels, removePrintedSolutionLabel } from "./solutionLabels";

export type OrganizationSource = PictureRowSource & Pick<PreparedImport, "frameLooks">;
type Block = ChalkLeeDocument["content"]["content"][number];

/**
 * What the program puts right in a whole paper once it is organized, whoever organized it: solutions printed part by part
 * go to their parts, an answer key's ending that only repeats the paper's beginning goes, a group with nothing in common is
 * no group, choices left after their question go back to it, a question holding two sets of choices is two, a material
 * goes with the questions it says it is for, a figure the stem names goes to the stem, the paper's title printed again on
 * its pages goes and titles of one series are titles alike, printed scores are read, and lines broken over a page and
 * pictures printed in a row are put together. `layout` is the paper's own layout, set before the layout is normalized. Returns what is to
 * be told of the paper and the formulas taken out on purpose, which are not missing from it.
 */
export function settleOrganizedDocument(document: ChalkLeeDocument, input: OrganizationSource, layout?: (document: ChalkLeeDocument) => void, runningTitles?: ReadonlyMap<string, string>) {
  placePartSolutions(document);
  moveNamedFiguresToStems(document);
  const removedFormulas = dropRepeatedEndings(document);
  settleSectionTitles(document, runningTitles);
  document.content.content = document.content.content.flatMap(ungroupBareQuestions);
  takeBackChoices(document);
  // Two sets of choices in one question mean the number of the next question went unread: it is put back as a question.
  const notices: ImportNotice[] = splitSecondChoiceRuns(document);
  groupMaterials(document);
  if (document.provenance?.sources.some(source => source.type === "wsd")) restoreFieldAnswers(document);
  applyImportScores(document); layout?.(document); normalizeImportLayout(document, input);
  joinBrokenLines(document);
  // Last, when the pictures have their sizes and the page its columns.
  arrangePictureRows(document, input);
  notices.push(...missingChoiceNotices(document));
  return { notices, removedFormulas };
}

// Outside questions the line owns its answer. Inside a question the
// teacher's edition reads the answer region instead. Give a separate key
// or a worked answer priority, even when imported from a later section.
function restoreFieldAnswers(document: ChalkLeeDocument) {
  walk(document.content, node => {
    if (node.type !== "question" || node.content.some((part: { type: string }) => part.type === "questionAnswer")) return;
    const fields = chalkLeeStemBlanks(node.content[0]);
    const answers = fields.map(field => chalkLeeBlankOwnAnswer(field.attrs?.answer));
    const partial = answers.some(answer => !answer);
    const content = answers.flatMap((answer, i) => {
      if (!answer) return [];
      const prefix = partial ? [{ type: "text", text: "（" + (fields[i].attrs?.label ?? i + 1) + "）" }] : [];
      return [{ type: "paragraph", attrs: { id: "node_" + randomUUID() }, content: [...prefix, ...answer] }];
    });
    if (!content.length) return;
    const index = node.content.findIndex((part: { type: string }) => part.type === "questionAnalysis");
    node.content.splice(index < 0 ? node.content.length : index, 0, {
      type: "questionAnswer", attrs: { id: "node_" + randomUUID() }, content
    });
  });
}

/**
 * The same fixes on a whole document an external AI made of the original: a question that prints its number in its
 * first line has it as its number, so that a solved copy's questions, written either way, join the paper's; an answer
 * printed twice is one; and the rest as in `settleOrganizedDocument`. Returns what is to be told of the paper, and the
 * copies that may be the same as a question before them but could not be joined, which the agent is asked about.
 */
export function settleDeliveredDocument(document: ChalkLeeDocument, assets: ChalkLeeArchiveAssetInput[], input: OrganizationSource) {
  normalizeImportSolutionLabels(document.appearance);
  walk(document.content, removePrintedSolutionLabel);
  numbersFromStems(document);
  const repeated = reconcileRepeatedQuestions(document, assets);
  const answers = settleRepeatedAnswers(document);
  const copies = new Set(repeated.unresolved.map(copy => copy.id));
  const notices: ImportNotice[] = [...repeated.notices.filter(notice => !notice.questionIds?.some(id => copies.has(id))),
    ...settleOrganizedDocument(document, input).notices, ...answers.doubts.map(message => ({ message }))];
  return { notices, copies: repeated.unresolved };
}

/**
 * The parts of a question whose beginning isn't here, as on a page after one that could not be read, may be written as a
 * group with nothing in common: no number, material, options, answer or analysis. That is no group, and can't be saved
 * as one; its questions stand on their own. One that has no words of its own needs the group, so the group is kept.
 */
function ungroupBareQuestions(block: Block): Block[] {
  if (block.type !== "questionGroup" || block.attrs.number.mode === "fixed") return [block];
  const regions = block.content as { type: string; content?: any[] }[];
  const questions = regions.find(region => region.type === "subQuestionList")?.content ?? [];
  if (!questions.length || regions.some(region => region.type !== "subQuestionList" && (region.type !== "questionMaterial" || region.content?.length))) return [block];
  const opens = (question: any) => !!question.content?.find((region: any) => region.type === "questionStem" || region.type === "questionMaterial")?.content?.length;
  return questions.every(opens) ? questions : [block];
}

/**
 * A question written without its number, or with its number written again in its text, whose first line prints it
 * ("6．（12 分）……"), has that number and its first line without it, as the questions ChalkLee converts have. A passage
 * whose first question prints the number is not that question.
 */
export function numbersFromStems(document: ChalkLeeDocument): void {
  const label = (node: any) => node?.attrs?.number?.mode === "fixed" ? String(node.attrs.number.label ?? "").trim() : "";
  for (const block of document.content.content as any[]) {
    if (block.type !== "question" && block.type !== "questionGroup") continue;
    const region = (block.content ?? []).find((child: any) => child.type === (block.type === "question" ? "questionStem" : "questionMaterial"));
    const first = region?.content?.[0], text = first?.type === "paragraph" ? first.content?.[0] : undefined;
    if (text?.type !== "text") continue;
    const printed = importPunctuatedQuestionStart(text.text), prefix = importQuestionAnchors(text.text).find(anchor => anchor.index === 0)?.[0];
    if (!printed || !prefix) continue;
    const own = label(block);
    if (own && chalkLeeQuestionLabelValue(own) !== Number(printed)) continue;
    const parts = (block.content ?? []).find((child: any) => child.type === "subQuestionList")?.content ?? [];
    if (parts.some((part: any) => chalkLeeQuestionLabelValue(label(part)) === Number(printed))) continue;
    const rest = text.text.slice(prefix.length).replace(/^\s+/, "");
    if (rest) text.text = rest; else first.content.shift();
    block.attrs.number = { ...block.attrs.number, mode: "fixed", label: printed };
  }
}
