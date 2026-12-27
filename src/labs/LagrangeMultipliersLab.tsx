import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { AutoParamSliders, FormulaInput, useAutoParams } from '../components/FormulaInput';
import { LabLayout } from '../components/LabLayout';
import { MathFormula } from '../components/MathFormula';
import { SliderControl } from '../components/SliderControl';
import { useSceneBridge } from '../context/SceneBridgeContext';
import { useTheme } from '../context/ThemeContext';
import { useInteractiveQuality } from '../hooks/useQualityThrottle';
import { Canvas2D } from '../engines/canvas2d/Canvas2D';
import type { Viewport2D } from '../engines/canvas2d/coordinate';
import { MATH_CANVAS_FONT, type DrawHelpers } from '../engines/canvas2d/draw';
import { Scene3D, type Scene3DContext } from '../engines/scene3d/Scene3D';
import { disposeObject3D } from '../engines/scene3d/dispose';
import { create3DPillLabelSprite } from '../engines/scene3d/labelSprite';
import {
  addMathPoint3D,
  addTubePolyline3D,
  buildMathZUpAxes,
  createMathZClipPlanes,
  formatCleanFixed,
  mathToThree,
} from '../engines/scene3d/mathZUp';
import { parseExpression } from '../math/expression';
import { sampleHeightColor } from '../math/multivariate';
import {
  LAGRANGE_PRESETS,
  extractContourLines,
  solveLagrangeConstrained,
} from '../math/lagrangeMultipliers';

const DEFAULT_CAM: [number, number, number] = [8.6, 6.2, 8.6];
const CIRCLED_NUMS = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧'];

function buildExtremaLabels(extrema: ReadonlyArray<{ kind: string }>): string[] {
  const counts: Record<string, number> = {};
  return extrema.map((ex) => {
    const base = ex.kind === 'local_max' ? '极大' : ex.kind === 'local_min' ? '极小' : '驻点';
    const nextIdx = (counts[base] ?? 0) + 1;
    counts[base] = nextIdx;
    const badge = CIRCLED_NUMS[nextIdx - 1] ?? `${nextIdx}`;
    return `${base}${badge}`;
  });
}

function grad2D(fn: (x: number, y: number) => number, x: number, y: number, h = 1e-4) {
  return {
    x: (fn(x + h, y) - fn(x - h, y)) / (2 * h),
    y: (fn(x, y + h) - fn(x, y - h)) / (2 * h),
  };
}

