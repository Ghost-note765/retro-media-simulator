import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CATEGORY_LABELS,
  ERA_LABELS,
  ERA_ORDER,
  ERA_SHORT_LABELS,
  type FilterEra,
  type PresetCategory,
  type PresetConfig,
} from '../types/pipeline';

type FilterDimension = 'category' | 'era';
type CategoryTab = 'all' | 'favorites' | 'recent' | PresetCategory;
type EraTab = 'all' | FilterEra;

interface PresetGridProps {
  presets: PresetConfig[];
  activePresetId: string | null;
  favoriteIds: string[];
  recentIds: string[];
  thumbnails: Record<string, string>;
  loading: boolean;
  error: string | null;
  variant: 'grid' | 'horizontal';
  onApplyPreset: (preset: PresetConfig) => void;
  onInspectActive?: () => void;
  onToggleFavorite: (presetId: string) => void;
  onHoverPreset?: (preset: PresetConfig | null) => void;
  onSaveCustom: (name: string, description: string) => void;
  onDeleteCustom: (presetId: string) => void;
  onImportJson: (jsonText: string) => { ok: boolean; message: string };
  onExportJson: (name: string, description: string) => string;
  onVisiblePresetIdsChange?: (ids: string[]) => void;
}

const CAT_COLORS: Record<PresetCategory, string> = {
  display: '#1d3a42',
  camera: '#2c2f44',
  degradation: '#3b2b2c',
  print: '#3a3228',
  special: '#292440',
  custom: '#1e3630',
};

function parseYear(p: PresetConfig): number {
  const m = (p.yearLabel ?? '').match(/\d{4}/);
  return m ? Number(m[0]) : 9999;
}

