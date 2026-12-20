import type { QuestionBankIndex } from "./questionIndex";
import type { QuestionBankChange } from "../../shared/questionBank/search";

export const QUESTION_BANK_METHODS = ["open", "close", "update", "remove", "search", "overview", "snapshot", "thumbnail", "entry", "locate", "copies", "copiesMany", "orphans",
  "readBasket", "writeBasket", "documentNotes", "documentsWithTags", "taggingPapers", "readTagTree", "writeTagTree", "readRemoved", "setRemoved", "searchIfChanged", "searchKnowledge", "knowledgeSnapshot", "knowledgeToOrganize", "knowledgeCopies", "flush", "shutdown"] as const;
export type QuestionBankMethod = typeof QUESTION_BANK_METHODS[number];
export type QuestionBankArguments<K extends QuestionBankMethod> = Parameters<QuestionBankIndex[K]>;
export type QuestionBankReply<K extends QuestionBankMethod> = Awaited<ReturnType<QuestionBankIndex[K]>>;
export interface QuestionBankWorkerRequest { id: number; method: QuestionBankMethod; args: unknown[] }
export type QuestionBankWorkerMessage = { change: QuestionBankChange } | { id: number; result?: unknown; error?: string };
