import React from 'react';
import creditsData from '../data/credits.json';

interface CreditLink {
  label: string;
  url: string;
}

interface ShaderCreditItem {
  name: string;
  file: string;
  source: string;
  note: string;
  links?: CreditLink[];
}

interface UiGuideCreditItem {
  theme: string;
  source: string;
  links?: CreditLink[];
}

interface CreditsModalProps {
  open: boolean;
  onClose: () => void;
}

const SHADER_CREDITS = creditsData.shaders as ShaderCreditItem[];
const UI_GUIDE_CREDITS = creditsData.uiGuides as UiGuideCreditItem[];
const STACK_CREDITS = creditsData.stack as CreditLink[];

export const CreditsModal: React.FC<CreditsModalProps> = ({ open, onClose }) => {
  if (!open) return null;

  return (
    <div className="modal-backdrop credits-modal-backdrop" onClick={onClose}>
      <div className="plugin-modal-card credits-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-modal-header">
          <div>
            <h3>引用来源与开源致谢</h3>
            <span className="plugin-header-sub">
              点击任意来源标签即可直接打开对应 GitHub 仓库或历史规范档案
            </span>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭引用声明">
            ×
          </button>
        </div>

        <div className="plugin-modal-body">
          <div className="plugin-section">
            <div className="plugin-section-head">
              <span>一、着色器与影像处理算法来源（可点击访问）</span>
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
                  {item.links && item.links.length > 0 && (
                    <div className="credits-links">
                      {item.links.map((lk) => (
                        <a
                          key={lk.url + lk.label}
                          className="credits-link-chip"
                          href={lk.url}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {lk.label}
                          <span className="credits-link-arrow">↗</span>
                        </a>
                      ))}
                    </div>
                  )}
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
                  {item.links && item.links.length > 0 && (
                    <div className="credits-links">
                      {item.links.map((lk) => (
                        <a
                          key={lk.url + lk.label}
                          className="credits-link-chip"
                          href={lk.url}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {lk.label}
                          <span className="credits-link-arrow">↗</span>
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="plugin-section">
            <div className="plugin-section-head">
              <span>三、基础开源框架</span>
            </div>
            <div className="credits-stack-pills">
              {STACK_CREDITS.map((item) => (
                <a
                  key={item.url}
                  className="plugin-tag credits-stack-link"
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {item.label} ↗
                </a>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
