import { Image } from 'expo-image';
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { addToPendingDelete, loadPendingDelete, toAssetRef } from '@/lib/library-state';
import { getLibraryIndex, getLibraryIndexVersion, isPhoto, type IndexedAsset } from '@/lib/media-index';
import { getAssetFileSize } from '@/lib/stats';
import { theme } from '@/lib/theme';

type DuplicateGroup = {
  key: string;
  reason: string;
  items: IndexedAsset[];
};

function normalizeFilename(filename?: string) {
  return (filename || '')
    .toLowerCase()
    .replace(/\.[^.]+$/, '')
    .replace(/\s*\(\d+\)$/, '')
    .replace(/[-_ ]?copy$/, '')
    .replace(/_\d$/, '');
}

function groupBy<T>(items: T[], keyOf: (item: T) => string) {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const list = map.get(key);
    if (list) list.push(item);
    else map.set(key, [item]);
  }
  return map;
}

/** Split candidates into groups whose files are exactly the same size (unknown size never matches). */
async function confirmBySize(items: IndexedAsset[]): Promise<IndexedAsset[][]> {
  const sized = await Promise.all(items.map(async item => ({ item, size: await getAssetFileSize(item.id) })));
  const bySize = groupBy(sized.filter(s => s.size > 0), s => String(s.size));
  return Array.from(bySize.values()).filter(m => m.length > 1).map(m => m.map(x => x.item));
}

/**
 * Finds likely duplicates. Candidates come from metadata already in memory:
 *  1. same dimensions + same capture second  (duplicated in Photos / saved twice)
 *  2. same base filename + same dimensions
 * and every candidate group must also have byte-identical file sizes, so two
 * different shots taken in the same second are never flagged.
 * Only candidates need a (slow) file-size lookup, not every photo in the library.
 */
async function findDuplicateGroups(assets: IndexedAsset[], excludeIds: Set<string>): Promise<DuplicateGroup[]> {
  const photos = assets.filter(asset => isPhoto(asset) && !excludeIds.has(asset.id));
  const used = new Set<string>();
  const groups: DuplicateGroup[] = [];

  const byTime = groupBy(photos, a => `${a.width}x${a.height}@${Math.floor(a.creationTime / 1000)}`);
  for (const [key, items] of byTime) {
    if (items.length < 2) continue;
    for (const match of await confirmBySize(items)) {
      groups.push({ key: `t:${key}:${match[0].id}`, reason: '同一时间、同尺寸、同大小', items: match });
      match.forEach(item => used.add(item.id));
    }
  }

  const byName = groupBy(
    photos.filter(a => !used.has(a.id) && a.filename),
    a => `${normalizeFilename(a.filename)}:${a.width}x${a.height}`
  );
  for (const [key, items] of byName) {
    if (items.length < 2) continue;
    for (const match of await confirmBySize(items)) {
      groups.push({ key: `n:${key}:${match[0].id}`, reason: '同名、同尺寸、同大小', items: match });
    }
  }

  return groups
    .map(group => ({ ...group, items: [...group.items].sort((a, b) => b.creationTime - a.creationTime) }))
    .sort((a, b) => b.items.length - a.items.length);
}

// Results survive tab switches; recomputed only when the library changes.
let cachedGroups: DuplicateGroup[] | null = null;
let cachedVersion = -1;

