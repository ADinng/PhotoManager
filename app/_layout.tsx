import { Stack } from 'expo-router';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { flushReviewProgress } from '@/lib/review-progress';

export default function RootLayout() {
  // Make sure the last swipes are saved if the app is backgrounded/killed.
  useEffect(() => {
    const sub = AppState.addEventListener('change', state => {
      if (state !== 'active') void flushReviewProgress();
    });
    return () => sub.remove();
  }, []);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="month" />
        <Stack.Screen name="on-this-day" />
        <Stack.Screen name="random" />
      </Stack>
    </GestureHandlerRootView>
  );
}
