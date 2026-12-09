import * as MediaLibrary from 'expo-media-library';

/**
 * A lightweight, in-memory index of the whole photo library.
 *
 * Every screen used to page through the entire library on its own (and the
 * home screen did it on every focus). This module scans once, keeps only the
 * fields the app needs, shares the result between screens and re-scans only
 * after the library actually changes.
 */
export type IndexedAsset = {
  id: string;
  uri: string;
  filename: string;
  mediaType: MediaLibrary.MediaTypeValue;
  mediaSubtypes: string[];
  width: number;
  height: number;
  creationTime: number;
  duration: number;
};

const PAGE_SIZE = 1000;

let cache: IndexedAsset[] | null = null;
let inflight: Promise<IndexedAsset[]> | null = null;
let dirty = false;
let version = 0;
let subscription: { remove: () => void } | null = null;
const listeners = new Set<() => void>();

function toIndexed(asset: MediaLibrary.Asset): IndexedAsset {
  return {
    id: asset.id,
    uri: asset.uri,
    filename: asset.filename,
    mediaType: asset.mediaType,
    mediaSubtypes: asset.mediaSubtypes ?? [],
    width: asset.width,
    height: asset.height,
    creationTime: asset.creationTime,
    duration: asset.duration,
  };
}

function ensureSubscribed() {
  if (subscription) return;
  try {
    subscription = MediaLibrary.addListener(event => {
      // Album membership / favorite flag changes (e.g. our own "收藏" album sync)
      // don't add or remove photos, so they don't need a rescan.
      const onlyUpdates =
        event.hasIncrementalChanges &&
        !event.insertedAssets?.length &&
        !event.deletedAssets?.length;
      if (onlyUpdates) return;
      dirty = true;
      listeners.forEach(listener => listener());
    });
  } catch {
    // Listener is unavailable on some platforms (e.g. web) – we simply never auto-refresh.
  }
}

async function scanLibrary(): Promise<IndexedAsset[]> {
  const assets: IndexedAsset[] = [];
  let after: string | undefined;
  let hasNextPage = true;

  while (hasNextPage) {
    const page = await MediaLibrary.getAssetsAsync({
      mediaType: [MediaLibrary.MediaType.photo, MediaLibrary.MediaType.video],
      sortBy: [[MediaLibrary.SortBy.creationTime, false]],
      first: PAGE_SIZE,
      after,
    });
    for (const asset of page.assets) assets.push(toIndexed(asset));
    hasNextPage = page.hasNextPage;
    after = page.endCursor;
  }

  return assets;
}

/** Returns the cached index, scanning the library only when needed. */
export function getLibraryIndex(options: { force?: boolean } = {}): Promise<IndexedAsset[]> {
  ensureSubscribed();

  if (cache && !dirty && !options.force) {
    return Promise.resolve(cache);
  }
  if (inflight) {
    return inflight;
  }

  dirty = false;
  inflight = scanLibrary()
    .then(result => {
      cache = result;
      version += 1;
      return result;
    })
    .catch(error => {
      dirty = true; // try again next time instead of treating the old cache as fresh
      throw error;
    })
    .finally(() => {
      inflight = null;
    });

  return inflight;
}

/** Increments every time a fresh scan finishes; lets screens skip recomputation. */
export function getLibraryIndexVersion() {
  return version;
}

/** True when the library changed since the last scan. */
export function isLibraryIndexStale() {
  return cache === null || dirty;
}

/** Drop ids from the cache right away (e.g. after we deleted them ourselves). */
export function removeFromLibraryIndex(ids: string[]) {
  if (!cache || ids.length === 0) return;
  const removed = new Set(ids);
  cache = cache.filter(asset => !removed.has(asset.id));
  version += 1;
}

/** Subscribe to "library changed" notifications. Returns an unsubscribe function. */
export function onLibraryChanged(listener: () => void) {
  ensureSubscribed();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getMonthKey(timestamp: number): string {
  const date = new Date(timestamp);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

export function groupByMonth<T extends { creationTime: number }>(assets: T[]): Record<string, T[]> {
  const groups: Record<string, T[]> = {};
  for (const asset of assets) {
    const key = getMonthKey(asset.creationTime);
    (groups[key] ??= []).push(asset);
  }
  return groups;
}

export function isScreenshot(asset: IndexedAsset) {
  return asset.mediaSubtypes.includes('screenshot');
}

export function isPhoto(asset: IndexedAsset) {
  return asset.mediaType === MediaLibrary.MediaType.photo;
}
