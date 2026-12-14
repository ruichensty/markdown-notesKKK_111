import { memo, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { useTheme } from "@context";
import { LoginKeyboard, type LoginKeyboardAction } from "./LoginKeyboard";
import { getRememberedUsername, rememberUsername } from "@utils/loginPreferences";

export const LoginPage = memo(function LoginPage({
  onEnter,
  onPreferenceError,
}: {
  onEnter: (account: string) => void;
  onPreferenceError?: (message: string) => void;
}) {
  const { theme, toggleTheme } = useTheme();
  const [account, setAccount] = useState(getRememberedUsername);
  const [remember, setRemember] = useState(!!account);
  const [preferenceError, setPreferenceError] = useState("");
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [errors, setErrors] = useState<{ account?: string; password?: string }>({});
  const [submitting, setSubmitting] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [keyboardField, setKeyboardField] = useState<"account" | "password">("account");
  const pendingCaret = useRef<{ input: HTMLInputElement; position: number } | null>(null);
  const accountRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const enteredRef = useRef(false);
  const keyboardToggleRef = useRef<HTMLButtonElement>(null);
  const restoreToggleFocus = useRef(false);
  const closeKeyboard = () => {
    restoreToggleFocus.current = true;
    setKeyboardOpen(false);
  };
  useLayoutEffect(() => {
    if (keyboardOpen) {
      (keyboardField === "account" ? accountRef : passwordRef).current?.focus({
        preventScroll: true,
      });
    } else if (restoreToggleFocus.current) {
      restoreToggleFocus.current = false;
      keyboardToggleRef.current?.focus({ preventScroll: true });
    }
  }, [keyboardOpen, keyboardField]);
  useLayoutEffect(() => {
    const caret = pendingCaret.current;
    if (!caret) return;
    pendingCaret.current = null;
    caret.input.focus({ preventScroll: true });
    caret.input.setSelectionRange(caret.position, caret.position);
  }, [account, password]);
  const selectKeyboardField = (field: "account" | "password") => {
    setKeyboardField(field);
    (field === "account" ? accountRef : passwordRef).current?.focus({ preventScroll: true });
  };
  const typeWithKeyboard = (action: LoginKeyboardAction) => {
    if (enteredRef.current) return;
    const input = (keyboardField === "account" ? accountRef : passwordRef).current;
    if (!input) return;
    const value = keyboardField === "account" ? account : password;
    let start = input.selectionStart ?? value.length;
    const end = input.selectionEnd ?? start;
    let text = "";
    if (action.type === "insert") text = action.text;
    if (action.type === "backspace" && start === end && start > 0) {
      const prefix = value.slice(0, start);
      const Segmenter = (
        Intl as typeof Intl & {
          Segmenter?: new (
            locale: undefined,
            options: { granularity: "grapheme" }
          ) => {
            segment: (text: string) => Iterable<{ index: number }>;
          };
        }
      ).Segmenter;
      if (Segmenter) {
        for (const segment of new Segmenter(undefined, { granularity: "grapheme" }).segment(
          prefix
        )) {
          start = segment.index;
        }
      } else {
        const characters = Array.from(prefix);
        start -= characters[characters.length - 1]?.length ?? 0;
      }
    }
    const next = action.type === "clear" ? "" : value.slice(0, start) + text + value.slice(end);
    if (keyboardField === "account" && next.length > 100) {
      setErrors(current => ({ ...current, account: "账号最多输入 100 个字符" }));
      return;
    }
    const position = action.type === "clear" ? 0 : start + text.length;
    if (next === value) {
      pendingCaret.current = null;
      input.focus({ preventScroll: true });
      input.setSelectionRange(position, position);
      return;
    }
    pendingCaret.current = { input, position };
    (keyboardField === "account" ? setAccount : setPassword)(next);
    setErrors(current => ({ ...current, [keyboardField]: undefined }));
  };
  const enter = (name: string) => {
    if (enteredRef.current) return;
    enteredRef.current = true;
    setSubmitting(true);
    setPassword("");
    onEnter(name);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (enteredRef.current) return;
    const next = {
      account: !account.trim()
        ? "请输入测试用户名或邮箱"
        : account.trim().length > 100
          ? "账号最多输入 100 个字符"
          : undefined,
      password: password.length < 6 ? "请输入至少 6 位演示密码" : undefined,
    };
    setErrors(next);
    if (next.account) {
      accountRef.current?.focus();
      return;
    }
    if (next.password) {
      passwordRef.current?.focus();
      return;
    }
    if (remember && !rememberUsername(account)) {
      onPreferenceError?.("浏览器未能记住用户名，下次可能需要重新输入。");
    }
    enter(account.trim());
  };
  return (
    <main
      className="login-page"
      data-keyboard-open={keyboardOpen}
      data-keyboard-field={keyboardField}
      onKeyDown={event => {
        if (event.key === "Escape" && keyboardOpen) {
          closeKeyboard();
        }
      }}
    >
      <div className="login-topbar">
        <a href="#login-form" className="login-brand">
          <span>MN</span>Markdown Notes
        </a>
        <button
          type="button"
          className="login-theme"
          onClick={toggleTheme}
          aria-label="切换登录页主题"
        >
          {theme === "light" ? "深色外观" : theme === "dark" ? "黑色彩虹" : "浅色外观"}
        </button>
      </div>
      <div className="login-layout">
        <section className="login-intro" aria-labelledby="login-intro-title">
          <p className="login-eyebrow">YOUR IDEAS, CONNECTED.</p>
          <h1 id="login-intro-title">
            给想法一个落脚点，
            <br />
            <em>让每一步更清晰。</em>
          </h1>
          <p className="login-intro-copy">
            从一行 Markdown 开始，把记录、分析与审核，整理成自己的工作节奏。
          </p>
        </section>
        <section className="login-card scrollbar-thin" aria-labelledby="login-title">
          <span className="login-demo-badge">界面演示 · 未接入账号服务</span>
          <h2 id="login-title">欢迎回来</h2>
          <p className="login-card-copy">准备好开始今天的记录了吗？</p>
          <form
            id="login-form"
            noValidate
            aria-busy={submitting}
            onSubmit={submit}
            onKeyDown={event => {
              if (event.key === "Enter" && (event.nativeEvent.isComposing || event.keyCode === 229))
                event.preventDefault();
            }}
          >
            <label htmlFor="demo-account">用户名或邮箱</label>
            <input
              ref={accountRef}
              id="demo-account"
              name="demo-account"
              autoComplete="off"
              inputMode={keyboardOpen ? "none" : undefined}
              onFocus={() => setKeyboardField("account")}
              autoCapitalize="none"
              spellCheck={false}
              enterKeyHint="next"
              onKeyDown={event => {
                if (
                  event.key === "Enter" &&
                  !event.nativeEvent.isComposing &&
                  event.keyCode !== 229
                ) {
                  event.preventDefault();
                  passwordRef.current?.focus();
                }
              }}
              value={account}
              maxLength={100}
              placeholder="输入任意测试用户名"
              aria-invalid={!!errors.account}
              aria-describedby="demo-account-error"
              disabled={submitting}
              onChange={event => {
                setAccount(event.target.value);
                setErrors(current => ({ ...current, account: undefined }));
              }}
            />
            <p
              id="demo-account-error"
              className="login-field-error"
              aria-live="polite"
              aria-atomic="true"
            >
              {errors.account}
            </p>
            <label htmlFor="demo-password">演示密码</label>
            <div className="login-password">
              <input
                ref={passwordRef}
                id="demo-password"
                name="demo-password"
                type={visible ? "text" : "password"}
                autoComplete="off"
                inputMode={keyboardOpen ? "none" : undefined}
                onFocus={() => setKeyboardField("password")}
                enterKeyHint="go"
                value={password}
                placeholder="至少 6 位演示密码"
                aria-invalid={!!errors.password}
                aria-describedby="demo-password-error login-demo-note"
                disabled={submitting}
                onChange={event => {
                  setPassword(event.target.value);
                  setErrors(current => ({ ...current, password: undefined }));
                }}
              />
              <button
                type="button"
                disabled={submitting}
                onMouseDown={event => event.preventDefault()}
                onClick={() => setVisible(current => !current)}
                aria-label={visible ? "隐藏演示密码" : "显示演示密码"}
                aria-pressed={visible}
              >
                {visible ? "隐藏" : "显示"}
              </button>
            </div>
            <p
              id="demo-password-error"
              className="login-field-error"
              aria-live="polite"
              aria-atomic="true"
            >
              {errors.password}
            </p>
            <div className="login-options">
              <label className="login-remember">
                <input
                  type="checkbox"
                  checked={remember}
                  disabled={submitting}
                  onChange={event => {
                    const checked = event.target.checked;
                    if (!checked && !rememberUsername("")) {
                      setPreferenceError("浏览器无法清除已保存的用户名。");
                      return;
                    }
                    setPreferenceError("");
                    setRemember(checked);
                  }}
                />
                记住用户名
              </label>
              <button
                ref={keyboardToggleRef}
                type="button"
                className="login-keyboard-toggle"
                aria-expanded={keyboardOpen}
                aria-controls={keyboardOpen ? "login-keyboard" : undefined}
                disabled={submitting}
                onClick={() => (keyboardOpen ? closeKeyboard() : setKeyboardOpen(true))}
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                  aria-hidden="true"
                >
                  <rect x="2" y="5" width="20" height="14" rx="3" />
                  <path d="M6 9h.2M10 9h.2M14 9h.2M18 9h.2M6 12h.2M10 12h.2M14 12h.2M18 12h.2M8 15h8" />
                </svg>
                {keyboardOpen ? "收起屏幕键盘" : "使用屏幕键盘"}
              </button>
            </div>
            {preferenceError && (
              <p role="alert" className="login-field-error">
                {preferenceError}
              </p>
            )}
            <p id="login-demo-note" className="login-demo-note">
              仅供演示，请勿输入真实密码。所有演示账号共用本浏览器的笔记。
            </p>
            <button className="login-submit" type="submit" disabled={submitting}>
              {submitting ? "正在进入…" : "进入工作区"}
              <span aria-hidden="true">→</span>
            </button>
            <button
              className="login-guest"
              type="button"
              disabled={submitting}
              onClick={() => enter("访客")}
            >
              跳过演示，直接体验
            </button>
          </form>
          <p className="sr-only" role="status" aria-live="polite">
            {submitting ? "正在进入工作区" : ""}
          </p>
        </section>
        {keyboardOpen && (
          <LoginKeyboard
            field={keyboardField}
            preview={
              keyboardField === "account" ? account : "•".repeat(Math.min(password.length, 24))
            }
            error={errors[keyboardField] || preferenceError}
            disabled={submitting}
            onFieldChange={selectKeyboardField}
            onInput={typeWithKeyboard}
            onNext={() => {
              if (keyboardField === "account") selectKeyboardField("password");
              else passwordRef.current?.form?.requestSubmit();
            }}
            onClose={closeKeyboard}
          />
        )}
      </div>
    </main>
  );
});
