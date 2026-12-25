import type {
  CpuPostPassPlugin,
  CustomShaderPlugin,
  FilterEra,
  FilterStage,
  ParamSpec,
  ParamValue,
  SamplingMode,
  ShaderDefinition,
} from '../types/pipeline';

import fullscreenVert from '../shaders/common/fullscreen.vert?raw';
import blitFrag from '../shaders/common/blit.frag?raw';
import mixBlendFrag from '../shaders/common/mix_blend.frag?raw';
import downsampleFrag from '../shaders/spatial/downsample.frag?raw';
import sensorNoiseFrag from '../shaders/sensor/sensor_noise.frag?raw';
import ntscCompositeFrag from '../shaders/signal/ntsc_composite.frag?raw';
import jpegMpegFrag from '../shaders/signal/jpeg_mpeg_artifact.frag?raw';
import quantizeDitherFrag from '../shaders/pixel/quantize_dither.frag?raw';
import opticsTokakoFrag from '../shaders/optics/optics_tokako.frag?raw';
import opticsAnimeGlowFrag from '../shaders/optics/optics_anime_glow.frag?raw';
import opticsFilmHalationFrag from '../shaders/optics/optics_film_halation.frag?raw';
import overlayTimestampFrag from '../shaders/optics/overlay_timestamp.frag?raw';
import displayCrtLottesFrag from '../shaders/display/display_crt_lottes.frag?raw';
import displayCrtNewpixieFrag from '../shaders/display/display_crt_newpixie.frag?raw';
import displayLcdRgbFrag from '../shaders/display/display_lcd_rgb.frag?raw';
import displayLcd3xFrag from '../shaders/display/display_lcd3x.frag?raw';
import displayGbaLcdFrag from '../shaders/display/display_gba_lcd.frag?raw';
import displayGbcLcdFrag from '../shaders/display/display_gbc_lcd.frag?raw';
import displayTftHandheldFrag from '../shaders/display/display_tft_handheld.frag?raw';
import displayDmgGbFrag from '../shaders/display/display_dmg_gb.frag?raw';
import displayGbCameraFrag from '../shaders/display/display_gb_camera.frag?raw';
import gradeColorMatrixFrag from '../shaders/color/grade_color_matrix.frag?raw';
import glitchRgbSplitFrag from '../shaders/signal/glitch_rgb_split.frag?raw';
import signalVhsTapeFrag from '../shaders/signal/signal_vhs_tape.frag?raw';
import signalPalTvFrag from '../shaders/signal/signal_pal_tv.frag?raw';
import cameraCctvFrag from '../shaders/camera/camera_cctv.frag?raw';
import printOffsetFrag from '../shaders/print/print_offset.frag?raw';
import printRisographFrag from '../shaders/print/print_risograph.frag?raw';
import temporalVideoFrag from '../shaders/temporal/temporal_video.frag?raw';
import { V106_SHADER_DEFINITIONS } from './v106Shaders';
import { V108_SHADER_DEFINITIONS } from './v108Shaders';

function clampDim(val: number, maxDim: number): number {
  return Math.max(16, Math.min(maxDim, Math.round(val)));
}

function resolveDisplayExpansion(
  inputW: number,
  inputH: number,
  sourceW: number,
  sourceH: number,
  desiredScale: number,
  maxDim: number,
  forceExactMultiple?: number
): { width: number; height: number } {
  const scale = Math.max(1, Math.round(desiredScale));
  let targetW = inputW * scale;
  let targetH = inputH * scale;

  if (!forceExactMultiple) {
    const minW = Math.max(targetW, sourceW);
    const minH = Math.max(targetH, sourceH);
    const ratio = inputW / Math.max(1, inputH);
    if (minW / Math.max(1, minH) > ratio) {
      targetH = minH;
      targetW = Math.round(minH * ratio);
    } else {
      targetW = minW;
      targetH = Math.round(minW / Math.max(0.01, ratio));
    }
  }

  if (targetW > maxDim || targetH > maxDim) {
    const k = Math.min(maxDim / targetW, maxDim / targetH);
    targetW = Math.floor(targetW * k);
    targetH = Math.floor(targetH * k);
  }

  if (forceExactMultiple && forceExactMultiple > 1) {
    targetW = Math.max(forceExactMultiple, Math.floor(targetW / forceExactMultiple) * forceExactMultiple);
    targetH = Math.max(forceExactMultiple, Math.floor(targetH / forceExactMultiple) * forceExactMultiple);
  }

  return {
    width: clampDim(targetW, maxDim),
    height: clampDim(targetH, maxDim),
  };
}

