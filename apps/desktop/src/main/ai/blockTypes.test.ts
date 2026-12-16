import { beforeEach, describe, expect, it, vi } from "vitest";

const { runImportAgent, getAiCredentials } = vi.hoisted(() => ({ runImportAgent: vi.fn(), getAiCredentials: vi.fn() }));

vi.mock("../conversion/model", () => ({ runImportAgent }));
vi.mock("../settings/ai", () => ({ getAiCredentials }));

import { CHALKLEE_TYPE_ASK_LIMIT } from "../../shared/ai/blockTypes";
import { classifyChalkLeeBlocks } from "./blockTypes";

const block = (index: number) => ({ id: `p${index}`, words: `第 ${index} 行` });

beforeEach(() => {
  runImportAgent.mockReset();
  getAiCredentials.mockReset();
  getAiCredentials.mockResolvedValue({ baseUrl: "http://localhost:11434/v1", model: "qwen", apiKey: "k" });
});

describe("问 AI 段落类型", () => {
  it("asks one small JSON question and answers with the types it read back", async () => {
    runImportAgent.mockResolvedValue(JSON.stringify({ blocks: [{ id: "p1", type: "heading-2", confidence: 0.8 }] }));
    const answer = await classifyChalkLeeBlocks({ title: "讲义", blocks: [block(0), block(1)] }, new AbortController().signal);
    expect(answer).toEqual({ blocks: [{ id: "p1", type: "heading-2", confidence: 0.8 }], unanswered: 1 });
    // 一次请求，json 模式，提示词里只问这两段。
    expect(runImportAgent).toHaveBeenCalledTimes(1);
    const [credentials, prompt, images, , system, , stage, format] = runImportAgent.mock.calls[0];
    expect(credentials.model).toBe("qwen");
    expect(JSON.parse(prompt).paragraphs.map((item: { id: string }) => item.id)).toEqual(["p0", "p1"]);
    expect(images).toEqual([]);
    expect(system).toContain("heading-1");
    expect(stage).toBe("block-types");
    expect(format).toBe("json");
  });

  it("asks nothing at all for a list with nothing in it", async () => {
    expect(await classifyChalkLeeBlocks({ title: "讲义", blocks: [] }, new AbortController().signal)).toEqual({ blocks: [], unanswered: 0 });
    expect(runImportAgent).not.toHaveBeenCalled();
  });

  it("keeps one question to the size a prompt can carry", async () => {
    runImportAgent.mockResolvedValue(JSON.stringify({ blocks: [] }));
    const many = Array.from({ length: CHALKLEE_TYPE_ASK_LIMIT + 10 }, (_, index) => block(index));
    const answer = await classifyChalkLeeBlocks({ title: "讲义", blocks: many }, new AbortController().signal);
    expect(JSON.parse(runImportAgent.mock.calls[0][1]).paragraphs).toHaveLength(CHALKLEE_TYPE_ASK_LIMIT);
    // 问过的 60 段一句都没答上；没送出去的 10 段这一轮就不算，清单会留着下一轮再问。
    expect(answer.unanswered).toBe(CHALKLEE_TYPE_ASK_LIMIT);
  });

  it("says the last reason when the model keeps failing, rather than answering with nothing", async () => {
    runImportAgent.mockRejectedValue(new Error("模型请求超时，请重试。"));
    await expect(classifyChalkLeeBlocks({ title: "讲义", blocks: [block(0)] }, new AbortController().signal))
      .rejects.toThrow("模型请求超时，请重试。");
  });
});
