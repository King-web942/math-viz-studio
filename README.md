# MathViz Studio — 全学段数学交互可视化平台

**MathViz Studio** 是一个完全本地离线运行的数学交互可视化工作台，覆盖**初高中基础**、**大学微积分**与**线性代数**三大模块，共内置 **13 个交互式 2D / 3D 实验**。每个实验均由纯数值/符号数学内核驱动，结合实时画布渲染、动态 KaTeX 公式与直觉解析，帮助学习者从几何与代数双重视角理解核心数学概念。

---

## 核心特性

- **13 个完整交互实验**：涵盖初高中解析/立体几何、一元与多元微积分、线性代数四大核心主线，零占位页面。
- **双引擎高帧率渲染**：
  - `Canvas2D` 高清 DPR 自适应二维画布，支持平移缩放、动态坐标追踪与交互拖拽。
  - `Scene3D`（Three.js）交互式三维场景，支持 OrbitControls 轨道观察与严格的 GPU 资源释放（`disposeObject3D` / `disposeSceneResources`）。
- **纯离线本地依赖**：所有 KaTeX 数学字体与样式、Three.js、Lucide 图标均通过 npm 本地打包，不依赖任何外部 CDN。
- **全站响应与效率体验**：
  - 支持浅色 / 深色主题无缝切换与 `localStorage` 持久化。
  - 顶部全局「重置实验」按钮一键恢复任意实验的初始参数与视角。
  - 键盘快捷键：`/` 聚焦实验搜索、`Esc` 清空/关闭搜索与移动端抽屉、`Alt + ↑ / ↓` 快速切换上下实验（自动避开输入框与中文输入法组合态）。
  - Hash 路由同步（`#/lab/<id>`），支持直接分享定位与浏览器前进/后退。

---

## 实验目录（共 13 个）

### 一、初高中基础（3 个）

| 实验 ID | 实验名称 | 渲染引擎 | 数学内核 | 核心交互与可视化要点 |
| --- | --- | --- | --- | --- |
| `trig-unit-circle` | 三角函数与单位圆联动 | 2D | `src/math/trig.ts` | 单位圆上正弦/余弦/正切线段与右侧波动曲线同步描点，自由调节振幅、频率与初相 |
| `conic-eccentricity` | 圆锥曲线统一定义与离心率演化 | 2D | `src/math/conics.ts` | 单一离心率滑块连续演化圆、椭圆、抛物线与双曲线，实时验证 $\|PF\|/\|PH\| = e$ |
| `solid-cross-section-3d` | 立体几何 3D 截面实验 | 3D | `src/math/crossSection3d.ts` | 自由旋转与平移切割平面，观察正方体、圆柱与圆锥的真实截面形状与面积/周长变化 |

### 二、大学微积分（6 个）

| 实验 ID | 实验名称 | 渲染引擎 | 数学内核 | 核心交互与可视化要点 |
| --- | --- | --- | --- | --- |
| `derivative-secant-tangent` | 导数、割线与切线动态逼近 | 2D | `src/math/calculus.ts` | 拖动基准点与 $\Delta x \to 0$，观察割线斜率收敛至切线斜率，并与下方导函数图像联动 |
| `ivt-bisection` | 介值定理与零点二分逼近 | 2D | `src/math/bisection.ts` | 画布直接拖拽区间端点与水平线 $y=c$，单步/自动二分收敛，含跳跃间断反例警告 |
| `riemann-ftc` | 黎曼和、定积分与微积分基本定理 | 2D | `src/math/integration.ts` | 对比左/右/中点矩形与梯形法则误差，并与下方积分上限函数 $F(x)$ 同步验证 FTC |
| `improper-integral-sub` | 反常积分与换元变换对照视图 | 2D | `src/math/improperIntegral.ts` | 演示 $p$-积分在无穷限与奇点处的 $p=1$ 收敛临界线，以及换元前后左右双画布条带面积守恒 |
| `taylor-fourier-series` | 泰勒级数与傅里叶级数逼近 | 2D | `src/math/series.ts` | 对比泰勒多项式在收敛半径内的贴合边界，以及本轮旋转矢量链合成周期波与吉布斯过冲 |
| `multivariate-surface-3d` | 多元函数 3D 曲面、偏导数与梯度场 | 3D | `src/math/multivariate.ts` | 3D 曲面、切平面、法向量、底部等高线与 2D 等高线触控板联动，直观呈现 $\nabla f$ 正交于等高线 |

### 三、线性代数（4 个）

