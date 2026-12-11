import type { AiChat, Note } from "@types";

export const stressModes = ["demo", "worst", "empty", "one", "many"] as const;
export type StressMode = (typeof stressModes)[number];
export const stressLabels: Record<StressMode, string> = {
  demo: "普通数据",
  worst: "边界数据",
  empty: "空数据",
  one: "单条数据",
  many: "1000 条",
};

const longTitle =
  "2026年第四季度个人项目备份与文档审核工作流部署复盘（包含阿里云、腾讯云与本地环境的配置差异）—最终修订版";
const endpoint =
  "https://example.com/workspaces/personal-projects/document-review/deployments/production/artifacts/Q4-final-review-report-revised-v12-approved.md";
const content = `# 文档审核与部署记录\n\n👩🏽‍💻 Đặng Thị Ngọc Hân / 王秀英\n\n参考地址：${endpoint}\n\n| 检查项 | 原文证据 | 负责人 | 结论 | 修改建议 |\n| --- | --- | --- | --- | --- |\n| 备份文件命名与版本核对 | Q4-project-backup-production-document-review-rules-revised-v12-approved.md | Aleksandra Wiśniewska-Kowalczyk | 需要人工确认 | 核对版本及备份内容 |\n\n\`\`\`json\n{"artifact":"${endpoint}","status":"needs-manual-review","version":"2026-Q4-revised-v12"}\n\`\`\`\n\n![宽幅文档审核流程示意图](/src/dev/stress-panorama.svg)\n\n${Array.from({ length: 12 }, (_, i) => `## ${i + 1}. 审核检查记录\n\n- 确认规则来源及适用范围。\n- 保留原文证据，无法判断的项目需人工复核。`).join("\n\n")}`;

export function makeUiStressFixtures(mode: StressMode): { notes: Note[]; chats: AiChat[] } {
  const count = mode === "empty" ? 0 : mode === "many" ? 1000 : mode === "one" ? 1 : 3;
  const worst = mode === "worst" || mode === "many";
  const titles = worst
    ? [longTitle, "J", "", "👩🏽‍💻 多语言笔记 · Đặng Thị Ngọc Hân"]
    : ["项目部署笔记", "会议记录", "学习计划"];
  const notes: Note[] = Array.from({ length: count }, (_, index) => ({
    id: `ui-stress-${index}`,
    title: titles[index % titles.length],
    content: worst
      ? content
      : "# 学习笔记\n\n今天完成了文档审核流程的整理。\n\n- 检查规则\n- 完成人工复核",
    createdAt: 1,
    updatedAt: 1,
  }));
  const chats: AiChat[] = notes.map((note, index) => ({
    id: note.id,
    title: note.title,
    createdAt: 1,
    updatedAt: 1,
    messages: [
      { role: "user", content: worst ? `分析这个文档：${endpoint}` : "帮我总结这篇笔记", ts: 1 },
      { role: "assistant", content: note.content, ts: 2 + index },
    ],
  }));
  return { notes, chats };
}
