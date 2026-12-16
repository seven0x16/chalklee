import { describe, expect, it } from "vitest";
import { AI_PROVIDER_PRESETS, aiProviderGroup, aiProviderPreset, aiProviderRegion, balanceFallback, defaultAiServiceName, presetBaseUrl, presetModels, textWithName, type AiServiceView } from "./aiProviders";

describe("going on with another model when the balance runs out", () => {
  const service = (id: string, provider: AiServiceView["provider"], models: string[], hasApiKey = true): AiServiceView =>
    ({ id, provider, name: id, baseUrl: "", api: "openai-completions", models, proxy: "direct", hasApiKey });
  const services = [service("DeepSeek", "deepseek", ["flash"]), service("没有 Key", "openai", ["gpt"], false), service("OpenCode", "opencode", ["default"]), service("千问", "qianwen", ["plus", "max"])];
  it("takes the model chosen for the other purpose first, then the first ready service, never the same one or one already out", () => {
    const view = { services, current: { serviceId: "千问", model: "max" }, conversion: { serviceId: "DeepSeek", model: "flash" } };
    expect(balanceFallback(view, "conversion")).toEqual({ serviceId: "千问", model: "max", name: "千问" });
    expect(balanceFallback(view, "conversion", ["千问"])).toBeUndefined();
    // A command-line tool that takes no pictures can talk but not convert originals; one that takes them converts too.
    expect(balanceFallback(view, "assistant")).toEqual({ serviceId: "DeepSeek", model: "flash", name: "DeepSeek" });
    expect(balanceFallback(view, "assistant", ["DeepSeek"])).toEqual({ serviceId: "OpenCode", model: "default", name: "OpenCode" });
    expect(balanceFallback({ ...view, services: [...services, service("Claude Code", "claude-code", ["default"])] }, "conversion", ["千问"])).toEqual({ serviceId: "Claude Code", model: "default", name: "Claude Code" });
    expect(balanceFallback({ ...view, current: view.conversion }, "conversion")).toEqual({ serviceId: "千问", model: "plus", name: "千问" });
  });
  it("sets a name off with spaces only where it meets Chinese with Latin letters", () => {
    expect(textWithName("改用", "千问", "继续")).toBe("改用千问继续");
    expect(textWithName("改用", "DeepSeek", "继续")).toBe("改用 DeepSeek 继续");
    expect(textWithName("改用", "百炼 qwen", "重试")).toBe("改用百炼 qwen 重试");
    expect(textWithName("", "DeepSeek", "余额不足")).toBe("DeepSeek 余额不足");
  });
});

