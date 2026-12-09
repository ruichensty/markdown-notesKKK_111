import type { checkReviewPreflight } from "@utils/reviewPreflight";

export function ReviewPreflightPanel({
  result,
  title = "运行前检查",
}: {
  result: ReturnType<typeof checkReviewPreflight>;
  title?: string;
}) {
  return (
    <details className="review-preflight" open>
      <summary>
        {title} · {result.canRun ? "本地检查通过" : `${result.blockers.length} 项待处理`}
      </summary>
      <p>
        计划审核模型调用 {result.reviewCalls} 次；待执行规则预览模型调用 {result.previewCalls}{" "}
        次、原文件上传 {result.uploads} 次。仅为执行次数说明，不估算金额。
      </p>
      <ul>
        {result.items.map(item => (
          <li key={item.id} data-state={item.state}>
            <strong>
              {item.state === "pass" ? "✓" : item.state === "block" ? "待处理" : "提醒"} ·{" "}
              {item.label}
            </strong>
            <span>{item.detail}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
