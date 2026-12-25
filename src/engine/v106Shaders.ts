import type { ShaderDefinition } from '../types/pipeline';
import spatialCropFrag from '../shaders/spatial/spatial_crop.frag?raw';
import displayCrtHyllianFrag from '../shaders/display/display_crt_hyllian.frag?raw';
import displayPhosphorTerminalFrag from '../shaders/display/display_phosphor_terminal.frag?raw';
import displayAsciiTerminalFrag from '../shaders/display/display_ascii_terminal.frag?raw';
import displayRetroPaletteFrag from '../shaders/spatial/display_retro_palette.frag?raw';
import printCmykHalftoneFrag from '../shaders/print/print_cmyk_halftone.frag?raw';
import opticsSuper8FilmFrag from '../shaders/optics/optics_super8_film.frag?raw';
import cameraInstantPolaroidFrag from '../shaders/camera/camera_instant_polaroid.frag?raw';
import opticsTechnicolorCyanotypeFrag from '../shaders/optics/optics_technicolor_cyanotype.frag?raw';
import displayCrtVgaFrag from '../shaders/display/display_crt_vga.frag?raw';
import displayAmigaCompositeFrag from '../shaders/display/display_amiga_composite.frag?raw';
import displayDmgPerfectFrag from '../shaders/display/display_dmg_perfect.frag?raw';
import displayEinkScreenFrag from '../shaders/display/display_eink_screen.frag?raw';
import opticsVx1000FisheyeFrag from '../shaders/optics/optics_vx1000_fisheye.frag?raw';
import cameraFlirThermalFrag from '../shaders/camera/camera_flir_thermal.frag?raw';
import cameraNvgGogglesFrag from '../shaders/camera/camera_nvg_goggles.frag?raw';
import opticsAnaglyph3dFrag from '../shaders/optics/optics_anaglyph_3d.frag?raw';
import opticsFilmStocksFrag from '../shaders/optics/optics_film_stocks.frag?raw';
import artKuwaharaPaintFrag from '../shaders/optics/art_kuwahara_paint.frag?raw';
import artXdogSketchFrag from '../shaders/optics/art_xdog_sketch.frag?raw';
import printXeroxThermalFrag from '../shaders/print/print_xerox_thermal.frag?raw';

function clampDim(val: number, maxDim: number): number {
  return Math.max(16, Math.min(maxDim, Math.round(val)));
}

function resolveDisplayExpansion(
  inputW: number,
  inputH: number,
  sourceW: number,
  sourceH: number,
  desiredScale: number,
  maxDim: number
): { width: number; height: number } {
  const scale = Math.max(1, Math.round(desiredScale));
  let targetW = inputW * scale;
  let targetH = inputH * scale;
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
  if (targetW > maxDim || targetH > maxDim) {
    const k = Math.min(maxDim / targetW, maxDim / targetH);
    targetW = Math.floor(targetW * k);
    targetH = Math.floor(targetH * k);
  }
  return {
    width: clampDim(targetW, maxDim),
    height: clampDim(targetH, maxDim),
  };
}

