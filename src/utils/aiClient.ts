import type { AiChatMessage, AiNoteContext, AiProviderId } from "@types";

export interface AiProviderPreset {
  id: AiProviderId;
  label: string;
  baseUrl: string;
  model: string;
  keyUrl: string;
}

export const AI_PROVIDER_PRESETS: AiProviderPreset[] = [
  {
    id: "zhipu",
    label: "智谱 GLM",
    baseUrl: "https://open.bigmodel.cn/api/paas/v4",
    model: "glm-4-flash",
    keyUrl: "https://open.bigmodel.cn/usercenter/apikeys",
  },
  {
    id: "deepseek",
    label: "DeepSeek",
    baseUrl: "https://api.deepseek.com/v1",
    model: "deepseek-chat",
    keyUrl: "https://platform.deepseek.com/api_keys",
  },
  {
    id: "moonshot",
    label: "Moonshot 月之暗面",
    baseUrl: "https://api.moonshot.cn/v1",
    model: "moonshot-v1-8k",
    keyUrl: "https://platform.moonshot.cn/console/api-keys",
  },
  {
    id: "openai",
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-4o-mini",
    keyUrl: "https://platform.openai.com/api-keys",
  },
  {
    id: "custom",
    label: "自定义（OpenAI 兼容）",
    baseUrl: "",
    model: "",
    keyUrl: "",
  },
];

export function getPreset(id: AiProviderId): AiProviderPreset {
  return AI_PROVIDER_PRESETS.find(p => p.id === id) ?? AI_PROVIDER_PRESETS[0];
}

export class AiClientError extends Error {
  kind: "noKey" | "auth" | "cors" | "network" | "rateLimit" | "server" | "abort" | "unknown";

  constructor(kind: AiClientError["kind"], message: string) {
    super(message);
    this.kind = kind;
  }
}

export interface StreamAiOptions {
  baseUrl: string;
  apiKey: string;
  model: string;
  messages: {
    role: string;
    content: string | ({ type: "text"; text: string } | { type: "file"; file_id: string })[];
  }[];
  signal: AbortSignal;
  onDelta: (text: string) => void;
  onFinishReason?: (reason: string) => void;
}

export function buildAiCompletionUrl(baseUrl: string, useProxy = import.meta.env.DEV): string {
  return buildAiApiUrl(baseUrl, "chat/completions", useProxy);
}

export function buildAiApiUrl(
  baseUrl: string,
  endpoint: "chat/completions" | "models" | "files" | "files/parser/sync" | `files/${string}`,
  useProxy = import.meta.env.DEV
): string {
  const normalized = baseUrl.trim().replace(/\/+$/, "");
  const provider = AI_PROVIDER_PRESETS.find(preset => preset.baseUrl === normalized);
  if (useProxy && provider?.baseUrl) {
    return `/api/ai/${provider.id}/${endpoint}`;
  }
  if (provider?.id === "deepseek" && endpoint.startsWith("files")) {
    return `https://api.deepseek.com/${endpoint}`;
  }
  return `${normalized}/${endpoint}`;
}

export async function fetchAiModels(options: {
  baseUrl: string;
  apiKey: string;
  signal: AbortSignal;
}): Promise<string[]> {
  const { baseUrl, apiKey, signal } = options;
  if (!baseUrl.trim() || !apiKey.trim())
    throw new AiClientError("noKey", "请先填写 API 地址和 API Key");
  try {
    const response = await fetch(buildAiApiUrl(baseUrl, "models"), {
      method: "GET",
      headers: { Authorization: `Bearer ${apiKey.trim()}` },
      signal,
    });
    if (response.status === 404 || response.status === 405 || response.status === 501) {
      throw new AiClientError(
        "server",
        "此地址暂不支持获取模型列表，可继续使用已配置模型，或检查 API 地址"
      );
    }
    await ensureAiResponseOk(response);
    const result: unknown = await response.json();
    if (
      !result ||
      typeof result !== "object" ||
      !("data" in result) ||
      !Array.isArray(result.data)
    ) {
      throw new AiClientError("server", "服务商返回的模型列表格式不兼容，原模型配置已保留");
    }
    const ids = result.data.flatMap((item: unknown) => {
      if (!item || typeof item !== "object" || !("id" in item)) return [];
      return typeof item.id === "string" && item.id.trim() ? [item.id.trim()] : [];
    });
    const models = [...new Set(ids)].sort((a, b) => a.localeCompare(b));
    if (!models.length)
      throw new AiClientError("server", "此 Key 未返回可用模型，原模型配置已保留");
    return models;
  } catch (error) {
    throw classifyError(error);
  }
}

