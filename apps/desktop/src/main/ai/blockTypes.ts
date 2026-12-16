import type { ChalkLeeTypeAnswer, ChalkLeeTypeAskRequest } from "../../shared/ai/blockTypes";
import { CHALKLEE_TYPE_ASK_LIMIT, CHALKLEE_TYPE_ASK_SYSTEM_PROMPT, chalkLeeTypeAskPrompt, parseChalkLeeTypeAnswer } from "../../shared/ai/blockTypes";
import { askBriefly } from "../conversion/briefAnswer";
import { runImportAgent } from "../conversion/model";
import { getAiCredentials } from "../settings/ai";

/**
 * 问 AI 这些段在纸上是什么。走和转换同一条模型通道，但要的很小：只给每段的首行、上节标题和下一行，回的也只是
 * 一个类型。拿不准的会把置信度压低，由清单让老师自己看一眼；问不出来的段落不在答复里，条数照实说出去。
 */
export async function classifyChalkLeeBlocks(request: ChalkLeeTypeAskRequest, signal: AbortSignal): Promise<ChalkLeeTypeAnswer> {
  const asked = request.blocks.slice(0, CHALKLEE_TYPE_ASK_LIMIT);
  if (!asked.length) return { blocks: [], unanswered: 0 };
  const credentials = await getAiCredentials("conversion");
  const prompt = chalkLeeTypeAskPrompt({ title: request.title, blocks: asked });
  const ids = asked.map(block => block.id);
  const answer = await askBriefly(
    credentials,
    limited => runImportAgent(limited, prompt, [], signal, CHALKLEE_TYPE_ASK_SYSTEM_PROMPT, undefined, "block-types", "json"),
    raw => parseChalkLeeTypeAnswer(raw, ids),
    signal,
    4000
  );
  if ("error" in answer) throw answer.error;
  return answer.value;
}
