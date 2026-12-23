import { useCallback, useEffect, useState } from 'react';
import type { LayoutPreference, ResolvedLayout } from '../types/media';

const LAYOUT_PREF_KEY = 'retro_media_sim_layout_pref_v1';

interface ViewportMetrics {
  width: number;
  height: number;
  coarsePointer: boolean;
}

function readViewportMetrics(): ViewportMetrics {
  if (typeof window === 'undefined') {
    return { width: 1280, height: 800, coarsePointer: false };
  }
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  return {
    width: window.innerWidth,
    height: window.innerHeight,
    coarsePointer: coarse,
  };
}

function loadSavedPreference(): LayoutPreference {
  try {
    const raw = localStorage.getItem(LAYOUT_PREF_KEY);
    if (raw === 'auto' || raw === 'mobile' || raw === 'tablet' || raw === 'desktop') {
      return raw;
    }
  } catch {
    // ignore
  }
  return 'auto';
}

function detectAutoLayout(m: ViewportMetrics): ResolvedLayout {
  const shortSide = Math.min(m.width, m.height);
  const isLandscape = m.width > m.height;

  // Section 7 three-signal rules:
  // 1. Short side < 500 -> phone (portrait vs landscape)
  if (shortSide < 500) {
    return isLandscape ? 'mobile-landscape' : 'mobile-portrait';
  }
  // 2. 500 <= width < 1200, OR coarse pointer & width < 1400 -> tablet
  if (m.width < 1200 || (m.coarsePointer && m.width < 1400)) {
    return 'tablet';
  }
  // 3. width >= 1200 && fine pointer -> desktop
  return 'desktop';
}

export function useLayoutMode() {
  const [preference, setPreferenceState] = useState<LayoutPreference>(() => loadSavedPreference());
  const [metrics, setMetrics] = useState<ViewportMetrics>(() => readViewportMetrics());

  useEffect(() => {
    let timer = 0;
    const scheduleUpdate = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        setMetrics(readViewportMetrics());
      }, 150);
    };

    const mq = window.matchMedia?.('(pointer: coarse)');
    window.addEventListener('resize', scheduleUpdate);
    window.addEventListener('orientationchange', scheduleUpdate);
    mq?.addEventListener?.('change', scheduleUpdate);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('resize', scheduleUpdate);
      window.removeEventListener('orientationchange', scheduleUpdate);
      mq?.removeEventListener?.('change', scheduleUpdate);
    };
  }, []);

  const setPreference = useCallback((next: LayoutPreference) => {
    setPreferenceState(next);
    try {
      localStorage.setItem(LAYOUT_PREF_KEY, next);
    } catch {
      // ignore
    }
  }, []);

  let resolvedLayout: ResolvedLayout;
  if (preference === 'auto') {
    resolvedLayout = detectAutoLayout(metrics);
  } else if (preference === 'mobile') {
    // On desktop screens simulating mobile, default to portrait phone frame; on real landscape narrow screen, keep landscape
    const shortSide = Math.min(metrics.width, metrics.height);
    resolvedLayout =
      shortSide < 500 && metrics.width > metrics.height ? 'mobile-landscape' : 'mobile-portrait';
  } else if (preference === 'tablet') {
    resolvedLayout = 'tablet';
  } else {
    resolvedLayout = 'desktop';
  }

  const isSimulatedPhoneFrame = preference === 'mobile' && metrics.width >= 900;

  return {
    preference,
    setPreference,
    resolvedLayout,
    isManual: preference !== 'auto',
    isSimulatedPhoneFrame,
    metrics,
  };
}
