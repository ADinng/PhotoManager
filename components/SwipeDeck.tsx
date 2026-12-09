import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { useEffect } from 'react';
import { StyleSheet, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';

export type DeckAsset = {
  id: string;
  uri: string;
  mediaType?: string;
  duration?: number;
  creationTime?: number;
};

type SwipeHandler = (asset: DeckAsset) => void;

const SWIPE_THRESHOLD = 80;
const EXIT_DURATION = 200;

function formatDuration(seconds = 0) {
  const total = Math.round(seconds);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function formatDate(timestamp?: number) {
  if (!timestamp) return '';
  const date = new Date(timestamp);
  return `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()}`;
}

function AssetImage({ asset, showDate }: { asset: DeckAsset; showDate?: boolean }) {
  const isVideo = asset.mediaType === 'video';
  return (
    <>
      <Image
        source={{ uri: asset.uri }}
        style={StyleSheet.absoluteFill}
        contentFit="contain"
        recyclingKey={asset.id}
        transition={0}
        cachePolicy="memory"
      />
      {isVideo ? (
        <View style={styles.videoBadge}>
          <Text style={styles.videoBadgeText}>🎬 视频 {formatDuration(asset.duration)}</Text>
        </View>
      ) : null}
      {showDate && asset.creationTime ? (
        <View style={styles.dateBadge}>
          <Text style={styles.dateBadgeText}>{formatDate(asset.creationTime)}</Text>
        </View>
      ) : null}
    </>
  );
}

function TopCard({
  asset,
  onDelete,
  onKeep,
  onFavorite,
  showDate,
}: {
  asset: DeckAsset;
  onDelete: SwipeHandler;
  onKeep: SwipeHandler;
  onFavorite: SwipeHandler;
  showDate?: boolean;
}) {
  const { width: SW, height: SH } = useWindowDimensions();
  const translateX = useSharedValue(0);
  const translateY = useSharedValue(0);
  const opacity = useSharedValue(1);

  const commit = (kind: 'delete' | 'keep' | 'favorite') => {
    if (kind === 'delete') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      onDelete(asset);
    } else if (kind === 'keep') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      onKeep(asset);
    } else {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      onFavorite(asset);
    }
  };

  const pan = Gesture.Pan()
    .activeOffsetX([-10, 10])
    .activeOffsetY([-10, 10])
    .onUpdate(e => {
      if (Math.abs(e.translationY) > Math.abs(e.translationX)) {
        translateY.value = Math.min(e.translationY, 40);
        translateX.value = 0;
      } else {
        translateX.value = e.translationX;
        translateY.value = 0;
      }
    })
    .onEnd(e => {
      const vertical = Math.abs(e.translationY) > Math.abs(e.translationX);
      if (vertical && e.translationY < -SWIPE_THRESHOLD) {
        translateY.value = withTiming(-SH, { duration: EXIT_DURATION });
        opacity.value = withTiming(0, { duration: EXIT_DURATION }, finished => {
          if (finished) runOnJS(commit)('favorite');
        });
      } else if (!vertical && e.translationX < -SWIPE_THRESHOLD) {
        translateX.value = withTiming(-SW * 1.5, { duration: EXIT_DURATION });
        opacity.value = withTiming(0, { duration: EXIT_DURATION }, finished => {
          if (finished) runOnJS(commit)('delete');
        });
      } else if (!vertical && e.translationX > SWIPE_THRESHOLD) {
        translateX.value = withTiming(SW * 1.5, { duration: EXIT_DURATION });
        opacity.value = withTiming(0, { duration: EXIT_DURATION }, finished => {
          if (finished) runOnJS(commit)('keep');
        });
      } else {
        translateX.value = withSpring(0, { damping: 15 });
        translateY.value = withSpring(0, { damping: 15 });
      }
    });

  const cardStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: translateX.value },
      { translateY: translateY.value },
      { rotate: `${translateX.value / 25}deg` },
    ],
    opacity: opacity.value,
  }));
  const deleteHint = useAnimatedStyle(() => ({
    opacity: translateX.value < -30 ? Math.min((-translateX.value - 30) / 50, 1) : 0,
  }));
  const keepHint = useAnimatedStyle(() => ({
    opacity: translateX.value > 30 ? Math.min((translateX.value - 30) / 50, 1) : 0,
  }));
  const favoriteHint = useAnimatedStyle(() => ({
    opacity: translateY.value < -30 ? Math.min((-translateY.value - 30) / 50, 1) : 0,
  }));

  return (
    <GestureDetector gesture={pan}>
      <Animated.View style={[styles.card, cardStyle]}>
        <AssetImage asset={asset} showDate={showDate} />
        <Animated.View style={[styles.hint, styles.hintDelete, deleteHint]}>
          <Text style={styles.hintText}>🗑 删除</Text>
        </Animated.View>
        <Animated.View style={[styles.hint, styles.hintKeep, keepHint]}>
          <Text style={styles.hintText}>✓ 保留</Text>
        </Animated.View>
        <Animated.View style={[styles.hint, styles.hintFavorite, favoriteHint]}>
          <Text style={styles.hintText}>⭐ 收藏</Text>
        </Animated.View>
      </Animated.View>
    </GestureDetector>
  );
}

