import { AI_PROVIDER_PRESETS } from "./aiClient";
import type { AiChatConfig } from "@hooks/useAiChat";
import type { AgentNote } from "./noteAgent";
import type { ReviewCheckpoint, ReviewRulePreview } from "./reviewWorkflow";
import { validPythonStep, type PythonStepConfig } from "./pythonRunner";

export interface ReviewCheckItem {
  id: string;
  label: string;
  state: "pass" | "block" | "warn";
  detail: string;
}
export interface ReviewPreflightInput {
  python?: PythonStepConfig;
  mode: "preview" | "audit" | "resume";
  note?: AgentNote;
  rules: File | null;
  preview?: ReviewRulePreview | null;
  confirmed: boolean;
  prompt: string;
  recheck: boolean;
  config: AiChatConfig;
  historyReady?: boolean;
  checkpoint?: ReviewCheckpoint;
  source?: { model: string; provider: string };
}

export function checkReviewPreflight(input: ReviewPreflightInput) {
  const { config, rules } = input;
  const items: ReviewCheckItem[] = [];
  const add = (id: string, label: string, valid: boolean, pass: string, block: string) =>
    items.push({ id, label, state: valid ? "pass" : "block", detail: valid ? pass : block });
  const ext = rules?.name.split(".").pop()?.toLowerCase() ?? "";
  const validFile =
    !!rules &&
    rules.size > 0 &&
    rules.size <= 20 * 1024 * 1024 &&
    ["md", "markdown", "txt", "pdf", "doc", "docx"].includes(ext);
  const binary = ["pdf", "doc", "docx"].includes(ext);
  const previewConfirmed =
    !!input.preview &&
    input.preview.file === rules &&
    input.confirmed &&
    !!input.preview.text.trim() &&
    input.preview.text.length <= 40000;
  const parsingNeeded =
    binary && (input.mode === "preview" || (input.mode === "audit" && !previewConfirmed));
  const provider = AI_PROVIDER_PRESETS.find(
    p => p.baseUrl && p.baseUrl === config.baseUrl.trim().replace(/\/+$/, "")
  );
  let origin = "";
  let urlValid = false;
  try {
    const raw = config.baseUrl.trim();
    const url = new URL(
      raw,
      typeof location !== "undefined" ? location.origin : "http://localhost"
    );
    urlValid =
      !!raw &&
      ((raw.startsWith("/") && !raw.startsWith("//")) || /^https?:\/\//i.test(raw)) &&
      ["http:", "https:"].includes(url.protocol) &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash;
    origin = url.origin;
  } catch {
    urlValid = false;
  }
  const needsCloud = input.mode !== "preview" || binary;
  if (needsCloud) {
    add(
      "url",
      "API 地址",
      urlValid,
      "地址格式可用，未测试网络连通性",
      "请填写有效 HTTP(S) Base URL，不包含账号密码、查询参数或片段"
    );
    add(
      "key",
      "API Key",
      !!config.apiKey.trim(),
      "已填写，未验证权限或余额",
      "请在 AI 设置中填写 API Key"
    );
    if (input.mode !== "preview" || provider?.id === "deepseek")
      add(
        "model",
        "模型",
        !!config.model.trim(),
        `已选择 ${config.model}`,
        "请在 AI 设置中选择对话模型"
      );
  }
  add(
    "file",
    "规则文件",
    validFile,
    "文件类型和大小符合本地限制",
    "请选择非空 MD/TXT/Word/PDF 规则文件，最大 20 MB"
  );
  if (parsingNeeded) {
    add(
      "file-provider",
      "文件解析接口",
      !!provider && ["zhipu", "deepseek"].includes(provider.id),
      "采用对应服务商的文件接口",
      "原文件预览需使用智谱或 DeepSeek 官方 Base URL，其他接口请转换为 MD/TXT"
    );
    if (provider?.id === "deepseek")
      add(
        "file-model",
        "DeepSeek 文件模型",
        config.model === "deepseek-flash",
        "文件预览模型匹配",
        "请为原文件预览选择 deepseek-flash，或将规则转换为 MD/TXT"
      );
  }
  if (input.mode !== "preview") {
    add(
      "note",
      "笔记正文",
      !!input.note?.content.trim() && input.note.content.length <= 60000,
      "笔记存在且不超过 60000 字符",
      "请选择包含正文的笔记；正文超过 60000 字符时请先拆分"
    );
    add(
      "prompt",
      "审核提示词",
      !!input.prompt.trim() && input.prompt.length <= 20000,
      "提示词有效",
      "请填写审核提示词，最大 20000 字符"
    );
    add(
      "confirmed",
      "规则确认",
      previewConfirmed,
      "本次只使用已确认文本，不重复解析",
      "请预览规则、核对不超过 40000 字符的文本并勾选确认"
    );
    add(
      "history",
      "历史记录",
      input.historyReady !== false,
      "历史可读取，执行前还会尝试保存；未验证剩余空间",
      "历史尚未读取或读取失败，请进入审核历史刷新或处理存储问题"
    );
    if (input.source)
      add(
        "source",
        "继续任务的模型与服务商",
        config.model === input.source.model && origin === input.source.provider,
        "与历史记录一致，将使用旧快照",
        "请切回历史记录使用的服务商与模型，或重新发起新审核"
      );
  }
  const reviewCalls =
    input.mode === "preview" || input.checkpoint?.finalReport || input.checkpoint?.codeInputReport
      ? 0
      : input.checkpoint?.initialReport
        ? input.recheck
          ? 1
          : 0
        : input.recheck
          ? 2
          : 1;
  const previewCalls = parsingNeeded && provider?.id === "deepseek" ? 1 : 0;
  const uploads = parsingNeeded ? 1 : 0;
  if (needsCloud)
    items.push({
      id: "unknown-capabilities",
      label: "服务能力提醒",
      state: "warn",
      detail:
        "本地检查不能确认模型的对话/流式支持、Key 权限、余额、CORS、网络或供应商实时可用性；没有发起测试请求。",
    });
  if (uploads)
    items.push({
      id: "parse-cost",
      label: "规则预览费用",
      state: "warn",
      detail: `原文件预览会上传当前服务商，可能产生解析费用${previewCalls ? "，并增加 1 次 AI 原文提取调用" : ""}。`,
    });
  if (input.mode !== "preview" && input.recheck && reviewCalls > 1)
    items.push({
      id: "recheck-cost",
      label: "二次复核费用",
      state: "warn",
      detail: "启用二次复核将增加 1 次审核模型调用。",
    });
  const blockers = items.filter(item => item.state === "block");
  if (input.mode !== "preview" && input.python?.enabled) {
    const valid = validPythonStep(input.python);
    const item: ReviewCheckItem = {
      id: "python",
      label: "Python 代码节点",
      state: valid ? "warn" : "block",
      detail: valid
        ? "浏览器内执行；运行时随项目提供，首次需加载资源，执行限时 10 秒。继续任务使用历史代码快照。"
        : "请填写不超过 20000 字符的 Python 代码",
    };
    items.push(item);
    if (!valid) blockers.push(item);
  }
  return { items, blockers, canRun: blockers.length === 0, reviewCalls, previewCalls, uploads };
}
