import { forwardRef, useImperativeHandle, useMemo, useRef, useState, type RefObject } from 'react';
import {
  Box,
  ChevronDown,
  ChevronRight,
  Compass,
  Moon,
  Search,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import {
  LAB_CATEGORIES,
  filterLabs,
  groupLabsByCategory,
  type LabCategory,
  type LabMetadata,
} from '../registry/labs';

export interface SidebarHandle {
  focusSearch: () => void;
}

interface SidebarProps {
  labs: readonly LabMetadata[];
  activeLabId: string;
  onSelectLab: (id: string) => void;
  isDark: boolean;
  onToggleTheme: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export const Sidebar = forwardRef<SidebarHandle, SidebarProps>(function Sidebar(
  {
    labs,
    activeLabId,
    onSelectLab,
    isDark,
    onToggleTheme,
    mobileOpen,
    onCloseMobile,
  },
  ref,
) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<LabCategory | '全部'>('全部');
  const [collapsed, setCollapsed] = useState<Partial<Record<LabCategory, boolean>>>({});
  const desktopSearchRef = useRef<HTMLInputElement | null>(null);
  const mobileSearchRef = useRef<HTMLInputElement | null>(null);

  useImperativeHandle(ref, () => ({
    focusSearch: () => {
      const isDesktop =
        typeof window !== 'undefined' && window.matchMedia('(min-width: 1024px)').matches;
      const target = isDesktop ? desktopSearchRef.current : mobileSearchRef.current;
      target?.focus();
      target?.select();
    },
  }));

  const filtered = useMemo(
    () => filterLabs(labs, searchQuery, selectedCategory),
    [labs, searchQuery, selectedCategory],
  );

  const groups = useMemo(() => groupLabsByCategory(filtered), [filtered]);

  const toggleGroup = (category: LabCategory) => {
    setCollapsed((prev) => ({ ...prev, [category]: !prev[category] }));
  };

  const renderSidebarContent = (searchRef: RefObject<HTMLInputElement | null>) => (
    <aside className="flex h-full w-72 shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-surface)]">
      {/* Brand */}
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3.5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--accent)] text-white shadow-sm">
            <Compass className="h-4 w-4" />
          </div>
          <div>
            <div className="text-sm font-bold tracking-tight text-[var(--text-primary)]">
              MathViz Studio
            </div>
            <div className="text-[11px] text-[var(--text-muted)]">
              全学段数学交互可视化
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="关闭侧边导航"
          className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] lg:hidden"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Search & Category Filters */}
      <div className="space-y-2.5 border-b border-[var(--border-subtle)] p-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            ref={searchRef}
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
                if (searchQuery) {
                  e.stopPropagation();
                  setSearchQuery('');
                } else {
                  e.currentTarget.blur();
                }
              }
            }}
            placeholder="搜索实验名称、知识点..."
            aria-label="搜索实验"
            className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] py-1.5 pl-8 pr-8 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="清空搜索"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : (
            <kbd
              title="按 / 聚焦搜索"
              className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px] leading-none text-[var(--text-muted)]"
            >
              /
            </kbd>
          )}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(['全部', ...LAB_CATEGORIES] as const).map((cat) => {
            const active = selectedCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`rounded-md px-2 py-1 text-[11px] font-medium transition ${
                  active
                    ? 'bg-[var(--accent)] text-white shadow-sm'
                    : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>
      </div>

      {/* Lab Groups */}
      <nav className="flex-1 overflow-y-auto px-2.5 py-3" aria-label="实验目录">
        {groups.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[var(--border-strong)] px-3 py-6 text-center text-xs text-[var(--text-muted)]">
            当前筛选条件下暂无已上线实验
          </div>
        ) : (
          <div className="space-y-3">
            {groups.map(({ category, items }) => {
              const isCollapsed = Boolean(collapsed[category]);
              return (
                <section key={category}>
                  <button
                    type="button"
                    onClick={() => toggleGroup(category)}
                    className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                  >
                    <span className="flex items-center gap-1.5">
                      {isCollapsed ? (
                        <ChevronRight className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                      {category}
                    </span>
                    <span className="rounded-full bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[10px] tabular-nums">
                      {items.length}
                    </span>
                  </button>

                  {!isCollapsed && (
                    <ul className="mt-1 space-y-1">
                      {items.map((lab) => {
                        const isActive = lab.id === activeLabId;
                        return (
                          <li key={lab.id}>
                            <button
                              type="button"
                              onClick={() => {
                                onSelectLab(lab.id);
                                onCloseMobile();
                              }}
                              className={`group flex w-full flex-col gap-1 rounded-xl border px-3 py-2.5 text-left transition ${
                                isActive
                                  ? 'border-[var(--accent)]/40 bg-[var(--accent-soft)] text-[var(--accent-text)]'
                                  : 'border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-semibold leading-snug">
                                  {lab.id === 'complex-euler-plane' ? (
                                    <>
                                      {lab.title} <span className="font-serif italic">e<sup className="text-[9px]">iθ</sup></span>
                                    </>
                                  ) : (
                                    lab.title
                                  )}
                                </span>
                                <span
                                  className={`inline-flex shrink-0 items-center gap-0.5 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                                    lab.engine === '3d'
                                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                      : 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                                  }`}
                                >
                                  {lab.engine === '3d' && <Box className="h-2.5 w-2.5" />}
                                  {lab.engine.toUpperCase()}
                                </span>
                              </div>
                              <div className="flex flex-wrap gap-1">
                                {lab.tags.slice(0, 3).map((tag) => (
                                  <span
                                    key={tag}
                                    className="text-[10px] text-[var(--text-muted)]"
                                  >
                                    #{tag}
                                  </span>
                                ))}
                              </div>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </nav>

      {/* Footer */}
      <div
        className="flex items-center justify-between border-t border-[var(--border-subtle)] px-3.5 py-2.5"
        title="快捷键：/ 搜索实验 · Alt+↑/↓ 切换上下实验 · Esc 关闭菜单"
      >
        <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
          <Sparkles className="h-3 w-3 text-emerald-500" />
          <span>{labs.length} 个实验 · 本地离线渲染</span>
        </div>
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={isDark ? '切换为浅色主题' : '切换为深色主题'}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          {isDark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          {isDark ? '浅色' : '深色'}
        </button>
      </div>
    </aside>
  );

  return (
    <>
      <div className="hidden h-full lg:block">{renderSidebarContent(desktopSearchRef)}</div>
      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-[1px]"
            onClick={onCloseMobile}
          />
          <div className="relative z-10 h-full shadow-2xl">
            {renderSidebarContent(mobileSearchRef)}
          </div>
        </div>
      )}
    </>
  );
});
