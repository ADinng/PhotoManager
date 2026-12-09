import AsyncStorage from '@react-native-async-storage/async-storage';

import { getMonthKey } from './media-index';

const REVIEWED_ASSETS_KEY = 'reviewedAssetsByMonth';

export type ReviewedAssetsByMonth = Record<string, string[]>;
type AssetGroup = { id: string };

/**
 * Reviewed ids are kept in memory (as Sets) and persisted in the background.
 * Previously every swipe re-read and re-wrote the whole JSON blob, which got
 * slower the more photos you had reviewed.
 */
let memory: Map<string, Set<string>> | null = null;
let loading: Promise<Map<string, Set<string>>> | null = null;
let writeChain: Promise<void> = Promise.resolve();
let writeScheduled = false;
let generation = 0;

export const getMonthKeyForTimestamp = getMonthKey;

function normalizeReviewedAssets(raw: unknown): Map<string, Set<string>> {
  const result = new Map<string, Set<string>>();
  if (!raw || typeof raw !== 'object') {
    return result;
  }

  for (const [monthKey, assetIds] of Object.entries(raw as Record<string, unknown>)) {
    if (!Array.isArray(assetIds)) continue;
    const ids = assetIds.filter((assetId): assetId is string => typeof assetId === 'string');
    if (ids.length > 0) result.set(monthKey, new Set(ids));
  }

  return result;
}

async function getMemory(): Promise<Map<string, Set<string>>> {
  if (memory) return memory;
  if (!loading) {
    const startedAt = generation;
    loading = AsyncStorage.getItem(REVIEWED_ASSETS_KEY)
      .then(stored => normalizeReviewedAssets(stored ? JSON.parse(stored) : {}))
      .catch(() => new Map<string, Set<string>>())
      .then(map => {
        // A reset happened while we were loading: keep the reset, drop the stale data.
        if (startedAt !== generation) return memory ?? new Map<string, Set<string>>();
        memory = map;
        return map;
      });
  }
  return loading;
}

function serialize(map: Map<string, Set<string>>): string {
  const plain: ReviewedAssetsByMonth = {};
  map.forEach((ids, monthKey) => {
    if (ids.size > 0) plain[monthKey] = Array.from(ids);
  });
  return JSON.stringify(plain);
}

/** Coalesces bursts of swipes into a single write, and never runs two writes at once. */
function schedulePersist() {
  if (writeScheduled) return;
  writeScheduled = true;
  writeChain = writeChain
    .then(() => new Promise<void>(resolve => setTimeout(resolve, 300)))
    .then(async () => {
      writeScheduled = false;
      if (memory) {
        await AsyncStorage.setItem(REVIEWED_ASSETS_KEY, serialize(memory));
      }
    })
    .catch(() => {
      writeScheduled = false;
    });
}

/** Wait for pending writes (useful before the app goes to the background). */
export async function flushReviewProgress(): Promise<void> {
  if (writeScheduled && memory) {
    // Skip the debounce: write now.
    await AsyncStorage.setItem(REVIEWED_ASSETS_KEY, serialize(memory)).catch(() => undefined);
  }
  await writeChain;
}

export async function loadReviewedAssetsMap(): Promise<ReviewedAssetsByMonth> {
  return JSON.parse(serialize(await getMemory()));
}

export async function markAssetReviewed(monthKey: string, assetId: string): Promise<boolean> {
  const map = await getMemory();
  let ids = map.get(monthKey);
  if (!ids) {
    ids = new Set();
    map.set(monthKey, ids);
  }
  if (ids.has(assetId)) return false;
  ids.add(assetId);
  schedulePersist();
  return true;
}

export async function unmarkAssetReviewed(monthKey: string, assetId: string): Promise<boolean> {
  const map = await getMemory();
  const ids = map.get(monthKey);
  if (!ids || !ids.delete(assetId)) return false;
  if (ids.size === 0) map.delete(monthKey);
  schedulePersist();
  return true;
}

export async function getReviewedCountsForGroups(
  groups: Record<string, AssetGroup[]>
): Promise<Record<string, number>> {
  const map = await getMemory();
  const counts: Record<string, number> = {};

  for (const [monthKey, assets] of Object.entries(groups)) {
    const ids = map.get(monthKey);
    counts[monthKey] = ids ? assets.reduce((count, asset) => count + (ids.has(asset.id) ? 1 : 0), 0) : 0;
  }

  return counts;
}

/** Clears all review progress (used by the "reset progress" action in Stats). */
export async function resetReviewProgress(): Promise<void> {
  generation += 1;
  memory = new Map();
  loading = Promise.resolve(memory);
  await writeChain;
  await AsyncStorage.removeItem(REVIEWED_ASSETS_KEY);
}

/** Returns a synchronous "was this asset reviewed?" lookup over the current progress. */
export async function getReviewedLookup(): Promise<(asset: { id: string; creationTime: number }) => boolean> {
  const map = await getMemory();
  // Read `memory` at call time so a reset is reflected in screens already open.
  return asset => (memory ?? map).get(getMonthKey(asset.creationTime))?.has(asset.id) ?? false;
}
