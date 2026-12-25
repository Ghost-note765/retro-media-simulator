import React, { useMemo, useRef, useState } from 'react';
import { useShaderDefinitions } from '../hooks/useShaderDefinitions';
import {
  ERA_LABELS,
  ERA_ORDER,
  type FilterEra,
  type FilterNodeConfig,
  type FilterStage,
  STAGE_LABELS,
  type ShaderDefinition,
} from '../types/pipeline';

interface ChainListProps {
  nodes: FilterNodeConfig[];
  selectedNodeId: string | null;
  compact?: boolean;
  onSelectNode: (id: string) => void;
  onToggleNode: (id: string) => void;
  onReorderNodes: (fromIdx: number, toIdx: number) => void;
  onMoveNode: (id: string, delta: -1 | 1) => void;
  onAddNode: (shaderId: string, mode?: 'append' | 'replace') => void;
  onRemoveNode: (id: string) => void;
  onClearNodes: () => void;
  /** Controlled add-sheet open state so Android back button can dismiss it */
  addSheetOpen: boolean;
  onSetAddSheetOpen: (open: boolean) => void;
  onOpenPluginManager?: () => void;
}

const STAGE_ORDER: FilterStage[] = ['optics', 'spatial', 'sensor', 'compression', 'temporal', 'display'];

