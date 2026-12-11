import type { ReviewHistoryRecord } from "./reviewHistory";
import type { ReviewCheckpoint } from "./reviewWorkflow";
import type { PythonStepConfig } from "./pythonRunner";
import type { AgentNote } from "./noteAgent";
import { buildReviewMessages, RECHECK_INSTRUCTION } from "./reviewMessages";
export const REVIEW_NODE_LABELS = [
  "选择笔记",
  "输入规则",
  "AI 审核",
  "二次复核",
  "Python 代码",
  "输出报告",
];

export function reviewProviderLabel(baseUrl: string): string {
  if (!baseUrl.trim()) return "尚未配置有效地址";
  try {
    return new URL(baseUrl, location.origin).origin;
  } catch {
    return "尚未配置有效地址";
  }
}

export interface ReviewInspectionSource {
  note: AgentNote | null;
  rule: { name: string; text: string; method: string };
  prompt: string;
  recheck: boolean;
  python?: PythonStepConfig;
  model: string;
  provider: string;
  checkpoint?: ReviewCheckpoint;
  status: "preview" | ReviewHistoryRecord["status"];
  stage: number;
  report: string;
  error: string;
  ruleConfirmed?: boolean;
}
export interface ReviewNodeData {
  state: string;
  inputs: { label: string; value: string }[];
  outputs: { label: string; value: string }[];
  notice: string;
}

export function inspectReviewNode(source: ReviewInspectionSource, index: number): ReviewNodeData {
  const draft = source.status === "preview";
  const cp = source.checkpoint;
  const skipped = (index === 3 && !source.recheck) || (index === 4 && !source.python?.enabled);
  const finalStage = source.python?.enabled ? 5 : 4;
  const stage = index === 5 ? finalStage : index;
  const active = !skipped && source.stage === stage;
  const fields: ReviewNodeData = {
    state: draft ? "待运行预览" : "等待执行",
    inputs: [],
    outputs: [],
    notice: draft
      ? "当前编辑配置预览，尚未发送；开始运行后使用任务快照。"
      : "来自本次执行快照，不跟随当前表单的修改。",
  };
  const input = (label: string, value: string) => fields.inputs.push({ label, value });
  const output = (label: string, value?: string) => {
    if (value !== undefined) fields.outputs.push({ label, value });
  };
  const reportInput = cp?.codeInputReport ?? (!source.recheck ? cp?.initialReport : undefined);
  const reviewed = source.recheck
    ? (cp?.codeInputReport ?? (!source.python?.enabled ? cp?.finalReport : undefined))
    : undefined;
  if (index === 0) {
    input("笔记标识", source.note?.id ?? "尚未选择");
    input("笔记标题", source.note?.title ?? "");
    output("笔记正文", source.note?.content);
  } else if (index === 1) {
    input("规则文件", source.rule.name || "尚未选择");
    input("提取方式", source.rule.method || "尚未预览");
    output(
      draft && !source.ruleConfirmed ? "未确认的规则预览" : "确认规则文本",
      source.rule.text || undefined
    );
    fields.notice += " 原始文件字节不在此处展示。";
  } else if (index === 2 || index === 3) {
    input("模型", source.model);
    input("服务商", source.provider);
    if (source.note) {
      const messages = buildReviewMessages(
        source.note,
        source.rule.name,
        source.rule.text,
        source.prompt
      );
      for (const message of messages)
        input(
          message.role === "system" ? "系统提示词" : "文档与规则输入",
          typeof message.content === "string" ? message.content : JSON.stringify(message.content)
        );
    }
    if (index === 3) {
      input("初审报告", cp?.initialReport ?? "尚未生成完整初审");
      input("复核要求", RECHECK_INSTRUCTION);
      output("完整复核报告", reviewed);
    } else {
      output("完整初审报告", cp?.initialReport);
      if (!cp?.initialReport && active && source.report)
        output("部分输出（未完成）", source.report);
    }
  } else if (index === 4) {
    input("代码快照", source.python?.code ?? "");
    input(
      "inputs.note",
      JSON.stringify(
        source.note ? { title: source.note.title, content: source.note.content } : null,
        null,
        2
      )
    );
    input("inputs.rules", source.rule.text);
    input("inputs.report", reportInput ?? "等待完整报告输入");
    output("output", cp?.finalReport);
  } else {
    input(
      "最终报告",
      cp?.finalReport ?? (source.status === "completed" ? source.report : "尚未完成")
    );
    output(
      "可导出报告内容",
      cp?.finalReport ?? (source.status === "completed" ? source.report : undefined)
    );
    fields.notice += " 下载文件需要另行点击导出按钮。";
  }
  if (skipped) {
    fields.state = "未启用";
    fields.outputs = [];
  } else if (!draft) {
    if (index < 2 || fields.outputs.some(field => !field.label.includes("未完成")))
      fields.state = "已完成";
    if (active && source.status === "running") fields.state = "执行中";
    if (active && (source.status === "failed" || source.status === "stopped")) {
      fields.state = source.status === "failed" ? "执行失败" : "已停止";
      fields.notice += source.error ? ` ${source.error}` : " 本节点未完成。";
    }
    if (index === 5 && cp?.finalReport && source.status !== "completed")
      fields.state = "报告已保存，待归档";
    if (
      index >= 2 &&
      !fields.outputs.length &&
      (source.status === "completed" || source.stage > stage)
    )
      fields.state = "历史未保存本节点输出";
    if (!fields.outputs.length && index >= 2 && fields.state !== "执行中")
      fields.notice += " 未保存本节点的完整输出，不使用其他节点结果代替。";
  }
  return fields;
}
