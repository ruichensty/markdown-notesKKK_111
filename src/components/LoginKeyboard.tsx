import { memo, useState } from "react";

export type LoginKeyboardAction =
  { type: "insert"; text: string } | { type: "backspace" | "clear" };

export const LoginKeyboard = memo(function LoginKeyboard({
  field,
  disabled,
  onFieldChange,
  onInput,
  onNext,
  onClose,
}: {
  field: "account" | "password";
  disabled: boolean;
  onFieldChange: (field: "account" | "password") => void;
  onInput: (action: LoginKeyboardAction) => void;
  onNext: () => void;
  onClose: () => void;
}) {
  const [uppercase, setUppercase] = useState(false);
  const [symbols, setSymbols] = useState(false);
  const characters = symbols
    ? "!@#$%^&*()_+-=[]{};:'\",.<>/?\\|`~"
    : "1234567890qwertyuiopasdfghjklzxcvbnm";
  return (
    <fieldset id="login-keyboard" className="login-keyboard" disabled={disabled}>
      <legend>屏幕键盘</legend>
      <div className="login-keyboard-targets" role="group" aria-label="键盘输入位置">
        <button
          type="button"
          aria-pressed={field === "account"}
          onMouseDown={event => event.preventDefault()}
          onClick={() => onFieldChange("account")}
        >
          用户名
        </button>
        <button
          type="button"
          aria-pressed={field === "password"}
          onMouseDown={event => event.preventDefault()}
          onClick={() => onFieldChange("password")}
        >
          密码
        </button>
        <button type="button" onClick={onClose}>
          收起
        </button>
      </div>
      <p className="login-keyboard-hint" role="status">
        正在输入{field === "account" ? "用户名或邮箱" : "演示密码"} · 支持英文、数字和符号
      </p>
      <div className="login-keyboard-keys">
        {Array.from(characters).map(character => {
          const text = uppercase && !symbols ? character.toUpperCase() : character;
          return (
            <button
              key={character}
              type="button"
              aria-label={`输入 ${text}`}
              onMouseDown={event => event.preventDefault()}
              onClick={() => onInput({ type: "insert", text })}
            >
              {text}
            </button>
          );
        })}
      </div>
      <div className="login-keyboard-actions">
        <button
          type="button"
          aria-pressed={uppercase}
          disabled={disabled || symbols}
          onMouseDown={event => event.preventDefault()}
          onClick={() => setUppercase(value => !value)}
        >
          大写
        </button>
        <button
          type="button"
          aria-pressed={symbols}
          onMouseDown={event => event.preventDefault()}
          onClick={() => setSymbols(value => !value)}
        >
          {symbols ? "字母 / 数字" : "符号"}
        </button>
        <button
          type="button"
          onMouseDown={event => event.preventDefault()}
          onClick={() => onInput({ type: "backspace" })}
        >
          退格
        </button>
        <button
          type="button"
          onMouseDown={event => event.preventDefault()}
          onClick={() => onInput({ type: "clear" })}
        >
          清空
        </button>
        <button
          type="button"
          onMouseDown={event => event.preventDefault()}
          onClick={() => onInput({ type: "insert", text: " " })}
        >
          空格
        </button>
        <button
          type="button"
          className="login-keyboard-next"
          onMouseDown={event => event.preventDefault()}
          onClick={onNext}
        >
          {field === "account" ? "下一项" : "确认进入"}
        </button>
      </div>
    </fieldset>
  );
});
