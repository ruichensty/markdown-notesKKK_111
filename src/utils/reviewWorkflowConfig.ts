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
  if (isTemplateCollection(value)) {
    const collection = validateReviewTemplates(value);
    return collection.items.find(item => item.id === collection.activeId)?.config ?? null;
  }
  return value == null ? null : validateReviewConfig(value);
}

export async function buildReviewConfig(input: ReviewConfigInput): Promise<SavedReviewConfig> {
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
    ...(input.python ? { python: { enabled: input.python.enabled, code: input.python.code } } : {}),
    version: 1,
    noteId: input.noteId,
    prompt: input.prompt,
    recheck: input.recheck,
    savedAt: Date.now(),
    rule,
  };
  validateReviewConfig(config);
  return config;
}

export async function saveReviewConfig(input: ReviewConfigInput): Promise<SavedReviewConfig> {
  const config = await buildReviewConfig(input);
  await templateLock(async () => {
    const stored = await idbGetSetting<unknown>(REVIEW_CONFIG_KEY);
    if (!isTemplateCollection(stored)) {
      await idbSetSetting(REVIEW_CONFIG_KEY, config);
      return;
    }
    const collection = validateReviewTemplates(stored);
    const active = collection.items.find(item => item.id === collection.activeId);
    if (!active) throw new Error("请先选择模板或另存为新模板");
    active.config = config;
    active.updatedAt = Math.max(Date.now(), active.updatedAt + 1);
    await writeReviewTemplates(collection);
  });
  return config;
}

export async function clearReviewConfig(): Promise<void> {
  await templateLock(async () => {
    const stored = await idbGetSetting<unknown>(REVIEW_CONFIG_KEY);
    if (!isTemplateCollection(stored)) {
      await idbSetSetting(REVIEW_CONFIG_KEY, null);
      return;
    }
    const collection = validateReviewTemplates(stored);
    collection.items = collection.items.filter(item => item.id !== collection.activeId);
    collection.activeId = null;
    await writeReviewTemplates(collection);
  });
}

export interface ReviewWorkflowTemplate {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  config: SavedReviewConfig;
}
export interface ReviewTemplateCollection {
  version: 2;
  activeId: string | null;
  items: ReviewWorkflowTemplate[];
}
const TEMPLATE_LIMIT = 20;
const MAX_TEMPLATE_CHARS = 40 * 1024 * 1024;
const isTemplateCollection = (value: unknown): boolean =>
  !!value && typeof value === "object" && "version" in value && value.version === 2;
const normalizedName = (name: string) => name.trim().toLocaleLowerCase();

export function validateReviewTemplates(value: unknown): ReviewTemplateCollection {
  if (!value || typeof value !== "object") throw new Error("工作流模板数据无效");
  const collection = value as ReviewTemplateCollection;
  if (
    collection.version !== 2 ||
    !Array.isArray(collection.items) ||
    collection.items.length > TEMPLATE_LIMIT ||
    (collection.activeId !== null && !validString(collection.activeId, 128))
  )
    throw new Error("工作流模板版本、数量或选择无效");
  const ids = new Set<string>();
  const names = new Set<string>();
  for (const item of collection.items) {
    if (
      !item ||
      !validString(item.id, 128) ||
      !item.id ||
      ids.has(item.id) ||
      !validString(item.name, 60) ||
      !item.name.trim() ||
      item.name !== item.name.trim() ||
      names.has(normalizedName(item.name)) ||
      !Number.isSafeInteger(item.createdAt) ||
      item.createdAt < 0 ||
      !Number.isSafeInteger(item.updatedAt) ||
      item.updatedAt < item.createdAt
    )
      throw new Error("模板名称、标识或时间无效");
    validateReviewConfig(item.config);
    ids.add(item.id);
    names.add(normalizedName(item.name));
  }
  if (collection.activeId !== null && !ids.has(collection.activeId))
    throw new Error("选中的工作流模板不存在");
  if (JSON.stringify(collection).length > MAX_TEMPLATE_CHARS)
    throw new Error("模板总容量超过上限，请减少记住的规则文件");
  return collection;
}

