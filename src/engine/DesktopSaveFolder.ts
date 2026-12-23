import { Capacitor } from '@capacitor/core';

/**
 * Desktop Default Export Folder Persistence (File System Access API + IndexedDB).
 * Lets Chromium desktop users pick a default export directory once and automatically
 * write PNG/JPG/GIF/Video exports directly into that folder across reloads.
 */

export interface FsWritableFileStream {
  write: (data: Blob | ArrayBuffer | Uint8Array | string) => Promise<void>;
  close: () => Promise<void>;
}

export interface FsFileHandle {
  kind: 'file';
  name: string;
  createWritable: () => Promise<FsWritableFileStream>;
}

export interface FsDirectoryHandle {
  kind: 'directory';
  name: string;
  queryPermission?: (desc?: { mode?: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (desc?: { mode?: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  getFileHandle: (name: string, options?: { create?: boolean }) => Promise<FsFileHandle>;
}

interface DirectoryPickerWindow extends Window {
  showDirectoryPicker?: (options?: {
    id?: string;
    mode?: 'read' | 'readwrite';
    startIn?: 'desktop' | 'documents' | 'downloads' | 'music' | 'pictures' | 'videos';
  }) => Promise<FsDirectoryHandle>;
}

export interface SavedExportDirectory {
  handle: FsDirectoryHandle;
  name: string;
}

const DB_NAME = 'retro_media_sim_fs_v1';
const STORE_NAME = 'handles';
const KEY_DEFAULT_EXPORT_DIR = 'default_export_dir';

function openHandleDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB 不可用'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('无法打开本地存储数据库'));
  });
}

export function isDesktopDirectoryPickerSupported(): boolean {
  if (typeof window === 'undefined' || Capacitor.isNativePlatform()) return false;
  return typeof (window as DirectoryPickerWindow).showDirectoryPicker === 'function';
}

export async function loadDefaultExportDirectory(): Promise<SavedExportDirectory | null> {
  if (!isDesktopDirectoryPickerSupported()) return null;
  try {
    const db = await openHandleDb();
    const handle = await new Promise<FsDirectoryHandle | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(KEY_DEFAULT_EXPORT_DIR);
      req.onsuccess = () => resolve(req.result as FsDirectoryHandle | undefined);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (!handle || handle.kind !== 'directory') return null;
    return { handle, name: handle.name };
  } catch {
    return null;
  }
}

export async function pickDefaultExportDirectory(): Promise<SavedExportDirectory | null> {
  if (!isDesktopDirectoryPickerSupported()) return null;
  const picker = (window as DirectoryPickerWindow).showDirectoryPicker;
  if (!picker) return null;

  try {
    const handle = await picker({
      id: 'retro-media-sim-export',
      mode: 'readwrite',
      startIn: 'pictures',
    });
    // Persist directory handle in IndexedDB best-effort (Incognito/private mode may reject IDB,
    // yet the picked handle should still remain active for the current session)
    try {
      const db = await openHandleDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(handle, KEY_DEFAULT_EXPORT_DIR);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    } catch {
      // keep active in-memory for current session
    }
    return { handle, name: handle.name };
  } catch (err) {
    if ((err as DOMException)?.name === 'AbortError') return null;
    throw err;
  }
}

export async function clearDefaultExportDirectory(): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  try {
    const db = await openHandleDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(KEY_DEFAULT_EXPORT_DIR);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore cleanup failures
  }
}

async function ensureWritePermission(handle: FsDirectoryHandle): Promise<boolean> {
  if (typeof handle.queryPermission === 'function') {
    const state = await handle.queryPermission({ mode: 'readwrite' });
    if (state === 'granted') return true;
  }
  if (typeof handle.requestPermission === 'function') {
    const req = await handle.requestPermission({ mode: 'readwrite' });
    return req === 'granted';
  }
  return true;
}

async function resolveUniqueFilename(dir: FsDirectoryHandle, filename: string): Promise<string> {
  const safe = filename.replace(/[\\/:*?"<>|]/g, '_') || 'retro-export.png';
  const exists = async (name: string): Promise<boolean> => {
    try {
      await dir.getFileHandle(name, { create: false });
      return true;
    } catch {
      return false;
    }
  };

  if (!(await exists(safe))) return safe;
  const dot = safe.lastIndexOf('.');
  const base = dot > 0 ? safe.substring(0, dot) : safe;
  const ext = dot > 0 ? safe.substring(dot) : '';
  for (let i = 2; i < 1000; i++) {
    const candidate = `${base}_${i}${ext}`;
    if (!(await exists(candidate))) return candidate;
  }
  return `${base}_${Date.now()}${ext}`;
}

export async function writeBlobToSavedDirectory(
  handle: FsDirectoryHandle,
  filename: string,
  blob: Blob
): Promise<{ savedFilename: string; directoryName: string }> {
  const granted = await ensureWritePermission(handle);
  if (!granted) {
    throw new Error('未获得该目录的写入授权');
  }
  const uniqueName = await resolveUniqueFilename(handle, filename);
  const fileHandle = await handle.getFileHandle(uniqueName, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(blob);
  await writable.close();
  return {
    savedFilename: uniqueName,
    directoryName: handle.name,
  };
}