export const SHADER_DEFINITIONS: ShaderDefinition[] = [
  // ① 采集与光学
  {
    shaderId: 'optics_tokako',
    label: '透過光（赛璐珞光学）',
    stage: 'optics',
    era: 'early_90s',
    yearLabel: '1995',
    description: '90 年代赛璐珞动画背光透射：亮部阈值提取、方向性横向/交叉光束卷积与轮廓溢光',
    defaultSampling: 'linear',
    fragmentSource: opticsTokakoFrag,
    params: [
      { key: 'threshold', label: '亮部触发阈值', type: 'float', group: 'basic', defaultValue: 0.62, min: 0.3, max: 0.95, step: 0.02 },
      { key: 'knee', label: '阈值柔过渡', type: 'float', group: 'advanced', defaultValue: 0.18, min: 0.04, max: 0.45, step: 0.02 },
      { key: 'beamIntensity', label: '光束透射强度', type: 'float', group: 'basic', defaultValue: 0.95, min: 0.0, max: 2.0, step: 0.05 },
      { key: 'beamLength', label: '光束延伸半径', type: 'float', group: 'basic', defaultValue: 20.0, min: 4.0, max: 48.0, step: 1.0, unit: 'px' },
      { key: 'beamAngle', label: '光束方向角', type: 'float', group: 'advanced', defaultValue: 0.0, min: -90, max: 90, step: 5, unit: '°' },
      { key: 'crossRays', label: '十字交叉射线', type: 'float', group: 'advanced', defaultValue: 0.28, min: 0.0, max: 1.0, step: 0.05 },
      { key: 'edgeGlow', label: '轮廓线透光溢散', type: 'float', group: 'advanced', defaultValue: 0.45, min: 0.0, max: 1.2, step: 0.05 },
      { key: 'beamTint', label: '光束色温染色', type: 'color', group: 'advanced', defaultValue: '#ffffff' },
    ],
  },
  {
    shaderId: 'optics_anime_glow',
    label: '动画蓝色光晕',
    stage: 'optics',
    era: 'mid_2000s',
    yearLabel: '2004',
    description: '2000 年代早期数码动画氛围：蓝青通道偏置光学扩散、清冷空气感与轻量胶片颗粒',
    defaultSampling: 'linear',
    isAnimated: (params) => Boolean(params.animated),
    fragmentSource: opticsAnimeGlowFrag,
    params: [
      { key: 'glowStrength', label: '光晕强度', type: 'float', group: 'basic', defaultValue: 0.72, min: 0.0, max: 1.5, step: 0.04 },
      { key: 'blueBias', label: '蓝青通道偏置', type: 'float', group: 'basic', defaultValue: 0.75, min: 0.0, max: 1.0, step: 0.05 },
      { key: 'threshold', label: '扩散亮部阈值', type: 'float', group: 'advanced', defaultValue: 0.48, min: 0.2, max: 0.9, step: 0.02 },
      { key: 'radius', label: '光学扩散半径', type: 'float', group: 'basic', defaultValue: 10.0, min: 2.0, max: 24.0, step: 0.5, unit: 'px' },
      { key: 'atmosphere', label: '清冷空气感混合', type: 'float', group: 'advanced', defaultValue: 0.22, min: 0.0, max: 0.6, step: 0.02 },
      { key: 'filmGrain', label: '轻量胶片颗粒', type: 'float', group: 'advanced', defaultValue: 0.12, min: 0.0, max: 0.35, step: 0.01 },
      { key: 'animated', label: '动态胶片颗粒', type: 'bool', group: 'dynamic', isGroupToggle: true, defaultValue: false },
    ],
  },
  {
    shaderId: 'optics_film_halation',
    label: '胶片红晕冲扫（Halation）',
    stage: 'optics',
    era: 'late_90s',
    yearLabel: '2002',
    description: '35mm 电影卷/傻瓜机冲扫：强高光边缘红色底层反光晕散、中性阴影微抬与银盐颗粒（零强制泛黄）',
    defaultSampling: 'linear',
    isAnimated: (params) => Boolean(params.animated),
    fragmentSource: opticsFilmHalationFrag,
    params: [
      { key: 'halationStrength', label: '红晕光晕强度', type: 'float', group: 'basic', defaultValue: 0.78, min: 0.0, max: 1.5, step: 0.04 },
      { key: 'halationThreshold', label: '高光触发阈值', type: 'float', group: 'basic', defaultValue: 0.62, min: 0.45, max: 0.95, step: 0.02 },
      { key: 'halationRadius', label: '底层散射半径', type: 'float', group: 'basic', defaultValue: 9.0, min: 2.0, max: 20.0, step: 0.5, unit: 'px' },
      { key: 'shadowToe', label: '冲扫暗部底灰', type: 'float', group: 'advanced', defaultValue: 0.14, min: 0.0, max: 0.35, step: 0.02 },
      { key: 'filmContrast', label: '光化学反差曲线', type: 'float', group: 'advanced', defaultValue: 1.08, min: 0.85, max: 1.35, step: 0.02 },
      { key: 'silverGrain', label: '银盐颗粒感', type: 'float', group: 'basic', defaultValue: 0.18, min: 0.0, max: 0.45, step: 0.02 },
      { key: 'animated', label: '动态电影胶片颗粒', type: 'bool', group: 'dynamic', isGroupToggle: true, defaultValue: false },
    ],
  },
  {
    shaderId: 'overlay_timestamp',
    label: '复古时间戳 / 录像机 OSD',
    stage: 'display',
    era: 'late_90s',
    yearLabel: '1998',
    description: '纯确定性硬件点阵字库：90s 橙红数码管日期印（支持自动读取照片 EXIF 拍摄日期）、MiniDV 时码、VHS PLAY ▶、CCTV 叠加与拍立得白边',
    defaultSampling: 'nearest',
    isAnimated: (params) => Boolean(params.showTime) || params.style === 'minidv_osd' || params.style === 'cctv_hud',
    fragmentSource: overlayTimestampFrag,
    params: [
      {
        key: 'style',
        label: '设备叠加样式',
        type: 'enum',
        group: 'basic',
        defaultValue: 'ccd_date',
        options: [
          { value: 'ccd_date', label: '90s 胶片/CCD 橙红日期印', intValue: 0 },
          { value: 'minidv_osd', label: 'MiniDV 白字时码 OSD', intValue: 1 },
          { value: 'vhs_osd', label: 'VHS 录像机 PLAY ▶ 叠加', intValue: 2 },
          { value: 'cctv_hud', label: 'CCTV 监控 CAM 01 REC', intValue: 3 },
          { value: 'polaroid_frame', label: '拍立得白边底款 + 日期', intValue: 4 },
        ],
      },
      { key: 'year', label: '年份', type: 'int', group: 'basic', defaultValue: 1998, min: 1980, max: 2026, step: 1 },
      { key: 'month', label: '月份', type: 'int', group: 'basic', defaultValue: 8, min: 1, max: 12, step: 1 },
      { key: 'day', label: '日期', type: 'int', group: 'basic', defaultValue: 15, min: 1, max: 31, step: 1 },
      { key: 'showTime', label: '显示时分（HH:MM）', type: 'bool', group: 'basic', defaultValue: false },
      {
        key: 'hour',
        label: '小时',
        type: 'int',
        group: 'advanced',
        defaultValue: 19,
        min: 0,
        max: 23,
        step: 1,
        visibleWhen: { key: 'showTime', equals: true },
      },
      {
        key: 'minute',
        label: '分钟',
        type: 'int',
        group: 'advanced',
        defaultValue: 42,
        min: 0,
        max: 59,
        step: 1,
        visibleWhen: { key: 'showTime', equals: true },
      },
      {
        key: 'position',
        label: '印字角落位置',
        type: 'enum',
        group: 'advanced',
        defaultValue: 'bottom_right',
        options: [
          { value: 'bottom_right', label: '右下角（经典）', intValue: 0 },
          { value: 'bottom_left', label: '左下角', intValue: 1 },
          { value: 'top_right', label: '右上角', intValue: 2 },
          { value: 'top_left', label: '左上角', intValue: 3 },
        ],
        visibleWhen: { key: 'style', notEquals: 'polaroid_frame' },
      },
      { key: 'scale', label: '字号缩放', type: 'float', group: 'basic', defaultValue: 1.0, min: 0.6, max: 2.0, step: 0.05 },
      { key: 'glow', label: '红光溢散 / 描边阴影', type: 'float', group: 'advanced', defaultValue: 0.72, min: 0.0, max: 1.0, step: 0.04 },
      { key: 'opacity', label: '叠加不透明度', type: 'float', group: 'advanced', defaultValue: 0.92, min: 0.2, max: 1.0, step: 0.04 },
    ],
  },
  {
    shaderId: 'grade_color_matrix',
    label: '独立调色 / 色卡矩阵',
    stage: 'optics',
    era: 'late_90s',
    yearLabel: '1998',
    description: '从旧版 CRT 解耦出的独立调色节点（默认全零中性，可选内置色卡，无强制泛黄）',
    defaultSampling: 'linear',
    fragmentSource: gradeColorMatrixFrag,
    params: [
      {
        key: 'colorCard',
        label: '快捷色卡（可选）',
        type: 'enum',
        group: 'basic',
        defaultValue: 'none',
        options: [
          { value: 'none', label: '无（纯中性自定义）' },
          { value: 'neon_cyan', label: '霓虹青' },
          { value: 'crimson_dusk', label: '绯红黄昏' },
          { value: 'cyber_purple', label: '赛博紫' },
          { value: 'retro_amber', label: '复古琥珀' },
          { value: 'bw_cinema', label: '黑白电影' },
        ],
      },
      { key: 'exposure', label: '曝光', type: 'float', group: 'basic', defaultValue: 0.0, min: -1.5, max: 1.5, step: 0.05 },
      { key: 'contrast', label: '对比度', type: 'float', group: 'basic', defaultValue: 1.0, min: 0.5, max: 2.0, step: 0.05 },
      { key: 'saturation', label: '饱和度', type: 'float', group: 'basic', defaultValue: 1.0, min: 0.0, max: 2.0, step: 0.05 },
      { key: 'temperature', label: '色温（冷↔暖）', type: 'float', group: 'basic', defaultValue: 0.0, min: -1.0, max: 1.0, step: 0.05 },
      { key: 'tint', label: '色调（绿↔洋红）', type: 'float', group: 'advanced', defaultValue: 0.0, min: -1.0, max: 1.0, step: 0.05 },
      { key: 'hue', label: '色相旋转', type: 'float', group: 'advanced', defaultValue: 0.0, min: -180, max: 180, step: 1, unit: '°' },
      { key: 'colorTint', label: '高光染色', type: 'color', group: 'advanced', defaultValue: '#ffffff' },
      { key: 'tintStrength', label: '染色强度', type: 'float', group: 'advanced', defaultValue: 0.0, min: 0, max: 1.0, step: 0.05 },
      { key: 'shadowTint', label: '暗部染色', type: 'color', group: 'advanced', defaultValue: '#000000' },
      { key: 'shadowStrength', label: '暗部染色强度', type: 'float', group: 'advanced', defaultValue: 0.0, min: 0, max: 1.0, step: 0.05 },
      { key: 'vignette', label: '暗角', type: 'float', group: 'advanced', defaultValue: 0.0, min: 0, max: 1.0, step: 0.05 },
    ],
  },

  // ② 分辨率与量化
  {
    shaderId: 'downsample',
    label: '分辨率降采',
    stage: 'spatial',
    era: 'early_90s',
    yearLabel: '1995',
    description: '真实空间降采样（支持最近邻硬像素 / 双线性 / Sharp Bilinear，不裁切构图）',
    defaultSampling: 'nearest',
    resolveOutputSize: (inputW, inputH, _sourceW, _sourceH, params, maxDim) => {
      const reqW = Math.max(16, Number(params.targetWidth ?? 320));
      const reqH = Math.max(16, Number(params.targetHeight ?? 240));
      const lockAspect = Boolean(params.lockAspect ?? true);
      if (!lockAspect) {
        return { width: clampDim(reqW, maxDim), height: clampDim(reqH, maxDim) };
      }
      const srcAspect = inputW / Math.max(1, inputH);
      const boxAspect = reqW / Math.max(1, reqH);
      let outW: number;
      let outH: number;
      if (srcAspect >= boxAspect) {
        outW = reqW;
        outH = Math.max(16, Math.round(reqW / srcAspect));
      } else {
        outH = reqH;
        outW = Math.max(16, Math.round(reqH * srcAspect));
      }
      return { width: clampDim(outW, maxDim), height: clampDim(outH, maxDim) };
    },
    fragmentSource: downsampleFrag,
    params: [
      { key: 'targetWidth', label: '目标宽度', type: 'int', group: 'basic', defaultValue: 320, min: 32, max: 1920, step: 8, unit: 'px' },
      { key: 'targetHeight', label: '目标高度', type: 'int', group: 'basic', defaultValue: 240, min: 32, max: 1440, step: 8, unit: 'px' },
      { key: 'lockAspect', label: '保持原图比例（不裁切）', type: 'bool', group: 'advanced', defaultValue: true },
      {
        key: 'filterMode',
        label: '采样滤波模式',
        type: 'enum',
        group: 'basic',
        defaultValue: 'nearest',
        options: [
          { value: 'nearest', label: 'Nearest（硬像素）' },
          { value: 'linear', label: 'Linear（双线性）' },
          { value: 'sharp_bilinear', label: 'Sharp Bilinear（锐利双线性）' },
        ],
      },
    ],
  },
  {
    shaderId: 'quantize_dither',
    label: '限色与仿色抖动',
    stage: 'spatial',
    era: 'late_90s',
    yearLabel: '1998',
    description: 'RGB 位深量化、Web 216 / 16 色 VGA / 1-bit 单色；支持 Bayer 4×4/8×8、PS1 硬件 4×4 抖动表，以及 Floyd-Steinberg / Atkinson（导出真 CPU 误差扩散）',
    defaultSampling: 'nearest',
    forceNearest: true,
    fragmentSource: quantizeDitherFrag,
    params: [
      {
        key: 'colorMode',
        label: '调色板模型',
        type: 'enum',
        group: 'basic',
        defaultValue: 'bitdepth',
        options: [
          { value: 'bitdepth', label: 'RGB 每通道位深', intValue: 0 },
          { value: 'web216', label: 'Web 216 索引色（GIF 经典）', intValue: 1 },
          { value: 'vga16', label: '16 色 EGA/VGA', intValue: 2 },
          { value: 'mono1bit', label: '1-bit 纯黑白（Mac / 传真机）', intValue: 3 },
        ],
      },
      {
        key: 'bitDepth',
        label: '每通道位深',
        type: 'int',
        group: 'basic',
        defaultValue: 5,
        min: 1,
        max: 8,
        step: 1,
        unit: 'bit',
        visibleWhen: { key: 'colorMode', equals: 'bitdepth' },
      },
      {
        key: 'ditherMode',
        label: '抖动算法',
        type: 'enum',
        group: 'basic',
        defaultValue: 'bayer4x4',
        options: [
          { value: 'none', label: '无（纯色阶断层）', intValue: 0 },
          { value: 'bayer4x4', label: 'Bayer 4×4 有序抖动', intValue: 1 },
          { value: 'bayer8x8', label: 'Bayer 8×8 有序抖动', intValue: 2 },
          { value: 'ps1_4x4', label: 'PS1 GPU 硬件有符号 4×4 抖动', intValue: 3 },
          { value: 'floyd_steinberg', label: 'Floyd-Steinberg（导出真 CPU 误差扩散）', intValue: 2 },
          { value: 'atkinson', label: 'Atkinson 6/8 抖动（导出真 CPU 误差扩散）', intValue: 4 },
        ],
      },
      { key: 'ditherStrength', label: '抖动强度', type: 'float', group: 'advanced', defaultValue: 0.85, min: 0, max: 1.5, step: 0.05 },
    ],
  },

  // ③ 感光与模拟媒介
  {
    shaderId: 'sensor_noise',
    label: 'CCD / CMOS 感光噪点',
    stage: 'sensor',
    era: 'mid_2000s',
    yearLabel: '2003',
    description: '独立亮度/彩色噪点、老数码相机色彩矩阵、高光硬裁切与 ISP 锐化白边',
    defaultSampling: 'linear',
    isAnimated: (params) => Boolean(params.animatedNoise),
    fragmentSource: sensorNoiseFrag,
    params: [
      {
        key: 'colorProfile',
        label: '感光器件色彩矩阵',
        type: 'enum',
        group: 'basic',
        defaultValue: 'ccd_2003',
        options: [
          { value: 'neutral', label: '无（纯中性原色）', intValue: 0 },
          { value: 'ccd_2003', label: '2003 消费级 CCD（清冷通透）', intValue: 1 },
          { value: 'cmos_2006', label: '2006 翻盖手机 CMOS（暗部偏青）', intValue: 2 },
          { value: 'minidv_3ccd', label: 'MiniDV 3CCD（广电 Rec.601）', intValue: 3 },
          { value: 'webcam_1999', label: '1999 USB 1.1 摄像头 CMOS（暗部偏紫高光死白）', intValue: 4 },
        ],
      },
      { key: 'lumaNoise', label: '亮度噪点', type: 'float', group: 'basic', defaultValue: 0.14, min: 0, max: 0.6, step: 0.01 },
      { key: 'chromaNoise', label: '彩色噪点', type: 'float', group: 'basic', defaultValue: 0.18, min: 0, max: 0.8, step: 0.01 },
      { key: 'highlightClip', label: '高光硬裁切阈值', type: 'float', group: 'advanced', defaultValue: 0.88, min: 0.55, max: 1.0, step: 0.01 },
      { key: 'edgeSharpen', label: '早期数码锐化白边', type: 'float', group: 'advanced', defaultValue: 0.35, min: 0, max: 1.5, step: 0.05 },
      { key: 'grainSize', label: '噪点颗粒尺度', type: 'float', group: 'advanced', defaultValue: 1.0, min: 1.0, max: 3.0, step: 0.5, unit: 'px' },
      { key: 'animatedNoise', label: '动态噪点（模拟取景器）', type: 'bool', group: 'dynamic', isGroupToggle: true, defaultValue: false },
    ],
  },
  {
    shaderId: 'ntsc_composite',
    label: 'NTSC 复合模拟信号',
    stage: 'sensor',
    era: 'early_90s',
    yearLabel: '1995',
    description: 'RGB↔YIQ 色彩空间、亮度/色度独立水平带宽滤波、右向彩边渗透、副载波彩虹串扰与点爬行',
    defaultSampling: 'linear',
    isAnimated: (params) => Boolean(params.animated),
    fragmentSource: ntscCompositeFrag,
    params: [
      { key: 'lumaBandwidth', label: '亮度 Y 水平带宽', type: 'float', group: 'advanced', defaultValue: 0.65, min: 0.25, max: 1.0, step: 0.05 },
      { key: 'chromaBandwidth', label: '色度 I/Q 带宽', type: 'float', group: 'advanced', defaultValue: 0.24, min: 0.08, max: 0.8, step: 0.02 },
      { key: 'colorBleed', label: '彩边渗透拖尾', type: 'float', group: 'basic', defaultValue: 0.78, min: 0.0, max: 1.5, step: 0.05 },
      { key: 'edgeInterference', label: '边缘彩虹串扰', type: 'float', group: 'basic', defaultValue: 0.65, min: 0.0, max: 1.5, step: 0.05 },
      { key: 'dotCrawl', label: '副载波点爬行', type: 'float', group: 'basic', defaultValue: 0.45, min: 0.0, max: 1.0, step: 0.05 },
      { key: 'chromaPhase', label: 'NTSC 色相相位漂移', type: 'float', group: 'advanced', defaultValue: 0.0, min: -1.0, max: 1.0, step: 0.05 },
      { key: 'signalNoise', label: '复合信号雪花条纹', type: 'float', group: 'advanced', defaultValue: 0.12, min: 0.0, max: 0.4, step: 0.02 },
      { key: 'animated', label: '动态副载波相位', type: 'bool', group: 'dynamic', isGroupToggle: true, defaultValue: false },
    ],
  },
  {
    shaderId: 'signal_vhs_tape',
    label: 'VHS 磁带录像机信号',
    stage: 'sensor',
    era: 'early_90s',
    yearLabel: '1994',
    description: '超窄色度带宽横向涂抹、VCR 锐化过冲振铃、行同步微抖、底部磁头切换噪点带与磁粉掉帧雪花',
    defaultSampling: 'linear',
    isAnimated: (params) => Boolean(params.animated),
    fragmentSource: signalVhsTapeFrag,
    params: [
      { key: 'chromaSmear', label: 'VHS 色度横向拖尾', type: 'float', group: 'basic', defaultValue: 0.92, min: 0.0, max: 1.5, step: 0.05 },
      { key: 'trackingJitter', label: '走带行同步抖动', type: 'float', group: 'basic', defaultValue: 0.55, min: 0.0, max: 1.5, step: 0.05 },
      { key: 'headSwitch', label: '底部磁头切换噪点带', type: 'float', group: 'basic', defaultValue: 0.65, min: 0.0, max: 1.0, step: 0.05 },
      { key: 'dropouts', label: '磁粉掉帧横纹', type: 'float', group: 'advanced', defaultValue: 0.35, min: 0.0, max: 1.0, step: 0.05 },
      { key: 'sharpRing', label: 'VCR 轮廓锐化白边', type: 'float', group: 'advanced', defaultValue: 0.52, min: 0.0, max: 1.2, step: 0.05 },
      { key: 'tapeWear', label: '磁带磨损底噪', type: 'float', group: 'basic', defaultValue: 0.34, min: 0.0, max: 1.0, step: 0.04 },
      { key: 'animated', label: '动态磁带播放抖动', type: 'bool', group: 'dynamic', isGroupToggle: true, defaultValue: false },
    ],
  },
  {
    shaderId: 'signal_pal_tv',
    label: 'PAL 欧版电视信号',
    stage: 'sensor',
    era: 'early_90s',
    yearLabel: '1995',
    description: '50Hz PAL Rec.601 YUV 逐行倒相色度延迟线均值混合、Hanover Bars 细条纹与 4.43MHz 串色',
    defaultSampling: 'linear',
    isAnimated: (params) => Boolean(params.animated),
    fragmentSource: signalPalTvFrag,
    params: [
      { key: 'chromaLimit', label: 'PAL 色度带宽压缩', type: 'float', group: 'basic', defaultValue: 0.72, min: 0.0, max: 1.5, step: 0.05 },
      { key: 'delayBlend', label: '延迟线逐行均值', type: 'float', group: 'advanced', defaultValue: 0.78, min: 0.0, max: 1.0, step: 0.05 },
      { key: 'hanoverBars', label: 'Hanover Bars 交替纹', type: 'float', group: 'basic', defaultValue: 0.42, min: 0.0, max: 1.0, step: 0.04 },
      { key: 'phaseError', label: '副载波 V 相位误差', type: 'float', group: 'advanced', defaultValue: 0.16, min: -0.6, max: 0.6, step: 0.02 },
      { key: 'crossColor', label: '亮色串扰微闪', type: 'float', group: 'basic', defaultValue: 0.36, min: 0.0, max: 1.0, step: 0.04 },
      { key: 'signalNoise', label: 'RF 射频雪花', type: 'float', group: 'advanced', defaultValue: 0.10, min: 0.0, max: 0.35, step: 0.02 },
      { key: 'animated', label: '50Hz 动态交替相位', type: 'bool', group: 'dynamic', isGroupToggle: true, defaultValue: false },
    ],
  },
  {
    shaderId: 'camera_cctv',
    label: 'CCTV 监控 / 红外夜视',
    stage: 'sensor',
    era: 'late_90s',
    yearLabel: '2001',
    description: '低信噪比隔行黑白/红外绿夜视 CCD、强边缘过冲锐化、轻微广角桶形畸变与电源交流干扰滚动带',
    defaultSampling: 'linear',
    isAnimated: (params) => Boolean(params.animated),
    fragmentSource: cameraCctvFrag,
    params: [
      {
        key: 'cctvMode',
        label: '监控成像模式',
        type: 'enum',
        group: 'basic',
        defaultValue: 'bw_ccd',
        options: [
          { value: 'bw_ccd', label: '黑白模拟监控 CCD', intValue: 0 },
          { value: 'ir_green', label: '红外绿荧光夜视', intValue: 1 },
          { value: 'low_color', label: '褪色低饱和彩色监控', intValue: 2 },
        ],
      },
      { key: 'lensDistort', label: '广角镜头桶形畸变', type: 'float', group: 'basic', defaultValue: 0.38, min: 0.0, max: 1.0, step: 0.04 },
      { key: 'noiseGain', label: '高增益暗部雪花', type: 'float', group: 'basic', defaultValue: 0.45, min: 0.0, max: 1.0, step: 0.04 },
      { key: 'edgeOvershoot', label: '模拟边缘过冲白边', type: 'float', group: 'advanced', defaultValue: 0.72, min: 0.0, max: 1.5, step: 0.05 },
      { key: 'scanlineInterlace', label: '隔行监控扫描线', type: 'float', group: 'advanced', defaultValue: 0.55, min: 0.0, max: 1.0, step: 0.05 },
      { key: 'humBar', label: 'AC 交流滚动干扰带', type: 'float', group: 'basic', defaultValue: 0.32, min: 0.0, max: 1.0, step: 0.04 },
      { key: 'animated', label: '实时监控雪花与滚带', type: 'bool', group: 'dynamic', isGroupToggle: true, defaultValue: false },
    ],
  },
  {
    shaderId: 'print_offset',
    label: '杂志胶印印刷引擎（无大波点）',
    stage: 'sensor',
    era: 'late_90s',
    yearLabel: '1997',
    description: '物理 CMYK 油墨色域压缩、网点扩大、四色套印微偏、纸纤维毛细吸墨与平板扫图微肌理（支持铜版/扫图/粗纸/凹版）',
    defaultSampling: 'linear',
    fragmentSource: printOffsetFrag,
    params: [
      {
        key: 'paperStock',
        label: '印刷工艺 / 纸种',
        type: 'enum',
        group: 'basic',
        defaultValue: 'coated_gloss',
        options: [
          { value: 'coated_gloss', label: '铜版画报胶印（1997）', intValue: 0 },
          { value: 'flatbed_scan', label: '杂志平板扫图（2001）', intValue: 1 },
          { value: 'uncoated_pulp', label: '粗纸周刊 / 道林纸（1996）', intValue: 2 },
          { value: 'photogravure', label: '凹版写真画册（1995）', intValue: 3 },
        ],
      },
      {
        key: 'paperTone',
        label: '纸张基材底色',
        type: 'enum',
        group: 'basic',
        defaultValue: 'neutral_white',
        options: [
          { value: 'neutral_white', label: '中性铜版白（无泛黄）', intValue: 0 },
          { value: 'cool_newsprint', label: '冷灰新闻纸 / 再生浆', intValue: 1 },
          { value: 'warm_daolin', label: '微暖米白道林纸', intValue: 2 },
        ],
      },
      { key: 'inkGamut', label: 'CMYK 油墨色域压制', type: 'float', group: 'basic', defaultValue: 0.85, min: 0.0, max: 1.0, step: 0.04 },
      { key: 'dotGain', label: '中间调油墨厚重（Dot Gain）', type: 'float', group: 'basic', defaultValue: 0.38, min: 0.0, max: 1.0, step: 0.04 },
      { key: 'plateShift', label: 'CMYK 四色套印微偏', type: 'float', group: 'basic', defaultValue: 0.65, min: 0.0, max: 2.5, step: 0.05, unit: 'px' },
      { key: 'blackFloor', label: '暗部炭黑上限（TAC）', type: 'float', group: 'advanced', defaultValue: 0.14, min: 0.0, max: 0.30, step: 0.01 },
      { key: 'paperFiber', label: '纸面纤维与调频微粒', type: 'float', group: 'basic', defaultValue: 0.32, min: 0.0, max: 1.0, step: 0.04 },
      { key: 'inkBleed', label: '纤维毛细吸墨微渗', type: 'float', group: 'advanced', defaultValue: 0.15, min: 0.0, max: 1.0, step: 0.04 },
      { key: 'scanSharpen', label: '扫图锐度 / 去网微肌理', type: 'float', group: 'advanced', defaultValue: 0.20, min: 0.0, max: 1.2, step: 0.05 },
    ],
  },
  {
    shaderId: 'print_risograph',
    label: 'Riso 孔版专色印刷',
    stage: 'sensor',
    era: 'late_90s',
    yearLabel: '1998',
    description: '日本 RISO 独立志大豆专色油墨叠印：2–3 色实体油墨正片叠底、滚筒套印错位与疏松多孔油墨颗粒',
    defaultSampling: 'linear',
    fragmentSource: printRisographFrag,
    params: [
      {
        key: 'inkSet',
        label: '专色油墨组合',
        type: 'enum',
        group: 'basic',
        defaultValue: 'black_pink_blue',
        options: [
          { value: 'black_pink_blue', label: '炭黑 + 荧光粉 + 普鲁士蓝', intValue: 0 },
          { value: 'black_red_teal', label: '炭黑 + 朱红 + 鸭青', intValue: 1 },
          { value: 'blue_yellow_red', label: '联邦蓝 + 向日葵黄 + 亮红', intValue: 2 },
          { value: 'indigo_coral', label: '双色：靛蓝 + 珊瑚橙', intValue: 3 },
          { value: 'green_burgundy', label: '双色：猎人绿 + 酒红', intValue: 4 },
        ],
      },
      {
        key: 'paperTone',
        label: '纸基色泽',
        type: 'enum',
        group: 'advanced',
        defaultValue: 'neutral_white',
        options: [
          { value: 'neutral_white', label: '中性白纸', intValue: 0 },
          { value: 'warm_zine', label: '米白独立志纸', intValue: 1 },
          { value: 'cool_gray', label: '冷灰再生纸', intValue: 2 },
        ],
      },
      { key: 'drumShift', label: '滚筒套印错位', type: 'float', group: 'basic', defaultValue: 1.45, min: 0.0, max: 3.5, step: 0.1, unit: 'px' },
      { key: 'inkGrain', label: '大豆油墨多孔颗粒', type: 'float', group: 'basic', defaultValue: 0.56, min: 0.0, max: 1.0, step: 0.04 },
      { key: 'inkDensity', label: '油墨压力浓度', type: 'float', group: 'basic', defaultValue: 1.04, min: 0.6, max: 1.4, step: 0.04 },
      { key: 'paperTexture', label: '粗纸纤维肌理', type: 'float', group: 'advanced', defaultValue: 0.42, min: 0.0, max: 1.0, step: 0.04 },
    ],
  },

  // ④ 编码与压缩劣化
  {
    shaderId: 'jpeg_mpeg_artifact',
    label: 'JPEG / MPEG 块压缩',
    stage: 'compression',
    era: 'late_2000s',
    yearLabel: '2008',
    description: '8×8 DCT 块量化、4:2:0/4:1:1 色度子采样、边缘蚊噪与多代重存（支持导出时真 CPU 多次 JPEG 重编码）',
    defaultSampling: 'nearest',
    fragmentSource: jpegMpegFrag,
    params: [
      { key: 'quality', label: '压缩质量', type: 'int', group: 'basic', defaultValue: 28, min: 5, max: 95, step: 1 },
      {
        key: 'chromaMode',
        label: '色度子采样',
        type: 'enum',
        group: 'basic',
        defaultValue: '420',
        options: [
          { value: '444', label: '4:4:4（无色度降采）' },
          { value: '420', label: '4:2:0（经典 JPEG / MPEG）' },
          { value: '411', label: '4:1:1（MiniDV 横向色块）' },
        ],
      },
      { key: 'blockStrength', label: '8×8 块效应强度', type: 'float', group: 'advanced', defaultValue: 1.0, min: 0, max: 1.5, step: 0.05 },
      { key: 'mosquitoNoise', label: '边缘蚊噪（振铃）', type: 'float', group: 'advanced', defaultValue: 0.65, min: 0, max: 1.5, step: 0.05 },
      { key: 'passes', label: '重存代数', type: 'int', group: 'basic', defaultValue: 2, min: 1, max: 6, step: 1, unit: '代' },
      { key: 'realCpuJpegOnExport', label: '导出时启用 CPU 真多次 JPEG 重编码', type: 'bool', group: 'advanced', defaultValue: false },
    ],
  },
  {
    shaderId: 'glitch_rgb_split',
    label: '故障 RGB 错位',
    stage: 'compression',
    era: 'late_90s',
    yearLabel: '1999',
    description: '红蓝通道像素偏移、扫描线切片错位与静电干扰条纹',
    defaultSampling: 'nearest',
    isAnimated: (params) => Boolean(params.animated),
    fragmentSource: glitchRgbSplitFrag,
    params: [
      { key: 'rgbOffsetX', label: 'RGB 水平偏移', type: 'float', group: 'basic', defaultValue: 3.0, min: -16, max: 16, step: 0.5, unit: 'px' },
      { key: 'rgbOffsetY', label: 'RGB 垂直偏移', type: 'float', group: 'advanced', defaultValue: 0.0, min: -12, max: 12, step: 0.5, unit: 'px' },
      { key: 'sliceJitter', label: '切片错位强度', type: 'float', group: 'basic', defaultValue: 0.22, min: 0, max: 1.0, step: 0.02 },
      { key: 'sliceBands', label: '切片分带数', type: 'int', group: 'advanced', defaultValue: 24, min: 6, max: 64, step: 2 },
      { key: 'noiseBar', label: '静电噪波条纹', type: 'float', group: 'advanced', defaultValue: 0.18, min: 0, max: 1.0, step: 0.02 },
      { key: 'animated', label: '动态故障跳动', type: 'bool', group: 'dynamic', isGroupToggle: true, defaultValue: false },
    ],
  },

  // ⑤ 时间轴与帧率
  {
    shaderId: 'temporal_video',
    label: '时间轴：抽帧 / 隔行 / 残影',
    stage: 'temporal',
    era: 'late_90s',
    yearLabel: '2000',
    description: '读取 6 帧环形历史纹理：硬抽帧保持（绝不光流补帧）、MiniDV 480i 隔行梳齿、GBA 液晶残影（视频/GIF/动态演示生效）',
    defaultSampling: 'nearest',
    fragmentSource: temporalVideoFrag,
    params: [
      {
        key: 'mode',
        label: '时间轴处理模式',
        type: 'enum',
        group: 'basic',
        defaultValue: 'ghosting',
        options: [
          { value: 'step_frame', label: '硬抽帧保持（Step-Frame）' },
          { value: 'interlace_480i', label: '480i 隔行交错（MiniDV 梳齿）' },
          { value: 'ghosting', label: '液晶响应残影（GBA / DSTN）' },
          { value: 'interlace_ghost', label: '隔行 + 轻微余晖混合' },
        ],
      },
      { key: 'targetFps', label: '硬抽帧目标帧率', type: 'int', group: 'basic', defaultValue: 60, min: 4, max: 60, step: 1, unit: 'fps' },
      {
        key: 'ghostDecay',
        label: '残影衰减保留',
        type: 'float',
        group: 'advanced',
        defaultValue: 0.32,
        min: 0.0,
        max: 0.85,
        step: 0.02,
        visibleWhen: { key: 'mode', notEquals: 'step_frame' },
      },
      {
        key: 'interlaceStrength',
        label: '隔行奇偶场强度',
        type: 'float',
        group: 'advanced',
        defaultValue: 0.85,
        min: 0.0,
        max: 1.0,
        step: 0.05,
        visibleWhen: { key: 'mode', notEquals: 'step_frame' },
      },
      {
        key: 'fieldLines',
        label: '隔行场扫描线密度',
        type: 'int',
        group: 'advanced',
        defaultValue: 480,
        min: 160,
        max: 576,
        step: 16,
        unit: '线',
        visibleWhen: { key: 'mode', notEquals: 'ghosting' },
      },
      {
        key: 'flipFieldParity',
        label: '翻转奇偶场序（BFF）',
        type: 'bool',
        group: 'advanced',
        defaultValue: false,
        visibleWhen: { key: 'mode', notEquals: 'ghosting' },
      },
    ],
  },

  // ⑥ 终端显示设备
  {
    shaderId: 'display_crt_lottes',
    label: 'CRT Lottes 显像管',
    stage: 'display',
    era: 'early_90s',
    yearLabel: '1995',
    description: '完整移植自 crt_lottes.gdshader：扫描线、4 种荧光点阵、亮部辉光、曲率与可选动态闪烁扫描光带',
    defaultSampling: 'linear',
    isAnimated: (params) => Boolean(params.glowFlickerEnabled),
    resolveOutputSize: (inputW, inputH, sourceW, sourceH, _params, maxDim) =>
      resolveDisplayExpansion(inputW, inputH, sourceW, sourceH, 3, maxDim),
    fragmentSource: displayCrtLottesFrag,
    params: [
      { key: 'useCustomScanlines', label: '手动指定虚拟扫描线数', type: 'bool', group: 'advanced', defaultValue: false },
      {
        key: 'virtualLines',
        label: '虚拟扫描线数',
        type: 'int',
        group: 'advanced',
        defaultValue: 240,
        min: 96,
        max: 480,
        step: 8,
        unit: '线',
        visibleWhen: { key: 'useCustomScanlines', equals: true },
      },
      { key: 'hardScan', label: '扫描线锐度', type: 'float', group: 'basic', defaultValue: -8.0, min: -20.0, max: 0.0, step: 0.5 },
      { key: 'hardPix', label: '水平像素锐度', type: 'float', group: 'advanced', defaultValue: -3.0, min: -20.0, max: 0.0, step: 0.5 },
      { key: 'warpX', label: '水平曲率', type: 'float', group: 'basic', defaultValue: 0.025, min: 0.0, max: 0.125, step: 0.005 },
      { key: 'warpY', label: '垂直曲率', type: 'float', group: 'basic', defaultValue: 0.035, min: 0.0, max: 0.125, step: 0.005 },
      {
        key: 'shadowMask',
        label: '荧光掩膜类型',
        type: 'enum',
        group: 'basic',
        defaultValue: '3',
        options: [
          { value: '0', label: '0 - 关闭点阵' },
          { value: '1', label: '1 - 经典电视槽状掩膜' },
          { value: '2', label: '2 - 特丽珑垂直光栅' },
          { value: '3', label: '3 - 压缩 VGA 点阵（默认）' },
          { value: '4', label: '4 - 拉伸 VGA 点阵' },
        ],
      },
      { key: 'maskDark', label: '掩膜暗部系数', type: 'float', group: 'advanced', defaultValue: 0.55, min: 0.0, max: 2.0, step: 0.05 },
      { key: 'maskLight', label: '掩膜亮部系数', type: 'float', group: 'advanced', defaultValue: 1.45, min: 0.0, max: 2.0, step: 0.05 },
      { key: 'brightBoost', label: '荧光亮度增益', type: 'float', group: 'advanced', defaultValue: 1.15, min: 0.5, max: 2.0, step: 0.05 },
      { key: 'bloomAmount', label: '亮部辉光扩散', type: 'float', group: 'basic', defaultValue: 0.15, min: 0.0, max: 1.0, step: 0.05 },
      { key: 'glowFlickerEnabled', label: '启用动态闪烁与滚动光带', type: 'bool', group: 'dynamic', isGroupToggle: true, defaultValue: false },
      {
        key: 'flickerStrength',
        label: '荧光闪烁强度',
        type: 'float',
        group: 'dynamic',
        defaultValue: 0.28,
        min: 0.0,
        max: 1.0,
        step: 0.05,
        visibleWhen: { key: 'glowFlickerEnabled', equals: true },
      },
      {
        key: 'scanbarStrength',
        label: '滚动扫描光带强度',
        type: 'float',
        group: 'dynamic',
        defaultValue: 0.35,
        min: 0.0,
        max: 1.0,
        step: 0.05,
        visibleWhen: { key: 'glowFlickerEnabled', equals: true },
      },
      {
        key: 'scanbarSpeed',
        label: '光带滚动速度',
        type: 'float',
        group: 'dynamic',
        defaultValue: 0.32,
        min: 0.0,
        max: 2.0,
        step: 0.05,
        visibleWhen: { key: 'glowFlickerEnabled', equals: true },
      },
      {
        key: 'halationStrength',
        label: '水平光晕 Halation',
        type: 'float',
        group: 'dynamic',
        defaultValue: 0.38,
        min: 0.0,
        max: 1.0,
        step: 0.05,
        visibleWhen: { key: 'glowFlickerEnabled', equals: true },
      },
    ],
  },
  {
    shaderId: 'display_lcd_rgb',
    label: 'LCD RGB 子像素屏',
    stage: 'display',
    era: 'early_90s',
    yearLabel: '1996',
    description: '完整移植自 preview_filters.gdshader（preset 2）：RGB 子像素条纹、行间隔暗纹与 fwidth 抗摩尔纹',
    defaultSampling: 'nearest',
    forceNearest: true,
    resolveOutputSize: (inputW, inputH, sourceW, sourceH, params, maxDim) => {
      const scale = Math.max(3, Math.min(6, Math.round(Number(params.outputScale ?? 3))));
      return resolveDisplayExpansion(inputW, inputH, sourceW, sourceH, scale, maxDim, scale);
    },
    fragmentSource: displayLcdRgbFrag,
    params: [
      { key: 'outputScale', label: '单像素渲染倍率', type: 'int', group: 'advanced', defaultValue: 3, min: 3, max: 6, step: 1, unit: '×' },
      { key: 'stripeStrength', label: 'RGB 条纹深度', type: 'float', group: 'basic', defaultValue: 0.24, min: 0.0, max: 0.85, step: 0.02 },
      { key: 'rowDarkness', label: '行间隔暗纹', type: 'float', group: 'basic', defaultValue: 0.32, min: 0.0, max: 0.85, step: 0.02 },
      { key: 'antiMoire', label: 'fwidth 抗摩尔纹衰减', type: 'bool', group: 'advanced', defaultValue: true },
    ],
  },
  {
    shaderId: 'display_lcd3x',
    label: 'LCD3x 整数像素屏',
    stage: 'display',
    era: 'late_90s',
    yearLabel: '2001',
    description: '移植自 libretro lcd3x.slang（Public Domain）：严格 3× 整数子像素排布与规则暗纹，强制 NEAREST',
    defaultSampling: 'nearest',
    forceNearest: true,
    resolveOutputSize: (inputW, inputH, sourceW, sourceH, _params, maxDim) =>
      resolveDisplayExpansion(inputW, inputH, sourceW, sourceH, 3, maxDim, 3),
    fragmentSource: displayLcd3xFrag,
    params: [
      {
        key: 'gridStyle',
        label: '子像素网格模型',
        type: 'enum',
        group: 'basic',
        defaultValue: 'classic',
        options: [
          { value: 'classic', label: '经典 LCD3x（Gigaherz 正弦）' },
          { value: 'crisp', label: '硬边 3× RGB 离散像素格' },
        ],
      },
      {
        key: 'brightenScanlines',
        label: '扫描线亮度权重',
        type: 'float',
        group: 'basic',
        defaultValue: 16.0,
        min: 1.0,
        max: 32.0,
        step: 0.5,
        visibleWhen: { key: 'gridStyle', equals: 'classic' },
      },
      {
        key: 'brightenLcd',
        label: 'LCD 子像素亮度权重',
        type: 'float',
        group: 'basic',
        defaultValue: 4.0,
        min: 1.0,
        max: 12.0,
        step: 0.2,
        visibleWhen: { key: 'gridStyle', equals: 'classic' },
      },
      {
        key: 'gridDarkness',
        label: '硬边暗纹深度',
        type: 'float',
        group: 'basic',
        defaultValue: 0.28,
        min: 0.0,
        max: 0.6,
        step: 0.02,
        visibleWhen: { key: 'gridStyle', equals: 'crisp' },
      },
    ],
  },
  {
    shaderId: 'display_gba_lcd',
    label: 'GBA 实机液晶屏',
    stage: 'display',
    era: 'late_90s',
    yearLabel: '2001',
    description: '双模式可选：自研物理反射式 GBA LCD（圆角/RGB条纹/反光阴影/磨砂）或轻量 VBA 色域矩阵',
    defaultSampling: 'nearest',
    forceNearest: true,
    resolveOutputSize: (inputW, inputH, sourceW, sourceH, params, maxDim) => {
      const scale = Math.max(2, Math.min(6, Math.round(Number(params.outputScale ?? 4))));
      return resolveDisplayExpansion(inputW, inputH, sourceW, sourceH, scale, maxDim);
    },
    fragmentSource: displayGbaLcdFrag,
    params: [
      {
        key: 'mode',
        label: 'GBA 模拟模型（重复项二选一）',
        type: 'enum',
        group: 'basic',
        defaultValue: 'reflective',
        options: [
          { value: 'reflective', label: '物理反射式 GBA LCD（自研原版）' },
          { value: 'vba_matrix', label: 'VBA 经典色域矩阵（轻量版）' },
        ],
      },
      { key: 'outputScale', label: '单液晶像素渲染倍率', type: 'int', group: 'advanced', defaultValue: 4, min: 2, max: 6, step: 1, unit: '×' },
      { key: 'gamut', label: 'GBA 特殊色域混合', type: 'float', group: 'basic', defaultValue: 0.88, min: 0, max: 1.0, step: 0.02 },
      { key: 'gap', label: '像素间隙', type: 'float', group: 'advanced', defaultValue: 0.14, min: 0.02, max: 0.35, step: 0.01 },
      { key: 'cornerRadius', label: '像素圆角半径', type: 'float', group: 'advanced', defaultValue: 0.16, min: 0.0, max: 0.35, step: 0.01 },
      {
        key: 'gamma',
        label: '液晶响应 Gamma',
        type: 'float',
        group: 'advanced',
        defaultValue: 2.2,
        min: 1.2,
        max: 3.2,
        step: 0.05,
        visibleWhen: { key: 'mode', equals: 'reflective' },
      },
      {
        key: 'subpixel',
        label: 'RGB 子像素条纹强度',
        type: 'float',
        group: 'basic',
        defaultValue: 0.45,
        min: 0.0,
        max: 1.0,
        step: 0.05,
        visibleWhen: { key: 'mode', equals: 'reflective' },
      },
      {
        key: 'bleed',
        label: '像素间隙渗光',
        type: 'float',
        group: 'advanced',
        defaultValue: 0.25,
        min: 0.0,
        max: 0.8,
        step: 0.02,
        visibleWhen: { key: 'mode', equals: 'reflective' },
      },
      {
        key: 'leak',
        label: '暗态漏光',
        type: 'float',
        group: 'advanced',
        defaultValue: 0.04,
        min: 0.0,
        max: 0.2,
        step: 0.005,
        visibleWhen: { key: 'mode', equals: 'reflective' },
      },
      {
        key: 'lineDim',
        label: '奇数行微暗',
        type: 'float',
        group: 'advanced',
        defaultValue: 0.06,
        min: 0.0,
        max: 0.25,
        step: 0.01,
        visibleWhen: { key: 'mode', equals: 'reflective' },
      },
      {
        key: 'shadow',
        label: '反光层双影深度',
        type: 'float',
        group: 'advanced',
        defaultValue: 0.25,
        min: 0.0,
        max: 0.7,
        step: 0.02,
        visibleWhen: { key: 'mode', equals: 'reflective' },
      },
      {
        key: 'shadowOffsetX',
        label: '阴影水平偏移',
        type: 'float',
        group: 'advanced',
        defaultValue: 0.45,
        min: -1.5,
        max: 1.5,
        step: 0.05,
        visibleWhen: { key: 'mode', equals: 'reflective' },
      },
      {
        key: 'shadowOffsetY',
        label: '阴影垂直偏移',
        type: 'float',
        group: 'advanced',
        defaultValue: 0.55,
        min: -1.5,
        max: 1.5,
        step: 0.05,
        visibleWhen: { key: 'mode', equals: 'reflective' },
      },
      {
        key: 'ambient',
        label: '环境反射亮度',
        type: 'float',
        group: 'advanced',
        defaultValue: 1.12,
        min: 0.6,
        max: 1.6,
        step: 0.02,
        visibleWhen: { key: 'mode', equals: 'reflective' },
      },
      {
        key: 'frost',
        label: '塑料镜面磨砂反光',
        type: 'float',
        group: 'basic',
        defaultValue: 0.16,
        min: 0.0,
        max: 0.8,
        step: 0.02,
        visibleWhen: { key: 'mode', equals: 'reflective' },
      },
      {
        key: 'gridDarkness',
        label: '网格暗度（VBA 模式）',
        type: 'float',
        group: 'advanced',
        defaultValue: 0.22,
        min: 0.0,
        max: 0.55,
        step: 0.02,
        visibleWhen: { key: 'mode', equals: 'vba_matrix' },
      },
      { key: 'strength', label: '效果混合强度', type: 'float', group: 'basic', defaultValue: 1.0, min: 0.0, max: 1.0, step: 0.02 },
    ],
  },
  {
    shaderId: 'display_dmg_gb',
    label: 'GB DMG 四阶点阵屏',
    stage: 'display',
    era: 'early_90s',
    yearLabel: '1989',
    description: '移植自 preview_filters.gdshader（preset 4）：经典 Game Boy 四阶绿屏与点阵格栅',
    defaultSampling: 'nearest',
    forceNearest: true,
    resolveOutputSize: (inputW, inputH, sourceW, sourceH, params, maxDim) => {
      const scale = Math.max(2, Math.min(6, Math.round(Number(params.outputScale ?? 4))));
      return resolveDisplayExpansion(inputW, inputH, sourceW, sourceH, scale, maxDim);
    },
    fragmentSource: displayDmgGbFrag,
    params: [
      {
        key: 'palette',
        label: '机身液晶配色',
        type: 'enum',
        group: 'basic',
        defaultValue: 'dmg',
        options: [
          { value: 'dmg', label: '经典 DMG 橄榄绿' },
          { value: 'pocket', label: 'GB Pocket 灰绿' },
          { value: 'light', label: 'GB Light 蓝绿背光' },
        ],
      },
      { key: 'outputScale', label: '点阵倍率', type: 'int', group: 'advanced', defaultValue: 4, min: 2, max: 6, step: 1, unit: '×' },
      { key: 'contrast', label: '液晶对比度', type: 'float', group: 'basic', defaultValue: 1.05, min: 0.6, max: 1.8, step: 0.05 },
      { key: 'gridDarkness', label: '点阵像素间隙', type: 'float', group: 'advanced', defaultValue: 0.22, min: 0.0, max: 0.5, step: 0.02 },
      { key: 'dither', label: 'Bayer 4×4 抖动', type: 'bool', group: 'basic', defaultValue: true },
    ],
  },
  {
    shaderId: 'display_gbc_lcd',
    label: 'GBC 实机反射彩屏',
    stage: 'display',
    era: 'late_90s',
    yearLabel: '1998',
    description: '移植自 libretro gbc-color.slang（Public Domain）：Game Boy Color 无背光反射式彩屏色域矩阵与清晰像素点阵',
    defaultSampling: 'nearest',
    forceNearest: true,
    resolveOutputSize: (inputW, inputH, sourceW, sourceH, params, maxDim) => {
      const scale = Math.max(2, Math.min(6, Math.round(Number(params.outputScale ?? 4))));
      return resolveDisplayExpansion(inputW, inputH, sourceW, sourceH, scale, maxDim);
    },
    fragmentSource: displayGbcLcdFrag,
    params: [
      { key: 'outputScale', label: '像素渲染倍率', type: 'int', group: 'advanced', defaultValue: 4, min: 2, max: 6, step: 1, unit: '×' },
      { key: 'gamutMix', label: 'GBC 实机色域还原', type: 'float', group: 'basic', defaultValue: 0.92, min: 0.0, max: 1.0, step: 0.04 },
      { key: 'displayGamma', label: '反射屏伽马曲线', type: 'float', group: 'advanced', defaultValue: 2.2, min: 1.6, max: 2.8, step: 0.05 },
      { key: 'gridDarkness', label: '像素格栅暗度', type: 'float', group: 'basic', defaultValue: 0.24, min: 0.0, max: 0.6, step: 0.02 },
      { key: 'subpixelTint', label: '子像素微条纹', type: 'float', group: 'advanced', defaultValue: 0.25, min: 0.0, max: 0.5, step: 0.02 },
      { key: 'reflectiveLift', label: '偏振片环境底反光', type: 'float', group: 'advanced', defaultValue: 0.05, min: 0.0, max: 0.12, step: 0.01 },
    ],
  },
  {
    shaderId: 'display_crt_newpixie',
    label: 'NewPixie 家用老彩电',
    stage: 'display',
    era: 'early_90s',
    yearLabel: '1993',
    description: '参考 Mattias Gustavsson newpixie-crt（Public Domain/MIT）：柔和球面电视管、荧光余晖晕光与卧室 RF 彩电氛围',
    defaultSampling: 'linear',
    isAnimated: (params) => Boolean(params.animated),
    resolveOutputSize: (inputW, inputH, sourceW, sourceH, _params, maxDim) =>
      resolveDisplayExpansion(inputW, inputH, sourceW, sourceH, 3, maxDim),
    fragmentSource: displayCrtNewpixieFrag,
    params: [
      { key: 'curvature', label: '球面显像管曲率', type: 'float', group: 'basic', defaultValue: 0.42, min: 0.0, max: 1.0, step: 0.04 },
      { key: 'scanlineSoft', label: '家用柔和扫描线', type: 'float', group: 'basic', defaultValue: 0.52, min: 0.0, max: 1.0, step: 0.04 },
      { key: 'bloomHalo', label: '荧光余晖辉光', type: 'float', group: 'basic', defaultValue: 0.56, min: 0.0, max: 1.2, step: 0.04 },
      { key: 'vignette', label: '电视玻璃暗角边', type: 'float', group: 'basic', defaultValue: 0.48, min: 0.0, max: 1.0, step: 0.04 },
      { key: 'rfSoftness', label: 'RF 水平柔化与收敛偏', type: 'float', group: 'advanced', defaultValue: 0.36, min: 0.0, max: 1.0, step: 0.04 },
      { key: 'rfNoise', label: '老彩电调谐雪花', type: 'float', group: 'advanced', defaultValue: 0.12, min: 0.0, max: 0.35, step: 0.02 },
      { key: 'animated', label: '动态射频微噪与交流纹', type: 'bool', group: 'dynamic', isGroupToggle: true, defaultValue: false },
    ],
  },
  {
    shaderId: 'display_tft_handheld',
    label: 'NDS / PSP 背光点阵屏',
    stage: 'display',
    era: 'mid_2000s',
    yearLabel: '2005',
    description: '参考 MIT perfect-retroshaders 细格栅模型：2005 年代背光掌机/老笔记本细密高对比 TFT 子像素点阵',
    defaultSampling: 'nearest',
    forceNearest: true,
    resolveOutputSize: (inputW, inputH, sourceW, sourceH, params, maxDim) => {
      const scale = Math.max(2, Math.min(5, Math.round(Number(params.outputScale ?? 3))));
      return resolveDisplayExpansion(inputW, inputH, sourceW, sourceH, scale, maxDim);
    },
    fragmentSource: displayTftHandheldFrag,
    params: [
      {
        key: 'panelProfile',
        label: '背光面板型号',
        type: 'enum',
        group: 'basic',
        defaultValue: 'psp_1000',
        options: [
          { value: 'nds_lite', label: 'NDS Lite 清冷背光 TFT（2006）', intValue: 0 },
          { value: 'psp_1000', label: 'PSP-1000 鲜艳高亮 ASV 屏（2005）', intValue: 1 },
          { value: 'laptop_tn', label: '2003 笔记本 6-bit TN 屏', intValue: 2 },
        ],
      },
      { key: 'outputScale', label: '像素渲染倍率', type: 'int', group: 'advanced', defaultValue: 3, min: 2, max: 5, step: 1, unit: '×' },
      { key: 'gridStrength', label: '细密黑矩阵格栅', type: 'float', group: 'basic', defaultValue: 0.34, min: 0.0, max: 0.65, step: 0.02 },
      { key: 'subpixelMix', label: 'RGB 子像素条纹', type: 'float', group: 'basic', defaultValue: 0.28, min: 0.0, max: 0.65, step: 0.02 },
      { key: 'backlightBoost', label: '背光亮度补偿', type: 'float', group: 'advanced', defaultValue: 1.06, min: 0.85, max: 1.25, step: 0.02 },
      { key: 'responseContrast', label: '背光对比度', type: 'float', group: 'advanced', defaultValue: 1.04, min: 0.8, max: 1.3, step: 0.02 },
    ],
  },
  {
    shaderId: 'display_gb_camera',
    label: 'Game Boy Camera 像素相机',
    stage: 'display',
    era: 'late_90s',
    yearLabel: '1998',
    description: '1998 年三菱 M64282FP 128×112 传感器：硬件 2D 边缘增强、4 阶有序抖动矩阵与可选打印/绿屏配色',
    defaultSampling: 'nearest',
    forceNearest: true,
    resolveOutputSize: (inputW, inputH, sourceW, sourceH, params, maxDim) => {
      const scale = Math.max(2, Math.min(6, Math.round(Number(params.outputScale ?? 4))));
      return resolveDisplayExpansion(inputW, inputH, sourceW, sourceH, scale, maxDim);
    },
    fragmentSource: displayGbCameraFrag,
    params: [
      {
        key: 'palette',
        label: '输出配色方案',
        type: 'enum',
        group: 'basic',
        defaultValue: 'mono_gray',
        options: [
          { value: 'mono_gray', label: '经典四阶黑白灰（GB 相机原图）', intValue: 0 },
          { value: 'dmg_olive', label: 'DMG 橄榄绿屏幕', intValue: 1 },
          { value: 'pocket_silver', label: 'GB Pocket 银灰绿', intValue: 2 },
          { value: 'thermal_blue', label: 'GB Printer 蓝墨热敏纸', intValue: 3 },
        ],
      },
      { key: 'outputScale', label: '像素点阵倍率', type: 'int', group: 'advanced', defaultValue: 4, min: 2, max: 6, step: 1, unit: '×' },
      { key: 'exposure', label: '快门曝光补偿', type: 'float', group: 'basic', defaultValue: 0.0, min: -0.5, max: 0.5, step: 0.02 },
      { key: 'contrast', label: '硬朗反差', type: 'float', group: 'basic', defaultValue: 1.22, min: 0.7, max: 2.0, step: 0.05 },
      { key: 'edgeBoost', label: 'M64282FP 硬件轮廓增强', type: 'float', group: 'basic', defaultValue: 0.55, min: 0.0, max: 1.5, step: 0.05 },
      { key: 'ditherAmount', label: '4×4 有序抖动强度', type: 'float', group: 'advanced', defaultValue: 0.92, min: 0.0, max: 1.2, step: 0.04 },
      { key: 'gridDarkness', label: '点阵间隙暗度', type: 'float', group: 'advanced', defaultValue: 0.18, min: 0.0, max: 0.45, step: 0.02 },
    ],
  },
  ...V106_SHADER_DEFINITIONS,
  ...V108_SHADER_DEFINITIONS,
];

