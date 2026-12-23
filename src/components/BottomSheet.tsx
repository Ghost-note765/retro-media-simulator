import React, { useRef } from 'react';

export type SheetTab = 'presets' | 'chain' | 'params' | 'export';

interface BottomSheetProps {
  activeTab: SheetTab;
  onSelectTab: (tab: SheetTab) => void;
  expanded: boolean;
  onSetExpanded: (expanded: boolean) => void;
  nodeCount: number;
  translucent?: boolean;
  children: React.ReactNode;
}

export const BottomSheet: React.FC<BottomSheetProps> = ({
  activeTab,
  onSelectTab,
  expanded,
  onSetExpanded,
  nodeCount,
  translucent = false,
  children,
}) => {
  const dragStartYRef = useRef<number | null>(null);

  const handleTogglePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    dragStartYRef.current = e.clientY;
  };

  const handleTogglePointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    const startY = dragStartYRef.current;
    dragStartYRef.current = null;
    if (startY === null) return;
    const dy = e.clientY - startY;
    if (dy < -24) {
      onSetExpanded(true);
    } else if (dy > 24) {
      onSetExpanded(false);
    } else {
      onSetExpanded(!expanded);
    }
  };

  const tabs: { id: SheetTab; label: string }[] = [
    { id: 'presets', label: '预设' },
    { id: 'chain', label: `链路(${nodeCount})` },
    { id: 'params', label: '调整' },
    { id: 'export', label: '导出' },
  ];

  return (
    <section
      className={`bottom-sheet ${expanded ? 'expanded' : 'collapsed'} ${
        translucent ? 'translucent' : ''
      }`}
    >
      {/* Explicit clickable toggle bar (chevron + label, no misleading swipe-only horizontal pill) */}
      <button
        type="button"
        className="sheet-toggle-bar"
        onPointerDown={handleTogglePointerDown}
        onPointerUp={handleTogglePointerUp}
        onPointerCancel={() => {
          dragStartYRef.current = null;
        }}
        aria-expanded={expanded}
        aria-label={expanded ? '收起底部面板' : '展开底部面板'}
      >
        <span className="sheet-toggle-chevron" aria-hidden="true">
          {expanded ? '▾' : '▴'}
        </span>
        <span className="sheet-toggle-text">
          {expanded ? '收起面板' : '展开更多'}
        </span>
      </button>

      {/* Segmented Tab bar at top of sheet (zero-latency switch) */}
      <nav className="sheet-tabs" aria-label="工作抽屉导航">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            className={`sheet-tab-btn ${activeTab === tab.id ? 'active' : ''}`}
            onClick={() => onSelectTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      {/* Scrollable sheet content */}
      <div className="sheet-content">{children}</div>
    </section>
  );
};
