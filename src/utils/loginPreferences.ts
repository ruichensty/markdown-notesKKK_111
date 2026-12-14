const USERNAME_KEY = "markdown-notes-demo-username";
const SKIP_LOGIN_KEY = "markdown-notes-skip-demo-login";

export function getRememberedUsername(): string {
  try {
    const name = localStorage.getItem(USERNAME_KEY)?.trim();
    return name && name.length <= 100 ? name : "";
  } catch {
    return "";
  }
}

export function shouldShowDemoLogin(): boolean {
  try {
    return localStorage.getItem(SKIP_LOGIN_KEY) !== "true";
  } catch {
    return true;
  }
}

function savePreference(key: string, value: string | null): boolean {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export const rememberUsername = (name: string) => savePreference(USERNAME_KEY, name.trim() || null);
export const setShowDemoLogin = (show: boolean) =>
  savePreference(SKIP_LOGIN_KEY, show ? null : "true");