export const BUILTIN_SHADER_IDS: ReadonlySet<string> = new Set(
  SHADER_DEFINITIONS.map((def) => def.shaderId)
);

export const SHADER_DEF_MAP: Map<string, ShaderDefinition> = new Map(
  SHADER_DEFINITIONS.map((def) => [def.shaderId, def])
);

// ============================================================================
// RUNTIME FILTER PLUGIN EXTENSION API (GLSL ES 3.00 + CPU POST-PASS HOOKS)
// ============================================================================

const CUSTOM_PLUGINS_STORAGE_KEY = 'retro_media_sim_shader_plugins_v1';
const VALID_STAGES: ReadonlySet<FilterStage> = new Set([
  'optics',
  'spatial',
  'sensor',
  'compression',
  'temporal',
  'display',
]);
const VALID_ERAS: ReadonlySet<FilterEra> = new Set([
  'early_90s',
  'late_90s',
  'mid_2000s',
  'late_2000s',
]);

const customPluginStore = new Map<string, CustomShaderPlugin>();
const shaderRevisionMap = new Map<string, number>();
const cpuPassPluginStore = new Map<string, CpuPostPassPlugin>();
const registryListeners = new Set<() => void>();
let cachedAllDefsSnapshot: ShaderDefinition[] = [...SHADER_DEFINITIONS];

