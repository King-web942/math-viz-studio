import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Pause, Play } from 'lucide-react';
import { LabLayout } from '../components/LabLayout';
import { MathFormula } from '../components/MathFormula';
import { SliderControl } from '../components/SliderControl';
import { useTheme } from '../context/ThemeContext';
import { Scene3D, type Scene3DContext } from '../engines/scene3d/Scene3D';
import { disposeObject3D } from '../engines/scene3d/dispose';
import { degToRad, formatDegAndRadLatex, radToDeg } from '../math/angleFormat';
import {
  CONE_HEIGHT,
  CONE_RADIUS,
  CUBE_SIDE,
  CYLINDER_HEIGHT,
  CYLINDER_RADIUS,
  computeCrossSection,
  getOffsetRange,
  type SolidKind,
} from '../math/crossSection3d';

interface SectionPreset {
  label: string;
  azimuth: number;
  tilt: number;
  offset: number;
}

const SOLID_OPTIONS: Array<{ id: SolidKind; label: string; specLatex: string }> = [
  { id: 'cube', label: '正方体', specLatex: 'a = 2.00' },
  { id: 'cylinder', label: '圆柱', specLatex: 'R = 1.00,\\ H = 2.40' },
  { id: 'cone', label: '圆锥', specLatex: 'R = 1.20,\\ H = 2.60' },
];

const SOLID_PRESETS: Record<SolidKind, SectionPreset[]> = {
  cube: [
    { label: '正方形', azimuth: 0, tilt: 0, offset: 0 },
    { label: '对角矩形', azimuth: 0, tilt: 45, offset: 0 },
    { label: '正六边形', azimuth: 45, tilt: 54.7, offset: 0 },
    { label: '切角三角形', azimuth: 45, tilt: 54.7, offset: 0.9 },
  ],
  cylinder: [
    { label: '水平圆', azimuth: 0, tilt: 0, offset: 0 },
    { label: '斜截椭圆', azimuth: 20, tilt: 32, offset: 0 },
    { label: '截断椭圆', azimuth: 0, tilt: 50, offset: 0.25 },
    { label: '纵截矩形', azimuth: 35, tilt: 90, offset: 0 },
  ],
  cone: [
    { label: '水平圆', azimuth: 0, tilt: 0, offset: -0.2 },
    { label: '斜截椭圆', azimuth: 0, tilt: 20, offset: -0.25 },
    { label: '抛物线弧', azimuth: 0, tilt: 65.2, offset: -0.35 },
    { label: '双曲线弧', azimuth: 0, tilt: 88, offset: 0.35 },
    { label: '过顶点三角形', azimuth: 0, tilt: 90, offset: 0 },
  ],
};

