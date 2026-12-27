import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

export type LabCategory = '初高中基础' | '平面几何' | '大学微积分' | '线性代数';
export type LabEngine = '2d' | '3d';

export const LAB_CATEGORIES: readonly LabCategory[] = [
  '初高中基础',
  '平面几何',
  '大学微积分',
  '线性代数',
];

export interface LabMetadata {
  id: string;
  title: string;
  category: LabCategory;
  tags: readonly string[];
  summary: string;
  engine: LabEngine;
  phase: number;
}

export interface LabDefinition extends LabMetadata {
  component: LazyExoticComponent<ComponentType>;
}

export const LAB_METADATA: readonly LabMetadata[] = [
  {
    id: 'trig-unit-circle',
    title: '三角函数与单位圆联动',
    category: '初高中基础',
    tags: ['三角函数', '单位圆', '波形演化', '相位'],
    summary: '联动展示单位圆上的正弦、余弦、正切线段与右侧波动曲线同步描点，自由调节振幅、频率与初相。',
    engine: '2d',
    phase: 1,
  },
  {
    id: 'conic-eccentricity',
    title: '圆锥曲线解析几何工坊',
    category: '初高中基础',
    tags: ['圆锥曲线', '离心率', '焦点', '准线', '极点极线', '蒙日圆'],
    summary: '涵盖离心率统一演化、焦点三角形、弦长与点差法/第三定义、抛物线焦半径、光学反射与极点极线（交错弦法）、蒙日圆及自由解析作图七大工坊模式。',
    engine: '2d',
    phase: 1,
  },
  {
    id: 'solid-cross-section-3d',
    title: '立体几何 3D 截面实验',
    category: '初高中基础',
    tags: ['立体几何', 'Three.js', '截面', '圆锥截线'],
    summary: '在三维空间中自由旋转与平移切割平面，观察正方体、圆柱与圆锥的真实截面形状与面积变化。',
    engine: '3d',
    phase: 1,
  },
  {
    id: 'derivative-secant-tangent',
    title: '导数、割线与切线动态逼近',
    category: '大学微积分',
    tags: ['导数', '极限', '割线', '切线', '导函数'],
    summary: '拖动基准点与增量 Δx → 0，直观观察割线斜率收敛至切线斜率，并与下方导函数图像实时同步。',
    engine: '2d',
    phase: 1,
  },
  {
    id: 'ivt-bisection',
    title: '介值定理与零点二分逼近',
    category: '大学微积分',
    tags: ['介值定理', '二分法', '零点存在', '间断反例'],
    summary: '交互拖动区间端点与水平目标线，逐步演示二分法收缩过程，并通过跳跃间断反例验证连续性前提。',
    engine: '2d',
    phase: 2,
  },
  {
    id: 'riemann-ftc',
    title: '黎曼和、定积分与微积分基本定理',
    category: '大学微积分',
    tags: ['黎曼和', '定积分', '微积分基本定理', '原函数'],
    summary: '对比左/右/中点矩形与梯形法则对定积分的逼近误差，并与下方积分上限函数同步验证微积分基本定理。',
    engine: '2d',
    phase: 2,
  },
  {
    id: 'improper-integral-sub',
    title: '反常积分与换元变换对照视图',
    category: '大学微积分',
    tags: ['反常积分', 'p积分', '换元积分', '雅可比'],
    summary: '动态验证 p-积分在无穷限与原点奇性处的收敛临界性，并双视图对照换元前后条带面积守恒。',
    engine: '2d',
    phase: 2,
  },
  {
    id: 'taylor-fourier-series',
    title: '泰勒级数与傅里叶级数逼近',
    category: '大学微积分',
    tags: ['泰勒级数', '傅里叶级数', '收敛半径', '吉布斯现象'],
    summary: '调节阶数观察泰勒多项式在收敛半径内的贴合边界，以及旋转本轮链合成周期波形与吉布斯过冲。',
    engine: '2d',
    phase: 2,
  },
  {
    id: 'multivariate-surface-3d',
    title: '多元函数 3D 曲面、偏导数与梯度场',
    category: '大学微积分',
    tags: ['多元函数', '偏导数', '梯度场', '切平面', '等高线'],
    summary: '在三维曲面与底部等高线投影间联动探索方向切片、切平面、法向量与始终正交于等高线的梯度方向。',
    engine: '3d',
    phase: 2,
  },
  {
    id: 'linear-transform',
    title: '2D/3D 线性变换与行列式几何意义',
    category: '线性代数',
    tags: ['线性变换', '行列式', '基向量', '面积缩放', '3D变换'],
    summary: '支持 2D/3D 双引擎切换与矩阵元素直编，动画展示网格形变、基向量映射、定向反转与空间降维。',
    engine: '3d',
    phase: 3,
  },
  {
    id: 'nullspace-linear-system',
    title: '齐次线性方程组与解空间结构',
    category: '线性代数',
    tags: ['线性方程组', '零空间', 'RREF', '基础解系', '秩零度'],
    summary: '同步呈现 3×3 齐次方程组约束平面交集与实时行最简形化简，自由调节系数在解空间内合成解向量。',
    engine: '3d',
    phase: 3,
  },
  {
    id: 'eigen-power-iteration',
    title: '特征值、特征向量与矩阵幂迭代',
    category: '线性代数',
    tags: ['特征值', '特征向量', '幂迭代', '复特征螺旋'],
    summary: '直观分辨实特征轴上的纯伸缩不变性、复特征值旋转螺线轨迹，并单步演示幂迭代向主特征向量收敛。',
    engine: '2d',
    phase: 3,
  },
  {
    id: 'svd-geometry',
    title: '奇异值分解 (SVD) 三步几何过程',
    category: '线性代数',
    tags: ['奇异值分解', 'SVD', '椭圆映射', '低秩近似'],
    summary: '分三步拆解 Vᵀ 旋转、Σ 轴向缩放与 U 正交映射的几何过程，观察单位圆变为椭圆及秩-1 压缩退化。',
    engine: '2d',
    phase: 3,
  },
  {
    id: 'epsilon-delta-squeeze',
    title: '极限的 ε-δ 定义与夹逼准则',
    category: '大学微积分',
    tags: ['极限', 'ε-δ', '夹逼准则', '自定义函数'],
    summary: '拖动 ε 绿带与去心 δ 蓝带检验任意自定义函数的极限收敛性，并通过上下界包络演示夹逼准则。',
    engine: '2d',
    phase: 4,
  },
  {
    id: 'multi-plot-board',
    title: '通用多函数、参数与极坐标画板',
    category: '初高中基础',
    tags: ['多函数', '参数方程', '极坐标', '数学键盘'],
    summary: '同屏最多叠加 4 条显式/参数/极坐标自定义表达式，共享自动参数滑块并自动标注零点、极值点与交点。',
    engine: '2d',
    phase: 4,
  },
  {
    id: 'area-solid-revolution',
    title: '指定区域面积与 3D 旋转体',
    category: '大学微积分',
    tags: ['面积积分', '不等式区域', '极坐标', '3D旋转体', 'Three.js'],
    summary: '五大模式覆盖 X/Y 型区域、自适应栅格多约束不等式、极坐标/参数面积及自定义函数 3D 旋转体与微元切片。',
    engine: '3d',
    phase: 4,
  },
  {
    id: 'complex-euler-plane',
    title: '复平面几何与欧拉公式',
    category: '初高中基础',
    tags: ['复数', '欧拉公式', '单位根', '3D螺旋'],
    summary: '拖拽复数演示加减乘除与 n 次单位根正多边形，并联动展示欧拉公式 2D 单位圆与 3D 正交投影螺旋线。',
    engine: '2d',
    phase: 4,
  },
  {
    id: 'triangle-centers-euler-line',
    title: '三角形四心、欧拉线与解三角形',
    category: '平面几何',
    tags: ['四心', '欧拉线', '九点圆', '正余弦定理'],
    summary: '拖拽顶点叠加外心、重心、垂心、内心与九点圆，实时验证欧拉线 GH=2GO 及正余弦定理。',
    engine: '2d',
    phase: 5,
  },
  {
    id: 'circle-theorems-lab',
    title: '圆的性质、定理群与四点共圆',
    category: '平面几何',
    tags: ['圆周角', '弦切角', '圆幂定理', '托勒密'],
    summary: '涵盖圆周角圆心角、弦切角切线长、相交弦/割线/切割线圆幂守恒及自动防自交的托勒密定理验证。',
    engine: '2d',
    phase: 5,
  },
  {
    id: 'moving-point-locus-extrema',
    title: '经典动点、最值、轨迹与极化恒等式',
    category: '平面几何',
    tags: ['将军饮马', '阿波罗尼斯圆', '瓜豆原理', '极化恒等式'],
    summary: '交互式轨迹留痕演示将军饮马对称最值、阿氏圆与 k=1 退化中垂线、瓜豆旋转位似及极化恒等式。',
    engine: '2d',
    phase: 5,
  },
  {
    id: 'geometric-transforms-models',
    title: '几何变换、全等相似与经典辅助线模型',
    category: '平面几何',
    tags: ['几何变换', '手拉手', '半角模型', '一线三垂直'],
    summary: '连续动画演绎平移/旋转/轴对称/位似，以及手拉手、半角旋转拼接与 K 字型相似经典模型。',
    engine: '2d',
    phase: 5,
  },
  {
    id: 'mean-value-curve-analysis',
    title: '微分中值定理家族与函数性态分析',
    category: '大学微积分',
    tags: ['中值定理', '罗尔定理', '拉格朗日', '柯西中值', '拐点'],
    summary: '自动定位区间内全部中值切点与柯西共线切点，高亮尖点/间断反例，并双画布联动单调性与凹凸性。',
    engine: '2d',
    phase: 6,
  },
  {
    id: 'ode-slope-phase-plane',
    title: '常微分方程：斜率场与二阶阻尼相平面',
    category: '大学微积分',
    tags: ['常微分方程', '斜率场', 'RK4', '阻尼振动', '相平面'],
    summary: '支持点击与精确坐标输入添加双向 RK4 特解（含爆破截断），并联动展示二阶阻尼四态时域与相平面轨迹。',
    engine: '2d',
    phase: 6,
  },
  {
    id: 'vector-field-green-2d',
    title: '2D 矢量场、两类曲线积分与格林公式',
    category: '大学微积分',
    tags: ['矢量场', '曲线积分', '路径无关', '格林公式', '奇点环流'],
    summary: '拖拽两条 Bézier 路径实时对照两类曲线积分，并通过网格内部抵消与原点奇点场直观理解格林公式。',
    engine: '2d',
    phase: 6,
  },
  {
    id: 'space-geometry-quadrics-3d',
    title: '空间解析几何、二次曲面与向量运算',
    category: '大学微积分',
    tags: ['二次曲面', '截痕法', '线面角', '二面角', '异面直线', '混合积'],
    summary: '采用右手 Z 轴朝上坐标系，联动展示六大二次曲面三正交截痕与 2D 小窗、线面/二面/公垂线及点叉混合积。',
    engine: '3d',
    phase: 6,
  },
  {
    id: 'multiple-integrals-3d',
    title: '二重与三重积分：换序与柱球面剖切',
    category: '大学微积分',
    tags: ['二重积分', '三重积分', '极坐标', '柱坐标', '球坐标'],
    summary: '左侧 2D 区域换序与极坐标扇形微元同步联动右侧 3D 切片，并演示冰激凌蛋筒等组合体的四类重积分剖切。',
    engine: '3d',
    phase: 6,
  },
  {
    id: 'lagrange-multipliers-3d',
    title: '多元条件极值与拉格朗日乘数法',
    category: '大学微积分',
    tags: ['条件极值', '拉格朗日乘数法', '等高线', '约束优化', '梯度共线'],
    summary: '基于 Marching Squares 分枝提取自定义约束交线，双视图联动演示等高线相切与梯度共线条件。',
    engine: '3d',
    phase: 6,
  },
  {
    id: 'gauss-stokes-3d',
    title: '3D 曲面积分、高斯公式与斯托克斯公式',
    category: '大学微积分',
    tags: ['曲面积分', '高斯公式', '散度', '斯托克斯公式', '旋度'],
    summary: '用 InstancedMesh 流线粒子直观呈现散度源汇外通量，并通过连续形变曲面验证斯托克斯旋度通量守恒。',
    engine: '3d',
    phase: 6,
  },
  {
    id: 'least-squares-subspaces-3d',
    title: '非齐次方程组、四大子空间与最小二乘投影',
    category: '线性代数',
    tags: ['最小二乘', '四大子空间', '正规方程', '仿射解集', '线性回归'],
    summary: '严格区分定义域仿射解集与值域列空间正交投影，支持 3D 自由拖拽 b 尖端与 2D 散点线性回归等价联动。',
    engine: '3d',
    phase: 7,
  },
  {
    id: 'gram-schmidt-qr-3d',
    title: '施密特正交化与 QR 分解分步动画',
    category: '线性代数',
    tags: ['施密特', '正交化', 'QR分解', '标准正交基', 'Gram-Schmidt'],
    summary: '保留原向量淡虚影逐步演绎正交投影、减法与单位球面归一化，并实时核验 QᵀQ = I 与 A = QR。',
    engine: '3d',
    phase: 7,
  },
  {
    id: 'quadratic-form-axes-3d',
    title: '二次型、正定性与正交化主轴变换',
    category: '线性代数',
    tags: ['二次型', '正定性', '惯性指数', '主轴变换', '雅可比特征值'],
    summary: '联动 3D 热力曲面与 2D 等值线一键正交对角化，并提供 3 元雅可比特征值速查与半正定主子式陷阱警示。',
    engine: '3d',
    phase: 7,
  },
];

