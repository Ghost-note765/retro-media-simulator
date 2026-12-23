import React from 'react';
import type { SamplePatternId } from '../engine/SampleImageGenerator';
import type { AppUpdateState } from '../hooks/useAppUpdate';
import { useCustomShaderPlugins } from '../hooks/useShaderDefinitions';
import { THEME_METAS, type ThemeMode } from '../hooks/useThemeMode';
import type { LayoutPreference, ResolvedLayout } from '../types/media';

interface MoreMenuProps {
  open: boolean;
  onToggleOpen: () => void;
  onClose: () => void;
  theme: ThemeMode;
  onSetTheme: (theme: ThemeMode) => void;
  preference: LayoutPreference;
  resolvedLayout: ResolvedLayout;
  isManual: boolean;
  onSetPreference: (pref: LayoutPreference) => void;
  onSelectSample: (pattern: SamplePatternId) => void;
  onOpenPluginManager: () => void;
  onOpenCredits: () => void;
  appUpdate: AppUpdateState;
}

const PREF_LABELS: Record<LayoutPreference, string> = {
  auto: '自动（推荐）',
  mobile: '手机',
  tablet: '平板',
  desktop: '桌面',
};

const RESOLVED_LABELS: Record<ResolvedLayout, string> = {
  'mobile-portrait': '手机竖屏',
  'mobile-landscape': '手机横屏',
  tablet: '平板两栏',
  desktop: '桌面三栏',
};

