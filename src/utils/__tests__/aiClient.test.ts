import { describe, expect, it, vi, afterEach } from "vitest";
import { AI_PROVIDER_PRESETS, buildAiCompletionUrl, buildAiApiUrl, fetchAiModels, streamAiCompletion } from "../aiClient";

afterEach(() => vi.unstubAllGlobals());

describe("AI request routing", () => {
  it.each(AI_PROVIDER_PRESETS.filter(provider => provider.baseUrl))(
    "routes $id model lists through the same development proxy",
    provider => {
      expect(buildAiApiUrl(provider.baseUrl, "models", true)).toBe(`/api/ai/${provider.id}/models`);
      expect(buildAiApiUrl(provider.baseUrl, "models", false)).toBe(`${provider.baseUrl}/models`);
    }
  );

  it("fetches models with authorization and normalizes duplicate and invalid entries", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: [
      { id: "model-b" }, { id: "model-a" }, { id: "model-b" }, { id: " " }, { id: 42 }, null,
    ] })));
    vi.stubGlobal("fetch", fetchMock);
    const signal = new AbortController().signal;
    await expect(fetchAiModels({ baseUrl: AI_PROVIDER_PRESETS[0].baseUrl, apiKey: " test-key ", signal })).resolves.toEqual(["model-a", "model-b"]);
    expect(fetchMock).toHaveBeenCalledWith("/api/ai/zhipu/models", { method: "GET", headers: { Authorization: "Bearer test-key" }, signal: expect.any(AbortSignal) });
  });

  it.each([401, 403, 429, 500])("classifies model list failures with status %i", async status => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: { message: "API error" } }), { status })));
    const kinds: Record<number, string> = { 401: "auth", 403: "auth", 429: "rateLimit", 500: "server" };
    await expect(fetchAiModels({ baseUrl: "https://gateway.example/v1", apiKey: "test", signal: new AbortController().signal })).rejects.toMatchObject({ kind: kinds[status] });
  });

  it.each([404, 405, 501])("explains unsupported model list endpoints: %i", async status => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("", { status })));
    await expect(fetchAiModels({ baseUrl: "https://gateway.example/v1", apiKey: "test", signal: new AbortController().signal })).rejects.toThrow("不支持获取模型列表");
  });

  it.each([{ data: [] }, { models: ["a"] }, { data: [{ id: null }] }])("rejects empty or incompatible model lists: %j", async body => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify(body))));
    await expect(fetchAiModels({ baseUrl: "https://gateway.example/v1", apiKey: "test", signal: new AbortController().signal })).rejects.toThrow("原模型配置已保留");
  });

  it("does not send requests without a key", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(fetchAiModels({ baseUrl: AI_PROVIDER_PRESETS[0].baseUrl, apiKey: " ", signal: new AbortController().signal })).rejects.toMatchObject({ kind: "noKey" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("preserves cancellation", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new DOMException("cancelled", "AbortError")));
    await expect(fetchAiModels({ baseUrl: AI_PROVIDER_PRESETS[0].baseUrl, apiKey: "test", signal: new AbortController().signal })).rejects.toMatchObject({ kind: "abort" });
  });

  it.each(AI_PROVIDER_PRESETS.filter(provider => provider.baseUrl))(
    "proxies $id through the development server",
    provider => {
      expect(buildAiCompletionUrl(` ${provider.baseUrl}/ `, true)).toBe(
        `/api/ai/${provider.id}/chat/completions`
      );
      expect(buildAiCompletionUrl(provider.baseUrl, false)).toBe(
        `${provider.baseUrl}/chat/completions`
      );
    }
  );

  it("keeps custom gateways and lookalike hosts out of the built-in proxy", () => {
    for (const base of ["https://gateway.example/v1", "https://api.openai.com.evil.example/v1"]) {
      expect(buildAiCompletionUrl(base, true)).toBe(`${base}/chat/completions`);
    }
  });

  it("preserves authorization, cancellation and streamed deltas through the proxy", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response('data: {"choices":[{"delta":{"content":"解析结果"}}]}\n\ndata: [DONE]\n\n')
    );
    vi.stubGlobal("fetch", fetchMock);
    const signal = new AbortController().signal;
    const onDelta = vi.fn();
    const messages = [{ role: "user", content: "总结笔记" }];
    await expect(
      streamAiCompletion({
        baseUrl: AI_PROVIDER_PRESETS[0].baseUrl,
        apiKey: "test-key",
        model: "test-model",
        messages,
        signal,
        onDelta,
      })
    ).resolves.toBe("解析结果");
    expect(fetchMock).toHaveBeenCalledWith("/api/ai/zhipu/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer test-key" },
      body: JSON.stringify({ model: "test-model", messages, stream: true }),
      signal: expect.any(AbortSignal),
    });
    expect(onDelta).toHaveBeenCalledWith("解析结果");
  });
});