| 实验 ID | 实验名称 | 渲染引擎 | 数学内核 | 核心交互与可视化要点 |
| --- | --- | --- | --- | --- |
| `linear-transform` | 2D/3D 线性变换与行列式几何意义 | 3D (2D/3D 切换) | `src/math/linearTransform.ts` | 支持 2D/3D 切换与矩阵直编，动画插值展示网格形变、面积/体积缩放 $|\det(A)|$、定向反转与降维 |
| `nullspace-linear-system` | 齐次线性方程组与解空间结构 | 3D | `src/math/linearSystem.ts` | 3D 渲染约束平面交集与零空间 $\mathcal{N}(A)$，右侧同步展示 RREF、主元列与自由系数线性组合 |
| `eigen-power-iteration` | 特征值、特征向量与矩阵幂迭代 | 2D | `src/math/eigen.ts` | 演示实特征轴伸缩不变性与复特征螺旋轨迹，画布拖拽任意初向量 $v_0$ 观察幂迭代收敛 |
| `svd-geometry` | 奇异值分解 (SVD) 三步几何过程 | 2D | `src/math/svd.ts` | 分三步拆解 $V^\top$ 旋转 → $\Sigma$ 缩放 → $U$ 映射的椭圆变换过程，支持 $\sigma_2 \to 0$ 低秩近似 |

---

## 技术栈与架构说明

### 核心依赖

- **前端框架**：React 19 + TypeScript 5.8 + Vite 6
- **样式系统**：Tailwind CSS v4（CSS 变量驱动浅色/深色主题）
- **二维渲染**：自研 `Canvas2D`（`src/engines/canvas2d/`）
- **三维渲染**：Three.js + OrbitControls + 自研 `Scene3D`（`src/engines/scene3d/`）
- **公式排版**：KaTeX（本地 CSS 与字体打包）
- **图标库**：Lucide React
- **测试框架**：Vitest 3

### 目录结构

```text
src/
├── App.tsx                       # 全局布局、Hash 路由、全局重置与快捷键调度
├── index.css                     # 主题变量、滑块样式与 KaTeX 溢出保护
├── components/
│   ├── ErrorBoundary.tsx         # 实验模块异常隔离与恢复
│   ├── LabLayout.tsx             # 响应式主画布 + 380px 检查器布局
│   ├── MathFormula.tsx           # KaTeX 块级与行内公式安全渲染组件
│   ├── Sidebar.tsx               # 分类筛选、搜索框与实验目录导航
│   └── SliderControl.tsx         # 统一滑块控制组件
├── context/
│   └── ThemeContext.tsx          # 浅色/深色主题上下文
├── engines/
│   ├── canvas2d/
│   │   ├── Canvas2D.tsx          # 2D DPR 画布、平移缩放与指针捕获封装
│   │   ├── coordinate.ts         # 世界坐标 <-> 屏幕坐标映射工具
│   │   └── draw.ts               # 网格、坐标轴、函数采样、向量与标签绘制
│   └── scene3d/
│       ├── Scene3D.tsx           # Three.js 场景生命周期、灯光、相机与轨道控制
│       └── dispose.ts            # Geometry / Material / Texture 递归释放工具
├── math/                         # 与 UI 解耦的纯 TypeScript 数学内核及 Vitest 测试
├── labs/                         # 13 个交互实验组件（按路由懒加载）
└── registry/
    ├── labs.ts                   # 统一实验元数据注册表与检索/校验工具
    └── __tests__/labs.test.ts    # 注册表完整性、分类计数与关键词检索测试
```

---

## 本地开发、测试与构建命令

在项目根目录运行以下命令（Windows PowerShell 推荐使用 `npm.cmd` / `npx.cmd`）：

```powershell
# 1. 安装依赖
npm.cmd install

# 2. 启动本地开发服务器 (默认 http://localhost:5173)
npm.cmd run dev

# 3. TypeScript 全量类型检查
npx.cmd tsc --noEmit

# 4. 运行 Vitest 单元测试
npm.cmd test

# 5. 构建生产版本 (输出至 dist/)
npm.cmd run build

# 6. 本地预览生产构建
npm.cmd run preview
```

---

## 新增自定义实验指南

遵循「数学内核与 UI 分离」原则，只需 4 步即可接入新实验：

1. **编写纯数学内核（`src/math/<yourModule>.ts`）**
   - 实现无 DOM / 无 React 依赖的纯计算函数、边界保护（如除零、`NaN`、奇点限制）及测试文件 `src/math/__tests__/<yourModule>.test.ts`。
2. **编写实验组件（`src/labs/<YourLab>.tsx`）**
   - 使用 `export default function <YourLab>()` 导出（以便注册表 `lazy(() => import(...))` 按需分包加载）。
   - 复用 `LabLayout` 组织 `canvas`、`controls`、`formulas`、`intuition` 四大区域。
   - 2D 实验接入 `Canvas2D`，3D 实验接入 `Scene3D` 并在切换参数更新模型时调用 `disposeObject3D` 释放旧节点。
   - 使用 `MathFormula` 渲染动态 LaTeX 公式（确保可通过 `throwOnError: true` 校验）。
3. **注册到实验目录（`src/registry/labs.ts`）**
   - 在 `LAB_METADATA` 末尾追加元数据条目（唯一 `id`、中文 `title`、`category`、`tags`、`summary`、`engine`、`phase`）。
   - 在 `LABS` 数组对应位置挂载 `lazy(() => import('../labs/<YourLab>'))`。
4. **更新测试并验证**
   - 在 `src/registry/__tests__/labs.test.ts` 中补充新实验 ID、分类数量及关键词检索断言。
   - 运行 `npx.cmd tsc --noEmit`、`npm.cmd test` 与 `npm.cmd run build` 确保零错误通过。
