# MathViz Studio v1.0.0 — 全学段数学交互可视化平台

**MathViz Studio** 是一个完全本地离线运行的数学交互可视化工作台，按照经典教科书学习顺序覆盖**平面几何（4）→ 初高中基础（5）→ 大学微积分（15）→ 线性代数（7）**四大专题，共内置 **31 个零占位交互式 2D / 3D 实验**。每个实验均由纯 TypeScript 数学内核实时驱动，结合高精度画布渲染、动态 KaTeX 印刷体公式与直觉解析，帮助学习者从几何与代数双重视角透彻理解数学本质。

---

## 核心特性

- **31 个完整交互实验（零占位）**：涵盖欧氏平面几何、函数与圆锥曲线、一元/多元微积分与矢量场论、矩阵代数与正交分解全链路，全部走 `React.lazy` 按需懒加载。
- **100% 中文离线、零海外 CDN**：KaTeX 字体与样式、Three.js、Lucide 图标全部本地 npm 打包，无外链超时，断网可用。
- **教科书级数学排版与符号规范**：
  - 全站统一 KaTeX 竖排真分数弧度（零斜杠 `π/`），精确根式与分数符号化渲染（零 `+ 0`、`+ -`、`-0.0000` 或 `0.00e+0`）；
  - 2D/3D 角度标注使用等高齐线数学字体栈与主题底色描边防压字；
  - 所有输入框与小键盘严禁暴露编程符号（采用 `xⁿ`、`|x|`、`√`、`log₁₀`）。
- **双主题与全站效率工具**：
  - 深色 / 浅色双主题无缝切换与 `localStorage` 持久化；
  - 一键**导出高清 PNG**（兼容纯 2D、纯 3D 与 2D+3D 混合页面，自动铺设实心主题底色防黑底）；
  - **我的场景收藏夹**（支持完整参数与图元快照保存、跨懒加载实验防竞态还原、JSON 导入导出备份）；
  - 键盘快捷键：`/` 聚焦实验搜索、`Esc` 清空/关闭、`Alt + ↑ / ↓` 快速切换上下实验；
  - Hash 路由同步（`#/lab/<id>`），支持直接定位与浏览器前进/后退。

---

## 实验总览表（共 31 个，按教科书学习先后顺序排列）

### 一、平面几何（4 个）

| # | 实验 ID | 实验名称 | 引擎 | 数学内核 | 核心概念与交互要点 |
| :-: | --- | --- | :-: | --- | --- |
| 1 | `triangle-centers-euler-line` | 三角形四心、欧拉线与解三角形 | 2D | `src/math/planeGeometry.ts` | 拖拽顶点叠加外心/重心/垂心/内心与九点圆，实时验证欧拉线 $GH=2GO$ 与正余弦定理 |
| 2 | `circle-theorems-lab` | 圆的性质、定理群与四点共圆 | 2D | `src/math/planeGeometry.ts` | 圆周角/圆心角、弦切角、圆幂守恒（相交弦/割线/切割线）及自动防自交的托勒密定理 |
| 3 | `geometric-transforms-models` | 几何变换、全等相似与经典辅助线模型 | 2D | `src/math/planeGeometry.ts` | 连续动画演绎平移/旋转/轴对称/位似，以及手拉手、半角旋转拼接与 K 字型相似 |
| 4 | `moving-point-locus-extrema` | 经典动点、最值、轨迹与极化恒等式 | 2D | `src/math/planeGeometry.ts` | 轨迹留痕去重演示将军饮马、胡不归、阿氏圆与 $k=1$ 中垂线、瓜豆原理及极化恒等式 |

### 二、初高中基础（5 个）

