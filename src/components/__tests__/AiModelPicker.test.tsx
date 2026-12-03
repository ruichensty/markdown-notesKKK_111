import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AiModelPicker } from "../AiModelPicker";

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
const defaults = { baseUrl: "https://api.deepseek.com/v1", apiKey: "test", model: "saved-model", onChange: vi.fn() };

describe("AiModelPicker", () => {
  it("filters model names without changing the selection and clears the search", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: [{ id: "GLM-4" }, { id: "deepseek-chat" }] }))));
    const onChange = vi.fn();
    render(<AiModelPicker {...defaults} model="GLM-4" onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "获取模型" }));
    const search = await screen.findByRole("searchbox", { name: "搜索模型" });
    fireEvent.change(search, { target: { value: " DEEPSEEK " } });
    expect(screen.getByRole("option", { name: "deepseek-chat" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "模型" })).toHaveValue("GLM-4");
    expect(screen.getByRole("status")).toHaveTextContent("找到 1 个匹配模型，共 2 个");
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "清除模型搜索" }));
    expect(search).toHaveValue("");
    expect(screen.getByRole("option", { name: "GLM-4" })).toBeInTheDocument();
  });

  it("explains empty search results while retaining the saved model", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: [{ id: "model-a" }] }))));
    render(<AiModelPicker {...defaults} />);
    fireEvent.click(screen.getByRole("button", { name: "获取模型" }));
    fireEvent.change(await screen.findByRole("searchbox", { name: "搜索模型" }), { target: { value: "missing" } });
    expect(screen.getByRole("status")).toHaveTextContent("没有匹配的模型");
    expect(screen.getByRole("combobox", { name: "模型" })).toHaveValue("saved-model");
    expect(screen.queryByRole("option", { name: "model-a" })).not.toBeInTheDocument();
  });

  it("times out a stalled request and makes retry available", () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockImplementation(() => new Promise(() => {}));
    vi.stubGlobal("fetch", fetchMock);
    render(<AiModelPicker {...defaults} />);
    fireEvent.click(screen.getByRole("button", { name: "获取模型" }));
    act(() => vi.advanceTimersByTime(20000));
    expect(screen.getByRole("alert")).toHaveTextContent("获取模型超时");
    expect(screen.getByRole("button", { name: "获取模型" })).toBeEnabled();
    expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
  });

  it("preserves the saved model and fetches only on request", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: [{ id: "model-b" }, { id: "model-a" }] })));
    vi.stubGlobal("fetch", fetchMock);
    const onChange = vi.fn();
    render(<AiModelPicker {...defaults} onChange={onChange} />);
    expect(screen.getByRole("combobox", { name: "模型" })).toHaveValue("saved-model");
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "获取模型" }));
    expect(await screen.findByRole("option", { name: "model-a" })).toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole("combobox", { name: "模型" }), { target: { value: "model-b" } });
    expect(onChange).toHaveBeenCalledWith("model-b");
    expect(screen.getByRole("button", { name: "刷新模型" })).toBeInTheDocument();
  });

  it("selects the first returned model when there is no saved configuration", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: [{ id: "model-a" }] }))));
    const onChange = vi.fn();
    render(<AiModelPicker {...defaults} model="" onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "获取模型" }));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("model-a"));
  });

  it("disables fetching until both an address and a key are available", () => {
    const view = render(<AiModelPicker {...defaults} apiKey="" />);
    expect(screen.getByRole("button", { name: "获取模型" })).toBeDisabled();
    view.rerender(<AiModelPicker {...defaults} baseUrl="" />);
    expect(screen.getByRole("button", { name: "获取模型" })).toBeDisabled();
  });

  it("keeps the current selection when the provider does not support listing models", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("", { status: 404 })));
    const onChange = vi.fn();
    render(<AiModelPicker {...defaults} onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "获取模型" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("不支持获取模型列表");
    expect(screen.getByRole("combobox", { name: "模型" })).toHaveValue("saved-model");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("aborts old requests and ignores stale results after credentials change", async () => {
    let finish!: (response: Response) => void;
    const fetchMock = vi.fn().mockImplementation(() => new Promise<Response>(resolve => { finish = resolve; }));
    vi.stubGlobal("fetch", fetchMock);
    const onChange = vi.fn();
    const view = render(<AiModelPicker {...defaults} model="" onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "获取模型" }));
    const signal = fetchMock.mock.calls[0][1].signal as AbortSignal;
    view.rerender(<AiModelPicker {...defaults} apiKey="new-key" model="" onChange={onChange} />);
    expect(signal.aborted).toBe(true);
    finish(new Response(JSON.stringify({ data: [{ id: "old-model" }] })));
    await waitFor(() => expect(screen.getByRole("button", { name: "获取模型" })).toBeEnabled());
    expect(screen.queryByRole("option", { name: "old-model" })).not.toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("removes a fetched list when the API address changes", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: [{ id: "old-model" }] }))));
    const view = render(<AiModelPicker {...defaults} />);
    fireEvent.click(screen.getByRole("button", { name: "获取模型" }));
    await screen.findByRole("option", { name: "old-model" });
    view.rerender(<AiModelPicker {...defaults} baseUrl="https://gateway.example/v1" />);
    expect(screen.queryByRole("option", { name: "old-model" })).not.toBeInTheDocument();
  });
});
