import { useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { ReviewActions, SwipeDeck } from '@/components/SwipeDeck';
import { useReviewSession } from '@/hooks/useReviewSession';
import { loadPendingDelete } from '@/lib/library-state';
import { getLibraryIndex, isPhoto, type IndexedAsset } from '@/lib/media-index';
import { getReviewedLookup } from '@/lib/review-progress';
import { theme } from '@/lib/theme';

const SESSION_SIZES = [20, 50, 100] as const;

function sampleAssets<T>(items: T[], size: number) {
  const copy = [...items];
  const count = Math.min(size, copy.length);
  // Partial Fisher–Yates: only shuffle as many as we need.
  for (let i = 0; i < count; i += 1) {
    const j = i + Math.floor(Math.random() * (copy.length - i));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, count);
}

export default function RandomScreen() {
  const router = useRouter();
  const [sessionSize, setSessionSize] = useState<number>(SESSION_SIZES[0]);
  const [onlyUnreviewed, setOnlyUnreviewed] = useState(true);
  const [photos, setPhotos] = useState<IndexedAsset[]>([]);
  const [loading, setLoading] = useState(true);
  const review = useReviewSession(photos);
  const { currentIndex, deleted, deletedIds, favoriteIds } = review;
  const resetSessionRef = useRef(review.resetSession);
  resetSessionRef.current = review.resetSession;

  const loadRandomPhotos = useCallback(async (size: number, unreviewedOnly: boolean) => {
    setLoading(true);
    resetSessionRef.current();
    try {
      const [index, isReviewed, pending] = await Promise.all([getLibraryIndex(), getReviewedLookup(), loadPendingDelete()]);
      const pendingIds = new Set(pending.map(item => item.id));
      const pool = index.filter(asset => isPhoto(asset) && !pendingIds.has(asset.id));
      const candidates = unreviewedOnly ? pool.filter(asset => !isReviewed(asset)) : pool;
      setPhotos(sampleAssets(candidates, size));
    } catch (error) {
      console.log('加载随机照片失败', error);
      setPhotos([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRandomPhotos(sessionSize, onlyUnreviewed);
  }, [loadRandomPhotos, onlyUnreviewed, sessionSize]);

  const current = photos[currentIndex];
  const remaining = Math.max(photos.length - currentIndex, 0);
  const reload = () => void loadRandomPhotos(sessionSize, onlyUnreviewed);

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <TouchableOpacity style={styles.headerBtn} onPress={() => router.back()}>
          <Text style={styles.back}>← 返回</Text>
        </TouchableOpacity>
        <View style={styles.headerCenter}>
          <Text style={styles.header}>随机发现</Text>
          <Text style={styles.headerSub}>轻松翻一组不同时间的旧照片</Text>
        </View>
        <TouchableOpacity style={styles.refreshBtn} onPress={reload}>
          <Text style={styles.refreshText}>换一组</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.controlsRow}>
        {SESSION_SIZES.map(size => (
          <TouchableOpacity
            key={size}
            style={[styles.sizeBtn, sessionSize === size && styles.sizeBtnActive]}
            onPress={() => setSessionSize(size)}
          >
            <Text style={[styles.sizeBtnText, sessionSize === size && styles.sizeBtnTextActive]}>{size} 张</Text>
          </TouchableOpacity>
        ))}
        <TouchableOpacity
          style={[styles.sizeBtn, onlyUnreviewed && styles.sizeBtnActive]}
          onPress={() => setOnlyUnreviewed(value => !value)}
        >
          <Text style={[styles.sizeBtnText, onlyUnreviewed && styles.sizeBtnTextActive]}>
            {onlyUnreviewed ? '✓ 只看未整理' : '只看未整理'}
          </Text>
        </TouchableOpacity>
      </View>

      <View style={styles.progressRow}>
        <Text style={styles.progressText}>
          {photos.length === 0 ? '0/0' : `${Math.min(currentIndex + 1, photos.length)}/${photos.length}`} · 还剩 {remaining} 张
        </Text>
        <TouchableOpacity
          style={[styles.trashBtn, deleted.length > 0 && { backgroundColor: '#FF3B30' }]}
          onPress={() => router.navigate('/(tabs)/trash')}
        >
          <Text style={styles.trashText}>🗑 {deleted.length}</Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={theme.colors.accent} />
          <Text style={styles.loadingText}>正在准备随机照片...</Text>
        </View>
      ) : photos.length === 0 ? (
        <View style={styles.center}>
          <Text style={styles.doneText}>{onlyUnreviewed ? '🎉 所有照片都整理过了' : '没有可用的照片'}</Text>
          <Text style={styles.doneSubText}>{onlyUnreviewed ? '关掉“只看未整理”可以随机回顾全部照片' : '换一组试试'}</Text>
        </View>
      ) : current ? (
        <>
          <SwipeDeck
            current={current}
            next={photos[currentIndex + 1]}
            upcoming={photos.slice(currentIndex + 2, currentIndex + 5)}
            onDelete={review.onDelete}
            onKeep={review.onKeep}
            onFavorite={review.onFavorite}
            showDate
          />
          <ReviewActions
            canUndo={currentIndex > 0}
            deleteActive={deletedIds.has(current.id)}
            favoriteActive={favoriteIds.has(current.id)}
            onUndo={review.onUndo}
            onDelete={() => review.toggleDelete(current)}
            onFavorite={() => review.toggleFavorite(current)}
            onKeep={() => review.onKeep(current)}
          />
        </>
      ) : (
        <View style={styles.center}>
          <Text style={styles.doneText}>✅ 本轮随机回顾完成</Text>
          <Text style={styles.doneSubText}>{deleted.length > 0 ? `垃圾桶里有 ${deleted.length} 张等待确认` : '可以再来一组'}</Text>
          {deleted.length > 0 ? (
            <TouchableOpacity style={styles.confirmBtn} onPress={() => router.navigate('/(tabs)/trash')}>
              <Text style={styles.confirmText}>去垃圾桶确认删除 ({deleted.length})</Text>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity style={[styles.confirmBtn, styles.secondaryBtn]} onPress={reload}>
            <Text style={styles.confirmText}>再来一组</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.colors.darkBg, paddingTop: 56 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 12, paddingHorizontal: 24 },
  headerRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingBottom: 8, gap: 8 },
  headerBtn: { backgroundColor: theme.colors.darkSurfaceAlt, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 10 },
  back: { color: '#F5D0C2', fontSize: 15, fontWeight: '700' },
  headerCenter: { flex: 1 },
  header: { color: theme.colors.darkText, fontSize: 24, fontWeight: 'bold' },
  headerSub: { color: theme.colors.darkMuted, fontSize: 13, marginTop: 4 },
  refreshBtn: { backgroundColor: theme.colors.accentSoft, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 999 },
  refreshText: { color: theme.colors.accentDeep, fontWeight: '700' },
  controlsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16, paddingBottom: 10 },
  sizeBtn: { backgroundColor: theme.colors.darkSurface, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 999 },
  sizeBtnActive: { backgroundColor: theme.colors.secondary },
  sizeBtnText: { color: theme.colors.darkMuted, fontWeight: '600' },
  sizeBtnTextActive: { color: theme.colors.white },
  progressRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingBottom: 4 },
  progressText: { color: theme.colors.darkText, fontSize: 14, fontWeight: 'bold' },
  trashBtn: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, backgroundColor: theme.colors.darkSurfaceAlt },
  trashText: { color: theme.colors.darkText, fontWeight: 'bold', fontSize: 13 },
  loadingText: { color: theme.colors.darkMuted, fontSize: 15 },
  doneText: { color: theme.colors.darkText, fontSize: 22, fontWeight: 'bold', textAlign: 'center' },
  doneSubText: { color: theme.colors.darkMuted, fontSize: 15, textAlign: 'center' },
  confirmBtn: { backgroundColor: theme.colors.accent, paddingHorizontal: 30, paddingVertical: 14, borderRadius: 16, marginTop: 12 },
  secondaryBtn: { backgroundColor: theme.colors.darkSurfaceAlt },
  confirmText: { color: 'white', fontSize: 16, fontWeight: 'bold' },
});