export const V106_SHADER_DEFINITIONS: ShaderDefinition[] = [
{
  "shaderId": "spatial_crop",
  "label": "裁剪与旋转翻转",
  "stage": "spatial",
  "era": "early_90s",
  "yearLabel": "构图",
  "description": "无损画幅裁剪、90° 旋转与水平/垂直翻转（照片、视频、GIF 导出全自动同步，切换预设时自动保留）",
  "defaultSampling": "linear",
  "params": [
    {
      "key": "cropX",
      "label": "左边界位置",
      "type": "float",
      "group": "basic",
      "defaultValue": 0,
      "min": 0,
      "max": 0.95,
      "step": 0.005
    },
    {
      "key": "cropY",
      "label": "上边界位置",
      "type": "float",
      "group": "basic",
      "defaultValue": 0,
      "min": 0,
      "max": 0.95,
      "step": 0.005
    },
    {
      "key": "cropW",
      "label": "裁剪宽度比例",
      "type": "float",
      "group": "basic",
      "defaultValue": 1,
      "min": 0.05,
      "max": 1,
      "step": 0.005
    },
    {
      "key": "cropH",
      "label": "裁剪高度比例",
      "type": "float",
      "group": "basic",
      "defaultValue": 1,
      "min": 0.05,
      "max": 1,
      "step": 0.005
    },
    {
      "key": "rotateDeg",
      "label": "旋转角度",
      "type": "enum",
      "group": "basic",
      "defaultValue": "0",
      "options": [
        {
          "value": "0",
          "label": "0°（不旋转）",
          "intValue": 0
        },
        {
          "value": "90",
          "label": "顺时针 90°",
          "intValue": 1
        },
        {
          "value": "180",
          "label": "180° 倒置",
          "intValue": 2
        },
        {
          "value": "270",
          "label": "逆时针 90° (270°)",
          "intValue": 3
        }
      ]
    },
    {
      "key": "flipH",
      "label": "水平镜像翻转",
      "type": "bool",
      "group": "basic",
      "defaultValue": false
    },
    {
      "key": "flipV",
      "label": "垂直上下翻转",
      "type": "bool",
      "group": "basic",
      "defaultValue": false
    }
  ],
  fragmentSource: spatialCropFrag,
  resolveOutputSize: (inputW, inputH, _sourceW, _sourceH, params, maxDim) => {
    const cx = Math.max(0, Math.min(0.95, Number(params.cropX ?? 0)));
    const cy = Math.max(0, Math.min(0.95, Number(params.cropY ?? 0)));
    const cw = Math.max(0.05, Math.min(1 - cx, Number(params.cropW ?? 1)));
    const ch = Math.max(0.05, Math.min(1 - cy, Number(params.cropH ?? 1)));
    let w = Math.max(16, Math.round(inputW * cw));
    let h = Math.max(16, Math.round(inputH * ch));
    const rot = String(params.rotateDeg ?? "0");
    if (rot === "90" || rot === "270") {
      const t = w;
      w = h;
      h = t;
    }
    return { width: clampDim(w, maxDim), height: clampDim(h, maxDim) };
  },
},
{
  "shaderId": "display_crt_hyllian",
  "label": "Sony PVM 特丽珑监视器 (Hyllian)",
  "stage": "display",
  "era": "early_90s",
  "yearLabel": "1994",
  "description": "参考 MIT libretro crt-hyllian：广播级索尼特丽珑竖向光栅（Aperture Grille）、水平抗振铃锐化与高亮扫描线扩散",
  "defaultSampling": "linear",
  "params": [
    {
      "key": "scanlineStrength",
      "label": "扫描线深度",
      "type": "float",
      "group": "basic",
      "defaultValue": 0.62,
      "min": 0.1,
      "max": 1,
      "step": 0.02
    },
    {
      "key": "beamWidth",
      "label": "电子束粗细",
      "type": "float",
      "group": "basic",
      "defaultValue": 0.88,
      "min": 0.4,
      "max": 1.4,
      "step": 0.04
    },
    {
      "key": "apertureMask",
      "label": "特丽珑竖栅强度",
      "type": "float",
      "group": "basic",
      "defaultValue": 0.42,
      "min": 0,
      "max": 0.75,
      "step": 0.02
    },
    {
      "key": "sharpness",
      "label": "水平抗振铃锐化",
      "type": "float",
      "group": "advanced",
      "defaultValue": 0.72,
      "min": 0.2,
      "max": 1,
      "step": 0.04
    },
    {
      "key": "phosphorGlow",
      "label": "荧光亮部辉光",
      "type": "float",
      "group": "basic",
      "defaultValue": 0.32,
      "min": 0,
      "max": 0.8,
      "step": 0.02
    },
    {
      "key": "vignette",
      "label": "监视器玻璃暗角",
      "type": "float",
      "group": "advanced",
      "defaultValue": 0.22,
      "min": 0,
      "max": 0.5,
      "step": 0.02
    }
  ],
  fragmentSource: displayCrtHyllianFrag,
},
{
  "shaderId": "display_phosphor_terminal",
  "label": "单色磷光 CRT 终端",
  "stage": "display",
  "era": "early_90s",
  "yearLabel": "1985",
  "description": "经典 IBM 5151 P39 荧光绿 / Wyse P3 琥珀橙 / Mac P4 冷白 / 示波器青光单色显像管与电子束拖影",
  "defaultSampling": "linear",
  "params": [
    {
      "key": "phosphorType",
      "label": "荧光粉型号",
      "type": "enum",
      "group": "basic",
      "defaultValue": "p39_green",
      "options": [
        {
          "value": "p39_green",
          "label": "IBM 5151 P39 荧光绿 (1981)",
          "intValue": 0
        },
        {
          "value": "p3_amber",
          "label": "Wyse P3 琥珀橙 (1985)",
          "intValue": 1
        },
        {
          "value": "p4_white",
          "label": "Mac Classic P4 冷白 (1984)",
          "intValue": 2
        },
        {
          "value": "p7_cyan",
          "label": "示波器 P7 青光 (1983)",
          "intValue": 3
        }
      ]
    },
    {
      "key": "curvature",
      "label": "球面管曲率",
      "type": "float",
      "group": "basic",
      "defaultValue": 0.35,
      "min": 0,
      "max": 1,
      "step": 0.02
    },
    {
      "key": "scanlines",
      "label": "扫描线纹理",
      "type": "float",
      "group": "basic",
      "defaultValue": 0.46,
      "min": 0,
      "max": 0.85,
      "step": 0.02
    },
    {
      "key": "bloom",
      "label": "荧光余晖扩散",
      "type": "float",
      "group": "basic",
      "defaultValue": 0.52,
      "min": 0,
      "max": 1,
      "step": 0.02
    },
    {
      "key": "contrast",
      "label": "阴极射线对比度",
      "type": "float",
      "group": "advanced",
      "defaultValue": 1.15,
      "min": 0.7,
      "max": 1.8,
      "step": 0.05
    },
    {
      "key": "animated",
      "label": "60Hz 动态滚带刷新",
      "type": "bool",
      "group": "dynamic",
      "isGroupToggle": true,
      "defaultValue": false
    }
  ],
  fragmentSource: displayPhosphorTerminalFrag,
  isAnimated: o=>!!o.animated,
},
{
  "shaderId": "display_ascii_terminal",
  "label": "GPU 实时 ASCII 字符画",
  "stage": "display",
  "era": "early_90s",
  "yearLabel": "1988",
  "description": "参考 MIT glsl-ascii-filter：GPU 内置 5×5 点阵字库实时生成 ANSI 彩色 / 绿字黑客 / 纸面打字机 / 工程蓝图字符画",
  "defaultSampling": "linear",
  "params": [
    {
      "key": "colorMode",
      "label": "终端色彩模式",
      "type": "enum",
      "group": "basic",
      "defaultValue": "ansi_color",
      "options": [
        {
          "value": "ansi_color",
          "label": "BBS / ANSI 原色彩色终端",
          "intValue": 0
        },
        {
          "value": "hacker_green",
          "label": "VT100 黑底荧光绿字",
          "intValue": 1
        },
        {
          "value": "typewriter",
          "label": "米纸黑字打字机字符画",
          "intValue": 2
        },
        {
          "value": "blueprint",
          "label": "工程蓝图白字",
          "intValue": 3
        }
      ]
    },
    {
      "key": "cellSize",
      "label": "字符网格尺寸",
      "type": "int",
      "group": "basic",
      "defaultValue": 10,
      "min": 6,
      "max": 18,
      "step": 1,
      "unit": "px"
    },
    {
      "key": "contrast",
      "label": "明暗对比度",
      "type": "float",
      "group": "basic",
      "defaultValue": 1.18,
      "min": 0.6,
      "max": 2,
      "step": 0.05
    },
    {
      "key": "bgOpacity",
      "label": "底图微透强度",
      "type": "float",
      "group": "advanced",
      "defaultValue": 0.18,
      "min": 0,
      "max": 1,
      "step": 0.05
    },
    {
      "key": "invertLuma",
      "label": "反转字符密度",
      "type": "bool",
      "group": "advanced",
      "defaultValue": false
    }
  ],
  fragmentSource: displayAsciiTerminalFrag,
},
{
  "shaderId": "display_retro_palette",
  "label": "经典硬件调色板（CGA / C64 / PC-98）",
  "stage": "spatial",
  "era": "early_90s",
  "yearLabel": "1986",
  "description": "基于经典硬件色板与 Bayer 4×4 有序抖动：IBM CGA 青品四色、Commodore 64 Pepto 16 色、NEC PC-9801 日系 AVG 16 色与 Virtual Boy 红黑 LED",
  "defaultSampling": "nearest",
  "forceNearest": true,
  "params": [
    {
      "key": "systemMode",
      "label": "复古主机色板",
      "type": "enum",
      "group": "basic",
      "defaultValue": "pc98",
      "options": [
        {
          "value": "cga",
          "label": "IBM CGA 青品白黑 4 色 (1981)",
          "intValue": 0
        },
        {
          "value": "c64",
          "label": "Commodore 64 Pepto 16 色 (1982)",
          "intValue": 1
        },
        {
          "value": "pc98",
          "label": "NEC PC-9801 日系 AVG 16 色 (1992)",
          "intValue": 2
        },
        {
          "value": "virtualboy",
          "label": "Virtual Boy 红黑 LED (1995)",
          "intValue": 3
        }
      ]
    },
    {
      "key": "ditherAmount",
      "label": "Bayer 4×4 抖动强度",
      "type": "float",
      "group": "basic",
      "defaultValue": 0.88,
      "min": 0,
      "max": 1.2,
      "step": 0.04
    },
    {
      "key": "contrast",
      "label": "画面对比度",
      "type": "float",
      "group": "advanced",
      "defaultValue": 1.08,
      "min": 0.7,
      "max": 1.5,
      "step": 0.04
    },
    {
      "key": "scanlines",
      "label": "400 线隔行扫描纹",
      "type": "float",
      "group": "basic",
      "defaultValue": 0.16,
      "min": 0,
      "max": 0.5,
      "step": 0.02
    }
  ],
  fragmentSource: displayRetroPaletteFrag,
},
{
  "shaderId": "print_cmyk_halftone",
  "label": "CMYK 旋转网点 / 复古美漫波普",
  "stage": "sensor",
  "era": "early_90s",
  "yearLabel": "1986",
  "description": "参考 MIT Stefan Gustavson 半调算法：C15°/M75°/Y0°/K45° 四色旋转网点印刷、黑白旧报纸与复古美漫波普网点",
  "defaultSampling": "linear",
  "params": [
    {
      "key": "printMode",
      "label": "网点印刷类型",
      "type": "enum",
      "group": "basic",
      "defaultValue": "cmyk_color",
      "options": [
        {
          "value": "cmyk_color",
          "label": "CMYK 四色报刊网点",
          "intValue": 0
        },
        {
          "value": "bw_news",
          "label": "黑白老报纸 45° 网点",
          "intValue": 1
        },
        {
          "value": "pop_comic",
          "label": "美漫 / 波普复古网点",
          "intValue": 2
        }
      ]
    },
    {
      "key": "dotFrequency",
      "label": "网点密度（线数）",
      "type": "float",
      "group": "basic",
      "defaultValue": 78,
      "min": 30,
      "max": 160,
      "step": 2
    },
    {
      "key": "inkGain",
      "label": "油墨网点扩大",
      "type": "float",
      "group": "basic",
      "defaultValue": 1.05,
      "min": 0.7,
      "max": 1.4,
      "step": 0.02
    },
    {
      "key": "paperWarmth",
      "label": "新闻纸泛黄暖度",
      "type": "float",
      "group": "basic",
      "defaultValue": 0.58,
      "min": 0,
      "max": 1,
      "step": 0.04
    },
    {
      "key": "dotSoftness",
      "label": "网点边缘柔和度",
      "type": "float",
      "group": "advanced",
      "defaultValue": 0.22,
      "min": 0.05,
      "max": 0.5,
      "step": 0.02
    }
  ],
  fragmentSource: printCmykHalftoneFrag,
},
{
  "shaderId": "optics_super8_film",
  "label": "Super 8 家庭老胶片放映机",
  "stage": "optics",
  "era": "early_90s",
  "yearLabel": "1982",
  "description": "Kodachrome 暖调发色、18fps 片门微抖动（Gate Weave）、胶片粗颗粒、垂直乳剂划痕、快门闪烁与圆角 8mm 片门遮罩",
  "defaultSampling": "linear",
  "params": [
    {
      "key": "warmth",
      "label": "Kodachrome 暖调发色",
      "type": "float",
      "group": "basic",
      "defaultValue": 0.76,
      "min": 0,
      "max": 1,
      "step": 0.02
    },
    {
      "key": "grain",
      "label": "8mm 胶片粗颗粒",
      "type": "float",
      "group": "basic",
      "defaultValue": 0.58,
      "min": 0,
      "max": 1,
      "step": 0.02
    },
    {
      "key": "scratchAmount",
      "label": "乳剂划痕与灰尘",
      "type": "float",
      "group": "basic",
      "defaultValue": 0.45,
      "min": 0,
      "max": 1,
      "step": 0.02
    },
    {
      "key": "gateMask",
      "label": "8mm 圆角放映片门",
      "type": "float",
      "group": "basic",
      "defaultValue": 0.85,
      "min": 0,
      "max": 1,
      "step": 0.05
    },
    {
      "key": "flicker",
      "label": "放映机快门闪烁",
      "type": "float",
      "group": "advanced",
      "defaultValue": 0.22,
      "min": 0,
      "max": 0.5,
      "step": 0.02
    },
    {
      "key": "animated",
      "label": "18fps 动态放映抖动",
      "type": "bool",
      "group": "dynamic",
      "isGroupToggle": true,
      "defaultValue": true
    }
  ],
  fragmentSource: opticsSuper8FilmFrag,
  isAnimated: o=>!!o.animated,
},
{
  "shaderId": "camera_instant_polaroid",
  "label": "宝丽来 SX-70 拍立得相纸",
  "stage": "optics",
  "era": "early_90s",
  "yearLabel": "1988",
  "description": "还原宝丽来 SX-70 / 600 一次成像化学相纸：暗部青绿抬升、奶油暖高光、塑料镜头柔焦渐晕与可选经典白边相框",
  "defaultSampling": "linear",
  "params": [
    {
      "key": "fadeLift",
      "label": "暗部雾化褪色",
      "type": "float",
      "group": "basic",
      "defaultValue": 0.22,
      "min": 0,
      "max": 0.45,
      "step": 0.02
    },
    {
      "key": "shadowTeal",
      "label": "暗部青绿偏色",
      "type": "float",
      "group": "basic",
      "defaultValue": 0.68,
      "min": 0,
      "max": 1,
      "step": 0.02
    },
    {
      "key": "highlightCream",
      "label": "高光奶油暖调",
      "type": "float",
      "group": "basic",
      "defaultValue": 0.64,
      "min": 0,
      "max": 1,
      "step": 0.02
    },
    {
      "key": "lensSoftness",
      "label": "塑胶镜头柔焦暗角",
      "type": "float",
      "group": "basic",
      "defaultValue": 0.48,
      "min": 0,
      "max": 1,
      "step": 0.02
    },
    {
      "key": "borderFrame",
      "label": "经典宝丽来白边相框",
      "type": "bool",
      "group": "basic",
      "defaultValue": true
    }
  ],
  fragmentSource: cameraInstantPolaroidFrag,
},
{
  "shaderId": "optics_technicolor_cyanotype",
  "label": "百年暗房工艺（特艺彩 / 蓝晒 / 银盐）",
  "stage": "optics",
  "era": "early_90s",
  "yearLabel": "1980",
  "description": "经典化学显影工艺模拟：双色特艺彩电影（红青染印）、普鲁士蓝晒日光印相（Cyanotype）与硒调暗房银盐黑白",
  "defaultSampling": "linear",
  "params": [
    {
      "key": "processMode",
      "label": "暗房化学工艺",
      "type": "enum",
      "group": "basic",
      "defaultValue": "technicolor",
      "options": [
        {
          "value": "technicolor",
          "label": "双色特艺彩老电影 (Technicolor)",
          "intValue": 0
        },
        {
          "value": "cyanotype",
          "label": "普鲁士蓝晒印相 (Cyanotype)",
          "intValue": 1
        },
        {
          "value": "silver_gelatin",
          "label": "硒调暗房银盐黑白 (Silver Gelatin)",
          "intValue": 2
        }
      ]
    },
    {
      "key": "intensity",
      "label": "工艺强度",
      "type": "float",
      "group": "basic",
      "defaultValue": 0.95,
      "min": 0,
      "max": 1,
      "step": 0.02
    },
    {
      "key": "contrast",
      "label": "暗房反差",
      "type": "float",
      "group": "basic",
      "defaultValue": 1.12,
      "min": 0.7,
      "max": 1.6,
      "step": 0.04
    },
    {
      "key": "paperGrain",
      "label": "相纸纤维颗粒",
      "type": "float",
      "group": "advanced",
      "defaultValue": 0.28,
      "min": 0,
      "max": 0.6,
      "step": 0.02
    },
    {
      "key": "vignette",
      "label": "暗房镜头渐晕",
      "type": "float",
      "group": "advanced",
      "defaultValue": 0.32,
      "min": 0,
      "max": 0.7,
      "step": 0.02
    }
  ],
  fragmentSource: opticsTechnicolorCyanotypeFrag,
},
{
  "shaderId": "display_crt_vga",
  "label": "90s 电脑 VGA 球面显像管 (crt-beans)",
  "stage": "display",
  "era": "late_90s",
  "yearLabel": "1996",
  "description": "参考 MIT aduffey/crt-beans：480p 细腻倍线扫描线、0.28mm 细密点距荫罩、9300K 微机房清冷白平衡与微球面玻璃",
  "defaultSampling": "linear",
  "params": [
    {
      "key": "lineCount",
      "label": "VGA 扫描线密度",
      "type": "float",
      "group": "basic",
      "defaultValue": 480,
      "min": 360,
      "max": 600,
      "step": 20
    },
    {
      "key": "scanlineDepth",
      "label": "细腻扫描线深度",
      "type": "float",
      "group": "basic",
      "defaultValue": 0.34,
      "min": 0,
      "max": 0.65,
      "step": 0.02
    },
    {
      "key": "dotPitchMask",
      "label": "0.28mm 荫罩点距",
      "type": "float",
      "group": "basic",
      "defaultValue": 0.24,
      "min": 0,
      "max": 0.45,
      "step": 0.02
    },
    {
      "key": "curvature",
      "label": "15 寸球面管曲率",
      "type": "float",
      "group": "basic",
      "defaultValue": 0.18,
      "min": 0,
      "max": 0.45,
      "step": 0.02
    },
    {
      "key": "coolWhitePoint",
      "label": "9300K 冷白微机色温",
      "type": "float",
      "group": "advanced",
      "defaultValue": 0.55,
      "min": 0,
      "max": 1,
      "step": 0.05
    },
    {
      "key": "halation",
      "label": "管面微辉光",
      "type": "float",
      "group": "advanced",
      "defaultValue": 0.26,
      "min": 0,
      "max": 0.5,
      "step": 0.02
    }
  ],
  fragmentSource: displayCrtVgaFrag,
},
{
  "shaderId": "display_amiga_composite",
  "label": "Amiga 1084S 模拟融合显像 (Lola Retro)",
  "stage": "display",
  "era": "early_90s",
  "yearLabel": "1990",
  "description": "参考 MIT zoran123456/lola-retro：模拟完整复合视频通道，让 1px 抖动融成平滑渐变并呈现微妙彩虹闪烁与暖色显像管",
  "defaultSampling": "linear",
  "params": [
    {
      "key": "ditherMelt",
      "label": "模拟通道抖动融合",
      "type": "float",
      "group": "basic",
      "defaultValue": 0.78,
      "min": 0,
      "max": 1,
      "step": 0.02
    },
    {
      "key": "rainbowShimmer",
      "label": "复合副载波彩虹纹",
      "type": "float",
      "group": "basic",
      "defaultValue": 0.45,
      "min": 0,
      "max": 1,
      "step": 0.02
    },
    {
      "key": "scanlineBloom",
      "label": "1084S 显像管扫描线",
      "type": "float",
      "group": "basic",
      "defaultValue": 0.65,
      "min": 0,
      "max": 1,
      "step": 0.02
    },
    {
      "key": "saturation",
      "label": "模拟色度饱和",
      "type": "float",
      "group": "advanced",
      "defaultValue": 1.12,
      "min": 0.7,
      "max": 1.5,
      "step": 0.04
    },
    {
      "key": "animated",
      "label": "动态副载波相位",
      "type": "bool",
      "group": "dynamic",
      "isGroupToggle": true,
      "defaultValue": false
    }
  ],
  fragmentSource: displayAmigaCompositeFrag,
  isAnimated: o=>!!o.animated,
},
{
  "shaderId": "display_dmg_perfect",
  "label": "DMG 立体投影点阵屏 (perfect-retroshaders)",
  "stage": "display",
  "era": "early_90s",
  "yearLabel": "1989",
  "description": "参考 MIT sinedied/perfect-retroshaders (dmg-perfect)：深色像素在浅灰反光底板上投出真实斜向微阴影，还原双层液晶玻璃厚感",
  "defaultSampling": "nearest",
  "forceNearest": true,
  "params": [
    {
      "key": "paletteStyle",
      "label": "液晶底板型号",
      "type": "enum",
      "group": "basic",
      "defaultValue": "classic_dmg",
      "options": [
        {
          "value": "classic_dmg",
          "label": "DMG 经典豌豆绿 (1989)",
          "intValue": 0
        },
        {
          "value": "gb_pocket",
          "label": "Game Boy Pocket 银灰 (1996)",
          "intValue": 1
        },
        {
          "value": "warm_olive",
          "label": "日光暖橄榄底板",
          "intValue": 2
        }
      ]
    },
    {
      "key": "shadowDepth",
      "label": "像素物理投影深度",
      "type": "float",
      "group": "basic",
      "defaultValue": 0.62,
      "min": 0,
      "max": 0.85,
      "step": 0.02
    },
    {
      "key": "gridGap",
      "label": "像素亮间隙宽度",
      "type": "float",
      "group": "basic",
      "defaultValue": 0.16,
      "min": 0.05,
      "max": 0.35,
      "step": 0.01
    },
    {
      "key": "contrast",
      "label": "液晶对比度",
      "type": "float",
      "group": "advanced",
      "defaultValue": 1.12,
      "min": 0.8,
      "max": 1.5,
      "step": 0.02
    },
    {
      "key": "dither",
      "label": "Bayer 4×4 抖动",
      "type": "bool",
      "group": "basic",
      "defaultValue": true
    }
  ],
  fragmentSource: displayDmgPerfectFrag,
  resolveOutputSize: (inputW, inputH, sourceW, sourceH, _params, maxDim) =>
    resolveDisplayExpansion(inputW, inputH, sourceW, sourceH, 4, maxDim),
},
{
  "shaderId": "display_eink_screen",
  "label": "Kindle / E-Ink 电子墨水屏",
  "stage": "display",
  "era": "late_2000s",
  "yearLabel": "2007",
  "description": "16 阶电泳电子纸灰度、微胶囊哑光纸面肌理、暖光阅读灯色温与轻微翻页残影",
  "defaultSampling": "linear",
  "params": [
    {
      "key": "warmLight",
      "label": "阅读灯暖黄程度",
      "type": "float",
      "group": "basic",
      "defaultValue": 0.36,
      "min": 0,
      "max": 1,
      "step": 0.02
    },
    {
      "key": "ghosting",
      "label": "局部刷新翻页残影",
      "type": "float",
      "group": "basic",
      "defaultValue": 0.18,
      "min": 0,
      "max": 0.5,
      "step": 0.02
    },
    {
      "key": "paperGrain",
      "label": "微胶囊纸面颗粒",
      "type": "float",
      "group": "basic",
      "defaultValue": 0.38,
      "min": 0,
      "max": 0.6,
      "step": 0.02
    },
    {
      "key": "contrast",
      "label": "墨水反差",
      "type": "float",
      "group": "advanced",
      "defaultValue": 1.16,
      "min": 0.7,
      "max": 1.6,
      "step": 0.04
    },
    {
      "key": "dither",
      "label": "16 阶有序抖动",
      "type": "float",
      "group": "advanced",
      "defaultValue": 0.92,
      "min": 0,
      "max": 1.2,
      "step": 0.04
    }
  ],
  fragmentSource: displayEinkScreenFrag,
},
{
  "shaderId": "optics_vx1000_fisheye",
  "label": "90s 滑板鱼眼 (VX1000 Death Lens)",
  "stage": "optics",
  "era": "late_90s",
  "yearLabel": "1997",
  "description": "复刻 Sony VX1000 + Century MK1 鱼眼广角镜头：强烈桶形畸变、标志性四角黑色遮光罩与边缘紫绿光学色散",
  "defaultSampling": "linear",
  "params": [
    {
      "key": "distortion",
      "label": "鱼眼桶形畸变",
      "type": "float",
      "group": "basic",
      "defaultValue": 0.68,
      "min": 0.1,
      "max": 1.2,
      "step": 0.02
    },
    {
      "key": "zoom",
      "label": "镜头焦距画幅",
      "type": "float",
      "group": "basic",
      "defaultValue": 1.06,
      "min": 0.75,
      "max": 1.35,
      "step": 0.02
    },
    {
      "key": "hoodVignette",
      "label": "MK1 遮光罩黑角",
      "type": "float",
      "group": "basic",
      "defaultValue": 0.78,
      "min": 0,
      "max": 1,
      "step": 0.02
    },
    {
      "key": "chromatic",
      "label": "边缘光学色散",
      "type": "float",
      "group": "basic",
      "defaultValue": 0.58,
      "min": 0,
      "max": 1,
      "step": 0.02
    },
    {
      "key": "crispness",
      "label": "DV 边缘锐利感",
      "type": "float",
      "group": "advanced",
      "defaultValue": 0.32,
      "min": 0,
      "max": 0.8,
      "step": 0.04
    }
  ],
  fragmentSource: opticsVx1000FisheyeFrag,
},
{
  "shaderId": "camera_flir_thermal",
  "label": "FLIR 红外热成像仪",
  "stage": "sensor",
  "era": "mid_2000s",
  "yearLabel": "2002",
  "description": "经典微测辐射热计热成像：铁红（Ironbow）/ 白热 / 黑热 / 高对比彩虹热谱与中心测温十字准星",
  "defaultSampling": "linear",
  "params": [
    {
      "key": "palette",
      "label": "热谱伪彩色板",
      "type": "enum",
      "group": "basic",
      "defaultValue": "ironbow",
      "options": [
        {
          "value": "ironbow",
          "label": "Ironbow 铁红热谱（经典）",
          "intValue": 0
        },
        {
          "value": "white_hot",
          "label": "White-Hot 白热侦察",
          "intValue": 1
        },
        {
          "value": "rainbow_hc",
          "label": "Rainbow 高对比彩虹",
          "intValue": 2
        },
        {
          "value": "black_hot",
          "label": "Black-Hot 黑热反显",
          "intValue": 3
        }
      ]
    },
    {
      "key": "sensitivity",
      "label": "热敏增益反差",
      "type": "float",
      "group": "basic",
      "defaultValue": 1.25,
      "min": 0.6,
      "max": 2,
      "step": 0.05
    },
    {
      "key": "thermalGlow",
      "label": "红外热晕扩散",
      "type": "float",
      "group": "basic",
      "defaultValue": 0.42,
      "min": 0,
      "max": 0.8,
      "step": 0.02
    },
    {
      "key": "noise",
      "label": "传感器雪花噪点",
      "type": "float",
      "group": "advanced",
      "defaultValue": 0.18,
      "min": 0,
      "max": 0.4,
      "step": 0.02
    },
    {
      "key": "reticle",
      "label": "显示中心测温准星",
      "type": "bool",
      "group": "basic",
      "defaultValue": true
    },
    {
      "key": "animated",
      "label": "动态热敏噪点",
      "type": "bool",
      "group": "dynamic",
      "isGroupToggle": true,
      "defaultValue": false
    }
  ],
  fragmentSource: cameraFlirThermalFrag,
  isAnimated: o=>!!o.animated,
},
{
  "shaderId": "camera_nvg_goggles",
  "label": "军用微光夜视仪 (NVG)",
  "stage": "sensor",
  "era": "late_90s",
  "yearLabel": "1999",
  "description": "三代微光像增强管：双筒/单筒圆形目镜遮罩、P43 荧光绿 / 白磷夜视、高增益雪花闪烁与强光溢光",
  "defaultSampling": "linear",
  "params": [
    {
      "key": "tubePhosphor",
      "label": "像增强管荧光粉",
      "type": "enum",
      "group": "basic",
      "defaultValue": "p43_green",
      "options": [
        {
          "value": "p43_green",
          "label": "P43 经典军用荧光绿",
          "intValue": 0
        },
        {
          "value": "white_phosphor",
          "label": "三代白磷夜视 (WP)",
          "intValue": 1
        }
      ]
    },
    {
      "key": "maskStyle",
      "label": "目镜遮罩样式",
      "type": "enum",
      "group": "basic",
      "defaultValue": "dual",
      "options": [
        {
          "value": "dual",
          "label": "双筒夜视仪遮罩",
          "intValue": 0
        },
        {
          "value": "single",
          "label": "单筒圆形目镜",
          "intValue": 1
        },
        {
          "value": "full",
          "label": "全屏无遮罩",
          "intValue": 2
        }
      ]
    },
    {
      "key": "gain",
      "label": "微光增益倍数",
      "type": "float",
      "group": "basic",
      "defaultValue": 1.38,
      "min": 0.8,
      "max": 2.2,
      "step": 0.04
    },
    {
      "key": "noise",
      "label": "增强管闪烁噪点",
      "type": "float",
      "group": "basic",
      "defaultValue": 0.38,
      "min": 0,
      "max": 0.8,
      "step": 0.02
    },
    {
      "key": "halo",
      "label": "强光源溢光辉光",
      "type": "float",
      "group": "advanced",
      "defaultValue": 0.55,
      "min": 0,
      "max": 1,
      "step": 0.02
    },
    {
      "key": "animated",
      "label": "动态电子管雪花",
      "type": "bool",
      "group": "dynamic",
      "isGroupToggle": true,
      "defaultValue": false
    }
  ],
  fragmentSource: cameraNvgGogglesFrag,
  isAnimated: o=>!!o.animated,
},
{
  "shaderId": "optics_anaglyph_3d",
  "label": "红蓝 3D 立体眼镜 (Dubois)",
  "stage": "optics",
  "era": "early_90s",
  "yearLabel": "1988",
  "description": "基于 Eric Dubois 最小二乘优化矩阵：经典影院红青 3D 立体错位，在保证立体分离感的同时保留自然肤色",
  "defaultSampling": "linear",
  "params": [
    {
      "key": "anaglyphMode",
      "label": "立体滤色片模式",
      "type": "enum",
      "group": "basic",
      "defaultValue": "dubois",
      "options": [
        {
          "value": "dubois",
          "label": "Dubois 红青平衡（推荐）",
          "intValue": 0
        },
        {
          "value": "classic",
          "label": "经典纯红青分离",
          "intValue": 1
        },
        {
          "value": "amber_blue",
          "label": "ColorCode 琥珀蓝 3D",
          "intValue": 2
        }
      ]
    },
    {
      "key": "separation",
      "label": "左右眼视差距离",
      "type": "float",
      "group": "basic",
      "defaultValue": 0.012,
      "min": 0.002,
      "max": 0.035,
      "step": 0.001
    },
    {
      "key": "edgeBoost",
      "label": "前景亮部视差增强",
      "type": "float",
      "group": "advanced",
      "defaultValue": 0.45,
      "min": 0,
      "max": 1,
      "step": 0.05
    },
    {
      "key": "vignette",
      "label": "影院暗角",
      "type": "float",
      "group": "advanced",
      "defaultValue": 0.2,
      "min": 0,
      "max": 0.5,
      "step": 0.02
    }
  ],
  fragmentSource: opticsAnaglyph3dFrag,
},
{
  "shaderId": "optics_film_stocks",
  "label": "实验胶片库（红外 / Lomo 负冲 / 800T）",
  "stage": "optics",
  "era": "late_90s",
  "yearLabel": "1998",
  "description": "确定性经典实验胶卷发色模型：Kodak Aerochrome 红外洋红伪彩、Lomo 负冲（E-6→C-41）与 CineStill 800T 钨丝灯电影夜景",
  "defaultSampling": "linear",
  "params": [
    {
      "key": "stockMode",
      "label": "胶卷型号",
      "type": "enum",
      "group": "basic",
      "defaultValue": "aerochrome",
      "options": [
        {
          "value": "aerochrome",
          "label": "Kodak Aerochrome 红外伪彩",
          "intValue": 0
        },
        {
          "value": "cross_process",
          "label": "Lomo 负冲 (Cross-Process)",
          "intValue": 1
        },
        {
          "value": "cinestill_800t",
          "label": "CineStill 800T 钨丝夜景卷",
          "intValue": 2
        }
      ]
    },
    {
      "key": "intensity",
      "label": "胶片发色强度",
      "type": "float",
      "group": "basic",
      "defaultValue": 0.94,
      "min": 0,
      "max": 1,
      "step": 0.02
    },
    {
      "key": "grain",
      "label": "卤化银胶片颗粒",
      "type": "float",
      "group": "basic",
      "defaultValue": 0.36,
      "min": 0,
      "max": 0.8,
      "step": 0.02
    },
    {
      "key": "vignette",
      "label": "老镜头渐晕暗角",
      "type": "float",
      "group": "basic",
      "defaultValue": 0.34,
      "min": 0,
      "max": 0.8,
      "step": 0.02
    },
    {
      "key": "halation",
      "label": "800T 霓虹红晕溢出",
      "type": "float",
      "group": "advanced",
      "defaultValue": 0.62,
      "min": 0,
      "max": 1,
      "step": 0.02
    }
  ],
  fragmentSource: opticsFilmStocksFrag,
},
{
  "shaderId": "art_kuwahara_paint",
  "label": "Kuwahara 厚涂油画 / 动漫背景",
  "stage": "optics",
  "era": "mid_2000s",
  "yearLabel": "2004",
  "description": "经典 Kuwahara 边缘保持滤波：将照片与视频实时转化为干净利落的油画厚涂与手绘动漫背景笔触（无 AI 闪烁）",
  "defaultSampling": "linear",
  "params": [
    {
      "key": "radius",
      "label": "笔触涂抹半径",
      "type": "int",
      "group": "basic",
      "defaultValue": 4,
      "min": 2,
      "max": 6,
      "step": 1,
      "unit": "px"
    },
    {
      "key": "saturation",
      "label": "颜料饱和度",
      "type": "float",
      "group": "basic",
      "defaultValue": 1.22,
      "min": 0.8,
      "max": 1.6,
      "step": 0.04
    },
    {
      "key": "canvasTex",
      "label": "亚麻画布肌理",
      "type": "float",
      "group": "basic",
      "defaultValue": 0.22,
      "min": 0,
      "max": 0.5,
      "step": 0.02
    },
    {
      "key": "blend",
      "label": "绘画混合强度",
      "type": "float",
      "group": "advanced",
      "defaultValue": 1,
      "min": 0,
      "max": 1,
      "step": 0.05
    }
  ],
  fragmentSource: artKuwaharaPaintFrag,
},
{
  "shaderId": "art_xdog_sketch",
  "label": "XDoG 钢笔淡彩 / 漫画线稿",
  "stage": "sensor",
  "era": "early_90s",
  "yearLabel": "1994",
  "description": "Winnemöller 扩展高斯差分（XDoG）：干净锐利的钢笔素描、水彩淡彩线稿与黑白漫画网点渲染",
  "defaultSampling": "linear",
  "params": [
    {
      "key": "sketchStyle",
      "label": "手绘表现风格",
      "type": "enum",
      "group": "basic",
      "defaultValue": "watercolor_ink",
      "options": [
        {
          "value": "ink_paper",
          "label": "黑白钢笔素描",
          "intValue": 0
        },
        {
          "value": "watercolor_ink",
          "label": "钢笔淡彩水彩风",
          "intValue": 1
        },
        {
          "value": "manga_tone",
          "label": "日漫黑白网点稿",
          "intValue": 2
        }
      ]
    },
    {
      "key": "edgeGain",
      "label": "线条勾勒锐度",
      "type": "float",
      "group": "basic",
      "defaultValue": 1.45,
      "min": 0.5,
      "max": 3,
      "step": 0.05
    },
    {
      "key": "threshold",
      "label": "墨线留白阈值",
      "type": "float",
      "group": "basic",
      "defaultValue": 0.52,
      "min": 0.2,
      "max": 0.85,
      "step": 0.02
    },
    {
      "key": "washMix",
      "label": "水彩淡彩浓度",
      "type": "float",
      "group": "basic",
      "defaultValue": 0.72,
      "min": 0,
      "max": 1,
      "step": 0.04
    },
    {
      "key": "paperTone",
      "label": "素描纸泛黄暖度",
      "type": "float",
      "group": "advanced",
      "defaultValue": 0.55,
      "min": 0,
      "max": 1,
      "step": 0.04
    }
  ],
  fragmentSource: artXdogSketchFrag,
},
{
  "shaderId": "print_xerox_thermal",
  "label": "Xerox 碳粉复印机 / 热敏小票",
  "stage": "sensor",
  "era": "early_90s",
  "yearLabel": "1993",
  "description": "90 年代地下 Zine 影印机高反差碳粉飞墨与黑边，或一键切换为便利店热敏小票打印纸质感",
  "defaultSampling": "linear",
  "params": [
    {
      "key": "deviceMode",
      "label": "打印介质模式",
      "type": "enum",
      "group": "basic",
      "defaultValue": "xerox_zine",
      "options": [
        {
          "value": "xerox_zine",
          "label": "Xerox 90s 碳粉复印机",
          "intValue": 0
        },
        {
          "value": "thermal_receipt",
          "label": "便利店热敏小票打印机",
          "intValue": 1
        }
      ]
    },
    {
      "key": "exposure",
      "label": "碳粉曝光 / 显色深度",
      "type": "float",
      "group": "basic",
      "defaultValue": 0.48,
      "min": 0.2,
      "max": 0.85,
      "step": 0.02
    },
    {
      "key": "contrast",
      "label": "影印反差硬度",
      "type": "float",
      "group": "basic",
      "defaultValue": 2.35,
      "min": 1,
      "max": 4,
      "step": 0.05
    },
    {
      "key": "tonerNoise",
      "label": "飞墨噪点 / 热敏条纹",
      "type": "float",
      "group": "basic",
      "defaultValue": 0.55,
      "min": 0,
      "max": 1,
      "step": 0.04
    },
    {
      "key": "paperWear",
      "label": "纸边阴影与做旧暖度",
      "type": "float",
      "group": "advanced",
      "defaultValue": 0.52,
      "min": 0,
      "max": 1,
      "step": 0.04
    }
  ],
  fragmentSource: printXeroxThermalFrag,
}
];
