import { describe, expect, it } from "vitest";
import { inspectReviewNode, reviewProviderLabel, type ReviewInspectionSource } from "../reviewNodeInspection";
const source = (): ReviewInspectionSource => ({note:{id:"n",title:"原始标题",content:"第一行\n第二行"},rule:{name:"rules.md",text:"确认的规则",method:"local"},prompt:"逐条审核",model:"test",provider:"https://example.test",python:{enabled:true,code:"output=inputs['report']"},recheck:true,status:"failed",stage:4,report:"部分或上游内容",error:"代码失败",checkpoint:{initialReport:"完整初审",codeInputReport:"完整复核"}});
describe("node input and output snapshots", () => {
  it('does not infer missing old node outputs from the final report',()=>{
    const old={...source(),status:'completed' as const,checkpoint:undefined,stage:5,report:'旧记录的最终报告'};
    expect(inspectReviewNode(old,2).state).toBe('历史未保存本节点输出');
    expect(inspectReviewNode(old,2).outputs).toEqual([]);
    expect(inspectReviewNode(old,5).outputs[0].value).toBe('旧记录的最终报告');
  });
  it("shows the actual numbered document and system request without exposing credentials", () => {
    const data=inspectReviewNode({...source(),apiKey:"never-display"} as ReviewInspectionSource,2);
    const payload=JSON.parse(data.inputs.find(field=>field.label==='文档与规则输入')!.value);
    expect(payload.documentWithLineNumbers).toBe('1: 第一行\n2: 第二行');
    expect(payload.rules).toBe('确认的规则');
    expect(data.outputs[0].value).toBe('完整初审');
    expect(JSON.stringify(data)).not.toContain('never-display');
  });
  it("keeps initial, recheck and Python data distinct when code fails", () => {
    expect(inspectReviewNode(source(),3).outputs[0].value).toBe('完整复核');
    const code=inspectReviewNode(source(),4);
    expect(code.inputs.find(field=>field.label==='inputs.report')?.value).toBe('完整复核');
    expect(code.outputs).toEqual([]);expect(code.state).toBe('执行失败');
    expect(code.notice).toContain('代码失败');
  });
  it("labels partial initial output and does not invent an unrecorded recheck output", () => {
    const partial=inspectReviewNode({...source(),stage:2,checkpoint:undefined},2);
    expect(partial.outputs[0].label).toContain('未完成');
    expect(inspectReviewNode({...source(),stage:3,checkpoint:{initialReport:'初审'}},3).outputs).toEqual([]);
  });
  it("distinguishes previews and disabled nodes and sanitizes provider addresses", () => {
    const data=inspectReviewNode({...source(),status:'preview',ruleConfirmed:false,checkpoint:undefined},1);
    expect(data.state).toBe('待运行预览');expect(data.outputs[0].label).toContain('未确认');
    expect(inspectReviewNode({...source(),python:{enabled:false,code:''}},4).state).toBe('未启用');
    expect(reviewProviderLabel('https://user:pass@example.test/v1?key=secret')).toBe('https://example.test');
  });
});