function notifyRegistryChange(): void {
  cachedAllDefsSnapshot = [
    ...SHADER_DEFINITIONS,
    ...Array.from(customPluginStore.keys())
      .map((id) => SHADER_DEF_MAP.get(id))
      .filter((d): d is ShaderDefinition => Boolean(d)),
  ];
  for (const fn of registryListeners) {
    try {
      fn();
    } catch {
      // ignore subscriber errors
    }
  }
}

export function subscribeShaderRegistry(listener: () => void): () => void {
  registryListeners.add(listener);
  return () => {
    registryListeners.delete(listener);
  };
}

export function getAllShaderDefinitions(): ShaderDefinition[] {
  return cachedAllDefsSnapshot;
}

export function getShaderDefinition(shaderId: string): ShaderDefinition | undefined {
  return SHADER_DEF_MAP.get(shaderId);
}

export function getCustomShaderPlugins(): CustomShaderPlugin[] {
  return Array.from(customPluginStore.values());
}

export function registerCpuPassPlugin(plugin: CpuPostPassPlugin): void {
  cpuPassPluginStore.set(plugin.id, plugin);
}

export function unregisterCpuPassPlugin(id: string): boolean {
  return cpuPassPluginStore.delete(id);
}

export function getRegisteredCpuPasses(): CpuPostPassPlugin[] {
  return Array.from(cpuPassPluginStore.values());
}

