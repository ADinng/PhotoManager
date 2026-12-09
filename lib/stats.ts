import AsyncStorage from '@react-native-async-storage/async-storage';
import { File } from 'expo-file-system';
import * as MediaLibrary from 'expo-media-library';

const STORAGE_STATS_KEY = 'storageStats_v1';

export type StorageStats = {
  deletedCount: number;
  savedBytes: number;
};

const DEFAULT_STATS: StorageStats = {
  deletedCount: 0,
  savedBytes: 0,
};

export async function loadStorageStats(): Promise<StorageStats> {
  try {
    const stored = await AsyncStorage.getItem(STORAGE_STATS_KEY);
    if (!stored) {
      return DEFAULT_STATS;
    }

    const parsed = JSON.parse(stored);
    return {
      deletedCount: typeof parsed.deletedCount === 'number' ? parsed.deletedCount : 0,
      savedBytes: typeof parsed.savedBytes === 'number' ? parsed.savedBytes : 0,
    };
  } catch {
    return DEFAULT_STATS;
  }
}

export async function saveStorageStats(stats: StorageStats): Promise<void> {
  await AsyncStorage.setItem(STORAGE_STATS_KEY, JSON.stringify(stats));
}

export async function recordDeletedAssets(count: number, bytes: number): Promise<void> {
  const current = await loadStorageStats();
  await saveStorageStats({
    deletedCount: current.deletedCount + count,
    savedBytes: current.savedBytes + bytes,
  });
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }

  const units = ['KB', 'MB', 'GB', 'TB'];
  let size = bytes / 1024;
  let unitIndex = 0;

  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex += 1;
  }

  return `${size.toFixed(size >= 100 ? 0 : size >= 10 ? 1 : 2)} ${units[unitIndex]}`;
}

/**
 * expo-media-library does not expose file sizes, so read the size of the
 * local file instead. Returns 0 for iCloud-only assets (we never trigger a
 * download just to measure).
 */
export async function getAssetFileSize(id: string): Promise<number> {
  try {
    const info = await MediaLibrary.getAssetInfoAsync(id, { shouldDownloadFromNetwork: false });
    if (!info.localUri) return 0;
    const size = new File(info.localUri.split('#')[0]).size;
    return typeof size === 'number' && Number.isFinite(size) ? size : 0;
  } catch {
    return 0;
  }
}

/** Sum of file sizes, looked up a few at a time. */
export async function sumFileSizes(ids: string[], concurrency = 16): Promise<number> {
  let total = 0;
  for (let i = 0; i < ids.length; i += concurrency) {
    const sizes = await Promise.all(ids.slice(i, i + concurrency).map(getAssetFileSize));
    total += sizes.reduce((a, b) => a + b, 0);
  }
  return total;
}
