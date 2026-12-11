import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ReviewNodeInspector } from "../ReviewNodeInspector";
describe('node inspection',()=>{
  it('opens read-only input and lets the user view complete long text',async()=>{
    const value='完整内容'.repeat(1500);
    render(<ReviewNodeInspector name="AI 审核" sourceLabel="历史记录 original" data={{state:'已完成',notice:'来自快照',inputs:[{label:'历史文档',value}],outputs:[]}} />);
    expect(screen.queryByLabelText('历史文档')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('AI 审核 · 输入／输出'));
    await waitFor(()=>expect(screen.getByLabelText('历史文档')).toBeInTheDocument());
    expect(screen.getByLabelText('历史文档')).toHaveAttribute('readonly');
    expect(screen.getByLabelText<HTMLTextAreaElement>('历史文档').value).toContain('预览已截断');
    fireEvent.click(screen.getByText('输入（1）'));
    fireEvent.click(screen.getByRole('button',{name:'查看全文'}));
    expect(screen.getByLabelText('历史文档')).toHaveValue(value);
    expect(screen.getByText('历史记录 original · 已完成')).toBeInTheDocument();
  });
});
