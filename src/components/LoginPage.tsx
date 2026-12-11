import { memo, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { useTheme } from "@context";
import { LoginKeyboard, type LoginKeyboardAction } from "./LoginKeyboard";

export const LoginPage = memo(function LoginPage({
  onEnter,
}: {
  onEnter: (account: string) => void;
}) {
  const { theme, toggleTheme } = useTheme();
  const [account, setAccount] = useState("");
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
    enter(account.trim());
  };
  return (
    <main className="login-page">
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
          {theme === "light" ? "深色外观" : "浅色外观"}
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
          <div className="login-workspace-preview" aria-hidden="true">
            <div className="login-preview-header">
              <span>我的工作区</span>
              <span>LOCAL FIRST</span>
            </div>
            <div className="login-preview-tabs">
              <span>笔记</span>
              <span>AI 对话</span>
              <span>审核工作流</span>
            </div>
            <div className="login-preview-body">
              <span className="login-preview-marker">#</span>
              <div>
                <strong>把零散的想法，写成下一步</strong>
                <p>记录灵感，保留推敲的过程。</p>
                <div className="login-preview-line" />
                <div className="login-preview-line login-preview-line--short" />
                <p className="login-preview-task">✓ 整理笔记 · ✓ 核对规则 · ○ 生成报告</p>
              </div>
            </div>
          </div>
          <ul className="login-features">
            <li>
              <strong>专注书写</strong>
              <span>Markdown 编辑与实时预览</span>
            </li>
            <li>
              <strong>连接思考</strong>
              <span>选区分析与 AI 对话</span>
            </li>
            <li>
              <strong>有据可查</strong>
              <span>规则确认、审核与历史追溯</span>
            </li>
          </ul>
        </section>
        <section className="login-card" aria-labelledby="login-title">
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
                placeholder="至少 6 位，仅用于界面演示"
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
            <button
              ref={keyboardToggleRef}
              type="button"
              className="login-keyboard-toggle"
              aria-expanded={keyboardOpen}
              aria-controls={keyboardOpen ? "login-keyboard" : undefined}
              disabled={submitting}
              onClick={() => setKeyboardOpen(value => !value)}
            >
              {keyboardOpen ? "收起屏幕键盘" : "使用屏幕键盘"}
            </button>
            {keyboardOpen && (
              <LoginKeyboard
                field={keyboardField}
                disabled={submitting}
                onFieldChange={selectKeyboardField}
                onInput={typeWithKeyboard}
                onNext={() => {
                  if (keyboardField === "account") selectKeyboardField("password");
                  else passwordRef.current?.form?.requestSubmit();
                }}
                onClose={() => {
                  setKeyboardOpen(false);
                  keyboardToggleRef.current?.focus();
                }}
              />
            )}
            <p id="login-demo-note" className="login-demo-note">
              请使用测试信息。此页面仅演示交互，不验证账号，不发送或保存密码，也不提供数据隔离。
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
          <div className="login-storage-note">
            <span aria-hidden="true">◈</span>
            <p>笔记仍保存在当前浏览器中。演示账号之间使用同一份本地数据，重要内容请定期备份。</p>
          </div>
        </section>
      </div>
      <footer className="login-footer">
        <span>Markdown Notes</span>
        <span>记录 · 思考 · 形成自己的答案</span>
      </footer>
    </main>
  );
});
