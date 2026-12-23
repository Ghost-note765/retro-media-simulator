import React from 'react';

interface CreditsModalProps {
  open: boolean;
  onClose: () => void;
}

const SHADER_CREDITS = [
  {
    name: 'CRT Lottes 显像管',
    file: 'display_crt_lottes.frag',
    source: 'Tim Lottes CRT-Lottes (Public Domain) · 移植自 legacy_shaders/crt_lottes.gdshader',
    note: '扫描线高斯衰减、4 种荧光点阵掩膜、曲率变形与亮部扩散，并解耦可选动态闪烁光带。',
  },
  {
    name: 'LCD RGB 子像素屏 & GB DMG 四阶绿屏',
    file: 'display_lcd_rgb.frag / display_dmg_gb.frag',
    source: '移植自既有原型 legacy_shaders/preview_filters.gdshader',
    note: 'RGB 三色子像素条纹、fwidth 抗摩尔纹衰减与 Game Boy 经典四阶点阵模型。',
  },
  {
    name: 'LCD3x 整数像素屏',
    file: 'display_lcd3x.frag',
    source: 'libretro / RetroArch lcd3x.slang (Gigaherz, Public Domain)',
    note: '严格 3× 整数倍子像素排布与扫描线权重，另补充硬边离散像素格模式。',
  },
  {
    name: 'GBA 实机液晶屏',
    file: 'display_gba_lcd.frag',
    source: '自研物理反射式 legacy_shaders/gba_lcd_display.frag · libretro vba-color.slang (Public Domain)',
    note: '双模式共存：物理反射式圆角/反光阴影/磨砂液晶模型与经典 VBA 色域矩阵。',
  },
  {
    name: 'Sharp Bilinear 锐利降采',
    file: 'downsample.frag',
    source: 'libretro sharp-bilinear.slang (Themaister / rsn8887, Public Domain)',
    note: '在保持最近邻锐利边缘的同时抑制非整数缩放闪烁。',
  },
  {
    name: '模拟信号、仿色与光学模块',
    file: 'ntsc_composite / quantize_dither / jpeg_mpeg / optics / temporal / GifEncoder',
    source: '公开经典图形学与广播信号算法（本地确定性实现）',
    note: 'Rec.601 / NTSC YIQ 色彩与带宽滤波、Bayer 4×4/8×8、Floyd-Steinberg 误差扩散、GIF89a LZW 编码，零生成式 AI。',
  },
];

const UI_GUIDE_CREDITS = [
  {
    theme: '白金模式 (Platinum)',
    source: 'Apple Mac OS 8 Human Interface Guidelines (1997) · NeXT OpenStep User Interface Guidelines (1996)',
  },
  {
    theme: '暖米模式 (Warm Studio)',
    source: 'Silicon Graphics SGI Indigo Magic User Interface Guidelines (1996) · Palm OS UI Guidelines (2003)',
  },
  {
    theme: '深夜模式 (Brushed Black Metal)',
    source: 'Apple Human Interface Guidelines / Mac OS X Pro HUD (2009) · 广电暗房监视器机架工业规范',
  },
  {
    theme: '历史规范文献索引',
    source: 'Marcin Wichary 整理的 UI Style Guides 历史档案合集',
  },
];

const STACK_CREDITS = [
  'React 19 (MIT License)',
  'Vite 6 & TypeScript (MIT License)',
  'Capacitor Android / Filesystem / Share / App (MIT License)',
];

export const CreditsModal: React.FC<CreditsModalProps> = ({ open, onClose }) => {
  if (!open) return null;

  return (
    <div className="modal-backdrop credits-modal-backdrop" onClick={onClose}>
      <div className="plugin-modal-card credits-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-modal-header">
          <div>
            <h3>引用来源与开源致谢</h3>
            <span className="plugin-header-sub">
              本地确定性算法、既有着色器移植与历史界面规范出处声明
            </span>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭引用声明">
            ×
          </button>
        </div>

        <div className="plugin-modal-body">
          <div className="plugin-section">
            <div className="plugin-section-head">
              <span>一、着色器与影像处理算法来源</span>
            </div>
            <div className="credits-list">
              {SHADER_CREDITS.map((item) => (
                <div key={item.name} className="credits-item">
                  <div className="credits-item-top">
                    <strong>{item.name}</strong>
                    <code>{item.file}</code>
                  </div>
                  <div className="credits-source">{item.source}</div>
                  <div className="credits-note">{item.note}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="plugin-section">
            <div className="plugin-section-head">
              <span>二、历史界面设计规范参考</span>
            </div>
            <div className="credits-list">
              {UI_GUIDE_CREDITS.map((item) => (
                <div key={item.theme} className="credits-item compact">
                  <strong>{item.theme}</strong>
                  <div className="credits-source">{item.source}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="plugin-section">
            <div className="plugin-section-head">
              <span>三、基础开源框架</span>
            </div>
            <div className="credits-stack-pills">
              {STACK_CREDITS.map((s) => (
                <span key={s} className="plugin-tag">
                  {s}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
