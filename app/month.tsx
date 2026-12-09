import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';

import { ReviewActions, SwipeDeck } from '@/components/SwipeDeck';
import { useReviewSession } from '@/hooks/useReviewSession';
import { getLibraryIndex, getMonthKey, type IndexedAsset } from '@/lib/media-index';
import { getReviewedLookup } from '@/lib/review-progress';

const FILTER_OPTIONS = ['all', 'unreviewed', 'screenshots', 'live', 'videos'] as const;
type FilterType = (typeof FILTER_OPTIONS)[number];

const FILTER_LABELS: Record<FilterType, string> = {
  all: '全部',
  unreviewed: '未整理',
  screenshots: '截图',
  live: 'Live',
  videos: '视频',
};

function matchesFilter(asset: IndexedAsset, filter: FilterType, isReviewed: (a: IndexedAsset) => boolean) {
  switch (filter) {
    case 'unreviewed':
      return !isReviewed(asset);
    case 'screenshots':
      return asset.mediaSubtypes.includes('screenshot');
    case 'live':
      return asset.mediaSubtypes.includes('livePhoto');
    case 'videos':
      return asset.mediaType === 'video';
    default:
      return true;
  }
}

function firstParam(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default function MonthScreen() {
  const params = useLocalSearchParams<{ key?: string; label?: string; start?: string; end?: string }>();
  const key = firstParam(params.key);
  const label = firstParam(params.label) ?? '';
  const start = firstParam(params.start);
  const end = firstParam(params.end);
  const router = useRouter();

  const [allAssets, setAllAssets] = useState<IndexedAsset[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterType, setFilterType] = useState<FilterType>('all');
  const [startIndex, setStartIndex] = useState<number | null>(null);
  const [sortAsc, setSortAsc] = useState(false);
  const [showJump, setShowJump] = useState(false);
  const [jumpInput, setJumpInput] = useState('');
  const isReviewedRef = useRef<(asset: IndexedAsset) => boolean>(() => false);

  // Load this month's assets from the shared in-memory index (no extra library scan).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [index, lookup] = await Promise.all([getLibraryIndex(), getReviewedLookup()]);
      const rangeStart = start ? Number(start) : NaN;
      const rangeEnd = end ? Number(end) : NaN;
      const inRange = Number.isFinite(rangeStart) && Number.isFinite(rangeEnd)
        ? (asset: IndexedAsset) => asset.creationTime >= rangeStart && asset.creationTime <= rangeEnd
        : (asset: IndexedAsset) => getMonthKey(asset.creationTime) === key;
      const assets = index.filter(inRange);
      if (cancelled) return;
      isReviewedRef.current = lookup;
      setAllAssets(assets);
      // Resume where you left off: start at the first photo you haven't reviewed yet.
      const sorted = [...assets].sort((a, b) => b.creationTime - a.creationTime);
      const firstUnreviewed = sorted.findIndex(asset => !lookup(asset));
      setStartIndex(firstUnreviewed === -1 ? sorted.length : firstUnreviewed);
    })();
    return () => {
      cancelled = true;
    };
  }, [end, key, start]);

  // The working list is frozen when the filter/sort changes, so reviewing a photo
  // under the "unreviewed" filter doesn't make the list jump around.
  const photos = useMemo(() => {
    const filtered = allAssets.filter(asset => matchesFilter(asset, filterType, isReviewedRef.current));
    return filtered.sort((a, b) => (sortAsc ? a.creationTime - b.creationTime : b.creationTime - a.creationTime));
  }, [allAssets, filterType, sortAsc]);

  const review = useReviewSession(photos);
  const { currentIndex, setCurrentIndex, deleted, deletedIds, favoriteIds, lastDeleted } = review;

  const filterCounts = useMemo(() => {
    const counts = {} as Record<FilterType, number>;
    for (const option of FILTER_OPTIONS) {
      counts[option] = allAssets.filter(asset => matchesFilter(asset, option, isReviewedRef.current)).length;
    }
    return counts;
    // filterCounts for "unreviewed" are recomputed whenever the list or index moves.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allAssets, currentIndex]);

  // Resume where you left off once the month has loaded.
  useEffect(() => {
    if (startIndex !== null) {
      setCurrentIndex(startIndex);
      setStartIndex(null);
      setLoading(false);
    }
  }, [setCurrentIndex, startIndex]);

  const changeView = (next: { filter?: FilterType; sortAsc?: boolean }) => {
    if (next.filter !== undefined) setFilterType(next.filter);
    if (next.sortAsc !== undefined) setSortAsc(next.sortAsc);
    review.resetSession();
  };

  function goToTrash() {
    router.navigate('/(tabs)/trash');
  }

  function submitJump() {
    const num = parseInt(jumpInput, 10);
    if (!Number.isNaN(num) && num >= 1 && num <= photos.length) {
      setCurrentIndex(num - 1);
    }
    setShowJump(false);
    setJumpInput('');
  }

  if (loading) {
    return (
      <View style={[styles.container, styles.center]}>
        <ActivityIndicator color="white" />
      </View>
    );
  }

  const current = photos[currentIndex];
  const total = photos.length;

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <TouchableOpacity style={styles.pill} onPress={() => router.back()}>
          <Text style={styles.back}>← 返回</Text>
        </TouchableOpacity>
        <Text style={styles.monthTitle} numberOfLines={1}>{label}</Text>
        <TouchableOpacity style={styles.pill} onPress={() => changeView({ sortAsc: !sortAsc })}>
          <Text style={styles.pillText}>{sortAsc ? '旧→新' : '新→旧'}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.pill} onPress={() => setShowJump(true)}>
          <Text style={styles.pillText}>{Math.min(currentIndex + 1, total)}/{total}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.pill, deleted.length > 0 && styles.trashActive]} onPress={goToTrash}>
          <Text style={styles.pillText}>🗑 {deleted.length}</Text>
        </TouchableOpacity>
      </View>

      <ScrollView horizontal style={styles.filterScroll} showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
        {FILTER_OPTIONS.map(option => {
          const active = filterType === option;
          return (
            <TouchableOpacity
              key={option}
              style={[styles.filterChip, active && styles.filterChipActive]}
              onPress={() => changeView({ filter: option })}
            >
              <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>
                {FILTER_LABELS[option]} · {filterCounts[option]}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {current ? (
        <>
          <SwipeDeck
            current={current}
            next={photos[currentIndex + 1]}
            upcoming={photos.slice(currentIndex + 2, currentIndex + 5)}
            onDelete={review.onDelete}
            onKeep={review.onKeep}
            onFavorite={review.onFavorite}
            showDate={!!start}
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
          <Text style={styles.doneText}>
            {total === 0
              ? `没有${FILTER_LABELS[filterType]}内容`
              : lastDeleted > 0 && deleted.length === 0
                ? '🎉 全部处理完毕！'
                : '✅ 这一组看完了！'}
          </Text>
          <Text style={styles.doneSubText}>
            {total === 0
              ? '切换上方筛选可以查看别的类型'
              : deleted.length > 0
                ? `垃圾桶里有 ${deleted.length} 张等待确认`
                : lastDeleted > 0
                  ? `已删除 ${lastDeleted} 张`
                  : ''}
          </Text>
          {deleted.length > 0 ? (
            <TouchableOpacity style={styles.confirmBtn} onPress={goToTrash}>
              <Text style={styles.confirmText}>去垃圾桶确认删除 ({deleted.length})</Text>
            </TouchableOpacity>
          ) : null}
          {total > 0 ? (
            <TouchableOpacity style={[styles.confirmBtn, styles.secondaryBtn]} onPress={() => setCurrentIndex(0)}>
              <Text style={styles.confirmText}>从头再看一遍</Text>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity style={[styles.confirmBtn, styles.secondaryBtn]} onPress={() => router.back()}>
            <Text style={styles.confirmText}>返回</Text>
          </TouchableOpacity>
        </View>
      )}

      {showJump ? (
        <View style={styles.jumpOverlay}>
          <View style={styles.jumpBox}>
            <Text style={styles.jumpTitle}>跳转到第几张？</Text>
            <Text style={styles.jumpSub}>共 {total} 张</Text>
            <TextInput
              style={styles.jumpInput}
              keyboardType="number-pad"
              placeholder="输入数字"
              placeholderTextColor="#666"
              value={jumpInput}
              onChangeText={setJumpInput}
              onSubmitEditing={submitJump}
              autoFocus
            />
            <View style={styles.jumpBtns}>
              <TouchableOpacity style={[styles.jumpBtn, { backgroundColor: '#555' }]} onPress={() => { setShowJump(false); setJumpInput(''); }}>
                <Text style={styles.jumpBtnText}>取消</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.jumpBtn, { backgroundColor: '#007AFF' }]} onPress={submitJump}>
                <Text style={styles.jumpBtnText}>跳转</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#111', paddingTop: 60 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 12 },
  headerRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingBottom: 8, gap: 6 },
  pill: { backgroundColor: '#2A2A2A', paddingHorizontal: 10, paddingVertical: 9, borderRadius: 999 },
  pillText: { color: '#E8E8E8', fontSize: 13, fontWeight: '700' },
  back: { color: '#80B3FF', fontSize: 13, fontWeight: '700' },
  trashActive: { backgroundColor: '#FF3B30' },
  monthTitle: { flex: 1, color: 'white', fontSize: 16, fontWeight: '700', marginLeft: 4 },
  filterScroll: { flexGrow: 0, maxHeight: 52 },
  filterRow: { paddingHorizontal: 12, paddingBottom: 8, gap: 8, alignItems: 'center' },
  filterChip: { backgroundColor: '#222', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 },
  filterChipActive: { backgroundColor: '#007AFF' },
  filterChipText: { color: '#AAA', fontSize: 13, fontWeight: '600' },
  filterChipTextActive: { color: 'white' },
  doneText: { color: 'white', fontSize: 24, fontWeight: 'bold' },
  doneSubText: { color: '#888', fontSize: 16 },
  confirmBtn: { backgroundColor: '#FF3B30', paddingHorizontal: 30, paddingVertical: 14, borderRadius: 12, marginTop: 8, minWidth: 220, alignItems: 'center' },
  secondaryBtn: { backgroundColor: '#444' },
  confirmText: { color: 'white', fontSize: 16, fontWeight: 'bold' },
  jumpOverlay: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.7)', justifyContent: 'center', alignItems: 'center', zIndex: 100 },
  jumpBox: { backgroundColor: '#222', borderRadius: 16, padding: 24, width: '80%', alignItems: 'center', gap: 12 },
  jumpTitle: { color: 'white', fontSize: 18, fontWeight: 'bold' },
  jumpSub: { color: '#888', fontSize: 14 },
  jumpInput: { width: '100%', backgroundColor: '#333', color: 'white', fontSize: 24, fontWeight: 'bold', textAlign: 'center', padding: 12, borderRadius: 10 },
  jumpBtns: { flexDirection: 'row', gap: 12, marginTop: 8 },
  jumpBtn: { paddingHorizontal: 24, paddingVertical: 12, borderRadius: 10 },
  jumpBtnText: { color: 'white', fontSize: 16, fontWeight: 'bold' },
});
