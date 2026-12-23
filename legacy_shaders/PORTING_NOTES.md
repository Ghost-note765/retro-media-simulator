# Legacy Shader 移植对照说明（Godot 4 -> WebGL2 GLSL ES 3.00）

本目录保存原始 `.gdshader` / `.frag` 参考源码，供逐项核验等价移植与参数解耦。

## 1. `crt_lottes.gdshader` -> `src/shaders/display/display_crt_lottes.frag` + `src/shaders/color/grade_color_matrix.frag`

| 项目 | 原始 Godot 4 实现 | WebGL2 GLSL ES 3.00 移植处理 | 说明 |
|---|---|---|---|
| 坐标约定 | `UV` 左上 `(0,0)`、`FRAGCOORD.y` 向下递增 | 所有离屏 FBO Pass 保持左上 `(0,0)` 与 `gl_FragCoord.y` 向下递增一致，仅最终屏幕 Blit 翻转 Y | `shadow_mask` 1/2/3/4 荧光点阵排列与原版逐像素一致 |
| `source_size` | 固定 uniform `vec2(296, 192)` | 默认自动读取上游 `uInputSize`，亦支持 `useCustomSourceSize` 手动指定虚拟扫描线数 | 便于验证降采节点在 CRT 前/后的真实差异 |
| `hard_bloom_pix`, `hard_bloom_scan`, `shape` | 原文件声明但 `fragment()` 从未引用 | 剔除无效死参数 | 避免 UI 出现拖动无效的假滑块 |
| `glow_flicker_enabled` 及动态参数 | `flicker_strength` / `scanbar_strength` / `scanbar_speed` / `halation_strength` 使用 `TIME` | 完整保留并映射 `uTime`，默认关闭（静态模式），开启后引擎自动切入 60fps 动画循环 | 满足“重复/扩展功能提供选项” |
| `apply_color_grade()` | 耦合在 CRT 片段末尾 | **解耦**为独立节点 `grade_color_matrix.frag`（默认全归零中性，附色卡选项） | 严格遵守开发红线 #2（无默认泛黄）与 #5（物理参数解耦） |

## 2. `preview_filters.gdshader` -> 拆分多节点 / 模式选项

| 原 `preset` | 移植目标 | 改造与增强点 |
|---|---|---|
| `preset == 2`（LCD RGB） | `src/shaders/display/display_lcd_rgb.frag` | 完整保留 `rgb_lcd_mask` 与 `fwidth(pixel)` 抗摩尔纹衰减；将硬编码 `0.24` 条纹强度与 `0.68` 行暗度暴露为可调 Uniform `uStripeStrength` / `uRowDarkness`，并加入 `uAntiMoire` 开关 |
| `preset == 3`（VBA GBA 矩阵） | `src/shaders/display/display_gba_lcd.frag`（`mode: vba_matrix`） | 与自研反射式 GBA LCD 作为同一节点的模式选项共存，用户可一键切换 |
| `preset == 4`（GB DMG 4 色绿） | `src/shaders/display/display_dmg_gb.frag` | 保留原 4 阶经典绿调映射，增加可选点阵网格与色阶微调 |
| `preset == 5`（Sharp Bilinear） | `src/shaders/spatial/downsample.frag`（`filterMode: sharp_bilinear`） | 与 `nearest` / `linear` 并列作为空间降采滤波模式选项 |
| `preset == 6`（简易扫描线） | 保留逻辑参考，由 `display_crt_lottes` 与 `display_lcd_rgb` 完整覆盖 | — |

## 3. `gba_lcd_display.frag` -> `src/shaders/display/display_gba_lcd.frag`（`mode: reflective`）

- 完整保留自研反射式液晶物理模型：`GBA_GAMUT` 串扰矩阵、`cellTransmit`（含奇数行变暗 `uLineDim` 与漏光 `uLeak`）、3×3 高斯 `halo`、面积守恒圆角像素与 RGB 子像素条纹 `roundedBox` / `roundedBoxArea`、入射角反射阴影 `uShadowOffset`、塑料磨砂 `uFrost` 与颗粒 `hash12`。
- 坐标系修正：原版按底向上 UV 编写的顶光渐变 `uvY = 1.0 - inputUV.y`、顶部高光斑 `vec2(0.3, 0.85)` 及顶部边框阴影 `(uLcdSize.y - p.y) * 0.6`，在左上 `(0,0)` 统一 FBO 空间中已对应修正为顶部高光 `vec2(0.3, 0.15)` 与顶部边框阴影 `p.y * 0.6`，光照方向物理一致。

## 4. `lcd3x.slang` -> `src/shaders/display/display_lcd3x.frag`

- 源自 `libretro/slang-shaders/handheld/shaders/lcd3x.slang`（Gigaherz, Public Domain）。
- 严格保留 `brighten_scanlines` 与 `brighten_lcd` 参数及 3× 整数子像素排布；在渲染管线中强制 `sampling: 'nearest'` 并输出 3× 整数尺寸 FBO，确保 200%/300% 缩放边缘绝对锐利。