export const PresetGrid: React.FC<PresetGridProps> = React.memo(({
  presets,
  activePresetId,
  favoriteIds,
  recentIds,
  thumbnails,
  loading,
  error,
  variant,
  onApplyPreset,
  onInspectActive,
  onToggleFavorite,
  onHoverPreset,
  onSaveCustom,
  onDeleteCustom,
  onImportJson,
  onExportJson,
  onVisiblePresetIdsChange,
}) => {
  const [filterDimension, setFilterDimension] = useState<FilterDimension>('category');
  const [selectedCat, setSelectedCat] = useState<CategoryTab>('all');
  const [selectedEra, setSelectedEra] = useState<EraTab>('all');
  const [yearSortAsc, setYearSortAsc] = useState(true);
  const [search, setSearch] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [showSaveForm, setShowSaveForm] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [saveDesc, setSaveDesc] = useState('');
  const [toast, setToast] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const listContainerRef = useRef<HTMLDivElement | null>(null);
  const visibleIdsRef = useRef<Set<string>>(new Set());
  const hoverTimerRef = useRef<number>(0);

  const scheduleHoverPreset = (preset: PresetConfig | null) => {
    if (!onHoverPreset) return;
    window.clearTimeout(hoverTimerRef.current);
    if (!preset) {
      onHoverPreset(null);
      return;
    }
    // 75ms hover-intent debounce avoids compiling heavy shaders while cursor merely crosses cards
    hoverTimerRef.current = window.setTimeout(() => {
      onHoverPreset(preset);
    }, 75);
  };

  useEffect(() => () => window.clearTimeout(hoverTimerRef.current), []);

  const categoryTabs: { id: CategoryTab; label: string }[] = [
    { id: 'all', label: '全部' },
    ...(favoriteIds.length > 0 ? [{ id: 'favorites' as const, label: '★ 收藏' }] : []),
    ...(recentIds.length > 0 ? [{ id: 'recent' as const, label: '最近' }] : []),
    { id: 'display', label: CATEGORY_LABELS.display },
    { id: 'camera', label: CATEGORY_LABELS.camera },
    { id: 'degradation', label: CATEGORY_LABELS.degradation },
    { id: 'print', label: CATEGORY_LABELS.print },
    { id: 'special', label: CATEGORY_LABELS.special },
    { id: 'custom', label: CATEGORY_LABELS.custom },
  ];

  const eraTabs: { id: EraTab; label: string; title: string }[] = [
    { id: 'all', label: '全部年代', title: '按年份升序浏览全部预设' },
    ...ERA_ORDER.map((era) => ({
      id: era as EraTab,
      label: ERA_SHORT_LABELS[era],
      title: ERA_LABELS[era],
    })),
  ];

  const filtered = useMemo(() => {
    let list = presets;
    const preserveRecentOrder = filterDimension === 'category' && selectedCat === 'recent';

    if (filterDimension === 'category') {
      if (selectedCat === 'favorites') {
        list = presets.filter((p) => favoriteIds.includes(p.presetId));
      } else if (selectedCat === 'recent') {
        const map = new Map(presets.map((p) => [p.presetId, p]));
        list = recentIds.map((id) => map.get(id)).filter((p): p is PresetConfig => Boolean(p));
      } else if (selectedCat !== 'all') {
        list = presets.filter((p) => p.category === selectedCat);
      }
    } else {
      if (selectedEra !== 'all') {
        list = presets.filter((p) => p.era === selectedEra);
      }
    }

    const q = search.trim().toLowerCase();
    if (q) {
      list = list.filter((p) => {
        const eraText = p.era ? `${ERA_LABELS[p.era]} ${ERA_SHORT_LABELS[p.era]}`.toLowerCase() : '';
        const catText = CATEGORY_LABELS[p.category].toLowerCase();
        return (
          p.name.toLowerCase().includes(q) ||
          p.description.toLowerCase().includes(q) ||
          p.presetId.toLowerCase().includes(q) ||
          (p.yearLabel ?? '').toLowerCase().includes(q) ||
          eraText.includes(q) ||
          catText.includes(q)
        );
      });
    }

    // Default chronological sort by year across all preset views (except "recent" history order)
    if (!preserveRecentOrder) {
      list = [...list].sort((a, b) => {
        const ya = parseYear(a);
        const yb = parseYear(b);
        if (ya === 9999 && yb === 9999) return 0;
        if (ya === 9999) return 1;
        if (yb === 9999) return -1;
        return yearSortAsc ? ya - yb : yb - ya;
      });
    }

    return list;
  }, [favoriteIds, filterDimension, presets, recentIds, search, selectedCat, selectedEra, yearSortAsc]);

  // Prioritize thumbnails currently visible in the preset scroll viewport via IntersectionObserver
  useEffect(() => {
    if (!onVisiblePresetIdsChange) return;
    const root = listContainerRef.current;
    if (!root) return;

    // Immediately prioritize the first 10 filtered cards on filter/sort switch
    const initialIds = filtered.slice(0, 10).map((p) => p.presetId);
    visibleIdsRef.current = new Set(initialIds);
    onVisiblePresetIdsChange(initialIds);

    if (typeof IntersectionObserver === 'undefined') return;

    const io = new IntersectionObserver(
      (entries) => {
        let changed = false;
        for (const entry of entries) {
          const id = (entry.target as HTMLElement).dataset.presetId;
          if (!id) continue;
          if (entry.isIntersecting) {
            if (!visibleIdsRef.current.has(id)) {
              visibleIdsRef.current.add(id);
              changed = true;
            }
          } else if (visibleIdsRef.current.has(id)) {
            visibleIdsRef.current.delete(id);
            changed = true;
          }
        }
        if (changed) {
          onVisiblePresetIdsChange(Array.from(visibleIdsRef.current));
        }
      },
      { root, rootMargin: '120px' }
    );

    const cards = root.querySelectorAll<HTMLElement>('[data-preset-id]');
    cards.forEach((el) => io.observe(el));

    return () => {
      io.disconnect();
    };
  }, [filtered, onVisiblePresetIdsChange, variant]);

  const flashToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2600);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveCustom(saveName || '自定义链路', saveDesc);
    setSaveName('');
    setSaveDesc('');
    setShowSaveForm(false);
    setFilterDimension('category');
    setSelectedCat('custom');
    flashToast('已保存至本地自定义预设');
  };

  const handleExportJson = () => {
    const json = onExportJson(saveName || 'retro-preset', saveDesc);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `retro-preset-${Date.now().toString(36)}.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMenuOpen(false);
    flashToast('已导出 JSON 预设');
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    file.text().then((text) => {
      const res = onImportJson(text);
      flashToast(res.message);
    });
    e.target.value = '';
    setMenuOpen(false);
  };

  const handleCardClick = (preset: PresetConfig) => {
    if (preset.presetId === activePresetId && onInspectActive) {
      onInspectActive();
      return;
    }
    onApplyPreset(preset);
  };

  return (
    <div className={`preset-panel-root variant-${variant}`}>
      {/* Desktop/Tablet search bar + Category/Era dimension switcher */}
      {variant === 'grid' && (
        <>
          <div className="preset-search-row">
            <input
              type="search"
              className="preset-search-input"
              placeholder={`🔍 搜索预设 / 年份（共 ${presets.length} 套）…`}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="搜索预设或年份"
            />
            <div className="preset-more-wrap">
              <button
                type="button"
                className="icon-btn"
                onClick={() => setMenuOpen((v) => !v)}
                aria-label="预设管理菜单"
                title="保存 / 导入 / 导出预设"
              >
                ⋯
              </button>
              {menuOpen && (
                <div className="floating-popover preset-actions-popover">
                  <button
                    type="button"
                    className="popover-item"
                    onClick={() => {
                      setShowSaveForm(true);
                      setMenuOpen(false);
                    }}
                  >
                    保存当前链路为预设
                  </button>
                  <button
                    type="button"
                    className="popover-item"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    导入 JSON 预设
                  </button>
                  <button type="button" className="popover-item" onClick={handleExportJson}>
                    导出当前链路 JSON
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="preset-dimension-row">
            <div className="seg-group preset-dim-seg" role="tablist" aria-label="筛选维度">
              <button
                type="button"
                role="tab"
                aria-selected={filterDimension === 'category'}
                className={`seg-btn ${filterDimension === 'category' ? 'active' : ''}`}
                onClick={() => setFilterDimension('category')}
              >
                按使用类别
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={filterDimension === 'era'}
                className={`seg-btn ${filterDimension === 'era' ? 'active' : ''}`}
                onClick={() => setFilterDimension('era')}
              >
                按年代
              </button>
            </div>
            <button
              type="button"
              className="year-sort-btn"
              onClick={() => setYearSortAsc((v) => !v)}
              title={yearSortAsc ? '当前按年份升序（早→晚），点击切为降序' : '当前按年份降序（晚→早），点击切为升序'}
              aria-label="切换年份排序方向"
            >
              {yearSortAsc ? '年份 ↑' : '年份 ↓'}
            </button>
            <span className="preset-count-badge mono-count">{filtered.length}/{presets.length}</span>
          </div>
        </>
      )}

      {/* Filter chips row (Category or Era) + compact dimension toggle on mobile */}
      <div className="preset-chips-bar">
        {variant === 'horizontal' && (
          <>
            <button
              type="button"
              className={`dim-toggle-chip ${filterDimension === 'era' ? 'era-active' : ''}`}
              onClick={() =>
                setFilterDimension((d) => (d === 'category' ? 'era' : 'category'))
              }
              title="切换按使用类别或按年代筛选"
              aria-label="切换类别或年代筛选"
            >
              {filterDimension === 'category' ? '类别 ⇄' : '年代 ⇄'}
            </button>
            <button
              type="button"
              className="dim-toggle-chip year-sort-chip"
              onClick={() => setYearSortAsc((v) => !v)}
              title="切换年份升序/降序"
              aria-label="切换年份排序"
            >
              {yearSortAsc ? '年↑' : '年↓'}
            </button>
          </>
        )}

        <div className="preset-chips-scroll">
          {filterDimension === 'category'
            ? categoryTabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  className={`cat-pill ${selectedCat === tab.id ? 'active' : ''}`}
                  onClick={() => setSelectedCat(tab.id)}
                >
                  {tab.label}
                </button>
              ))
            : eraTabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  title={tab.title}
                  className={`cat-pill ${selectedEra === tab.id ? 'active' : ''}`}
                  onClick={() => setSelectedEra(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
        </div>

        {variant === 'horizontal' && (
          <div className="preset-more-wrap">
            <button
              type="button"
              className="icon-btn"
              onClick={() => setMenuOpen((v) => !v)}
              aria-label="预设管理菜单"
            >
              ⋯
            </button>
            {menuOpen && (
              <div className="floating-popover preset-actions-popover">
                <button
                  type="button"
                  className="popover-item"
                  onClick={() => {
                    setShowSaveForm(true);
                    setMenuOpen(false);
                  }}
                >
                  保存当前链路
                </button>
                <button
                  type="button"
                  className="popover-item"
                  onClick={() => fileInputRef.current?.click()}
                >
                  导入 JSON
                </button>
                <button type="button" className="popover-item" onClick={handleExportJson}>
                  导出 JSON
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={handleImportFile}
      />

      {showSaveForm && (
        <form className="save-preset-form" onSubmit={handleSave}>
          <input
            type="text"
            placeholder="预设名称（如：2004 校园 CCD）"
            value={saveName}
            onChange={(e) => setSaveName(e.target.value)}
            required
          />
          <input
            type="text"
            placeholder="简短备注（可选）"
            value={saveDesc}
            onChange={(e) => setSaveDesc(e.target.value)}
          />
          <div className="form-row-end">
            <button type="button" className="mini-btn" onClick={() => setShowSaveForm(false)}>
              取消
            </button>
            <button type="submit" className="primary-mini-btn">
              确认保存
            </button>
          </div>
        </form>
      )}

      {toast && <div className="inline-toast">{toast}</div>}

      {/* Thumbnail cards */}
      <div
        ref={listContainerRef}
        className={variant === 'horizontal' ? 'preset-thumb-strip' : 'preset-thumb-grid'}
        onMouseLeave={() => scheduleHoverPreset(null)}
      >
        {loading && <div className="empty-hint">正在加载 v1_presets.json…</div>}
        {error && <div className="empty-hint error-text">{error}</div>}
        {!loading && !error && filtered.length === 0 && (
          <div className="empty-hint">没有匹配的预设。</div>
        )}

        {filtered.map((preset) => {
          const isActive = activePresetId === preset.presetId;
          const isFav = favoriteIds.includes(preset.presetId);
          const thumbUrl = thumbnails[preset.presetId];

          return (
            <div
              key={preset.presetId}
              data-preset-id={preset.presetId}
              className={`preset-card preset-thumb-card ${isActive ? 'active' : ''}`}
              title={`${preset.name}${preset.yearLabel ? ` (${preset.yearLabel})` : ''} — ${preset.description}`}
              role="button"
              tabIndex={0}
              onClick={() => handleCardClick(preset)}
              onMouseEnter={() => variant === 'grid' && scheduleHoverPreset(preset)}
              onMouseLeave={() => variant === 'grid' && scheduleHoverPreset(null)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  handleCardClick(preset);
                }
              }}
            >
              <div
                className={`thumb-box ${thumbUrl ? 'loaded' : 'skeleton'}`}
                style={{ backgroundColor: CAT_COLORS[preset.category] }}
              >
                {thumbUrl ? (
                  <img src={thumbUrl} alt={preset.name} draggable={false} />
                ) : (
                  <span className="thumb-placeholder-tag">{CATEGORY_LABELS[preset.category]}</span>
                )}

                {preset.yearLabel && (
                  <span className="thumb-year-badge">{preset.yearLabel}</span>
                )}

                <button
                  type="button"
                  className={`thumb-fav-btn ${isFav ? 'active' : ''}`}
                  aria-label={isFav ? '取消收藏' : '收藏预设'}
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleFavorite(preset.presetId);
                  }}
                >
                  {isFav ? '★' : '☆'}
                </button>

                {preset.category === 'custom' && (
                  <button
                    type="button"
                    className="thumb-del-btn"
                    aria-label="删除自定义预设"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteCustom(preset.presetId);
                    }}
                  >
                    ×
                  </button>
                )}

                {isActive && variant === 'horizontal' && (
                  <span className="thumb-active-hint">再点调参</span>
                )}
              </div>

              <div className="thumb-caption">
                <span className="preset-name">{preset.name}</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
});