| # | 实验 ID | 实验名称 | 引擎 | 数学内核 | 核心概念与交互要点 |
| :-: | --- | --- | :-: | --- | --- |
| 5 | `multi-plot-board` | 通用多函数、参数与极坐标画板 | 2D | `src/math/multiPlot.ts` | 同屏叠加最多 4 条显式/参数/极坐标自定义函数，共享自动参数滑块与零点/极值/交点开关 |
| 6 | `trig-unit-circle` | 三角函数与单位圆联动 | 2D | `src/math/trig.ts` | 单位圆投影与右侧波形同步描点，支持广义螺旋角弧箭头、$5^\circ$ 吸附与精确 $\pi$ 周期 |
| 7 | `solid-cross-section-3d` | 立体几何 3D 截面实验 | 3D | `src/math/crossSection3d.ts` | 自由旋转平移切割平面，观察正方体、圆柱与圆锥真实截面形状、面积与方位角/倾角 |
| 8 | `conic-eccentricity` | 圆锥曲线解析几何工坊 | 2D | `src/math/conicsWorkshop.ts` | 离心率统一演化、焦点三角形、点差法/第三定义、抛物线焦半径、光学反射、极点极线（交错弦）与蒙日圆 |
| 9 | `complex-euler-plane` | 复平面几何与欧拉公式 $e^{i\theta}$ | 2D / 3D | `src/math/expression.ts` | 拖拽演示复数四则与 $n$ 次单位根正多边形，联动欧拉公式 2D 单位圆与 3D 螺旋投影 |

### 三、大学微积分（15 个，按同济《高等数学》上、下册章序）

| # | 实验 ID | 实验名称 | 引擎 | 数学内核 | 核心概念与交互要点 |
| :-: | --- | --- | :-: | --- | --- |
| 10 | `epsilon-delta-squeeze` | 极限的 $\varepsilon$-$\delta$ 定义与夹逼准则 | 2D | `src/math/expression.ts` | 拖动 $\varepsilon$ 绿带与去心 $\delta$ 蓝带检验自定义函数极限收敛，上下界包络演示夹逼准则 |
| 11 | `ivt-bisection` | 介值定理与零点二分逼近 | 2D | `src/math/bisection.ts` | 拖拽区间端点与水平线 $y=c$，单步/自动二分收敛，含跳跃间断反例警告 |
| 12 | `derivative-secant-tangent` | 导数、割线与切线动态逼近 | 2D | `src/math/calculus.ts` | 拖动基准点与 $\Delta x \to 0$，观察割线斜率收敛至切线斜率并与导函数图像同步 |
| 13 | `mean-value-curve-analysis` | 微分中值定理家族与函数性态分析 | 2D | `src/math/meanValueAnalysis.ts` | 自动定位罗尔/拉格朗日/柯西全部中值点与精确 KaTeX 坐标，严格判别驻点/极值/拐点 |
| 14 | `riemann-ftc` | 黎曼和、定积分与微积分基本定理 | 2D | `src/math/integration.ts` | 对比左/右/中点矩形与梯形法则误差，并与积分上限函数 $F(x)$ 联动验证 FTC |
| 15 | `improper-integral-sub` | 反常积分与换元变换对照视图 | 2D | `src/math/improperIntegral.ts` | 演示 $p$-积分在 $p=1$ 临界线的敛散性，以及双画布换元前后微元面积守恒 |
| 16 | `area-solid-revolution` | 指定区域面积与 3D 旋转体 | 3D | `src/math/areaAndRevolution.ts` | X/Y 型区域、多约束不等式（渐近线保护）、极坐标/参数面积及 3D 旋转体动态剖面切片 |
| 17 | `ode-slope-phase-plane` | 常微分方程：斜率场与二阶阻尼相平面 | 2D | `src/math/odeSolver.ts` | 点击或精确坐标添加双向 RK4 特解（含爆破截断），联动二阶阻尼四态时域与相平面轨迹 |
| 18 | `space-geometry-quadrics-3d` | 空间解析几何、二次曲面与向量运算 | 3D | `src/math/spaceGeometry3d.ts` | 右手 $Z$-up 六大二次曲面 GPU 精确裁剪、三正交截痕与 2D 小窗、线面/二面/公垂线与混合积 |
| 19 | `multivariate-surface-3d` | 多元函数 3D 曲面、偏导数与梯度场 | 3D | `src/math/multivariate.ts` | GPU 裁剪 3D 曲面、解析法线、切平面、法向量与 2D 等高线梯度场正交联动 |
| 20 | `lagrange-multipliers-3d` | 多元条件极值与拉格朗日乘数法 | 3D | `src/math/lagrangeMultipliers.ts` | Marching Squares 分枝提取约束曲线，GPU 裁剪曲面/幕帘双视图验证等高线相切与梯度共线 |
| 21 | `multiple-integrals-3d` | 二重与三重积分：换序与柱球面剖切 | 3D | `src/math/multipleIntegrals.ts` | X-型 / Y-型 / 极坐标互斥联动、严丝合缝闭合侧壁柱体及三重积分柱/球面剖切 |
| 22 | `vector-field-green-2d` | 2D 矢量场、两类曲线积分与格林公式 | 2D | `src/math/vectorFieldGreen.ts` | 拖拽双 Bézier 路径对照曲线积分，通过网格抵消与原点奇点环流反例直观理解格林公式 |
| 23 | `gauss-stokes-3d` | 3D 曲面积分、高斯公式与斯托克斯公式 | 3D | `src/math/gaussStokes.ts` | `InstancedMesh` 流线粒子展现散度源汇外通量，形变曲面实时核验斯托克斯旋度通量守恒 |
| 24 | `taylor-fourier-series` | 泰勒级数与傅里叶级数逼近 | 2D | `src/math/series.ts` | 自动微分高阶泰勒展开与收敛半径对比，旋转本轮矢量链合成周期波与吉布斯过冲 |

