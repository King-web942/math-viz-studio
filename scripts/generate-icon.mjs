import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

const assetsDir = path.join(projectRoot, 'assets');
const publicDir = path.join(projectRoot, 'public');
const icoPath = path.join(assetsDir, 'math-viz-studio.ico');
const faviconPath = path.join(publicDir, 'favicon.ico');

// Precomputed CRC-32 lookup table (IEEE 802.3 polynomial)
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buffer) {
  let c = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) {
    c = CRC_TABLE[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePngRgba(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type: RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter type 0 (None)
    rgba.copy(raw, rowStart + 1, y * stride, y * stride + stride);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', compressed),
    makePngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function mix(a, b, t) {
  return a + (b - a) * t;
}

/** Signed distance to a rounded rectangle centered at origin with half-size (bx, by) and radius r. */
function sdRoundedBox(px, py, bx, by, r) {
  const qx = Math.abs(px) - bx + r;
  const qy = Math.abs(py) - by + r;
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  const inside = Math.min(Math.max(qx, qy), 0);
  return outside + inside - r;
}

/** Distance from point (px, py) to line segment AB. */
function distToSegment(px, py, ax, ay, bx, by) {
  const abx = bx - ax;
  const aby = by - ay;
  const apx = px - ax;
  const apy = py - ay;
  const denom = abx * abx + aby * aby;
  const t = denom > 0 ? clamp01((apx * abx + apy * aby) / denom) : 0;
  const cx = ax + abx * t;
  const cy = ay + aby * t;
  return Math.hypot(px - cx, py - cy);
}

/** Alpha-blend straight RGBA source (sr, sg, sb, sa in 0..1) over premultiplied accumulator. */
function blendPixel(buf, idx, sr, sg, sb, sa) {
  const a = clamp01(sa);
  if (a <= 0) return;
  const dr = buf[idx];
  const dg = buf[idx + 1];
  const db = buf[idx + 2];
  const da = buf[idx + 3];
  const invA = 1 - a;
  buf[idx] = sr * a + dr * invA;
  buf[idx + 1] = sg * a + dg * invA;
  buf[idx + 2] = sb * a + db * invA;
  buf[idx + 3] = a + da * invA;
}

/**
 * Renders the MathViz Studio icon artwork at given pixel size using normalized coordinates [-1, 1]^2.
 * Visual motif: deep royal-blue squircle badge, subtle coordinate grid & axes,
 * unit circle (cyan), glowing sine wave (rose-amber gradient), tangent projection line, and focus node.
 */
function renderIconRgba(size) {
  const supersample = size <= 64 ? 4 : 2;
  const w = size * supersample;
  const h = size * supersample;
  const work = new Float32Array(w * h * 4);

  // Precompute dense sine wave polyline in normalized coordinates
  // Placed to harmonize with the unit circle on the left (separated cleanly from circle point!)
  const circleCx = -0.32;
  const circleCy = 0.0;
  const circleR = 0.33;

  // Highlighted point on unit circle at angle = 58°
  const theta = (58 * Math.PI) / 180;
  const dotX = circleCx + circleR * Math.cos(theta);
  const dotY = circleCy - circleR * Math.sin(theta);

  // Wave sweeps from x = -0.10 to +0.76 with peak at x = 0.24 matching exact height dotY!
  const waveAmp = circleR * Math.sin(theta);
  const waveStart = -0.12;
  const waveSpan = 0.88;
  const wavePts = [];
  const waveCount = 120;
  for (let i = 0; i <= waveCount; i++) {
    const t = i / waveCount;
    const x = waveStart + t * waveSpan;
    const phase = t * Math.PI * 1.45;
    const y = -waveAmp * Math.sin(phase);
    wavePts.push({ x, y, t });
  }

  // Green wave tracing node at exact wave crest (phase = π/2 => exact horizontal projection of dotY!)
  const peakT = 0.5 / 1.45;
  const peakX = waveStart + peakT * waveSpan;
  const peakY = -waveAmp;

  // Soft parabola arc in background for calculus motif
  const paraPts = [];
  for (let i = 0; i <= 64; i++) {
    const t = i / 64;
    const x = mix(-0.72, 0.72, t);
    const y = 0.56 - 0.92 * x * x;
    if (y >= -0.78 && y <= 0.78) {
      paraPts.push({ x, y });
    }
  }

  const aa = 2.0 / w;

  for (let pyIdx = 0; pyIdx < h; pyIdx++) {
    const py = ((pyIdx + 0.5) / h) * 2 - 1;
    for (let pxIdx = 0; pxIdx < w; pxIdx++) {
      const px = ((pxIdx + 0.5) / w) * 2 - 1;
      const idx = (pyIdx * w + pxIdx) * 4;

      // Squircle badge mask
      const dBadge = sdRoundedBox(px, py, 0.90, 0.90, 0.30);
      const badgeMask = 1 - smoothstep(-aa, aa, dBadge);
      if (badgeMask <= 0) continue;

      // Rich deep-slate to royal-blue radial + diagonal background gradient
      const diag = clamp01((px + py + 2) * 0.25);
      const glow = Math.exp(-((px + 0.28) * (px + 0.28) + (py + 0.32) * (py + 0.32)) * 2.1);
      const glow2 = Math.exp(-((px - 0.42) * (px - 0.42) + (py - 0.36) * (py - 0.36)) * 2.6);

      let bgR = mix(0.055, 0.082, diag) + glow * 0.14 + glow2 * 0.05;
      let bgG = mix(0.095, 0.155, diag) + glow * 0.27 + glow2 * 0.10;
      let bgB = mix(0.20, 0.39, diag) + glow * 0.46 + glow2 * 0.22;

      work[idx] = clamp01(bgR) * badgeMask;
      work[idx + 1] = clamp01(bgG) * badgeMask;
      work[idx + 2] = clamp01(bgB) * badgeMask;
      work[idx + 3] = badgeMask;

      // Subtle inner border ring
      const borderDist = Math.abs(dBadge + 0.028);
      const borderA = (1 - smoothstep(0.008, 0.026, borderDist)) * 0.34 * badgeMask;
      blendPixel(work, idx, 0.56, 0.78, 1.0, borderA);

      // Subtle coordinate grid lines inside badge
      const innerClip = (1 - smoothstep(-0.08, -0.02, dBadge)) * badgeMask;
      if (innerClip > 0) {
        const gridStep = 0.28;
        const gx = Math.abs(((px + gridStep * 10) % gridStep) - gridStep * 0.5);
        const gy = Math.abs(((py + gridStep * 10) % gridStep) - gridStep * 0.5);
        const gDist = Math.min(gridStep * 0.5 - gx, gridStep * 0.5 - gy);
        const gridA = (1 - smoothstep(0.004, 0.015, gDist)) * 0.11 * innerClip;
        blendPixel(work, idx, 0.65, 0.79, 0.98, gridA);

        // Soft parabola backdrop curve (violet-blue)
        let dPara = 999;
        for (let k = 0; k < paraPts.length - 1; k++) {
          const d = distToSegment(px, py, paraPts[k].x, paraPts[k].y, paraPts[k + 1].x, paraPts[k + 1].y);
          if (d < dPara) dPara = d;
        }
        const paraA = (1 - smoothstep(0.011, 0.028, dPara)) * 0.28 * innerClip;
        blendPixel(work, idx, 0.66, 0.55, 0.98, paraA);

        // Orthogonal X / Y axes
        const axisXDist = Math.abs(py - circleCy);
        const axisYDist = Math.abs(px - circleCx);
        const xAxisMask = Math.abs(px) < 0.76 ? 1 : 0;
        const yAxisMask = Math.abs(py) < 0.72 ? 1 : 0;
        const axisA =
          Math.max(
            (1 - smoothstep(0.008, 0.020, axisXDist)) * xAxisMask,
            (1 - smoothstep(0.008, 0.020, axisYDist)) * yAxisMask,
          ) *
          0.42 *
          innerClip;
        blendPixel(work, idx, 0.85, 0.91, 1.0, axisA);

        // Subtle filled area under sine positive lobe (emerald-cyan translucent fill)
        if (px >= waveStart && px <= waveStart + waveSpan) {
          const wt = (px - waveStart) / waveSpan;
          const phase = wt * Math.PI * 1.45;
          if (phase <= Math.PI) {
            const waveY = -waveAmp * Math.sin(phase);
            if (py >= waveY && py <= 0) {
              blendPixel(work, idx, 0.13, 0.82, 0.93, 0.16 * innerClip);
            }
          }
        }

        // Unit circle glow + crisp cyan ring
        const dCircle = Math.abs(Math.hypot(px - circleCx, py - circleCy) - circleR);
        const cGlow = Math.exp(-dCircle * dCircle * 180) * 0.28 * innerClip;
        blendPixel(work, idx, 0.22, 0.74, 0.97, cGlow);
        const cStroke = (1 - smoothstep(0.024, 0.044, dCircle)) * 0.96 * innerClip;
        blendPixel(work, idx, 0.24, 0.80, 0.99, cStroke);

        // Dashed horizontal projection line strictly bridging circle dot -> wave crest dot
        const projDist = distToSegment(px, py, dotX, dotY, peakX, peakY);
        const dashPhase = Math.sin((px - dotX) * 68);
        if (projDist < 0.02 && dashPhase > 0.0) {
          const projA = (1 - smoothstep(0.008, 0.018, projDist)) * 0.78 * innerClip;
          blendPixel(work, idx, 0.98, 0.84, 0.30, projA);
        }

        // Radius vector & vertical sin segment inside unit circle
        const dRad = distToSegment(px, py, circleCx, circleCy, dotX, dotY);
        const radA = (1 - smoothstep(0.015, 0.030, dRad)) * 0.88 * innerClip;
        blendPixel(work, idx, 0.96, 0.98, 1.0, radA);

        const dSin = distToSegment(px, py, dotX, circleCy, dotX, dotY);
        const sinA = (1 - smoothstep(0.018, 0.034, dSin)) * 0.95 * innerClip;
        blendPixel(work, idx, 0.98, 0.44, 0.52, sinA);

        // Glowing rose-to-amber sine wave curve
        let dWave = 999;
        let bestT = 0;
        for (let k = 0; k < wavePts.length - 1; k++) {
          const a = wavePts[k];
          const b = wavePts[k + 1];
          const d = distToSegment(px, py, a.x, a.y, b.x, b.y);
          if (d < dWave) {
            dWave = d;
            bestT = a.t;
          }
        }
        const wr = mix(0.98, 0.99, bestT);
        const wg = mix(0.42, 0.78, bestT);
        const wb = mix(0.58, 0.28, bestT);
        const wGlow = Math.exp(-dWave * dWave * 160) * 0.34 * innerClip;
        blendPixel(work, idx, wr, wg, wb, wGlow);
        const wStroke = (1 - smoothstep(0.025, 0.047, dWave)) * 0.99 * innerClip;
        blendPixel(work, idx, wr, wg, wb, wStroke);

        // Glowing geometric nodes: circle point & wave peak point
        const dDot = Math.hypot(px - dotX, py - dotY);
        blendPixel(work, idx, 0.99, 0.88, 0.28, Math.exp(-dDot * dDot * 95) * 0.42 * innerClip);
        const dotRing = (1 - smoothstep(0.056, 0.072, dDot)) * innerClip;
        blendPixel(work, idx, 0.07, 0.12, 0.26, dotRing);
        const dotCore = (1 - smoothstep(0.036, 0.052, dDot)) * innerClip;
        blendPixel(work, idx, 0.99, 0.88, 0.32, dotCore);

        const dPeak = Math.hypot(px - peakX, py - peakY);
        blendPixel(work, idx, 0.20, 0.86, 0.62, Math.exp(-dPeak * dPeak * 105) * 0.40 * innerClip);
        const peakRing = (1 - smoothstep(0.048, 0.064, dPeak)) * innerClip;
        blendPixel(work, idx, 0.07, 0.12, 0.26, peakRing);
        const peakCore = (1 - smoothstep(0.030, 0.046, dPeak)) * innerClip;
        blendPixel(work, idx, 0.26, 0.92, 0.66, peakCore);

        // Center origin dot
        const dOrigin = Math.hypot(px - circleCx, py - circleCy);
        const originA = (1 - smoothstep(0.024, 0.038, dOrigin)) * 0.92 * innerClip;
        blendPixel(work, idx, 0.96, 0.98, 1.0, originA);
      }
    }
  }

  // Box downsample from supersampled premultiplied RGBA -> straight RGBA8
  const out = Buffer.alloc(size * size * 4);
  const block = supersample * supersample;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < supersample; sy++) {
        const wy = y * supersample + sy;
        for (let sx = 0; sx < supersample; sx++) {
          const wx = x * supersample + sx;
          const sIdx = (wy * w + wx) * 4;
          r += work[sIdx];
          g += work[sIdx + 1];
          b += work[sIdx + 2];
          a += work[sIdx + 3];
        }
      }
      r /= block;
      g /= block;
      b /= block;
      a /= block;

      const dIdx = (y * size + x) * 4;
      if (a > 1e-6) {
        out[dIdx] = Math.min(255, Math.max(0, Math.round((r / a) * 255)));
        out[dIdx + 1] = Math.min(255, Math.max(0, Math.round((g / a) * 255)));
        out[dIdx + 2] = Math.min(255, Math.max(0, Math.round((b / a) * 255)));
        out[dIdx + 3] = Math.min(255, Math.max(0, Math.round(a * 255)));
      }
    }
  }

  return out;
}

