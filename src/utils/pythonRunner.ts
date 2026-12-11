export interface PythonStepConfig {
  enabled: boolean;
  code: string;
}

export interface PythonStepInput {
  note: { title: string; content: string };
  rules: string;
  report: string;
}

export const DEFAULT_PYTHON_CODE = `import re

report = inputs["report"]
headings = re.findall(r"^#{1,6}\\s+.+$", report, re.MULTILINE)
print(f"识别到 {len(headings)} 个报告标题")
output = report + f"\\n\\n---\\nPython 处理：报告包含 {len(headings)} 个标题。"
`;

export function validPythonStep(value: unknown): value is PythonStepConfig {
  if (!value || typeof value !== "object") return false;
  const config = value as PythonStepConfig;
  return (
    typeof config.enabled === "boolean" &&
    typeof config.code === "string" &&
    config.code.length <= 20000 &&
    (!config.enabled || !!config.code.trim())
  );
}

const workerSource = String.raw`
let started = false;
self.onmessage = async ({data}) => {
  if (started) return;
  started = true;
  let logged = 0;
  let messages = 0;
  const log = text => {
    if (logged >= 20000 || messages >= 200) return;
    const chunk = String(text).slice(0, 20000 - logged);
    logged += chunk.length; messages++;
    self.postMessage({type: "log", text: chunk});
  };
  try {
    importScripts(data.runtimeBase + "pyodide.js");
    const python = await loadPyodide({
      indexURL: data.runtimeBase,
      stdout: log,
      stderr: text => log("[stderr] " + text),
      stdin: () => { throw new Error("不支持交互式 input()，请使用 inputs 变量"); },
    });
    self.postMessage({type: "runtime-ready"});
    python.globals.set("_workflow_input_json", JSON.stringify(data.input));
    await python.runPythonAsync("import json\ninputs = json.loads(_workflow_input_json)\ndel _workflow_input_json\noutput = None");
    await python.runPythonAsync(data.code);
    const output = python.globals.get("output");
    if (typeof output !== "string" || !output.trim()) throw new Error("请将非空 Markdown 字符串赋给 output");
    if (output.length > 1000000) throw new Error("Python 输出超过 1000000 字符");
    self.postMessage({type: "result", text: output});
  } catch (error) {
    self.postMessage({type: "error", text: String(error).slice(0, 10000)});
  }
};
`;

export function pythonSandboxHtml(id: string): string {
  const runtimeBase = new URL(`${import.meta.env.BASE_URL}python-runtime/`, location.href).href;
  const bootstrap = `const id = ${JSON.stringify(id)};
let worker;
addEventListener("message", event => {
  if (event.source !== parent || event.data?.id !== id) return;
  if (event.data.type === "stop") { worker?.terminate(); parent.postMessage({id, type:"stopped"}, "*"); return; }
  if (worker || event.data.type !== "run") return;
  const url = URL.createObjectURL(new Blob([${JSON.stringify(workerSource)}], {type:"text/javascript"}));
  worker = new Worker(url);
  URL.revokeObjectURL(url);
  worker.onmessage = event => parent.postMessage({...event.data, id}, "*");
  worker.onerror = () => parent.postMessage({id, type:"error", text:"Python 运行时加载或后台线程执行失败，请检查网络及浏览器支持"}, "*");
  worker.postMessage({code:event.data.code, input:event.data.input, runtimeBase: ${JSON.stringify(runtimeBase)}});
});
parent.postMessage({id,type:"boot"}, "*");`;
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval' blob: ${runtimeBase}; connect-src ${runtimeBase}; worker-src blob:;"><script>${bootstrap.replace(/</g, "\\u003c")}</script>`;
}

export function runPythonStep(options: {
  code: string;
  input: PythonStepInput;
  signal: AbortSignal;
  onLog?: (text: string) => void;
}): Promise<string> {
  if (!validPythonStep({ enabled: true, code: options.code }))
    return Promise.reject(new Error("Python 代码不能为空且不超过 20000 字符"));
  if (options.signal.aborted)
    return Promise.reject(new DOMException("Python 执行已停止", "AbortError"));
  if (JSON.stringify(options.input).length > 1500000)
    return Promise.reject(new Error("Python 输入过大，请拆分报告"));
  return new Promise((resolve, reject) => {
    const frame = document.createElement("iframe");
    const id = crypto.randomUUID();
    frame.setAttribute("sandbox", "allow-scripts");
    frame.setAttribute("aria-hidden", "true");
    frame.hidden = true;
    frame.srcdoc = pythonSandboxHtml(id);
    let settled = false;
    let ready = false;
    let booted = false;
    let logCount = 0;
    let logSize = 0;
    let executionTimer: ReturnType<typeof setTimeout> | undefined;
    const finish = (error?: Error, output?: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(loadTimer);
      clearTimeout(executionTimer);
      window.removeEventListener("message", receive);
      options.signal.removeEventListener("abort", abort);
      let released = false;
      const release = () => {
        if (released) return;
        released = true;
        clearTimeout(stopTimer);
        window.removeEventListener("message", stopped);
        frame.remove();
        if (error) reject(error);
        else resolve(output!);
      };
      const stopped = (event: MessageEvent) => {
        if (
          event.source === frame.contentWindow &&
          event.data?.id === id &&
          event.data.type === "stopped"
        )
          release();
      };
      window.addEventListener("message", stopped);
      const stopTimer = setTimeout(release, 1000);
      frame.contentWindow?.postMessage({ id, type: "stop" }, "*");
    };
    const abort = () => finish(new DOMException("Python 执行已停止", "AbortError"));
    const receive = (event: MessageEvent) => {
      if (event.source !== frame.contentWindow || event.data?.id !== id || settled) return;
      const data = event.data;
      if (data.type === "boot" && !booted) {
        booted = true;
        frame.contentWindow?.postMessage(
          { id, type: "run", code: options.code, input: options.input },
          "*"
        );
      } else if (data.type === "runtime-ready" && !ready) {
        ready = true;
        executionTimer = setTimeout(
          () => finish(new Error("Python 执行超过 10 秒，已停止；请检查循环或缩小输入")),
          10000
        );
      } else if (
        data.type === "log" &&
        typeof data.text === "string" &&
        logCount++ < 200 &&
        logSize < 20000
      ) {
        const text = data.text.slice(0, 20000 - logSize);
        logSize += text.length;
        try {
          options.onLog?.(text);
        } catch (error) {
          finish(error instanceof Error ? error : new Error(String(error)));
        }
      } else if (data.type === "result" && ready && typeof data.text === "string") {
        if (!data.text.trim() || data.text.length > 1000000)
          finish(new Error("Python 输出必须是非空且不超过 1000000 字符的 Markdown 文本"));
        else finish(undefined, data.text);
      } else if (data.type === "error") {
        finish(
          new Error(typeof data.text === "string" ? data.text.slice(0, 10000) : "Python 执行失败")
        );
      }
    };
    const loadTimer = setTimeout(
      () =>
        finish(new Error("Python 运行时加载超时，请检查项目的 python-runtime 资源及网络后重试")),
      90000
    );
    window.addEventListener("message", receive);
    options.signal.addEventListener("abort", abort, { once: true });
    document.body.append(frame);
  });
}