/** Pre-compile GLSL ES 3.00 fragment source on an isolated 1×1 WebGL2 context before accepting a plugin */
export function validateShaderSource(
  fragmentSource: string
): { ok: true } | { ok: false; error: string } {
  if (typeof document === 'undefined') return { ok: true };
  if (!fragmentSource.includes('#version 300 es')) {
    return { ok: false, error: '片段着色器必须以 #version 300 es 开头（GLSL ES 3.00）。' };
  }
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  const gl = canvas.getContext('webgl2');
  if (!gl) return { ok: false, error: '当前环境不支持 WebGL2 预检。' };

  let vs: WebGLShader | null = null;
  let fs: WebGLShader | null = null;
  let prog: WebGLProgram | null = null;
  try {
    vs = gl.createShader(gl.VERTEX_SHADER);
    fs = gl.createShader(gl.FRAGMENT_SHADER);
    if (!vs || !fs) return { ok: false, error: '无法创建 WebGL 着色器对象。' };

    gl.shaderSource(vs, fullscreenVert);
    gl.compileShader(vs);
    if (!gl.getShaderParameter(vs, gl.COMPILE_STATUS)) {
      return { ok: false, error: `顶点着色器异常: ${gl.getShaderInfoLog(vs) || 'Unknown'}` };
    }

    gl.shaderSource(fs, fragmentSource);
    gl.compileShader(fs);
    if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) {
      return { ok: false, error: `GLSL 编译失败:\n${gl.getShaderInfoLog(fs) || 'Unknown compile error'}` };
    }

    prog = gl.createProgram();
    if (!prog) return { ok: false, error: '无法创建 WebGL Program。' };
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      return { ok: false, error: `GLSL 链接失败:\n${gl.getProgramInfoLog(prog) || 'Unknown link error'}` };
    }
    return { ok: true };
  } finally {
    if (prog) gl.deleteProgram(prog);
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

function pluginToDefinition(plugin: CustomShaderPlugin): ShaderDefinition {
  const scale =
    typeof plugin.outputScale === 'number' && Number.isFinite(plugin.outputScale) && plugin.outputScale > 1
      ? Math.max(2, Math.min(6, Math.round(plugin.outputScale)))
      : null;

  return {
    shaderId: plugin.shaderId,
    label: plugin.label,
    stage: plugin.stage,
    era: plugin.era,
    yearLabel: plugin.yearLabel,
    author: plugin.author,
    isCustom: true,
    description: plugin.description || '用户扩展 GLSL 滤镜插件',
    defaultSampling: plugin.defaultSampling,
    forceNearest: plugin.forceNearest,
    isAnimated: plugin.animated ? () => true : undefined,
    resolveOutputSize: scale
      ? (inputW, inputH, sourceW, sourceH, _params, maxDim) =>
          resolveDisplayExpansion(inputW, inputH, sourceW, sourceH, scale, maxDim)
      : undefined,
    fragmentSource: plugin.fragmentSource,
    params: plugin.params,
  };
}

function persistCustomPlugins(): void {
  try {
    localStorage.setItem(
      CUSTOM_PLUGINS_STORAGE_KEY,
      JSON.stringify(Array.from(customPluginStore.values()))
    );
  } catch {
    // ignore storage quota errors
  }
}

function normalizePluginParam(raw: unknown): ParamSpec | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Partial<ParamSpec>;
  if (!p.key || typeof p.key !== 'string' || !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(p.key)) return null;
  if (!p.label || typeof p.label !== 'string') return null;
  if (!p.type || !['float', 'int', 'bool', 'enum', 'color'].includes(p.type)) return null;
  if (p.defaultValue === undefined) return null;
  return {
    key: p.key,
    label: p.label,
    type: p.type,
    defaultValue: p.defaultValue,
    group: p.group === 'advanced' || p.group === 'dynamic' ? p.group : 'basic',
    isGroupToggle: Boolean(p.isGroupToggle),
    min: typeof p.min === 'number' ? p.min : undefined,
    max: typeof p.max === 'number' ? p.max : undefined,
    step: typeof p.step === 'number' ? p.step : undefined,
    unit: typeof p.unit === 'string' ? p.unit : undefined,
    options: Array.isArray(p.options) ? p.options : undefined,
    description: typeof p.description === 'string' ? p.description : undefined,
    visibleWhen: p.visibleWhen,
  };
}

