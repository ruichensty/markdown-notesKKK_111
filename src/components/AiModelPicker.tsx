import { memo, useLayoutEffect, useMemo, useRef, useState } from "react";
import { classifyError, fetchAiModels } from "@utils/aiClient";

interface AiModelPickerProps {
  baseUrl: string;
  apiKey: string;
  model: string;
  onChange: (model: string) => void;
}

export const AiModelPicker = memo(function AiModelPicker({
  baseUrl,
  apiKey,
  model,
  onChange,
}: AiModelPickerProps) {
  const scope = useMemo(() => ({ baseUrl, apiKey }), [baseUrl, apiKey]);
  const controllerRef = useRef<AbortController | null>(null);
  const [result, setResult] = useState<{
    scope: object;
    models: string[];
    loading: boolean;
    error: string | null;
  } | null>(null);
  const current = result?.scope === scope ? result : null;
  const models = current?.models ?? [];
  const loading = current?.loading ?? false;
  const savedModel = model || "";
  const [search, setSearch] = useState<{ scope: object; value: string } | null>(null);
  const query = search?.scope === scope ? search.value : "";
  const filtered = models.filter(id =>
    id.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())
  );
  const credentialsReady = !!baseUrl?.trim() && !!apiKey?.trim();

  useLayoutEffect(() => () => controllerRef.current?.abort(), [scope]);

  const loadModels = async () => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setResult({ scope, models, loading: true, error: null });
    const timeout = window.setTimeout(() => {
      if (controller.signal.aborted) return;
      controller.abort();
      setResult({ scope, models, loading: false, error: "获取模型超时，请检查网络后重试" });
    }, 20000);
    controller.signal.addEventListener("abort", () => window.clearTimeout(timeout), { once: true });
    try {
      const next = await fetchAiModels({ baseUrl, apiKey, signal: controller.signal });
      if (controller.signal.aborted) return;
      setResult({ scope, models: next, loading: false, error: null });
      if (!savedModel) onChange(next[0]);
    } catch (error) {
      if (controller.signal.aborted) return;
      setResult({ scope, models, loading: false, error: classifyError(error).message });
    } finally {
      window.clearTimeout(timeout);
    }
  };

  return (
    <div className="ai-model-picker">
      <div className="ai-model-picker-header">
        <div>
          <label htmlFor="ai-model">模型</label>
          <p>从供应商列表中选择</p>
        </div>
        <button
          type="button"
          className="ai-model-fetch"
          disabled={loading || !credentialsReady}
          onClick={() => void loadModels()}
        >
          <svg
            className={loading ? "ai-model-spinner" : undefined}
            aria-hidden="true"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          >
            <path
              d="M13 6a5 5 0 1 0 .2 3M13 2.5V6H9.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          {loading ? "正在获取…" : models.length ? "刷新模型" : "获取模型"}
        </button>
      </div>
      {models.length > 0 && (
        <div className="ai-model-search">
          <svg
            aria-hidden="true"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          >
            <circle cx="6.8" cy="6.8" r="4.3" />
            <path d="m10 10 3.5 3.5" strokeLinecap="round" />
          </svg>
          <input
            type="search"
            aria-label="搜索模型"
            placeholder="搜索模型名称…"
            value={query}
            disabled={loading}
            onChange={event => setSearch({ scope, value: event.target.value })}
          />
          {query && (
            <button
              type="button"
              aria-label="清除模型搜索"
              onClick={() => setSearch({ scope, value: "" })}
            >
              ×
            </button>
          )}
        </div>
      )}
      <select
        id="ai-model"
        className="settings-ai-select ai-model-select"
        value={savedModel}
        disabled={loading || (!models.length && !savedModel)}
        onChange={event => onChange(event.target.value)}
        aria-describedby="ai-model-help"
        aria-busy={loading}
      >
        {!savedModel && (
          <option value="" disabled>
            请先获取模型列表
          </option>
        )}
        {savedModel && !filtered.includes(savedModel) && (
          <option value={savedModel}>
            {savedModel}（
            {models.length && !models.includes(savedModel) ? "当前配置，列表未返回" : "当前选择"}）
          </option>
        )}
        {filtered.map(id => (
          <option key={id} value={id}>
            {id}
          </option>
        ))}
      </select>
      <div
        className="ai-model-status"
        data-state={
          loading ? "loading" : current?.error ? "error" : models.length ? "success" : "idle"
        }
        role="status"
        aria-live="polite"
      >
        <span className="ai-model-status-dot" aria-hidden="true" />
        <span>
          {loading
            ? "正在获取供应商的模型列表…"
            : current?.error
              ? "获取失败，当前模型已保留"
              : models.length
                ? query.trim()
                  ? filtered.length
                    ? `找到 ${filtered.length} 个匹配模型，共 ${models.length} 个`
                    : "没有匹配的模型，当前选择已保留"
                  : `已获取 ${models.length} 个模型`
                : credentialsReady
                  ? "准备就绪，点击获取模型"
                  : "请先填写 API 地址和 API Key"}
        </span>
      </div>
      {current?.error && (
        <p className="ai-model-error" role="alert">
          {current.error}
        </p>
      )}
      <p id="ai-model-help" className="ai-model-help">
        笔记 Agent 需选择支持工具调用的对话模型。
      </p>
    </div>
  );
});
