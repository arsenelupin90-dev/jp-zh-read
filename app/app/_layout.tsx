import React from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppProvider, useApp } from '../src/ui/context/AppContext';
import { radius, spacing } from '../src/ui/theme';

function RootNavigator() {
  const { ready, initError, theme, isDark, retryInit } = useApp();

  if (initError) {
    return (
      <View
        style={[
          styles.centered,
          { backgroundColor: theme.background, padding: spacing.xxl },
        ]}
      >
        <StatusBar style={isDark ? 'light' : 'dark'} />
        <Text style={[styles.errorTitle, { color: theme.danger }]}>
          Không thể khởi tạo cơ sở dữ liệu
        </Text>
        <Text style={[styles.errorBody, { color: theme.textSecondary }]}>
          {initError}
        </Text>
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={retryInit}
          style={[styles.retryBtn, { backgroundColor: theme.primary }]}
        >
          <Text style={{ color: theme.primaryText, fontWeight: '700' }}>
            Thử lại
          </Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (!ready) {
    return (
      <View style={[styles.centered, { backgroundColor: theme.background }]}>
        <StatusBar style={isDark ? 'light' : 'dark'} />
        <ActivityIndicator size="large" color={theme.primary} />
        <Text style={[styles.loadingText, { color: theme.textSecondary }]}>
          Đang mở dữ liệu offline...
        </Text>
      </View>
    );
  }

  return (
    <>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: theme.surface },
          headerTintColor: theme.text,
          headerShadowVisible: false,
          headerTitleStyle: { fontWeight: '700', fontSize: 17 },
          contentStyle: { backgroundColor: theme.background },
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen
          name="article/[id]"
          options={{
            title: 'Đọc báo',
            headerBackTitle: 'Quay lại',
          }}
        />
        <Stack.Screen
          name="study/[deckId]"
          options={{
            title: 'Ôn tập Flashcards',
            headerBackTitle: 'Quay lại',
          }}
        />
        <Stack.Screen
          name="deck-settings/[deckId]"
          options={{
            title: 'Cài đặt bộ thẻ',
            headerBackTitle: 'Quay lại',
          }}
        />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <AppProvider>
        <RootNavigator />
      </AppProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
  },
  loadingText: {
    fontSize: 14.5,
    fontWeight: '500',
  },
  errorTitle: {
    fontSize: 18,
    fontWeight: '700',
    textAlign: 'center',
  },
  errorBody: {
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
  },
  retryBtn: {
    marginTop: spacing.sm,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
    borderRadius: radius.pill,
  },
});
