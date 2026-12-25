import { useMemo } from 'react';
import katex from 'katex';

interface MathFormulaProps {
  latex: string;
  displayMode?: boolean;
  className?: string;
}

export function MathFormula({
  latex,
  displayMode = false,
  className = '',
}: MathFormulaProps) {
  const html = useMemo(() => {
    try {
      return katex.renderToString(latex, {
        displayMode,
        throwOnError: true,
        strict: 'ignore',
        output: 'html',
      });
    } catch {
      return '';
    }
  }, [latex, displayMode]);

  if (!html) {
    return (
      <code
        className={`inline-block max-w-full overflow-x-auto align-middle font-mono text-xs text-[var(--text-secondary)] ${className}`}
      >
        {latex}
      </code>
    );
  }

  if (displayMode) {
    return (
      <div
        className={`math-formula-block max-w-full overflow-x-auto overflow-y-hidden ${className}`}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    );
  }

  return (
    <span
      className={`math-formula-inline inline-block max-w-full overflow-x-auto overflow-y-hidden align-middle ${className}`}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