/**
 * The swipe card stack. Renders the next asset underneath so it is already
 * decoded when the top card flies away, and prefetches the one after that.
 */
export function SwipeDeck({
  current,
  next,
  upcoming = [],
  onDelete,
  onKeep,
  onFavorite,
  showDate,
}: {
  current: DeckAsset;
  next?: DeckAsset;
  upcoming?: DeckAsset[];
  onDelete: SwipeHandler;
  onKeep: SwipeHandler;
  onFavorite: SwipeHandler;
  showDate?: boolean;
}) {
  const upcomingKey = upcoming.map(asset => asset.uri).join('|');
  useEffect(() => {
    if (upcomingKey) {
      void Image.prefetch(upcomingKey.split('|'), 'memory');
    }
  }, [upcomingKey]);

  return (
    <View style={styles.deck}>
      {next ? (
        <View style={[styles.card, styles.nextCard]} pointerEvents="none">
          <AssetImage asset={next} showDate={showDate} />
        </View>
      ) : null}
      <TopCard
        key={current.id}
        asset={current}
        onDelete={onDelete}
        onKeep={onKeep}
        onFavorite={onFavorite}
        showDate={showDate}
      />
    </View>
  );
}

/** The undo / delete / favorite / keep button row shown under the deck. */
export function ReviewActions({
  onUndo,
  onDelete,
  onFavorite,
  onKeep,
  deleteActive,
  favoriteActive,
  canUndo = true,
}: {
  onUndo: () => void;
  onDelete: () => void;
  onFavorite: () => void;
  onKeep: () => void;
  deleteActive?: boolean;
  favoriteActive?: boolean;
  canUndo?: boolean;
}) {
  return (
    <View style={styles.btnRow}>
      <ActionButton label="↩" caption="撤销" color="#7A7A7A" onPress={onUndo} disabled={!canUndo} />
      <ActionButton label="🗑" caption="删除" color="#FF3B30" onPress={onDelete} active={deleteActive} />
      <ActionButton label="⭐" caption="收藏" color="#E0B000" onPress={onFavorite} active={favoriteActive} />
      <ActionButton label="✓" caption="保留" color="#34C759" onPress={onKeep} />
    </View>
  );
}

function ActionButton({
  label,
  caption,
  color,
  onPress,
  active,
  disabled,
}: {
  label: string;
  caption: string;
  color: string;
  onPress: () => void;
  active?: boolean;
  disabled?: boolean;
}) {
  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={caption}
      style={styles.btnWrap}
      onPress={onPress}
      disabled={disabled}
    >
      <View style={[styles.btn, { backgroundColor: color }, active && styles.btnActive, disabled && styles.btnDisabled]}>
        <Text style={styles.btnLabel}>{label}</Text>
      </View>
      <Text style={styles.btnCaption}>{caption}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  deck: { flex: 1, marginHorizontal: 20, marginVertical: 8 },
  card: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: 24,
    overflow: 'hidden',
    backgroundColor: '#151515',
  },
  nextCard: { transform: [{ scale: 0.96 }], opacity: 0.6 },
  hint: { position: 'absolute', top: 24, paddingHorizontal: 16, paddingVertical: 8, borderRadius: 10, borderWidth: 3 },
  hintDelete: { right: 20, borderColor: '#FF3B30', backgroundColor: 'rgba(255,59,48,0.85)' },
  hintKeep: { left: 20, borderColor: '#34C759', backgroundColor: 'rgba(52,199,89,0.85)' },
  hintFavorite: { alignSelf: 'center', borderColor: '#FFD700', backgroundColor: 'rgba(224,176,0,0.9)' },
  hintText: { color: 'white', fontWeight: 'bold', fontSize: 16 },
  videoBadge: { position: 'absolute', left: 12, bottom: 12, backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
  videoBadgeText: { color: 'white', fontSize: 13, fontWeight: '700' },
  dateBadge: { position: 'absolute', right: 12, bottom: 12, backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
  dateBadgeText: { color: 'white', fontSize: 13, fontWeight: '600' },
  btnRow: { flexDirection: 'row', justifyContent: 'center', gap: 22, paddingTop: 10, paddingBottom: 18 },
  btnWrap: { alignItems: 'center', gap: 4 },
  btn: { width: 58, height: 58, borderRadius: 29, justifyContent: 'center', alignItems: 'center' },
  btnActive: { borderWidth: 3, borderColor: 'white', transform: [{ scale: 1.08 }] },
  btnDisabled: { opacity: 0.35 },
  btnLabel: { color: 'white', fontSize: 22, fontWeight: 'bold' },
  btnCaption: { color: '#AAA', fontSize: 12, fontWeight: '600' },
});
