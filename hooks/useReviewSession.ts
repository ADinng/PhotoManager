import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';

import type { DeckAsset } from '@/components/SwipeDeck';
import {
  addFavorite,
  addToPendingDelete,
  loadFavorites,
  loadPendingDelete,
  removeFavorite,
  removeFromPendingDelete,
  toAssetRef,
  type AssetRef,
} from '@/lib/library-state';
import { getMonthKey } from '@/lib/media-index';
import { markAssetReviewed, unmarkAssetReviewed } from '@/lib/review-progress';

type SessionEntry = {
  monthKey?: string; // set when this session marked it reviewed
  favorited?: boolean; // set when this session added it to favorites
};

/**
 * Shared state for every swipe-review screen (month, screenshots, random):
 * position, trash list, favorites and undo.
 *
 * All storage changes go through the serialized helpers in library-state and
 * the UI state is replaced by what storage returns, so a slow screen reload
 * can never overwrite swipes made in the meantime.
 */
export function useReviewSession<T extends DeckAsset>(photos: T[]) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [deleted, setDeleted] = useState<AssetRef[]>([]);
  const [favorites, setFavorites] = useState<AssetRef[]>([]);
  const [lastDeleted, setLastDeleted] = useState(0);
  const session = useRef(new Map<string, SessionEntry>());
  const deletedCountRef = useRef(0);
  deletedCountRef.current = deleted.length;

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      Promise.all([loadPendingDelete(), loadFavorites()]).then(([pending, favs]) => {
        if (cancelled) return;
        // Trash was emptied elsewhere (confirmed delete) → remember how many went.
        if (pending.length === 0 && deletedCountRef.current > 0) {
          setLastDeleted(deletedCountRef.current);
        }
        setDeleted(pending);
        setFavorites(favs);
      });
      return () => {
        cancelled = true;
      };
    }, [])
  );

  const deletedIds = useMemo(() => new Set(deleted.map(item => item.id)), [deleted]);
  const favoriteIds = useMemo(() => new Set(favorites.map(item => item.id)), [favorites]);

  const entry = (id: string) => {
    let value = session.current.get(id);
    if (!value) {
      value = {};
      session.current.set(id, value);
    }
    return value;
  };

  const markReviewed = (asset: DeckAsset) => {
    const monthKey = getMonthKey(asset.creationTime ?? Date.now());
    void markAssetReviewed(monthKey, asset.id).then(added => {
      if (added) entry(asset.id).monthKey = monthKey;
    });
  };

  const advance = () => setCurrentIndex(index => index + 1);

  const trash = (asset: DeckAsset) => {
    setDeleted(prev => (prev.some(item => item.id === asset.id) ? prev : [...prev, toAssetRef(asset)]));
    void addToPendingDelete([toAssetRef(asset)]).then(setDeleted);
  };

  const untrash = (id: string) => {
    setDeleted(prev => prev.filter(item => item.id !== id));
    void removeFromPendingDelete([id]).then(setDeleted);
  };

  const favorite = (asset: DeckAsset) => {
    if (!favoriteIds.has(asset.id)) entry(asset.id).favorited = true;
    setFavorites(prev => (prev.some(item => item.id === asset.id) ? prev : [...prev, toAssetRef(asset)]));
    void addFavorite(asset).then(setFavorites);
  };

  const unfavorite = (id: string) => {
    setFavorites(prev => prev.filter(item => item.id !== id));
    void removeFavorite(id).then(setFavorites);
  };

  /** Swipe left / delete button. */
  const onDelete = (asset: DeckAsset) => {
    trash(asset);
    markReviewed(asset);
    advance();
  };

  /** Swipe right / keep button. */
  const onKeep = (asset: DeckAsset) => {
    markReviewed(asset);
    advance();
  };

  /** Swipe up / favorite button. */
  const onFavorite = (asset: DeckAsset) => {
    favorite(asset);
    markReviewed(asset);
    advance();
  };

  /** Step back one photo and revert everything this session did to it. */
  const onUndo = () => {
    if (currentIndex === 0) return;
    const prev = photos[currentIndex - 1];
    if (prev) {
      if (deletedIds.has(prev.id)) untrash(prev.id);
      const record = session.current.get(prev.id);
      if (record?.favorited) unfavorite(prev.id);
      if (record?.monthKey) void unmarkAssetReviewed(record.monthKey, prev.id);
      session.current.delete(prev.id);
    }
    setCurrentIndex(index => Math.max(0, index - 1));
  };

  /** Delete button on a photo that's already marked: unmark it instead. */
  const toggleDelete = (asset: DeckAsset) => {
    if (deletedIds.has(asset.id)) untrash(asset.id);
    else onDelete(asset);
  };

  const toggleFavorite = (asset: DeckAsset) => {
    if (favoriteIds.has(asset.id)) unfavorite(asset.id);
    else onFavorite(asset);
  };

  /** Call when the list itself changes (new filter, sort or batch). */
  const resetSession = (startIndex = 0) => {
    session.current = new Map();
    setCurrentIndex(startIndex);
  };

  /** Bulk add (e.g. "rest of the screenshots"). */
  const trashMany = (assets: DeckAsset[]) => {
    const refs = assets.map(toAssetRef);
    setDeleted(prev => {
      const ids = new Set(prev.map(item => item.id));
      return [...prev, ...refs.filter(ref => !ids.has(ref.id))];
    });
    return addToPendingDelete(refs).then(setDeleted);
  };

  return {
    currentIndex,
    setCurrentIndex,
    deleted,
    deletedIds,
    favoriteIds,
    lastDeleted,
    onDelete,
    onKeep,
    onFavorite,
    onUndo,
    toggleDelete,
    toggleFavorite,
    resetSession,
    trashMany,
  };
}