export async function loadReviewTemplates(): Promise<ReviewTemplateCollection> {
  const value = await idbGetSetting<unknown>(REVIEW_CONFIG_KEY);
  if (value == null) return { version: 2, activeId: null, items: [] };
  if (isTemplateCollection(value)) return structuredClone(validateReviewTemplates(value));
  const config = validateReviewConfig(value);
  return {
    version: 2,
    activeId: "legacy-default",
    items: [
      {
        id: "legacy-default",
        name: "默认工作流",
        createdAt: config.savedAt,
        updatedAt: config.savedAt,
        config,
      },
    ],
  };
}

let templateQueue: Promise<unknown> = Promise.resolve();
function templateLock<T>(operation: () => Promise<T>): Promise<T> {
  const run = async (): Promise<T> =>
    typeof navigator !== "undefined" && navigator.locks
      ? await navigator.locks.request(REVIEW_CONFIG_KEY, operation)
      : await operation();
  const result = templateQueue.then(run, run);
  templateQueue = result.catch(() => undefined);
  return result;
}
async function writeReviewTemplates(collection: ReviewTemplateCollection) {
  validateReviewTemplates(collection);
  await idbSetSetting(REVIEW_CONFIG_KEY, collection);
}
function checkTemplateName(collection: ReviewTemplateCollection, name: string, exceptId?: string) {
  const clean = name.trim();
  if (!clean || clean.length > 60) throw new Error("模板名称须为 1–60 个字符");
  if (
    collection.items.some(
      item => item.id !== exceptId && normalizedName(item.name) === normalizedName(clean)
    )
  )
    throw new Error("已有同名模板，请更换名称");
  return clean;
}
function requireTemplate(collection: ReviewTemplateCollection, id: string, expected?: number) {
  const item = collection.items.find(item => item.id === id);
  if (!item) throw new Error("模板已不存在，请刷新页面重新选择");
  if (expected !== undefined && item.updatedAt !== expected)
    throw new Error("模板已在其他窗口更新，请刷新后重试，当前编辑内容未覆盖原模板");
  return item;
}

export async function saveReviewTemplate(options: {
  id?: string;
  name: string;
  input: ReviewConfigInput;
  expectedUpdatedAt?: number;
}): Promise<ReviewTemplateCollection> {
  const config = await buildReviewConfig(options.input);
  return templateLock(async () => {
    const collection = await loadReviewTemplates();
    const existing = options.id
      ? requireTemplate(collection, options.id, options.expectedUpdatedAt)
      : undefined;
    const name = checkTemplateName(collection, options.name, options.id);
    if (existing) {
      existing.name = name;
      existing.config = config;
      existing.updatedAt = Math.max(Date.now(), existing.updatedAt + 1);
    } else {
      if (collection.items.length >= TEMPLATE_LIMIT)
        throw new Error("最多保存 20 个工作流模板，请先删除不需要的模板");
      const now = Date.now();
      const id =
        globalThis.crypto?.randomUUID?.() ?? `${now}-${Math.random().toString(36).slice(2)}`;
      collection.items.push({ id, name, createdAt: now, updatedAt: now, config });
      collection.activeId = id;
    }
    if (existing) collection.activeId = existing.id;
    await writeReviewTemplates(collection);
    return collection;
  });
}
export async function selectReviewTemplate(id: string | null): Promise<ReviewTemplateCollection> {
  return templateLock(async () => {
    const collection = await loadReviewTemplates();
    if (id !== null) requireTemplate(collection, id);
    collection.activeId = id;
    await writeReviewTemplates(collection);
    return collection;
  });
}
export async function renameReviewTemplate(
  id: string,
  name: string,
  expectedUpdatedAt?: number
): Promise<ReviewTemplateCollection> {
  return templateLock(async () => {
    const collection = await loadReviewTemplates();
    const item = requireTemplate(collection, id, expectedUpdatedAt);
    item.name = checkTemplateName(collection, name, id);
    item.updatedAt = Math.max(Date.now(), item.updatedAt + 1);
    await writeReviewTemplates(collection);
    return collection;
  });
}
export async function deleteReviewTemplate(
  id: string,
  expectedUpdatedAt?: number
): Promise<ReviewTemplateCollection> {
  return templateLock(async () => {
    const collection = await loadReviewTemplates();
    requireTemplate(collection, id, expectedUpdatedAt);
    collection.items = collection.items.filter(item => item.id !== id);
    if (collection.activeId === id) collection.activeId = null;
    await writeReviewTemplates(collection);
    return collection;
  });
}
