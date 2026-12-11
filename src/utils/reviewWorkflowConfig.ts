import { idbGetSetting, idbSetSetting } from "@/storage/libraryStorage";
import { validPythonStep, type PythonStepConfig } from "./pythonRunner";

export const REVIEW_CONFIG_KEY = "review-workflow-config-v1";
const MAX_FILE = 20 * 1024 * 1024;
const CHUNK = 1024 * 1024;
const EXTENSIONS = ["md", "markdown", "txt", "pdf", "doc", "docx"];

interface SavedRule {
  name: string;
  type: string;
  size: number;
  lastModified: number;
  chunks?: string[];
}
export interface SavedReviewConfig {
  python?: PythonStepConfig;
  version: 1;
  noteId: string;
  prompt: string;
  recheck: boolean;
  savedAt: number;
  rule: SavedRule | null;
}
export interface ReviewConfigInput {
  python?: PythonStepConfig;
  noteId: string;
  prompt: string;
  recheck: boolean;
  rules: File | null;
  rememberRules: boolean;
}

function validString(value: unknown, max: number): value is string {
  return typeof value === "string" && value.length <= max;
}

export function validateReviewConfig(value: unknown): SavedReviewConfig {
  if (!value || typeof value !== "object") throw new Error("工作流配置格式无效");
  const config = value as SavedReviewConfig;
  if (config.python !== undefined && !validPythonStep(config.python))
    throw new Error("Python 节点配置无效");
  if (
    config.version !== 1 ||
    !validString(config.noteId, 4096) ||
    !validString(config.prompt, 20000) ||
    !config.prompt.trim() ||
    typeof config.recheck !== "boolean" ||
    !Number.isSafeInteger(config.savedAt) ||
    config.savedAt < 0
  )
    throw new Error("工作流配置版本或字段无效");
  if (config.rule !== null) {
    const rule = config.rule;
    if (
      !rule ||
      !validString(rule.name, 1024) ||
      !EXTENSIONS.includes(rule.name.split(".").pop()?.toLowerCase() ?? "") ||
      !validString(rule.type, 256) ||
      !Number.isSafeInteger(rule.size) ||
      rule.size <= 0 ||
      rule.size > MAX_FILE ||
      !Number.isSafeInteger(rule.lastModified) ||
      rule.lastModified < 0
    )
      throw new Error("已保存的规则文件信息无效");
    if (rule.chunks !== undefined) {
      if (
        !Array.isArray(rule.chunks) ||
        !rule.chunks.length ||
        rule.chunks.length > 27 ||
        !rule.chunks.every(
          (chunk, index) =>
            validString(chunk, CHUNK) &&
            chunk.length > 0 &&
            chunk.length % 4 === 0 &&
            /^[A-Za-z0-9+/]*={0,2}$/.test(chunk) &&
            (index === rule.chunks!.length - 1 || (chunk.length === CHUNK && !chunk.includes("=")))
        )
      )
        throw new Error("已保存的规则文件内容无效");
      const encoded = rule.chunks.join("");
      const size =
        (encoded.length / 4) * 3 - (encoded.endsWith("==") ? 2 : encoded.endsWith("=") ? 1 : 0);
      if (size !== rule.size) throw new Error("已保存的规则文件大小不匹配");
    }
  }
  return config;
}

export function restoreReviewRule(config: SavedReviewConfig): File | null {
  const rule = config.rule;
  if (!rule?.chunks) return null;
  const parts = rule.chunks.map(chunk => {
    const decoded = atob(chunk);
    const bytes = new Uint8Array(decoded.length);
    for (let i = 0; i < decoded.length; i++) bytes[i] = decoded.charCodeAt(i);
    return bytes;
  });
  return new File(parts, rule.name, { type: rule.type, lastModified: rule.lastModified });
}

export async function loadReviewConfig(): Promise<SavedReviewConfig | null> {
  const value = await idbGetSetting<unknown>(REVIEW_CONFIG_KEY);
  return value == null ? null : validateReviewConfig(value);
}

export async function saveReviewConfig(input: ReviewConfigInput): Promise<SavedReviewConfig> {
  const { rules } = input;
  let rule: SavedRule | null = null;
  if (rules) {
    if (!rules.size || rules.size > MAX_FILE) throw new Error("规则文件须非空且不超过 20 MB");
    rule = {
      name: rules.name,
      type: rules.type,
      size: rules.size,
      lastModified: rules.lastModified,
    };
    if (input.rememberRules) {
      const encoded = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
        reader.onerror = () => reject(new Error("无法读取规则文件，请重新选择"));
        reader.readAsDataURL(rules);
      });
      rule.chunks = [];
      for (let offset = 0; offset < encoded.length; offset += CHUNK)
        rule.chunks.push(encoded.slice(offset, offset + CHUNK));
    }
  }
  const config: SavedReviewConfig = {
    ...(input.python ? { python: { ...input.python } } : {}),
    version: 1,
    noteId: input.noteId,
    prompt: input.prompt,
    recheck: input.recheck,
    savedAt: Date.now(),
    rule,
  };
  validateReviewConfig(config);
  await idbSetSetting(REVIEW_CONFIG_KEY, config);
  return config;
}

export async function clearReviewConfig(): Promise<void> {
  await idbSetSetting(REVIEW_CONFIG_KEY, null);
}
