import AsyncStorage from '@react-native-async-storage/async-storage';
import * as MediaLibrary from 'expo-media-library';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Circle, Svg } from 'react-native-svg';

import { getLibraryIndex, groupByMonth, isLibraryIndexStale, onLibraryChanged, type IndexedAsset } from '@/lib/media-index';
import { getReviewedCountsForGroups } from '@/lib/review-progress';
import { theme } from '@/lib/theme';

// 圆环进度组件
function RingProgress({ total, reviewed, size = 56 }: { total: number; reviewed: number; size?: number }) {
  const percent = total === 0 ? 0 : reviewed / total;
  const radius = (size - 8) / 2;
  const circumference = 2 * Math.PI * radius;
  const strokeDash = circumference * percent;

  return (
    <View style={{ width: size, height: size, justifyContent: 'center', alignItems: 'center' }}>
      <Svg width={size} height={size}>
        {/* 背景圆环 */}
        <Circle cx={size / 2} cy={size / 2} r={radius} stroke={theme.colors.surfaceMuted} strokeWidth={5} fill="none" />
        {/* 进度圆环 */}
        <Circle
          cx={size / 2} cy={size / 2} r={radius}
          stroke={percent === 1 ? theme.colors.secondary : theme.colors.accent}
          strokeWidth={5} fill="none"
          strokeDasharray={`${strokeDash} ${circumference}`}
          strokeLinecap="round"
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </Svg>
      {/* 中间文字 */}
      <View style={{ position: 'absolute', alignItems: 'center' }}>
        <Text style={{ fontSize: 11, fontWeight: '700', color: percent === 1 ? theme.colors.secondary : theme.colors.accent }}>
          {Math.round(percent * 100)}%
        </Text>
      </View>
    </View>
  );
}

type MonthItem = { key: string; month: number; count: number; label: string };

