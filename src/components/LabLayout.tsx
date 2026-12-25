import type { ReactNode } from 'react';
import { Lightbulb, SlidersHorizontal, Sigma } from 'lucide-react';

interface LabLayoutProps {
  canvas: ReactNode;
  controls: ReactNode;
  formulas: ReactNode;
  intuition: ReactNode;
}

export function LabLayout({ canvas, controls, formulas, intuition }: LabLayoutProps) {
  return (
    <div className="grid min-h-full flex-1 grid-cols-1 gap-4 p-4 lg:h-full lg:min-h-0 lg:grid-cols-[minmax(0,1fr)_380px]">
      {/* Canvas Main Stage */}
      <div className="flex min-h-[420px] min-w-0 flex-col overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--canvas-frame)] shadow-sm lg:min-h-0">
        {canvas}
      </div>

      {/* Inspector Panel */}
      <div className="flex min-h-0 min-w-0 flex-col gap-3 pr-0.5 lg:overflow-y-auto">
        <section className="min-w-0 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-sm">
          <header className="mb-3 flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
            <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span>参数控制</span>
          </header>
          <div className="min-w-0 space-y-3.5">{controls}</div>
        </section>

        <section className="min-w-0 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-sm">
          <header className="mb-2.5 flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
            <Sigma className="h-3.5 w-3.5 text-violet-500" />
            <span>动态公式</span>
          </header>
          <div className="min-w-0 space-y-2.5 text-sm text-[var(--text-primary)]">{formulas}</div>
        </section>

        <section className="min-w-0 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-sm">
          <header className="mb-2 flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
            <Lightbulb className="h-3.5 w-3.5 text-amber-500" />
            <span>直觉解析</span>
          </header>
          <div className="min-w-0 space-y-1.5 text-xs leading-relaxed text-[var(--text-secondary)]">
            {intuition}
          </div>
        </section>
      </div>
    </div>
  );
}
