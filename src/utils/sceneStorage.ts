/**
 * Pure TypeScript Scene Bookmark persistence & strict JSON schema validation.
 * Stores snapshots under localStorage with versioned import/export safety.
 */
import { LAB_METADATA } from '../registry/labs';

export const SCENE_STORAGE_KEY = 'mathviz-scene-bookmarks-v1';
export const SCENE_SCHEMA_VERSION = 1;

export interface SceneBookmark {
  id: string;
  name: string;
  labId: string;
  labTitle: string;
  createdAt: string;
  /** True when lab registered full fine-grained parameter/formula/geometry capture. */
  hasFullState: boolean;
  /** Arbitrary JSON-serializable state snapshot supplied by the lab's SceneBridge. */
  state: Record<string, unknown>;
}

export interface SceneExportBundle {
  app: 'math-viz-studio';
  version: number;
  exportedAt: string;
  bookmarks: SceneBookmark[];
}

const VALID_LAB_IDS = new Set(LAB_METADATA.map((l) => l.id));

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function validateBookmark(raw: unknown): { ok: true; value: SceneBookmark } | { ok: false; error: string } {
  if (!isPlainObject(raw)) {
    return { ok: false, error: '场景记录必须是对象格式' };
  }
  const { id, name, labId, labTitle, createdAt, hasFullState, state } = raw;
  if (typeof id !== 'string' || !id.trim()) {
    return { ok: false, error: '场景记录缺少有效的 id 字段' };
  }
  if (typeof name !== 'string' || !name.trim()) {
    return { ok: false, error: `场景「${id}」缺少有效的中文名称` };
  }
  if (typeof labId !== 'string' || !VALID_LAB_IDS.has(labId)) {
    return { ok: false, error: `场景「${name}」引用了未知实验 ID：${String(labId)}` };
  }
  if (typeof labTitle !== 'string' || !labTitle.trim()) {
    return { ok: false, error: `场景「${name}」缺少有效的 labTitle 字段` };
  }
  if (typeof createdAt !== 'string' || !createdAt.trim()) {
    return { ok: false, error: `场景「${name}」缺少有效的 createdAt 时间戳` };
  }
  if (typeof hasFullState !== 'boolean') {
    return { ok: false, error: `场景「${name}」的 hasFullState 字段必须为布尔值` };
  }
  if (!isPlainObject(state)) {
    return { ok: false, error: `场景「${name}」的 state 快照必须是对象` };
  }
  // Ensure JSON round-trip purity (reject functions/undefined/cycles implicitly handled before)
  return {
    ok: true,
    value: {
      id: id.trim(),
      name: name.trim().slice(0, 80),
      labId,
      labTitle,
      createdAt,
      hasFullState,
      state,
    },
  };
}

export function loadBookmarks(): SceneBookmark[] {
  try {
    const raw = window.localStorage.getItem(SCENE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const valid: SceneBookmark[] = [];
    for (const item of parsed) {
      const check = validateBookmark(item);
      if (check.ok) valid.push(check.value);
    }
    return valid;
  } catch {
    return [];
  }
}

export function saveBookmarks(list: ReadonlyArray<SceneBookmark>): void {
  try {
    window.localStorage.setItem(SCENE_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // Ignore restricted storage mode gracefully
  }
}

export function createBookmark(input: {
  name: string;
  labId: string;
  labTitle: string;
  hasFullState: boolean;
  state: Record<string, unknown>;
}): SceneBookmark {
  const safeClone = JSON.parse(JSON.stringify(input.state)) as Record<string, unknown>;
  const id = `scn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  return {
    id,
    name: input.name.trim().slice(0, 80) || `${input.labTitle} 快照`,
    labId: input.labId,
    labTitle: input.labTitle,
    createdAt: new Date().toISOString(),
    hasFullState: input.hasFullState,
    state: safeClone,
  };
}

export function addBookmarkToList(
  existing: ReadonlyArray<SceneBookmark>,
  bookmark: SceneBookmark,
): SceneBookmark[] {
  return [bookmark, ...existing.filter((b) => b.id !== bookmark.id)];
}

export function removeBookmarkFromList(
  existing: ReadonlyArray<SceneBookmark>,
  id: string,
): SceneBookmark[] {
  return existing.filter((b) => b.id !== id);
}

export function exportBookmarksJson(bookmarks: ReadonlyArray<SceneBookmark>): string {
  const bundle: SceneExportBundle = {
    app: 'math-viz-studio',
    version: SCENE_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    bookmarks: [...bookmarks],
  };
  return JSON.stringify(bundle, null, 2);
}

export function parseAndValidateImportJson(
  rawJson: string,
): { ok: true; bookmarks: SceneBookmark[] } | { ok: false; error: string } {
  if (!rawJson.trim()) {
    return { ok: false, error: '导入内容为空，请选择有效的 JSON 备份文件。' };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, error: 'JSON 语法损坏，无法解析。已保留原有收藏数据不变。' };
  }

  if (!isPlainObject(parsed)) {
    return { ok: false, error: 'JSON 根节点必须是场景备份对象（含 version 与 bookmarks）。' };
  }
  if (parsed.app !== 'math-viz-studio') {
    return { ok: false, error: '备份来源标识不匹配（期望 app: "math-viz-studio"）。' };
  }
  if (parsed.version !== SCENE_SCHEMA_VERSION) {
    return {
      ok: false,
      error: `不支持的备份版本号：${String(parsed.version)}（当前支持版本 ${SCENE_SCHEMA_VERSION}）。`,
    };
  }
  if (!Array.isArray(parsed.bookmarks)) {
    return { ok: false, error: '备份文件缺少 bookmarks 数组字段。' };
  }

  const validated: SceneBookmark[] = [];
  for (let i = 0; i < parsed.bookmarks.length; i++) {
    const res = validateBookmark(parsed.bookmarks[i]);
    if (!res.ok) {
      return { ok: false, error: `第 ${i + 1} 条记录校验失败：${res.error}` };
    }
    validated.push(res.value);
  }
  return { ok: true, bookmarks: validated };
}

export function mergeImportedBookmarks(
  existing: ReadonlyArray<SceneBookmark>,
  imported: ReadonlyArray<SceneBookmark>,
): SceneBookmark[] {
  const byId = new Map<string, SceneBookmark>();
  for (const b of existing) byId.set(b.id, b);
  for (const b of imported) byId.set(b.id, b);
  return Array.from(byId.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
