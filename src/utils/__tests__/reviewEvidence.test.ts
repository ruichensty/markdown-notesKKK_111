import { describe, expect, it } from "vitest";
import { parseReviewEvidence, resolveReviewEvidence, reviewEvidenceRange, remarkReviewCitations } from "../reviewEvidence";
const note={id:'note',title:'审核笔记',content:'# 标题\n第一条原文\n第二条原文\n结束'};
describe('review source citations',()=>{
  it('maps one-based lines to exact source ranges, including CRLF and Unicode',()=>{
    const range=reviewEvidenceRange(note.content,2,3)!;
    expect(note.content.slice(range.start,range.end)).toBe('第一条原文\n第二条原文');
    const windows=reviewEvidenceRange('# 标题\r\n👩🏽‍💻 原文\r\n下一行',2,2)!;
    expect(windows.quote).toBe('👩🏽‍💻 原文');
    expect(parseReviewEvidence('#review-lines-2-3',note)).toMatchObject({startLine:2,endLine:3});
  });
  it.each(['#review-lines-0','#review-lines-2-1','#review-lines-99','#review-lines-1-999999999999999999','#review-lines-2-3-extra','javascript:alert(1)'])('rejects invalid references: %s',href=>{
    expect(parseReviewEvidence(href,note)).toBeNull();
  });
  it('preserves repeated source occurrences when the snapshot is unchanged',()=>{
    const repeated={...note,content:'重复\n其他\n重复'};
    expect(resolveReviewEvidence({note:repeated,startLine:3,endLine:3},repeated.content)).toMatchObject({ok:true,start:6,end:8,moved:false});
  });
  it('relocates a unique unchanged quote after preceding lines change',()=>{
    const current='新增前言\n'+note.content;
    const result=resolveReviewEvidence({note,startLine:2,endLine:3},current);
    expect(result).toMatchObject({ok:true,moved:true});
    if(result.ok)expect(current.slice(result.start,result.end)).toBe('第一条原文\n第二条原文');
  });
  it('refuses missing, blank and ambiguous evidence instead of guessing',()=>{
    const repeated={...note,content:'重复\n其他\n重复'};
    expect(resolveReviewEvidence({note:repeated,startLine:3,endLine:3},'重复\n其他')).toMatchObject({ok:false});
    expect(resolveReviewEvidence({note,startLine:2,endLine:2},'已改写')).toMatchObject({ok:false});
    expect(resolveReviewEvidence({note,startLine:2,endLine:2},'第一条原文\n第一条原文')).toMatchObject({ok:false});
    expect(reviewEvidenceRange('\n\n',2,2)).toBeNull();
  });
  it('turns explicit legacy line references into links while ignoring code and existing links',()=>{
    const text={type:'text',value:'证据见第 2–3 行，位置 L4。'};
    const code={type:'inlineCode',value:'L2'};
    const link={type:'link',url:'https://example.test',children:[{type:'text',value:'第2行'}]};
    const tree={type:'root',children:[{type:'paragraph',children:[text,code,link]}]};
    remarkReviewCitations()(tree);
    const children=tree.children[0].children as {type:string;url?:string;children?:unknown[]}[];
    expect(children.filter(node=>node.type==='link').map(node=>node.url)).toEqual(['#review-lines-2-3','#review-lines-4-4','https://example.test']);
    expect(children.find(node=>node.type==='inlineCode')).toEqual(code);
    expect(link.children[0].type).toBe('text');
  });
});
