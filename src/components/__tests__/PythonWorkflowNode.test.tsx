import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
const runner = vi.hoisted(() => vi.fn());
vi.mock("@utils/pythonRunner", async original => ({...await original<typeof import("@utils/pythonRunner")>(),runPythonStep:runner}));
import { PythonWorkflowNode } from "../PythonWorkflowNode";
afterEach(() => vi.resetAllMocks());
const props = () => ({config:{enabled:true,code:"output=inputs['report']"},disabled:false,onChange:vi.fn(),getInput:()=>({note:{title:"所选笔记",content:"所选正文"},rules:"预览规则"}),onTestingChange:vi.fn(),runLogs:""});
describe("Python node trial", () => {
  it("tests explicit context without replacing the actual report", async () => {
    runner.mockImplementation(async options => {options.onLog("已处理");return "测试输出";});
    const options=props();render(<PythonWorkflowNode {...options} />);
    fireEvent.click(screen.getByText("单独试运行（不调用 AI）"));
    fireEvent.change(screen.getByLabelText("测试报告"),{target:{value:"自定义输入报告"}});
    fireEvent.click(screen.getByRole("button",{name:"试运行代码"}));
    await waitFor(()=>expect(screen.getByLabelText("Python 试运行输出")).toHaveTextContent("测试输出"));
    expect(runner.mock.calls[0][0].input).toEqual({note:{title:"所选笔记",content:"所选正文"},rules:"预览规则",report:"自定义输入报告"});
    expect(screen.getByLabelText("Python 试运行日志")).toHaveTextContent("已处理");
    expect(options.onTestingChange.mock.calls).toEqual([[true],[false]]);
  });
  it("lets the user stop a running trial", async () => {
    runner.mockImplementation(options=>new Promise((_,reject)=>options.signal.addEventListener('abort',()=>reject(new DOMException('stopped','AbortError')))));
    render(<PythonWorkflowNode {...props()} />);fireEvent.click(screen.getByText("单独试运行（不调用 AI）"));
    fireEvent.click(screen.getByRole('button',{name:'试运行代码'}));
    fireEvent.click(screen.getByRole('button',{name:'停止试运行'}));
    await waitFor(()=>expect(screen.getByRole('alert')).toHaveTextContent('试运行已停止'));
  });
  it("aborts a trial when its component is removed", () => {
    runner.mockImplementation(options=>new Promise((_,reject)=>options.signal.addEventListener('abort',()=>reject(new DOMException('stopped','AbortError')))));
    const view=render(<PythonWorkflowNode {...props()} />);fireEvent.click(screen.getByText("单独试运行（不调用 AI）"));
    fireEvent.click(screen.getByRole('button',{name:'试运行代码'}));
    const signal=runner.mock.calls[0][0].signal;view.unmount();expect(signal.aborted).toBe(true);
  });
});
