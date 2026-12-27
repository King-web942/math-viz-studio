import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { LabLayout } from '../components/LabLayout';
import { MathFormula } from '../components/MathFormula';
import { SliderControl } from '../components/SliderControl';
import { useTheme } from '../context/ThemeContext';
import { Canvas2D, type Canvas2DPointerContext } from '../engines/canvas2d/Canvas2D';
import type { Viewport2D } from '../engines/canvas2d/coordinate';
import {
  drawVerticalPiFraction,
  MATH_CANVAS_FONT,
  type DrawHelpers,
} from '../engines/canvas2d/draw';
import {
  degToRad,
  formatDegAndRadLatex,
  formatDegBadgeLabel,
  formatPiTickParts,
  formatRadAsPiFractionLatex,
  radToDeg,
} from '../math/angleFormat';

interface MathRun {
  text: string;
  italic?: boolean;
}

/**
 * Draws mixed upright function names (sin/cos/tan) and italic math variables (A, θ)
 * with tight kerning and unified baseline using KaTeX/math fonts.
 */
function drawMathRuns(
  ctx: CanvasRenderingContext2D,
  runs: ReadonlyArray<MathRun>,
  cx: number,
  cy: number,
  color: string,
  bgColor: string,
  fontSize = 12,
): void {
  const uprightFont = `600 ${fontSize}px "KaTeX_Main", "Cambria Math", "Segoe UI", system-ui, sans-serif`;
  const italicFont = `italic 600 ${fontSize}px "KaTeX_Math", "Cambria Math", "Segoe UI", system-ui, sans-serif`;

  ctx.save();
  let totalW = 0;
  const widths = runs.map((r) => {
    ctx.font = r.italic ? italicFont : uprightFont;
    const w = ctx.measureText(r.text).width;
    totalW += w;
    return w;
  });

  const padX = 4;
  const h = fontSize + 6;
  ctx.fillStyle = bgColor;
  ctx.beginPath();
  ctx.roundRect(cx - totalW / 2 - padX, cy - h / 2, totalW + padX * 2, h, 4);
  ctx.fill();

  ctx.fillStyle = color;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  let cursor = cx - totalW / 2;
  runs.forEach((r, idx) => {
    ctx.font = r.italic ? italicFont : uprightFont;
    ctx.fillText(r.text, cursor, cy);
    cursor += widths[idx];
  });
  ctx.restore();
}
import {
  computeTrigState,
  formatTrigEquationLatex,
  formatTrigPeriodLatex,
  normalizeAngle,
  sampleGeneralizedAngleArc,
  sampleTrigWave,
  type TrigMode,
} from '../math/trig';

const DEFAULT_VIEWPORT: Viewport2D = {
  centerX: 0,
  centerY: 0,
  scaleX: 60,
  scaleY: 60,
};

const MODE_OPTIONS: Array<{ id: TrigMode; label: string; latex: string }> = [
  { id: 'sin', label: '正弦 sin', latex: 'y = A\\sin(\\omega\\theta + \\varphi)' },
  { id: 'cos', label: '余弦 cos', latex: 'y = A\\cos(\\omega\\theta + \\varphi)' },
  { id: 'tan', label: '正切 tan', latex: 'y = A\\tan(\\omega\\theta + \\varphi)' },
];

