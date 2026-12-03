import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ load: vi.fn(), save: vi.fn().mockResolvedValue(undefined), completion: vi.fn() }));
vi.mock("@/storage/libraryStorage", () => ({ idbGetAllAiChats: mocks.load, idbSaveAiChat: mocks.save, idbDeleteAiChat: vi.fn() }));
vi.mock("@utils/crossTabSync", () => ({ publishCrossTabChange: vi.fn(), subscribeCrossTabChange: () => () => {} }));
vi.mock("@utils/aiClient", async importOriginal => ({ ...await importOriginal<typeof import("@utils/aiClient")>(), streamAiCompletion: mocks.completion }));
import { useAiChat } from "../useAiChat";

describe("useAiChat sending", () => {
  it("keeps a newly sent message when initial history loading finishes later", async () => {
    let finishLoad!: (chats: []) => void;
    mocks.load.mockImplementationOnce(() => new Promise(resolve => { finishLoad = resolve; }));
    mocks.completion.mockImplementationOnce(async ({ onDelta }: { onDelta: (text: string) => void }) => { onDelta("回复"); return "回复"; });
    const { result } = renderHook(() => useAiChat({ baseUrl: "https://example.test/v1", apiKey: "test", model: "test" }));
    await act(async () => { await result.current.send("你好", null); });
    expect(result.current.activeChat?.messages[0].content).toBe("你好");
    await act(async () => { finishLoad([]); });
    expect(result.current.activeChat?.messages.map(message => message.content)).toEqual(["你好", "回复"]);
    expect(result.current.streaming).toBe(false);
  });
});