export const LABS: readonly LabDefinition[] = [
  {
    ...LAB_METADATA[0],
    component: lazy(() => import('../labs/TrigUnitCircleLab')),
  },
  {
    ...LAB_METADATA[1],
    component: lazy(() => import('../labs/ConicEccentricityLab')),
  },
  {
    ...LAB_METADATA[2],
    component: lazy(() => import('../labs/SolidCrossSectionLab')),
  },
  {
    ...LAB_METADATA[3],
    component: lazy(() => import('../labs/DerivativeLab')),
  },
  {
    ...LAB_METADATA[4],
    component: lazy(() => import('../labs/IvtBisectionLab')),
  },
  {
    ...LAB_METADATA[5],
    component: lazy(() => import('../labs/RiemannFtcLab')),
  },
  {
    ...LAB_METADATA[6],
    component: lazy(() => import('../labs/ImproperIntegralLab')),
  },
  {
    ...LAB_METADATA[7],
    component: lazy(() => import('../labs/TaylorFourierLab')),
  },
  {
    ...LAB_METADATA[8],
    component: lazy(() => import('../labs/MultivariateSurfaceLab')),
  },
  {
    ...LAB_METADATA[9],
    component: lazy(() => import('../labs/LinearTransformLab')),
  },
  {
    ...LAB_METADATA[10],
    component: lazy(() => import('../labs/NullspaceSystemLab')),
  },
  {
    ...LAB_METADATA[11],
    component: lazy(() => import('../labs/EigenPowerLab')),
  },
  {
    ...LAB_METADATA[12],
    component: lazy(() => import('../labs/SvdGeometryLab')),
  },
  {
    ...LAB_METADATA[13],
    component: lazy(() => import('../labs/EpsilonDeltaSqueezeLab')),
  },
  {
    ...LAB_METADATA[14],
    component: lazy(() => import('../labs/MultiPlotBoardLab')),
  },
  {
    ...LAB_METADATA[15],
    component: lazy(() => import('../labs/AreaSolidRevolutionLab')),
  },
  {
    ...LAB_METADATA[16],
    component: lazy(() => import('../labs/ComplexEulerLab')),
  },
  {
    ...LAB_METADATA[17],
    component: lazy(() => import('../labs/TriangleCentersLab')),
  },
  {
    ...LAB_METADATA[18],
    component: lazy(() => import('../labs/CircleTheoremsLab')),
  },
  {
    ...LAB_METADATA[19],
    component: lazy(() => import('../labs/MovingPointLocusLab')),
  },
  {
    ...LAB_METADATA[20],
    component: lazy(() => import('../labs/GeometricTransformsLab')),
  },
  {
    ...LAB_METADATA[21],
    component: lazy(() => import('../labs/MeanValueAnalysisLab')),
  },
  {
    ...LAB_METADATA[22],
    component: lazy(() => import('../labs/OdeSlopePhaseLab')),
  },
  {
    ...LAB_METADATA[23],
    component: lazy(() => import('../labs/VectorFieldGreenLab')),
  },
  {
    ...LAB_METADATA[24],
    component: lazy(() => import('../labs/SpaceGeometryQuadricsLab')),
  },
  {
    ...LAB_METADATA[25],
    component: lazy(() => import('../labs/MultipleIntegralsLab')),
  },
  {
    ...LAB_METADATA[26],
    component: lazy(() => import('../labs/LagrangeMultipliersLab')),
  },
  {
    ...LAB_METADATA[27],
    component: lazy(() => import('../labs/GaussStokesLab')),
  },
  {
    ...LAB_METADATA[28],
    component: lazy(() => import('../labs/LeastSquaresSubspacesLab')),
  },
  {
    ...LAB_METADATA[29],
    component: lazy(() => import('../labs/GramSchmidtQrLab')),
  },
  {
    ...LAB_METADATA[30],
    component: lazy(() => import('../labs/QuadraticFormAxesLab')),
  },
];