export function classifyError(error: unknown): AiClientError {
  if (error instanceof AiClientError) return error;
  if (error instanceof DOMException && error.name === "AbortError") {
    return new AiClientError("abort", "已停止生成");
  }
  if (error instanceof TypeError) {
    return new AiClientError(
      "cors",
      "网络请求失败：可能是跨域（CORS）限制或断网。若服务商不支持浏览器直连，请改用支持 CORS 的服务商或自定义中转地址。"
    );
  }
  return new AiClientError("unknown", error instanceof Error ? error.message : String(error));
}

export async function requestAiResponse(
  options: Omit<StreamAiOptions, "onDelta">,
  extra: Record<string, unknown>
): Promise<Response> {
  const { baseUrl, apiKey, model, messages, signal } = options;

  if (!apiKey.trim()) {
    throw new AiClientError("noKey", "尚未配置 API Key，请在设置中填写");
  }
  if (!baseUrl.trim()) {
    throw new AiClientError("noKey", "尚未配置 API 地址（baseURL）");
  }

  let response: Response;
  try {
    response = await fetch(buildAiCompletionUrl(baseUrl), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages,
        ...extra,
      }),
      signal,
    });
  } catch (error) {
    throw classifyError(error);
  }

  await ensureAiResponseOk(response);
  return response;
}

export async function ensureAiResponseOk(response: Response): Promise<void> {
  if (!response.ok) {
    let detail = `HTTP ${response.status}`;
    try {
      const body = (await response.json()) as { error?: { message?: string } };
      if (body.error?.message) detail = body.error.message;
    } catch {
      /* ignore body parse failure */
    }
    if (response.status === 401 || response.status === 403) {
      throw new AiClientError("auth", `API Key 无效或无权限：${detail}`);
    }
    if (response.status === 429) {
      throw new AiClientError("rateLimit", `请求过于频繁或余额不足：${detail}`);
    }
    if (response.status >= 500) {
      throw new AiClientError("server", `服务端错误：${detail}`);
    }
    throw new AiClientError("unknown", detail);
  }
}

export async function streamAiCompletion(options: StreamAiOptions): Promise<string> {
  const { onDelta } = options;
  const response = await requestAiResponse(options, { stream: true });
  const body = response.body;
  if (!body) {
    throw new AiClientError("unknown", "响应没有内容流");
  }

  const reader = body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";
  let full = "";

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const payload = trimmed.slice(5).trim();
        if (!payload || payload === "[DONE]") continue;

        try {
          const json = JSON.parse(payload) as {
            choices?: { delta?: { content?: string }; finish_reason?: string }[];
          };
          const delta = json.choices?.[0]?.delta?.content;
          const finishReason = json.choices?.[0]?.finish_reason;
          if (finishReason) options.onFinishReason?.(finishReason);
          if (delta) {
            full += delta;
            onDelta(delta);
          }
        } catch {
          /* skip malformed frame */
        }
      }
    }
  } catch (error) {
    throw classifyError(error);
  }

  return full;
}

export function buildContextMessages(
  history: AiChatMessage[],
  noteContext: AiNoteContext | null,
  maxHistory = 20,
  maxNoteChars = 8000
): { role: string; content: string }[] {
  const result: { role: string; content: string }[] = [];

  if (noteContext) {
    const truncated =
      noteContext.content.length > maxNoteChars
        ? `${noteContext.content.slice(0, maxNoteChars)}\n…（内容过长已截断）`
        : noteContext.content;
    result.push({
      role: "system",
      content: `用户正在使用 Markdown 笔记应用，当前笔记标题为「${noteContext.title || "Untitled"}」。本次明确授权引用的范围是${noteContext.label}，内容如下（markdown 源码）：\n\n${truncated}\n\n请只基于用户授权的范围回答、总结、润色或续写。涉及代码时给出 markdown 代码块。`,
    });
  }

  const recent = history.filter(m => m.role !== "system").slice(-maxHistory);
  for (const m of recent) {
    result.push({ role: m.role, content: m.content });
  }

  return result;
}
