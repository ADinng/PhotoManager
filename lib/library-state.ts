import AsyncStorage from '@react-native-async-storage/async-storage';
import * as MediaLibrary from 'expo-media-library';
import { Platform } from 'react-native';

export type AssetRef = {
  id: string;
  uri: string;
};

const FAVORITES_KEY = 'favorites';
const PENDING_DELETE_KEY = 'pendingDelete';

/** Name of the album favorites are mirrored into, visible in the iOS Photos app. */
export const FAVORITES_ALBUM_NAME = 'PhotoManager 收藏';

function dedupeAssets(items: AssetRef[]): AssetRef[] {
  const seen = new Set<string>();
  return items.filter(item => {
    if (!item || typeof item.id !== 'string' || seen.has(item.id)) {
      return false;
    }
    seen.add(item.id);
    return true;
  });
}

/**
 * Older versions stored the full-resolution file:// localUri. Those paths are
 * not reliably readable in a later session, so on iOS rebuild the cheap
 * ph://<localIdentifier> uri from the id (that's exactly what expo-media-library uses).
 */
function migrateUri(item: AssetRef): AssetRef {
  if (Platform.OS === 'ios' && !item.uri?.startsWith('ph://')) {
    return { id: item.id, uri: `ph://${item.id}` };
  }
  return item;
}

async function loadList(key: string): Promise<AssetRef[]> {
  try {
    const stored = await AsyncStorage.getItem(key);
    return stored ? dedupeAssets(JSON.parse(stored)).map(migrateUri) : [];
  } catch {
    return [];
  }
}

/**
 * All read-modify-write operations on the stored lists go through this queue,
 * so quick taps (favorite on/off, swipe while a screen reloads) can't
 * interleave and overwrite each other.
 */
let queue: Promise<unknown> = Promise.resolve();
function serialized<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.catch(() => undefined);
  return run;
}

async function saveList(key: string, items: AssetRef[]): Promise<void> {
  const deduped = dedupeAssets(items);
  if (deduped.length === 0) {
    await AsyncStorage.removeItem(key);
    return;
  }
  await AsyncStorage.setItem(key, JSON.stringify(deduped));
}

/** Store the light-weight library uri (ph://… on iOS); expo-image renders it directly. */
export function toAssetRef(asset: { id: string; uri: string }): AssetRef {
  return { id: asset.id, uri: asset.uri };
}

// Reads also go through the queue so they observe every write issued before them.
export const loadFavorites = () => serialized(() => loadList(FAVORITES_KEY));
export const saveFavorites = (items: AssetRef[]) => serialized(() => saveList(FAVORITES_KEY, items));
export const loadPendingDelete = () => serialized(() => loadList(PENDING_DELETE_KEY));
export const savePendingDelete = (items: AssetRef[]) => serialized(() => saveList(PENDING_DELETE_KEY, items));

/** Adds items to the pending-delete list, skipping ones already there. Returns the new list. */
export function addToPendingDelete(items: AssetRef[]): Promise<AssetRef[]> {
  return serialized(async () => {
    const merged = dedupeAssets([...(await loadList(PENDING_DELETE_KEY)), ...items]);
    await saveList(PENDING_DELETE_KEY, merged);
    return merged;
  });
}

/** Removes ids from the pending-delete list. Returns the new list. */
export function removeFromPendingDelete(ids: string[]): Promise<AssetRef[]> {
  const remove = new Set(ids);
  return serialized(async () => {
    const updated = (await loadList(PENDING_DELETE_KEY)).filter(item => !remove.has(item.id));
    await saveList(PENDING_DELETE_KEY, updated);
    return updated;
  });
}

let favoritesAlbum: MediaLibrary.Album | null = null;

/**
 * Mirror a favorite into a real album in the Photos app. (The old code passed
 * the string 'Favorites' as an album id, which always failed silently.)
 * Best effort: failures never block the in-app favorite.
 */
async function addToFavoritesAlbum(assetId: string) {
  if (Platform.OS === 'web') return;
  try {
    if (!favoritesAlbum) {
      favoritesAlbum = await MediaLibrary.getAlbumAsync(FAVORITES_ALBUM_NAME);
    }
    if (favoritesAlbum) {
      await MediaLibrary.addAssetsToAlbumAsync([assetId], favoritesAlbum, false);
    } else {
      favoritesAlbum = await MediaLibrary.createAlbumAsync(FAVORITES_ALBUM_NAME, assetId, false);
    }
  } catch (error) {
    favoritesAlbum = null;
    console.log('同步到相册失败', error);
  }
}

async function removeFromFavoritesAlbum(assetId: string) {
  if (Platform.OS === 'web') return;
  try {
    const album = favoritesAlbum ?? (await MediaLibrary.getAlbumAsync(FAVORITES_ALBUM_NAME));
    if (album) {
      await MediaLibrary.removeAssetsFromAlbumAsync([assetId], album);
    }
  } catch {}
}

/** Adds a favorite (no-op if already there). Returns the updated list. */
export function addFavorite(asset: { id: string; uri: string }): Promise<AssetRef[]> {
  return serialized(async () => {
    const existing = await loadList(FAVORITES_KEY);
    if (existing.some(item => item.id === asset.id)) {
      return existing;
    }
    const updated = [...existing, toAssetRef(asset)];
    await saveList(FAVORITES_KEY, updated);
    void addToFavoritesAlbum(asset.id);
    return updated;
  });
}

/** Removes a favorite. Returns the updated list. */
export function removeFavorite(assetId: string): Promise<AssetRef[]> {
  return serialized(async () => {
    const updated = (await loadList(FAVORITES_KEY)).filter(item => item.id !== assetId);
    await saveList(FAVORITES_KEY, updated);
    void removeFromFavoritesAlbum(assetId);
    return updated;
  });
}

/** Forget ids that no longer exist in the library (after a permanent delete). */
export function forgetAssets(ids: string[]): Promise<void> {
  if (ids.length === 0) return Promise.resolve();
  const gone = new Set(ids);
  return serialized(async () => {
    const [favorites, pending] = await Promise.all([loadList(FAVORITES_KEY), loadList(PENDING_DELETE_KEY)]);
    await Promise.all([
      saveList(FAVORITES_KEY, favorites.filter(item => !gone.has(item.id))),
      saveList(PENDING_DELETE_KEY, pending.filter(item => !gone.has(item.id))),
    ]);
  });
}
