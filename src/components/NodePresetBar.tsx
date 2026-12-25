import React, { useEffect, useState } from 'react';
import type { FilterNodeConfig, ParamValue, ShaderDefinition } from '../types/pipeline';

interface NodePresetEntry {
  id: string;
  name: string;
  savedAt: number;
  params: Record<string, ParamValue>;
}

const NP_STORAGE_KEY = 'retro_media_sim_node_presets_v1';

function loadAllNodePresets(): Record<string, NodePresetEntry[]> {
  try {
    const raw = localStorage.getItem(NP_STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : {};
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, NodePresetEntry[]>) : {};
  } catch {
    return {};
  }
}

function saveAllNodePresets(map: Record<string, NodePresetEntry[]>): void {
  try {
    localStorage.setItem(NP_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

interface NodePresetBarProps {
  node: FilterNodeConfig;
  shaderDef: ShaderDefinition;
  onApplyNodeParams?: (nodeId: string, params: Record<string, ParamValue>) => void;
}

export const NodePresetBar: React.FC<NodePresetBarProps> = ({
  node,
  shaderDef,
  onApplyNodeParams,
}) => {
  const [store, setStore] = useState<Record<string, NodePresetEntry[]>>(() => loadAllNodePresets());
  const [adding, setAdding] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [activeId, setActiveId] = useState<string | null>(null);
  const [toast, setToast] = useState('');

  const list = Array.isArray(store[node.shaderId]) ? store[node.shaderId] : [];

  useEffect(() => {
    setAdding(false);
    setDraftName('');
    setActiveId(null);
    setToast('');
  }, [node.id, node.shaderId]);

  const flash = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((prev) => (prev === msg ? '' : prev)), 1800);
  };

  const handleSave = () => {
    const cleanName =
      draftName.trim() || `${(shaderDef.label || node.label).slice(0, 8)} 预设 #${list.length + 1}`;
    const entry: NodePresetEntry = {
      id: `np_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName,
      savedAt: Date.now(),
      params: JSON.parse(JSON.stringify(node.params || {})) as Record<string, ParamValue>,
    };
    const next = { ...store, [node.shaderId]: [entry, ...list] };
    setStore(next);
    saveAllNodePresets(next);
    setActiveId(entry.id);
    setAdding(false);
    setDraftName('');
    flash(`已保存「${cleanName}」`);
  };

  const handleApply = (item: NodePresetEntry) => {
    if (!onApplyNodeParams) return;
    onApplyNodeParams(node.id, item.params);
    setActiveId(item.id);
    flash(`已套用「${item.name}」`);
  };

  const handleOverwrite = (item: NodePresetEntry) => {
    const updated = list.map((x) =>
      x.id === item.id
        ? {
            ...x,
            savedAt: Date.now(),
            params: JSON.parse(JSON.stringify(node.params || {})) as Record<string, ParamValue>,
          }
        : x
    );
    const next = { ...store, [node.shaderId]: updated };
    setStore(next);
    saveAllNodePresets(next);
    setActiveId(item.id);
    flash(`已覆盖更新「${item.name}」`);
  };

  const handleDelete = (item: NodePresetEntry) => {
    const updated = list.filter((x) => x.id !== item.id);
    const next = { ...store, [node.shaderId]: updated };
    setStore(next);
    saveAllNodePresets(next);
    if (activeId === item.id) setActiveId(null);
    flash(`已删除「${item.name}」`);
  };

  return (
    <div className="node-preset-box">
      <div className="node-preset-head">
        <div className="node-preset-title">
          <span>单节点预设</span>
          <span className="node-preset-count">{list.length} 个</span>
          {toast && <span className="node-preset-toast">{toast}</span>}
        </div>
        <button
          type="button"
          className="mini-btn"
          onClick={() => {
            setAdding((v) => !v);
            setDraftName('');
          }}
        >
          {adding ? '取消' : '+ 保存当前参数'}
        </button>
      </div>

      {adding && (
        <div className="node-preset-form">
          <input
            type="text"
            className="node-preset-input"
            autoFocus
            placeholder="输入该滤镜预设名（如：轻度 / 夜景）"
            value={draftName}
            onChange={(e) => setDraftName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleSave();
              if (e.key === 'Escape') setAdding(false);
            }}
          />
          <button type="button" className="primary-mini-btn" onClick={handleSave}>
            保存
          </button>
        </div>
      )}

      {list.length > 0 ? (
        <div className="node-preset-chips">
          {list.map((item) => (
            <div
              key={item.id}
              className={`node-preset-chip${activeId === item.id ? ' active' : ''}`}
            >
              <button
                type="button"
                className="node-preset-apply"
                title="应用此单节点预设到当前滤镜"
                onClick={() => handleApply(item)}
              >
                {item.name}
              </button>
              <button
                type="button"
                className="node-preset-act"
                title="用当前滑块参数覆盖更新此预设"
                onClick={() => handleOverwrite(item)}
              >
                ↻
              </button>
              <button
                type="button"
                className="node-preset-act del"
                title="删除此节点预设"
                onClick={() => handleDelete(item)}
              >
                ×
              </button>
            </div>
          ))}
        </div>
      ) : (
        !adding && (
          <div className="node-preset-empty">
            可为当前单个滤镜保存多个常用调参组合，互不影响其他节点。
          </div>
        )
      )}
    </div>
  );
};
