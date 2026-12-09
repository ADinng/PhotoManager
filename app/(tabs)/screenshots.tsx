import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { ReviewActions, SwipeDeck } from '@/components/SwipeDeck';
import { useReviewSession } from '@/hooks/useReviewSession';
import { loadPendingDelete } from '@/lib/library-state';
import { getLibraryIndex, getLibraryIndexVersion, isScreenshot, type IndexedAsset } from '@/lib/media-index';
import { getReviewedLookup } from '@/lib/review-progress';

export default function ScreenshotsScreen() {
  const router = useRouter();
  const [screenshots, setScreenshots] = useState<IndexedAsset[]>([]);
  const [loading, setLoading] = useState(true);
  const indexVersionRef = useRef(-1);
  const review = useReviewSession(screenshots);
  const { currentIndex, deleted, deletedIds, favoriteIds } = review;
  const resetSessionRef = useRef(review.resetSession);
  resetSessionRef.current = review.resetSession;

  // Queue = screenshots not yet reviewed and not already in the trash.
  // Rebuilt only when the library changed; already-kept ones never come back.
  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      (async () => {
        const index = await getLibraryIndex();
        if (cancelled || indexVersionRef.current === getLibraryIndexVersion()) {
          setLoading(false);
          return;
        }
        const [pending, isReviewed] = await Promise.all([loadPendingDelete(), getReviewedLookup()]);
        if (cancelled) return;
        indexVersionRef.current = getLibraryIndexVersion();
        const pendingIds = new Set(pending.map(item => item.id));
        setScreenshots(index.filter(asset => isScreenshot(asset) && !pendingIds.has(asset.id) && !isReviewed(asset)));
        resetSessionRef.current();
        setLoading(false);
      })();
      return () => {
        cancelled = true;
      };
    }, [])
  );

  function addRemainingToTrash() {
    const remaining = screenshots.slice(currentIndex).filter(asset => !deletedIds.has(asset.id));
    if (remaining.length === 0) return;
    Alert.alert('全部加入垃圾桶', `把剩下的 ${remaining.length} 张截图都加入垃圾桶？\n（之后还可以在垃圾桶里恢复）`, [
      { text: '取消', style: 'cancel' },
      {
        text: '加入',
        style: 'destructive',
        onPress: () => {
          void review.trashMany(remaining).then(() => router.navigate('/(tabs)/trash'));
          review.setCurrentIndex(screenshots.length);
        },
      },
    ]);
  }

  if (loading) {
    return (
      <View style={[styles.container, styles.center]}>
        <ActivityIndicator size="large" color="#007AFF" />
        <Text style={styles.muted}>读取截图中...</Text>
      </View>
    );
  }

  const current = screenshots[currentIndex];
  const total = screenshots.length;

  return (
    <View style={styles.container}>
      <View style={styles.headerTop}>
        <View>
          <Text style={styles.title}>📱 屏幕截图</Text>
          <Text style={styles.metaText}>共 {total} 张待整理</Text>
        </View>
        <View style={styles.headerRight}>
          <Text style={styles.progress}>{Math.min(currentIndex + 1, total)}/{total}</Text>
          <TouchableOpacity
            style={[styles.trashBtn, deleted.length > 0 && styles.trashBtnActive]}
            onPress={() => router.navigate('/(tabs)/trash')}
          >
            <Text style={styles.trashText}>🗑 {deleted.length}</Text>
          </TouchableOpacity>
        </View>
      </View>

      {current ? (
        <TouchableOpacity style={styles.bulkBtn} onPress={addRemainingToTrash}>
          <Text style={styles.bulkBtnText}>🗑 剩下的全部加入垃圾桶</Text>
        </TouchableOpacity>
      ) : null}

      {total === 0 ? (
        <View style={styles.center}>
          <Text style={styles.doneText}>没有找到截图</Text>
          <Text style={styles.muted}>已整理过或已在垃圾桶里的截图不会重复出现</Text>
        </View>
      ) : current ? (
        <>
          <SwipeDeck
            current={current}
            next={screenshots[currentIndex + 1]}
            upcoming={screenshots.slice(currentIndex + 2, currentIndex + 5)}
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
          <Text style={styles.doneText}>✅ 截图清理完毕！</Text>
          <Text style={styles.muted}>{deleted.length > 0 ? `垃圾桶里有 ${deleted.length} 张等待确认` : ''}</Text>
          {deleted.length > 0 ? (
            <TouchableOpacity style={styles.confirmBtn} onPress={() => router.navigate('/(tabs)/trash')}>
              <Text style={styles.confirmText}>去垃圾桶确认删除 ({deleted.length})</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#111', paddingTop: 60 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 12 },
  muted: { color: '#888', fontSize: 15 },
  headerTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingBottom: 8 },
  title: { color: 'white', fontSize: 22, fontWeight: 'bold' },
  metaText: { color: '#888', fontSize: 13, marginTop: 4 },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  progress: { color: 'white', fontSize: 13, fontWeight: 'bold' },
  trashBtn: { backgroundColor: '#333', paddingHorizontal: 10, paddingVertical: 8, borderRadius: 999 },
  trashBtnActive: { backgroundColor: '#FF3B30' },
  trashText: { color: 'white', fontWeight: 'bold', fontSize: 13 },
  bulkBtn: { marginHorizontal: 16, marginBottom: 4, backgroundColor: '#2A2A2A', borderRadius: 12, paddingVertical: 10, alignItems: 'center' },
  bulkBtnText: { color: '#FF6B60', fontWeight: '700', fontSize: 14 },
  doneText: { color: 'white', fontSize: 24, fontWeight: 'bold' },
  confirmBtn: { backgroundColor: '#FF3B30', paddingHorizontal: 30, paddingVertical: 14, borderRadius: 12, marginTop: 12 },
  confirmText: { color: 'white', fontSize: 16, fontWeight: 'bold' },
});