export default function HomeScreen() {
  const router = useRouter();
  const [permission, requestPermission] = MediaLibrary.usePermissions();
  const [grouped, setGrouped] = useState<Record<string, IndexedAsset[]>>({});
  const [reviewedData, setReviewedData] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const recomputeCounts = useCallback(async (groups: Record<string, IndexedAsset[]>) => {
    try {
      setReviewedData(await getReviewedCountsForGroups(groups));
    } catch {}
  }, []);

  const load = useCallback(async (force = false) => {
    try {
      const cleaned = await AsyncStorage.getItem('dataCleared_v1');
      if (!cleaned) {
        await AsyncStorage.multiRemove(['reviewedData']);
        await AsyncStorage.setItem('dataCleared_v1', 'true');
      }
      const assets = await getLibraryIndex({ force });
      const groups = groupByMonth(assets);
      setGrouped(groups);
      await recomputeCounts(groups);
    } catch (error) {
      console.log('读取相册失败', error);
    } finally {
      setLoading(false);
    }
  }, [recomputeCounts]);

  // First load once permission is granted.
  useEffect(() => {
    if (permission?.granted) {
      void load();
    }
  }, [load, permission?.granted]);

  // Coming back to this tab: only rescan the library if it actually changed,
  // otherwise just refresh the (cheap, in-memory) review counts.
  useFocusEffect(
    useCallback(() => {
      if (!permission?.granted || loading) return;
      if (isLibraryIndexStale()) {
        void load();
      } else {
        void recomputeCounts(grouped);
      }
    }, [grouped, load, loading, permission?.granted, recomputeCounts])
  );

  // Photos added/removed while the app is open (e.g. new screenshot).
  useEffect(() => {
    if (!permission?.granted) return;
    return onLibraryChanged(() => {
      void load();
    });
  }, [load, permission?.granted]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load(true);
    setRefreshing(false);
  }, [load]);

  const { byYear, years, totalAssets, totalReviewed, nextMonth } = useMemo(() => {
    const yearMap: Record<string, MonthItem[]> = {};
    const keys = Object.keys(grouped).sort((a, b) => b.localeCompare(a));
    let firstUnfinished: MonthItem | null = null;
    for (const key of keys) {
      const [year, month] = key.split('-');
      const item: MonthItem = { key, month: parseInt(month, 10), count: grouped[key].length, label: `${parseInt(month, 10)}月` };
      (yearMap[year] ??= []).push(item);
      if (!firstUnfinished && (reviewedData[key] || 0) < item.count) {
        firstUnfinished = item;
      }
    }
    return {
      byYear: yearMap,
      years: Object.keys(yearMap).sort((a, b) => Number(b) - Number(a)),
      totalAssets: Object.values(grouped).reduce((sum, items) => sum + items.length, 0),
      totalReviewed: Object.values(reviewedData).reduce((sum, value) => sum + value, 0),
      nextMonth: firstUnfinished as MonthItem | null,
    };
  }, [grouped, reviewedData]);

  const openMonth = (item: MonthItem) => {
    const year = item.key.split('-')[0];
    router.push({ pathname: '/month', params: { key: item.key, label: `${year}/${item.label}` } });
  };

  if (!permission) {
    return <View style={styles.center}><ActivityIndicator color={theme.colors.accent} /></View>;
  }

  if (!permission.granted) {
    return (
      <View style={styles.center}>
        <Text style={styles.title}>📷 需要访问你的相册</Text>
        <Text style={styles.permissionSub}>照片只在你的手机上处理，不会上传到任何地方。</Text>
        <TouchableOpacity style={styles.button} onPress={requestPermission}>
          <Text style={styles.buttonText}>授权访问</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={theme.colors.accent} />
        <Text style={styles.loadingText}>正在读取相册...</Text>
      </View>
    );
  }

  const limitedAccess = permission.accessPrivileges === 'limited';

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={{ paddingBottom: 40 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.colors.accent} />}
    >
      <View style={styles.topBar}>
        <Text style={styles.header}>我的照片</Text>
        {limitedAccess ? (
          <TouchableOpacity style={styles.limitedBanner} onPress={() => void MediaLibrary.presentPermissionsPickerAsync()}>
            <Text style={styles.limitedText}>⚠️ 只授权了部分照片，点这里选择更多（或在设置中允许访问全部照片）</Text>
          </TouchableOpacity>
        ) : null}
        <View style={styles.quickActions}>
          <TouchableOpacity style={styles.memoryBtn} onPress={() => router.push('/on-this-day')}>
            <Text style={styles.memoryBtnText}>🕰 当年今日</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.randomBtn} onPress={() => router.push('/random')}>
            <Text style={styles.randomBtnText}>🎲 随机发现</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.favBtn} onPress={() => router.push('/favorites')}>
            <Text style={styles.favBtnText}>⭐ 收藏</Text>
          </TouchableOpacity>
        </View>
        <View style={styles.totalProgress}>
          <View style={styles.totalRow}>
            <Text style={styles.totalLabel}>总进度</Text>
            <Text style={styles.totalCount}>{totalReviewed} / {totalAssets} 张</Text>
          </View>
          <View style={styles.progressBarBg}>
            <View style={[styles.progressBarFill, {
              width: `${Math.min(totalAssets === 0 ? 0 : (totalReviewed / totalAssets) * 100, 100)}%`,
            }]} />
          </View>
          {nextMonth ? (
            <TouchableOpacity style={styles.continueBtn} onPress={() => openMonth(nextMonth)}>
              <Text style={styles.continueText}>▶ 继续整理 {nextMonth.key.replace('-', '/')}</Text>
            </TouchableOpacity>
          ) : totalAssets > 0 ? (
            <Text style={styles.allDoneText}>🎉 所有月份都整理完了</Text>
          ) : null}
        </View>
      </View>

      {years.length === 0 ? (
        <Text style={styles.emptyText}>相册里还没有照片</Text>
      ) : null}

      {years.map(year => (
        <View key={year} style={styles.yearBlock}>
          <Text style={styles.yearLabel}>{year} 年</Text>
          <View style={styles.monthGrid}>
            {byYear[year].map(item => {
              const reviewed = reviewedData[item.key] || 0;
              const done = reviewed >= item.count;
              return (
                <TouchableOpacity
                  key={item.key}
                  style={[styles.monthCard, done && styles.monthCardDone]}
                  onPress={() => openMonth(item)}
                >
                  <RingProgress total={item.count} reviewed={reviewed} size={56} />
                  <Text style={[styles.monthNum, done && styles.monthNumDone]}>{item.label}</Text>
                  <Text style={[styles.monthCount, done && styles.monthCountDone]}>{item.count} 张</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.colors.background, paddingTop: 56 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 20 },
  header: { fontSize: 32, fontWeight: 'bold', color: theme.colors.text, paddingBottom: 8 },
  yearBlock: { marginHorizontal: 16, marginBottom: 24 },
  yearLabel: { fontSize: 22, fontWeight: 'bold', color: theme.colors.text, marginBottom: 12 },
  monthGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  monthCard: {
    width: '31%', backgroundColor: theme.colors.surface,
    borderRadius: 20, padding: 14,
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 1,
    borderColor: theme.colors.border,
    ...theme.shadow,
  },
  monthCardDone: { backgroundColor: theme.colors.secondarySoft, borderColor: '#C4D6CD' },
  monthNum: { fontSize: 15, fontWeight: '700', color: theme.colors.text, marginTop: 6 },
  monthNumDone: { color: theme.colors.secondary },
  monthCount: { fontSize: 11, color: theme.colors.muted, marginTop: 2 },
  monthCountDone: { color: theme.colors.secondary },
  title: { fontSize: 22, fontWeight: 'bold', color: theme.colors.text },
  button: { backgroundColor: theme.colors.accent, paddingHorizontal: 30, paddingVertical: 14, borderRadius: 14 },
  buttonText: { color: 'white', fontSize: 16, fontWeight: '600' },
  loadingText: { marginTop: 12, color: theme.colors.muted, fontSize: 16 },

  topBar: { paddingHorizontal: 20, paddingBottom: 18 },
  totalProgress: {
    backgroundColor: theme.colors.surface,
    borderRadius: 24,
    padding: 18,
    marginTop: 12,
    borderWidth: 1,
    borderColor: theme.colors.border,
    ...theme.shadow,
  },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 10 },
  totalLabel: { fontSize: 15, fontWeight: '700', color: theme.colors.text },
  totalCount: { fontSize: 13, color: theme.colors.muted },
  progressBarBg: { height: 10, backgroundColor: theme.colors.surfaceMuted, borderRadius: 999, overflow: 'hidden' },
  progressBarFill: { height: 10, backgroundColor: theme.colors.accent, borderRadius: 999 },

  favBtn: { backgroundColor: theme.colors.surface, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 999, borderWidth: 1, borderColor: theme.colors.border },
  favBtnText: { color: theme.colors.gold, fontWeight: 'bold' },
  quickActions: { flexDirection: 'row', gap: 10, marginTop: 8, flexWrap: 'wrap' },
  memoryBtn: { backgroundColor: theme.colors.accentSoft, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 999 },
  memoryBtnText: { color: theme.colors.accentDeep, fontWeight: 'bold' },
  randomBtn: { backgroundColor: theme.colors.secondarySoft, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 999 },
  randomBtnText: { color: theme.colors.secondary, fontWeight: 'bold' },
  permissionSub: { color: theme.colors.muted, fontSize: 14, textAlign: 'center', paddingHorizontal: 40 },
  limitedBanner: { backgroundColor: '#FFF1D6', borderRadius: 14, padding: 12, marginTop: 8, borderWidth: 1, borderColor: '#F0D9A8' },
  limitedText: { color: '#8A6418', fontSize: 13, lineHeight: 18 },
  continueBtn: { marginTop: 14, backgroundColor: theme.colors.accent, borderRadius: 999, paddingVertical: 11, alignItems: 'center' },
  continueText: { color: theme.colors.white, fontSize: 15, fontWeight: '700' },
  allDoneText: { marginTop: 12, color: theme.colors.secondary, fontSize: 14, fontWeight: '700', textAlign: 'center' },
  emptyText: { color: theme.colors.muted, fontSize: 15, textAlign: 'center', marginTop: 40 },
});
