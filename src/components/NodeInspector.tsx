import React, { useEffect, useState } from 'react';
import { SHADER_DEF_MAP } from '../engine/ShaderRegistry';
import { useShaderDefinitions } from '../hooks/useShaderDefinitions';
import { NodePresetBar } from './NodePresetBar';
import type {
  FilterNodeConfig,
  ParamGroup,
  ParamSpec,
  ParamValue,
  SamplingMode,
} from '../types/pipeline';

interface NodeInspectorProps {
  nodes: FilterNodeConfig[];
  selectedNodeId: string | null;
  showNodePills?: boolean;
  onSelectNode: (id: string) => void;
  onBeginParamEdit: () => void;
  onCommitParamEdit: () => void;
  onUpdateParam: (nodeId: string, key: string, value: ParamValue, recordImmediately?: boolean) => void;
  onUpdateNodeOpacity?: (nodeId: string, opacity: number, recordImmediately?: boolean) => void;
  globalMix?: number;
  onChangeGlobalMix?: (mix: number) => void;
  onSetSampling: (nodeId: string, sampling: SamplingMode) => void;
  onResetParams: (nodeId: string) => void;
  onApplyNodeParams?: (nodeId: string, params: Record<string, ParamValue>) => void;
  onSliderDraggingChange?: (dragging: boolean) => void;
}

function isParamVisible(spec: ParamSpec, params: Record<string, ParamValue>): boolean {
  if (!spec.visibleWhen) return true;
  const val = params[spec.visibleWhen.key];
  if (spec.visibleWhen.equals !== undefined && val !== spec.visibleWhen.equals) {
    return false;
  }
  if (spec.visibleWhen.notEquals !== undefined && val === spec.visibleWhen.notEquals) {
    return false;
  }
  return true;
}

