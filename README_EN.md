<div align="center">

[简体中文](./README.md) | English

# MathViz Studio

**Offline-Ready Interactive 2D/3D Math Visualization Lab · 31 Hands-On Experiments · Zero External CDN**

Explore plane geometry, pre-calculus, multivariable calculus, and linear algebra through real-time parameters, dynamic KaTeX formulas, and smooth WebGL 3D scenes.

### [🚀 Live Demo (No Installation Required)](https://king-web942.github.io/math-viz-studio/)

`https://king-web942.github.io/math-viz-studio/` · License: [MIT](./LICENSE) · Release: `v1.0.0`

</div>

<p align="center">
  <img src="./docs/media/demo-calculus-3d.gif" alt="3D saddle surface tangent plane & gradient and Gauss divergence streamline particles" width="100%" />
</p>

<p align="center">
  <img src="./docs/media/demo-linalg-3d.gif" alt="3D linear transformation grid deformation and quadratic form principal axes" width="49%" />
  <img src="./docs/media/demo-geometry-features.gif" alt="Triangle centers Euler line dragging and Taylor series approximation" width="49%" />
</p>

<p align="center">
  <sub>Top: 3D surface tangent plane &amp; gradient / Gauss divergence streamlines &nbsp;|&nbsp; Bottom left: 3D linear transform &amp; quadratic axes &nbsp;|&nbsp; Bottom right: Euler line / Taylor series</sub>
</p>

> **Language note:** The current in-app UI labels are in Simplified Chinese, while all 3D interactions, sliders, coordinate axes, and KaTeX equations are standard mathematical notation and intuitive to explore right away.

---

## Highlights

- **31 Interactive 2D / 3D Labs (Zero Placeholders)** — Organized in classic textbook progression: **Plane Geometry (4) → Foundations & Conics (5) → Calculus (15) → Linear Algebra (7)**, all loaded lazily via `React.lazy`.
- **100% Offline & Zero External CDNs** — Three.js, KaTeX fonts/styles, and Lucide icons are bundled locally via Vite. Works seamlessly without an internet connection.
- **Safe Pure-TypeScript AST Math Engine** — Parses user-defined formulas without `eval()` or `new Function()`, supports implicit multiplication, automatic parameter sliders, higher-order autodiff (Taylor expansions), adaptive numerical integration, and a textbook-style popup math keypad (`xⁿ`, `|x|`, `√`, `log₁₀`).
- **Right-Handed Z-up 3D Engine with GPU Clipping** — Standardized `Z`-up math coordinates, GPU local clipping planes (`renderer.localClippingEnabled`) with analytical surface normals, high-DPI `SRGBColorSpace` sprites, `InstancedMesh` flow particles, and strict WebGL resource disposal across all 13 3D scenes.
- **Productivity Features** — Light/dark themes, scene bookmark manager with JSON export/import, high-DPI PNG snapshot export (2D, 3D, and hybrid layouts), hash routing (`#/lab/<id>`), and keyboard shortcuts (`/` search, `Esc` clear, `Alt + ↑ / ↓` switch labs).

---

## Lab Catalog (31 Modules)

| Category | Labs | Core Topics |
| --- | :-: | --- |
| **Plane Geometry** | 4 | Triangle centers & Euler line, circle theorems & Ptolemy, geometric transforms, classic moving-point loci & extrema |
| **Foundations & Conics** | 5 | Multi-function / parametric / polar plotter, unit circle trig, 3D solid cross sections, conic workshop, complex plane & Euler's formula |
| **Calculus** | 15 | $\varepsilon$-$\delta$ limits, IVT bisection, derivatives, mean value theorems, Riemann/FTC, improper integrals, solids of revolution, ODE slope/phase plane, quadrics & vectors, gradients, Lagrange multipliers, multiple integrals, Green's/Gauss/Stokes theorems, Taylor/Fourier series |
| **Linear Algebra** | 7 | 2D/3D linear transforms & determinant, nullspace & RREF, four fundamental subspaces & least squares, Gram-Schmidt & QR, eigen & power iteration, quadratic forms & principal axes, SVD geometry |

<details>
<summary><b>Expand all 31 interactive labs</b></summary>

### 1. Plane Geometry (4)
1. `triangle-centers-euler-line` — Triangle centers (O, G, H, I), nine-point circle, Euler line ($GH=2GO$), and laws of sines/cosines (2D)
2. `circle-theorems-lab` — Inscribed/central angles, tangent-chord theorem, power of a point, and Ptolemy's theorem (2D)
3. `geometric-transforms-models` — Translation, rotation, reflection, homothety, and classic congruence/similarity models (2D)
4. `moving-point-locus-extrema` — Trace-enabled loci for Heron's reflection, Apollonius circles, rotating homothety, and polarization identity (2D)

