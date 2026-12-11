import { AiClientError } from "./aiErrors";

export async function readAiStream(
  response: Response,
  onDelta: (text: string) => void,
  onFinishReason?: (reason: string) => void
): Promise<string> {
  let full = "";
  let finish = "";
  let terminal = false;
  const append = (value: unknown) => {
    if (typeof value === "string" && value) {
      full += value;
      onDelta(value);
    }
  };
  const consume = (payload: string) => {
    if (terminal || !payload.trim()) return;
    if (payload.trim() === "[DONE]") {
      terminal = true;
      return;
    }
    let value: unknown;
    try {
      value = JSON.parse(payload);
    } catch {
      throw new AiClientError("protocol", "AI 流式数据格式异常或不完整，已有文字已保留");
    }
    if (!value || typeof value !== "object")
      throw new AiClientError("protocol", "AI 返回了无法识别的数据");
    const data = value as {
      error?: { message?: string } | string;
      choices?: {
        delta?: { content?: unknown };
        message?: { content?: unknown };
        finish_reason?: string;
      }[];
    };
    if (data.error)
      throw new AiClientError(
        "server",
        typeof data.error === "string"
          ? data.error
          : data.error.message || "AI 服务在生成期间返回错误"
      );
    const choice = data.choices?.[0];
    if (!choice) return;
    append(choice.delta?.content ?? choice.message?.content);
    if (choice.finish_reason) {
      finish = choice.finish_reason;
      onFinishReason?.(finish);
      terminal = true;
    }
  };
  const validate = () => {
    if (finish && finish !== "stop")
      throw new AiClientError(
        "incomplete",
        finish === "length"
          ? "回复达到模型长度限制而被截断，已有文字已保留；请缩小范围后重试"
          : `回复未正常完成（${finish}），已有文字已保留`
      );
    if (!terminal)
      throw new AiClientError("incomplete", "连接提前结束，未收到完成标记；已有文字已保留，请重试");
    if (!full.trim())
      throw new AiClientError("incomplete", "模型没有返回可显示的回复，请检查模型是否适合当前任务");
  };
  if (response.headers.get("content-type")?.includes("application/json")) {
    consume(await response.text());
    validate();
    return full;
  }
  if (!response.body) throw new AiClientError("protocol", "响应没有内容流");
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let buffer = "";
  let dataLines: string[] = [];
  let eventType = "";
  const flush = () => {
    const payload = dataLines.join("\n");
    dataLines = [];
    if (eventType === "error")
      throw new AiClientError("server", "AI 流返回错误事件，已有文字已保留");
    consume(payload);
    eventType = "";
  };
  const line = (text: string) => {
    if (!text) {
      flush();
      return;
    }
    if (text.startsWith(":")) return;
    if (text.startsWith("event:")) {
      eventType = text.slice(6).trim();
      return;
    }
    if (!text.startsWith("data:")) return;
    const payload = text.slice(5).replace(/^ /, "");
    if (dataLines.length) {
      const previous = dataLines.join("\n");
      let complete = previous.trim() === "[DONE]";
      if (!complete) {
        try {
          JSON.parse(previous);
          complete = true;
        } catch {
          complete = false;
        }
      }
      if (complete) flush();
    }
    if (!terminal) dataLines.push(payload);
    if (dataLines.reduce((size, part) => size + part.length, 0) > 1048576)
      throw new AiClientError("protocol", "AI 返回的数据帧过大，已停止读取");
  };
  const drain = (final: boolean) => {
    while (!terminal) {
      const index = buffer.search(/[\r\n]/);
      if (index < 0 || (!final && buffer[index] === "\r" && index === buffer.length - 1)) break;
      const current = buffer.slice(0, index);
      const count = buffer[index] === "\r" && buffer[index + 1] === "\n" ? 2 : 1;
      buffer = buffer.slice(index + count);
      line(current);
    }
    if (buffer.length > 1048576)
      throw new AiClientError("protocol", "AI 返回的数据帧过大，已停止读取");
  };
  try {
    while (!terminal) {
      const chunk = await reader.read();
      let decoded: string;
      try {
        decoded = decoder.decode(chunk.value, { stream: !chunk.done });
      } catch {
        throw new AiClientError("protocol", "AI 响应包含无效 UTF-8 字节，已有文字已保留");
      }
      buffer += decoded;
      drain(chunk.done);
      if (chunk.done) {
        if (buffer && !terminal) line(buffer);
        if (!terminal) flush();
        break;
      }
    }
    validate();
    return full;
  } finally {
    void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}
