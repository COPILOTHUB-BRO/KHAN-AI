import { useEffect } from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { View } from 'react-native';

import { colors } from '@/constants/theme';
import { useFrameworkReady } from '@/hooks/useFrameworkReady';
import { CoreProvider } from '@/lib/store';

export default function RootLayout() {
  useFrameworkReady();

  return (
    <CoreProvider>
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: colors.bg },
          }}
        >
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="site" options={{ headerShown: false }} />
          <Stack.Screen name="room" options={{ headerShown: false }} />
          <Stack.Screen name="+not-found" />
        </Stack>
      </View>
      <StatusBar style="light" />
    </CoreProvider>
  );
}
