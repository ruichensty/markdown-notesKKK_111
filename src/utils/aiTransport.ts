import { AiClientError, classifyError } from "./aiErrors";
export interface AiTimeouts {
  totalMs?: number;
  responseMs?: number;
  idleMs?: number;
}

export async function fetchAiWithTimeout(
  url: string,
  init: RequestInit & { signal: AbortSignal },
  limits: AiTimeouts = {}
): Promise<Response> {
  const { signal: parent } = init;
  if (parent.aborted)
    throw parent.reason?.name === "TimeoutError"
      ? classifyError(parent.reason)
      : new AiClientError("abort", "已停止生成");
  const controller = new AbortController();
  let abortedError: AiClientError | null = null;
  let rejectAbort!: (reason: AiClientError) => void;
  const interrupted = new Promise<never>((_, reject) => {
    rejectAbort = reject;
  });
  void interrupted.catch(() => undefined);
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  const duration = (value: number | undefined, fallback: number) =>
    typeof value === "number" && Number.isFinite(value) && value > 0 ? value : fallback;
  const abort = (error: AiClientError) => {
    if (abortedError) return;
    abortedError = error;
    rejectAbort(error);
    controller.abort(error);
  };
  const manualAbort = () =>
    abort(
      parent.reason?.name === "TimeoutError"
        ? classifyError(parent.reason)
        : new AiClientError("abort", "已停止生成")
    );
  parent.addEventListener("abort", manualAbort, { once: true });
  const totalTimer = setTimeout(
    () => abort(new AiClientError("timeout", "AI 请求总时长超时，已结束等待；已有文字会保留")),
    duration(limits.totalMs, 240000)
  );
  const responseTimer = setTimeout(
    () => abort(new AiClientError("timeout", "AI 服务长时间未响应，请检查网络或稍后重试")),
    duration(limits.responseMs, 60000)
  );
  const cleanup = () => {
    clearTimeout(totalTimer);
    clearTimeout(responseTimer);
    clearTimeout(idleTimer);
    parent.removeEventListener("abort", manualAbort);
  };
  const resetIdle = () => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(
      () =>
        abort(
          new AiClientError("timeout", "AI 响应连续长时间没有新数据，连接可能中断；已有文字会保留")
        ),
      duration(limits.idleMs, 60000)
    );
  };
  try {
    const response = await Promise.race([
      fetch(url, { ...init, signal: controller.signal }),
      interrupted,
    ]);
    clearTimeout(responseTimer);
    if (abortedError) throw abortedError;
    if (!response.body) {
      cleanup();
      return response;
    }
    const reader = response.body.getReader();
    let active = true;
    resetIdle();
    const body = new ReadableStream<Uint8Array>({
      async pull(output) {
        try {
          const chunk = await Promise.race([reader.read(), interrupted]);
          if (!active) return;
          if (chunk.done) {
            active = false;
            cleanup();
            reader.releaseLock();
            output.close();
          } else {
            resetIdle();
            output.enqueue(chunk.value);
          }
        } catch (error) {
          if (!active) return;
          active = false;
          cleanup();
          void reader.cancel().catch(() => undefined);
          output.error(
            abortedError ??
              (error instanceof TypeError
                ? new AiClientError("network", "AI 响应连接中断，已有文字已保留，请重试")
                : classifyError(error))
          );
        }
      },
      cancel() {
        active = false;
        cleanup();
        controller.abort();
        void reader.cancel().catch(() => undefined);
      },
    });
    return new Response(body, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    });
  } catch (error) {
    cleanup();
    throw abortedError ?? classifyError(error);
  }
}
