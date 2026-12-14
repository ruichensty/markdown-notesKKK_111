import { memo, useLayoutEffect, useRef, useState, type PointerEvent } from "react";

export type LoginKeyboardAction =
  { type: "insert"; text: string } | { type: "backspace" | "clear" };

const letters = ["1234567890", "qwertyuiop", "asdfghjkl", "zxcvbnm"];
const punctuation = ["!@#$%^&*()", "_+-=[]{};", ":'\",.<>/?", "\\|`~"];

export const LoginKeyboard = memo(function LoginKeyboard({
  field,
  preview,
  error,
  disabled,
  onFieldChange,
  onInput,
  onNext,
  onClose,
}: {
  field: "account" | "password";
  preview: string;
  error?: string;
  disabled: boolean;
  onFieldChange: (field: "account" | "password") => void;
  onInput: (action: LoginKeyboardAction) => void;
  onNext: () => void;
  onClose: () => void;
}) {
  const [uppercase, setUppercase] = useState(false);
  const [symbols, setSymbols] = useState(false);
  const panelRef = useRef<HTMLElement>(null);
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const [position, setPosition] = useState<{ left: number; top: number; width: number } | null>(
    null
  );
  const reset = () => {
    drag.current = null;
    setPosition(null);
  };
  useLayoutEffect(() => {
    const panel = panelRef.current!;
    const resize = () => {
      drag.current = null;
      setPosition(null);
    };
    const observer =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(() => {
            setPosition(current => {
              if (!current) return null;
              const top = Math.max(
                8,
                Math.min(current.top, window.innerHeight - panel.offsetHeight - 8)
              );
              return top === current.top ? current : { ...current, top };
            });
          });
    observer?.observe(panel);
    window.addEventListener("resize", resize);
    return () => {
      window.removeEventListener("resize", resize);
      observer?.disconnect();
    };
  }, []);
  const startDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !event.isPrimary) return;
    const bounds = panelRef.current!.getBoundingClientRect();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      id: event.pointerId,
      x: event.clientX - bounds.left,
      y: event.clientY - bounds.top,
    };
  };
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const start = drag.current;
    if (!start || event.pointerId !== start.id) return;
    const { width, height } = panelRef.current!.getBoundingClientRect();
    setPosition({
      left: Math.max(8, Math.min(event.clientX - start.x, window.innerWidth - width - 8)),
      top: Math.max(8, Math.min(event.clientY - start.y, window.innerHeight - height - 8)),
      width,
    });
  };
  const characterKey = (character: string) => {
    const text = uppercase && !symbols ? character.toUpperCase() : character;
    return (
      <button
        key={character}
        type="button"
        aria-label={`输入 ${text}`}
        onClick={() => onInput({ type: "insert", text })}
      >
        {text}
      </button>
    );
  };
  return (
    <aside
      ref={panelRef}
      className="login-keyboard-panel scrollbar-thin"
      aria-label="屏幕键盘面板"
      style={
        position ? { ...position, position: "fixed", bottom: "auto", transform: "none" } : undefined
      }
      onMouseDown={event => {
        if (event.target instanceof Element && event.target.closest("button"))
          event.preventDefault();
      }}
    >
      <div className="login-keyboard-panel-header">
        <div
          className="login-keyboard-grip"
          title="拖动键盘"
          onPointerDown={startDrag}
          onPointerMove={move}
          onLostPointerCapture={() => {
            drag.current = null;
          }}
        >
          <svg width="16" height="18" viewBox="0 0 16 18" fill="currentColor" aria-hidden="true">
            {[4, 9, 14].map(y => (
              <g key={y}>
                <circle cx="5" cy={y} r="1.35" />
                <circle cx="11" cy={y} r="1.35" />
              </g>
            ))}
          </svg>
          屏幕键盘
        </div>
        {position && (
          <button type="button" onClick={reset}>
            归位
          </button>
        )}
        <button type="button" title="关闭屏幕键盘 (Esc)" onClick={onClose}>
          收起
        </button>
      </div>
      <fieldset id="login-keyboard" className="login-keyboard" disabled={disabled}>
        <legend className="sr-only">屏幕键盘</legend>
        <div className="login-keyboard-targets" role="group" aria-label="键盘输入位置">
          <button
            type="button"
            aria-pressed={field === "account"}
            onClick={() => onFieldChange("account")}
          >
            用户名
          </button>
          <button
            type="button"
            aria-pressed={field === "password"}
            onClick={() => onFieldChange("password")}
          >
            密码
          </button>
          <p
            aria-label="屏幕键盘当前输入"
            className={error ? "text-destructive" : undefined}
            dir="auto"
          >
            {error || preview || "尚未输入"}
          </p>
        </div>
        <div className="login-keyboard-keys">
          {(symbols ? punctuation : letters).map((row, index) => (
            <div className="login-keyboard-row" key={index}>
              {index === 3 && (
                <button
                  type="button"
                  aria-pressed={uppercase}
                  disabled={symbols}
                  onClick={() => setUppercase(value => !value)}
                >
                  大写
                </button>
              )}
              {Array.from(row).map(characterKey)}
              {index === 3 && (
                <button type="button" onClick={() => onInput({ type: "backspace" })}>
                  退格
                </button>
              )}
            </div>
          ))}
        </div>
        <div className="login-keyboard-actions">
          <button type="button" aria-pressed={symbols} onClick={() => setSymbols(value => !value)}>
            {symbols ? "字母 / 数字" : "符号"}
          </button>
          {!symbols && characterKey("@")}
          <button
            type="button"
            className="login-keyboard-space"
            onClick={() => onInput({ type: "insert", text: " " })}
          >
            空格
          </button>
          {!symbols && characterKey(".")}
          <button type="button" onClick={() => onInput({ type: "clear" })}>
            清空
          </button>
          <button type="button" className="login-keyboard-next" onClick={onNext}>
            {field === "account" ? "下一项" : "确认进入"}
          </button>
        </div>
      </fieldset>
    </aside>
  );
});