function buildSolidGroup(solid: SolidKind, isDark: boolean): THREE.Group {
  const group = new THREE.Group();
  const bodyColor = isDark ? 0x3b82f6 : 0x2563eb;
  const edgeColor = isDark ? 0x93c5fd : 0x1d4ed8;

  const shellMat = new THREE.MeshPhysicalMaterial({
    color: bodyColor,
    transparent: true,
    opacity: isDark ? 0.16 : 0.14,
    roughness: 0.25,
    metalness: 0.05,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const edgeMat = new THREE.LineBasicMaterial({
    color: edgeColor,
    transparent: true,
    opacity: isDark ? 0.68 : 0.62,
  });

  let geo: THREE.BufferGeometry;
  if (solid === 'cube') {
    geo = new THREE.BoxGeometry(CUBE_SIDE, CUBE_SIDE, CUBE_SIDE);
  } else if (solid === 'cylinder') {
    geo = new THREE.CylinderGeometry(CYLINDER_RADIUS, CYLINDER_RADIUS, CYLINDER_HEIGHT, 64, 1);
  } else {
    geo = new THREE.ConeGeometry(CONE_RADIUS, CONE_HEIGHT, 64, 1);
  }

  const mesh = new THREE.Mesh(geo, shellMat);
  group.add(mesh);

  const edgeThreshold = solid === 'cube' ? 1 : 28;
  const edges = new THREE.EdgesGeometry(geo, edgeThreshold);
  group.add(new THREE.LineSegments(edges, edgeMat));

  return group;
}

function buildPlaneAndSectionGroup(
  section: ReturnType<typeof computeCrossSection>,
  isDark: boolean,
): THREE.Group {
  const group = new THREE.Group();
  const { plane, points2D, points3D, area } = section;

  const nVec = new THREE.Vector3(plane.normal.x, plane.normal.y, plane.normal.z);
  const uVec = new THREE.Vector3(plane.u.x, plane.u.y, plane.u.z);
  const vVec = new THREE.Vector3(plane.v.x, plane.v.y, plane.v.z);
  const oVec = new THREE.Vector3(plane.origin.x, plane.origin.y, plane.origin.z);

  const basisMatrix = new THREE.Matrix4().makeBasis(uVec, vVec, nVec);
  basisMatrix.setPosition(oVec);

  // Translucent cutting plane quad
  const planeSize = 4.2;
  const planeGeo = new THREE.PlaneGeometry(planeSize, planeSize);
  planeGeo.applyMatrix4(basisMatrix);
  const planeMat = new THREE.MeshBasicMaterial({
    color: isDark ? 0xfbbf24 : 0xf59e0b,
    transparent: true,
    opacity: isDark ? 0.14 : 0.12,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  group.add(new THREE.Mesh(planeGeo, planeMat));

  // Cutting plane border frame
  const half = planeSize / 2;
  const corners = [
    new THREE.Vector3(-half, -half, 0).applyMatrix4(basisMatrix),
    new THREE.Vector3(half, -half, 0).applyMatrix4(basisMatrix),
    new THREE.Vector3(half, half, 0).applyMatrix4(basisMatrix),
    new THREE.Vector3(-half, half, 0).applyMatrix4(basisMatrix),
  ];
  const frameGeo = new THREE.BufferGeometry().setFromPoints(corners);
  const frameMat = new THREE.LineBasicMaterial({
    color: isDark ? 0xfcd34d : 0xd97706,
    transparent: true,
    opacity: 0.72,
  });
  group.add(new THREE.LineLoop(frameGeo, frameMat));

  // Normal vector arrow from plane origin
  const arrow = new THREE.ArrowHelper(
    nVec,
    oVec,
    0.95,
    isDark ? 0xfb7185 : 0xe11d48,
    0.2,
    0.11,
  );
  group.add(arrow);

  // Filled cross-section polygon
  if (points2D.length >= 3 && area >= 1e-4) {
    const shape = new THREE.Shape();
    shape.moveTo(points2D[0].x, points2D[0].y);
    for (let i = 1; i < points2D.length; i++) {
      shape.lineTo(points2D[i].x, points2D[i].y);
    }
    shape.closePath();

    const secGeo = new THREE.ShapeGeometry(shape);
    secGeo.applyMatrix4(basisMatrix);
    const secMat = new THREE.MeshStandardMaterial({
      color: isDark ? 0x10b981 : 0x059669,
      emissive: isDark ? 0x065f46 : 0x047857,
      emissiveIntensity: 0.35,
      roughness: 0.35,
      metalness: 0.05,
      transparent: true,
      opacity: 0.84,
      side: THREE.DoubleSide,
    });
    group.add(new THREE.Mesh(secGeo, secMat));

    // Bright outline around the cross-section
    const outlinePts = points3D.map((p) => new THREE.Vector3(p.x, p.y, p.z));
    const outlineGeo = new THREE.BufferGeometry().setFromPoints(outlinePts);
    const outlineMat = new THREE.LineBasicMaterial({
      color: isDark ? 0x6ee7b7 : 0x064e3b,
    });
    group.add(new THREE.LineLoop(outlineGeo, outlineMat));
  }

  return group;
}

export default function SolidCrossSectionLab() {
  const { isDark } = useTheme();
  const [solid, setSolid] = useState<SolidKind>('cube');
  const [azimuth, setAzimuth] = useState<number>(45);
  const [tilt, setTilt] = useState<number>(54.7);
  const [offset, setOffset] = useState<number>(0);
  const [sweeping, setSweeping] = useState<boolean>(false);

  const sweepDirRef = useRef<1 | -1>(1);
  const sceneCtxRef = useRef<Scene3DContext | null>(null);
  const solidGroupRef = useRef<THREE.Group | null>(null);
  const sectionGroupRef = useRef<THREE.Group | null>(null);

  const [minOffset, maxOffset] = useMemo(() => getOffsetRange(solid), [solid]);

  const section = useMemo(
    () => computeCrossSection(solid, azimuth, tilt, offset),
    [solid, azimuth, tilt, offset],
  );

  // Sync dynamic offset sweep
  useEffect(() => {
    if (!sweeping) return;
    let rafId = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      setOffset((prev) => {
        const next = prev + dt * 0.72 * sweepDirRef.current;
        const limit = Math.min(Math.abs(minOffset), Math.abs(maxOffset)) * 0.85;
        if (next >= limit) {
          sweepDirRef.current = -1;
          return limit;
        }
        if (next <= -limit) {
          sweepDirRef.current = 1;
          return -limit;
        }
        return next;
      });
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [sweeping, minOffset, maxOffset]);

  const syncSolidMesh = useCallback(() => {
    const ctx = sceneCtxRef.current;
    if (!ctx) return;
    if (solidGroupRef.current) {
      ctx.userRoot.remove(solidGroupRef.current);
      disposeObject3D(solidGroupRef.current);
    }
    const nextSolid = buildSolidGroup(solid, isDark);
    solidGroupRef.current = nextSolid;
    ctx.userRoot.add(nextSolid);
  }, [solid, isDark]);

  const syncSectionMesh = useCallback(() => {
    const ctx = sceneCtxRef.current;
    if (!ctx) return;
    if (sectionGroupRef.current) {
      ctx.userRoot.remove(sectionGroupRef.current);
      disposeObject3D(sectionGroupRef.current);
    }
    const nextSection = buildPlaneAndSectionGroup(section, isDark);
    sectionGroupRef.current = nextSection;
    ctx.userRoot.add(nextSection);
  }, [section, isDark]);

  const handleMountScene = useCallback(
    (ctx: Scene3DContext) => {
      sceneCtxRef.current = ctx;
      const sg = buildSolidGroup(solid, isDark);
      const pg = buildPlaneAndSectionGroup(section, isDark);
      solidGroupRef.current = sg;
      sectionGroupRef.current = pg;
      ctx.userRoot.add(sg, pg);

      return () => {
        sceneCtxRef.current = null;
        solidGroupRef.current = null;
        sectionGroupRef.current = null;
      };
    },
    // Initial mount builds current state; subsequent updates run in dedicated effects below
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  useEffect(() => {
    syncSolidMesh();
  }, [syncSolidMesh]);

  useEffect(() => {
    syncSectionMesh();
  }, [syncSectionMesh]);

  const handleSelectSolid = (next: SolidKind) => {
    setSweeping(false);
    setSolid(next);
    const first = SOLID_PRESETS[next][0];
    setAzimuth(first.azimuth);
    setTilt(first.tilt);
    setOffset(first.offset);
  };

  const { normal } = section.plane;
  const solidInfo = SOLID_OPTIONS.find((item) => item.id === solid) ?? SOLID_OPTIONS[0];
  const planeLatex = `${normal.x.toFixed(2)}x ${normal.y >= 0 ? '+' : '-'} ${Math.abs(normal.y).toFixed(2)}y ${normal.z >= 0 ? '+' : '-'} ${Math.abs(normal.z).toFixed(2)}z = ${offset.toFixed(2)}`;

  return (
    <LabLayout
      canvas={
        <Scene3D
          isDark={isDark}
          onMountScene={handleMountScene}
          initialCameraPosition={[4.3, 3.0, 4.7]}
          toolbarExtra={
            <button
              type="button"
              onClick={() => setSweeping((p) => !p)}
              title={sweeping ? '暂停扫描' : '自动扫描截面'}
              aria-label={sweeping ? '暂停扫描' : '自动扫描截面'}
              className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                sweeping
                  ? 'bg-[var(--accent)] text-white'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              {sweeping ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {sweeping ? '暂停' : '扫描'}
            </button>
          }
        />
      }
      controls={
        <>
          <div className="grid grid-cols-3 gap-1.5">
            {SOLID_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleSelectSolid(opt.id)}
                className={`rounded-lg border px-2 py-1.5 text-xs font-medium transition ${
                  solid === opt.id
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="space-y-1">
            <div className="text-[11px] font-medium text-[var(--text-muted)]">经典截面预设</div>
            <div className="flex flex-wrap gap-1.5">
              {SOLID_PRESETS[solid].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    setSweeping(false);
                    setAzimuth(preset.azimuth);
                    setTilt(preset.tilt);
                    setOffset(preset.offset);
                  }}
                  className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)] transition hover:border-[var(--accent)]/40 hover:bg-[var(--accent-soft)] hover:text-[var(--accent-text)]"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <SliderControl
            id="sec-azimuth"
            label="法向量方位角"
            symbol="α"
            value={azimuth}
            min={0}
            max={360}
            step={1}
            valueLabel={`${azimuth.toFixed(0)}°`}
            onCommitPiRad={(rad) => setAzimuth(Math.max(0, Math.min(360, radToDeg(rad))))}
            valueExtra={
              <MathFormula
                latex={formatDegAndRadLatex(degToRad(azimuth), { degDecimals: 0 })}
                className="text-[11px]"
              />
            }
            accentColor="#2563eb"
            minLabel="0°"
            maxLabel="360°"
            onChange={setAzimuth}
          />

          <SliderControl
            id="sec-tilt"
            label="法向量倾角"
            symbol="β"
            value={tilt}
            min={0}
            max={180}
            step={0.5}
            valueLabel={`${tilt.toFixed(1)}°`}
            onCommitPiRad={(rad) => setTilt(Math.max(0, Math.min(180, radToDeg(rad))))}
            valueExtra={
              <MathFormula
                latex={formatDegAndRadLatex(degToRad(tilt), { degDecimals: 1 })}
                className="text-[11px]"
              />
            }
            accentColor="#e11d48"
            minLabel="0°(水平)"
            maxLabel="180°"
            onChange={setTilt}
          />

          <SliderControl
            id="sec-offset"
            label="平面平移偏移"
            symbol="d"
            value={offset}
            min={minOffset}
            max={maxOffset}
            step={0.02}
            valueLabel={offset.toFixed(2)}
            accentColor="#059669"
            onChange={(v) => {
              setSweeping(false);
              setOffset(v);
            }}
          />

          <div className="grid grid-cols-2 gap-2 pt-1 text-xs">
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2">
              <div className="text-[10px] text-[var(--text-muted)]">截面形状</div>
              <div className="mt-0.5 text-xs font-bold text-emerald-600 dark:text-emerald-400">
                {section.shapeName}
              </div>
            </div>
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2">
              <div className="text-[10px] text-[var(--text-muted)]">估算面积 S</div>
              <div className="mt-0.5 font-mono text-sm font-bold text-[var(--text-primary)] tabular-nums">
                {section.area.toFixed(3)}
              </div>
            </div>
          </div>
        </>
      }
      formulas={
        <>
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs">
            <MathFormula latex={planeLatex} displayMode />
          </div>
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-xs">
            <MathFormula
              latex={`\\vec{n} = (${normal.x.toFixed(2)},\\ ${normal.y.toFixed(2)},\\ ${normal.z.toFixed(2)})`}
            />
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2">
              <MathFormula latex={solidInfo.specLatex} />
            </div>
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2">
              <MathFormula latex={`S \\approx ${section.area.toFixed(3)}`} />
            </div>
          </div>
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-xs">
            <MathFormula latex={`L_{\\text{周长}} \\approx ${section.perimeter.toFixed(3)},\\quad N = ${section.vertexCount}`} />
          </div>
        </>
      }
      intuition={
        <>
          <p>
            红色箭头指示切割平面的单位法向量 <MathFormula latex="\vec{n}" />，改变倾角 <MathFormula latex="\beta" />
            等价于调节平面相对于纵轴的倾斜程度，偏移 <MathFormula latex="d" /> 控制平面沿法向量方向的平移距离。
          </p>
          <p>
            尝试正方体的「<strong>正六边形</strong>」预设（平面垂直于体对角线）或圆锥的
            「<strong>抛物线弧 / 双曲线弧</strong>」预设，体会二维圆锥曲线如何起源于三维截面。
          </p>
        </>
      }
    />
  );
}
