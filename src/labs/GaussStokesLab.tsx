import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Pause, Play } from 'lucide-react';
import { LabLayout } from '../components/LabLayout';
import { MathFormula } from '../components/MathFormula';
import { SliderControl } from '../components/SliderControl';
import { useSceneBridge } from '../context/SceneBridgeContext';
import { useTheme } from '../context/ThemeContext';
import { Scene3D, type Scene3DContext } from '../engines/scene3d/Scene3D';
import { disposeObject3D } from '../engines/scene3d/dispose';
import { create3DPillLabelSprite } from '../engines/scene3d/labelSprite';
import {
  addSafeArrow3D,
  addTubePolyline3D,
  buildMathZUpAxes,
  formatCleanFixed,
  mathToThree,
  vec3ToThree,
} from '../engines/scene3d/mathZUp';
import {
  GAUSS_FIELDS,
  STOKES_FIELDS,
  computeGaussTheorem,
  computeStokesTheorem,
  evalStokesCap,
  formatTheoremError,
  type GaussShape,
} from '../math/gaussStokes';

type GsTab = 'gauss' | 'stokes';
const DEFAULT_CAM: [number, number, number] = [4.9, 3.8, 4.9];
const PARTICLE_COUNT = 120;

interface ParticleState {
  x: number;
  y: number;
  z: number;
  age: number;
  maxAge: number;
}

function fluxColor(val: number, scale: number): [number, number, number] {
  const t = Math.tanh(val / Math.max(0.5, scale));
  if (t >= 0) {
    // Outflow (warm red/orange)
    return [0.85 + 0.12 * t, 0.45 - 0.25 * t, 0.35 - 0.2 * t];
  }
  const s = -t;
  // Inflow (cool blue/cyan)
  return [0.25 - 0.12 * s, 0.52 + 0.1 * s, 0.88 + 0.1 * s];
}

function assignParticleColor(
  fieldId: string,
  px: number,
  py: number,
  pz: number,
  fx: number,
  fy: number,
  fz: number,
  out: THREE.Color,
): void {
  if (fieldId === 'incomp_rot') {
    out.setHex(pz >= 0 ? 0x10b981 : 0xf59e0b);
    return;
  }
  const radialDot = px * fx + py * fy + pz * fz;
  if (radialDot > 0.04) {
    out.setHex(0xff5722); // Bright warm orange-red outflow
  } else if (radialDot < -0.04) {
    out.setHex(0x06b6d4); // Bright cyan inflow
  } else {
    out.setHex(0xfbbf24); // Bright amber near-tangential
  }
}

