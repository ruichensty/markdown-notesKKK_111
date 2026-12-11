export class AiClientError extends Error {
  kind:
    | "noKey"
    | "auth"
    | "cors"
    | "network"
    | "rateLimit"
    | "server"
    | "abort"
    | "timeout"
    | "protocol"
    | "incomplete"
    | "unknown";
  constructor(kind: AiClientError["kind"], message: string) {
    super(message);
    this.kind = kind;
  }
}
export function classifyError(error: unknown): AiClientError {
  if (error instanceof AiClientError) return error;
  if ((error instanceof Error || error instanceof DOMException) && error.name === "TimeoutError")
    return new AiClientError("timeout", "AI 请求超时，请重试或缩小任务范围");
  if ((error instanceof Error || error instanceof DOMException) && error.name === "AbortError")
    return new AiClientError("abort", "已停止生成");
  if (error instanceof TypeError)
    return new AiClientError(
      "cors",
      "网络请求失败：可能是跨域（CORS）限制或断网。若服务商不支持浏览器直连，请改用支持 CORS 的服务商或自定义中转地址。"
    );
  return new AiClientError("unknown", error instanceof Error ? error.message : String(error));
}
