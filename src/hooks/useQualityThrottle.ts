import { useCallback, useEffect, useRef, useState } from 'react';

export interface InteractiveQualityState {
  /** True during active slider scrubbing or animation playback; drops mesh/grid density for 60fps. */
  isLowRes: boolean;
  /** Notify the hook that a slider drag or rapid parameter change occurred. */
  triggerInteraction: () => void;
}

/**
 * Throttles heavy 3D/numerical recomputation using requestAnimationFrame during interaction
 * and automatically restores full precision after settleDelayMs of inactivity.
 */
export function useInteractiveQuality(
  isAnimating = false,
  settleDelayMs = 160,
): InteractiveQualityState {
  const [isScrubbing, setIsScrubbing] = useState(false);
  const timerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);

  const triggerInteraction = useCallback(() => {
    if (rafRef.current === null) {
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = null;
        setIsScrubbing(true);
      });
    }
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setIsScrubbing(false);
    }, settleDelayMs);
  }, [settleDelayMs]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, []);

  return {
    isLowRes: isAnimating || isScrubbing,
    triggerInteraction,
  };
}