export function filterLabs<T extends LabMetadata>(
  labs: readonly T[],
  query: string,
  category: LabCategory | '全部',
): T[] {
  const normalizedQuery = query.trim().toLowerCase();
  return labs.filter((lab) => {
    if (category !== '全部' && lab.category !== category) return false;
    if (!normalizedQuery) return true;
    const haystack = [lab.title, lab.category, lab.summary, ...lab.tags]
      .join(' ')
      .toLowerCase();
    return haystack.includes(normalizedQuery);
  });
}

export function groupLabsByCategory<T extends LabMetadata>(
  labs: readonly T[],
): Array<{ category: LabCategory; items: T[] }> {
  const groups: Array<{ category: LabCategory; items: T[] }> = [];
  for (const category of LAB_CATEGORIES) {
    const items = labs.filter((lab) => lab.category === category);
    if (items.length > 0) {
      groups.push({ category, items });
    }
  }
  return groups;
}

export function findLabById<T extends LabMetadata>(
  labs: readonly T[],
  id: string | null | undefined,
): T | undefined {
  if (!id) return undefined;
  return labs.find((lab) => lab.id === id);
}

export function validateLabRegistry(labs: readonly LabMetadata[]): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];
  const seen = new Set<string>();

  for (const lab of labs) {
    if (!lab.id.trim()) {
      errors.push('存在空的实验 ID');
    } else if (seen.has(lab.id)) {
      errors.push(`重复的实验 ID: ${lab.id}`);
    } else {
      seen.add(lab.id);
    }

    if (!lab.title.trim()) errors.push(`实验 ${lab.id} 缺少中文标题`);
    if (!LAB_CATEGORIES.includes(lab.category)) {
      errors.push(`实验 ${lab.id} 使用了未知学段: ${lab.category}`);
    }
    if (lab.tags.length === 0) errors.push(`实验 ${lab.id} 缺少知识点标签`);
    if (!lab.summary.trim()) errors.push(`实验 ${lab.id} 缺少简介`);
    if (lab.phase < 1) errors.push(`实验 ${lab.id} phase 编号非法`);
  }

  return { valid: errors.length === 0, errors };
}