export const ChainList: React.FC<ChainListProps> = React.memo(({
  nodes,
  selectedNodeId,
  compact = false,
  onSelectNode,
  onToggleNode,
  onReorderNodes,
  onMoveNode,
  onAddNode,
  onRemoveNode,
  onClearNodes,
  addSheetOpen,
  onSetAddSheetOpen,
  onOpenPluginManager,
}) => {
  const allShaders = useShaderDefinitions();
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);
  const [swipedNodeId, setSwipedNodeId] = useState<string | null>(null);
  const swipeStartRef = useRef<{ x: number; y: number; id: string } | null>(null);

  // Add-node modal filtering: by stage category OR by historical era + search + append/replace mode
  const [addGroupBy, setAddGroupBy] = useState<'stage' | 'era'>('stage');
  const [addInsertMode, setAddInsertMode] = useState<'append' | 'replace'>('append');
  const [addSearch, setAddSearch] = useState('');

  const enabledCount = nodes.filter((n) => n.enabled).length;

  const groupedShaders = useMemo(() => {
    const q = addSearch.trim().toLowerCase();
    const list = q
      ? allShaders.filter(
          (d) =>
            d.label.toLowerCase().includes(q) ||
            d.shaderId.toLowerCase().includes(q) ||
            d.description.toLowerCase().includes(q) ||
            (d.yearLabel ?? '').toLowerCase().includes(q) ||
            STAGE_LABELS[d.stage].toLowerCase().includes(q) ||
            (d.era ? ERA_LABELS[d.era].toLowerCase().includes(q) : false)
        )
      : allShaders;

    const groups: { key: string; title: string; items: ShaderDefinition[] }[] = [];
    if (addGroupBy === 'stage') {
      for (const stage of STAGE_ORDER) {
        const items = list.filter((d) => d.stage === stage);
        if (items.length > 0) {
          groups.push({ key: stage, title: STAGE_LABELS[stage], items });
        }
      }
    } else {
      for (const era of ERA_ORDER) {
        const items = list.filter((d) => d.era === era);
        if (items.length > 0) {
          groups.push({ key: era, title: ERA_LABELS[era as FilterEra], items });
        }
      }
      const unannotated = list.filter((d) => !d.era);
      if (unannotated.length > 0) {
        groups.push({ key: 'other', title: '未分年代 / 扩展插件', items: unannotated });
      }
    }
    return groups;
  }, [addGroupBy, addSearch, allShaders]);

  return (
    <div className={`chain-list-root ${compact ? 'compact' : ''}`}>
      <div className="chain-header">
        <h2>
          处理链 <span className="mono-count">({enabledCount}/{nodes.length})</span>
        </h2>
        <div className="chain-header-actions">
          <button
            type="button"
            className="primary-mini-btn"
            onClick={() => onSetAddSheetOpen(true)}
          >
            + 添加节点
          </button>
          {nodes.length > 0 && (
            <button type="button" className="mini-btn danger" onClick={onClearNodes}>
              清空
            </button>
          )}
        </div>
      </div>

      <div className="chain-items">
        {nodes.length === 0 && (
          <div className="empty-hint">当前为空（直出原图）。点「+ 添加节点」或选一套预设。</div>
        )}

        {nodes.map((node, index) => {
          const isSelected = selectedNodeId === node.id;
          const isSwiped = swipedNodeId === node.id;

          return (
            <div
              key={node.id}
              className={`node-card chain-row-wrap ${!node.enabled ? 'disabled' : ''} ${
                isSelected ? 'selected' : ''
              } ${dragOverIdx === index ? 'drag-target' : ''} ${isSwiped ? 'swiped' : ''}`}
              draggable
              onDragStart={(e) => {
                setDragIdx(index);
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', String(index));
              }}
              onDragOver={(e) => {
                e.preventDefault();
                if (dragOverIdx !== index) setDragOverIdx(index);
              }}
              onDragLeave={() => {
                if (dragOverIdx === index) setDragOverIdx(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (dragIdx !== null && dragIdx !== index) {
                  onReorderNodes(dragIdx, index);
                }
                setDragIdx(null);
                setDragOverIdx(null);
              }}
              onDragEnd={() => {
                setDragIdx(null);
                setDragOverIdx(null);
              }}
              onTouchStart={(e) => {
                const t = e.touches[0];
                if (t) swipeStartRef.current = { x: t.clientX, y: t.clientY, id: node.id };
              }}
              onTouchEnd={(e) => {
                const start = swipeStartRef.current;
                const t = e.changedTouches[0];
                swipeStartRef.current = null;
                if (!start || !t || start.id !== node.id) return;
                const dx = t.clientX - start.x;
                const dy = Math.abs(t.clientY - start.y);
                if (dy < 30 && dx < -40) setSwipedNodeId(node.id);
                else if (dy < 30 && dx > 30 && isSwiped) setSwipedNodeId(null);
              }}
            >
              <div className="chain-row-main">
                <span className="drag-grip" title="拖拽调整渲染顺序">
                  ≡
                </span>

                <label className="switch-wrap" title={node.enabled ? '关闭此节点' : '开启此节点'}>
                  <input
                    type="checkbox"
                    checked={node.enabled}
                    onChange={() => onToggleNode(node.id)}
                  />
                  <span className="switch-track" />
                </label>

                <button
                  type="button"
                  className="node-title-btn"
                  onClick={() => {
                    setSwipedNodeId(null);
                    onSelectNode(node.id);
                  }}
                >
                  <span className="node-index">{index + 1}</span>
                  <span className="node-name">{node.label}</span>
                  <span className="node-sampling-tag">{node.sampling === 'nearest' ? 'N' : 'L'}</span>
                </button>

                <div className="node-order-btns">
                  <button
                    type="button"
                    className="icon-btn"
                    disabled={index === 0}
                    onClick={() => onMoveNode(node.id, -1)}
                    title="上移（提前执行）"
                    aria-label="上移节点"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    disabled={index === nodes.length - 1}
                    onClick={() => onMoveNode(node.id, 1)}
                    title="下移（延后执行）"
                    aria-label="下移节点"
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    className="icon-btn danger"
                    onClick={() => onRemoveNode(node.id)}
                    title="移除节点"
                    aria-label="移除节点"
                  >
                    ×
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Grouped Add-Node Sheet / Modal (filterable by Stage Category OR Historical Era + Plugin shortcut) */}
      {addSheetOpen && (
        <div className="modal-backdrop add-node-backdrop" onClick={() => onSetAddSheetOpen(false)}>
          <div className="add-node-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-modal-header">
              <h3>添加影像处理节点</h3>
              <div className="add-modal-head-actions">
                {onOpenPluginManager && (
                  <button
                    type="button"
                    className="mini-btn accent-outline"
                    onClick={onOpenPluginManager}
                  >
                    + 插件扩展
                  </button>
                )}
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => onSetAddSheetOpen(false)}
                  aria-label="关闭"
                >
                  ×
                </button>
              </div>
            </div>

            <div className="add-node-toolbar">
              <div className="seg-group" role="tablist" aria-label="节点分组方式">
                <button
                  type="button"
                  role="tab"
                  aria-selected={addGroupBy === 'stage'}
                  className={`seg-btn ${addGroupBy === 'stage' ? 'active' : ''}`}
                  onClick={() => setAddGroupBy('stage')}
                >
                  按功能类别
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={addGroupBy === 'era'}
                  className={`seg-btn ${addGroupBy === 'era' ? 'active' : ''}`}
                  onClick={() => setAddGroupBy('era')}
                >
                  按年代
                </button>
              </div>
              <div className="seg-group" role="group" aria-label="插入方式">
                <button
                  type="button"
                  className={`seg-btn ${addInsertMode === 'replace' ? 'active' : ''}`}
                  onClick={() => setAddInsertMode('replace')}
                  title="清空旧链路，只应用所选这一个滤镜"
                >
                  仅用此滤镜
                </button>
                <button
                  type="button"
                  className={`seg-btn ${addInsertMode === 'append' ? 'active' : ''}`}
                  onClick={() => setAddInsertMode('append')}
                  title="保留现有链路，把所选滤镜叠加在末尾"
                >
                  + 叠加
                </button>
              </div>
            </div>
            <div className="add-node-search-row">
              <input
                type="search"
                className="preset-search-input"
                placeholder="筛选节点 / 年份…"
                value={addSearch}
                onChange={(e) => setAddSearch(e.target.value)}
                aria-label="筛选节点"
              />
            </div>

            <div className="add-node-sheet-body">
              {groupedShaders.length === 0 && (
                <div className="empty-hint">未找到匹配的滤镜节点。</div>
              )}
              {groupedShaders.map((group) => (
                <div key={group.key} className="add-stage-group">
                  <div className="add-stage-title">{group.title}</div>
                  <div className="add-stage-grid">
                    {group.items.map((def) => (
                      <button
                        key={def.shaderId}
                        type="button"
                        className="add-node-item"
                        onClick={() => {
                          onAddNode(def.shaderId, addInsertMode);
                          onSetAddSheetOpen(false);
                        }}
                      >
                        <div className="add-node-top-row">
                          <span className="add-node-name">{def.label}</span>
                          {def.yearLabel && (
                            <span className="add-node-badge">{def.yearLabel}</span>
                          )}
                          {def.isCustom && (
                            <span className="add-node-badge custom">插件</span>
                          )}
                        </div>
                        <span className="add-node-id">{def.shaderId}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
});
