import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SettingsPanel } from "../SettingsPanel";
import type { Settings } from "@hooks/useSettings";

vi.mock("../TemplateManagement", () => ({ TemplateManagement: () => null }));
vi.mock("../avatar/AvatarRenderer", () => ({ AvatarRenderer: () => null }));

const settings = { lineHeight: 1.7, ttsApiSpeed: 1, aiQuickPrompts: [], aiProvider: "zhipu", aiAvatarMode: "robot", aiUiStyle: "companion", aiTtsRate: 1, aiAvatarAnimation: "full" } as unknown as Settings;

describe("settings drawer close lifecycle", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  function setup() {
    const props = { settings, onClose: vi.fn(), onUpdate: vi.fn(), initialSection: "ai" as const };
    const view = render(<SettingsPanel {...props} isOpen={false} />);
    const open = () => view.rerender(<SettingsPanel {...props} isOpen />);
    const close = () => view.rerender(<SettingsPanel {...props} isOpen={false} />);
    return { ...view, props, open, close };
  }

  it("removes both drawer and backdrop when no transition event fires", () => {
    const view = setup();
    view.open();
    act(() => vi.advanceTimersByTime(80));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    view.close();
    act(() => vi.advanceTimersByTime(400));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(view.container).toBeEmptyDOMElement();
  });

  it("cancels opening frames when immediately closed", () => {
    const view = setup();
    view.open();
    view.close();
    act(() => vi.advanceTimersByTime(500));
    expect(view.container).toBeEmptyDOMElement();
  });

  it("does not let an old close timeout remove a reopened drawer", () => {
    const view = setup();
    view.open();
    act(() => vi.advanceTimersByTime(80));
    view.close();
    act(() => vi.advanceTimersByTime(100));
    view.open();
    act(() => vi.advanceTimersByTime(500));
    expect(screen.getByRole("dialog")).toHaveClass("settings-drawer--visible");
  });

  it("ignores bubbled transitions from child controls during closing", () => {
    const view = setup();
    view.open();
    act(() => vi.advanceTimersByTime(80));
    view.close();
    fireEvent.transitionEnd(screen.getByRole("dialog").querySelector("button")!, { propertyName: "color" });
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(400));
    expect(view.container).toBeEmptyDOMElement();
  });
});