function draw2DArrow(
  ctx: CanvasRenderingContext2D,
  helpers: DrawHelpers,
  x: number,
  y: number,
  vx: number,
  vy: number,
  color: string,
  label: string,
) {
  const len = Math.hypot(vx, vy);
  if (!Number.isFinite(len) || len < 1e-4) return;
  const maxL = 1.25;
  const scale = Math.min(0.65, maxL / len);
  const ex = x + vx * scale;
  const ey = y + vy * scale;
  helpers.drawSegment(x, y, ex, ey, color, 2.5);
  const s0 = helpers.toScreen(x, y);
  const s1 = helpers.toScreen(ex, ey);
  const dx = s1.x - s0.x;
  const dy = s1.y - s0.y;
  const sl = Math.hypot(dx, dy);
  if (sl > 4) {
    const ux = dx / sl;
    const uy = dy / sl;
    ctx.save();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(s1.x, s1.y);
    ctx.lineTo(s1.x - ux * 9 - uy * 4.5, s1.y - uy * 9 + ux * 4.5);
    ctx.lineTo(s1.x - ux * 9 + uy * 4.5, s1.y - uy * 9 - ux * 4.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  helpers.drawLabel(label, ex, ey, color, { offsetX: 8, offsetY: -8, font: MATH_CANVAS_FONT(11, 'bold'), bg: true });
}

export default function LagrangeMultipliersLab() {
  const { isDark } = useTheme();
  const { isLowRes, triggerInteraction } = useInteractiveQuality(false, 160);
  const sceneCtxRef = useRef<Scene3DContext | null>(null);
  const dynRef = useRef<THREE.Group | null>(null);

  const [exprF, setExprF] = useState('x*y');
  const [exprG, setExprG] = useState('x^2/4 + y^2 - 1');
  const [domainHalf, setDomainHalf] = useState(2.6);
  const [branchIdx, setBranchIdx] = useState(0);
  const [pointFrac, setPointFrac] = useState(0.18);

  const parsedF = useMemo(() => parseExpression(exprF, { variables: ['x', 'y'] }), [exprF]);
  const parsedG = useMemo(() => parseExpression(exprG, { variables: ['x', 'y'] }), [exprG]);

  const mergedParams = useMemo(() => {
    const s = new Set<string>();
    if (parsedF.ok) parsedF.expr.params.forEach((p) => s.add(p));
    if (parsedG.ok) parsedG.expr.params.forEach((p) => s.add(p));
    return Array.from(s).sort();
  }, [parsedF, parsedG]);

  const autoParams = useAutoParams(mergedParams, parsedF.ok && parsedG.ok);
  const paramVals = autoParams.values;

  const evalF = useCallback(
    (x: number, y: number) => (parsedF.ok ? parsedF.expr.evaluate({ ...paramVals, x, y }) : Number.NaN),
    [parsedF, paramVals],
  );
  const evalG = useCallback(
    (x: number, y: number) => (parsedG.ok ? parsedG.expr.evaluate({ ...paramVals, x, y }) : Number.NaN),
    [parsedG, paramVals],
  );

  const solveRes = useMemo(
    () => solveLagrangeConstrained(evalF, evalG, domainHalf, isLowRes ? 44 : 64),
    [evalF, evalG, domainHalf, isLowRes],
  );

  const safeBranchIdx = solveRes.branches.length === 0 ? 0 : Math.min(branchIdx, solveRes.branches.length - 1);
  const activeBranch = solveRes.branches[safeBranchIdx] ?? null;
  const pointP = useMemo(() => {
    if (!activeBranch || activeBranch.points.length === 0) return { x: 0, y: 0, z: 0 };
    const idx = Math.min(activeBranch.points.length - 1, Math.max(0, Math.round(pointFrac * (activeBranch.points.length - 1))));
    const p = activeBranch.points[idx];
    const z = evalF(p.x, p.y);
    return { x: p.x, y: p.y, z: Number.isFinite(z) ? z : 0 };
  }, [activeBranch, pointFrac, evalF]);

  const gradP = useMemo(() => {
    const gf = grad2D(evalF, pointP.x, pointP.y);
    const gg = grad2D(evalG, pointP.x, pointP.y);
    const nf = Math.hypot(gf.x, gf.y);
    const ng = Math.hypot(gg.x, gg.y);
    const sinTheta = nf > 1e-6 && ng > 1e-6 ? Math.abs(gf.x * gg.y - gf.y * gg.x) / (nf * ng) : 0;
    const lambda = ng > 1e-6 ? (gf.x * gg.x + gf.y * gg.y) / (ng * ng) : 0;
    return { gf, gg, sinTheta, isCollinear: sinTheta < 0.08 && nf > 1e-4 && ng > 1e-4, lambda };
  }, [evalF, evalG, pointP.x, pointP.y]);

  // Objective range for contours & heatmap colors
  const zStats = useMemo(() => {
    let minZ = Infinity;
    let maxZ = -Infinity;
    const n = 22;
    for (let j = 0; j <= n; j++) {
      const y = -domainHalf + (2 * domainHalf * j) / n;
      for (let i = 0; i <= n; i++) {
        const x = -domainHalf + (2 * domainHalf * i) / n;
        const z = evalF(x, y);
        if (Number.isFinite(z) && Math.abs(z) < 8) {
          if (z < minZ) minZ = z;
          if (z > maxZ) maxZ = z;
        }
      }
    }
    if (!Number.isFinite(minZ) || maxZ <= minZ + 1e-4) { minZ = -2; maxZ = 2; }
    return { minZ, maxZ };
  }, [evalF, domainHalf]);

  const contourFamily = useMemo(() => {
    const levels = 7;
    const out: Array<{ level: number; lines: Array<Array<{ x: number; y: number }>> }> = [];
    for (let i = 1; i <= levels; i++) {
      const lv = zStats.minZ + ((zStats.maxZ - zStats.minZ) * i) / (levels + 1);
      out.push({ level: lv, lines: extractContourLines(evalF, domainHalf, lv, 30) });
    }
    return out;
  }, [evalF, domainHalf, zStats]);

  const activeContour = useMemo(
    () => (Number.isFinite(pointP.z) ? extractContourLines(evalF, domainHalf, pointP.z, 36) : []),
    [evalF, domainHalf, pointP.z],
  );
  const extremaLabels = useMemo(() => buildExtremaLabels(solveRes.extrema), [solveRes.extrema]);

  const vp2D = useMemo<Viewport2D>(() => ({ centerX: 0, centerY: 0, scaleX: 165 / domainHalf, scaleY: 165 / domainHalf }), [domainHalf]);

  useSceneBridge('lagrange-multipliers-3d', {
    captureState: () => ({ exprF, exprG, domainHalf, branchIdx, pointFrac, autoParams: autoParams.configs }),
    restoreState: (s) => {
      if (typeof s.exprF === 'string') setExprF(s.exprF);
      if (typeof s.exprG === 'string') setExprG(s.exprG);
      if (typeof s.domainHalf === 'number') setDomainHalf(s.domainHalf);
      if (typeof s.branchIdx === 'number') setBranchIdx(s.branchIdx);
      if (typeof s.pointFrac === 'number') setPointFrac(s.pointFrac);
      if (s.autoParams) autoParams.importConfigs(s.autoParams);
    },
  });

  const rebuild3D = useCallback(() => {
    const ctx = sceneCtxRef.current;
    if (!ctx) return;
    if (dynRef.current) {
      ctx.userRoot.remove(dynRef.current);
      disposeObject3D(dynRef.current);
    }
    const root = new THREE.Group();
    root.add(buildMathZUpAxes(isDark, { length: Math.min(2.25, domainHalf - 0.15), labelOffset: 0.24 }));

    const segs = isLowRes ? 28 : 48;
    const zMin = -1.6;
    const zMax = 2.2;
    const zSpan = Math.max(1e-4, zStats.maxZ - zStats.minZ);
    const clipPlanes = createMathZClipPlanes(zMin, zMax);
    const zScale = 2.4 / zSpan;
    const zMapRaw = (z: number) => (z - zStats.minZ) * zScale - 0.8;
    const zMapSafe = (z: number) => Math.max(zMin * 4, Math.min(zMax * 4, zMapRaw(z)));
    const zMap = (z: number) => Math.max(zMin, Math.min(zMax, zMapRaw(z)));

    // Objective surface z = f(x,y) with GPU pixel clipping & smooth central-difference normals
    const vCount = (segs + 1) * (segs + 1);
    const pos = new Float32Array(vCount * 3);
    const norm = new Float32Array(vCount * 3);
    const col = new Float32Array(vCount * 3);
    const ok = new Uint8Array(vCount);
    const idx: number[] = [];
    let ptr = 0;
    for (let j = 0; j <= segs; j++) {
      const y = -domainHalf + (2 * domainHalf * j) / segs;
      for (let i = 0; i <= segs; i++) {
        const x = -domainHalf + (2 * domainHalf * i) / segs;
        const zRaw = evalF(x, y);
        const mapped = zMapRaw(zRaw);
        if (Number.isFinite(zRaw) && Number.isFinite(mapped) && Math.abs(mapped) < zMax * 4) {
          ok[ptr] = 1;
          const t = mathToThree(x, y, zMapSafe(zRaw));
          pos[ptr * 3] = t.x; pos[ptr * 3 + 1] = t.y; pos[ptr * 3 + 2] = t.z;

          const grad = grad2D(evalF, x, y, 1e-3);
          const gx = grad.x * zScale;
          const gy = grad.y * zScale;
          if (Number.isFinite(gx) && Number.isFinite(gy)) {
            const invN = 1 / Math.hypot(gx, gy, 1);
            const nt = mathToThree(-gx * invN, -gy * invN, invN);
            norm[ptr * 3] = nt.x; norm[ptr * 3 + 1] = nt.y; norm[ptr * 3 + 2] = nt.z;
          } else {
            norm[ptr * 3] = 0; norm[ptr * 3 + 1] = 1; norm[ptr * 3 + 2] = 0;
          }

          const [r, g, b] = sampleHeightColor((zRaw - zStats.minZ) / zSpan);
          col[ptr * 3] = r; col[ptr * 3 + 1] = g; col[ptr * 3 + 2] = b;
        }
        ptr++;
      }
    }
    for (let j = 0; j < segs; j++) {
      for (let i = 0; i < segs; i++) {
        const a = j * (segs + 1) + i;
        const b = a + 1;
        const c = a + segs + 1;
        const d = c + 1;
        if (ok[a] && ok[b] && ok[c] && ok[d]) idx.push(a, b, d, a, d, c);
      }
    }
    const sGeo = new THREE.BufferGeometry();
    sGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    sGeo.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
    sGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    sGeo.setIndex(idx);
    const sMesh = new THREE.Mesh(
      sGeo,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.45,
        transparent: true,
        opacity: 0.56,
        side: THREE.DoubleSide,
        depthWrite: false,
        clippingPlanes: clipPlanes,
      }),
    );
    sMesh.renderOrder = 3;
    root.add(sMesh);

    // Constraint cylinder & lifted 3D curves — STRICTLY per branch (never bridges across hyperbola branches!)
    for (const br of solveRes.branches) {
      const basePts = br.points.map((p) => ({ x: p.x, y: p.y, z: zMin }));
      const liftedPts = br.points.map((p) => ({ x: p.x, y: p.y, z: zMap(evalF(p.x, p.y)) }));
      addTubePolyline3D(root, basePts, 0xf59e0b, 0.018, 12);
      addTubePolyline3D(root, liftedPts, 0xf59e0b, 0.036, 16);

      // Semi-transparent vertical constraint curtain + soft vertical ruling lines (GPU-clipped to [zMin, zMax])
      const cVerts: number[] = [];
      const rulingVerts: number[] = [];
      const rulingStep = Math.max(4, Math.floor(br.points.length / 10));
      for (let i = 0; i < br.points.length - 1; i++) {
        const p0 = br.points[i];
        const p1 = br.points[i + 1];
        const b0 = mathToThree(p0.x, p0.y, zMin);
        const b1 = mathToThree(p1.x, p1.y, zMin);
        const u0 = mathToThree(p0.x, p0.y, zMapSafe(evalF(p0.x, p0.y)));
        const u1 = mathToThree(p1.x, p1.y, zMapSafe(evalF(p1.x, p1.y)));
        cVerts.push(b0.x, b0.y, b0.z, b1.x, b1.y, b1.z, u1.x, u1.y, u1.z, b0.x, b0.y, b0.z, u1.x, u1.y, u1.z, u0.x, u0.y, u0.z);
        if (i % rulingStep === 0) {
          rulingVerts.push(b0.x, b0.y, b0.z, u0.x, u0.y, u0.z);
        }
      }
      if (cVerts.length >= 9) {
        const cGeo = new THREE.BufferGeometry();
        cGeo.setAttribute('position', new THREE.Float32BufferAttribute(cVerts, 3));
        cGeo.computeVertexNormals();
        const cMesh = new THREE.Mesh(
          cGeo,
          new THREE.MeshBasicMaterial({
            color: 0xf59e0b,
            transparent: true,
            opacity: 0.26,
            side: THREE.DoubleSide,
            depthWrite: false,
            clippingPlanes: clipPlanes,
          }),
        );
        cMesh.renderOrder = 4;
        root.add(cMesh);
      }
      if (rulingVerts.length >= 6) {
        const rGeo = new THREE.BufferGeometry();
        rGeo.setAttribute('position', new THREE.Float32BufferAttribute(rulingVerts, 3));
        const rLines = new THREE.LineSegments(
          rGeo,
          new THREE.LineBasicMaterial({
            color: 0xd97706,
            transparent: true,
            opacity: 0.36,
            depthWrite: false,
            clippingPlanes: clipPlanes,
          }),
        );
        rLines.renderOrder = 5;
        root.add(rLines);
      }
    }

    // Extrema markers + numbered pill sprites
    solveRes.extrema.forEach((ex, i) => {
      const colHex = ex.kind === 'local_max' ? 0xe11d48 : ex.kind === 'local_min' ? 0x10b981 : 0x7c3aed;
      const mz = zMap(ex.z);
      addMathPoint3D(root, { x: ex.x, y: ex.y, z: mz }, colHex, 0.09, 19);
      const tag = extremaLabels[i] ?? '驻点';
      const sp = create3DPillLabelSprite(
        ex.kind === 'stationary' ? tag : `${tag} ${formatCleanFixed(ex.z, 2)}`,
        {
          worldHeight: 0.27,
          textColor: isDark ? '#f8fafc' : ex.kind === 'local_max' ? '#be123c' : '#047857',
          bgColor: isDark ? 'rgba(15,23,42,0.92)' : 'rgba(255,255,255,0.94)',
          borderColor: ex.kind === 'local_max' ? '#e11d48' : '#10b981',
        },
      );
      sp.position.copy(mathToThree(ex.x, ex.y, mz + 0.34));
      root.add(sp);
    });

    // Active sliding point P
    if (activeBranch) {
      addMathPoint3D(root, { x: pointP.x, y: pointP.y, z: zMap(pointP.z) }, 0x2563eb, 0.11, 20);
    }

    dynRef.current = root;
    ctx.userRoot.add(root);
  }, [isDark, isLowRes, domainHalf, zStats, evalF, solveRes, extremaLabels, activeBranch, pointP]);

  const rebuild3DRef = useRef(rebuild3D);
  rebuild3DRef.current = rebuild3D;

  useEffect(() => {
    rebuild3D();
  }, [rebuild3D]);

  const handleMount = useCallback((ctx: Scene3DContext) => {
    sceneCtxRef.current = ctx;
    rebuild3DRef.current();
    return () => {
      if (dynRef.current) {
        ctx.userRoot.remove(dynRef.current);
        disposeObject3D(dynRef.current);
        dynRef.current = null;
      }
      sceneCtxRef.current = null;
    };
  }, []);

  const draw2D = useCallback(
    (ctx: CanvasRenderingContext2D, _vp: Viewport2D, helpers: DrawHelpers, _w: number, _h: number, showGrid: boolean) => {
      const { theme } = helpers;
      if (showGrid) helpers.drawGrid();
      helpers.drawAxes({ xLabel: 'x', yLabel: 'y' });

      // Objective contours
      for (const c of contourFamily) {
        for (const poly of c.lines) {
          helpers.drawPolyline(poly, theme.isDark ? 'rgba(148,163,184,0.3)' : 'rgba(100,116,139,0.28)', 1.2);
        }
      }
      // Highlight contour passing through P
      for (const poly of activeContour) {
        helpers.drawPolyline(poly, '#2563eb', 2.0, [5, 4]);
      }

      // Constraint curve g = 0 per branch
      for (const br of solveRes.branches) {
        helpers.drawPolyline(br.points, '#d97706', 2.6);
      }

      // Extrema points
      for (const ex of solveRes.extrema) {
        const col = ex.kind === 'local_max' ? '#e11d48' : '#059669';
        helpers.drawPoint(ex.x, ex.y, col, 5.5, theme.background, 2);
      }

      if (activeBranch) {
        draw2DArrow(ctx, helpers, pointP.x, pointP.y, gradP.gf.x, gradP.gf.y, '#e11d48', '∇f');
        draw2DArrow(ctx, helpers, pointP.x, pointP.y, gradP.gg.x, gradP.gg.y, '#d97706', '∇g');
        helpers.drawPoint(pointP.x, pointP.y, '#2563eb', 6.5, theme.background, 2);
      }
    },
    [contourFamily, activeContour, solveRes, activeBranch, pointP, gradP],
  );

  return (
    <LabLayout
      canvas={
        <div className="grid h-full min-h-[380px] w-full grid-cols-1 divide-y divide-[var(--border-subtle)] md:grid-cols-2 md:divide-x md:divide-y-0">
          <div className="relative min-h-[260px]">
            <Scene3D isDark={isDark} showAxes={false} showGrid={false} initialCameraPosition={DEFAULT_CAM} initialTarget={[0, 0.1, 0]} onMountScene={handleMount} />
            <div className="pointer-events-none absolute left-3 top-2.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)]/90 px-2 py-0.5 text-[10px] font-medium text-[var(--text-secondary)]">
              3D 目标曲面与约束交线
            </div>
          </div>
          <div className="relative min-h-[260px]">
            <Canvas2D key={`lg-${domainHalf}`} initialViewport={vp2D} isDark={isDark} onDraw={draw2D} testId="lagrange-2d-canvas" />
            <div className="pointer-events-none absolute left-3 top-2.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)]/90 px-2 py-0.5 text-[10px] font-medium text-[var(--text-secondary)]">
              2D 等高线族 · 橙线 g=0 · 红 ∇f / 橙 ∇g
            </div>
            {activeBranch && gradP.isCollinear && (
              <div className="pointer-events-none absolute left-3 top-9 rounded-md border border-emerald-500/45 bg-emerald-50/95 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 shadow-sm dark:bg-emerald-950/90 dark:text-emerald-300">
                ∇f = λ∇g 共线相切!
              </div>
            )}
          </div>
        </div>
      }
      controls={
        <>
          <div className="flex flex-wrap gap-1">
            {LAGRANGE_PRESETS.map((p) => (
              <button key={p.id} type="button" onClick={() => { setExprF(p.exprF); setExprG(p.exprG); setDomainHalf(p.domainHalf); setBranchIdx(0); setPointFrac(0.18); }} className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]">
                {p.label}
              </button>
            ))}
          </div>
          <FormulaInput id="lg-f" label="目标函数 f(x, y)" value={exprF} onChange={(v) => { triggerInteraction(); setExprF(v); }} activeVariables={['x', 'y']} latexPreview={parsedF.ok ? `f = ${parsedF.expr.latex}` : null} error={parsedF.ok ? null : parsedF.error} />
          <FormulaInput id="lg-g" label="约束条件 g(x, y) = 0" value={exprG} onChange={(v) => { triggerInteraction(); setExprG(v); }} activeVariables={['x', 'y']} latexPreview={parsedG.ok ? `${parsedG.expr.latex} = 0` : null} error={parsedG.ok ? null : parsedG.error} />
          <AutoParamSliders controller={autoParams} />
          {solveRes.branches.length > 1 && (
            <div className="flex items-center gap-1 text-[11px]">
              <span className="text-[var(--text-muted)]">分支:</span>
              {solveRes.branches.map((_, i) => (
                <button key={i} type="button" onClick={() => setBranchIdx(i)} className={`rounded px-2 py-0.5 ${safeBranchIdx === i ? 'bg-[var(--accent)] text-white' : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)]'}`}>
                  分支 {i + 1}
                </button>
              ))}
            </div>
          )}
          <SliderControl id="lg-p" label="沿约束滑动动点 P" value={pointFrac} min={0} max={1} step={0.01} valueLabel={`${Math.round(pointFrac * 100)}%`} onChange={setPointFrac} />
          {solveRes.extrema.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {solveRes.extrema.map((ex, i) => (
                <button key={i} type="button" onClick={() => { setBranchIdx(ex.branchIndex); setPointFrac(ex.pointFraction); }} className={`rounded-md border px-2 py-0.5 text-[10px] font-medium ${ex.kind === 'local_max' ? 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300' : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'}`}>
                  跳转{extremaLabels[i] ?? '驻点'} ({formatCleanFixed(ex.z, 2)})
                </button>
              ))}
            </div>
          )}
        </>
      }
      formulas={
        <div className="space-y-2 text-xs">
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
            <MathFormula latex="\nabla f(x, y) = \lambda\,\nabla g(x, y),\quad g(x, y) = 0" displayMode />
          </div>
          {solveRes.notice && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-200">
              {solveRes.notice}
            </div>
          )}
          <div className="space-y-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 font-mono text-[11px]">
            <div>P = ({formatCleanFixed(pointP.x, 2)}, {formatCleanFixed(pointP.y, 2)}) · f(P) = {formatCleanFixed(pointP.z, 3)}</div>
            <div className="text-rose-600 dark:text-rose-400">∇f = ({formatCleanFixed(gradP.gf.x, 2)}, {formatCleanFixed(gradP.gf.y, 2)})</div>
            <div className="text-amber-600 dark:text-amber-400">∇g = ({formatCleanFixed(gradP.gg.x, 2)}, {formatCleanFixed(gradP.gg.y, 2)})</div>
            <div>当前投影 λ = {formatCleanFixed(gradP.lambda, 3)} {gradP.isCollinear ? '（已共线!）' : ''}</div>
          </div>
          {solveRes.extrema.length > 0 && (
            <div className="space-y-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-[10px] font-mono">
              {solveRes.extrema.map((ex, i) => (
                <div key={i} className="flex justify-between">
                  <span className={ex.kind === 'local_max' ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}>
                    {extremaLabels[i] ?? '驻点'} ({formatCleanFixed(ex.x, 2)}, {formatCleanFixed(ex.y, 2)})
                  </span>
                  <span>f={formatCleanFixed(ex.z, 2)} · λ={formatCleanFixed(ex.lambda, 2)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      }
      intuition={<p>沿约束曲线 <MathFormula latex="g=0" /> 滑动时，只要 <MathFormula latex="\nabla f" /> 在切线方向仍有分量，函数值就能继续增减；只有当目标等高线与约束曲线<strong>相切</strong>（<MathFormula latex="\nabla f=\lambda\nabla g" />）时，才达到条件极值。</p>}
    />
  );
}