export function registerCustomShaderPlugin(
  rawPlugin: unknown,
  options?: { skipPersist?: boolean; skipCompileCheck?: boolean }
): { ok: boolean; message: string; shaderId?: string } {
  if (!rawPlugin || typeof rawPlugin !== 'object') {
    return { ok: false, message: '插件格式错误：必须为 JSON 对象。' };
  }
  const p = rawPlugin as Partial<CustomShaderPlugin>;
  const shaderId = typeof p.shaderId === 'string' ? p.shaderId.trim() : '';
  if (!/^[a-z][a-z0-9_]{2,48}$/.test(shaderId)) {
    return {
      ok: false,
      message: 'shaderId 不合法：需以小写字母开头，3–49 位小写字母/数字/下划线（如 custom_amber_crt）。',
    };
  }
  if (BUILTIN_SHADER_IDS.has(shaderId)) {
    return { ok: false, message: `shaderId "${shaderId}" 与内置节点冲突，请更换自定义前缀。` };
  }
  const label = typeof p.label === 'string' ? p.label.trim() : '';
  if (!label) return { ok: false, message: '缺少插件显示名 label。' };

  const stage: FilterStage =
    p.stage && VALID_STAGES.has(p.stage) ? p.stage : 'optics';
  const sampling: SamplingMode = p.defaultSampling === 'nearest' ? 'nearest' : 'linear';
  const era: FilterEra | undefined = p.era && VALID_ERAS.has(p.era) ? p.era : undefined;
  const fragmentSource = typeof p.fragmentSource === 'string' ? p.fragmentSource.trim() : '';
  if (!fragmentSource) {
    return { ok: false, message: '缺少 GLSL ES 3.00 片段着色器源码 fragmentSource。' };
  }

  const normalizedParams: ParamSpec[] = [];
  if (Array.isArray(p.params)) {
    for (const item of p.params) {
      const norm = normalizePluginParam(item);
      if (!norm) {
        return { ok: false, message: 'params 中存在非法参数声明（需包含 key / label / type / defaultValue）。' };
      }
      normalizedParams.push(norm);
    }
  }

  if (!options?.skipCompileCheck) {
    const check = validateShaderSource(fragmentSource);
    if (!check.ok) {
      return { ok: false, message: check.error };
    }
  }

  const cleanPlugin: CustomShaderPlugin = {
    schemaVersion: 1,
    shaderId,
    label,
    stage,
    description: typeof p.description === 'string' ? p.description.trim() : '自定义 GLSL 滤镜插件',
    defaultSampling: sampling,
    forceNearest: Boolean(p.forceNearest),
    era,
    yearLabel: typeof p.yearLabel === 'string' ? p.yearLabel.trim().slice(0, 12) : undefined,
    author: typeof p.author === 'string' ? p.author.trim().slice(0, 40) : undefined,
    animated: Boolean(p.animated),
    outputScale: typeof p.outputScale === 'number' ? p.outputScale : undefined,
    fragmentSource,
    params: normalizedParams,
  };

  customPluginStore.set(shaderId, cleanPlugin);
  SHADER_DEF_MAP.set(shaderId, pluginToDefinition(cleanPlugin));
  shaderRevisionMap.set(shaderId, (shaderRevisionMap.get(shaderId) ?? 0) + 1);
  if (!options?.skipPersist) persistCustomPlugins();
  notifyRegistryChange();

  return { ok: true, message: `已热加载滤镜插件「${label}」(${shaderId})`, shaderId };
}

