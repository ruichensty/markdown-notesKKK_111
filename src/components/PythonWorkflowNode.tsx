import { useEffect, useRef, useState } from "react";
import { runPythonStep, type PythonStepConfig, type PythonStepInput } from "@utils/pythonRunner";

export function PythonWorkflowNode({
  config,
  disabled,
  onChange,
  getInput,
  onTestingChange,
  runLogs,
  initialTestReport,
  canDisable = true,
}: {
  config: PythonStepConfig;
  disabled: boolean;
  onChange: (config: PythonStepConfig) => void;
  getInput: () => Omit<PythonStepInput, "report">;
  onTestingChange: (busy: boolean) => void;
  runLogs: string;
  initialTestReport?: string;
  canDisable?: boolean;
}) {
  const controller = useRef<AbortController | null>(null);
  const [testing, setTesting] = useState(false);
  const [sample, setSample] = useState(
    initialTestReport ?? "## 示例审核报告\n\n- 文档包含标题。\n- 规则依据需要人工复核。"
  );
  const [logs, setLogs] = useState("");
  const [output, setOutput] = useState("");
  const [error, setError] = useState("");
  useEffect(
    () => () => {
      controller.current?.abort();
    },
    []
  );
  const test = async () => {
    if (disabled || !config.enabled || controller.current) return;
    const task = new AbortController();
    controller.current = task;
    setTesting(true);
    onTestingChange(true);
    setLogs("");
    setOutput("");
    setError("");
    try {
      const result = await runPythonStep({
        code: config.code,
        input: { ...getInput(), report: sample },
        signal: task.signal,
        onLog: text => setLogs(current => (current + text + "\n").slice(0, 20000)),
      });
      setOutput(result);
    } catch (cause) {
      setError(
        task.signal.aborted
          ? "试运行已停止"
          : cause instanceof Error
            ? cause.message
            : String(cause)
      );
    } finally {
      controller.current = null;
      setTesting(false);
      onTestingChange(false);
    }
  };
  return (
    <>
      <label className="review-toggle">
        <input
          type="checkbox"
          checked={config.enabled}
          disabled={disabled || !canDisable}
          onChange={event => onChange({ ...config, enabled: event.target.checked })}
        />
        启用 Python 代码节点
      </label>
      <label>
        语言
        <select disabled={disabled || !config.enabled} value="python" onChange={() => {}}>
          <option value="python">Python · 浏览器内运行</option>
        </select>
      </label>
      <p>
        无需安装 Python；运行时随项目提供，首次需加载资源。仅支持 Python 标准库，不支持 pip
        安装、交互式 input() 或需要编译的语言。
      </p>
      <p>
        读取 inputs["note"]、inputs["rules"]、inputs["report"]；将非空 Markdown 字符串赋给
        output，print() 写入日志。脚本最多运行 10 秒，不修改原笔记。
      </p>
      <label>
        Python 代码
        <textarea
          className="review-python-code"
          rows={12}
          maxLength={20000}
          spellCheck={false}
          disabled={disabled || !config.enabled}
          value={config.code}
          onChange={event => {
            onChange({ ...config, code: event.target.value });
            setOutput("");
            setError("");
            setLogs("");
          }}
        />
      </label>
      <details>
        <summary>单独试运行（不调用 AI）</summary>
        <p>使用当前所选笔记、已预览规则和下方测试报告；不会将试运行结果写入审核历史。</p>
        <label>
          测试报告
          <textarea
            rows={4}
            maxLength={1000000}
            value={sample}
            disabled={disabled || !config.enabled}
            onChange={event => {
              setSample(event.target.value);
              setOutput("");
              setError("");
              setLogs("");
            }}
          />
        </label>
        <div className="review-workflow-actions">
          {testing ? (
            <button type="button" onClick={() => controller.current?.abort()}>
              停止试运行
            </button>
          ) : (
            <button
              type="button"
              disabled={disabled || !config.enabled || !config.code.trim()}
              onClick={() => void test()}
            >
              试运行代码
            </button>
          )}
        </div>
        {testing && <p role="status">正在加载或执行 Python…</p>}
        {error && <p role="alert">{error}</p>}
        {logs && (
          <pre className="review-python-log" aria-label="Python 试运行日志">
            {logs}
          </pre>
        )}
        {output && (
          <>
            <p>试运行输出（不会自动替换正式报告）</p>
            <pre className="review-python-log" aria-label="Python 试运行输出">
              {output}
            </pre>
          </>
        )}
      </details>
      {runLogs && (
        <details open>
          <summary>工作流 Python 日志</summary>
          <pre className="review-python-log">{runLogs}</pre>
        </details>
      )}
    </>
  );
}