### 四、线性代数（7 个，按同济《线性代数》章序 + SVD 压轴）

| # | 实验 ID | 实验名称 | 引擎 | 数学内核 | 核心概念与交互要点 |
| :-: | --- | --- | :-: | --- | --- |
| 25 | `linear-transform` | 2D/3D 线性变换与行列式几何意义 | 3D / 2D | `src/math/linearTransform.ts` | 2D/3D 双引擎矩阵直编，动画展示网格形变、基向量映射、面积/体积缩放与降维坍缩 |
| 26 | `nullspace-linear-system` | 齐次线性方程组与解空间结构 | 3D | `src/math/linearSystem.ts` | 3×3 约束平面交集与零空间 $\mathcal{N}(A)$，右侧同步展示 RREF、主元列与基础解系组合 |
| 27 | `least-squares-subspaces-3d` | 非齐次方程组、四大子空间与最小二乘投影 | 3D / 2D | `src/math/leastSquaresSubspaces.ts` | 严格区分定义域仿射解集与值域列空间投影，支持 3D 拖拽 $\mathbf{b}$ 手柄、列秩亏最小范数解及 2D 回归等价视图 |
| 28 | `gram-schmidt-qr-3d` | 施密特正交化与 QR 分解分步动画 | 3D | `src/math/gramSchmidtQr.ts` | Step 0～4 平滑动画保留虚线原向量，共面/零向量安全截断并核验 $Q^\top Q=I$ 与 $A=QR$ |
| 29 | `eigen-power-iteration` | 特征值、特征向量与矩阵幂迭代 | 2D | `src/math/eigen.ts` | 辨析实特征轴纯伸缩与复特征螺旋轨迹，画布点击/拖拽初向量演示幂迭代收敛 |
| 30 | `quadratic-form-axes-3d` | 二次型、正定性与正交化主轴变换 | 3D / 2D | `src/math/quadraticForm.ts` | GPU 精确裁剪 3D 热力曲面（半定柱面主轴对齐）、解析 2D 等值线一键对角化，含 3 元雅可比与半正定陷阱速查 |
| 31 | `svd-geometry` | 奇异值分解 (SVD) 三步几何过程 | 2D | `src/math/svd.ts` | 拆解 $V^\top$ 旋转 → $\Sigma$ 轴向缩放 → $U$ 映射，观察单位圆椭圆化与秩-1 低秩压缩 |

---

## 核心技术架构亮点