export function unregisterCustomShaderPlugin(shaderId: string): boolean {
  if (!customPluginStore.has(shaderId)) return false;
  customPluginStore.delete(shaderId);
  SHADER_DEF_MAP.delete(shaderId);
  shaderRevisionMap.set(shaderId, (shaderRevisionMap.get(shaderId) ?? 0) + 1);
  persistCustomPlugins();
  notifyRegistryChange();
  return true;
}

export function exportSamplePluginTemplate(): CustomShaderPlugin {
  return {
    schemaVersion: 1,
    shaderId: 'custom_amber_monitor',
    label: '单色磷光监视器（插件示例）',
    stage: 'display',
    era: 'early_90s',
    yearLabel: '1991',
    author: 'Local Plugin SDK',
    description: '示例扩展插件：单色琥珀 / 绿磷 CRT 终端管，支持对比度、扫描线密度与磷光配色切换',
    defaultSampling: 'nearest',
    forceNearest: false,
    fragmentSource: `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 outColor;

uniform sampler2D uTex;
uniform vec2 uInputSize;
uniform vec2 uOutputSize;
uniform float uTime;

uniform int uPhosphor;
uniform float uContrast;
uniform float uScanline;
uniform float uMix;

void main() {
  vec4 src = texture(uTex, vUv);
  float luma = dot(src.rgb, vec3(0.299, 0.587, 0.114));
  luma = clamp((luma - 0.5) * uContrast + 0.5, 0.0, 1.0);

  float line = 1.0 - uScanline * (0.5 + 0.5 * sin(vUv.y * uOutputSize.y * 3.14159265));
  vec3 tint = (uPhosphor == 1)
    ? vec3(0.28, 1.0, 0.45)
    : vec3(1.0, 0.70, 0.22);

  vec3 mono = tint * pow(max(luma, 1e-6), 0.92) * line;
  outColor = vec4(mix(src.rgb, mono, uMix), src.a);
}`,
    params: [
      {
        key: 'phosphor',
        label: '荧光粉类型',
        type: 'enum',
        group: 'basic',
        defaultValue: 'amber',
        options: [
          { value: 'amber', label: 'P3 琥珀监视器', intValue: 0 },
          { value: 'green', label: 'P1 绿磷终端', intValue: 1 },
        ],
      },
      { key: 'contrast', label: '单色对比度', type: 'float', group: 'basic', defaultValue: 1.15, min: 0.6, max: 2.0, step: 0.05 },
      { key: 'scanline', label: '扫描线暗度', type: 'float', group: 'basic', defaultValue: 0.28, min: 0.0, max: 0.7, step: 0.02 },
      { key: 'mix', label: '效果混合度', type: 'float', group: 'basic', defaultValue: 1.0, min: 0.0, max: 1.0, step: 0.02 },
    ],
  };
}

