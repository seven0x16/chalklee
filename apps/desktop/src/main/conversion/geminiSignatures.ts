/**
 * Gemini 3+ carries an encrypted thought signature on tool calls through OpenAI-compatible
 * endpoints as `tool_calls[].extra_content.google.thought_signature`. The signature must be
 * echoed unchanged on the next request of the same turn or Gemini answers with 400.
 *
 * pi-ai's `openai-completions` transport drops that field on both sides: its stream parser
 * keeps only each call's id / name / arguments, and its request builder emits only the
 * standard `function` member. ChalkLee reaches Gemini through that transport (the preset
 * favours it for JSON mode and proxy support), so the bridge here captures the signature
 * from the raw SSE response and injects it back into the following request.
 */

type Json = Record<string, unknown>;

interface PendingCall {
  id?: string;
  signature?: string;
}

/** Read a streamed tool-call signature without taking the body away from pi-ai. */
async function scanSignatures(body: ReadableStream<Uint8Array>, store: Map<string, string>): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const byIndex = new Map<number, PendingCall>();
  let buffer = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let end: number;
      while ((end = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, end).trim();
        buffer = buffer.slice(end + 1);
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (!data || data === "[DONE]") continue;
        let parsed: Json | undefined;
        try { parsed = JSON.parse(data) as Json; } catch { continue; }
        const choices = parsed?.choices;
        if (!Array.isArray(choices)) continue;
        for (const choice of choices) {
          const calls = (choice as Json)?.delta && ((choice as Json).delta as Json).tool_calls;
          if (!Array.isArray(calls)) continue;
          for (const call of calls) {
            if (!call || typeof call !== "object") continue;
            const item = call as Json;
            const index = typeof item.index === "number" ? item.index : 0;
            const pending = byIndex.get(index) ?? {};
            if (typeof item.id === "string" && item.id) pending.id = item.id;
            const google = item.extra_content && (item.extra_content as Json).google;
            const signature = google && (google as Json).thought_signature;
            if (typeof signature === "string" && signature) pending.signature = signature;
            byIndex.set(index, pending);
            if (pending.id && pending.signature) store.set(pending.id, pending.signature);
          }
        }
      }
    }
  } catch {
    // Signature capture is best effort: it must never break the model response.
  } finally {
    try { reader.releaseLock(); } catch { /* already released */ }
  }
}

/** Copy stored signatures onto the tool calls of an outgoing OpenAI-compatible payload. */
function inject(payload: unknown, store: Map<string, string>): unknown {
  if (!payload || typeof payload !== "object" || store.size === 0) return payload;
  const body = payload as Json;
  const messages = body.messages;
  if (!Array.isArray(messages)) return payload;
  let changed = false;
  const next = messages.map(message => {
    if (!message || typeof message !== "object") return message;
    const msg = message as Json;
    if (msg.role !== "assistant" || !Array.isArray(msg.tool_calls)) return message;
    let callsChanged = false;
    const toolCalls = (msg.tool_calls as unknown[]).map(call => {
      if (!call || typeof call !== "object") return call;
      const toolCall = call as Json;
      const signature = typeof toolCall.id === "string" ? store.get(toolCall.id) : undefined;
      if (!signature) return call;
      callsChanged = true;
      const extra = toolCall.extra_content && typeof toolCall.extra_content === "object"
        ? toolCall.extra_content as Json : {};
      const google = extra.google && typeof extra.google === "object" ? extra.google as Json : {};
      return { ...toolCall, extra_content: { ...extra, google: { ...google, thought_signature: signature } } };
    });
    if (!callsChanged) return message;
    changed = true;
    return { ...msg, tool_calls: toolCalls };
  });
  return changed ? { ...body, messages: next } : payload;
}

export interface ThoughtSignatureCapture {
  /** Transport to hand to the model SDK; it observes, but never alters, the response body. */
  fetch: typeof fetch;
  /** Attach every signature seen so far to a request payload before it is sent. */
  attach(payload: unknown): Promise<unknown>;
}

/**
 * Build a capture scoped to one model stream: signatures gathered from tool-call responses
 * are reused by the follow-up requests that carry the tool results.
 */
export function captureThoughtSignatures(base?: typeof fetch): ThoughtSignatureCapture {
  const store = new Map<string, string>();
  const pending = new Set<Promise<void>>();
  const parent = base ?? globalThis.fetch;
  const wrapped: typeof fetch = async (input, init) => {
    const response = await parent(input, init);
    // Only successful chat-completion streams need observing; tee with a body-less or
    // non-200 response would either throw or lock the body away from the SDK.
    if (response.status !== 200 || !response.body) return response;
    try {
      const [forModel, forScan] = response.body.tee();
      const task = scanSignatures(forScan, store).finally(() => { pending.delete(task); });
      pending.add(task);
      return new Response(forModel, { status: response.status, statusText: response.statusText, headers: response.headers });
    } catch {
      return response;
    }
  };
  return {
    fetch: wrapped,
    async attach(payload) {
      if (pending.size) await Promise.allSettled([...pending]);
      return inject(payload, store);
    }
  };
}

/** Whether a configured model uses Gemini's OpenAI-compatible thought-signature contract. */
export function isGeminiModel(provider: string | undefined, model: string): boolean {
  return provider === "gemini" || /gemini/i.test(model);
}
