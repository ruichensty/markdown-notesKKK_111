import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ReviewReport } from "../ReviewReport";
const note={id:'source',title:'历史笔记',content:'# 标题\n证据一\n证据二'};
describe('clickable review evidence',()=>{
  it('locates canonical citations with their historical note and exact range',()=>{
    const onLocate=vi.fn(()=>({ok:true,message:'已定位'}));
    render(<ReviewReport content="问题：[原文 L2-L3](#review-lines-2-3)" note={note} onLocate={onLocate} />);
    fireEvent.click(screen.getByRole('button',{name:'原文 L2-L3'}));
    expect(onLocate).toHaveBeenCalledWith({note,startLine:2,endLine:3});
    expect(screen.getByLabelText('审核时的原文片段')).toHaveValue('证据一\n证据二');
    expect(screen.getByRole('status')).toHaveTextContent('已定位');
  });
  it('keeps the snapshot visible when current note navigation cannot be resolved',()=>{
    render(<ReviewReport content="请核对第2行" note={note} onLocate={()=>({ok:false,message:'原笔记已删除'})} />);
    fireEvent.click(screen.getByRole('button',{name:'第2行'}));
    expect(screen.getByRole('status')).toHaveTextContent('原笔记已删除');
    expect(screen.getByLabelText('审核时的原文片段')).toHaveValue('证据一');
  });
  it('does not invoke navigation for invalid lines, code blocks or unavailable snapshots',()=>{
    const onLocate=vi.fn();
    render(<ReviewReport content={'[错误引用](#review-lines-99)\n\n`第2行`\n\n```text\nL3\n```'} note={note} onLocate={onLocate} />);
    expect(screen.getByRole('button',{name:'错误引用'})).toBeDisabled();
    expect(screen.queryByRole('button',{name:'第2行'})).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:'错误引用'}));expect(onLocate).not.toHaveBeenCalled();
  });
});