export const MoreMenu: React.FC<MoreMenuProps> = ({
  open,
  onToggleOpen,
  onClose,
  theme,
  onSetTheme,
  preference,
  resolvedLayout,
  isManual,
  onSetPreference,
  onSelectSample,
  onOpenPluginManager,
  onOpenCredits,
  appUpdate,
}) => {
  const activeThemeMeta = THEME_METAS.find((t) => t.id === theme) ?? THEME_METAS[2];
  const customPlugins = useCustomShaderPlugins();

  const updateStatusLabel =
    appUpdate.status === 'checking'
      ? '检查中…'
      : appUpdate.status === 'updating'
        ? '正在同步…'
        : appUpdate.status === 'update_available'
          ? `可更新 (${appUpdate.remoteVersion ?? '新版'})`
          : appUpdate.status === 'up_to_date'
            ? '已是最新'
            : appUpdate.status === 'offline'
              ? '离线运行中'
              : appUpdate.status === 'native'
                ? '本地离线 APK'
                : appUpdate.status === 'dev'
                  ? '开发模式'
                  : 'PWA 自动同步';

  return (
    <div className="more-menu-wrap">
      <button
        type="button"
        className={`top-btn icon-only more-trigger ${open ? 'active' : ''}`}
        onClick={onToggleOpen}
        aria-label="更多设置与主题布局切换"
        title="主题皮肤 / 布局切换 / 素材 / 快捷键"
      >
        ⋯
        {(isManual || appUpdate.updateAvailable) && (
          <span
            className={`manual-dot ${appUpdate.updateAvailable ? 'update-ready' : ''}`}
            aria-label={appUpdate.updateAvailable ? '有新版本可同步更新' : '当前为手动布局'}
          />
        )}
      </button>

      {open && (
        <>
          <div className="menu-clickaway" onClick={onClose} />
          <div className="floating-popover more-popover" role="menu">
            {/* Three historical UI guide themes */}
            <div className="more-section">
              <div className="more-section-title">
                <span>界面主题（向导复刻）</span>
                <span className="more-sub-badge">{activeThemeMeta.label}</span>
              </div>

              <div className="theme-picker-grid">
                {THEME_METAS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    className={`theme-chip ${theme === t.id ? 'active' : ''}`}
                    onClick={() => onSetTheme(t.id)}
                  >
                    <span
                      className="theme-swatch"
                      style={{
                        backgroundColor: t.swatchBg,
                        borderColor: t.swatchAccent,
                      }}
                    >
                      <span
                        className="theme-swatch-dot"
                        style={{ backgroundColor: t.swatchAccent }}
                      />
                    </span>
                    <span className="theme-chip-label">{t.shortLabel}</span>
                  </button>
                ))}
              </div>
              <div className="theme-guide-caption">参考：{activeThemeMeta.guideRef}</div>
            </div>

            {/* Responsive Layout Mode */}
            <div className="more-section">
              <div className="more-section-title">
                <span>界面布局</span>
                <span className="more-sub-badge">{RESOLVED_LABELS[resolvedLayout]}</span>
              </div>

              {isManual && (
                <div className="manual-override-banner">
                  <span>当前为手动：{PREF_LABELS[preference]}</span>
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => {
                      onSetPreference('auto');
                      onClose();
                    }}
                  >
                    恢复自动
                  </button>
                </div>
              )}

              <div className="seg-group full-width">
                {(['auto', 'mobile', 'tablet', 'desktop'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    className={`seg-btn ${preference === mode ? 'active' : ''}`}
                    onClick={() => {
                      onSetPreference(mode);
                      onClose();
                    }}
                  >
                    {mode === 'auto' ? '自动' : PREF_LABELS[mode]}
                  </button>
                ))}
              </div>
            </div>

            <div className="more-section">
              <div className="more-section-title">内置测试素材</div>
              <div className="more-btn-row">
                <button
                  type="button"
                  className="mini-btn"
                  onClick={() => {
                    onSelectSample('retro_calibration');
                    onClose();
                  }}
                >
                  测试卡
                </button>
                <button
                  type="button"
                  className="mini-btn"
                  onClick={() => {
                    onSelectSample('pixel_arcade');
                    onClose();
                  }}
                >
                  像素图
                </button>
                <button
                  type="button"
                  className="mini-btn"
                  onClick={() => {
                    onSelectSample('motion_demo');
                    onClose();
                  }}
                >
                  动态演示
                </button>
              </div>
            </div>

            <div className="more-section">
              <div className="more-section-title">
                <span>扩展接口（GLSL 滤镜插件）</span>
                <span className="more-sub-badge">已装 {customPlugins.length}</span>
              </div>
              <button
                type="button"
                className="mini-btn full-width-btn"
                onClick={() => {
                  onClose();
                  onOpenPluginManager();
                }}
              >
                + 管理 / 热加载自定义滤镜插件…
              </button>
            </div>

            <div className="more-section">
              <div className="more-section-title">桌面快捷键</div>
              <div className="shortcut-grid">
                <span><kbd>Space</kbd> 按住对比</span>
                <span><kbd>1</kbd>–<kbd>4</kbd> / <kbd>F</kbd> 缩放</span>
                <span><kbd>[</kbd> <kbd>]</kbd> 切换节点</span>
                <span><kbd>⌘/Ctrl</kbd>+<kbd>Z</kbd> 撤销</span>
                <span><kbd>⌘/Ctrl</kbd>+<kbd>E</kbd> 导出</span>
              </div>
            </div>

            <div className="more-section about-section">
              <div className="more-section-title">
                <span>版本与同步更新</span>
                <span className="more-sub-badge">{updateStatusLabel}</span>
              </div>
              <div className="update-row">
                <code className="version-code">v{appUpdate.currentVersion}</code>
                {appUpdate.updateAvailable ? (
                  <button
                    type="button"
                    className="primary-mini-btn"
                    disabled={appUpdate.status === 'updating'}
                    onClick={() => void appUpdate.applyUpdate()}
                  >
                    立即同步更新
                  </button>
                ) : (
                  <button
                    type="button"
                    className="mini-btn"
                    disabled={appUpdate.status === 'checking'}
                    onClick={() => void appUpdate.checkForUpdates()}
                  >
                    检查更新
                  </button>
                )}
              </div>
              <p className="about-text">
                100% 本地 WebGL2 确定性渲染，零生成式 AI。云端覆传新 dist/ 后，重返应用自动检测并提示同步，本地预设与插件自动保留。
              </p>
              <button
                type="button"
                className="mini-btn full-width-btn"
                onClick={() => {
                  onClose();
                  onOpenCredits();
                }}
              >
                查看算法、着色器与 UI 规范引用来源
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
