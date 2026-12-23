import { Capacitor } from '@capacitor/core';
import { useCallback, useEffect, useRef, useState } from 'react';

export type UpdateCheckStatus =
  | 'idle'
  | 'checking'
  | 'up_to_date'
  | 'update_available'
  | 'updating'
  | 'offline'
  | 'native'
  | 'dev';

export interface AppUpdateState {
  currentVersion: string;
  remoteVersion: string | null;
  status: UpdateCheckStatus;
  updateAvailable: boolean;
  dismissed: boolean;
  lastCheckedAt: number | null;
  checkForUpdates: () => Promise<UpdateCheckStatus>;
  applyUpdate: () => Promise<void>;
  dismissBanner: () => void;
}

const CURRENT_VERSION =
  typeof __APP_BUILD_VERSION__ === 'string' ? __APP_BUILD_VERSION__ : 'dev';

export function useAppUpdate(): AppUpdateState {
  const [status, setStatus] = useState<UpdateCheckStatus>(
    !import.meta.env.PROD ? 'dev' : Capacitor.isNativePlatform() ? 'native' : 'idle'
  );
  const [remoteVersion, setRemoteVersion] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [lastCheckedAt, setLastCheckedAt] = useState<number | null>(null);

  const registrationRef = useRef<ServiceWorkerRegistration | null>(null);
  const waitingWorkerRef = useRef<ServiceWorker | null>(null);
  const reloadingRef = useRef(false);

  const markUpdateFound = useCallback((nextVersion?: string | null) => {
    if (nextVersion) setRemoteVersion(nextVersion);
    setStatus('update_available');
    setDismissed(false);
  }, []);

  const checkVersionManifest = useCallback(async (): Promise<'update' | 'same' | 'offline'> => {
    try {
      const res = await fetch(`./version.json?t=${Date.now()}`, {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache' },
      });
      if (!res.ok) return 'offline';
      const data = (await res.json()) as { version?: string };
      const remote = typeof data.version === 'string' ? data.version.trim() : '';
      if (!remote) return 'same';
      if (remote !== CURRENT_VERSION) {
        markUpdateFound(remote);
        return 'update';
      }
      return 'same';
    } catch {
      return 'offline';
    }
  }, [markUpdateFound]);

  const checkForUpdates = useCallback(async (): Promise<UpdateCheckStatus> => {
    if (!import.meta.env.PROD) {
      setStatus('dev');
      return 'dev';
    }
    if (Capacitor.isNativePlatform()) {
      setStatus('native');
      return 'native';
    }
    setStatus('checking');
    setLastCheckedAt(Date.now());

    // 1. Ping Service Worker update check (bypasses HTTP cache via updateViaCache: 'none')
    const reg = registrationRef.current;
    if (reg) {
      try {
        await reg.update();
        if (reg.waiting) {
          waitingWorkerRef.current = reg.waiting;
          markUpdateFound(remoteVersion);
          return 'update_available';
        }
      } catch {
        // continue to version.json check
      }
    }

    // 2. Compare fresh version.json against compiled __APP_BUILD_VERSION__
    const result = await checkVersionManifest();
    if (result === 'update') return 'update_available';
    if (result === 'offline') {
      setStatus('offline');
      return 'offline';
    }
    setStatus('up_to_date');
    return 'up_to_date';
  }, [checkVersionManifest, markUpdateFound, remoteVersion]);

  const applyUpdate = useCallback(async () => {
    setStatus('updating');

    // Reload cleanly once the new SW takes control
    const triggerReload = () => {
      if (reloadingRef.current) return;
      reloadingRef.current = true;
      window.location.reload();
    };

    const waiting = waitingWorkerRef.current ?? registrationRef.current?.waiting ?? null;
    if (waiting) {
      waiting.postMessage({ type: 'SKIP_WAITING' });
      window.setTimeout(triggerReload, 1500);
      return;
    }

    // Fallback when update was detected via version.json without a waiting SW
    try {
      const reg = registrationRef.current;
      reg?.active?.postMessage({ type: 'CLEAR_CACHES' });
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(
          keys.filter((k) => k.startsWith('retro-media-sim-')).map((k) => caches.delete(k))
        );
      }
      await reg?.update().catch(() => undefined);
    } catch {
      // ignore cleanup errors and reload anyway
    }
    triggerReload();
  }, []);

  useEffect(() => {
    // Inside Capacitor native APK, assets are bundled locally off-disk; skip Web SW registration
    if (!import.meta.env.PROD || Capacitor.isNativePlatform()) return;

    let unmounted = false;
    // Only reload on controllerchange if an OLD controller already existed when the page booted
    // (prevents first-ever SW install + clients.claim() from triggering an unexpected reload!)
    let hadController = Boolean('serviceWorker' in navigator && navigator.serviceWorker.controller);

    const onControllerChange = () => {
      if (!hadController) {
        hadController = true;
        return;
      }
      if (reloadingRef.current) return;
      reloadingRef.current = true;
      window.location.reload();
    };

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);

      navigator.serviceWorker
        .register('./sw.js', { updateViaCache: 'none' })
        .then((reg) => {
          if (unmounted) return;
          registrationRef.current = reg;

          if (reg.waiting && navigator.serviceWorker.controller) {
            waitingWorkerRef.current = reg.waiting;
            markUpdateFound();
          }

          reg.addEventListener('updatefound', () => {
            const installing = reg.installing;
            if (!installing) return;
            installing.addEventListener('statechange', () => {
              if (installing.state === 'installed' && navigator.serviceWorker.controller) {
                waitingWorkerRef.current = installing;
                void checkVersionManifest().then((r) => {
                  if (r !== 'update') markUpdateFound();
                });
              }
            });
          });
        })
        .catch(() => {
          // SW unavailable (e.g. private browsing); version.json polling still handles updates
        });
    }

    // Initial check shortly after boot + re-check whenever user resumes app or reconnects online
    const bootTimer = window.setTimeout(() => {
      void checkVersionManifest();
    }, 1200);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void checkForUpdates();
      }
    };
    const onOnline = () => {
      void checkForUpdates();
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('online', onOnline);

    return () => {
      unmounted = true;
      window.clearTimeout(bootTimer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', onOnline);
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
      }
    };
  }, [checkForUpdates, checkVersionManifest, markUpdateFound]);

  return {
    currentVersion: CURRENT_VERSION,
    remoteVersion,
    status,
    updateAvailable: status === 'update_available' || status === 'updating',
    dismissed,
    lastCheckedAt,
    checkForUpdates,
    applyUpdate,
    dismissBanner: () => setDismissed(true),
  };
}
