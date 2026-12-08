import { Image } from 'expo-image';
import * as MediaLibrary from 'expo-media-library';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native';

import { forgetAssets, loadPendingDelete, removeFromPendingDelete, type AssetRef } from '@/lib/library-state';
import { removeFromLibraryIndex } from '@/lib/media-index';
import { recordDeletedAssets, sumFileSizes } from '@/lib/stats';
import { theme } from '@/lib/theme';

/**
 * iOS shows one system "Allow PhotoManager to delete N photos?" prompt per
 * deleteAssetsAsync call. The old code deleted 10 at a time, i.e. one prompt
 * per 10 photos. Large chunks keep it to a single prompt in practice.
 */
const DELETE_CHUNK = 500;
export default function TrashScreen() {
  const { width } = useWindowDimensions();
  const imgSize = (width - 16) / 3 - 6;
  const [assets, setAssets] = useState<AssetRef[]>([]);
  const [deleting, setDeleting] = useState(false);
  const [deleteProgress, setDeleteProgress] = useState(0);
  const [preview, setPreview] = useState<AssetRef | null>(null);

  useFocusEffect(
    useCallback(() => {
      void loadPendingDelete().then(setAssets);
    }, [])
  );

  async function restore(ids: string[]) {
    const remove = new Set(ids);
    setAssets(prev => prev.filter(a => !remove.has(a.id)));
    setAssets(await removeFromPendingDelete(ids));
  }

  function confirmRestoreAll() {
    Alert.alert('全部恢复', `把 ${assets.length} 张照片都移出垃圾桶？`, [
      { text: '取消', style: 'cancel' },
      { text: '全部恢复', onPress: () => void restore(assets.map(a => a.id)) },
    ]);
  }

  async function permanentlyDelete() {
    const ids = assets.map(a => a.id);
    const total = ids.length;
    setDeleting(true);
    setDeleteProgress(0);

    // Measure sizes before deleting (afterwards the assets are gone).
    const bytes = await sumFileSizes(ids);
    const deletedIds: string[] = [];
    let failed = false;

    for (let i = 0; i < ids.length; i += DELETE_CHUNK) {
      const chunk = ids.slice(i, i + DELETE_CHUNK);
      try {
        const ok = await MediaLibrary.deleteAssetsAsync(chunk);
        if (!ok) {
          failed = true;
          break;
        }
        deletedIds.push(...chunk);
        setDeleteProgress(deletedIds.length);
      } catch {
        // Usually means the user tapped "Don't Allow" in the system prompt.
        failed = true;
        break;
      }
    }

    if (deletedIds.length > 0) {
      const ratio = deletedIds.length / total;
      await recordDeletedAssets(deletedIds.length, Math.round(bytes * ratio));
      await forgetAssets(deletedIds);
      removeFromLibraryIndex(deletedIds);
    }

    const remaining = await loadPendingDelete();
    setAssets(remaining);
    setDeleting(false);

    if (failed && deletedIds.length === 0) {
      Alert.alert('没有删除', '删除被取消或失败了，照片都还在垃圾桶里。');
    } else if (failed) {
      Alert.alert('部分完成', `已删除 ${deletedIds.length} 张，剩下 ${remaining.length} 张还在垃圾桶里。`);
    } else {
      Alert.alert('完成', `已删除 ${deletedIds.length} 张照片。\n在“最近删除”相簿里 30 天内仍可找回。`);
    }
  }

  function handleConfirmDelete() {
    Alert.alert('确认删除', `将删除 ${assets.length} 张照片。\n（iOS 会移到“最近删除”，30 天后自动清除）`, [
      { text: '取消', style: 'cancel' },
      { text: '确认删除', style: 'destructive', onPress: () => void permanentlyDelete() },
    ]);
  }

  if (deleting) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={theme.colors.accent} />
        <Text style={styles.progressText}>正在删除... {deleteProgress}/{assets.length}</Text>
        <View style={styles.progressBarBg}>
          <View style={[styles.progressBarFill, { width: `${assets.length > 0 ? (deleteProgress / assets.length) * 100 : 0}%` }]} />
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <View style={styles.headerCopy}>
          <Text style={styles.header}>垃圾桶</Text>
          <Text style={styles.headerSub}>点按预览，长按恢复。确认后才会真正删除。</Text>
        </View>
        {assets.length > 0 ? (
          <TouchableOpacity style={styles.headerBtn} onPress={confirmRestoreAll}>
            <Text style={styles.headerBtnText}>全部恢复</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      {assets.length === 0 ? (
        <View style={styles.center}>
          <Text style={styles.emptyIcon}>🗑</Text>
          <Text style={styles.emptyText}>没有待删除的照片</Text>
        </View>
      ) : (
        <>
          <Text style={styles.tip}>当前有 {assets.length} 张照片等待你最终确认</Text>
          <FlatList
            data={assets}
            keyExtractor={item => item.id}
            numColumns={3}
            contentContainerStyle={styles.grid}
            removeClippedSubviews
            maxToRenderPerBatch={18}
            windowSize={7}
            initialNumToRender={18}
            renderItem={({ item }) => (
              <TouchableOpacity
                onPress={() => setPreview(item)}
                onLongPress={() => {
                  Alert.alert('恢复照片', '要把这张照片从删除列表中移除吗？', [
                    { text: '取消', style: 'cancel' },
                    { text: '恢复', onPress: () => void restore([item.id]) },
                  ]);
                }}
              >
                <Image
                  source={{ uri: item.uri }}
                  style={[styles.img, { width: imgSize, height: imgSize }]}
                  contentFit="cover"
                  recyclingKey={item.id}
                  transition={100}
                />
              </TouchableOpacity>
            )}
          />
          <View style={styles.footer}>
            <TouchableOpacity style={styles.deleteBtn} onPress={handleConfirmDelete}>
              <Text style={styles.deleteBtnText}>🗑 确认全部删除 ({assets.length}张)</Text>
            </TouchableOpacity>
          </View>
        </>
      )}

      {preview ? (
        <View style={styles.previewOverlay}>
          <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={() => setPreview(null)}>
            <Image source={{ uri: preview.uri }} style={StyleSheet.absoluteFill} contentFit="contain" />
          </TouchableOpacity>
          <View style={styles.previewBar}>
            <TouchableOpacity
              style={[styles.previewBtn, { backgroundColor: theme.colors.secondary }]}
              onPress={() => {
                void restore([preview.id]);
                setPreview(null);
              }}
            >
              <Text style={styles.previewBtnText}>↩ 恢复这张</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.previewBtn, { backgroundColor: '#444' }]} onPress={() => setPreview(null)}>
              <Text style={styles.previewBtnText}>关闭</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.colors.background, paddingTop: 56 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 16, backgroundColor: theme.colors.background },
  headerRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingBottom: 12, gap: 12 },
  headerBtn: { backgroundColor: theme.colors.surface, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 10, borderWidth: 1, borderColor: theme.colors.border },
  headerBtnText: { color: theme.colors.secondary, fontSize: 14, fontWeight: '700' },
  headerCopy: { flex: 1 },
  header: { color: theme.colors.text, fontSize: 24, fontWeight: 'bold' },
  headerSub: { color: theme.colors.muted, fontSize: 13, marginTop: 4 },
  tip: { color: theme.colors.muted, textAlign: 'center', fontSize: 13, marginBottom: 10, paddingHorizontal: 16 },
  grid: { paddingHorizontal: 8, paddingBottom: 20 },
  img: { margin: 3, borderRadius: 14, backgroundColor: theme.colors.surfaceMuted },
  footer: { padding: 16 },
  deleteBtn: { backgroundColor: theme.colors.accent, padding: 16, borderRadius: 16, alignItems: 'center' },
  deleteBtnText: { color: 'white', fontSize: 16, fontWeight: 'bold' },
  emptyIcon: { fontSize: 48 },
  emptyText: { color: theme.colors.muted, fontSize: 16 },
  progressText: { color: theme.colors.text, fontSize: 18, fontWeight: 'bold' },
  progressBarBg: { width: '70%', height: 10, backgroundColor: theme.colors.surfaceMuted, borderRadius: 999, overflow: 'hidden' },
  progressBarFill: { height: 10, backgroundColor: theme.colors.accent, borderRadius: 999 },
  previewOverlay: { ...StyleSheet.absoluteFillObject, backgroundColor: 'black', zIndex: 100 },
  previewBar: { position: 'absolute', bottom: 40, left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', gap: 12 },
  previewBtn: { paddingHorizontal: 22, paddingVertical: 12, borderRadius: 999 },
  previewBtnText: { color: 'white', fontSize: 15, fontWeight: '700' },
});
