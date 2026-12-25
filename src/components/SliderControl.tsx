interface SliderControlProps {
  id: string;
  label: string;
  symbol?: string;
  value: number;
  min: number;
  max: number;
  step: number;
  valueLabel: string;
  accentColor?: string;
  onChange: (value: number) => void;
  minLabel?: string;
  maxLabel?: string;
}

export function SliderControl({
  id,
  label,
  symbol,
  value,
  min,
  max,
  step,
  valueLabel,
  accentColor,
  onChange,
  minLabel,
  maxLabel,
}: SliderControlProps) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-xs">
        <label
          htmlFor={id}
          className="flex items-center gap-1.5 font-medium text-[var(--text-secondary)]"
        >
          {accentColor && (
            <span
              className="inline-block h-2 w-2 rounded-full"
              style={{ backgroundColor: accentColor }}
            />
          )}
          <span>{label}</span>
          {symbol && (
            <span className="font-mono text-[11px] text-[var(--text-muted)]">
              ({symbol})
            </span>
          )}
        </label>
        <span className="rounded-md bg-[var(--bg-elevated)] px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--text-primary)] tabular-nums border border-[var(--border-subtle)]">
          {valueLabel}
        </span>
      </div>
      <input
        id={id}
        type="range"
        className="math-slider"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
      />
      {(minLabel || maxLabel) && (
        <div className="flex justify-between text-[10px] text-[var(--text-muted)] font-mono">
          <span>{minLabel ?? min}</span>
          <span>{maxLabel ?? max}</span>
        </div>
      )}
    </div>
  );
}
