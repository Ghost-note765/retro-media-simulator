import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getDefaultParams, SHADER_DEF_MAP } from '../engine/ShaderRegistry';
import type {
  FilterNodeConfig,
  ParamValue,
  PresetConfig,
  PresetLibraryFile,
  SamplingMode,
} from '../types/pipeline';

const CUSTOM_PRESETS_KEY = 'retro_media_sim_custom_presets_v1';
const SESSION_KEY = 'retro_media_sim_session_v1';
const MAX_HISTORY = 50;

let nodeIdCounter = 1;
function makeNodeId(prefix = 'node'): string {
  nodeIdCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${nodeIdCounter}`;
}

function cloneNodes(nodes: FilterNodeConfig[]): FilterNodeConfig[] {
  return nodes.map((n) => ({
    ...n,
    params: { ...n.params },
  }));
}

interface SavedSession {
  activePresetId: string | null;
  nodes: FilterNodeConfig[];
  selectedNodeId: string | null;
  favorites?: string[];
  recents?: string[];
}

function loadSavedCustomPresets(): PresetConfig[] {
  try {
    const raw = localStorage.getItem(CUSTOM_PRESETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (p): p is PresetConfig =>
        Boolean(p && typeof p === 'object' && 'presetId' in p && Array.isArray((p as PresetConfig).nodes))
    );
  } catch {
    return [];
  }
}

function loadSavedSession(): SavedSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedSession>;
    if (!parsed || !Array.isArray(parsed.nodes)) return null;
    const validNodes = parsed.nodes.filter(
      (n): n is FilterNodeConfig => Boolean(n && typeof n.shaderId === 'string' && SHADER_DEF_MAP.has(n.shaderId))
    );
    return {
      activePresetId: typeof parsed.activePresetId === 'string' ? parsed.activePresetId : null,
      nodes: validNodes,
      selectedNodeId: typeof parsed.selectedNodeId === 'string' ? parsed.selectedNodeId : null,
      favorites: Array.isArray(parsed.favorites) ? parsed.favorites.filter((s): s is string => typeof s === 'string') : [],
      recents: Array.isArray(parsed.recents) ? parsed.recents.filter((s): s is string => typeof s === 'string') : [],
    };
  } catch {
    return null;
  }
}

export function usePipelineStore() {
  const initialSessionRef = useRef<SavedSession | null>(loadSavedSession());

  const [officialPresets, setOfficialPresets] = useState<PresetConfig[]>([]);
  const [customPresets, setCustomPresets] = useState<PresetConfig[]>(() => loadSavedCustomPresets());
  const [presetsLoading, setPresetsLoading] = useState(true);
  const [presetsError, setPresetsError] = useState<string | null>(null);

  const [activePresetId, setActivePresetId] = useState<string | null>(
    () => initialSessionRef.current?.activePresetId ?? null
  );
  const [nodes, setNodes] = useState<FilterNodeConfig[]>(
    () => initialSessionRef.current?.nodes ?? []
  );
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(
    () => initialSessionRef.current?.selectedNodeId ?? null
  );
  const [favoriteIds, setFavoriteIds] = useState<string[]>(
    () => initialSessionRef.current?.favorites ?? []
  );
  const [recentIds, setRecentIds] = useState<string[]>(
    () => initialSessionRef.current?.recents ?? []
  );

  const [past, setPast] = useState<FilterNodeConfig[][]>([]);
  const [future, setFuture] = useState<FilterNodeConfig[][]>([]);

  // P0 #2: Snapshot captured before a continuous slider drag, committed once on pointerup/change
  const dragOriginRef = useRef<FilterNodeConfig[] | null>(null);
  const nodesRef = useRef<FilterNodeConfig[]>(nodes);
  nodesRef.current = nodes;

  // Per-preset draft memory + explicit commit tracking ("选滤镜记忆选择 -> 调参 -> 顶栏点击应用")
  const presetDraftsRef = useRef<Map<string, FilterNodeConfig[]>>(new Map());
  const [hasUnappliedChanges, setHasUnappliedChanges] = useState(false);
  const [justAppliedToast, setJustAppliedToast] = useState(false);
  const [globalMix, setGlobalMixState] = useState<number>(1.0);
  const appliedTimerRef = useRef<number>(0);
  const committedBaselineRef = useRef<{
    nodes: FilterNodeConfig[];
    activePresetId: string | null;
  } | null>(null);

  // Load official presets from pure JSON (restore saved session if available)
  useEffect(() => {
    let cancelled = false;
    fetch('./presets/v1_presets.json')
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<PresetLibraryFile>;
      })
      .then((data) => {
        if (cancelled) return;
        const list = Array.isArray(data.presets) ? data.presets : [];
        setOfficialPresets(list);
        const restored = initialSessionRef.current;
        if ((!restored || restored.nodes.length === 0) && list.length > 0) {
          const initial = list[0];
          const cloned = cloneNodes(initial.nodes);
          setNodes(cloned);
          setActivePresetId(initial.presetId);
          setSelectedNodeId(cloned[cloned.length - 1]?.id ?? null);
          committedBaselineRef.current = {
            nodes: cloneNodes(cloned),
            activePresetId: initial.presetId,
          };
        } else if (restored) {
          committedBaselineRef.current = {
            nodes: cloneNodes(restored.nodes),
            activePresetId: restored.activePresetId,
          };
        }
        setPresetsLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setPresetsError(`加载 v1_presets.json 失败: ${err instanceof Error ? err.message : String(err)}`);
        setPresetsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // P1 #7: Persist current session to localStorage (debounced gently)
  useEffect(() => {
    if (presetsLoading) return;
    const timer = window.setTimeout(() => {
      try {
        const payload: SavedSession = {
          activePresetId,
          nodes,
          selectedNodeId,
          favorites: favoriteIds,
          recents: recentIds,
        };
        localStorage.setItem(SESSION_KEY, JSON.stringify(payload));
      } catch {
        // ignore quota errors
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [activePresetId, favoriteIds, nodes, presetsLoading, recentIds, selectedNodeId]);

  const commitNodes = useCallback(
    (updater: (prev: FilterNodeConfig[]) => FilterNodeConfig[], clearPresetMark = false) => {
      setNodes((prev) => {
        const next = updater(prev);
        setPast((h) => [...h.slice(-(MAX_HISTORY - 1)), cloneNodes(prev)]);
        setFuture([]);
        return next;
      });
      if (clearPresetMark) {
        setActivePresetId(null);
      }
      setHasUnappliedChanges(true);
    },
    []
  );

  // P0 #2: Slider batch undo support
  const beginParamEdit = useCallback(() => {
    if (!dragOriginRef.current) {
      dragOriginRef.current = cloneNodes(nodesRef.current);
    }
  }, []);

  const commitParamEdit = useCallback(() => {
    const origin = dragOriginRef.current;
    dragOriginRef.current = null;
    if (!origin) return;
    // Push origin snapshot only if params actually changed
    const origStr = JSON.stringify(origin);
    const currStr = JSON.stringify(nodesRef.current);
    if (origStr !== currStr) {
      setPast((h) => [...h.slice(-(MAX_HISTORY - 1)), origin]);
      setFuture([]);
    }
  }, []);

  const setGlobalMix = useCallback((mix: number) => {
    const clamped = Math.max(0, Math.min(1, Number.isFinite(mix) ? mix : 1));
    setGlobalMixState(clamped);
    setHasUnappliedChanges(true);
  }, []);

  const updateNodeOpacity = useCallback(
    (nodeId: string, opacity: number, recordImmediately = false) => {
      const clamped = Math.max(0, Math.min(1, Number.isFinite(opacity) ? opacity : 1));
      setHasUnappliedChanges(true);
      if (recordImmediately) {
        commitNodes((prev) =>
          prev.map((n) => (n.id === nodeId ? { ...n, opacity: clamped } : n))
        );
        return;
      }
      setNodes((prev) =>
        prev.map((n) => (n.id === nodeId ? { ...n, opacity: clamped } : n))
      );
    },
    [commitNodes]
  );

  const updateNodeParam = useCallback(
    (nodeId: string, key: string, value: ParamValue, recordImmediately = false) => {
      setHasUnappliedChanges(true);
      if (recordImmediately) {
        commitNodes((prev) =>
          prev.map((n) => (n.id === nodeId ? { ...n, params: { ...n.params, [key]: value } } : n))
        );
        return;
      }
      setNodes((prev) =>
        prev.map((n) => (n.id === nodeId ? { ...n, params: { ...n.params, [key]: value } } : n))
      );
    },
    [commitNodes]
  );

  // Select a preset into editable draft state, remembering any prior tweaks made to that preset during this session
  // and preserving any active non-destructive spatial_crop node at the front of the chain.
  const applyPreset = useCallback((preset: PresetConfig) => {
    const curNodes = nodesRef.current;
    const curCrop = curNodes.find((n) => n.shaderId === 'spatial_crop') ?? null;
    const curFilterNodes = curNodes.filter((n) => n.shaderId !== 'spatial_crop');

    // Remember current preset's tweaked params (excluding crop node) before switching away
    setActivePresetId((currPresetId) => {
      if (currPresetId && currPresetId !== preset.presetId && curFilterNodes.length > 0) {
        presetDraftsRef.current.set(currPresetId, cloneNodes(curFilterNodes));
      }
      return preset.presetId;
    });

    const remembered = presetDraftsRef.current.get(preset.presetId);
    let nextNodes = (remembered
      ? cloneNodes(remembered)
      : preset.nodes.map((n) => ({
          ...n,
          id: makeNodeId(n.shaderId),
          params: { ...getDefaultParams(n.shaderId), ...n.params },
        }))
    ).filter((n) => n.shaderId !== 'spatial_crop');

    if (curCrop) {
      nextNodes = [{ ...curCrop, params: { ...curCrop.params } }, ...nextNodes];
    }

    setNodes((prev) => {
      if (prev.length > 0) {
        setPast((h) => [...h.slice(-(MAX_HISTORY - 1)), cloneNodes(prev)]);
        setFuture([]);
      }
      return nextNodes;
    });
    setSelectedNodeId(nextNodes[nextNodes.length - 1]?.id ?? null);
    setRecentIds((prev) => [preset.presetId, ...prev.filter((id) => id !== preset.presetId)].slice(0, 8));
    setHasUnappliedChanges(true);
  }, []);

  /** Explicitly commit the currently selected filter + adjusted parameters as confirmed state */
  const confirmApplyCurrent = useCallback(() => {
    const snap = cloneNodes(nodesRef.current);
    committedBaselineRef.current = {
      nodes: snap,
      activePresetId,
    };
    if (activePresetId) {
      presetDraftsRef.current.set(activePresetId, cloneNodes(snap));
    }
    try {
      const payload: SavedSession = {
        activePresetId,
        nodes: snap,
        selectedNodeId,
        favorites: favoriteIds,
        recents: recentIds,
      };
      localStorage.setItem(SESSION_KEY, JSON.stringify(payload));
    } catch {
      // ignore storage errors
    }
    setHasUnappliedChanges(false);
    setJustAppliedToast(true);
    window.clearTimeout(appliedTimerRef.current);
    appliedTimerRef.current = window.setTimeout(() => setJustAppliedToast(false), 1400);
  }, [activePresetId, favoriteIds, recentIds, selectedNodeId]);

  const toggleFavoritePreset = useCallback((presetId: string) => {
    setFavoriteIds((prev) =>
      prev.includes(presetId) ? prev.filter((id) => id !== presetId) : [presetId, ...prev]
    );
  }, []);

  const toggleNode = useCallback(
    (nodeId: string) => {
      commitNodes((prev) =>
        prev.map((n) => (n.id === nodeId ? { ...n, enabled: !n.enabled } : n))
      );
    },
    [commitNodes]
  );

  const setNodeSampling = useCallback(
    (nodeId: string, sampling: SamplingMode) => {
      commitNodes((prev) =>
        prev.map((n) => {
          if (n.id !== nodeId) return n;
          const def = SHADER_DEF_MAP.get(n.shaderId);
          if (def?.forceNearest) return { ...n, sampling: 'nearest' };
          return { ...n, sampling };
        })
      );
    },
    [commitNodes]
  );

  const reorderNodes = useCallback(
    (fromIndex: number, toIndex: number) => {
      if (fromIndex === toIndex) return;
      commitNodes((prev) => {
        if (fromIndex < 0 || toIndex < 0 || fromIndex >= prev.length || toIndex >= prev.length) {
          return prev;
        }
        const copy = [...prev];
        const [moved] = copy.splice(fromIndex, 1);
        copy.splice(toIndex, 0, moved);
        return copy;
      }, true);
    },
    [commitNodes]
  );

  const moveNode = useCallback(
    (nodeId: string, delta: -1 | 1) => {
      commitNodes((prev) => {
        const idx = prev.findIndex((n) => n.id === nodeId);
        const target = idx + delta;
        if (idx < 0 || target < 0 || target >= prev.length) return prev;
        const copy = [...prev];
        const [moved] = copy.splice(idx, 1);
        copy.splice(target, 0, moved);
        return copy;
      }, true);
    },
    [commitNodes]
  );

  const addNode = useCallback(
    (shaderId: string, mode: 'append' | 'replace' = 'append') => {
      const def = SHADER_DEF_MAP.get(shaderId);
      if (!def) return;
      const newNode: FilterNodeConfig = {
        id: makeNodeId(shaderId),
        shaderId: def.shaderId,
        label: def.label,
        stage: def.stage,
        enabled: true,
        sampling: def.forceNearest ? 'nearest' : def.defaultSampling,
        params: getDefaultParams(def.shaderId),
      };
      commitNodes((prev) => (mode === 'replace' ? [newNode] : [...prev, newNode]), true);
      setSelectedNodeId(newNode.id);
    },
    [commitNodes]
  );

  const removeNode = useCallback(
    (nodeId: string) => {
      commitNodes((prev) => {
        const next = prev.filter((n) => n.id !== nodeId);
        setSelectedNodeId((curr) => (curr === nodeId ? (next[next.length - 1]?.id ?? null) : curr));
        return next;
      }, true);
    },
    [commitNodes]
  );

  const resetNodeParams = useCallback(
    (nodeId: string) => {
      commitNodes((prev) =>
        prev.map((n) => (n.id === nodeId ? { ...n, params: getDefaultParams(n.shaderId) } : n))
      );
    },
    [commitNodes]
  );

  const clearNodes = useCallback(() => {
    commitNodes(() => [], true);
    setSelectedNodeId(null);
  }, [commitNodes]);

  /** P1 #6 helper: One-click enable CRT glow flicker so static images animate for GIF/Video export */
  const enableCrtDynamicGlow = useCallback(() => {
    commitNodes((prev) => {
      const existing = prev.find((n) => n.shaderId === 'display_crt_lottes');
      if (existing) {
        return prev.map((n) =>
          n.id === existing.id
            ? { ...n, enabled: true, params: { ...n.params, glowFlickerEnabled: true } }
            : n
        );
      }
      const def = SHADER_DEF_MAP.get('display_crt_lottes')!;
      return [
        ...prev,
        {
          id: makeNodeId('display_crt_lottes'),
          shaderId: def.shaderId,
          label: def.label,
          stage: def.stage,
          enabled: true,
          sampling: def.defaultSampling,
          params: { ...getDefaultParams(def.shaderId), glowFlickerEnabled: true },
        },
      ];
    }, true);
  }, [commitNodes]);

  const selectRelativeNode = useCallback((delta: -1 | 1) => {
    setSelectedNodeId((curr) => {
      const list = nodesRef.current;
      if (list.length === 0) return null;
      const idx = list.findIndex((n) => n.id === curr);
      if (idx < 0) return list[0].id;
      const nextIdx = (idx + delta + list.length) % list.length;
      return list[nextIdx].id;
    });
  }, []);

  const undo = useCallback(() => {
    setPast((h) => {
      if (h.length === 0) return h;
      const previous = h[h.length - 1];
      setNodes((curr) => {
        setFuture((f) => [cloneNodes(curr), ...f.slice(0, MAX_HISTORY - 1)]);
        return previous;
      });
      return h.slice(0, -1);
    });
  }, []);

  const redo = useCallback(() => {
    setFuture((f) => {
      if (f.length === 0) return f;
      const next = f[0];
      setNodes((curr) => {
        setPast((h) => [...h.slice(-(MAX_HISTORY - 1)), cloneNodes(curr)]);
        return next;
      });
      return f.slice(1);
    });
  }, []);

  const saveCustomPreset = useCallback(
    (name: string, description: string): PresetConfig => {
      const preset: PresetConfig = {
        presetId: `custom_${Date.now().toString(36)}`,
        name: name.trim() || '自定义链路',
        category: 'custom',
        description: description.trim() || `包含 ${nodes.length} 个节点的自定义处理链`,
        version: 1,
        nodes: cloneNodes(nodes),
      };
      setCustomPresets((prev) => {
        const updated = [preset, ...prev];
        try {
          localStorage.setItem(CUSTOM_PRESETS_KEY, JSON.stringify(updated));
        } catch {
          // ignore
        }
        return updated;
      });
      setActivePresetId(preset.presetId);
      return preset;
    },
    [nodes]
  );

  const deleteCustomPreset = useCallback((presetId: string) => {
    setCustomPresets((prev) => {
      const updated = prev.filter((p) => p.presetId !== presetId);
      try {
        localStorage.setItem(CUSTOM_PRESETS_KEY, JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });
  }, []);

  const importPresetJson = useCallback(
    (jsonText: string): { ok: boolean; message: string } => {
      try {
        const parsed = JSON.parse(jsonText) as Partial<PresetConfig>;
        if (!parsed || !Array.isArray(parsed.nodes)) {
          return { ok: false, message: 'JSON 缺少有效的 nodes 数组。' };
        }
        const validNodes: FilterNodeConfig[] = [];
        for (const item of parsed.nodes) {
          if (!item || typeof item.shaderId !== 'string') continue;
          const def = SHADER_DEF_MAP.get(item.shaderId);
          if (!def) continue;
          validNodes.push({
            id: makeNodeId(def.shaderId),
            shaderId: def.shaderId,
            label: typeof item.label === 'string' ? item.label : def.label,
            stage: def.stage,
            enabled: item.enabled !== false,
            sampling: def.forceNearest
              ? 'nearest'
              : item.sampling === 'linear'
                ? 'linear'
                : 'nearest',
            params: { ...getDefaultParams(def.shaderId), ...(item.params ?? {}) },
          });
        }
        if (validNodes.length === 0) {
          return { ok: false, message: '未找到本版本支持的着色器节点。' };
        }
        const preset: PresetConfig = {
          presetId: `custom_${Date.now().toString(36)}`,
          name: typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name.trim() : '导入预设',
          category: 'custom',
          description: typeof parsed.description === 'string' ? parsed.description : '从 JSON 导入的处理链',
          version: 1,
          nodes: validNodes,
        };
        setCustomPresets((prev) => {
          const updated = [preset, ...prev];
          try {
            localStorage.setItem(CUSTOM_PRESETS_KEY, JSON.stringify(updated));
          } catch {
            // ignore
          }
          return updated;
        });
        applyPreset(preset);
        return { ok: true, message: `已导入预设「${preset.name}」（${validNodes.length} 个节点）` };
      } catch (err) {
        return {
          ok: false,
          message: `JSON 解析失败: ${err instanceof Error ? err.message : String(err)}`,
        };
      }
    },
    [applyPreset]
  );

  const exportCurrentChainJson = useCallback(
    (name: string, description: string): string => {
      const payload: PresetConfig = {
        presetId: `custom_${Date.now().toString(36)}`,
        name: name.trim() || '导出预设',
        category: 'custom',
        description: description.trim() || '旧时代影像模拟器 V1.0 处理链配置',
        version: 1,
        nodes: cloneNodes(nodes),
      };
      return JSON.stringify(payload, null, 2);
    },
    [nodes]
  );

  const allPresets = useMemo(
    () => [...officialPresets, ...customPresets],
    [officialPresets, customPresets]
  );

  const applyNodeParams = useCallback(
    (nodeId: string, params: Record<string, ParamValue>) => {
      commitNodes((prev) =>
        prev.map((n) =>
          n.id === nodeId ? { ...n, params: { ...getDefaultParams(n.shaderId), ...params } } : n
        )
      );
    },
    [commitNodes]
  );

  const upsertCropNode = useCallback(
    (cropParams: Record<string, ParamValue>) => {
      commitNodes((prev) => {
        const existing = prev.find((n) => n.shaderId === 'spatial_crop');
        if (existing) {
          return prev.map((n) =>
            n.id === existing.id
              ? { ...n, enabled: true, params: { ...getDefaultParams('spatial_crop'), ...cropParams } }
              : n
          );
        }
        const def = SHADER_DEF_MAP.get('spatial_crop');
        if (!def) return prev;
        const node: FilterNodeConfig = {
          id: makeNodeId('spatial_crop'),
          shaderId: 'spatial_crop',
          label: def.label,
          stage: def.stage,
          enabled: true,
          sampling: def.defaultSampling,
          params: { ...getDefaultParams('spatial_crop'), ...cropParams },
        };
        return [node, ...prev];
      });
    },
    [commitNodes]
  );

  const removeCropNode = useCallback(() => {
    commitNodes((prev) => prev.filter((n) => n.shaderId !== 'spatial_crop'));
  }, [commitNodes]);

  return {
    officialPresets,
    customPresets,
    allPresets,
    presetsLoading,
    presetsError,
    activePresetId,
    nodes,
    selectedNodeId,
    setSelectedNodeId,
    favoriteIds,
    recentIds,
    canUndo: past.length > 0,
    canRedo: future.length > 0,
    hasUnappliedChanges,
    justAppliedToast,
    globalMix,
    setGlobalMix,
    applyPreset,
    confirmApplyCurrent,
    toggleFavoritePreset,
    toggleNode,
    setNodeSampling,
    reorderNodes,
    moveNode,
    addNode,
    removeNode,
    beginParamEdit,
    commitParamEdit,
    updateNodeParam,
    updateNodeOpacity,
    applyNodeParams,
    upsertCropNode,
    removeCropNode,
    resetNodeParams,
    clearNodes,
    enableCrtDynamicGlow,
    selectRelativeNode,
    undo,
    redo,
    saveCustomPreset,
    deleteCustomPreset,
    importPresetJson,
    exportCurrentChainJson,
  };
}
