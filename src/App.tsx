import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Menu, Moon, RotateCcw, Sun } from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Sidebar, type SidebarHandle } from './components/Sidebar';
import { ThemeContext } from './context/ThemeContext';
import { LABS, findLabById } from './registry/labs';

const THEME_STORAGE_KEY = 'mathviz-theme';

function readInitialTheme(): boolean {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'dark') return true;
    if (saved === 'light') return false;
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  } catch {
    return false;
  }
}

function readLabIdFromHash(): string | null {
  const hash = window.location.hash;
  const match = hash.match(/^#\/lab\/([a-z0-9-]+)$/i);
  return match ? match[1] : null;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable
  );
}

export function App() {
  const [isDark, setIsDark] = useState<boolean>(readInitialTheme);
  const [activeLabId, setActiveLabId] = useState<string>(() => {
    const fromHash = readLabIdFromHash();
    return findLabById(LABS, fromHash)?.id ?? LABS[0].id;
  });
  const [resetNonce, setResetNonce] = useState(0);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const sidebarRef = useRef<SidebarHandle | null>(null);

  // Sync Tailwind dark class & localStorage
  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, isDark ? 'dark' : 'light');
    } catch {
      // Storage unavailable (e.g., restricted privacy mode)
      void 0;
    }
  }, [isDark]);

  // Keep hash URL synchronized with active lab
  useEffect(() => {
    const targetHash = `#/lab/${activeLabId}`;
    if (window.location.hash !== targetHash) {
      window.history.replaceState(null, '', targetHash);
    }
  }, [activeLabId]);

  // Handle browser back/forward hash navigation
  useEffect(() => {
    const onHashChange = () => {
      const fromHash = readLabIdFromHash();
      const matched = findLabById(LABS, fromHash);
      if (matched) {
        setActiveLabId(matched.id);
        setResetNonce(0);
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const selectLab = useCallback((id: string) => {
    setActiveLabId(id);
    setResetNonce(0);
  }, []);

  const handleResetLab = useCallback(() => {
    setResetNonce((prev) => prev + 1);
  }, []);

  const toggleTheme = useCallback(() => {
    setIsDark((prev) => !prev);
  }, []);

  // Non-intrusive global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;

      if (e.key === 'Escape' && mobileMenuOpen) {
        e.preventDefault();
        setMobileMenuOpen(false);
        return;
      }

      if (isEditableTarget(e.target)) return;

      if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        const isDesktop = window.matchMedia('(min-width: 1024px)').matches;
        if (!isDesktop && !mobileMenuOpen) {
          setMobileMenuOpen(true);
          window.requestAnimationFrame(() => {
            sidebarRef.current?.focusSearch();
          });
        } else {
          sidebarRef.current?.focusSearch();
        }
        return;
      }

      if (
        e.altKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.shiftKey &&
        (e.key === 'ArrowUp' || e.key === 'ArrowDown')
      ) {
        e.preventDefault();
        const currentIndex = LABS.findIndex((lab) => lab.id === activeLabId);
        const safeIndex = currentIndex >= 0 ? currentIndex : 0;
        const delta = e.key === 'ArrowUp' ? -1 : 1;
        const nextIndex = (safeIndex + delta + LABS.length) % LABS.length;
        selectLab(LABS[nextIndex].id);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeLabId, mobileMenuOpen, selectLab]);

  const themeValue = useMemo(() => ({ isDark, toggleTheme }), [isDark, toggleTheme]);
  const activeLab = findLabById(LABS, activeLabId) ?? LABS[0];
  const ActiveComponent = activeLab.component;

  return (
    <ThemeContext.Provider value={themeValue}>
      <div className="flex h-full w-full overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
        <Sidebar
          ref={sidebarRef}
          labs={LABS}
          activeLabId={activeLab.id}
          onSelectLab={selectLab}
          isDark={isDark}
          onToggleTheme={toggleTheme}
          mobileOpen={mobileMenuOpen}
          onCloseMobile={() => setMobileMenuOpen(false)}
        />

        <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
          {/* Top Bar */}
          <header className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2.5">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="打开实验目录"
                className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] lg:hidden"
              >
                <Menu className="h-5 w-5" />
              </button>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="truncate text-sm font-bold text-[var(--text-primary)] sm:text-base">
                    {activeLab.id === 'complex-euler-plane' ? (
                      <>
                        {activeLab.title} <span className="font-serif italic">e<sup className="text-[11px]">iθ</sup></span>
                      </>
                    ) : (
                      activeLab.title
                    )}
                  </h1>
                  <span className="shrink-0 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent-text)]">
                    {activeLab.category}
                  </span>
                </div>
                <p className="hidden truncate text-[11px] text-[var(--text-muted)] sm:block">
                  {activeLab.summary}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <div className="hidden items-center gap-1.5 md:flex">
                {activeLab.tags.slice(0, 3).map((tag) => (
                  <span
                    key={tag}
                    className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[10px] text-[var(--text-secondary)]"
                  >
                    {tag}
                  </span>
                ))}
              </div>
              <button
                type="button"
                onClick={handleResetLab}
                aria-label="重置当前实验"
                title="重置当前实验参数与视角"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">重置实验</span>
              </button>
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={isDark ? '切换浅色主题' : '切换深色主题'}
                title={isDark ? '切换浅色主题' : '切换深色主题'}
                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-1.5 text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>
            </div>
          </header>

          {/* Lab Stage */}
          <div className="min-h-0 flex-1 overflow-y-auto lg:overflow-hidden">
            <ErrorBoundary resetKey={`${activeLab.id}-${resetNonce}`}>
              <Suspense
                fallback={
                  <div className="flex h-full min-h-[320px] items-center justify-center text-sm text-[var(--text-muted)]">
                    正在加载实验模块…
                  </div>
                }
              >
                <ActiveComponent key={`${activeLab.id}-${resetNonce}`} />
              </Suspense>
            </ErrorBoundary>
          </div>
        </main>
      </div>
    </ThemeContext.Provider>
  );
}

export default App;
