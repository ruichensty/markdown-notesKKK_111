import { memo, useState } from "react";
import type { ReviewNodeData } from "@utils/reviewNodeInspection";

function NodeValue({ label, value }: { label: string; value: string }) {
  const [expanded, setExpanded] = useState(false);
  const shortened = value.length > 4000 && !expanded;
  return (
    <div className="review-inspection-field">
      <strong>
        {label} <small>{value.length.toLocaleString()} 字符</small>
      </strong>
      <textarea
        className="scrollbar-thin"
        aria-label={label}
        rows={4}
        readOnly
        spellCheck={false}
        value={shortened ? value.slice(0, 4000) + "\n…（预览已截断）" : value || "（空内容）"}
      />
      {value.length > 4000 && (
        <button type="button" onClick={() => setExpanded(current => !current)}>
          {expanded ? "收起全文" : "查看全文"}
        </button>
      )}
    </div>
  );
}

export const ReviewNodeInspector = memo(function ReviewNodeInspector({
  data,
  sourceLabel,
  name,
}: {
  data: ReviewNodeData;
  sourceLabel: string;
  name: string;
}) {
  const [opened, setOpened] = useState(false);
  return (
    <details
      className="review-node-inspector"
      onToggle={event => setOpened(event.currentTarget.open)}
    >
      <summary>{name} · 输入／输出</summary>
      {opened && (
        <>
          <p>
            {sourceLabel} · {data.state}
          </p>
          <p>{data.notice}</p>
          <details>
            <summary>输入（{data.inputs.length}）</summary>
            {data.inputs.map(field => (
              <NodeValue key={field.label} {...field} />
            ))}
          </details>
          <details>
            <summary>输出（{data.outputs.length}）</summary>
            {data.outputs.length ? (
              data.outputs.map(field => <NodeValue key={field.label} {...field} />)
            ) : (
              <p>暂无可查看的输出</p>
            )}
          </details>
        </>
      )}
    </details>
  );
});