export const NodeInspector: React.FC<NodeInspectorProps> = ({
  nodes,
  selectedNodeId,
  showNodePills = false,
  onSelectNode,
  onBeginParamEdit,
  onCommitParamEdit,
  onUpdateParam,
  onUpdateNodeOpacity,
  globalMix = 1.0,
  onChangeGlobalMix,
  onSetSampling,
  onResetParams,
  onApplyNodeParams,
  onSliderDraggingChange,
}) => {
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [dynamicOpen, setDynamicOpen] = useState(false);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  // Subscribe to runtime shader plugin updates so edited custom shaders refresh immediately
  useShaderDefinitions();

  const node = nodes.find((n) => n.id === selectedNodeId) ?? nodes[0] ?? null;

  // Reset accordion fold state cleanly when switching selected node
  useEffect(() => {
    setAdvancedOpen(false);
    setDynamicOpen(false);
    setEditingKey(null);
  }, [node?.id]);

  if (!node) {
    return <div className="empty-hint">未选中节点。请先添加节点或从预设库载入。</div>;
  }

  const def = SHADER_DEF_MAP.get(node.shaderId);
  if (!def) {
    return <div className="empty-hint">未知着色器：{node.shaderId}</div>;
  }

  const getGroup = (p: ParamSpec): ParamGroup => p.group ?? 'basic';
  const basicParams = def.params.filter((p) => getGroup(p) === 'basic' && isParamVisible(p, node.params));
  const advancedParams = def.params.filter((p) => getGroup(p) === 'advanced' && isParamVisible(p, node.params));

  const dynamicAll = def.params.filter((p) => getGroup(p) === 'dynamic');
  const dynamicToggleSpec = dynamicAll.find((p) => p.isGroupToggle) ?? null;
  const dynamicSubParams = dynamicAll.filter(
    (p) => !p.isGroupToggle && isParamVisible(p, node.params)
  );
  const dynamicEnabled = dynamicToggleSpec
    ? Boolean(node.params[dynamicToggleSpec.key] ?? dynamicToggleSpec.defaultValue)
    : false;

  const commitInlineNumeric = (spec: ParamSpec) => {
    setEditingKey(null);
    const parsed =
      spec.type === 'int' ? Number.parseInt(editingText, 10) : Number.parseFloat(editingText);
    if (Number.isNaN(parsed)) return;
    const min = spec.min ?? -Infinity;
    const max = spec.max ?? Infinity;
    const clamped = Math.max(min, Math.min(max, parsed));
    onUpdateParam(node.id, spec.key, clamped, true);
  };

  const renderControl = (spec: ParamSpec) => {
    const val = node.params[spec.key] ?? spec.defaultValue;

    if (spec.type === 'bool') {
      return (
        <label key={spec.key} className="param-row bool-row">
          <span className="param-label">{spec.label}</span>
          <label className="switch-wrap">
            <input
              type="checkbox"
              checked={Boolean(val)}
              onChange={(e) => onUpdateParam(node.id, spec.key, e.target.checked, true)}
            />
            <span className="switch-track" />
          </label>
        </label>
      );
    }

    if (spec.type === 'enum' && spec.options) {
      return (
        <div key={spec.key} className="param-row select-row">
          <label className="param-label">{spec.label}</label>
          <select
            className="param-select"
            value={String(val)}
            onChange={(e) => onUpdateParam(node.id, spec.key, e.target.value, true)}
          >
            {spec.options.map((opt) => (
              <option key={String(opt.value)} value={String(opt.value)}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      );
    }

    if (spec.type === 'color') {
      return (
        <div key={spec.key} className="param-row color-row">
          <label className="param-label">{spec.label}</label>
          <div className="color-input-wrap">
            <input
              type="color"
              value={String(val)}
              onPointerDown={() => onBeginParamEdit()}
              onChange={(e) => onUpdateParam(node.id, spec.key, e.target.value, false)}
              onBlur={() => onCommitParamEdit()}
            />
            <span className="mono-val">{String(val)}</span>
          </div>
        </div>
      );
    }

    // float / int slider with P0 #2 undo batching, double-click reset & click-to-type numeric readout
    const numVal = Number(val);
    const displayNum =
      spec.type === 'int'
        ? String(Math.round(numVal))
        : numVal.toFixed(spec.step && spec.step < 0.01 ? 3 : 2);
    const isEditing = editingKey === spec.key;

    return (
      <div key={spec.key} className="param-row slider-row">
        <div className="slider-head">
          <label className="param-label">{spec.label}</label>
          {isEditing ? (
            <input
              type="number"
              className="inline-num-input mono-val"
              autoFocus
              step={spec.step ?? 0.01}
              min={spec.min}
              max={spec.max}
              value={editingText}
              onChange={(e) => setEditingText(e.target.value)}
              onBlur={() => commitInlineNumeric(spec)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitInlineNumeric(spec);
                if (e.key === 'Escape') setEditingKey(null);
              }}
            />
          ) : (
            <button
              type="button"
              className="mono-val value-edit-btn"
              title="点击直接输入数值"
              onClick={() => {
                setEditingKey(spec.key);
                setEditingText(displayNum);
              }}
            >
              {displayNum}
              {spec.unit ?? ''}
            </button>
          )}
        </div>
        <input
          type="range"
          min={spec.min ?? 0}
          max={spec.max ?? 1}
          step={spec.step ?? 0.01}
          value={numVal}
          title="双击恢复默认值"
          onPointerDown={() => {
            onBeginParamEdit();
            onSliderDraggingChange?.(true);
          }}
          onPointerUp={() => {
            onCommitParamEdit();
            onSliderDraggingChange?.(false);
          }}
          onPointerCancel={() => {
            onCommitParamEdit();
            onSliderDraggingChange?.(false);
          }}
          onBlur={() => {
            onCommitParamEdit();
            onSliderDraggingChange?.(false);
          }}
          onDoubleClick={() => onUpdateParam(node.id, spec.key, spec.defaultValue, true)}
          onChange={(e) => {
            const parsed =
              spec.type === 'int'
                ? Number.parseInt(e.target.value, 10)
                : Number.parseFloat(e.target.value);
            onUpdateParam(node.id, spec.key, parsed, false);
          }}
        />
      </div>
    );
  };

  const nodeOpacity = typeof node.opacity === 'number' ? node.opacity : 1.0;
  const isCropNode = node.shaderId === 'spatial_crop';

  return (
    <div className="inspector-root">
      {/* Global Wet/Dry Strength (0-100%) across entire filter chain */}
      {onChangeGlobalMix && (
        <div className="global-mix-bar">
          <div className="slider-head">
            <span className="global-mix-label">全局滤镜强度（干湿混合）</span>
            <button
              type="button"
              className="mono-val editable-val"
              title="点击恢复 100% 全强度"
              onClick={() => onChangeGlobalMix(1.0)}
            >
              {Math.round(globalMix * 100)}%
            </button>
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={globalMix}
            aria-label="全局滤镜强度"
            onPointerDown={() => onSliderDraggingChange?.(true)}
            onPointerUp={() => onSliderDraggingChange?.(false)}
            onPointerCancel={() => onSliderDraggingChange?.(false)}
            onChange={(e) => onChangeGlobalMix(Number.parseFloat(e.target.value))}
          />
        </div>
      )}

      {/* Mobile / Tablet horizontal node selector pills */}
      {showNodePills && nodes.length > 0 && (
        <div className="mobile-node-pills">
          {nodes.map((n, idx) => (
            <button
              key={n.id}
              type="button"
              className={`pill-btn ${node.id === n.id ? 'active' : ''} ${!n.enabled ? 'muted' : ''}`}
              onClick={() => onSelectNode(n.id)}
            >
              {idx + 1}. {n.label}
              {n.enabled ? ' ●' : ''}
            </button>
          ))}
        </div>
      )}

      {/* Node title & description */}
      <div className="inspector-head">
        <div className="inspector-title-row">
          <h3>{node.label}</h3>
          {!node.enabled && <span className="disabled-badge">已关闭</span>}
        </div>
        <p className="param-desc">{def.description}</p>
      </div>

      {/* Per-Node Multi-Preset Manager (localStorage isolated per shaderId) */}
      <NodePresetBar
        node={node}
        shaderDef={def}
        onApplyNodeParams={onApplyNodeParams}
      />

      {/* Group 1: Basic (always expanded) */}
      <div className="param-section">
        <div className="param-section-label">基础</div>
        <div className="param-section-body">
          {!isCropNode && onUpdateNodeOpacity && (
            <div className="param-row slider-row node-opacity-row">
              <div className="slider-head">
                <label className="param-label">本节点混合强度</label>
                <button
                  type="button"
                  className="mono-val editable-val"
                  title="点击恢复 100%"
                  onClick={() => onUpdateNodeOpacity(node.id, 1.0, true)}
                >
                  {Math.round(nodeOpacity * 100)}%
                </button>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={nodeOpacity}
                aria-label="本节点混合强度"
                onPointerDown={() => {
                  onBeginParamEdit();
                  onSliderDraggingChange?.(true);
                }}
                onPointerUp={() => {
                  onCommitParamEdit();
                  onSliderDraggingChange?.(false);
                }}
                onPointerCancel={() => {
                  onCommitParamEdit();
                  onSliderDraggingChange?.(false);
                }}
                onChange={(e) => onUpdateNodeOpacity(node.id, Number.parseFloat(e.target.value), false)}
              />
            </div>
          )}
          {basicParams.map(renderControl)}
        </div>
      </div>

      {/* Group 2: Advanced (collapsed by default; visibleWhen-filtered count) */}
      {advancedParams.length > 0 && (
        <div className="param-section collapsible">
          <button
            type="button"
            className="param-section-toggle"
            aria-expanded={advancedOpen}
            onClick={() => setAdvancedOpen((v) => !v)}
          >
            <span>
              {advancedOpen ? '▾' : '▸'} 高级（{advancedParams.length}）
            </span>
          </button>
          {advancedOpen && (
            <div className="param-section-body">{advancedParams.map(renderControl)}</div>
          )}
        </div>
      )}

      {/* Group 3: Dynamic effects (collapsed by default; master toggle right in header row!) */}
      {dynamicToggleSpec && (
        <div className={`param-section collapsible dynamic-section ${dynamicEnabled ? 'active' : ''}`}>
          <div className="param-section-toggle-row">
            <button
              type="button"
              className="param-section-toggle"
              aria-expanded={dynamicOpen}
              onClick={() => setDynamicOpen((v) => !v)}
            >
              <span>
                {dynamicSubParams.length > 0 ? (dynamicOpen ? '▾ ' : '▸ ') : ''}
                动态效果
                {dynamicSubParams.length > 0 ? `（${dynamicSubParams.length}）` : ''}
              </span>
            </button>
            <label
              className="switch-wrap"
              title={dynamicToggleSpec.label}
              onClick={(e) => e.stopPropagation()}
            >
              <input
                type="checkbox"
                checked={dynamicEnabled}
                onChange={(e) => {
                  const checked = e.target.checked;
                  onUpdateParam(node.id, dynamicToggleSpec.key, checked, true);
                  if (checked && dynamicAll.length > 1) setDynamicOpen(true);
                }}
              />
              <span className="switch-track" />
            </label>
          </div>

          {dynamicOpen && dynamicSubParams.length > 0 && (
            <div className="param-section-body">{dynamicSubParams.map(renderControl)}</div>
          )}
        </div>
      )}

      {/* Footer: Reset + Texture Sampling N / L */}
      <div className="inspector-footer">
        <button
          type="button"
          className="mini-btn"
          onClick={() => onResetParams(node.id)}
          title="恢复此节点全部默认参数"
        >
          重置本节点
        </button>
        <div className="sampling-inline">
          <span className="sampling-caption">采样</span>
          <div className="sampling-toggle">
            <button
              type="button"
              className={`seg-btn ${node.sampling === 'nearest' ? 'active' : ''}`}
              onClick={() => onSetSampling(node.id, 'nearest')}
            >
              N
            </button>
            <button
              type="button"
              className={`seg-btn ${node.sampling === 'linear' ? 'active' : ''}`}
              disabled={Boolean(def.forceNearest)}
              title={def.forceNearest ? '像素/旧屏节点强制 NEAREST（红线 #6）' : '双线性采样'}
              onClick={() => onSetSampling(node.id, 'linear')}
            >
              L{def.forceNearest ? '🔒' : ''}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
