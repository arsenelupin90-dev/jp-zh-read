import React from 'react';
import {
  ActivityIndicator,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppProvider, useApp } from '../src/ui/context/AppContext';
import { radius, spacing } from '../src/ui/theme';

interface ErrorBoundaryState {
  error: Error | null;
}

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('AppErrorBoundary caught error:', error, info.componentStack);
  }

  private handleReset = () => {
    this.setState({ error: null });
  };

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    const stackPreview = (error.stack ?? '')
      .split('\n')
      .slice(0, 10)
      .join('\n');

    return (
      <View style={styles.boundaryRoot}>
        <StatusBar style="dark" />
        <Text style={styles.errorTitle}>Đã xảy ra lỗi hiển thị</Text>
        <Text style={styles.errorBody} selectable>
          {error.message || String(error)}
        </Text>
        {stackPreview ? (
          <ScrollView style={styles.stackBox}>
            <Text style={styles.stackText} selectable>
              {stackPreview}
            </Text>
          </ScrollView>
        ) : null}
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={this.handleReset}
          style={[styles.retryBtn, { backgroundColor: '#235952' }]}
        >
          <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>Thử lại</Text>
        </TouchableOpacity>
      </View>
    );
  }
}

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
            headerBackTitle: Platform.OS === 'ios' ? 'Quay lại' : undefined,
          }}
        />
        <Stack.Screen
          name="study/[deckId]"
          options={{
            title: 'Ôn tập Flashcards',
            headerBackTitle: Platform.OS === 'ios' ? 'Quay lại' : undefined,
          }}
        />
        <Stack.Screen
          name="deck-settings/[deckId]"
          options={{
            title: 'Cài đặt bộ thẻ',
            headerBackTitle: Platform.OS === 'ios' ? 'Quay lại' : undefined,
          }}
        />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <AppErrorBoundary>
        <AppProvider>
          <RootNavigator />
        </AppProvider>
      </AppErrorBoundary>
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
  boundaryRoot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F6F4EF',
    padding: spacing.xxl,
    gap: spacing.md,
  },
  stackBox: {
    maxHeight: 220,
    width: '100%',
    backgroundColor: '#EFECE4',
    borderRadius: radius.sm,
    padding: spacing.md,
  },
  stackText: {
    fontSize: 11.5,
    color: '#4E5562',
    fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' }),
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