describe("AI provider catalog", () => {
  it("only offers a wire-format choice where the provider accepts more than one", () => {
    expect(aiProviderPreset("anthropic").apis).toEqual(["anthropic-messages"]);
    expect(aiProviderPreset("gemini").apis).toEqual(["openai-completions"]);
    expect(aiProviderPreset("openai-compatible").apis).toEqual(["openai-completions", "openai-responses"]);
    expect(aiProviderPreset("openai").apis[0]).toBe("openai-responses");
    expect(AI_PROVIDER_PRESETS.filter(preset => preset.apis.length > 1).map(preset => preset.id)).toEqual(["openai", "tokenhub", "openai-compatible", "custom"]);
    for (const preset of AI_PROVIDER_PRESETS) expect(preset.baseUrl).toBe(preset.regions?.[0]?.baseUrl ?? preset.baseUrl);
  });

  it("names a configuration by its model, with the provider in front where it is not the model's maker", () => {
    expect(defaultAiServiceName("anthropic", "claude-sonnet-5-5")).toBe("claude-sonnet-5-5");
    expect(defaultAiServiceName("bailian", "qwen3.8-flash")).toBe("qwen3.8-flash");
    expect(defaultAiServiceName("openrouter", "google/gemini-3.8-flash")).toBe("OpenRouter google/gemini-3.8-flash");
    expect(defaultAiServiceName("bailian-token-plan", "deepseek-v4.1-flash")).toBe("阿里云百炼 deepseek-v4.1-flash");
    expect(defaultAiServiceName("ollama", "")).toBe("Ollama");
    expect(defaultAiServiceName("custom", "m".repeat(80)).length).toBeLessThanOrEqual(56);
  });

  it("keeps Qianwen AI Platform billing plans separate from Bailian with visual model suggestions", () => {
    const pay = aiProviderPreset("qianwen");
    const token = aiProviderPreset("qianwen-token-plan");
    expect(pay.baseUrl).toBe("https://maas.qianwenaiapi.com/compatible-mode/v1");
    expect(token.baseUrl).toBe("https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1");
    expect(aiProviderGroup(token.id)).toBe(pay.id);
    for (const preset of [pay, token]) {
      expect(preset.keyRequired).toBe(true);
      expect(preset.keyUrl).toBe("https://platform.qianwenai.com/home/api-keys");
      expect(preset.models).toContain("qwen4-max");
      expect(preset.apis).toEqual(["openai-completions"]);
      expect(preset.regions).toBeUndefined();
    }
    expect(defaultAiServiceName(pay.id, "qwen3.8-flash")).toBe("qwen3.8-flash");
    expect(defaultAiServiceName(token.id, "qwen3.8-flash")).toBe("千问AI平台 qwen3.8-flash");
  });

  it("offers TokenHub with separate regional endpoints and image-capable recommendations", () => {
    const tokenhub = aiProviderPreset("tokenhub");
    expect(tokenhub.apis).toEqual(["openai-completions", "openai-responses"]);
    expect(tokenhub.model).toBe("hy4-flash");
    expect(tokenhub.models).toEqual(["hy4-flash", "hy4", "deepseek/deepseek-flash"]);
    expect(defaultAiServiceName("tokenhub", "hy4-flash")).toBe("hy4-flash");
    expect(presetBaseUrl(tokenhub, "cn")).toBe("https://tokenhub.tencentmaas.com/v1");
    expect(presetBaseUrl(tokenhub, "global")).toBe("https://tokenhub-intl.tencentmaas.com/v1");
    expect(tokenhub.regions?.map(region => region.keyUrl)).toEqual(["https://console.cloud.tencent.com/tokenhub/apikey", "https://console.cloud.tencent.com/tokenhub/apikey"]);
  });

  it("uses the model catalog for each configured service region", () => {
    const ark = aiProviderPreset("volcengine");
    const cn = presetModels(ark, presetBaseUrl(ark, "cn"));
    const global = presetModels(ark, `${presetBaseUrl(ark, "global")}/`);
    expect(cn.model).toBe("deepseek-v4-1-flash-261017");
    expect(global).toEqual(cn);
    expect(presetModels(ark, "https://custom.example.com/v3")).toEqual(cn);
    for (const preset of AI_PROVIDER_PRESETS) {
      for (const baseUrl of [preset.baseUrl, ...(preset.regions?.map(region => region.baseUrl) ?? [])]) {
        const catalog = presetModels(preset, baseUrl);
        if (catalog.model) expect(catalog.models).toContain(catalog.model);
        expect(new Set(catalog.models).size).toBe(catalog.models.length);
      }
    }
  });

  it("recognises Qoder CN CLI alongside Qoder CLI", () => {
    expect(aiProviderPreset("qoder").cli?.programs).toEqual(["qodercli", "qoderclicn", "qodercn", "qoder"]);
  });

  it("defaults to China Mainland and recognizes either site", () => {
    for (const preset of AI_PROVIDER_PRESETS) {
      expect(presetBaseUrl(preset)).toBe(preset.regions?.find(region => region.id === "cn")?.baseUrl ?? preset.baseUrl);
    }
    const kimi = aiProviderPreset("moonshot");
    expect(presetBaseUrl(kimi, "global")).toBe("https://api.moonshot.ai/v1");
    expect(aiProviderRegion(kimi, "https://api.moonshot.cn/v1/")?.id).toBe("cn");
    expect(presetBaseUrl(aiProviderPreset("deepseek"), "global")).toBe("https://api.deepseek.com/v1");
  });
});
