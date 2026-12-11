import { beforeEach, describe, expect, it, vi } from "vitest";
const storage=vi.hoisted(()=>({value:null as unknown,get:vi.fn(),set:vi.fn()}));
vi.mock("@/storage/libraryStorage",()=>({idbGetSetting:storage.get,idbSetSetting:storage.set}));
import {saveReviewTemplate,loadReviewTemplates,selectReviewTemplate,renameReviewTemplate,deleteReviewTemplate,validateReviewTemplates,buildReviewConfig,REVIEW_CONFIG_KEY,loadReviewConfig} from '../reviewWorkflowConfig';
const input=()=>({noteId:'note',prompt:'审核要求',recheck:false,rules:null,rememberRules:false,python:{enabled:true,code:"output=inputs['report']"}});
beforeEach(()=>{storage.value=null;storage.get.mockReset();storage.set.mockReset();storage.get.mockImplementation(async()=>structuredClone(storage.value));storage.set.mockImplementation(async(_key,value)=>{storage.value=structuredClone(value);});});
describe('multiple review workflow templates',()=>{
  it('reads legacy config without writing and converts it atomically on the next operation',async()=>{
    storage.value=await buildReviewConfig(input());
    const legacy=await loadReviewTemplates();expect(legacy.items[0].name).toBe('默认工作流');expect(storage.set).not.toHaveBeenCalled();
    const collection=await saveReviewTemplate({name:'第二份',input:input()});
    expect(collection.items).toHaveLength(2);expect(collection.items[0].config).toEqual(storage.value && legacy.items[0].config);
    expect(storage.set).toHaveBeenCalledWith(REVIEW_CONFIG_KEY,expect.objectContaining({version:2}));
    expect((await loadReviewConfig())?.python?.code).toBe(input().python.code);
  });
  it('keeps independent Python/rule snapshots and does not store unrelated credentials',async()=>{
    const file=new File(['规则正文'],'rules.md');
    const first=await saveReviewTemplate({name:'格式检查',input:{...input(),rules:file,rememberRules:true,apiKey:'must-not-store'} as ReturnType<typeof input>});
    const second=await saveReviewTemplate({name:'内容检查',input:{...input(),prompt:'另一套要求',python:{enabled:false,code:'保留脚本'}}});
    expect(second.items[0].config.rule?.chunks).toBeDefined();expect(second.items[1].config.rule).toBeNull();
    expect(JSON.stringify(second)).not.toContain('must-not-store');
    await selectReviewTemplate(first.activeId);expect((await loadReviewConfig())?.prompt).toBe('审核要求');
    await selectReviewTemplate(null);expect(await loadReviewConfig()).toBeNull();expect((await loadReviewTemplates()).items).toHaveLength(2);
  });
  it('renames without changing config and deletes only the requested template',async()=>{
    const first=await saveReviewTemplate({name:'第一份',input:input()});const id=first.activeId!;
    const second=await saveReviewTemplate({name:'第二份',input:input()});
    const renamed=await renameReviewTemplate(id,'新名称',first.items[0].updatedAt);
    expect(renamed.items[0].config).toEqual(first.items[0].config);
    expect(renamed.activeId).toBe(second.activeId);
    const result=await deleteReviewTemplate(id,renamed.items[0].updatedAt);
    expect(result.items).toHaveLength(1);expect(result.activeId).toBe(second.activeId);
  });
  it('rejects duplicate names, stale writes and failed saves without overwriting records',async()=>{
    const first=await saveReviewTemplate({name:'Alpha',input:input()});
    await expect(saveReviewTemplate({name:' alpha ',input:input()})).rejects.toThrow('同名');
    await renameReviewTemplate(first.activeId!,'改名',first.items[0].updatedAt);
    await expect(saveReviewTemplate({id:first.activeId!,name:'旧窗口',input:input(),expectedUpdatedAt:first.items[0].updatedAt})).rejects.toThrow('其他窗口');
    const before=structuredClone(storage.value);storage.set.mockRejectedValueOnce(new Error('空间不足'));
    await expect(saveReviewTemplate({name:'新模板',input:input()})).rejects.toThrow('空间不足');expect(storage.value).toEqual(before);
  });
  it('merges concurrent additions and rejects invalid collections',async()=>{
    await Promise.all([saveReviewTemplate({name:'A',input:input()}),saveReviewTemplate({name:'B',input:input()})]);
    const collection=await loadReviewTemplates();expect(collection.items).toHaveLength(2);
    expect(()=>validateReviewTemplates({...collection,activeId:'missing'})).toThrow('不存在');
    expect(()=>validateReviewTemplates({...collection,items:[...collection.items,collection.items[0]]})).toThrow('无效');
    expect(()=>validateReviewTemplates({...collection,items:Array(21).fill(collection.items[0])})).toThrow('数量');
  });
});