export default function GaussStokesLab() {
  const { isDark } = useTheme();
  const sceneCtxRef = useRef<Scene3DContext | null>(null);
  const dynRef = useRef<THREE.Group | null>(null);
  const instMeshRef = useRef<THREE.InstancedMesh | null>(null);
  const particlesRef = useRef<ParticleState[]>([]);
  const dummyObjRef = useRef<THREE.Object3D>(new THREE.Object3D());
  const tmpColorRef = useRef<THREE.Color>(new THREE.Color());
  const loopAnglesRef = useRef<Float32Array>(new Float32Array(28));

  const [tab, setTab] = useState<GsTab>('gauss');
  const [playing, setPlaying] = useState(true);

  // Gauss state
  const [gaussFieldIdx, setGaussFieldIdx] = useState(0);
  const [gaussShape, setGaussShape] = useState<GaussShape>('sphere');
  const [gaussR, setGaussR] = useState(1.3);
  const [linA, setLinA] = useState(1.0);
  const [linB, setLinB] = useState(0.5);
  const [linC, setLinC] = useState(-0.5);

  // Stokes state
  const [stokesFieldIdx, setStokesFieldIdx] = useState(1);
  const [stokesR, setStokesR] = useState(1.4);
  const [stokesH, setStokesH] = useState(0.95);

  const gField = GAUSS_FIELDS[gaussFieldIdx] ?? GAUSS_FIELDS[0];
  const sField = STOKES_FIELDS[stokesFieldIdx] ?? STOKES_FIELDS[0];
  const params = useMemo(() => ({ a: linA, b: linB, c: linC }), [linA, linB, linC]);

  const gaussRes = useMemo(() => computeGaussTheorem(gField, gaussShape, gaussR, params), [gField, gaussShape, gaussR, params]);
  const stokesRes = useMemo(() => computeStokesTheorem(sField, stokesR, stokesH), [sField, stokesR, stokesH]);

  // Seed deterministic particle positions once
  useEffect(() => {
    const arr: ParticleState[] = [];
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const th = (i * 2.399963) % (Math.PI * 2);
      const z = -1 + (2 * (i + 0.5)) / PARTICLE_COUNT;
      const r = Math.sqrt(Math.max(0, 1 - z * z)) * (0.4 + ((i * 7) % 13) * 0.14);
      arr.push({
        x: r * Math.cos(th),
        y: r * Math.sin(th),
        z: z * 1.4,
        age: (i % 40) * 0.05,
        maxAge: 2.2,
      });
    }
    particlesRef.current = arr;
    for (let i = 0; i < loopAnglesRef.current.length; i++) {
      loopAnglesRef.current[i] = (Math.PI * 2 * i) / loopAnglesRef.current.length;
    }
  }, []);

  useSceneBridge('gauss-stokes-3d', {
    captureState: () => ({ tab, gaussFieldIdx, gaussShape, gaussR, linA, linB, linC, stokesFieldIdx, stokesR, stokesH }),
    restoreState: (s) => {
      if (s.tab === 'gauss' || s.tab === 'stokes') setTab(s.tab);
      if (typeof s.gaussFieldIdx === 'number') setGaussFieldIdx(s.gaussFieldIdx);
      if (s.gaussShape === 'sphere' || s.gaussShape === 'cube') setGaussShape(s.gaussShape);
      if (typeof s.gaussR === 'number') setGaussR(s.gaussR);
      if (typeof s.linA === 'number') setLinA(s.linA);
      if (typeof s.linB === 'number') setLinB(s.linB);
      if (typeof s.linC === 'number') setLinC(s.linC);
      if (typeof s.stokesFieldIdx === 'number') setStokesFieldIdx(s.stokesFieldIdx);
      if (typeof s.stokesR === 'number') setStokesR(s.stokesR);
      if (typeof s.stokesH === 'number') setStokesH(s.stokesH);
    },
  });

  const rebuildScene = useCallback(() => {
    const ctx = sceneCtxRef.current;
    if (!ctx) return;
    if (dynRef.current) {
      ctx.userRoot.remove(dynRef.current);
      disposeObject3D(dynRef.current);
      instMeshRef.current = null;
    }

    const root = new THREE.Group();
    root.add(buildMathZUpAxes(isDark, { length: 2.55 }));
    const normalArrowColor = isDark ? 0x38bdf8 : 0x0284c7;

    if (tab === 'gauss') {
      // Closed shell colored by analytical outward flux density F·n (red outflow, blue inflow)
      if (gaussShape === 'sphere') {
        const nu = 36;
        const nv = 24;
        const pos = new Float32Array((nu + 1) * (nv + 1) * 3);
        const col = new Float32Array((nu + 1) * (nv + 1) * 3);
        const idx: number[] = [];
        let p = 0;
        for (let j = 0; j <= nv; j++) {
          const phi = (Math.PI * j) / nv;
          for (let i = 0; i <= nu; i++) {
            const th = (Math.PI * 2 * i) / nu;
            const nx = Math.sin(phi) * Math.cos(th);
            const ny = Math.sin(phi) * Math.sin(th);
            const nz = Math.cos(phi);
            const t = mathToThree(gaussR * nx, gaussR * ny, gaussR * nz);
            pos[p * 3] = t.x; pos[p * 3 + 1] = t.y; pos[p * 3 + 2] = t.z;
            const F = gField.eval(gaussR * nx, gaussR * ny, gaussR * nz, params);
            const [r, g, b] = fluxColor(F.x * nx + F.y * ny + F.z * nz, 1.5);
            col[p * 3] = r; col[p * 3 + 1] = g; col[p * 3 + 2] = b;
            p++;
          }
        }
        for (let j = 0; j < nv; j++) {
          for (let i = 0; i < nu; i++) {
            const a = j * (nu + 1) + i;
            idx.push(a, a + 1, a + nu + 2, a, a + nu + 2, a + nu + 1);
          }
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
        geo.setIndex(idx);
        geo.computeVertexNormals();
        const mesh = new THREE.Mesh(
          geo,
          new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, transparent: true, opacity: 0.42, side: THREE.DoubleSide, depthWrite: false }),
        );
        mesh.renderOrder = 3;
        root.add(mesh);

        // Sample analytical outward normal vectors n + field arrows F
        const dirs = [
          { x: 1, y: 0, z: 0 }, { x: -1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, { x: 0, y: -1, z: 0 },
          { x: 0, y: 0, z: 1 }, { x: 0, y: 0, z: -1 },
          { x: 0.707, y: 0.707, z: 0 }, { x: -0.707, y: 0.707, z: 0 },
        ];
        for (const n of dirs) {
          const base = { x: gaussR * n.x, y: gaussR * n.y, z: gaussR * n.z };
          const F = gField.eval(base.x, base.y, base.z, params);
          const fMag = Math.hypot(F.x, F.y, F.z);
          addSafeArrow3D(root, base, n, 0.42, normalArrowColor, { headRatio: 0.35 });
          if (fMag > 0.05) {
            addSafeArrow3D(root, base, F, Math.min(0.68, fMag * 0.45), F.x * n.x + F.y * n.y + F.z * n.z >= 0 ? 0xe11d48 : 0x2563eb);
          }
        }
      } else {
        const h = gaussR * 0.85;
        const faces: Array<{ c: [number, number, number]; n: [number, number, number]; rot: [number, number, number] }> = [
          { c: [h, 0, 0], n: [1, 0, 0], rot: [0, 0, 0] },
          { c: [-h, 0, 0], n: [-1, 0, 0], rot: [0, Math.PI, 0] },
          { c: [0, h, 0], n: [0, 1, 0], rot: [0, Math.PI / 2, 0] },
          { c: [0, -h, 0], n: [0, -1, 0], rot: [0, -Math.PI / 2, 0] },
          { c: [0, 0, h], n: [0, 0, 1], rot: [-Math.PI / 2, 0, 0] },
          { c: [0, 0, -h], n: [0, 0, -1], rot: [Math.PI / 2, 0, 0] },
        ];
        for (const f of faces) {
          const F = gField.eval(f.c[0], f.c[1], f.c[2], params);
          const dot = F.x * f.n[0] + F.y * f.n[1] + F.z * f.n[2];
          const [r, g, b] = fluxColor(dot, 1.5);
          const geo = new THREE.PlaneGeometry(h * 2, h * 2);
          const m = new THREE.Mesh(
            geo,
            new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b), transparent: true, opacity: 0.34, side: THREE.DoubleSide, depthWrite: false }),
          );
          m.position.copy(mathToThree(f.c[0], f.c[1], f.c[2]));
          m.rotation.set(f.rot[0], f.rot[1], f.rot[2]);
          m.renderOrder = 3;
          root.add(m);
          addSafeArrow3D(root, { x: f.c[0], y: f.c[1], z: f.c[2] }, { x: f.n[0], y: f.n[1], z: f.n[2] }, 0.48, normalArrowColor);
        }
        const boxEdges = new THREE.LineSegments(
          new THREE.EdgesGeometry(new THREE.BoxGeometry(h * 2, h * 2, h * 2)),
          new THREE.LineBasicMaterial({ color: isDark ? 0x94a3b8 : 0x334155, transparent: true, opacity: 0.55, depthWrite: false }),
        );
        boxEdges.renderOrder = 4;
        root.add(boxEdges);
      }

      // Reusable InstancedMesh for bright colored 3D flow particles (NEVER set vertexColors: true!)
      const pGeo = new THREE.SphereGeometry(0.052, 8, 8);
      const pMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
      const inst = new THREE.InstancedMesh(pGeo, pMat, PARTICLE_COUNT);
      inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      // Guardrail: populate BOTH initial matrices and per-instance colors immediately so frame 0 compiles instanceColor!
      const dummy = dummyObjRef.current;
      const tmpColor = tmpColorRef.current;
      const arr = particlesRef.current;
      for (let i = 0; i < PARTICLE_COUNT; i++) {
        const p = arr[i] ?? { x: 0.5, y: 0.5, z: 0.5 };
        const F = gField.eval(p.x, p.y, p.z, params);
        dummy.position.set(p.y, p.z, p.x);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
        assignParticleColor(gField.id, p.x, p.y, p.z, F.x, F.y, F.z, tmpColor);
        inst.setColorAt(i, tmpColor);
      }
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      inst.renderOrder = 14;
      instMeshRef.current = inst;
      root.add(inst);
    } else {
      // Stokes deforming cap Σ_h bounded by fixed CCW circle C on z = 0
      const nu = 20;
      const nv = 36;
      const pos = new Float32Array((nu + 1) * (nv + 1) * 3);
      const col = new Float32Array((nu + 1) * (nv + 1) * 3);
      const idx: number[] = [];
      let ptr = 0;
      for (let j = 0; j <= nu; j++) {
        const u = j / nu;
        for (let i = 0; i <= nv; i++) {
          const th = (Math.PI * 2 * i) / nv;
          const cap = evalStokesCap(u, th, stokesR, stokesH);
          const t = vec3ToThree(cap.p);
          pos[ptr * 3] = t.x; pos[ptr * 3 + 1] = t.y; pos[ptr * 3 + 2] = t.z;
          const curlV = sField.curl(cap.p.x, cap.p.y, cap.p.z, params);
          const density = curlV.x * cap.normalUnit.x + curlV.y * cap.normalUnit.y + curlV.z * cap.normalUnit.z;
          const [r, g, b] = fluxColor(density, 2.2);
          col[ptr * 3] = r; col[ptr * 3 + 1] = g; col[ptr * 3 + 2] = b;
          ptr++;
        }
      }
      for (let j = 0; j < nu; j++) {
        for (let i = 0; i < nv; i++) {
          const a = j * (nv + 1) + i;
          idx.push(a, a + 1, a + nv + 2, a, a + nv + 2, a + nv + 1);
        }
      }
      const sGeo = new THREE.BufferGeometry();
      sGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      sGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      sGeo.setIndex(idx);
      sGeo.computeVertexNormals();
      const sMesh = new THREE.Mesh(
        sGeo,
        new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, transparent: true, opacity: 0.56, side: THREE.DoubleSide, depthWrite: false }),
      );
      sMesh.renderOrder = 3;
      root.add(sMesh);

      // Fixed positively-oriented boundary circle C (CCW viewed from +Z)
      const cPts = Array.from({ length: 65 }, (_, i) => {
        const th = (Math.PI * 2 * i) / 64;
        return { x: stokesR * Math.cos(th), y: stokesR * Math.sin(th), z: 0 };
      });
      addTubePolyline3D(root, cPts, 0x10b981, 0.036, 15);

      // Sample analytical right-hand-rule normals n + curl arrows ∇×F
      for (const u of [0.35, 0.72]) {
        for (let k = 0; k < 4; k++) {
          const th = (Math.PI * 2 * k) / 4 + 0.4;
          const cap = evalStokesCap(u, th, stokesR, stokesH);
          const curlV = sField.curl(cap.p.x, cap.p.y, cap.p.z, params);
          addSafeArrow3D(root, cap.p, cap.normalUnit, 0.48, 0x059669);
          addSafeArrow3D(root, cap.p, curlV, Math.min(0.65, Math.hypot(curlV.x, curlV.y, curlV.z) * 0.22), 0xe11d48);
        }
      }

      // Label C & n
      const cLbl = create3DPillLabelSprite('边界 C (逆时针)', { worldHeight: 0.26, textColor: isDark ? '#a7f3d0' : '#047857', bgColor: isDark ? 'rgba(6,78,59,0.9)' : 'rgba(236,253,245,0.95)', borderColor: '#10b981' });
      cLbl.position.copy(mathToThree(stokesR + 0.25, 0, 0.16));
      root.add(cLbl);

      // Reusable InstancedMesh for boundary circulation beads
      const pGeo = new THREE.SphereGeometry(0.055, 8, 8);
      const pMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });
      const inst = new THREE.InstancedMesh(pGeo, pMat, loopAnglesRef.current.length);
      inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      inst.renderOrder = 17;
      instMeshRef.current = inst;
      root.add(inst);
    }

    dynRef.current = root;
    ctx.userRoot.add(root);
  }, [isDark, tab, gaussShape, gaussR, gField, params, stokesR, stokesH, sField]);

  const rebuildSceneRef = useRef(rebuildScene);
  rebuildSceneRef.current = rebuildScene;

  useEffect(() => {
    rebuildScene();
  }, [rebuildScene]);

  const handleMount = useCallback((ctx: Scene3DContext) => {
    sceneCtxRef.current = ctx;
    rebuildSceneRef.current();
    return () => {
      if (dynRef.current) {
        ctx.userRoot.remove(dynRef.current);
        disposeObject3D(dynRef.current);
        dynRef.current = null;
      }
      instMeshRef.current = null;
      sceneCtxRef.current = null;
    };
  }, []);

  // Zero-allocation per-frame InstancedMesh update
  const handleFrame = useCallback(
    (_ctx: Scene3DContext, dt: number) => {
      const inst = instMeshRef.current;
      if (!inst) return;
      const dummy = dummyObjRef.current;

      if (tab === 'gauss') {
        const arr = particlesRef.current;
        const tmpColor = tmpColorRef.current;
        for (let i = 0; i < arr.length; i++) {
          const p = arr[i];
          if (playing) {
            const F = gField.eval(p.x, p.y, p.z, params);
            const mag = Math.hypot(F.x, F.y, F.z);
            const spd = mag > 1e-4 ? Math.min(1.8, mag) / Math.max(mag, 0.25) : 0;
            p.x += F.x * spd * dt * 0.55;
            p.y += F.y * spd * dt * 0.55;
            p.z += F.z * spd * dt * 0.55;
            p.age += dt;
            if (p.age > p.maxAge || Math.hypot(p.x, p.y, p.z) > 2.3 || Math.hypot(p.x, p.y, p.z) < 0.08) {
              const th = (i * 2.399963 + p.age) % (Math.PI * 2);
              const z = -1 + (2 * ((i + 0.5) % arr.length)) / arr.length;
              const r = Math.sqrt(Math.max(0, 1 - z * z)) * (gField.id === 'sink' ? 1.95 : 0.45);
              p.x = r * Math.cos(th);
              p.y = r * Math.sin(th);
              p.z = z * (gField.id === 'sink' ? 1.85 : 0.5);
              p.age = 0;
            }
          }
          const FNow = gField.eval(p.x, p.y, p.z, params);
          dummy.position.set(p.y, p.z, p.x); // mathToThree inline (zero alloc)
          dummy.scale.setScalar(1);
          dummy.updateMatrix();
          inst.setMatrixAt(i, dummy.matrix);
          assignParticleColor(gField.id, p.x, p.y, p.z, FNow.x, FNow.y, FNow.z, tmpColor);
          inst.setColorAt(i, tmpColor);
        }
        inst.instanceMatrix.needsUpdate = true;
        if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      } else {
        const angs = loopAnglesRef.current;
        for (let i = 0; i < angs.length; i++) {
          if (playing) angs[i] = (angs[i] + dt * 0.85) % (Math.PI * 2);
          const th = angs[i];
          dummy.position.set(stokesR * Math.sin(th), 0, stokesR * Math.cos(th)); // mathToThree(R cos, R sin, 0)
          dummy.scale.setScalar(1);
          dummy.updateMatrix();
          inst.setMatrixAt(i, dummy.matrix);
        }
        inst.instanceMatrix.needsUpdate = true;
      }
    },
    [tab, playing, gField, params, stokesR],
  );

  return (
    <LabLayout
      canvas={
        <div className="flex h-full w-full flex-col">
          <div className="flex flex-wrap items-center gap-1 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
            {([
              { id: 'gauss' as const, label: '高斯散度定理' },
              { id: 'stokes' as const, label: '斯托克斯公式' },
            ]).map((t) => (
              <button key={t.id} type="button" onClick={() => setTab(t.id)} className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${tab === t.id ? 'bg-[var(--accent)] text-white shadow-sm' : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'}`}>
                {t.label}
              </button>
            ))}
          </div>
          <div className="relative min-h-[380px] flex-1">
            <Scene3D
              isDark={isDark}
              showAxes={false}
              showGrid={false}
              initialCameraPosition={DEFAULT_CAM}
              initialTarget={[0, 0.25, 0]}
              onMountScene={handleMount}
              onFrame={handleFrame}
              toolbarExtra={
                <button
                  type="button"
                  onClick={() => setPlaying((p) => !p)}
                  className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium ${playing ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'}`}
                >
                  {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  {playing ? '暂停' : '流动'}
                </button>
              }
            />
            <div className="pointer-events-none absolute left-3 top-2.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)]/90 px-2 py-0.5 text-[10px] font-medium text-[var(--text-secondary)]">
              {tab === 'gauss' ? '红面=净流出 · 蓝面=净流入 · 青蓝箭头=外法向量 n' : '绿箭头=右手定则法向量 n · 红箭头=旋度 ∇×F'}
            </div>
          </div>
        </div>
      }
      controls={
        tab === 'gauss' ? (
          <>
            <div className="grid grid-cols-2 gap-1.5">
              {GAUSS_FIELDS.map((f, i) => (
                <button key={f.id} type="button" onClick={() => setGaussFieldIdx(i)} className={`rounded-lg border px-2 py-1 text-[11px] font-medium ${gaussFieldIdx === i ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]' : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]'}`}>
                  {f.label}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button type="button" onClick={() => setGaussShape('sphere')} className={`rounded-lg border py-1 text-[11px] font-medium ${gaussShape === 'sphere' ? 'border-[var(--accent)] bg-[var(--accent)] text-white' : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)]'}`}>封闭球面</button>
              <button type="button" onClick={() => setGaussShape('cube')} className={`rounded-lg border py-1 text-[11px] font-medium ${gaussShape === 'cube' ? 'border-[var(--accent)] bg-[var(--accent)] text-white' : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)]'}`}>封闭立方体</button>
            </div>
            <SliderControl id="gs-r" label="尺度半径 R" value={gaussR} min={0.6} max={1.8} step={0.1} valueLabel={gaussR.toFixed(1)} onChange={setGaussR} />
            {gField.isLinearCustom && (
              <>
                <SliderControl id="gs-a" label="a (∂P/∂x)" value={linA} min={-2} max={2} step={0.1} valueLabel={formatCleanFixed(linA, 1)} onChange={setLinA} />
                <SliderControl id="gs-b" label="b (∂Q/∂y)" value={linB} min={-2} max={2} step={0.1} valueLabel={formatCleanFixed(linB, 1)} onChange={setLinB} />
                <SliderControl id="gs-c" label="c (∂R/∂z)" value={linC} min={-2} max={2} step={0.1} valueLabel={formatCleanFixed(linC, 1)} onChange={setLinC} />
              </>
            )}
          </>
        ) : (
          <>
            <div className="space-y-1">
              {STOKES_FIELDS.map((f, i) => (
                <button key={f.id} type="button" onClick={() => setStokesFieldIdx(i)} className={`w-full rounded-lg border px-2.5 py-1 text-left text-[11px] font-medium ${stokesFieldIdx === i ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]' : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]'}`}>
                  {f.label}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-3 gap-1">
              <button type="button" onClick={() => setStokesH(0)} className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] py-1 text-[10px]">平面圆盘</button>
              <button type="button" onClick={() => setStokesH(0.85)} className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] py-1 text-[10px]">抛物面</button>
              <button type="button" onClick={() => setStokesH(stokesR)} className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] py-1 text-[10px]">高拱壳</button>
            </div>
            <SliderControl id="st-h" label="曲面拱高形变 h" value={stokesH} min={0} max={1.8} step={0.05} valueLabel={stokesH.toFixed(2)} accentColor="#10b981" onChange={setStokesH} />
            <SliderControl id="st-r" label="边界环半径 R" value={stokesR} min={0.8} max={1.8} step={0.1} valueLabel={stokesR.toFixed(1)} onChange={setStokesR} />
          </>
        )
      }
      formulas={
        tab === 'gauss' ? (
          <div className="space-y-2 text-xs">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
              <MathFormula latex={gField.latex} displayMode />
              <MathFormula latex="\oiint_\Sigma \mathbf{F}\cdot d\mathbf{S} = \iiint_\Omega (\nabla\cdot\mathbf{F})\,dV" displayMode />
            </div>
            <div className="space-y-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 font-mono text-[11px]">
              <div>外通量 ∬ F·n dS = {formatCleanFixed(gaussRes.surfaceFlux, 4)}</div>
              <div>散度积分 ∭ (∇·F) dV = {formatCleanFixed(gaussRes.volumeDivergence, 4)}</div>
              <div className="text-emerald-600 dark:text-emerald-400">误差 = {formatTheoremError(gaussRes.absDiff)}</div>
            </div>
          </div>
        ) : (
          <div className="space-y-2 text-xs">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
              <MathFormula latex={sField.latex} displayMode />
              <MathFormula latex="\iint_{\Sigma_h} (\nabla\times\mathbf{F})\cdot d\mathbf{S} = \oint_C \mathbf{F}\cdot d\mathbf{r}" displayMode />
            </div>
            <div className="space-y-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 font-mono text-[11px]">
              <div>边界环量 ∮ F·dr = {formatCleanFixed(stokesRes.boundaryCirculation, 4)}</div>
              <div>旋度通量 ∬ (∇×F)·dS = {formatCleanFixed(stokesRes.surfaceCurlFlux, 4)}</div>
              <div className="text-emerald-600 dark:text-emerald-400">形变守恒误差 = {formatTheoremError(stokesRes.absDiff)}</div>
            </div>
          </div>
        )
      }
      intuition={<p><strong>高斯公式</strong>说明流出封闭壳体的总通量等于内部所有源汇散度之和；<strong>斯托克斯公式</strong>表明只要边界环 <MathFormula latex="C" /> 不变，无论如何拱起或压平张在其上的曲面 <MathFormula latex="\Sigma_h" />，穿过它的总旋度通量恒定不变。</p>}
    />
  );
}