- **纯 TypeScript 数学内核（零 JS `eval()` / `new Function()`）**：
  - 线性代数：改进 Gram-Schmidt、防奇异最小范数最小二乘（$A^+b$）、RREF 与四大子空间正交补验证、对称雅可比（Jacobi）特征值求解、特征主轴解析二次曲线采样；
  - 微积分与几何：自适应辛普森积分、Gauss-Legendre 曲面积分、RK4 双向 ODE 求解、Marching Squares 分枝等值线提取、平面与解析几何核心库。
- **AST 安全公式引擎（`src/math/expression.ts`）**：自动归一化中文全角括号、乘除号、上标与 $\pi/\theta/\sqrt{}$，支持隐式乘法、自动识别参数滑块、截断幂级数自动微分（高阶泰勒展开）。
- **全站统一 Portal 标量/函数数学小键盘**：`MathKeypad`、`CoordKeypad`、`NumericMathInput` 与 `SliderControl`（点击全选、零失焦、实时求值预览、`°`/`π` 自动换算、离散/百分比自适应简版键盘、编辑自动暂停动画）。
- **2D 几何作图与测量工具栏（`geometry2d.ts` + `GeometryToolbar.tsx`）**：三级智能磁吸、自由点/约束动点、垂线/切线/法线、实时长度/斜率/夹角/点线距/面积测量。
- **同济版右手 $Z$-up 3D 底座（`src/engines/scene3d/`）**：
  - `mathZUp.ts` 统一 `mathToThree(x, y, z) = (y, z, x)` 与 `createMathZClipPlanes(zMin, zMax)`；
  - `Scene3D.tsx` 开启 `renderer.localClippingEnabled = true`，配合解析法线消除曲面截口锯齿与极点阴影；
  - `labelSprite.ts` 统一高 DPI `SRGBColorSpace` 精灵标签；`InstancedMesh` 流线粒子；`disposeObject3D` 严格回收 GPU 显存，连续切换全部 13 个 3D 场景零上下文丢失。

---

## 技术栈与目录结构

- **核心栈**：React 19 + TypeScript 5.8 + Vite 6 + Tailwind CSS v4 + Three.js + KaTeX + Lucide React + Vitest 3

```text
src/
├── App.tsx                       # 全局布局、Hash 路由、场景收藏与 PNG 导出
├── components/                   # LabLayout、Sidebar、MathFormula、MathKeypad、CoordKeypad、NumericMathInput、SliderControl、GeometryToolbar
├── context/                      # ThemeContext、SceneBridgeContext
├── engines/
│   ├── canvas2d/                 # DPR 画布、坐标映射、齐线字体与几何绘制工具
│   └── scene3d/                  # Scene3D (localClippingEnabled)、mathZUp、labelSprite、dispose
├── math/                         # 纯 TS 数学内核与 Vitest 单元测试
├── labs/                         # 31 个按需懒加载交互实验
├── registry/labs.ts              # 统一元数据注册表（按教科书学习顺序排列）
└── utils/                        # exportPng、sceneStorage、mathInputOps、formatResidual
scripts/
├── generate-icon.mjs             # 本地生成多尺寸 Windows .ico 图标
├── launch.mjs                    # 零依赖本地离线静态启动器
├── start-app.bat                 # Windows 一键启动脚本
└── create-shortcut.ps1           # 创建桌面快捷方式脚本（UTF-8 BOM）
```

---

## 本地安装、开发、测试、构建与离线启动

Windows PowerShell 推荐使用 `npm.cmd` / `npx.cmd`：

```powershell
# 1. 安装依赖
npm.cmd install

# 2. 启动本地开发服务器
npm.cmd run dev

# 3. TypeScript 全量类型检查
npx.cmd tsc --noEmit

# 4. 运行全部 Vitest 单元测试
npm.cmd test

# 5. 构建生产包（输出至 dist/）
npm.cmd run build

# 6. 启动零依赖本地离线版（默认 http://127.0.0.1:4179）
npm.cmd run start:local

# 7. （可选）生成 Windows 桌面快捷方式“数学可视化实验室.lnk”
npm.cmd run shortcut
```
