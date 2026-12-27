import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Grid3X3, RotateCcw } from 'lucide-react';
import { registerWebGLCapturer } from '../../utils/exportPng';
import { disposeObject3D, disposeSceneResources } from './dispose';
import { create3DAxisLabelSprite } from './labelSprite';

export interface Scene3DContext {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  controls: OrbitControls;
  userRoot: THREE.Group;
}

export interface Scene3DHandle {
  resetCamera: () => void;
  capturePngDataUrl: () => { dataUrl: string; width: number; height: number } | null;
}

interface Scene3DProps {
  isDark: boolean;
  initialCameraPosition?: [number, number, number];
  initialTarget?: [number, number, number];
  showGrid?: boolean;
  showAxes?: boolean;
  toolbarExtra?: ReactNode;
  onMountScene?: (ctx: Scene3DContext) => (() => void) | void;
  onFrame?: (ctx: Scene3DContext, deltaSeconds: number) => void;
  className?: string;
}

function buildHelpersGroup(isDark: boolean, showGrid: boolean, showAxes: boolean): THREE.Group {
  const group = new THREE.Group();
  group.name = '__scene3d_helpers__';

  if (showGrid) {
    const majorColor = isDark ? 0x334155 : 0xcbd5e1;
    const minorColor = isDark ? 0x1e293b : 0xe2e8f0;
    const grid = new THREE.GridHelper(5.6, 14, majorColor, minorColor);
    grid.position.y = -1.32;
    group.add(grid);
  }

  if (showAxes) {
    const len = 2.05;
    const origin = new THREE.Vector3(0, 0, 0);
    const xArrow = new THREE.ArrowHelper(new THREE.Vector3(1, 0, 0), origin, len, 0xef4444, 0.16, 0.09);
    const yArrow = new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), origin, len, 0x10b981, 0.16, 0.09);
    const zArrow = new THREE.ArrowHelper(new THREE.Vector3(0, 0, 1), origin, len, 0x3b82f6, 0.16, 0.09);
    group.add(xArrow, yArrow, zArrow);

    const halo = isDark ? 'rgba(11,18,32,0.92)' : 'rgba(244,247,251,0.92)';
    const lx = create3DAxisLabelSprite('X', { color: isDark ? '#fca5a5' : '#dc2626', haloColor: halo });
    lx.position.set(len + 0.24, 0, 0);
    const ly = create3DAxisLabelSprite('Y', { color: isDark ? '#6ee7b7' : '#059669', haloColor: halo });
    ly.position.set(0, len + 0.24, 0);
    const lz = create3DAxisLabelSprite('Z', { color: isDark ? '#93c5fd' : '#2563eb', haloColor: halo });
    lz.position.set(0, 0, len + 0.24);
    group.add(lx, ly, lz);
  }

  return group;
}

