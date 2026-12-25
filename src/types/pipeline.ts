export type FilterStage =
  | 'optics'      // ① 采集与光学
  | 'spatial'     // ② 分辨率与量化
  | 'sensor'      // ③ 感光与模拟媒介
  | 'compression' // ④ 编码与压缩劣化
  | 'temporal'    // ⑤ 时间轴与帧率
  | 'display';    // ⑥ 终端显示设备

export type FilterEra = 'early_90s' | 'late_90s' | 'mid_2000s' | 'late_2000s';

export type SamplingMode = 'nearest' | 'linear';

export type ParamValue = number | boolean | string;

export type ParamGroup = 'basic' | 'advanced' | 'dynamic';

export interface FilterNodeConfig {
  id: string;                 // 节点实例唯一 ID，用于拖拽排序
  shaderId: string;           // 对应 ShaderRegistry 中的键名
  label: string;              // UI 展示名
  stage: FilterStage;         // 分类标签（仅作归类标识，不限制用户拖拽顺序）
  enabled: boolean;           // 独立开关
  sampling: SamplingMode;     // 输入纹理采样方式（像素模式必须为 nearest）
  /** Optional per-node wet/dry effect opacity (0..1, default 1.0) */
  opacity?: number;
  params: Record<string, ParamValue>;
}

export type PresetCategory = 'display' | 'camera' | 'degradation' | 'print' | 'special' | 'custom';

export interface PresetConfig {
  presetId: string;
  name: string;
  category: PresetCategory;
  /** Historical era bucket for timeline filtering */
  era?: FilterEra;
  /** Exact or representative year string shown on badge (e.g. "1995", "2003") */
  yearLabel?: string;
  description: string;
  version: number;
  nodes: FilterNodeConfig[];
}

export interface PresetLibraryFile {
  schemaVersion: number;
  presets: PresetConfig[];
}

export interface ParamOption {
  value: string | number;
  label: string;
  /** Optional explicit integer uniform value for custom shader plugins */
  intValue?: number;
}

export interface ParamSpec {
  key: string;
  label: string;
  type: 'float' | 'int' | 'bool' | 'enum' | 'color';
  defaultValue: ParamValue;
  /** UI grouping: basic (default open), advanced (collapsed), dynamic (time-dependent, collapsed) */
  group?: ParamGroup;
  /** Marks the master enable switch displayed directly in the group header row */
  isGroupToggle?: boolean;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  options?: ParamOption[];
  description?: string;
  /** Optional condition to show this parameter only when another param matches */
  visibleWhen?: {
    key: string;
    equals?: ParamValue;
    notEquals?: ParamValue;
  };
}

export interface ShaderDefinition {
  shaderId: string;
  label: string;
  stage: FilterStage;
  era?: FilterEra;
  yearLabel?: string;
  author?: string;
  isCustom?: boolean;
  description: string;
  defaultSampling: SamplingMode;
  forceNearest?: boolean;
  /** Whether this shader animates over uTime when active (or given current params) */
  isAnimated?: (params: Record<string, ParamValue>) => boolean;
  /** Compute output FBO resolution for this pass */
  resolveOutputSize?: (
    inputW: number,
    inputH: number,
    sourceW: number,
    sourceH: number,
    params: Record<string, ParamValue>,
    maxDim: number
  ) => { width: number; height: number };
  fragmentSource: string;
  params: ParamSpec[];
}

/** Serializable JSON schema for third-party / user-imported deterministic GLSL ES 3.00 filter plugins */
export interface CustomShaderPlugin {
  schemaVersion: 1;
  shaderId: string;
  label: string;
  stage: FilterStage;
  description: string;
  defaultSampling: SamplingMode;
  forceNearest?: boolean;
  era?: FilterEra;
  yearLabel?: string;
  author?: string;
  animated?: boolean;
  outputScale?: number;
  fragmentSource: string;
  params: ParamSpec[];
}

/** Optional runtime hook for deterministic CPU post-processing passes (e.g. custom dithering/codecs) */
export interface CpuPostPassPlugin {
  id: string;
  label: string;
  process: (
    imageData: ImageData,
    params: Record<string, ParamValue>
  ) => ImageData | Promise<ImageData>;
}

export const STAGE_LABELS: Record<FilterStage, string> = {
  optics: '① 采集与光学',
  spatial: '② 分辨率与量化',
  sensor: '③ 感光与模拟媒介',
  compression: '④ 编码与压缩劣化',
  temporal: '⑤ 时间轴与帧率',
  display: '⑥ 终端显示设备',
};

export const CATEGORY_LABELS: Record<PresetCategory, string> = {
  display: '显示设备',
  camera: '拍摄设备',
  degradation: '画质劣化',
  print: '印刷纸媒',
  special: '特殊效果',
  custom: '自定义',
};

export const ERA_ORDER: FilterEra[] = ['early_90s', 'late_90s', 'mid_2000s', 'late_2000s'];

export const ERA_LABELS: Record<FilterEra, string> = {
  early_90s: '1980–1996 模拟早期',
  late_90s: '1997–2002 掌机 / DV',
  mid_2000s: '2003–2006 CCD / 手机',
  late_2000s: '2007–2010 早期网视',
};

export const ERA_SHORT_LABELS: Record<FilterEra, string> = {
  early_90s: '80–96',
  late_90s: '97–02',
  mid_2000s: '03–06',
  late_2000s: '07–10',
};