export default function TrigUnitCircleLab() {
  const { isDark } = useTheme();
  const [mode, setMode] = useState<TrigMode>('sin');
  const [theta, setTheta] = useState<number>(Math.PI / 3);
  const [amplitude, setAmplitude] = useState<number>(1.2);
  const [omega, setOmega] = useState<number>(1.0);
  const [phi, setPhi] = useState<number>(0);
  const [playing, setPlaying] = useState<boolean>(false);
  const [speed, setSpeed] = useState<number>(1);

  const circleGeometryRef = useRef<{ cx: number; cy: number; radius: number }>({
    cx: 150,
    cy: 200,
    radius: 85,
  });

  // Smooth animation loop when playing
  useEffect(() => {
    if (!playing) return;
    let rafId = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      setTheta((prev) => {
        const next = prev + dt * 0.9 * speed;
        return next > Math.PI * 4 ? next - Math.PI * 4 : next;
      });
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [playing, speed]);

  const trigState = useMemo(
    () => computeTrigState(theta, amplitude, omega, phi, mode),
    [theta, amplitude, omega, phi, mode],
  );

  const handleReset = useCallback(() => {
    setPlaying(false);
    setMode('sin');
    setTheta(Math.PI / 3);
    setAmplitude(1.2);
    setOmega(1.0);
    setPhi(0);
    setSpeed(1);
  }, []);

  const updateAngleFromPointer = useCallback((info: Canvas2DPointerContext) => {
    const { cx, cy } = circleGeometryRef.current;
    const dx = info.screen.x - cx;
    const dy = cy - info.screen.y;
    let angle = Math.atan2(dy, dx);
    if (angle < 0) angle += Math.PI * 2;
    if (!info.altKey) {
      const step = Math.PI / 36; // 5° default snap
      angle = Math.round(angle / step) * step;
      if (angle >= Math.PI * 2 - 1e-6) angle = 0;
    }
    setPlaying(false);
    setTheta(angle);
  }, []);

  const handlePointerDown = useCallback(
    (info: Canvas2DPointerContext) => {
      const { cx, cy, radius } = circleGeometryRef.current;
      const dist = Math.hypot(info.screen.x - cx, info.screen.y - cy);
      if (dist <= radius * 1.38) {
        updateAngleFromPointer(info);
        return true;
      }
      return false;
    },
    [updateAngleFromPointer],
  );

  const onDraw = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      _vp: Viewport2D,
      helpers: DrawHelpers,
      width: number,
      height: number,
      showGrid: boolean,
    ) => {
      const { theme } = helpers;
      const splitX = Math.max(230, Math.min(width * 0.4, 380));
      const pad = 28;
      const circleCx = splitX * 0.5;
      const circleCy = height * 0.52;
      const maxAmp = mode === 'tan' ? 2.4 : Math.max(1.2, amplitude);
      const availR = Math.min(splitX * 0.42 - 12, height * 0.42);
      const unitR = Math.max(36, availR / (mode === 'tan' ? 1.55 : Math.max(1.15, maxAmp * 0.78)));

      // Vertical scale shared cleanly between circle vertical projection and waveform
      const waveYScale = unitR;
      circleGeometryRef.current = {
        cx: circleCx,
        cy: circleCy,
        radius: mode === 'tan' ? unitR : Math.max(unitR, unitR * amplitude),
      };

      // Background subtle divider between circle panel & waveform panel
      ctx.save();
      ctx.strokeStyle = theme.gridMajor;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(splitX, 14);
      ctx.lineTo(splitX, height - 14);
      ctx.stroke();
      ctx.restore();

      // Panel headers
      helpers.drawScreenLabel('单位圆（拖拽 5° 吸附，按 Alt 微调）', 16, 22, theme.tickText, {
        font: '600 11px system-ui, sans-serif',
        bg: false,
      });
      helpers.drawScreenLabel(
        `联动波形：${MODE_OPTIONS.find((m) => m.id === mode)?.label ?? ''}`,
        splitX + 18,
        22,
        theme.tickText,
        { font: '600 11px system-ui, sans-serif', bg: false },
      );

      // --- Left Region: Unit Circle ---
      if (showGrid) {
        ctx.save();
        ctx.strokeStyle = theme.gridMinor;
        ctx.lineWidth = 1;
        for (let k = -2; k <= 2; k++) {
          const gx = circleCx + k * (unitR * 0.5);
          const gy = circleCy + k * (unitR * 0.5);
          if (gx > 12 && gx < splitX - 12) {
            ctx.beginPath();
            ctx.moveTo(gx, 38);
            ctx.lineTo(gx, height - 20);
            ctx.stroke();
          }
          if (gy > 38 && gy < height - 20) {
            ctx.beginPath();
            ctx.moveTo(12, gy);
            ctx.lineTo(splitX - 12, gy);
            ctx.stroke();
          }
        }
        ctx.restore();
      }

      // Circle axes
      ctx.save();
      ctx.strokeStyle = theme.axis;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(18, circleCy);
      ctx.lineTo(splitX - 18, circleCy);
      ctx.moveTo(circleCx, 44);
      ctx.lineTo(circleCx, height - 22);
      ctx.stroke();
      ctx.restore();

      // Optional dashed amplitude circle for sin/cos
      if (mode !== 'tan' && Math.abs(amplitude - 1) > 0.04) {
        ctx.save();
        ctx.strokeStyle = theme.muted;
        ctx.lineWidth = 1.2;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.arc(circleCx, circleCy, unitR * amplitude, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Unit circle outline
      ctx.save();
      ctx.strokeStyle = theme.primary;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(circleCx, circleCy, unitR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Secondary phase indicator when ω ≠ 1 or φ ≠ 0 so raw θ vs ωθ+φ are both explicit
      if (Math.abs(omega - 1) > 1e-3 || Math.abs(phi) > 1e-3) {
        helpers.drawScreenLabel(
          `相位角 ωθ+φ = ${formatDegBadgeLabel(trigState.phase)}`,
          16,
          40,
          theme.accentViolet,
          { font: MATH_CANVAS_FONT(11, 'normal'), bg: true },
        );
      }

      // Angle geometric values
      const cosT = trigState.cosTheta;
      const sinT = trigState.sinTheta;
      const isScaledAmp = mode !== 'tan' && Math.abs(amplitude - 1) > 0.015;
      // Unit circle point P(cosθ, sinθ) on solid blue circle (radius = 1)
      const px = circleCx + cosT * unitR;
      const py = circleCy - sinT * unitR;
      // Scaled reference point Q(A cosθ, A sinθ) on gray dashed circle (radius = A) when A ≠ 1
      const refR = isScaledAmp ? unitR * amplitude : unitR;
      const qx = circleCx + cosT * refR;
      const qy = circleCy - sinT * refR;

      // Generalized angle arc (uses true rawTheta, NEVER truncated % 360)
      const rawTheta = trigState.rawTheta;
      const remTheta = normalizeAngle(rawTheta);
      const minCircleR = Math.min(unitR, refR);
      const wedgeR = Math.min(28, minCircleR * 0.42);
      const arcSample = sampleGeneralizedAngleArc(rawTheta, {
        baseRadius: wedgeR,
        maxRadius: minCircleR * 0.62,
        spiralGapPerTurn: 11,
      });

      ctx.save();
      if (arcSample) {
        // Subtle sector fill for the remainder turn
        const fillR = arcSample.endRadius;
        if (arcSample.isSpiral) {
          if (remTheta > 1e-3) {
            ctx.beginPath();
            ctx.moveTo(circleCx, circleCy);
            ctx.arc(circleCx, circleCy, fillR, 0, -remTheta, true);
            ctx.closePath();
            ctx.fillStyle = theme.isDark ? 'rgba(96,165,250,0.14)' : 'rgba(37,99,235,0.09)';
            ctx.fill();
          }
        } else {
          ctx.beginPath();
          ctx.moveTo(circleCx, circleCy);
          ctx.arc(circleCx, circleCy, fillR, 0, -rawTheta, rawTheta > 0);
          ctx.closePath();
          ctx.fillStyle = theme.isDark ? 'rgba(96,165,250,0.18)' : 'rgba(37,99,235,0.12)';
          ctx.fill();
        }

        // Compute arrowhead tip strictly ON the terminal ray (zero overshoot!)
        const tip = arcSample.points[arcSample.points.length - 1];
        const tipX = circleCx + tip.x;
        const tipY = circleCy - tip.y;
        const tx = arcSample.tipTangent.x;
        const ty = -arcSample.tipTangent.y; // math tangent (y up) -> canvas (y down)
        const arrowLen = 7.5;
        const arrowHalfW = 3.6;
        const retreatPx = arrowLen - 1.5;

        // Build arc stroke trimmed back so the stroke body ends cleanly inside the arrowhead base
        const pts = arcSample.points;
        let stopIdx = pts.length - 1;
        let distBack = 0;
        while (stopIdx > 1) {
          const a = pts[stopIdx];
          const b = pts[stopIdx - 1];
          distBack += Math.hypot(a.x - b.x, a.y - b.y);
          stopIdx -= 1;
          if (distBack >= retreatPx) break;
        }

        // Stroke circular arc or Archimedes spiral (stopping short of tip)
        ctx.strokeStyle = theme.primary;
        ctx.lineWidth = arcSample.isSpiral ? 1.8 : 1.65;
        ctx.beginPath();
        for (let i = 0; i <= stopIdx; i++) {
          const sx = circleCx + pts[i].x;
          const sy = circleCy - pts[i].y;
          if (i === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.stroke();

        // Crisp filled triangular direction arrowhead stopping strictly at (tipX, tipY)
        ctx.fillStyle = theme.primary;
        ctx.beginPath();
        ctx.moveTo(tipX, tipY);
        ctx.lineTo(tipX - tx * arrowLen - ty * arrowHalfW, tipY - ty * arrowLen + tx * arrowHalfW);
        ctx.lineTo(tipX - tx * arrowLen + ty * arrowHalfW, tipY - ty * arrowLen - tx * arrowHalfW);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      // Angle θ label showing TRUE generalized angle (e.g. 410°), strictly using lining numerals (MATH_CANVAS_FONT)
      // and ALWAYS staying inside the arc's own quadrant right outside the arc
      const thText = `θ = ${formatDegBadgeLabel(rawTheta)}`;
      ctx.save();
      ctx.font = MATH_CANVAS_FONT(12, 'normal');
      const thHalfW = ctx.measureText(thText).width * 0.5 + 4;
      const thDist = (arcSample ? arcSample.endRadius : wedgeR) + 18;
      let labelAng: number;
      if (remTheta < 0.06) {
        // 0°, 360°, 720° -> cleanly just above +x axis in Q1
        labelAng = (28 * Math.PI) / 180;
      } else if (remTheta <= Math.PI / 2) {
        // Q1 (e.g. 60°, 410°): strictly keep inside Q1, never push across y-axis into Q2
        labelAng = Math.max(0.28, Math.min(remTheta * 0.5, Math.PI / 2 - 0.24));
      } else {
        labelAng = remTheta * 0.5;
        // Nudge slightly inside the swept arc if bisector lands right on an axis
        const nudge = (10 * Math.PI) / 180;
        const sinL = Math.sin(labelAng);
        const cosL = Math.cos(labelAng);
        if (Math.abs(sinL * thDist) < 12) {
          labelAng += sinL >= 0 ? -nudge : nudge;
        } else if (Math.abs(cosL * thDist) < 14) {
          labelAng += cosL >= 0 ? -nudge : nudge;
        }
      }

      let bestX = circleCx + thDist * Math.cos(labelAng);
      let bestY = circleCy - thDist * Math.sin(labelAng);
      if (remTheta <= Math.PI / 2) {
        bestX = Math.max(circleCx + thHalfW + 4, bestX);
        bestY = Math.min(circleCy - 12, bestY);
      }
      bestX = Math.max(thHalfW + 8, Math.min(splitX - thHalfW - 8, bestX));
      bestY = Math.max(54, Math.min(height - 20, bestY));

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.miterLimit = 2;
      ctx.strokeStyle = theme.background;
      ctx.lineWidth = 4;
      ctx.strokeText(thText, bestX, bestY);
      ctx.fillStyle = theme.primary;
      ctx.fillText(thText, bestX, bestY);
      ctx.restore();

      // Radius vector from origin through P out to Q (radius = A when A ≠ 1)
      ctx.save();
      ctx.strokeStyle = theme.axis;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(circleCx, circleCy);
      ctx.lineTo(px, py);
      ctx.stroke();
      if (isScaledAmp) {
        ctx.strokeStyle = theme.muted;
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(qx, qy);
        ctx.stroke();
      }
      ctx.restore();

      // Right angle marker at the projection foot (A cosθ, 0) or (cosθ, 0)
      if (Math.abs(cosT) > 0.14 && Math.abs(sinT) > 0.14) {
        const s = 7;
        const sx = cosT > 0 ? -s : s;
        const sy = sinT > 0 ? -s : s;
        ctx.save();
        ctx.strokeStyle = theme.muted;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(qx + sx, circleCy);
        ctx.lineTo(qx + sx, circleCy + sy);
        ctx.lineTo(qx, circleCy + sy);
        ctx.stroke();
        ctx.restore();
      }

      // Cosine segment (horizontal on x-axis matching active radius: 1 or A)
      ctx.save();
      ctx.strokeStyle = theme.accentCyan;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(circleCx, circleCy);
      ctx.lineTo(qx, circleCy);
      ctx.stroke();
      ctx.restore();

      // Sine segment (vertical from x-axis to active point Q or P)
      ctx.save();
      ctx.strokeStyle = theme.accentRose;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(qx, circleCy);
      ctx.lineTo(qx, qy);
      ctx.stroke();
      ctx.restore();

      // Tangent line segment at x = 1 when tan mode
      const tanX = circleCx + unitR;
      if (mode === 'tan') {
        ctx.save();
        ctx.strokeStyle = theme.muted;
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(tanX, 46);
        ctx.lineTo(tanX, height - 22);
        ctx.stroke();
        ctx.restore();

        if (trigState.tanTheta !== null && Math.abs(trigState.tanTheta) < 3.2) {
          const tanY = circleCy - trigState.tanTheta * unitR;
          const clampedY = Math.max(46, Math.min(height - 22, tanY));
          ctx.save();
          ctx.strokeStyle = theme.muted;
          ctx.lineWidth = 1.2;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(tanX, clampedY);
          ctx.stroke();
          ctx.restore();

          ctx.save();
          ctx.strokeStyle = theme.accentAmber;
          ctx.lineWidth = 3.2;
          ctx.beginPath();
          ctx.moveTo(tanX, circleCy);
          ctx.lineTo(tanX, clampedY);
          ctx.stroke();
          ctx.restore();

          ctx.beginPath();
          ctx.arc(tanX, clampedY, 4.5, 0, Math.PI * 2);
          ctx.fillStyle = theme.accentAmber;
          ctx.fill();
          drawMathRuns(
            ctx,
            [{ text: 'tan ', italic: false }, { text: 'θ', italic: true }],
            tanX + 22,
            (circleCy + clampedY) / 2,
            theme.accentAmber,
            theme.labelBg,
            12,
          );
        }
      }

      // Segment labels: upright sin/cos + italic A & θ (zero wide kerning gap!)
      const cosRuns: MathRun[] = isScaledAmp
        ? [{ text: 'A', italic: true }, { text: 'cos ', italic: false }, { text: 'θ', italic: true }]
        : [{ text: 'cos ', italic: false }, { text: 'θ', italic: true }];
      const sinRuns: MathRun[] = isScaledAmp
        ? [{ text: 'A', italic: true }, { text: 'sin ', italic: false }, { text: 'θ', italic: true }]
        : [{ text: 'sin ', italic: false }, { text: 'θ', italic: true }];

      drawMathRuns(
        ctx,
        cosRuns,
        (circleCx + qx) / 2,
        circleCy + (sinT >= 0 ? 16 : -16),
        theme.accentCyan,
        theme.labelBg,
        12,
      );
      drawMathRuns(
        ctx,
        sinRuns,
        qx + (cosT >= 0 ? (isScaledAmp ? 28 : 22) : -(isScaledAmp ? 28 : 22)),
        (circleCy + qy) / 2,
        theme.accentRose,
        theme.labelBg,
        12,
      );

      // Subtle marker on unit circle P when A ≠ 1, main draggable handle on active point Q
      if (isScaledAmp) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(px, py, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = theme.primary;
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = theme.background;
        ctx.stroke();
        ctx.restore();
      }

      ctx.save();
      ctx.beginPath();
      ctx.arc(qx, qy, 7, 0, Math.PI * 2);
      ctx.fillStyle = isScaledAmp ? theme.accentRose : theme.primary;
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = theme.background;
      ctx.stroke();
      ctx.restore();

      // --- Right Region: Synchronized Waveform ---
      const waveLeft = splitX + pad;
      const waveRight = width - 22;
      const waveW = Math.max(120, waveRight - waveLeft);
      const xMin = 0;
      const xMax = Math.PI * 4;
      const waveToScreenX = (x: number) => waveLeft + ((x - xMin) / (xMax - xMin)) * waveW;
      const waveToScreenY = (y: number) => circleCy - y * waveYScale;

      // Grid lines in wave panel
      if (showGrid) {
        ctx.save();
        ctx.strokeStyle = theme.gridMinor;
        ctx.lineWidth = 1;
        for (let k = 0; k <= 8; k++) {
          const x = k * (Math.PI / 2);
          const sx = waveToScreenX(x);
          ctx.beginPath();
          ctx.moveTo(sx, 44);
          ctx.lineTo(sx, height - 22);
          ctx.stroke();
        }
        for (let y = -3; y <= 3; y++) {
          const sy = waveToScreenY(y * 0.5);
          if (sy < 44 || sy > height - 22) continue;
          ctx.beginPath();
          ctx.moveTo(waveLeft, sy);
          ctx.lineTo(waveRight, sy);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Waveform axes
      ctx.save();
      ctx.strokeStyle = theme.axis;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(waveLeft, circleCy);
      ctx.lineTo(waveRight, circleCy);
      ctx.moveTo(waveLeft, 44);
      ctx.lineTo(waveLeft, height - 22);
      ctx.stroke();
      ctx.restore();

      // Vertical π fraction tick labels on wave x-axis (zero slash text!)
      ctx.save();
      for (let k = 0; k <= 8; k++) {
        const val = k * (Math.PI / 2);
        const sx = waveToScreenX(val);
        ctx.beginPath();
        ctx.moveTo(sx, circleCy - 3);
        ctx.lineTo(sx, circleCy + 3);
        ctx.strokeStyle = theme.axis;
        ctx.stroke();
        if (k === 0 || k % 2 === 0 || waveW > 420) {
          const parts = formatPiTickParts(val, 2, 1);
          drawVerticalPiFraction(ctx, k === 0 ? sx + 7 : sx, circleCy + 6, parts, theme.tickText, 11);
        }
      }
      ctx.restore();

      // Clip waveform vertically to panel bounds
      ctx.save();
      ctx.beginPath();
      ctx.rect(waveLeft, 44, waveW, height - 66);
      ctx.clip();

      // Faint full waveform reference
      const waveSamples = sampleTrigWave(mode, amplitude, omega, phi, xMin, xMax, 560);
      const waveColor =
        mode === 'sin' ? theme.accentRose : mode === 'cos' ? theme.accentCyan : theme.accentAmber;

      ctx.strokeStyle = theme.muted;
      ctx.lineWidth = 1.5;
      ctx.globalAlpha = 0.4;
      ctx.beginPath();
      let down = false;
      for (const s of waveSamples) {
        if (s.y === null) {
          down = false;
          continue;
        }
        const sx = waveToScreenX(s.x);
        const sy = waveToScreenY(s.y);
        if (!down) {
          ctx.moveTo(sx, sy);
          down = true;
        } else {
          ctx.lineTo(sx, sy);
        }
      }
      ctx.stroke();

      // Highlighted traced waveform from 0 to current theta
      ctx.globalAlpha = 1;
      ctx.strokeStyle = waveColor;
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      down = false;
      for (const s of waveSamples) {
        if (s.x > theta) break;
        if (s.y === null) {
          down = false;
          continue;
        }
        const sx = waveToScreenX(s.x);
        const sy = waveToScreenY(s.y);
        if (!down) {
          ctx.moveTo(sx, sy);
          down = true;
        } else {
          ctx.lineTo(sx, sy);
        }
      }
      ctx.stroke();
      ctx.restore();

      // Current wave tracing marker & horizontal projection bridge
      const curWaveX = waveToScreenX(theta);
      if (trigState.waveValue !== null) {
        const curWaveY = waveToScreenY(trigState.waveValue);
        const inView = curWaveY >= 44 && curWaveY <= height - 22;

        // Horizontal dashed projection bridge when phase matches unit circle directly (sin & default)
        if (inView) {
          ctx.save();
          ctx.strokeStyle = waveColor;
          ctx.lineWidth = 1.3;
          ctx.setLineDash([5, 4]);
          ctx.globalAlpha = 0.75;
          ctx.beginPath();
          if (mode === 'sin' && omega === 1 && Math.abs(phi) < 0.02) {
            ctx.moveTo(qx, qy);
            ctx.lineTo(curWaveX, curWaveY);
          } else {
            ctx.moveTo(waveLeft, curWaveY);
            ctx.lineTo(curWaveX, curWaveY);
          }
          ctx.stroke();

          // Vertical guide to theta axis
          ctx.beginPath();
          ctx.moveTo(curWaveX, circleCy);
          ctx.lineTo(curWaveX, curWaveY);
          ctx.stroke();
          ctx.restore();

          // Tracing dot on waveform
          ctx.save();
          ctx.beginPath();
          ctx.arc(curWaveX, curWaveY, 6, 0, Math.PI * 2);
          ctx.fillStyle = waveColor;
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = theme.background;
          ctx.stroke();
          ctx.restore();
        }
      }

      // Connect vertical projection directly when sin mode has phase shift/freq change
      if (mode === 'sin' && !(omega === 1 && Math.abs(phi) < 0.02)) {
        ctx.save();
        ctx.strokeStyle = theme.accentRose;
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 4]);
        ctx.globalAlpha = 0.45;
        ctx.beginPath();
        ctx.moveTo(qx, qy);
        ctx.lineTo(splitX, qy);
        ctx.stroke();
        ctx.restore();
      }
    },
    [amplitude, mode, omega, phi, theta, trigState],
  );

  const liveEquation = formatTrigEquationLatex(mode, amplitude, omega, phi);
  const periodLatex = formatTrigPeriodLatex(mode, omega);
  const tanDisplay =
    trigState.tanTheta === null ? '\\text{未定义（渐近线）}' : trigState.tanTheta.toFixed(3);
  const waveDisplay =
    trigState.waveValue === null ? '\\text{未定义}' : trigState.waveValue.toFixed(3);

  return (
    <LabLayout
      canvas={
        <Canvas2D
          initialViewport={DEFAULT_VIEWPORT}
          isDark={isDark}
          allowPanZoom={false}
          showCoords={false}
          onDraw={onDraw}
          onCustomPointerDown={handlePointerDown}
          onCustomPointerMove={updateAngleFromPointer}
          onReset={handleReset}
          testId="trig-canvas-container"
          toolbarExtra={
            <button
              type="button"
              onClick={() => setPlaying((p) => !p)}
              title={playing ? '暂停动画' : '自动播放'}
              aria-label={playing ? '暂停动画' : '自动播放'}
              className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                playing
                  ? 'bg-[var(--accent)] text-white'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {playing ? '暂停' : '播放'}
            </button>
          }
        />
      }
      controls={
        <>
          <div className="grid grid-cols-3 gap-1.5">
            {MODE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setMode(opt.id)}
                className={`rounded-lg border px-2 py-1.5 text-xs font-medium transition ${
                  mode === opt.id
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <SliderControl
            id="trig-theta"
            label="角度"
            symbol="θ"
            value={theta}
            min={0}
            max={Math.PI * 4}
            step={Math.PI / 36}
            snapStep={Math.PI / 36}
            valueLabel={formatDegBadgeLabel(theta)}
            editValue={radToDeg(theta)}
            editMin={0}
            editMax={720}
            editDecimals={0}
            onEditStart={() => setPlaying(false)}
            onCommitEdit={(deg) => {
              setPlaying(false);
              setTheta(degToRad(deg));
            }}
            onCommitPiRad={(rad) => {
              setPlaying(false);
              setTheta(Math.max(0, Math.min(Math.PI * 4, rad)));
            }}
            valueExtra={
              <MathFormula
                latex={formatDegAndRadLatex(theta, { degDecimals: 1 })}
                className="text-[11px]"
              />
            }
            accentColor="#2563eb"
            minLabel="0"
            maxLabel="4π"
            onChange={(v) => {
              setPlaying(false);
              setTheta(v);
            }}
          />

          <SliderControl
            id="trig-amplitude"
            label="振幅"
            symbol="A"
            value={amplitude}
            min={0.3}
            max={2.0}
            step={0.05}
            valueLabel={amplitude.toFixed(2)}
            accentColor="#e11d48"
            onChange={setAmplitude}
          />

          <SliderControl
            id="trig-omega"
            label="角频率"
            symbol="ω"
            value={omega}
            min={0.5}
            max={4.0}
            step={0.1}
            valueLabel={omega.toFixed(1)}
            accentColor="#7c3aed"
            onChange={setOmega}
          />

          <SliderControl
            id="trig-phi"
            label="初相"
            symbol="φ"
            value={phi}
            min={-Math.PI}
            max={Math.PI}
            step={Math.PI / 12}
            snapStep={Math.PI / 12}
            valueLabel={formatDegBadgeLabel(phi)}
            editValue={radToDeg(phi)}
            editMin={-180}
            editMax={180}
            editDecimals={0}
            onCommitEdit={(deg) => setPhi(degToRad(deg))}
            onCommitPiRad={(rad) => setPhi(Math.max(-Math.PI, Math.min(Math.PI, rad)))}
            valueExtra={
              <MathFormula
                latex={formatDegAndRadLatex(phi, { degDecimals: 0 })}
                className="text-[11px]"
              />
            }
            accentColor="#0891b2"
            minLabel="-π"
            maxLabel="π"
            onChange={setPhi}
          />

          <div className="flex items-center justify-between pt-1">
            <span className="text-[11px] font-medium text-[var(--text-muted)]">播放倍速</span>
            <div className="flex gap-1">
              {[0.5, 1, 2].map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSpeed(s)}
                  className={`rounded-md px-2 py-0.5 font-mono text-[11px] transition ${
                    speed === s
                      ? 'bg-[var(--accent)] text-white'
                      : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  {s}×
                </button>
              ))}
            </div>
          </div>
        </>
      }
      formulas={
        <>
          <div className="rounded-xl bg-[var(--bg-elevated)] px-3 py-2 border border-[var(--border-subtle)]">
            <MathFormula latex={liveEquation} displayMode />
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="rounded-lg bg-[var(--bg-elevated)] px-2.5 py-2 border border-[var(--border-subtle)]">
              <MathFormula
                latex={`\\theta ${formatRadAsPiFractionLatex(theta).startsWith('\\approx') ? '' : '= '}${formatRadAsPiFractionLatex(theta)}`}
              />
            </div>
            <div className="rounded-lg bg-[var(--bg-elevated)] px-2.5 py-2 border border-[var(--border-subtle)]">
              <MathFormula latex={`T ${periodLatex.startsWith('\\approx') ? '' : '= '}${periodLatex}`} />
            </div>
            <div className="rounded-lg bg-[var(--bg-elevated)] px-2.5 py-2 border border-[var(--border-subtle)]">
              <MathFormula latex={`\\sin\\theta = ${trigState.sinTheta.toFixed(3)}`} />
            </div>
            <div className="rounded-lg bg-[var(--bg-elevated)] px-2.5 py-2 border border-[var(--border-subtle)]">
              <MathFormula latex={`\\cos\\theta = ${trigState.cosTheta.toFixed(3)}`} />
            </div>
          </div>
          <div className="rounded-lg bg-[var(--bg-elevated)] px-2.5 py-2 text-xs border border-[var(--border-subtle)]">
            <MathFormula latex={`\\tan\\theta = ${tanDisplay}`} />
          </div>
          <div className="rounded-lg bg-[var(--bg-elevated)] px-2.5 py-2 text-xs border border-[var(--border-subtle)]">
            <MathFormula latex={`y(\\theta) = ${waveDisplay},\\quad \\sin^2\\theta+\\cos^2\\theta = ${trigState.pythagoreanCheck.toFixed(3)}`} />
          </div>
        </>
      }
      intuition={
        <>
          <p>
            单位圆上动点 <MathFormula latex="P(\cos\theta, \sin\theta)" /> 的纵坐标对应正弦值，横坐标对应余弦值，
            直线 <MathFormula latex="x=1" /> 上被射线截出的有向线段对应正切值。
          </p>
          <p>
            当 <strong>A</strong> 放大波形纵向起伏、<strong>ω</strong> 压缩水平周期、<strong>φ</strong> 左右平移初相时，
            周期公式始终满足 <MathFormula latex={mode === 'tan' ? 'T=\\frac{\\pi}{\\omega}' : 'T=\\frac{2\\pi}{\\omega}'} />。
          </p>
        </>
      }
    />
  );
}