export const Scene3D = forwardRef<Scene3DHandle, Scene3DProps>(function Scene3D(
  {
    isDark,
    initialCameraPosition = [4.2, 3.1, 4.6],
    initialTarget = [0, 0, 0],
    showGrid: initialShowGrid = true,
    showAxes = true,
    toolbarExtra,
    onMountScene,
    onFrame,
    className = '',
  },
  ref,
) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const contextRef = useRef<Scene3DContext | null>(null);
  const helpersRef = useRef<THREE.Group | null>(null);
  const onMountRef = useRef(onMountScene);
  onMountRef.current = onMountScene;
  const onFrameRef = useRef(onFrame);
  onFrameRef.current = onFrame;

  const camPosRef = useRef(initialCameraPosition);
  camPosRef.current = initialCameraPosition;
  const targetRef = useRef(initialTarget);
  targetRef.current = initialTarget;

  const [showGrid, setShowGrid] = useState(initialShowGrid);
  const [contextLost, setContextLost] = useState(false);

  useImperativeHandle(ref, () => ({
    resetCamera: () => {
      const ctx = contextRef.current;
      if (!ctx) return;
      ctx.camera.position.set(...camPosRef.current);
      ctx.controls.target.set(...targetRef.current);
      ctx.controls.update();
    },
    capturePngDataUrl: () => {
      const ctx = contextRef.current;
      if (!ctx) return null;
      ctx.controls.update();
      ctx.renderer.render(ctx.scene, ctx.camera);
      return {
        dataUrl: ctx.renderer.domElement.toDataURL('image/png'),
        width: ctx.renderer.domElement.width,
        height: ctx.renderer.domElement.height,
      };
    },
  }));

  // Initialize Three.js WebGL scene once on mount & strictly dispose on unmount
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(isDark ? 0x0b1220 : 0xf4f7fb);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
    camera.position.set(...camPosRef.current);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.localClippingEnabled = true;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    container.appendChild(renderer.domElement);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const handleContextRestored = () => {
      setContextLost(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.minDistance = 2.0;
    controls.maxDistance = 14.0;
    controls.target.set(...targetRef.current);
    controls.update();

    // Balanced studio lighting
    const hemi = new THREE.HemisphereLight(0xffffff, isDark ? 0x1e293b : 0xcbd5e1, 1.05);
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.2);
    keyLight.position.set(5, 8, 6);
    const fillLight = new THREE.DirectionalLight(0x93c5fd, 0.5);
    fillLight.position.set(-5, -2, -4);
    scene.add(hemi, keyLight, fillLight);

    const helpers = buildHelpersGroup(isDark, showGrid, showAxes);
    helpersRef.current = helpers;
    scene.add(helpers);

    const userRoot = new THREE.Group();
    userRoot.name = '__scene3d_user_root__';
    scene.add(userRoot);

    const sceneCtx: Scene3DContext = { scene, camera, renderer, controls, userRoot };
    contextRef.current = sceneCtx;

    const cleanupUser = onMountRef.current?.(sceneCtx);

    const unregisterCapture = registerWebGLCapturer(() => {
      const cur = contextRef.current;
      if (!cur) return null;
      cur.controls.update();
      cur.renderer.render(cur.scene, cur.camera);
      return {
        dataUrl: cur.renderer.domElement.toDataURL('image/png'),
        width: cur.renderer.domElement.width,
        height: cur.renderer.domElement.height,
        domElement: cur.renderer.domElement,
      };
    });

    const observer = new ResizeObserver(() => {
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(w, h);
      renderer.render(scene, camera);
    });
    observer.observe(container);

    let disposed = false;
    let rafId = 0;
    let lastTime = performance.now();
    const animate = (now: number) => {
      if (disposed) return;
      rafId = window.requestAnimationFrame(animate);
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      onFrameRef.current?.(sceneCtx, dt);
      controls.update();
      renderer.render(scene, camera);
    };
    rafId = window.requestAnimationFrame(animate);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      observer.disconnect();
      unregisterCapture();
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
      if (typeof cleanupUser === 'function') {
        cleanupUser();
      }
      disposeSceneResources(renderer, scene, controls);
      contextRef.current = null;
      helpersRef.current = null;
    };
    // Theme & helpers update via dedicated effect below so WebGL context is never recreated needlessly
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update background & helper colors cleanly without rebuilding WebGL context
  useEffect(() => {
    const ctx = contextRef.current;
    if (!ctx) return;

    ctx.scene.background = new THREE.Color(isDark ? 0x0b1220 : 0xf4f7fb);

    if (helpersRef.current) {
      ctx.scene.remove(helpersRef.current);
      disposeObject3D(helpersRef.current);
    }
    const nextHelpers = buildHelpersGroup(isDark, showGrid, showAxes);
    helpersRef.current = nextHelpers;
    ctx.scene.add(nextHelpers);
  }, [isDark, showGrid, showAxes]);

  return (
    <div ref={containerRef} className={`relative h-full w-full overflow-hidden ${className}`}>
      {contextLost && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-[var(--bg-surface)]/95 p-6 text-center">
          <div className="space-y-2">
            <p className="text-sm font-semibold text-[var(--text-primary)]">
              WebGL 渲染上下文已暂停
            </p>
            <p className="text-xs text-[var(--text-secondary)]">
              请尝试切换回其他实验再重新进入，或刷新页面恢复 3D 画布。
            </p>
          </div>
        </div>
      )}

      <div className="pointer-events-auto absolute right-3 top-3 z-10 flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/90 p-1 shadow-sm backdrop-blur-sm">
        {toolbarExtra}
        <button
          type="button"
          onClick={() => setShowGrid((prev) => !prev)}
          title={showGrid ? '隐藏参考网格' : '显示参考网格'}
          aria-label={showGrid ? '隐藏参考网格' : '显示参考网格'}
          className={`rounded-lg p-1.5 transition ${
            showGrid
              ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
              : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)]'
          }`}
        >
          <Grid3X3 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => {
            const ctx = contextRef.current;
            if (!ctx) return;
            ctx.camera.position.set(...camPosRef.current);
            ctx.controls.target.set(...targetRef.current);
            ctx.controls.update();
          }}
          title="重置 3D 视角"
          aria-label="重置 3D 视角"
          className="rounded-lg p-1.5 text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)]"
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="pointer-events-none absolute bottom-3 left-3 z-10 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]/85 px-2.5 py-1 text-[11px] text-[var(--text-secondary)] shadow-sm backdrop-blur-sm">
        左键拖拽旋转 · 滚轮缩放 · 右键平移
      </div>
    </div>
  );
});
