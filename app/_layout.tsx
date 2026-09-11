import React from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SignaturesProvider } from '@/hooks/useSignatures';
import { colors } from '@/theme';

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <SignaturesProvider>
          <StatusBar style="auto" />
          <Stack
            screenOptions={{
              headerTintColor: colors.accent,
              headerTitleStyle: { color: colors.text },
              headerStyle: { backgroundColor: colors.surface },
              contentStyle: { backgroundColor: colors.background },
            }}
          >
            <Stack.Screen name="index" options={{ title: 'PDF Signer' }} />
            <Stack.Screen name="viewer/[id]" options={{ headerShown: false }} />
            <Stack.Screen name="signatures/index" options={{ title: 'Signatures' }} />
            <Stack.Screen name="signatures/new" options={{ title: 'New signature', presentation: 'fullScreenModal' }} />
          </Stack>
        </SignaturesProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