export default function SimilarScreen() {
  const [groups, setGroups] = useState<DuplicateGroup[]>(cachedGroups ?? []);
  const [loading, setLoading] = useState(cachedGroups === null);
  const scanningRef = useRef(false);

  const scan = useCallback(async (force = false) => {
    if (scanningRef.current) return;
    scanningRef.current = true;
    try {
      const index = await getLibraryIndex();
      if (!force && cachedGroups && cachedVersion === getLibraryIndexVersion()) {
        setGroups(cachedGroups);
        return;
      }
      setLoading(true);
      const pending = await loadPendingDelete();
      const result = await findDuplicateGroups(index, new Set(pending.map(p => p.id)));
      cachedGroups = result;
      cachedVersion = getLibraryIndexVersion();
      setGroups(result);
    } finally {
      scanningRef.current = false;
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void scan();
    }, [scan])
  );

  async function keepNewest(group: DuplicateGroup) {
    const toDelete = group.items.slice(1).map(toAssetRef);
    await addToPendingDelete(toDelete);
    const next = groups.filter(g => g.key !== group.key);
    cachedGroups = next;
    setGroups(next);
    Alert.alert('已加入垃圾桶', `保留了最新 1 张，其余 ${toDelete.length} 张已加入垃圾桶。`);
  }

  async function keepNewestForAll() {
    const toDelete = groups.flatMap(group => group.items.slice(1).map(toAssetRef));
    Alert.alert('一键处理全部', `每组保留最新 1 张，把其余 ${toDelete.length} 张加入垃圾桶？`, [
      { text: '取消', style: 'cancel' },
      {
        text: '加入垃圾桶',
        style: 'destructive',
        onPress: async () => {
          await addToPendingDelete(toDelete);
          cachedGroups = [];
          setGroups([]);
        },
      },
    ]);
  }

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={theme.colors.accent} />
        <Text style={styles.loadingText}>正在查找可能的重复照片...</Text>
      </View>
    );
  }

  const totalPhotos = groups.reduce((sum, group) => sum + group.items.length, 0);

  return (
    <FlatList
      style={styles.container}
      contentContainerStyle={styles.content}
      data={groups}
      keyExtractor={group => group.key}
      initialNumToRender={6}
      windowSize={5}
      ListHeaderComponent={
        <>
          <View style={styles.titleRow}>
            <Text style={styles.title}>相似照片</Text>
            <TouchableOpacity style={styles.rescanBtn} onPress={() => void scan(true)}>
              <Text style={styles.rescanText}>重新扫描</Text>
            </TouchableOpacity>
          </View>
          <Text style={styles.subtitle}>只匹配高可信度的重复项：同时间或同名，并且尺寸和文件大小完全一致。</Text>
          <View style={styles.heroCard}>
            <Text style={styles.heroLabel}>发现重复组</Text>
            <Text style={styles.heroValue}>{groups.length}</Text>
            <Text style={styles.heroSub}>{totalPhotos} 张照片参与分组</Text>
            {groups.length > 0 ? (
              <TouchableOpacity style={styles.heroAction} onPress={keepNewestForAll}>
                <Text style={styles.heroActionText}>每组保留最新，其余全部加入垃圾桶</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </>
      }
      ListEmptyComponent={
        <View style={styles.emptyCard}>
          <Text style={styles.emptyTitle}>暂时没有找到明显重复</Text>
          <Text style={styles.emptySub}>已经在垃圾桶里的照片不会参与匹配。</Text>
        </View>
      }
      renderItem={({ item: group }) => (
        <View style={styles.groupCard}>
          <View style={styles.groupHeader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.groupTitle}>{group.items.length} 张疑似重复</Text>
              <Text style={styles.groupSub}>{group.reason} · 默认保留最新一张</Text>
            </View>
            <TouchableOpacity style={styles.groupAction} onPress={() => void keepNewest(group)}>
              <Text style={styles.groupActionText}>保留最新</Text>
            </TouchableOpacity>
          </View>
          <View style={styles.previewRow}>
            {group.items.slice(0, 4).map((item, index) => (
              <View key={item.id}>
                <Image source={{ uri: item.uri }} style={styles.previewImage} contentFit="cover" recyclingKey={item.id} />
                {index === 0 ? <Text style={styles.keepTag}>保留</Text> : null}
              </View>
            ))}
          </View>
        </View>
      )}
    />
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.colors.background },
  content: { paddingTop: 56, paddingHorizontal: 20, paddingBottom: 36 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 14, backgroundColor: theme.colors.background },
  loadingText: { color: theme.colors.muted, fontSize: 15 },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 32, fontWeight: 'bold', color: theme.colors.text },
  rescanBtn: { backgroundColor: theme.colors.surface, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8, borderWidth: 1, borderColor: theme.colors.border },
  rescanText: { color: theme.colors.accent, fontWeight: '700' },
  subtitle: { color: theme.colors.muted, fontSize: 14, marginTop: 6, marginBottom: 18, lineHeight: 21 },
  heroCard: { backgroundColor: theme.colors.darkSurface, borderRadius: 28, padding: 24, marginBottom: 18 },
  heroLabel: { color: '#F7C6B2', fontSize: 15, fontWeight: '700' },
  heroValue: { color: theme.colors.darkText, fontSize: 40, fontWeight: 'bold', marginTop: 10 },
  heroSub: { color: theme.colors.darkMuted, fontSize: 15, marginTop: 8 },
  heroAction: { marginTop: 16, backgroundColor: theme.colors.accent, borderRadius: 999, paddingVertical: 11, alignItems: 'center' },
  heroActionText: { color: theme.colors.white, fontWeight: '700' },
  emptyCard: { backgroundColor: theme.colors.surface, borderRadius: 20, padding: 20, borderWidth: 1, borderColor: theme.colors.border },
  emptyTitle: { color: theme.colors.text, fontSize: 20, fontWeight: 'bold' },
  emptySub: { color: theme.colors.muted, fontSize: 14, lineHeight: 21, marginTop: 8 },
  groupCard: { backgroundColor: theme.colors.surface, borderRadius: 20, padding: 16, borderWidth: 1, borderColor: theme.colors.border, marginBottom: 14 },
  groupHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  groupTitle: { color: theme.colors.text, fontSize: 18, fontWeight: '700' },
  groupSub: { color: theme.colors.muted, fontSize: 13, marginTop: 4 },
  groupAction: { backgroundColor: theme.colors.accent, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 10 },
  groupActionText: { color: theme.colors.white, fontSize: 14, fontWeight: '700' },
  previewRow: { flexDirection: 'row', gap: 8, marginTop: 14 },
  previewImage: { width: 72, height: 72, borderRadius: 14, backgroundColor: theme.colors.surfaceMuted },
  keepTag: { position: 'absolute', left: 4, bottom: 4, backgroundColor: theme.colors.secondary, color: 'white', fontSize: 10, fontWeight: '700', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, overflow: 'hidden' },
});
