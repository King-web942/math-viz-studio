import { useRef, useState } from 'react';
import { Bookmark, Download, FolderOpen, Trash2, Upload, X } from 'lucide-react';
import {
  addBookmarkToList,
  createBookmark,
  exportBookmarksJson,
  loadBookmarks,
  mergeImportedBookmarks,
  parseAndValidateImportJson,
  removeBookmarkFromList,
  saveBookmarks,
  type SceneBookmark,
} from '../utils/sceneStorage';

interface SceneBookmarkModalProps {
  open: boolean;
  onClose: () => void;
  activeLabId: string;
  activeLabTitle: string;
  hasFullBridge: boolean;
  captureCurrentState: () => { hasFullState: boolean; state: Record<string, unknown> };
  onRestoreBookmark: (bookmark: SceneBookmark) => void;
}

export function SceneBookmarkModal({
  open,
  onClose,
  activeLabId,
  activeLabTitle,
  hasFullBridge,
  captureCurrentState,
  onRestoreBookmark,
}: SceneBookmarkModalProps) {
  const [bookmarks, setBookmarks] = useState<SceneBookmark[]>(() => loadBookmarks());
  const [nameInput, setNameInput] = useState('');
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  const persist = (next: SceneBookmark[]) => {
    setBookmarks(next);
    saveBookmarks(next);
  };

  const handleSave = () => {
    const { hasFullState, state } = captureCurrentState();
    const bm = createBookmark({
      name: nameInput || `${activeLabTitle} 场景`,
      labId: activeLabId,
      labTitle: activeLabTitle,
      hasFullState,
      state,
    });
    persist(addBookmarkToList(bookmarks, bm));
    setNameInput('');
    setFeedback({
      kind: 'ok',
      text: hasFullState
        ? `已保存「${bm.name}」（含完整参数与几何图元快照）`
        : `已保存「${bm.name}」（仅记录实验入口，未含细粒度滑块参数）`,
    });
  };

  const handleDelete = (id: string) => {
    persist(removeBookmarkFromList(bookmarks, id));
    setFeedback({ kind: 'ok', text: '已删除该收藏场景。' });
  };

  const handleExportJson = () => {
    const json = exportBookmarksJson(bookmarks);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `MathViz_场景收藏_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setFeedback({ kind: 'ok', text: `已导出 ${bookmarks.length} 条场景收藏为 JSON 文件。` });
  };

  const handleImportFile = async (file: File) => {
    try {
      const text = await file.text();
      const result = parseAndValidateImportJson(text);
      if (!result.ok) {
        setFeedback({ kind: 'err', text: result.error });
        return;
      }
      const merged = mergeImportedBookmarks(bookmarks, result.bookmarks);
      persist(merged);
      setFeedback({
        kind: 'ok',
        text: `成功导入 ${result.bookmarks.length} 条场景收藏，当前共 ${merged.length} 条。`,
      });
    } catch {
      setFeedback({ kind: 'err', text: '读取导入文件失败，原有收藏未被修改。' });
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="我的场景收藏夹"
        className="flex max-h-[85vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xl"
      >
        <header className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Bookmark className="h-4 w-4 text-[var(--accent)]" />
            <h2 className="text-sm font-bold text-[var(--text-primary)]">我的场景收藏夹</h2>
            <span className="rounded-full bg-[var(--bg-elevated)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
              {bookmarks.length} 条
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭收藏夹"
            className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="space-y-4 overflow-y-auto p-5 text-xs">
          {/* Save current scene */}
          <div className="space-y-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[var(--text-primary)]">保存当前实验：{activeLabTitle}</span>
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                hasFullBridge
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : 'bg-amber-500/15 text-amber-800 dark:text-amber-200'
              }`}>
                {hasFullBridge ? '支持完整参数还原' : '仅保存实验入口'}
              </span>
            </div>
            {!hasFullBridge && (
              <p className="text-[11px] text-amber-700 dark:text-amber-300">
                提示：当前实验尚未接入细粒度参数快照，收藏后仅记录并跳转回该实验页面。
              </p>
            )}
            <div className="flex gap-2">
              <input
                type="text"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSave();
                }}
                placeholder="输入场景名称（如：椭圆蒙日圆演示）"
                className="min-w-0 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
              />
              <button
                type="button"
                onClick={handleSave}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-white hover:opacity-90"
              >
                <Bookmark className="h-3.5 w-3.5" />
                保存场景
              </button>
            </div>
          </div>

          {feedback && (
            <div
              role={feedback.kind === 'err' ? 'alert' : 'status'}
              className={`rounded-lg border px-3 py-2 text-[11px] font-medium ${
                feedback.kind === 'ok'
                  ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300'
              }`}
            >
              {feedback.text}
            </div>
          )}

          {/* Import / Export JSON */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportJson}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <Download className="h-3.5 w-3.5" />
              导出 JSON 备份
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <Upload className="h-3.5 w-3.5" />
              导入 JSON 恢复
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void handleImportFile(f);
              }}
            />
          </div>

          {/* Saved list */}
          {bookmarks.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--border-strong)] px-4 py-8 text-center text-[var(--text-muted)]">
              暂无收藏场景，点击上方「保存场景」留下当前参数与作图进度。
            </div>
          ) : (
            <ul className="space-y-2">
              {bookmarks.map((bm) => (
                <li
                  key={bm.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3.5 py-2.5"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate font-semibold text-[var(--text-primary)]">{bm.name}</span>
                      {!bm.hasFullState && (
                        <span className="shrink-0 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-700 dark:text-amber-300">
                          仅入口
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 truncate text-[11px] text-[var(--text-muted)]">
                      {bm.labTitle} · {new Date(bm.createdAt).toLocaleString('zh-CN')}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        onRestoreBookmark(bm);
                        onClose();
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--accent-text)] hover:opacity-90"
                    >
                      <FolderOpen className="h-3 w-3" />
                      读取恢复
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(bm.id)}
                      aria-label={`删除 ${bm.name}`}
                      className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-rose-500/10 hover:text-rose-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
