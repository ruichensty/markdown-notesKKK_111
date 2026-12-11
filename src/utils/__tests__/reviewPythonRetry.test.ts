import { describe, expect, it } from "vitest";
import { canEditPythonRetry, preparePythonRetry } from "../reviewPythonRetry";
import type { ReviewHistoryRecord } from "../reviewHistory";
const source = () => ({status:'failed',python:{enabled:true,code:"raise ValueError('old')"},checkpoint:{initialReport:'初审',codeInputReport:'复核'},note:{content:'原文'}} as ReviewHistoryRecord);
describe('edited Python retries',()=>{
  it('replaces only the script and keeps an independent checkpoint copy',()=>{
    const record=source();const before=JSON.stringify(record);
    const next=preparePythonRetry(record,"output=inputs['report']");
    expect(next.python).toEqual({enabled:true,code:"output=inputs['report']"});
    expect(next.checkpoint).toEqual(record.checkpoint);expect(next.checkpoint).not.toBe(record.checkpoint);
    expect(JSON.stringify(record)).toBe(before);
  });
  it('allows interrupted inputs but rejects completed tasks, missing inputs and invalid code',()=>{
    expect(canEditPythonRetry({...source(),status:'running'})).toBe(true);
    for(const record of [{...source(),status:'completed' as const},{...source(),checkpoint:{initialReport:'初审'}},{...source(),checkpoint:{initialReport:'初审',codeInputReport:'复核',finalReport:'最终'}}])expect(canEditPythonRetry(record)).toBe(false);
    expect(()=>preparePythonRetry(source(),' ')).toThrow('不能为空');
    expect(()=>preparePythonRetry(source(),'x'.repeat(20001))).toThrow('20000');
  });
});
