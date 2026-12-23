import React, { useRef, useState } from 'react';
import {
  exportSamplePluginTemplate,
  registerCustomShaderPlugin,
  unregisterCustomShaderPlugin,
} from '../engine/ShaderRegistry';
import { useCustomShaderPlugins } from '../hooks/useShaderDefinitions';
import {
  ERA_SHORT_LABELS,
  STAGE_LABELS,
  type CustomShaderPlugin,
} from '../types/pipeline';

interface PluginManagerModalProps {
  open: boolean;
  onClose: () => void;
  onAddNode: (shaderId: string) => void;
}

export const PluginManagerModal: React.FC<PluginManagerModalProps> = ({
  open,
  onClose,
  onAddNode,
}) => {
  const customPlugins = useCustomShaderPlugins();
  const [jsonText, setJsonText] = useState('');
  const [status, setStatus] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [showSdkHint, setShowSdkHint] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  const installFromText = (raw: string) => {
    setStatus(null);
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (err) {
      setStatus({
        kind: 'error',
        text: `JSON 解析失败: ${err instanceof Error ? err.message : String(err)}`,
      });
      return;
    }

    const list = Array.isArray(parsed) ? parsed : [parsed];
    const okNames: string[] = [];
    for (const item of list) {
      const res = registerCustomShaderPlugin(item);
      if (!res.ok) {
        setStatus({ kind: 'error', text: res.message });
        return;
      }
      okNames.push(res.shaderId ?? 'plugin');
    }

    setStatus({
      kind: 'ok',
      text: `成功热加载 ${okNames.length} 个滤镜插件：${okNames.join(', ')}（已持久保存，可直接添加至处理链）`,
    });
  };

  const handleLoadTemplate = () => {
    const sample = exportSamplePluginTemplate();
    setJsonText(JSON.stringify(sample, null, 2));
    setStatus({
      kind: 'ok',
      text: '已载入「单色磷光监视器」插件模板，点「编译并安装插件」即可立生效。',
    });
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    file.text().then((text) => {
      setJsonText(text);
      installFromText(text);
    });
    e.target.value = '';
  };

  const handleExportPlugin = (plugin: CustomShaderPlugin) => {
    const blob = new Blob([JSON.stringify(plugin, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${plugin.shaderId}.retro-plugin.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="modal-backdrop plugin-modal-backdrop" onClick={onClose}>
      <div className="plugin-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-modal-header">
          <div>
            <h3>滤镜插件扩展（GLSL ES 3.00 热加载）</h3>
            <span className="plugin-header-sub">
              本地 WebGL2 编译预检 · 自动生成参数 UI · 零重启热插拔
            </span>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭插件管理">
            ×
          </button>
        </div>

        <div className="plugin-modal-body">
          {/* Installed custom plugins */}
          <div className="plugin-section">
            <div className="plugin-section-head">
              <span>已安装扩展滤镜 ({customPlugins.length})</span>
              <div className="plugin-head-actions">
                <button
                  type="button"
                  className="mini-btn"
                  onClick={() => fileInputRef.current?.click()}
                >
                  导入 .json 插件
                </button>
                <button type="button" className="mini-btn" onClick={handleLoadTemplate}>
                  载入示例模板
                </button>
              </div>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              hidden
              onChange={handleFileChange}
            />

            {customPlugins.length === 0 ? (
              <div className="plugin-empty-box">
                尚未安装第三方滤镜插件。可点「载入示例模板」体验一键热加载，或导入自写 GLSL 插件包。
              </div>
            ) : (
              <div className="plugin-installed-list">
                {customPlugins.map((plugin) => (
                  <div key={plugin.shaderId} className="plugin-installed-row">
                    <div className="plugin-installed-meta">
                      <div className="plugin-installed-title">
                        <strong>{plugin.label}</strong>
                        <span className="plugin-tag">{STAGE_LABELS[plugin.stage]}</span>
                        {plugin.era && (
                          <span className="plugin-tag era">
                            {plugin.yearLabel || ERA_SHORT_LABELS[plugin.era]}
                          </span>
                        )}
                      </div>
                      <div className="plugin-installed-desc">
                        <code>{plugin.shaderId}</code> · {plugin.description}
                      </div>
                    </div>
                    <div className="plugin-row-btns">
                      <button
                        type="button"
                        className="primary-mini-btn"
                        onClick={() => {
                          onAddNode(plugin.shaderId);
                          onClose();
                        }}
                      >
                        + 加到链路
                      </button>
                      <button
                        type="button"
                        className="mini-btn"
                        onClick={() => setJsonText(JSON.stringify(plugin, null, 2))}
                      >
                        编辑
                      </button>
                      <button
                        type="button"
                        className="mini-btn"
                        onClick={() => handleExportPlugin(plugin)}
                      >
                        导出
                      </button>
                      <button
                        type="button"
                        className="mini-btn danger"
                        onClick={() => {
                          unregisterCustomShaderPlugin(plugin.shaderId);
                          setStatus({ kind: 'ok', text: `已卸载插件 ${plugin.shaderId}` });
                        }}
                      >
                        卸载
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Inline JSON / GLSL editor & compiler */}
          <div className="plugin-section">
            <div className="plugin-section-head">
              <span>粘贴 / 编辑插件 JSON（单插件或数组）</span>
              <button
                type="button"
                className="link-btn"
                onClick={() => setShowSdkHint((v) => !v)}
              >
                {showSdkHint ? '收起 Uniform 协议' : '查看 Uniform 与 JS API 协议'}
              </button>
            </div>

            {showSdkHint && (
              <div className="plugin-sdk-hint">
                <div>
                  <strong>标准 Uniform：</strong>
                  <code>uTex</code> (sampler2D)、<code>uInputSize</code> (vec2)、
                  <code>uOutputSize</code> (vec2)、<code>uTime</code> (float)、输入 UV <code>in vec2 vUv;</code>。
                </div>
                <div>
                  <strong>参数映射：</strong>
                  <code>params</code> 中 <code>key: &quot;scanline&quot;</code> 自动绑定至 <code>uScanline</code>（首字母大写，支持 float/int/bool/enum/color）。
                </div>
                <div>
                  <strong>全局 JS API：</strong>
                  <code>window.RetroMediaSim.registerShaderPlugin(plugin)</code> /{' '}
                  <code>registerCpuPassPlugin(pass)</code>。
                </div>
              </div>
            )}

            <textarea
              className="plugin-json-editor"
              rows={10}
              spellCheck={false}
              placeholder='粘贴自定义滤镜插件 JSON（或点上方「载入示例模板」查看完整结构）…'
              value={jsonText}
              onChange={(e) => setJsonText(e.target.value)}
            />

            {status && (
              <pre className={`plugin-status-box kind-${status.kind}`}>{status.text}</pre>
            )}

            <div className="form-row-end">
              {jsonText && (
                <button
                  type="button"
                  className="mini-btn"
                  onClick={() => {
                    setJsonText('');
                    setStatus(null);
                  }}
                >
                  清空输入
                </button>
              )}
              <button
                type="button"
                className="primary-mini-btn"
                disabled={!jsonText.trim()}
                onClick={() => installFromText(jsonText)}
              >
                编译校验并安装插件
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
