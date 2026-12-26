import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

export interface SceneAdapter {
  captureState: () => Record<string, unknown>;
  restoreState: (state: Record<string, unknown>) => void;
}

interface PendingRestore {
  labId: string;
  state: Record<string, unknown>;
}

interface SceneBridgeContextValue {
  registerAdapter: (labId: string, adapter: SceneAdapter) => () => void;
  captureCurrentLab: (labId: string) => { hasFullState: boolean; state: Record<string, unknown> };
  queueRestore: (labId: string, state: Record<string, unknown>) => void;
  isLabRegistered: (labId: string) => boolean;
  /** Used to notify UI when adapter registration changes. */
  registeredLabId: string | null;
}

const SceneBridgeContext = createContext<SceneBridgeContextValue | null>(null);

export function SceneBridgeProvider({ children }: { children: ReactNode }) {
  const adapterRef = useRef<{ labId: string; adapter: SceneAdapter } | null>(null);
  const pendingRestoreRef = useRef<PendingRestore | null>(null);
  const [registeredLabId, setRegisteredLabId] = useState<string | null>(null);

  const registerAdapter = useCallback((labId: string, adapter: SceneAdapter) => {
    adapterRef.current = { labId, adapter };
    setRegisteredLabId(labId);

    // Consume any pending restore queued BEFORE this lazy lab mounted (zero race condition!)
    const pending = pendingRestoreRef.current;
    if (pending && pending.labId === labId) {
      pendingRestoreRef.current = null;
      // Defer one microtask/frame so initial layout effects settle cleanly before restoring
      const snapshot = pending.state;
      window.requestAnimationFrame(() => {
        if (adapterRef.current?.labId === labId) {
          adapterRef.current.adapter.restoreState(snapshot);
        }
      });
    }

    return () => {
      if (adapterRef.current?.labId === labId) {
        adapterRef.current = null;
        setRegisteredLabId((prev) => (prev === labId ? null : prev));
      }
    };
  }, []);

  const captureCurrentLab = useCallback((labId: string) => {
    const cur = adapterRef.current;
    if (cur && cur.labId === labId) {
      try {
        const state = cur.adapter.captureState();
        return { hasFullState: true, state };
      } catch {
        return { hasFullState: false, state: {} };
      }
    }
    return { hasFullState: false, state: {} };
  }, []);

  const queueRestore = useCallback((labId: string, state: Record<string, unknown>) => {
    const cur = adapterRef.current;
    if (cur && cur.labId === labId) {
      pendingRestoreRef.current = null;
      cur.adapter.restoreState(state);
      return;
    }
    pendingRestoreRef.current = { labId, state };
  }, []);

  const isLabRegistered = useCallback((labId: string) => {
    return adapterRef.current?.labId === labId;
  }, []);

  const value = useMemo(
    () => ({
      registerAdapter,
      captureCurrentLab,
      queueRestore,
      isLabRegistered,
      registeredLabId,
    }),
    [registerAdapter, captureCurrentLab, queueRestore, isLabRegistered, registeredLabId],
  );

  return <SceneBridgeContext.Provider value={value}>{children}</SceneBridgeContext.Provider>;
}

export function useSceneBridge(labId: string, adapter: SceneAdapter): void {
  const ctx = useContext(SceneBridgeContext);
  const adapterRef = useRef(adapter);
  adapterRef.current = adapter;

  useEffect(() => {
    if (!ctx) return;
    return ctx.registerAdapter(labId, {
      captureState: () => adapterRef.current.captureState(),
      restoreState: (state) => adapterRef.current.restoreState(state),
    });
  }, [ctx, labId]);
}

export function useSceneBridgeController(): SceneBridgeContextValue | null {
  return useContext(SceneBridgeContext);
}