function buildIco(sizes) {
  const images = sizes.map((size) => {
    const rgba = renderIconRgba(size);
    const png = encodePngRgba(size, size, rgba);
    return { size, png };
  });

  const headerSize = 6;
  const entrySize = 16;
  let offset = headerSize + entrySize * images.length;

  const header = Buffer.alloc(headerSize);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // image type: 1 = icon (.ico)
  header.writeUInt16LE(images.length, 4);

  const entries = [];
  for (const img of images) {
    const entry = Buffer.alloc(entrySize);
    entry[0] = img.size >= 256 ? 0 : img.size; // width
    entry[1] = img.size >= 256 ? 0 : img.size; // height
    entry[2] = 0; // palette count
    entry[3] = 0; // reserved
    entry.writeUInt16LE(1, 4); // color planes
    entry.writeUInt16LE(32, 6); // bits per pixel
    entry.writeUInt32LE(img.png.length, 8); // size of PNG payload
    entry.writeUInt32LE(offset, 12); // offset from start of file
    entries.push(entry);
    offset += img.png.length;
  }

  return {
    buffer: Buffer.concat([header, ...entries, ...images.map((img) => img.png)]),
    images,
  };
}

const sizes = [16, 32, 48, 64, 128, 256];
fs.mkdirSync(assetsDir, { recursive: true });
fs.mkdirSync(publicDir, { recursive: true });

const { buffer, images } = buildIco(sizes);
fs.writeFileSync(icoPath, buffer);
fs.writeFileSync(faviconPath, buffer);

console.log(`已生成多尺寸图标: ${icoPath} (${buffer.length} bytes)`);
console.log(`已同步网页 favicon: ${faviconPath}`);
for (const img of images) {
  console.log(`  - ${img.size}x${img.size} PNG (${img.png.length} bytes)`);
}
