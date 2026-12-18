import { describe, expect, it } from "vitest";
import { captureThoughtSignatures, isGeminiModel } from "./geminiSignatures";

/** Build a streaming Response of SSE lines, split at arbitrary points to mimic network chunks. */
function sseResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    }
  });
  return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
}

async function drain(response: Response): Promise<void> {
  const reader = response.body!.getReader();
  while (!(await reader.read()).done) { /* consume so the tee'd scanner can also proceed */ }
}

const toolCallDelta = (id: string, signature?: string) => `data: ${JSON.stringify({
  choices: [{ delta: { tool_calls: [{
    index: 0, id, type: "function",
    function: { name: "document_outline", arguments: "{}" },
    ...(signature ? { extra_content: { google: { thought_signature: signature } } } : {})
  }] } }]
})}\n\n`;

describe("Gemini thought-signature bridge", () => {
  it("recognises Gemini by preset or model name, and leaves other services alone", () => {
    expect(isGeminiModel("gemini", "anything")).toBe(true);
    expect(isGeminiModel("openai-compatible", "gemini-3.1-flash-lite")).toBe(true);
    expect(isGeminiModel("openai-compatible", "https://example.com/gemini-proxy")).toBe(true);
    expect(isGeminiModel("deepseek", "deepseek-flash")).toBe(false);
    expect(isGeminiModel(undefined, "gpt-6.2-sol")).toBe(false);
  });

  it("echoes a signature onto the matching assistant tool call of the follow-up payload", async () => {
    const capture = captureThoughtSignatures(async () => sseResponse([
      toolCallDelta("call_abc", "Sig-Encrypted-Value").slice(0, 40),
      toolCallDelta("call_abc", "Sig-Encrypted-Value").slice(40)
    ]));
    const response = await capture.fetch("https://generativelanguage.googleapis.com/v1beta/openai/chat/completions");
    await drain(response);

    const payload = {
      model: "gemini-3.1-flash-lite",
      messages: [
        { role: "user", content: "列出大纲" },
        { role: "assistant", content: "", tool_calls: [
          { id: "call_abc", type: "function", function: { name: "document_outline", arguments: "{}" } }
        ] },
        { role: "tool", tool_call_id: "call_abc", content: "{}" },
        { role: "assistant", content: "", tool_calls: [
          { id: "call_other", type: "function", function: { name: "document_outline", arguments: "{}" } }
        ] }
      ]
    };
    const attached = await capture.attach(payload) as typeof payload;
    expect(attached.messages[1].tool_calls?.[0]).toMatchObject({
      extra_content: { google: { thought_signature: "Sig-Encrypted-Value" } }
    });
    // Another call without a captured signature is untouched.
    expect(attached.messages[3].tool_calls?.[0]).not.toHaveProperty("extra_content");
    // The original payload is not mutated.
    expect(payload.messages[1].tool_calls?.[0]).not.toHaveProperty("extra_content");
  });

  it("keeps existing extra_content members and passes payloads through when no signature was seen", async () => {
    const capture = captureThoughtSignatures(async () => sseResponse([toolCallDelta("call_x")]));
    await drain(await capture.fetch("https://example.invalid/chat/completions"));

    const withExtra = { messages: [{ role: "assistant", tool_calls: [
      { id: "call_x", type: "function", extra_content: { google: { other: 1 } }, function: { name: "t", arguments: "{}" } }
    ] }] };
    expect((await capture.attach(withExtra))).toBe(withExtra);

    const signed = captureThoughtSignatures(async () => sseResponse([toolCallDelta("call_x", "SIG")]));
    await drain(await signed.fetch("https://example.invalid/chat/completions"));
    const result = await signed.attach(JSON.parse(JSON.stringify(withExtra))) as typeof withExtra;
    expect(result.messages[0].tool_calls[0].extra_content).toEqual({ google: { other: 1, thought_signature: "SIG" } });
  });

  it("does not observe error or body-less responses", async () => {
    const errors: Response[] = [
      new Response("bad request", { status: 400 }),
      new Response(null, { status: 204 })
    ];
    for (const error of errors) {
      const capture = captureThoughtSignatures(async () => error);
      const seen = await capture.fetch("https://example.invalid/chat/completions");
      expect(seen).toBe(error);
      expect(await capture.attach({ messages: [] })).toEqual({ messages: [] });
    }
  });

  it("falls back to the global fetch when no proxy transport is supplied", async () => {
    const capture = captureThoughtSignatures();
    expect(typeof capture.fetch).toBe("function");
    expect(await capture.attach(undefined)).toBeUndefined();
  });
});