function hydrateSavedPlugins(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const raw = localStorage.getItem(CUSTOM_PLUGINS_STORAGE_KEY);
    if (!raw) return;
    const arr = JSON.parse(raw) as unknown;
    if (!Array.isArray(arr)) return;
    for (const item of arr) {
      // Skip separate offscreen compile check during cold boot; live renderer compiles lazily on use
      registerCustomShaderPlugin(item, { skipPersist: true, skipCompileCheck: true });
    }
  } catch {
    // ignore corrupt storage
  }
}

hydrateSavedPlugins();

// Expose clean global extension API for developer scripts / DevTools / external packs
declare global {
  interface Window {
    RetroMediaSim?: {
      version: string;
      listShaders: typeof getAllShaderDefinitions;
      getShader: typeof getShaderDefinition;
      listCustomPlugins: typeof getCustomShaderPlugins;
      registerShaderPlugin: typeof registerCustomShaderPlugin;
      unregisterShaderPlugin: typeof unregisterCustomShaderPlugin;
      validateShaderSource: typeof validateShaderSource;
      getSamplePluginTemplate: typeof exportSamplePluginTemplate;
      registerCpuPassPlugin: typeof registerCpuPassPlugin;
      unregisterCpuPassPlugin: typeof unregisterCpuPassPlugin;
      getRegisteredCpuPasses: typeof getRegisteredCpuPasses;
    };
  }
}

if (typeof window !== 'undefined') {
  window.RetroMediaSim = {
    version: '1.0',
    listShaders: getAllShaderDefinitions,
    getShader: getShaderDefinition,
    listCustomPlugins: getCustomShaderPlugins,
    registerShaderPlugin: registerCustomShaderPlugin,
    unregisterShaderPlugin: unregisterCustomShaderPlugin,
    validateShaderSource,
    getSamplePluginTemplate: exportSamplePluginTemplate,
    registerCpuPassPlugin,
    unregisterCpuPassPlugin,
    getRegisteredCpuPasses,
  };
}

export function getDefaultParams(shaderId: string): Record<string, ParamValue> {
  const def = SHADER_DEF_MAP.get(shaderId);
  if (!def) return {};
  const result: Record<string, ParamValue> = {};
  for (const p of def.params) {
    result[p.key] = p.defaultValue;
  }
  return result;
}

// Note: floyd_steinberg previews as bayer8x8 (2) on GPU at 60fps, and executes real CPU error diffusion via CpuPassWorker
const ENUM_INT_MAPS: Record<string, Record<string, number>> = {
  filterMode: { nearest: 0, linear: 1, sharp_bilinear: 2 },
  colorProfile: { neutral: 0, ccd_2003: 1, cmos_2006: 2, minidv_3ccd: 3, webcam_1999: 4 },
  chromaMode: { '444': 0, '420': 1, '411': 2 },
  colorMode: { bitdepth: 0, web216: 1, vga16: 2, mono1bit: 3 },
  ditherMode: { none: 0, bayer4x4: 1, bayer8x8: 2, floyd_steinberg: 2, ps1_4x4: 3, atkinson: 4 },
  colorCard: { none: 0, neon_cyan: 1, crimson_dusk: 2, cyber_purple: 3, retro_amber: 4, bw_cinema: 5 },
  gridStyle: { classic: 0, crisp: 1 },
  mode: {
    reflective: 0,
    vba_matrix: 1,
    step_frame: 0,
    interlace_480i: 1,
    ghosting: 2,
    interlace_ghost: 3,
  },
  palette: { dmg: 0, pocket: 1, light: 2 },
  shadowMask: { '0': 0, '1': 1, '2': 2, '3': 3, '4': 4 },
};

function hexToRgbVec3(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [1, 1, 1];
  const n = Number.parseInt(clean, 16);
  if (Number.isNaN(n)) return [1, 1, 1];
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function toUniformName(paramKey: string): string {
  return 'u' + paramKey.charAt(0).toUpperCase() + paramKey.slice(1);
}

export interface CompiledProgram {
  program: WebGLProgram;
  uniforms: Map<string, WebGLUniformLocation | null>;
  uniformTypes: Map<string, number>;
  revision: number;
}

export class ShaderRegistry {
  private readonly gl: WebGL2RenderingContext;
  private readonly programs: Map<string, CompiledProgram> = new Map();
  private readonly vertShader: WebGLShader;

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.vertShader = this.compileShader(gl.VERTEX_SHADER, fullscreenVert, 'fullscreen.vert');
    this.registerRaw('__blit__', blitFrag, 0);
    this.registerRaw('__mix__', mixBlendFrag, 0);
  }

  public precompileAll(): string[] {
    const errors: string[] = [];
    for (const def of getAllShaderDefinitions()) {
      try {
        this.getProgram(def.shaderId);
      } catch (err) {
        errors.push(`${def.shaderId}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    return errors;
  }

  public getBlitProgram(): CompiledProgram {
    const p = this.programs.get('__blit__');
    if (!p) throw new Error('Blit 着色器未编译。');
    return p;
  }

  public getMixProgram(): CompiledProgram {
    const p = this.programs.get('__mix__');
    if (!p) throw new Error('Mix 着色器未编译。');
    return p;
  }

  public getProgram(shaderId: string): CompiledProgram {
    const targetRev = shaderRevisionMap.get(shaderId) ?? 0;
    const cached = this.programs.get(shaderId);
    if (cached && cached.revision === targetRev) return cached;
    if (cached) {
      this.gl.deleteProgram(cached.program);
      this.programs.delete(shaderId);
    }

    const def = SHADER_DEF_MAP.get(shaderId);
    if (!def) {
      throw new Error(`未注册的着色器节点: ${shaderId}`);
    }
    return this.registerRaw(shaderId, def.fragmentSource, targetRev);
  }

  private registerRaw(key: string, fragSource: string, revision: number): CompiledProgram {
    const gl = this.gl;
    const frag = this.compileShader(gl.FRAGMENT_SHADER, fragSource, `${key}.frag`);
    const program = gl.createProgram();
    if (!program) {
      gl.deleteShader(frag);
      throw new Error(`无法创建 Shader Program (${key})`);
    }

    gl.attachShader(program, this.vertShader);
    gl.attachShader(program, frag);
    gl.linkProgram(program);
    gl.deleteShader(frag);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(program) || 'Unknown link error';
      gl.deleteProgram(program);
      throw new Error(`Shader 链接失败 (${key}): ${log}`);
    }

    const uniformTypes = new Map<string, number>();
    const activeCount = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number;
    for (let i = 0; i < activeCount; i++) {
      const info = gl.getActiveUniform(program, i);
      if (info) {
        uniformTypes.set(info.name, info.type);
      }
    }

    const compiled: CompiledProgram = { program, uniforms: new Map(), uniformTypes, revision };
    this.programs.set(key, compiled);
    return compiled;
  }

  private compileShader(type: number, source: string, label: string): WebGLShader {
    const gl = this.gl;
    const shader = gl.createShader(type);
    if (!shader) throw new Error(`无法分配 Shader (${label})`);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader) || 'Unknown compile error';
      gl.deleteShader(shader);
      throw new Error(`Shader 编译失败 (${label}): ${log}`);
    }
    return shader;
  }

  public getUniformLocation(compiled: CompiledProgram, name: string): WebGLUniformLocation | null {
    if (compiled.uniforms.has(name)) {
      return compiled.uniforms.get(name) ?? null;
    }
    const loc = this.gl.getUniformLocation(compiled.program, name);
    compiled.uniforms.set(name, loc);
    return loc;
  }

  public bindNodeParams(
    compiled: CompiledProgram,
    shaderId: string,
    params: Record<string, ParamValue>
  ): void {
    const gl = this.gl;
    const def = SHADER_DEF_MAP.get(shaderId);
    if (!def) return;

    for (const spec of def.params) {
      const val = params[spec.key] ?? spec.defaultValue;
      const uName = toUniformName(spec.key);
      const loc = this.getUniformLocation(compiled, uName);
      if (!loc) continue;

      const glType = compiled.uniformTypes.get(uName);

      if (spec.type === 'color' || glType === gl.FLOAT_VEC3) {
        const [r, g, b] = hexToRgbVec3(String(val));
        gl.uniform3f(loc, r, g, b);
      } else if (spec.type === 'bool') {
        const num = val ? 1 : 0;
        if (glType === gl.FLOAT) gl.uniform1f(loc, num);
        else gl.uniform1i(loc, num);
      } else if (spec.type === 'enum') {
        const matchedOpt = spec.options?.find((o) => String(o.value) === String(val));
        let intVal: number;
        if (matchedOpt && typeof matchedOpt.intValue === 'number') {
          intVal = matchedOpt.intValue;
        } else {
          const map = ENUM_INT_MAPS[spec.key];
          if (map && String(val) in map) {
            intVal = map[String(val)];
          } else if (spec.options && matchedOpt) {
            intVal = Math.max(0, spec.options.indexOf(matchedOpt));
          } else {
            intVal = Number(val) || 0;
          }
        }
        if (glType === gl.FLOAT) gl.uniform1f(loc, intVal);
        else gl.uniform1i(loc, intVal);
      } else if (glType === gl.INT || glType === gl.BOOL) {
        gl.uniform1i(loc, Math.round(Number(val)));
      } else {
        gl.uniform1f(loc, Number(val));
      }
    }
  }

  public dispose(): void {
    const gl = this.gl;
    for (const { program } of this.programs.values()) {
      gl.deleteProgram(program);
    }
    this.programs.clear();
    gl.deleteShader(this.vertShader);
  }
}