### 2. Foundations & Conics (5)
5. `multi-plot-board` — Up to 4 simultaneous explicit, parametric, or polar curves with shared parameter sliders (2D)
6. `trig-unit-circle` — Linked unit circle projection and wave synthesis with spiral generalized angle arcs (2D)
7. `solid-cross-section-3d` — Interactive cutting plane through cubes, cylinders, and cones with live area readout (3D)
8. `conic-eccentricity` — Eccentricity evolution, focal triangles, chord midpoints, optical reflection, pole-polar, and director circle (2D)
9. `complex-euler-plane` — Complex arithmetic, $n$-th roots of unity, and Euler's formula 2D/3D helix projection (2D / 3D)

### 3. Calculus (15)
10. `epsilon-delta-squeeze` — Visual $\varepsilon$-$\delta$ limit game and squeeze theorem envelopes for custom functions (2D)
11. `ivt-bisection` — Intermediate value theorem and step-by-step bisection with discontinuity counterexamples (2D)
12. `derivative-secant-tangent` — Secant-to-tangent limit linked with the derivative curve (2D)
13. `mean-value-curve-analysis` — Rolle, Lagrange, and Cauchy mean value points plus strict concavity/inflection analysis (2D)
14. `riemann-ftc` — Left/right/midpoint/trapezoid Riemann sums linked with the accumulation function $F(x)$ (2D)
15. `improper-integral-sub` — $p$-integral convergence threshold ($p=1$) and dual-view substitution area invariance (2D)
16. `area-solid-revolution` — Bounded area (X/Y, inequalities, polar/parametric) and 3D solids of revolution with slices (3D)
17. `ode-slope-phase-plane` — Bidirectional RK4 trajectories on slope fields and damped harmonic oscillator phase plane (2D)
18. `space-geometry-quadrics-3d` — Right-handed $Z$-up quadric surfaces with GPU clipping, orthogonal traces, and vector products (3D)
19. `multivariate-surface-3d` — Clipped 3D surfaces, analytical normals, tangent planes, and 2D contour gradient fields (3D)
20. `lagrange-multipliers-3d` — Branch-safe Marching Squares constraints verifying contour tangency and collinear gradients (3D)
21. `multiple-integrals-3d` — Double integral order reversal / polar mode and triple integral cylindrical/spherical slices (3D)
22. `vector-field-green-2d` — Draggable Bézier line integrals, curl cancellation grids, and non-simply-connected singularity demo (2D)
23. `gauss-stokes-3d` — `InstancedMesh` divergence flow particles and deformable Stokes curl flux conservation (3D)
24. `taylor-fourier-series` — Autodiff Taylor approximations and Fourier epicycle synthesis with Gibbs overshoot (2D)

### 4. Linear Algebra (7)
25. `linear-transform` — Editable 2D/3D matrix transforms animating basis vectors, grid warp, and determinant scaling (3D / 2D)
26. `nullspace-linear-system` — 3×3 homogeneous plane intersections linked with live RREF and nullspace basis vectors (3D)
27. `least-squares-subspaces-3d` — Domain affine solutions vs. codomain column-space projection, draggable $\mathbf{b}$, and 2D regression (3D / 2D)
28. `gram-schmidt-qr-3d` — Step-by-step animated Gram-Schmidt orthogonalization with residual shadows and $A=QR$ check (3D)
29. `eigen-power-iteration` — Real eigen-axes, complex spiral dynamics, and interactive power iteration convergence (2D)
30. `quadratic-form-axes-3d` — GPU-clipped 3D heatmap, analytical 2D contours, one-click diagonalization, and 3-variable Jacobi check (3D / 2D)
31. `svd-geometry` — Three-step geometric decomposition ($V^\top \to \Sigma \to U$) and rank-1 approximation (2D)

</details>

---

## Local Development & Build

```bash
# Install dependencies
npm install

# Start dev server
npm run dev

# Type check & unit tests
npm run typecheck
npm test

# Production build (outputs to dist/)
npm run build

# Run zero-dependency offline static launcher (http://127.0.0.1:4179)
npm run start:local
```

---

## Tech Stack & License

- **Stack:** React 19 · TypeScript 5.8 · Vite 6 · Tailwind CSS v4 · Three.js · KaTeX · Lucide React · Vitest 3
- **License:** [MIT License](./LICENSE) (Copyright © 2026 King-web942)
