import { useState } from "react";
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useNoteTabs } from "../useNoteTabs";

const notes = ["a","b","c"].map(id=>({id,title:"同名",content:id,createdAt:1,updatedAt:1}));

describe("note tab navigation", () => {
  it("deduplicates by id, keeps order and picks the nearest tab when closing", () => {
    const {result,rerender} = renderHook((items) => {
      const [active, open]=useState<string|null>(null);
      const {tabs,close}=useNoteTabs(items,active);
      return {active, open, ids:tabs.map(n=>n.id), close:(id:string)=>open(close(id))};
    },{initialProps:notes});
    for (const id of ["a","b","c","b"]) act(()=>result.current.open(id));
    expect(result.current.ids).toEqual(["a","b","c"]);
    act(()=>result.current.close("b"));
    expect(result.current.active).toBe("c");
    act(()=>result.current.close("a"));
    expect(result.current.active).toBe("c");
    act(()=>result.current.close("c"));
    expect(result.current.active).toBeNull();
    expect(result.current.ids).toEqual([]);
    act(()=>result.current.open("a"));
    act(()=>result.current.open("b"));
    rerender(notes.slice(1));
    expect(result.current.ids).toEqual(["b"]);
  });
});
