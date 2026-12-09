import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ReviewHistoryPanel } from "../ReviewHistoryPanel";
import type { ReviewHistoryRecord } from "@utils/reviewHistory";
const record: ReviewHistoryRecord = { version: 1, id: "run1", startedAt: 1000, finishedAt: 2000, status: "failed", note: { id: "note1", title: "原笔记", content: "原正文" }, rule: { name: "rules.md", text: "原规则", method: "local", sha256: null }, prompt: "审核", recheck: false, model: "test", provider: "https://example.test", report: "部分输出", error: "接口错误", stage: 2 };
describe("review history panel", () => {
  it("requires confirmation before deleting a record", () => {
    const onDelete = vi.fn();
    render(<ReviewHistoryPanel records={[record]} busy={false} onRefresh={vi.fn()} onClear={vi.fn()} onDelete={onDelete} />);
    fireEvent.click(screen.getByRole("button", { name: "删除此记录" }));
    expect(onDelete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "确认删除历史" }));
    expect(onDelete).toHaveBeenCalledWith("run1");
  });
  it("labels incomplete reports and filters statuses without changing records", () => {
    render(<ReviewHistoryPanel records={[record]} busy={false} onRefresh={vi.fn()} onClear={vi.fn()} onDelete={vi.fn()} />);
    expect(screen.getByText(/未完成记录/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("筛选审核历史"), { target: { value: "completed" } });
    expect(screen.getByText("暂无对应的审核历史记录。")).toBeInTheDocument();
  });
});
